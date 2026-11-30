//! The inspection pipeline shared by Telegram monitoring and manual scans.
//! Takes a normalised incoming message, runs the scan engine, stores the event,
//! raises alerts, quarantines when configured and notifies the UI.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Instant;

use tauri::{AppHandle, Emitter, Manager};

use crate::db::Store;
use crate::error::{AppError, AppResult};
use crate::models::*;
use crate::quarantine::Vault;
use crate::scanner::{human_size, ScanEngine};

pub const EV_EVENT: &str = "guard://event";
pub const EV_ALERT: &str = "guard://alert";
pub const EV_STATUS: &str = "guard://status";
pub const EV_TELEGRAM: &str = "guard://telegram";
pub const EV_CHATS: &str = "guard://chats";

#[derive(Debug, Clone)]
pub struct IncomingMedia {
    pub kind: MessageKind,
    pub name: Option<String>,
    pub mime: Option<String>,
    pub size: Option<u64>,
}

#[derive(Debug, Clone)]
pub struct Incoming {
    pub source: EventSource,
    pub chat_id: Option<i64>,
    pub chat_name: String,
    pub sender_id: Option<i64>,
    pub sender_name: String,
    pub message_id: Option<i32>,
    pub date: String,
    pub text: String,
    pub media: Option<IncomingMedia>,
    /// Local copy of the attachment, if one was downloaded or supplied.
    pub local_file: Option<PathBuf>,
    /// True when Guard downloaded the file itself and may move or delete it.
    pub owns_file: bool,
    pub download_error: Option<String>,
}

pub struct Guard {
    pub app: AppHandle,
    pub store: Arc<Store>,
    pub engine: Arc<ScanEngine>,
    pub vault: Vault,
    monitoring: AtomicBool,
    monitoring_since: Mutex<Option<String>>,
    pending: AtomicU64,
}

impl Guard {
    pub fn new(app: AppHandle, store: Arc<Store>, engine: Arc<ScanEngine>) -> AppResult<Self> {
        let vault = Vault::new(&store.data_dir)?;
        std::fs::create_dir_all(store.data_dir.join("incoming"))?;
        let settings = store.load_settings()?;
        engine.set_yara_enabled(settings.yara_enabled);
        Ok(Guard {
            app,
            store,
            engine,
            vault,
            monitoring: AtomicBool::new(false),
            monitoring_since: Mutex::new(None),
            pending: AtomicU64::new(0),
        })
    }

    pub fn settings(&self) -> Settings {
        self.store.load_settings().unwrap_or_default()
    }

    pub fn incoming_dir(&self) -> PathBuf {
        self.store.data_dir.join("incoming")
    }

    pub fn is_monitoring(&self) -> bool {
        self.monitoring.load(Ordering::Relaxed)
    }

    pub fn set_monitoring(&self, on: bool) {
        let was = self.monitoring.swap(on, Ordering::Relaxed);
        if on && !was {
            *self.monitoring_since.lock().unwrap() = Some(now_iso());
        }
        if !on {
            *self.monitoring_since.lock().unwrap() = None;
        }
    }

    pub fn monitoring_status(&self) -> MonitoringStatus {
        MonitoringStatus {
            active: self.is_monitoring(),
            since: self.monitoring_since.lock().unwrap().clone(),
            last_event_at: self.store.last_event_at().ok().flatten(),
            pending: self.pending.load(Ordering::Relaxed),
        }
    }

    pub fn pending_add(&self, n: i64) {
        if n >= 0 {
            self.pending.fetch_add(n as u64, Ordering::Relaxed);
        } else {
            self.pending.fetch_sub(n.unsigned_abs(), Ordering::Relaxed);
        }
    }

    pub fn should_download(&self, size: Option<u64>) -> bool {
        let s = self.settings();
        if !s.download_for_scanning {
            return false;
        }
        match size {
            Some(sz) => sz <= (s.max_file_size_mb as u64) * 1024 * 1024,
            None => true,
        }
    }

    // ---------- the pipeline

