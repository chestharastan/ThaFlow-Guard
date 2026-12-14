//! Telegram connection service. The state machine and the public API live here;
//! the MTProto client (grammers) is behind the `telegram` cargo feature so the
//! rest of the app builds and runs without it.
//!
//! API credentials never reach the frontend: they come from compile-time
//! environment variables (`THAFLOW_TG_API_ID`, `THAFLOW_TG_API_HASH`) or from the
//! settings table, written once through `set_api_credentials`.

#[cfg(feature = "telegram")]
mod client;
#[cfg(feature = "telegram")]
mod session;

use std::sync::{Arc, Mutex};

use tauri::{AppHandle, Emitter};

use crate::db::Store;
use crate::error::{AppError, AppResult};
use crate::models::*;
use crate::monitor::{emit_full_status, Guard, EV_CHATS, EV_TELEGRAM};

#[derive(Debug, Default, Clone)]
pub(crate) struct ConnState {
    pub state: TelegramState,
    pub account_name: Option<String>,
    pub username: Option<String>,
    pub phone: Option<String>,
    pub last_sync: Option<String>,
    pub error: Option<String>,
    pub password_hint: Option<String>,
    /// A completed login is saved in the store (see `KEY_SIGNED_IN`).
    pub has_session: bool,
}

pub struct TelegramService {
    pub(crate) app: AppHandle,
    pub(crate) store: Arc<Store>,
    pub(crate) guard: Arc<Guard>,
    pub(crate) conn: Mutex<ConnState>,
    #[cfg(feature = "telegram")]
    pub(crate) live: tokio::sync::Mutex<Option<client::Live>>,
}

pub const KEY_API_ID: &str = "tg_api_id";
pub const KEY_API_HASH: &str = "tg_api_hash";
/// Row in `tg_session` written once a login has completed. It is removed with
/// the rest of the session, so it answers "can this device resume without a
/// new code?" without loading the whole session.
pub const KEY_SIGNED_IN: &str = "signed_in";

impl TelegramService {
    pub fn new(app: AppHandle, store: Arc<Store>, guard: Arc<Guard>) -> Arc<Self> {
        let has_session = Self::backend_available() && store.tg_get(KEY_SIGNED_IN).ok().flatten().is_some();
        Arc::new(TelegramService {
            app,
            store,
            guard,
            conn: Mutex::new(ConnState { has_session, ..Default::default() }),
            #[cfg(feature = "telegram")]
            live: tokio::sync::Mutex::new(None),
        })
    }

    pub fn backend_available() -> bool {
        cfg!(feature = "telegram")
    }

    /// Compile-time credentials win; otherwise the ones saved in Settings.
    pub fn api_credentials(&self) -> Option<(i32, String)> {
        if let (Some(id), Some(hash)) = (option_env!("THAFLOW_TG_API_ID"), option_env!("THAFLOW_TG_API_HASH")) {
            if let Ok(id) = id.trim().parse::<i32>() {
                return Some((id, hash.trim().to_string()));
            }
        }
        let id = self.store.get_setting(KEY_API_ID).ok().flatten()?.trim().parse::<i32>().ok()?;
        let hash = self.store.get_setting(KEY_API_HASH).ok().flatten()?;
        if hash.trim().is_empty() {
            return None;
        }
        Some((id, hash.trim().to_string()))
    }

    pub fn set_api_credentials(&self, api_id: i32, api_hash: &str) -> AppResult<()> {
        let api_hash = api_hash.trim().to_ascii_lowercase();
        if api_id <= 0 {
            return Err(AppError::Message("The API ID is the number shown as \"App api_id\" on my.telegram.org.".into()));
        }
        if api_hash.len() != 32 || !api_hash.chars().all(|c| c.is_ascii_hexdigit()) {
            return Err(AppError::Message("The API hash is the 32-character code shown as \"App api_hash\" on my.telegram.org.".into()));
        }
        self.store.set_setting(KEY_API_ID, &api_id.to_string())?;
        self.store.set_setting(KEY_API_HASH, &api_hash)?;
        // A failed attempt with the old credentials is no longer relevant.
        self.update(|c| {
            if c.state == TelegramState::Error && !c.has_session {
                c.state = TelegramState::Disconnected;
            }
            if c.state == TelegramState::Disconnected {
                c.error = None;
            }
        });
        Ok(())
    }

    pub fn clear_api_credentials(&self) -> AppResult<()> {
        self.store.delete_setting(KEY_API_ID)?;
        self.store.delete_setting(KEY_API_HASH)?;
        self.touch();
        Ok(())
    }

