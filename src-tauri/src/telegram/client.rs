//! grammers-based MTProto client: login flow, dialog sync and the update loop
//! that feeds the monitor.

use std::path::PathBuf;
use std::sync::Arc;

use grammers_client::client::{LoginToken, PasswordToken};
use grammers_client::media::Media;
use grammers_client::message::Message;
use grammers_client::peer::Peer;
use grammers_client::sender::{SenderPool, SenderPoolFatHandle, UpdatesConfiguration};
use grammers_client::session::updates::UpdatesLike;
use grammers_client::update::Update;
use grammers_client::{Client, SignInError};
use tokio::sync::mpsc;
use tokio::sync::Semaphore;

use super::session::GuardSession;
use super::{TelegramService, KEY_SIGNED_IN};
use crate::error::{AppError, AppResult};
use crate::models::*;
use crate::monitor::{Incoming, IncomingMedia};

pub struct Live {
    pub client: Client,
    pub handle: SenderPoolFatHandle,
    pub runner: tauri::async_runtime::JoinHandle<()>,
    pub updates: Option<mpsc::Receiver<UpdatesLike>>,
    pub login: Option<LoginToken>,
    pub password: Option<PasswordToken>,
    pub loop_task: Option<tauri::async_runtime::JoinHandle<()>>,
    pub api_hash: String,
}

impl Live {
    fn shutdown(&mut self) {
        if let Some(t) = self.loop_task.take() {
            t.abort();
        }
        self.handle.quit();
        self.runner.abort();
    }
}

async fn open_pool(svc: &Arc<TelegramService>) -> AppResult<(Live, bool)> {
    let (api_id, api_hash) = svc
        .api_credentials()
        .ok_or_else(|| AppError::Telegram("Telegram API credentials are not configured. Add them in Settings.".into()))?;
    let session = GuardSession::load(svc.store.clone());
    let signed_in = session.signed_in();
    let session = Arc::new(session);
    let SenderPool { runner, updates, handle } = SenderPool::new(session, api_id);
    let client = Client::new(handle.clone());
    let runner = tauri::async_runtime::spawn(async move { runner.run().await });
    Ok((
        Live { client, handle, runner, updates: Some(updates), login: None, password: None, loop_task: None, api_hash },
        signed_in,
    ))
}

const SESSION_EXPIRED: &str = "The saved Telegram session expired. Connect again.";

/// The saved login is no longer valid: drop it so the next connect starts clean.
fn forget_session(svc: &Arc<TelegramService>, error: Option<&str>) {
    let _ = svc.store.tg_clear();
    svc.update(|c| {
        c.state = TelegramState::Disconnected;
        c.has_session = false;
        c.error = error.map(str::to_string);
    });
}

pub async fn bootstrap(svc: Arc<TelegramService>) {
    if svc.api_credentials().is_none() || !svc.store.tg_has_session() {
        return;
    }
    svc.update(|c| c.state = TelegramState::Connecting);
    let (mut live, signed_in) = match open_pool(&svc).await {
        Ok(v) => v,
        Err(e) => {
            svc.fail(e.to_string());
            return;
        }
    };
    if !signed_in {
        live.shutdown();
        svc.update(|c| c.state = TelegramState::Disconnected);
        return;
    }
    match live.client.is_authorized().await {
        Ok(true) => {
            if let Err(e) = after_authorized(&svc, &mut live).await {
                log::warn!("telegram bootstrap: {e}");
            }
            *svc.live.lock().await = Some(live);
        }
        Ok(false) => {
            live.shutdown();
            forget_session(&svc, Some(SESSION_EXPIRED));
        }
        Err(e) => {
            live.shutdown();
            svc.fail(format!("Could not reach Telegram: {e}"));
        }
    }
}

/// Resume the login saved on this device without asking for the phone number
/// or a code. When there is none, or Telegram no longer accepts it, says so.
pub async fn reconnect(svc: Arc<TelegramService>) -> AppResult<()> {
    let mut guard = svc.live.lock().await;
    if let Some(mut old) = guard.take() {
        old.shutdown();
    }
    svc.update(|c| {
        c.state = TelegramState::Connecting;
        c.error = None;
    });
    let (mut live, signed_in) = match open_pool(&svc).await {
        Ok(v) => v,
        Err(e) => return Err(svc.fail(e.to_string())),
    };
    if !signed_in {
        live.shutdown();
        forget_session(&svc, None);
        return Err(AppError::Telegram("No Telegram login is saved on this device. Connect with your phone number.".into()));
    }
    match live.client.is_authorized().await {
        Ok(true) => {
            after_authorized(&svc, &mut live).await?;
            *guard = Some(live);
            Ok(())
        }
        Ok(false) => {
            live.shutdown();
            forget_session(&svc, Some(SESSION_EXPIRED));
            Err(AppError::Telegram(SESSION_EXPIRED.into()))
        }
        Err(e) => {
            live.shutdown();
            Err(svc.fail(format!("Could not reach Telegram: {e}")))
        }
    }
}