    pub fn inspect_sync(&self, msg: Incoming) -> AppResult<SecurityEvent> {
        let started = Instant::now();
        let settings = self.settings();
        if msg.source == EventSource::Telegram {
            self.store.bump("messages_inspected", 1)?;
        }

        let mut detail = StoredDetail::default();
        let mut severity = Severity::Clean;
        let mut status = ScanStatus::Scanned;
        let mut score: u32 = 0;

        // URLs in the text
        let urls = ScanEngine::extract_urls(&msg.text);
        if !urls.is_empty() {
            self.store.bump("urls_checked", urls.len() as i64)?;
        }
        for u in &urls {
            let f = ScanEngine::analyze_url(u);
            severity = Severity::worst(severity, f.verdict);
            score = score.max(f.risk_score as u32);
            detail.url_findings.push(f);
        }

        // Attachment
        let mut sha256 = None;
        let mut file_size = msg.media.as_ref().and_then(|m| m.size);
        let file_name = msg.media.as_ref().and_then(|m| m.name.clone());
        let mime = msg.media.as_ref().and_then(|m| m.mime.clone());
        let mut keep_file = false;

        if let Some(path) = msg.local_file.as_deref() {
            let store = self.store.clone();
            match self.engine.analyze_file(path, file_name.as_deref(), mime.as_deref(), &|h| store.bad_hash_label(h)) {
                Ok(v) => {
                    self.store.bump("files_scanned", 1)?;
                    sha256 = Some(v.sha256.clone());
                    file_size = Some(v.size);
                    detail.reasons.extend(v.reasons);
                    detail.scanner_results = v.scanners;
                    detail.yara_matches = v.yara;
                    detail.detected_type = v.detected_type;
                    severity = Severity::worst(severity, v.severity);
                    score = score.max(v.risk as u32);
                }
                Err(e) => {
                    status = ScanStatus::Error;
                    detail.reasons.push(format!("The file could not be scanned: {e}"));
                    severity = Severity::worst(severity, Severity::Unknown);
                }
            }
        } else if let Some(media) = &msg.media {
            if matches!(media.kind, MessageKind::Document | MessageKind::Video | MessageKind::Audio | MessageKind::Other) {
                let name = media.name.clone().unwrap_or_else(|| "unnamed file".into());
                let nv = ScanEngine::analyze_name(&name, media.mime.as_deref(), media.size);
                detail.reasons.extend(nv.reasons);
                detail.scanner_results.push(ScannerResult {
                    scanner: "Type and name heuristics".into(),
                    verdict: Severity::from_risk(nv.risk),
                    detail: "Only the file name and declared type were checked.".into(),
                    duration_ms: 0,
                });
                score = score.max(nv.risk as u32);
                let name_sev = Severity::from_risk(nv.risk);
                severity = Severity::worst(severity, if name_sev == Severity::Clean { Severity::Unknown } else { name_sev });
                status = if let Some(err) = &msg.download_error {
                    detail.reasons.push(format!("Download for scanning failed: {err}"));
                    ScanStatus::Error
                } else {
                    detail.reasons.push(match media.size {
                        Some(sz) if sz > (settings.max_file_size_mb as u64) * 1024 * 1024 => {
                            format!("File ({}) is above the {} MB scan limit; its content was not inspected.", human_size(sz), settings.max_file_size_mb)
                        }
                        _ => "Content download is turned off in Settings; only metadata was checked.".into(),
                    });
                    ScanStatus::Unscanned
                };
            }
        }

        detail.risk_score = score.min(100) as u8;
        if !msg.text.is_empty() {
            let snippet: String = msg.text.chars().take(400).collect();
            detail.message_text = Some(snippet);
        }

        let kind = msg
            .media
            .as_ref()
            .map(|m| m.kind)
            .unwrap_or(if urls.is_empty() { MessageKind::Text } else { MessageKind::Link });

        let summary = build_summary(severity, status, kind, file_name.as_deref(), &urls, &detail);

        let event = SecurityEvent {
            id: uuid::Uuid::new_v4().to_string(),
            source: msg.source,
            chat_id: msg.chat_id,
            chat_name: msg.chat_name.clone(),
            sender_id: msg.sender_id,
            sender_name: msg.sender_name.clone(),
            message_id: msg.message_id,
            message_kind: kind,
            severity,
            status,
            summary,
            file_name: file_name.clone(),
            file_size,
            mime_type: mime,
            sha256: sha256.clone(),
            urls: urls.clone(),
            detected_at: msg.date.clone(),
            quarantine_id: None,
        };

        // Keep the downloaded copy when it is evidence; manual scans never own the file.
        if msg.local_file.is_some() && (!msg.owns_file || severity.rank() >= Severity::Suspicious.rank()) {
            keep_file = true;
        }
        let file_path_str = if keep_file { msg.local_file.as_ref().map(|p| p.to_string_lossy().to_string()) } else { None };
        self.store.insert_event(&event, &detail, file_path_str.as_deref())?;

        if msg.local_file.is_some() || !urls.is_empty() || msg.source != EventSource::Telegram {
            let target = file_name
                .clone()
                .or_else(|| urls.first().cloned())
                .or_else(|| msg.local_file.as_ref().map(|p| p.to_string_lossy().to_string()))
                .unwrap_or_else(|| msg.chat_name.clone());
            self.store.insert_scan(&ScanRecord {
                id: uuid::Uuid::new_v4().to_string(),
                source: msg.source,
                target,
                severity,
                summary: event.summary.clone(),
                sha256: sha256.clone(),
                size: file_size,
                scanned_at: now_iso(),
                duration_ms: started.elapsed().as_millis() as u64,
                event_id: Some(event.id.clone()),
            })?;
        }

        if let Some(chat_id) = msg.chat_id {
            let preview = if let Some(n) = &file_name { format!("📎 {n}") } else { msg.text.chars().take(80).collect() };
            let _ = self.store.touch_chat(chat_id, &msg.date, Some(&preview));
        }

        let mut final_event = event.clone();

        // Alerts and quarantine
        if severity.rank() >= Severity::Suspicious.rank() {
            let alert = Alert {
                id: uuid::Uuid::new_v4().to_string(),
                event_id: event.id.clone(),
                severity,
                title: match severity {
                    Severity::Malicious => format!("Threat blocked in {}", msg.chat_name),
                    _ => format!("Suspicious content in {}", msg.chat_name),
                },
                detail: event.summary.clone(),
                chat_name: msg.chat_name.clone(),
                file_name: file_name.clone(),
                created_at: now_iso(),
                acknowledged: false,
            };
            self.store.insert_alert(&alert)?;
            let _ = self.app.emit(EV_ALERT, &alert);
            let notify = match severity {
                Severity::Malicious => settings.notify_on_malicious,
                _ => settings.notify_on_suspicious,
            };
            if notify {
                self.notify(&alert.title, &alert.detail);
            }

            if severity == Severity::Malicious && msg.owns_file && settings.auto_quarantine_malicious {
                if let Some(path) = msg.local_file.as_deref() {
                    let reason = detail.reasons.first().cloned().unwrap_or_else(|| "Malicious content detected".into());
                    match self.vault.quarantine(&self.store, &event, path, &reason, None) {
                        Ok(item) => final_event.quarantine_id = Some(item.id),
                        Err(e) => log::error!("auto-quarantine failed: {e}"),
                    }
                }
            }
        }

        // Clean downloads are not kept around.
        if msg.owns_file && !keep_file {
            if let Some(p) = &msg.local_file {
                let _ = std::fs::remove_file(p);
            }
        }

        let _ = self.app.emit(EV_EVENT, &final_event);
        emit_full_status(&self.app);
        Ok(final_event)
    }