    pub fn status(&self) -> TelegramStatus {
        let c = self.conn.lock().unwrap().clone();
        let (monitored, ignored, hidden) = self.store.chat_counts().unwrap_or((0, 0, 0));
        let mon = self.guard.monitoring_status();
        TelegramStatus {
            state: c.state,
            account_name: c.account_name,
            username: c.username,
            phone_masked: c.phone.as_deref().map(mask_phone),
            last_sync: c.last_sync,
            monitoring: mon.active && c.state == TelegramState::Connected,
            monitoring_since: mon.since,
            monitored_chats: monitored,
            ignored_chats: ignored,
            hidden_chats: hidden,
            error: c.error,
            api_configured: self.api_credentials().is_some(),
            password_hint: c.password_hint,
            backend_available: Self::backend_available(),
            has_session: c.has_session,
        }
    }

    pub(crate) fn update<F: FnOnce(&mut ConnState)>(&self, f: F) {
        {
            let mut c = self.conn.lock().unwrap();
            f(&mut c);
        }
        self.touch();
    }

    pub(crate) fn touch(&self) {
        let _ = self.app.emit(EV_TELEGRAM, &self.status());
        emit_full_status(&self.app);
    }

    #[cfg_attr(not(feature = "telegram"), allow(dead_code))]
    pub(crate) fn fail(&self, msg: impl Into<String>) -> AppError {
        let msg = msg.into();
        self.update(|c| {
            c.state = TelegramState::Error;
            c.error = Some(msg.clone());
        });
        AppError::Telegram(msg)
    }

    pub fn emit_chats(&self) {
        if let Ok(chats) = self.store.list_chats(true) {
            let _ = self.app.emit(EV_CHATS, &chats);
        }
    }

    // ---------- feature-gated operations

    #[cfg(feature = "telegram")]
    pub async fn bootstrap(self: &Arc<Self>) {
        client::bootstrap(self.clone()).await;
    }

    #[cfg(feature = "telegram")]
    pub async fn connect(self: &Arc<Self>, phone: &str) -> AppResult<TelegramStatus> {
        client::connect(self.clone(), phone).await?;
        Ok(self.status())
    }

    /// Bring back the saved login without asking for the phone number again.
    #[cfg(feature = "telegram")]
    pub async fn reconnect(self: &Arc<Self>) -> AppResult<TelegramStatus> {
        client::reconnect(self.clone()).await?;
        Ok(self.status())
    }

    #[cfg(feature = "telegram")]
    pub async fn submit_code(self: &Arc<Self>, code: &str) -> AppResult<TelegramStatus> {
        client::submit_code(self.clone(), code).await?;
        Ok(self.status())
    }

    #[cfg(feature = "telegram")]
    pub async fn submit_password(self: &Arc<Self>, password: &str) -> AppResult<TelegramStatus> {
        client::submit_password(self.clone(), password).await?;
        Ok(self.status())
    }

    #[cfg(feature = "telegram")]
    pub async fn disconnect(self: &Arc<Self>) -> AppResult<TelegramStatus> {
        client::disconnect(self.clone()).await?;
        Ok(self.status())
    }

    #[cfg(feature = "telegram")]
    pub async fn sync_chats(self: &Arc<Self>) -> AppResult<Vec<Chat>> {
        client::sync_chats(self.clone()).await?;
        self.store.list_chats(true)
    }

    #[cfg(not(feature = "telegram"))]
    pub async fn bootstrap(self: &Arc<Self>) {
        self.update(|c| {
            c.state = TelegramState::Disconnected;
            c.error = Some("This build was compiled without the Telegram client.".into());
        });
    }

    #[cfg(not(feature = "telegram"))]
    pub async fn connect(self: &Arc<Self>, _phone: &str) -> AppResult<TelegramStatus> {
        Err(AppError::Telegram("This build was compiled without the Telegram client.".into()))
    }

    #[cfg(not(feature = "telegram"))]
    pub async fn reconnect(self: &Arc<Self>) -> AppResult<TelegramStatus> {
        Err(AppError::Telegram("This build was compiled without the Telegram client.".into()))
    }

    #[cfg(not(feature = "telegram"))]
    pub async fn submit_code(self: &Arc<Self>, _code: &str) -> AppResult<TelegramStatus> {
        Err(AppError::Telegram("This build was compiled without the Telegram client.".into()))
    }

    #[cfg(not(feature = "telegram"))]
    pub async fn submit_password(self: &Arc<Self>, _password: &str) -> AppResult<TelegramStatus> {
        Err(AppError::Telegram("This build was compiled without the Telegram client.".into()))
    }

    #[cfg(not(feature = "telegram"))]
    pub async fn disconnect(self: &Arc<Self>) -> AppResult<TelegramStatus> {
        Ok(self.status())
    }

    #[cfg(not(feature = "telegram"))]
    pub async fn sync_chats(self: &Arc<Self>) -> AppResult<Vec<Chat>> {
        self.store.list_chats(true)
    }
}