pub async fn connect(svc: Arc<TelegramService>, phone: &str) -> AppResult<()> {
    let phone = phone.trim().to_string();
    if phone.chars().filter(|c| c.is_ascii_digit()).count() < 6 {
        return Err(AppError::Telegram("Enter the phone number in international format, for example +855 12 345 678.".into()));
    }
    let mut guard = svc.live.lock().await;
    if let Some(mut old) = guard.take() {
        old.shutdown();
    }
    svc.update(|c| {
        c.state = TelegramState::Connecting;
        c.error = None;
        c.phone = Some(phone.clone());
    });
    let (mut live, _) = match open_pool(&svc).await {
        Ok(v) => v,
        Err(e) => return Err(svc.fail(e.to_string())),
    };
    match live.client.is_authorized().await {
        Ok(true) => {
            after_authorized(&svc, &mut live).await?;
            *guard = Some(live);
            return Ok(());
        }
        Ok(false) => {}
        Err(e) => {
            live.shutdown();
            return Err(svc.fail(format!("Could not reach Telegram: {e}")));
        }
    }
    match live.client.request_login_code(&phone, &live.api_hash).await {
        Ok(token) => {
            live.login = Some(token);
            *guard = Some(live);
            svc.update(|c| c.state = TelegramState::AwaitingCode);
            Ok(())
        }
        Err(e) => {
            live.shutdown();
            Err(svc.fail(format!("Telegram did not accept the phone number: {e}")))
        }
    }
}

pub async fn submit_code(svc: Arc<TelegramService>, code: &str) -> AppResult<()> {
    let mut guard = svc.live.lock().await;
    let live = guard.as_mut().ok_or_else(|| AppError::Telegram("Start by entering your phone number.".into()))?;
    let token = live.login.as_ref().ok_or_else(|| AppError::Telegram("No login code was requested.".into()))?;
    let code: String = code.chars().filter(|c| c.is_ascii_digit()).collect();
    match live.client.sign_in(token, &code).await {
        Ok(_) => {
            live.login = None;
            after_authorized(&svc, live).await
        }
        Err(SignInError::PasswordRequired(pw)) => {
            let hint = pw.hint().map(|h| h.to_string());
            live.password = Some(pw);
            svc.update(|c| {
                c.state = TelegramState::AwaitingPassword;
                c.password_hint = hint;
                c.error = None;
            });
            Ok(())
        }
        Err(SignInError::InvalidCode) => {
            svc.update(|c| c.error = Some("That code is not right. Check the Telegram message and try again.".into()));
            Err(AppError::Telegram("That code is not right. Check the Telegram message and try again.".into()))
        }
        Err(SignInError::SignUpRequired) => {
            Err(svc.fail("This phone number has no Telegram account. Create one in the official app first."))
        }
        Err(e) => Err(svc.fail(format!("Sign-in failed: {e}"))),
    }
}

pub async fn submit_password(svc: Arc<TelegramService>, password: &str) -> AppResult<()> {
    let mut guard = svc.live.lock().await;
    let live = guard.as_mut().ok_or_else(|| AppError::Telegram("Start by entering your phone number.".into()))?;
    let token = live.password.take().ok_or_else(|| AppError::Telegram("No password was requested.".into()))?;
    match live.client.check_password(token, password.as_bytes()).await {
        Ok(_) => after_authorized(&svc, live).await,
        Err(SignInError::InvalidPassword(tok)) => {
            live.password = Some(tok);
            svc.update(|c| c.error = Some("Wrong two-step verification password.".into()));
            Err(AppError::Telegram("Wrong two-step verification password.".into()))
        }
        Err(e) => Err(svc.fail(format!("Password check failed: {e}"))),
    }
}

pub async fn disconnect(svc: Arc<TelegramService>) -> AppResult<()> {
    let mut guard = svc.live.lock().await;
    if let Some(mut live) = guard.take() {
        if let Err(e) = live.client.sign_out().await {
            log::warn!("sign out: {e}");
        }
        live.shutdown();
    }
    svc.guard.set_monitoring(false);
    svc.store.tg_clear()?;
    svc.store.clear_chats()?;
    svc.update(|c| *c = Default::default());
    svc.emit_chats();
    Ok(())
}

pub async fn sync_chats(svc: Arc<TelegramService>) -> AppResult<()> {
    let client = {
        let guard = svc.live.lock().await;
        let live = guard.as_ref().ok_or_else(|| AppError::Telegram("Telegram is not connected.".into()))?;
        live.client.clone()
    };
    sync_dialogs(&svc, &client).await
}

