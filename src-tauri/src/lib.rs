//! ThaFlow — the document tools (ThaOCR) and Guard (Telegram Shield) in one desktop app. Tauri v2 backend.
//!
//! Layout:
//! - `models`     shared data types (mirrored in Angular)
//! - `db`         SQLite store
//! - `scanner`    file, name and URL analysis plus YARA
//! - `quarantine` the vault
//! - `monitor`    the inspection pipeline and status model
//! - `telegram`   connection state machine and MTProto client
//! - `commands`   the Tauri command surface
//! - `tools`      desktop bridges for the document tools: save dialog, dropped files
//! - `legacy`     one-time adoption of the data kept under the old "ThaFlow Guard" identifier

pub mod commands;
pub mod db;
pub mod error;
pub mod legacy;
pub mod models;
pub mod monitor;
pub mod quarantine;
pub mod scanner;
pub mod telegram;
pub mod tools;

use std::sync::Arc;

use tauri::Manager;

use crate::db::Store;
use crate::monitor::Guard;
use crate::scanner::ScanEngine;
use crate::telegram::TelegramService;
use crate::tools::DroppedFiles;

pub struct AppState {
    pub store: Arc<Store>,
    pub engine: Arc<ScanEngine>,
    pub guard: Arc<Guard>,
    pub telegram: Arc<TelegramService>,
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let _ = env_logger::Builder::from_env(env_logger::Env::default().default_filter_or("info,grammers_mtsender=warn")).try_init();

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            adopt_legacy_data(app.config().identifier.as_str(), &data_dir);
            app.manage(DroppedFiles::default());
            let store = Arc::new(Store::open(&data_dir)?);
            let engine = Arc::new(ScanEngine::new());
            let guard = Arc::new(Guard::new(app.handle().clone(), store.clone(), engine.clone())?);
            let telegram = TelegramService::new(app.handle().clone(), store.clone(), guard.clone());
            let state = Arc::new(AppState { store: store.clone(), engine, guard, telegram: telegram.clone() });
            app.manage(state);

            // Housekeeping and reconnection happen off the main thread.
            tauri::async_runtime::spawn(async move {
                if let Ok(settings) = store.load_settings() {
                    if let Err(e) = store.prune_older_than(settings.keep_history_days) {
                        log::warn!("prune: {e}");
                    }
                }
                telegram.bootstrap().await;
            });
            Ok(())
        })
        // file drops are remembered so the document tools can read what was dropped, and nothing else
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::DragDrop(drop) = event {
                window.state::<DroppedFiles>().observe(drop);
            }
        })
        .on_webview_event(|webview, event| {
            if let tauri::WebviewEvent::DragDrop(drop) = event {
                webview.state::<DroppedFiles>().observe(drop);
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_app_info,
            commands::get_protection_status,
            commands::get_telegram_status,
            commands::telegram_connect,
            commands::telegram_reconnect,
            commands::telegram_submit_code,
            commands::telegram_submit_password,
            commands::telegram_disconnect,
            commands::telegram_sync_chats,
            commands::set_monitoring,
            commands::list_chats,
            commands::set_chat_policy,
            commands::list_events,
            commands::get_event_detail,
            commands::scan_file,
            commands::scan_url,
            commands::list_alerts,
            commands::acknowledge_alert,
            commands::acknowledge_all_alerts,
            commands::list_quarantine,
            commands::quarantine_event,
            commands::restore_quarantine,
            commands::delete_quarantine,
            commands::list_scan_history,
            commands::get_settings,
            commands::update_settings,
            commands::set_telegram_api_credentials,
            commands::clear_telegram_api_credentials,
            commands::clear_history,
            tools::save_export,
            tools::read_dropped_file,
        ])
        .run(tauri::generate_context!())
        .expect("error while running ThaFlow");
}

/// The app was renamed from "ThaFlow Guard": bring its data along on the first launch. Only the real
/// identifier adopts it, so a development build under another identifier starts clean and never
/// shares a Telegram session with the installed app. A failure is logged and the app starts empty;
/// the old folder is never changed either way.
fn adopt_legacy_data(identifier: &str, data_dir: &std::path::Path) {
    if identifier != legacy::IDENTIFIER {
        return;
    }
    let Some(legacy_dir) = data_dir.parent().map(|p| p.join(legacy::LEGACY_IDENTIFIER)) else { return };
    match legacy::adopt_legacy_data(data_dir, &legacy_dir) {
        Ok(true) => log::info!("adopted the ThaFlow Guard data from {}", legacy_dir.display()),
        Ok(false) => {}
        Err(e) => log::error!("could not adopt the ThaFlow Guard data from {}: {e}", legacy_dir.display()),
    }
}
