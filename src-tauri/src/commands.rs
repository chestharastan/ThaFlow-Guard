//! Tauri commands: the whole surface the Angular app can call. Thin wrappers;
//! the logic lives in the store, the monitor and the Telegram service.

use std::path::PathBuf;
use std::sync::Arc;

use serde::Serialize;
use tauri::State;

use crate::error::{AppError, AppResult};
use crate::models::*;
use crate::AppState;

type S<'a> = State<'a, Arc<AppState>>;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub version: String,
    pub data_dir: String,
    pub yara_available: bool,
    pub telegram_backend: bool,
}

#[tauri::command]
pub async fn get_app_info(state: S<'_>) -> AppResult<AppInfo> {
    Ok(AppInfo {
        version: env!("CARGO_PKG_VERSION").to_string(),
        data_dir: state.store.data_dir.to_string_lossy().to_string(),
        yara_available: state.engine.yara_available(),
        telegram_backend: crate::telegram::TelegramService::backend_available(),
    })
}

#[tauri::command]
pub async fn get_protection_status(state: S<'_>) -> AppResult<ProtectionStatus> {
    Ok(state.guard.protection_status(state.telegram.status()))
}

#[tauri::command]
pub async fn get_telegram_status(state: S<'_>) -> AppResult<TelegramStatus> {
    Ok(state.telegram.status())
}

#[tauri::command]
pub async fn telegram_connect(state: S<'_>, phone: String) -> AppResult<TelegramStatus> {
    state.telegram.connect(&phone).await
}

#[tauri::command]
pub async fn telegram_reconnect(state: S<'_>) -> AppResult<TelegramStatus> {
    state.telegram.reconnect().await
}

#[tauri::command]
pub async fn telegram_submit_code(state: S<'_>, code: String) -> AppResult<TelegramStatus> {
    state.telegram.submit_code(&code).await
}

#[tauri::command]
pub async fn telegram_submit_password(state: S<'_>, password: String) -> AppResult<TelegramStatus> {
    state.telegram.submit_password(&password).await
}

#[tauri::command]
pub async fn telegram_disconnect(state: S<'_>) -> AppResult<TelegramStatus> {
    state.telegram.disconnect().await
}

#[tauri::command]
pub async fn telegram_sync_chats(state: S<'_>) -> AppResult<Vec<Chat>> {
    state.telegram.sync_chats().await
}

#[tauri::command]
pub async fn set_monitoring(state: S<'_>, enabled: bool) -> AppResult<ProtectionStatus> {
    if enabled && state.telegram.status().state != TelegramState::Connected {
        return Err(AppError::Telegram("Connect Telegram before turning monitoring on.".into()));
    }
    state.guard.set_monitoring(enabled);
    state.telegram.touch();
    Ok(state.guard.protection_status(state.telegram.status()))
}

#[tauri::command]
pub async fn list_chats(state: S<'_>, include_hidden: Option<bool>) -> AppResult<Vec<Chat>> {
    state.store.list_chats(include_hidden.unwrap_or(false))
}

#[tauri::command]
pub async fn set_chat_policy(state: S<'_>, chat_ids: Vec<i64>, policy: ChatPolicy) -> AppResult<Vec<Chat>> {
    state.store.set_chat_policy(&chat_ids, policy)?;
    state.telegram.emit_chats();
    state.telegram.touch();
    state.store.list_chats(true)
}

#[tauri::command]
pub async fn list_events(state: S<'_>, filter: Option<EventFilter>) -> AppResult<Vec<SecurityEvent>> {
    state.store.list_events(&filter.unwrap_or_default())
}

#[tauri::command]
pub async fn get_event_detail(state: S<'_>, id: String) -> AppResult<EventDetail> {
    state.guard.event_detail(&id)
}

#[tauri::command]
pub async fn scan_file(state: S<'_>, path: String) -> AppResult<EventDetail> {
    let guard = state.guard.clone();
    let p = PathBuf::from(path);
    tauri::async_runtime::spawn_blocking(move || guard.scan_file_manual(&p))
        .await
        .map_err(|e| AppError::Message(format!("scan task failed: {e}")))?
}

#[tauri::command]
pub async fn scan_url(state: S<'_>, url: String) -> AppResult<EventDetail> {
    state.guard.scan_url_manual(&url)
}

#[tauri::command]
pub async fn list_alerts(state: S<'_>, include_acknowledged: Option<bool>) -> AppResult<Vec<Alert>> {
    state.store.list_alerts(include_acknowledged.unwrap_or(false))
}

#[tauri::command]
pub async fn acknowledge_alert(state: S<'_>, id: String) -> AppResult<()> {
    state.store.acknowledge_alert(&id)?;
    state.telegram.touch();
    Ok(())
}

#[tauri::command]
pub async fn acknowledge_all_alerts(state: S<'_>) -> AppResult<()> {
    state.store.acknowledge_all_alerts()?;
    state.telegram.touch();
    Ok(())
}

#[tauri::command]
pub async fn list_quarantine(state: S<'_>) -> AppResult<Vec<QuarantineItem>> {
    state.store.list_quarantine()
}

#[tauri::command]
pub async fn quarantine_event(state: S<'_>, event_id: String) -> AppResult<QuarantineItem> {
    state.guard.quarantine_event(&event_id)
}

#[tauri::command]
pub async fn restore_quarantine(state: S<'_>, id: String, destination: Option<String>) -> AppResult<QuarantineItem> {
    let item = state.guard.vault.restore(&state.store, &id, destination.map(PathBuf::from))?;
    state.telegram.touch();
    Ok(item)
}

#[tauri::command]
pub async fn delete_quarantine(state: S<'_>, id: String) -> AppResult<()> {
    state.guard.vault.delete(&state.store, &id)?;
    state.telegram.touch();
    Ok(())
}

#[tauri::command]
pub async fn list_scan_history(state: S<'_>, limit: Option<u32>) -> AppResult<Vec<ScanRecord>> {
    state.store.list_scans(limit.unwrap_or(300))
}

#[tauri::command]
pub async fn get_settings(state: S<'_>) -> AppResult<Settings> {
    let mut s = state.store.load_settings()?;
    s.api_configured = state.telegram.api_credentials().is_some();
    Ok(s)
}

#[tauri::command]
pub async fn update_settings(state: S<'_>, settings: Settings) -> AppResult<Settings> {
    let mut s = settings;
    s.max_file_size_mb = s.max_file_size_mb.clamp(1, 2048);
    s.keep_history_days = s.keep_history_days.min(3650);
    if !matches!(s.theme.as_str(), "light" | "dark" | "system") {
        s.theme = "system".into();
    }
    state.store.save_settings(&s)?;
    state.engine.set_yara_enabled(s.yara_enabled);
    s.api_configured = state.telegram.api_credentials().is_some();
    state.telegram.touch();
    Ok(s)
}

#[tauri::command]
pub async fn set_telegram_api_credentials(state: S<'_>, api_id: i32, api_hash: String) -> AppResult<TelegramStatus> {
    state.telegram.set_api_credentials(api_id, &api_hash)?;
    Ok(state.telegram.status())
}

#[tauri::command]
pub async fn clear_telegram_api_credentials(state: S<'_>) -> AppResult<TelegramStatus> {
    state.telegram.clear_api_credentials()?;
    Ok(state.telegram.status())
}

#[tauri::command]
pub async fn clear_history(state: S<'_>) -> AppResult<()> {
    state.store.clear_history()?;
    state.telegram.touch();
    Ok(())
}