async fn after_authorized(svc: &Arc<TelegramService>, live: &mut Live) -> AppResult<()> {
    let me = live.client.get_me().await.map_err(|e| svc.fail(format!("Could not load the account: {e}")))?;
    let name = me.full_name();
    let username = me.username().map(|u| u.to_string());
    let phone = me.phone().map(|p| p.to_string());
    if let Err(e) = svc.store.tg_set(KEY_SIGNED_IN, "1") {
        log::warn!("could not record the saved login: {e}");
    }
    svc.update(|c| {
        c.state = TelegramState::Connected;
        c.has_session = true;
        c.account_name = Some(if name.trim().is_empty() { "Telegram user".into() } else { name });
        c.username = username;
        if phone.is_some() {
            c.phone = phone;
        }
        c.error = None;
        c.password_hint = None;
    });
    if let Err(e) = sync_dialogs(svc, &live.client).await {
        log::warn!("dialog sync: {e}");
    }
    if let Some(rx) = live.updates.take() {
        let task = spawn_update_loop(svc.clone(), live.client.clone(), rx);
        live.loop_task = Some(task);
    }
    if svc.guard.settings().start_monitoring_on_launch {
        svc.guard.set_monitoring(true);
    }
    svc.touch();
    Ok(())
}

async fn sync_dialogs(svc: &Arc<TelegramService>, client: &Client) -> AppResult<()> {
    let default_policy = svc.guard.settings().default_chat_policy;
    let mut it = client.iter_dialogs();
    let mut n = 0usize;
    loop {
        match it.next().await {
            Ok(Some(dialog)) => {
                let up = peer_to_chat(dialog.peer(), dialog.peer_id().bot_api_dialog_id(), dialog.last_message.as_ref());
                if let Some(up) = up {
                    svc.store.upsert_chat(&up, default_policy)?;
                    n += 1;
                }
                if n >= 2000 {
                    break;
                }
            }
            Ok(None) => break,
            Err(e) => return Err(AppError::Telegram(format!("Could not list chats: {e}"))),
        }
    }
    svc.update(|c| c.last_sync = Some(now_iso()));
    svc.emit_chats();
    Ok(())
}

fn peer_to_chat(peer: &Peer, id: Option<i64>, last: Option<&Message>) -> Option<ChatUpsert> {
    let id = id?;
    let (kind, verified, scam) = match peer {
        Peer::User(u) => (if u.is_bot() { ChatKind::Bot } else { ChatKind::Private }, u.verified(), u.scam()),
        Peer::Group(g) => (if g.is_megagroup() { ChatKind::Supergroup } else { ChatKind::Group }, false, false),
        Peer::Channel(_) => (ChatKind::Channel, false, false),
        _ => (ChatKind::Group, false, false),
    };
    let title = peer.name().map(|s| s.to_string()).filter(|s| !s.trim().is_empty()).unwrap_or_else(|| match kind {
        ChatKind::Private | ChatKind::Bot => "Deleted account".into(),
        _ => "Untitled chat".into(),
    });
    Some(ChatUpsert {
        id,
        title,
        kind,
        username: peer.username().map(|u| u.to_string()),
        last_activity: last.map(|m| iso_from_unix(m.date().as_second())),
        last_preview: last.map(preview_of),
        member_count: None,
        verified,
        scam,
    })
}

fn preview_of(m: &Message) -> String {
    if let Some(Media::Document(d)) = m.media() {
        return format!("📎 {}", d.name().unwrap_or("file"));
    }
    let t: String = m.text().chars().take(80).collect();
    if t.is_empty() {
        "Media message".into()
    } else {
        t
    }
}

fn spawn_update_loop(
    svc: Arc<TelegramService>,
    client: Client,
    updates: mpsc::Receiver<UpdatesLike>,
) -> tauri::async_runtime::JoinHandle<()> {
    tauri::async_runtime::spawn(async move {
        let mut stream = match client.stream_updates(updates, UpdatesConfiguration { catch_up: false }).await {
            Ok(s) => s,
            Err(e) => {
                svc.fail(format!("Could not subscribe to updates: {e}"));
                return;
            }
        };
        let limiter = Arc::new(Semaphore::new(3));
        let mut handled: u64 = 0;
        loop {
            match stream.next().await {
                Ok(Update::NewMessage(message)) => {
                    if message.outgoing() {
                        continue;
                    }
                    if !svc.guard.is_monitoring() {
                        continue;
                    }
                    handled += 1;
                    if handled % 50 == 0 {
                        let _ = stream.sync_update_state().await;
                    }
                    let svc2 = svc.clone();
                    let permit = limiter.clone();
                    svc.guard.pending_add(1);
                    tauri::async_runtime::spawn(async move {
                        let _p = permit.acquire().await;
                        if let Err(e) = handle_message(svc2.clone(), message.into_inner()).await {
                            log::warn!("inspect: {e}");
                        }
                        svc2.guard.pending_add(-1);
                    });
                }
                Ok(_) => {}
                Err(e) => {
                    log::error!("update stream ended: {e}");
                    svc.fail(format!("Connection to Telegram was lost: {e}"));
                    break;
                }
            }
        }
    })
}