    pub fn scan_file_manual(&self, path: &Path) -> AppResult<EventDetail> {
        if !path.is_file() {
            return Err(AppError::NotFound(format!("file {}", path.display())));
        }
        let meta = std::fs::metadata(path)?;
        let name = path.file_name().map(|n| n.to_string_lossy().to_string());
        let event = self.inspect_sync(Incoming {
            source: EventSource::ManualFile,
            chat_id: None,
            chat_name: "Manual scan".into(),
            sender_id: None,
            sender_name: "You".into(),
            message_id: None,
            date: now_iso(),
            text: String::new(),
            media: Some(IncomingMedia { kind: MessageKind::Document, name, mime: None, size: Some(meta.len()) }),
            local_file: Some(path.to_path_buf()),
            owns_file: false,
            download_error: None,
        })?;
        self.event_detail(&event.id)
    }

    pub fn scan_url_manual(&self, url: &str) -> AppResult<EventDetail> {
        let trimmed = url.trim();
        if trimmed.is_empty() {
            return Err(AppError::Message("Enter a link to check.".into()));
        }
        let text = if ScanEngine::extract_urls(trimmed).is_empty() { format!("https://{trimmed}") } else { trimmed.to_string() };
        let event = self.inspect_sync(Incoming {
            source: EventSource::ManualUrl,
            chat_id: None,
            chat_name: "Manual check".into(),
            sender_id: None,
            sender_name: "You".into(),
            message_id: None,
            date: now_iso(),
            text,
            media: None,
            local_file: None,
            owns_file: false,
            download_error: None,
        })?;
        self.event_detail(&event.id)
    }

    pub fn event_detail(&self, id: &str) -> AppResult<EventDetail> {
        let (event, detail, file_path) = self
            .store
            .get_event_detail(id)?
            .ok_or_else(|| AppError::NotFound(format!("event {id}")))?;
        let quarantine = match &event.quarantine_id {
            Some(q) => self.store.get_quarantine(q)?,
            None => self.store.get_quarantine_for_event(&event.id)?,
        };
        let has_file = event.file_name.is_some();
        let quarantined = quarantine.as_ref().map(|q| q.status == QuarantineStatus::Quarantined).unwrap_or(false);
        let file_available = file_path.as_ref().map(|p| Path::new(p).exists()).unwrap_or(false);
        Ok(EventDetail {
            risk_label: ScanEngine::risk_label(detail.risk_score),
            recommended_action: ScanEngine::recommended_action(event.severity, has_file, quarantined),
            event,
            detail,
            quarantine,
            file_path,
            file_available,
        })
    }

