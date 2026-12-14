//! Data shared between the Rust backend and the Angular frontend.
//! Every struct serialises with camelCase keys; the TypeScript interfaces in
//! `src/app/core/models.ts` mirror these one to one.

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

pub fn now_iso() -> String {
    Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}

pub fn iso_from_unix(secs: i64) -> String {
    DateTime::<Utc>::from_timestamp(secs, 0)
        .map(|d| d.to_rfc3339_opts(chrono::SecondsFormat::Secs, true))
        .unwrap_or_else(now_iso)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum Severity {
    Clean,
    Suspicious,
    Malicious,
    #[default]
    Unknown,
}

impl Severity {
    pub fn as_str(self) -> &'static str {
        match self {
            Severity::Clean => "clean",
            Severity::Suspicious => "suspicious",
            Severity::Malicious => "malicious",
            Severity::Unknown => "unknown",
        }
    }
    pub fn parse(s: &str) -> Self {
        match s {
            "clean" => Severity::Clean,
            "suspicious" => Severity::Suspicious,
            "malicious" => Severity::Malicious,
            _ => Severity::Unknown,
        }
    }
    pub fn rank(self) -> u8 {
        match self {
            Severity::Clean => 0,
            Severity::Unknown => 1,
            Severity::Suspicious => 2,
            Severity::Malicious => 3,
        }
    }
    pub fn worst(a: Severity, b: Severity) -> Severity {
        if a.rank() >= b.rank() {
            a
        } else {
            b
        }
    }
    pub fn from_risk(score: u8) -> Severity {
        match score {
            0..=19 => Severity::Clean,
            20..=49 => Severity::Suspicious,
            _ => Severity::Malicious,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ChatKind {
    Private,
    Bot,
    Group,
    Supergroup,
    Channel,
}

impl ChatKind {
    pub fn as_str(self) -> &'static str {
        match self {
            ChatKind::Private => "private",
            ChatKind::Bot => "bot",
            ChatKind::Group => "group",
            ChatKind::Supergroup => "supergroup",
            ChatKind::Channel => "channel",
        }
    }
    pub fn parse(s: &str) -> Self {
        match s {
            "bot" => ChatKind::Bot,
            "group" => ChatKind::Group,
            "supergroup" => ChatKind::Supergroup,
            "channel" => ChatKind::Channel,
            _ => ChatKind::Private,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum ChatPolicy {
    #[default]
    Monitor,
    Ignore,
    Hide,
}

impl ChatPolicy {
    pub fn as_str(self) -> &'static str {
        match self {
            ChatPolicy::Monitor => "monitor",
            ChatPolicy::Ignore => "ignore",
            ChatPolicy::Hide => "hide",
        }
    }
    pub fn parse(s: &str) -> Self {
        match s {
            "ignore" => ChatPolicy::Ignore,
            "hide" => ChatPolicy::Hide,
            _ => ChatPolicy::Monitor,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum MessageKind {
    Text,
    Document,
    Photo,
    Video,
    Audio,
    Voice,
    Sticker,
    Link,
    Contact,
    #[default]
    Other,
}

impl MessageKind {
    pub fn as_str(self) -> &'static str {
        match self {
            MessageKind::Text => "text",
            MessageKind::Document => "document",
            MessageKind::Photo => "photo",
            MessageKind::Video => "video",
            MessageKind::Audio => "audio",
            MessageKind::Voice => "voice",
            MessageKind::Sticker => "sticker",
            MessageKind::Link => "link",
            MessageKind::Contact => "contact",
            MessageKind::Other => "other",
        }
    }
    pub fn parse(s: &str) -> Self {
        match s {
            "text" => MessageKind::Text,
            "document" => MessageKind::Document,
            "photo" => MessageKind::Photo,
            "video" => MessageKind::Video,
            "audio" => MessageKind::Audio,
            "voice" => MessageKind::Voice,
            "sticker" => MessageKind::Sticker,
            "link" => MessageKind::Link,
            "contact" => MessageKind::Contact,
            _ => MessageKind::Other,
        }
    }
}

/// How far the inspection got. `Unscanned` means the content itself was not
/// opened (for example a file above the size limit); only its name and metadata
/// were checked.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum ScanStatus {
    Scanned,
    #[default]
    Unscanned,
    Partial,
    Error,
}

impl ScanStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            ScanStatus::Scanned => "scanned",
            ScanStatus::Unscanned => "unscanned",
            ScanStatus::Partial => "partial",
            ScanStatus::Error => "error",
        }
    }
    pub fn parse(s: &str) -> Self {
        match s {
            "scanned" => ScanStatus::Scanned,
            "partial" => ScanStatus::Partial,
            "error" => ScanStatus::Error,
            _ => ScanStatus::Unscanned,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "kebab-case")]
pub enum EventSource {
    #[default]
    Telegram,
    ManualFile,
    ManualUrl,
}

impl EventSource {
    pub fn as_str(self) -> &'static str {
        match self {
            EventSource::Telegram => "telegram",
            EventSource::ManualFile => "manual-file",
            EventSource::ManualUrl => "manual-url",
        }
    }
    pub fn parse(s: &str) -> Self {
        match s {
            "manual-file" => EventSource::ManualFile,
            "manual-url" => EventSource::ManualUrl,
            _ => EventSource::Telegram,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SecurityEvent {
    pub id: String,
    pub source: EventSource,
    pub chat_id: Option<i64>,
    pub chat_name: String,
    pub sender_id: Option<i64>,
    pub sender_name: String,
    pub message_id: Option<i32>,
    pub message_kind: MessageKind,
    pub severity: Severity,
    pub status: ScanStatus,
    pub summary: String,
    pub file_name: Option<String>,
    pub file_size: Option<u64>,
    pub mime_type: Option<String>,
    pub sha256: Option<String>,
    pub urls: Vec<String>,
    pub detected_at: String,
    pub quarantine_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScannerResult {
    pub scanner: String,
    pub verdict: Severity,
    pub detail: String,
    pub duration_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UrlFinding {
    pub url: String,
    pub host: String,
    pub verdict: Severity,
    pub risk_score: u8,
    pub reasons: Vec<String>,
}

/// The evidence behind an event, stored as JSON next to the event row.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct StoredDetail {
    pub reasons: Vec<String>,
    pub scanner_results: Vec<ScannerResult>,
    pub yara_matches: Vec<String>,
    pub url_findings: Vec<UrlFinding>,
    pub risk_score: u8,
    pub detected_type: Option<String>,
    pub message_text: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EventDetail {
    #[serde(flatten)]
    pub event: SecurityEvent,
    #[serde(flatten)]
    pub detail: StoredDetail,
    pub risk_label: String,
    pub recommended_action: String,
    pub quarantine: Option<QuarantineItem>,
    pub file_path: Option<String>,
    pub file_available: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Chat {
    pub id: i64,
    pub title: String,
    pub kind: ChatKind,
    pub username: Option<String>,
    pub initials: String,
    pub policy: ChatPolicy,
    pub last_activity: Option<String>,
    pub last_preview: Option<String>,
    pub member_count: Option<i64>,
    pub verified: bool,
    pub scam: bool,
    pub event_count: i64,
    pub threat_count: i64,
}

/// What the Telegram client learned about a dialog; the store merges it with the
/// policy the user already chose.
#[derive(Debug, Clone)]
pub struct ChatUpsert {
    pub id: i64,
    pub title: String,
    pub kind: ChatKind,
    pub username: Option<String>,
    pub last_activity: Option<String>,
    pub last_preview: Option<String>,
    pub member_count: Option<i64>,
    pub verified: bool,
    pub scam: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum TelegramState {
    #[default]
    Disconnected,
    Connecting,
    AwaitingCode,
    AwaitingPassword,
    Connected,
    Error,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct TelegramStatus {
    pub state: TelegramState,
    pub account_name: Option<String>,
    pub username: Option<String>,
    pub phone_masked: Option<String>,
    pub last_sync: Option<String>,
    pub monitoring: bool,
    pub monitoring_since: Option<String>,
    pub monitored_chats: i64,
    pub ignored_chats: i64,
    pub hidden_chats: i64,
    pub error: Option<String>,
    pub api_configured: bool,
    pub password_hint: Option<String>,
    pub backend_available: bool,
    /// A completed login is saved on this device, so the connection can be
    /// resumed without asking for the phone number and code again.
    pub has_session: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct MonitoringStatus {
    pub active: bool,
    pub since: Option<String>,
    pub last_event_at: Option<String>,
    pub pending: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Counters {
    pub monitored_chats: i64,
    pub messages_inspected: i64,
    pub files_scanned: i64,
    pub urls_checked: i64,
    pub suspicious_events: i64,
    pub confirmed_threats: i64,
    pub quarantined: i64,
    pub open_alerts: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum ProtectionLevel {
    Protected,
    Attention,
    Paused,
    #[default]
    Unprotected,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ProtectionStatus {
    pub level: ProtectionLevel,
    pub headline: String,
    pub detail: String,
    pub telegram: TelegramStatus,
    pub monitoring: MonitoringStatus,
    pub counters: Counters,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Alert {
    pub id: String,
    pub event_id: String,
    pub severity: Severity,
    pub title: String,
    pub detail: String,
    pub chat_name: String,
    pub file_name: Option<String>,
    pub created_at: String,
    pub acknowledged: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum QuarantineStatus {
    #[default]
    Quarantined,
    Restored,
    Deleted,
}

impl QuarantineStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            QuarantineStatus::Quarantined => "quarantined",
            QuarantineStatus::Restored => "restored",
            QuarantineStatus::Deleted => "deleted",
        }
    }
    pub fn parse(s: &str) -> Self {
        match s {
            "restored" => QuarantineStatus::Restored,
            "deleted" => QuarantineStatus::Deleted,
            _ => QuarantineStatus::Quarantined,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuarantineItem {
    pub id: String,
    pub event_id: Option<String>,
    pub original_name: String,
    pub original_path: Option<String>,
    pub vault_path: String,
    pub sha256: String,
    pub size: u64,
    pub reason: String,
    pub severity: Severity,
    pub quarantined_at: String,
    pub status: QuarantineStatus,
    pub source_chat: Option<String>,
    pub restored_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanRecord {
    pub id: String,
    pub source: EventSource,
    pub target: String,
    pub severity: Severity,
    pub summary: String,
    pub sha256: Option<String>,
    pub size: Option<u64>,
    pub scanned_at: String,
    pub duration_ms: u64,
    pub event_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub start_monitoring_on_launch: bool,
    pub default_chat_policy: ChatPolicy,
    pub notify_on_suspicious: bool,
    pub notify_on_malicious: bool,
    pub auto_quarantine_malicious: bool,
    pub download_for_scanning: bool,
    pub max_file_size_mb: u32,
    pub yara_enabled: bool,
    pub keep_history_days: u32,
    pub theme: String,
    /// Read-only for the frontend: whether Telegram API credentials exist in the
    /// backend (compile-time or stored). The values themselves never leave Rust.
    pub api_configured: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            start_monitoring_on_launch: true,
            default_chat_policy: ChatPolicy::Monitor,
            notify_on_suspicious: true,
            notify_on_malicious: true,
            auto_quarantine_malicious: true,
            download_for_scanning: true,
            max_file_size_mb: 50,
            yara_enabled: true,
            keep_history_days: 90,
            theme: "system".to_string(),
            api_configured: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct EventFilter {
    pub severity: Option<Severity>,
    pub source: Option<EventSource>,
    pub chat_id: Option<i64>,
    pub query: Option<String>,
    pub only_threats: bool,
    pub limit: Option<u32>,
    pub offset: Option<u32>,
}

pub fn initials_for(title: &str) -> String {
    let mut out = String::new();
    for word in title.split_whitespace().take(2) {
        if let Some(c) = word.chars().find(|c| c.is_alphanumeric()) {
            out.extend(c.to_uppercase());
        }
    }
    if out.is_empty() {
        out.push('?');
    }
    out
}

pub fn mask_phone(phone: &str) -> String {
    let digits: Vec<char> = phone.chars().filter(|c| c.is_ascii_digit()).collect();
    if digits.len() <= 4 {
        return "•••• ••••".to_string();
    }
    let keep_front = digits.len().min(3);
    let front: String = digits[..keep_front].iter().collect();
    let back: String = digits[digits.len() - 2..].iter().collect();
    format!("+{front} ••• •• {back}")
}