async fn handle_message(svc: Arc<TelegramService>, message: Message) -> AppResult<()> {
    let chat_id = message.peer_id().bot_api_dialog_id();
    let chat_id = match chat_id {
        Some(id) => id,
        None => return Ok(()),
    };
    let policy = match svc.store.chat_policy(chat_id)? {
        Some(p) => p,
        None => {
            let default_policy = svc.guard.settings().default_chat_policy;
            if let Some(peer) = message.peer() {
                if let Some(up) = peer_to_chat(peer, Some(chat_id), Some(&message)) {
                    svc.store.upsert_chat(&up, default_policy)?;
                    svc.emit_chats();
                }
            }
            default_policy
        }
    };
    if policy != ChatPolicy::Monitor {
        return Ok(());
    }

    let chat_name = message
        .peer()
        .and_then(|p| p.name().map(|s| s.to_string()))
        .unwrap_or_else(|| format!("Chat {chat_id}"));
    let sender_id = message.sender_id().and_then(|s| s.bot_api_dialog_id());
    let sender_name = message
        .sender()
        .and_then(|p| p.name().map(|s| s.to_string()))
        .unwrap_or_else(|| if matches!(message.peer(), Some(Peer::Channel(_))) { chat_name.clone() } else { "Unknown sender".into() });

    let media = message.media().map(|m| describe_media(&m));
    let mut local_file: Option<PathBuf> = None;
    let mut download_error = None;
    let mut owns_file = false;
    if let Some(m) = &media {
        if matches!(m.kind, MessageKind::Document | MessageKind::Video | MessageKind::Audio) && svc.guard.should_download(m.size) {
            let safe = sanitize(m.name.as_deref().unwrap_or("attachment"));
            let dest = svc.guard.incoming_dir().join(format!("{}-{}", uuid::Uuid::new_v4(), safe));
            match message.download_media(&dest).await {
                Ok(true) => {
                    local_file = Some(dest);
                    owns_file = true;
                }
                Ok(false) => download_error = Some("Telegram returned no file content.".to_string()),
                Err(e) => download_error = Some(e.to_string()),
            }
        }
    }

    let incoming = Incoming {
        source: EventSource::Telegram,
        chat_id: Some(chat_id),
        chat_name,
        sender_id,
        sender_name,
        message_id: Some(message.id()),
        date: iso_from_unix(message.date().as_second()),
        text: message.text().to_string(),
        media,
        local_file,
        owns_file,
        download_error,
    };
    let guard = svc.guard.clone();
    tauri::async_runtime::spawn_blocking(move || guard.inspect_sync(incoming))
        .await
        .map_err(|e| AppError::Message(format!("inspection task failed: {e}")))??;
    Ok(())
}

fn describe_media(m: &Media) -> IncomingMedia {
    match m {
        Media::Document(d) => {
            let mime = d.mime_type().map(|s| s.to_string());
            let kind = match mime.as_deref() {
                Some(x) if x.starts_with("video/") => MessageKind::Video,
                Some(x) if x.starts_with("audio/ogg") => MessageKind::Voice,
                Some(x) if x.starts_with("audio/") => MessageKind::Audio,
                _ => MessageKind::Document,
            };
            IncomingMedia { kind, name: d.name().map(|s| s.to_string()), mime, size: d.size().map(|s| s as u64) }
        }
        Media::Photo(p) => IncomingMedia { kind: MessageKind::Photo, name: None, mime: Some("image/jpeg".into()), size: p.size().map(|s| s as u64) },
        Media::Sticker(_) => IncomingMedia { kind: MessageKind::Sticker, name: None, mime: None, size: None },
        Media::Contact(_) => IncomingMedia { kind: MessageKind::Contact, name: None, mime: None, size: None },
        Media::WebPage(_) => IncomingMedia { kind: MessageKind::Link, name: None, mime: None, size: None },
        _ => IncomingMedia { kind: MessageKind::Other, name: None, mime: None, size: None },
    }
}

fn sanitize(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| if c.is_alphanumeric() || matches!(c, '.' | '-' | '_' | ' ') { c } else { '_' })
        .collect();
    let trimmed = cleaned.trim().trim_start_matches('.');
    if trimmed.is_empty() {
        "attachment".into()
    } else {
        trimmed.chars().take(120).collect()
    }
}