    pub fn quarantine_event(&self, event_id: &str) -> AppResult<QuarantineItem> {
        let (event, detail, file_path) = self
            .store
            .get_event_detail(event_id)?
            .ok_or_else(|| AppError::NotFound(format!("event {event_id}")))?;
        if let Some(existing) = self.store.get_quarantine_for_event(event_id)? {
            if existing.status == QuarantineStatus::Quarantined {
                return Ok(existing);
            }
        }
        let path = file_path.ok_or_else(|| AppError::Message("No local copy of this file is available to quarantine.".into()))?;
        let reason = detail.reasons.first().cloned().unwrap_or_else(|| "Quarantined by the user".into());
        let original = if event.source == EventSource::ManualFile { Some(Path::new(&path)) } else { None };
        let item = self.vault.quarantine(&self.store, &event, Path::new(&path), &reason, original)?;
        emit_full_status(&self.app);
        Ok(item)
    }

    pub fn protection_status(&self, telegram: TelegramStatus) -> ProtectionStatus {
        let counters = self.store.counters().unwrap_or_default();
        let monitoring = self.monitoring_status();
        let connected = telegram.state == TelegramState::Connected;
        let (level, headline, detail) = if !telegram.backend_available {
            (ProtectionLevel::Unprotected, "Telegram Shield unavailable".to_string(), "This build has no Telegram client. Manual file and link scanning still works.".to_string())
        } else if !connected {
            (ProtectionLevel::Unprotected, "Not protected".to_string(), "Connect your Telegram account to start watching your chats.".to_string())
        } else if !monitoring.active {
            (ProtectionLevel::Paused, "Monitoring paused".to_string(), "Telegram is connected but new messages are not being inspected.".to_string())
        } else if counters.monitored_chats == 0 {
            (ProtectionLevel::Attention, "No chats monitored".to_string(), "Monitoring is on, but every chat is ignored or hidden. Choose chats to monitor.".to_string())
        } else if counters.open_alerts > 0 {
            let n = counters.open_alerts;
            (ProtectionLevel::Attention, "Needs attention".to_string(), format!("{n} unreviewed alert{} waiting in Security Alerts.", if n == 1 { "" } else { "s" }))
        } else {
            let n = counters.monitored_chats;
            (ProtectionLevel::Protected, "Protected".to_string(), format!("Watching {n} chat{} for dangerous files and links.", if n == 1 { "" } else { "s" }))
        };
        ProtectionStatus { level, headline, detail, telegram, monitoring, counters, updated_at: now_iso() }
    }

    fn notify(&self, title: &str, body: &str) {
        use tauri_plugin_notification::NotificationExt;
        if let Err(e) = self.app.notification().builder().title(title).body(body).show() {
            log::warn!("notification failed: {e}");
        }
    }
}

fn build_summary(
    severity: Severity,
    status: ScanStatus,
    kind: MessageKind,
    file_name: Option<&str>,
    urls: &[String],
    detail: &StoredDetail,
) -> String {
    let subject = match (file_name, urls.len()) {
        (Some(n), _) => format!("File \"{n}\""),
        (None, 1) => "Link".to_string(),
        (None, n) if n > 1 => format!("{n} links"),
        _ => match kind {
            MessageKind::Photo => "Photo".to_string(),
            MessageKind::Sticker => "Sticker".to_string(),
            MessageKind::Voice => "Voice message".to_string(),
            MessageKind::Contact => "Contact card".to_string(),
            _ => "Message".to_string(),
        },
    };
    match severity {
        Severity::Malicious => {
            let why = detail.reasons.first().cloned().unwrap_or_else(|| "malicious indicators found".into());
            format!("{subject} is malicious: {}", trim_dot(&why))
        }
        Severity::Suspicious => {
            let why = detail.reasons.first().cloned().unwrap_or_else(|| "suspicious indicators found".into());
            format!("{subject} looks suspicious: {}", trim_dot(&why))
        }
        Severity::Unknown => match status {
            ScanStatus::Error => format!("{subject} could not be scanned"),
            _ => format!("{subject} was not inspected (metadata only)"),
        },
        Severity::Clean => format!("{subject}: no threats detected"),
    }
}

fn trim_dot(s: &str) -> String {
    let t = s.trim_end_matches('.');
    let mut c = t.chars();
    match c.next() {
        Some(f) => f.to_lowercase().collect::<String>() + c.as_str(),
        None => String::new(),
    }
}

/// Push the whole protection picture to the UI. Looks the app state up lazily
/// so the monitor does not need a reference back to the Telegram service.
pub fn emit_full_status(app: &AppHandle) {
    if let Some(state) = app.try_state::<Arc<crate::AppState>>() {
        let ts = state.telegram.status();
        let ps = state.guard.protection_status(ts.clone());
        let _ = app.emit(EV_TELEGRAM, &ts);
        let _ = app.emit(EV_STATUS, &ps);
    }
}
