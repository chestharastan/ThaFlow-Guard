//! ThaFlow Guard — Telegram Shield. Tauri v2 backend.
//!
//! Layout:
//! - `models`     shared data types (mirrored in Angular)
//! - `db`         SQLite store
//! - `scanner`    file, name and URL analysis plus YARA
//! - `quarantine` the vault
//! - `monitor`    the inspection pipeline and status model
//! - `telegram`   connection state machine and MTProto client
//! - `commands`   the Tauri command surface

pub mod commands;
pub mod db;
pub mod error;
pub mod models;
pub mod monitor;
pub mod quarantine;
pub mod scanner;
pub mod telegram;

use std::sync::Arc;

use tauri::Manager;

use crate::db::Store;
use crate::monitor::Guard;
use crate::scanner::ScanEngine;
use crate::telegram::TelegramService;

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
        .invoke_handler(tauri::generate_handler![
            commands::get_app_info,
            commands::get_protection_status,
            commands::get_telegram_status,
            commands::telegram_connect,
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
        ])
        .run(tauri::generate_context!())
        .expect("error while running ThaFlow Guard");
}
