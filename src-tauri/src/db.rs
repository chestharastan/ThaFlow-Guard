//! SQLite store. One connection behind a mutex; every method is short and
//! synchronous. The Angular side never talks to the database directly.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use rusqlite::{params, Connection, OptionalExtension, Row};

use crate::error::{AppError, AppResult};
use crate::models::*;

pub struct Store {
    conn: Mutex<Connection>,
    pub data_dir: PathBuf,
}

const SCHEMA: &str = r#"
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS counters (key TEXT PRIMARY KEY, value INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS chats (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  kind TEXT NOT NULL,
  username TEXT,
  policy TEXT NOT NULL DEFAULT 'monitor',
  last_activity TEXT,
  last_preview TEXT,
  member_count INTEGER,
  verified INTEGER NOT NULL DEFAULT 0,
  scam INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  chat_id INTEGER,
  chat_name TEXT NOT NULL,
  sender_id INTEGER,
  sender_name TEXT NOT NULL,
  message_id INTEGER,
  message_kind TEXT NOT NULL,
  severity TEXT NOT NULL,
  status TEXT NOT NULL,
  summary TEXT NOT NULL,
  file_name TEXT,
  file_size INTEGER,
  mime_type TEXT,
  sha256 TEXT,
  urls TEXT NOT NULL DEFAULT '[]',
  detected_at TEXT NOT NULL,
  quarantine_id TEXT,
  detail TEXT NOT NULL DEFAULT '{}',
  file_path TEXT
);
CREATE INDEX IF NOT EXISTS idx_events_detected ON events(detected_at DESC);
CREATE INDEX IF NOT EXISTS idx_events_chat ON events(chat_id);
CREATE TABLE IF NOT EXISTS alerts (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  severity TEXT NOT NULL,
  title TEXT NOT NULL,
  detail TEXT NOT NULL,
  chat_name TEXT NOT NULL,
  file_name TEXT,
  created_at TEXT NOT NULL,
  acknowledged INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS quarantine (
  id TEXT PRIMARY KEY,
  event_id TEXT,
  original_name TEXT NOT NULL,
  original_path TEXT,
  vault_path TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  size INTEGER NOT NULL,
  reason TEXT NOT NULL,
  severity TEXT NOT NULL,
  quarantined_at TEXT NOT NULL,
  status TEXT NOT NULL,
  source_chat TEXT,
  restored_path TEXT
);
CREATE TABLE IF NOT EXISTS scans (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  target TEXT NOT NULL,
  severity TEXT NOT NULL,
  summary TEXT NOT NULL,
  sha256 TEXT,
  size INTEGER,
  scanned_at TEXT NOT NULL,
  duration_ms INTEGER NOT NULL,
  event_id TEXT
);
CREATE INDEX IF NOT EXISTS idx_scans_at ON scans(scanned_at DESC);
CREATE TABLE IF NOT EXISTS bad_hashes (sha256 TEXT PRIMARY KEY, label TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS tg_session (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS tg_peers (id TEXT PRIMARY KEY, info TEXT NOT NULL);
"#;

/// SHA-256 of the EICAR test file: lets anyone verify the pipeline end to end
/// without handling real malware.
pub const EICAR_SHA256: &str = "275a021bbfb6489e54d471899f7db9d1663fc695ec2fe2a2c4538aabf651fd0f";

impl Store {
    pub fn open(data_dir: &Path) -> AppResult<Self> {
        std::fs::create_dir_all(data_dir)?;
        let conn = Connection::open(data_dir.join("guard.db"))?;
        conn.execute_batch("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA foreign_keys=ON;")?;
        conn.execute_batch(SCHEMA)?;
        conn.execute(
            "INSERT OR IGNORE INTO bad_hashes(sha256,label) VALUES(?1,?2)",
            params![EICAR_SHA256, "EICAR anti-virus test file"],
        )?;
        Ok(Store { conn: Mutex::new(conn), data_dir: data_dir.to_path_buf() })
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Connection> {
        self.conn.lock().unwrap_or_else(|p| p.into_inner())
    }

    // ---------- settings

    pub fn get_setting(&self, key: &str) -> AppResult<Option<String>> {
        let conn = self.lock();
        Ok(conn
            .query_row("SELECT value FROM settings WHERE key=?1", params![key], |r| r.get(0))
            .optional()?)
    }

    pub fn set_setting(&self, key: &str, value: &str) -> AppResult<()> {
        let conn = self.lock();
        conn.execute(
            "INSERT INTO settings(key,value) VALUES(?1,?2) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            params![key, value],
        )?;
        Ok(())
    }

    pub fn delete_setting(&self, key: &str) -> AppResult<()> {
        self.lock().execute("DELETE FROM settings WHERE key=?1", params![key])?;
        Ok(())
    }

    pub fn load_settings(&self) -> AppResult<Settings> {
        match self.get_setting("settings")? {
            Some(json) => Ok(serde_json::from_str(&json).unwrap_or_default()),
            None => Ok(Settings::default()),
        }
    }

    pub fn save_settings(&self, settings: &Settings) -> AppResult<()> {
        self.set_setting("settings", &serde_json::to_string(settings)?)
    }

    // ---------- counters

    pub fn bump(&self, key: &str, by: i64) -> AppResult<()> {
        self.lock().execute(
            "INSERT INTO counters(key,value) VALUES(?1,?2) ON CONFLICT(key) DO UPDATE SET value=value+excluded.value",
            params![key, by],
        )?;
        Ok(())
    }

    fn counter(conn: &Connection, key: &str) -> i64 {
        conn.query_row("SELECT value FROM counters WHERE key=?1", params![key], |r| r.get(0))
            .unwrap_or(0)
    }

    pub fn counters(&self) -> AppResult<Counters> {
        let conn = self.lock();
        let monitored: i64 = conn.query_row(
            "SELECT COUNT(*) FROM chats WHERE policy='monitor'",
            [],
            |r| r.get(0),
        )?;
        let suspicious: i64 = conn.query_row(
            "SELECT COUNT(*) FROM events WHERE severity='suspicious'",
            [],
            |r| r.get(0),
        )?;
        let malicious: i64 = conn.query_row(
            "SELECT COUNT(*) FROM events WHERE severity='malicious'",
            [],
            |r| r.get(0),
        )?;
        let quarantined: i64 = conn.query_row(
            "SELECT COUNT(*) FROM quarantine WHERE status='quarantined'",
            [],
            |r| r.get(0),
        )?;
        let open_alerts: i64 =
            conn.query_row("SELECT COUNT(*) FROM alerts WHERE acknowledged=0", [], |r| r.get(0))?;
        Ok(Counters {
            monitored_chats: monitored,
            messages_inspected: Self::counter(&conn, "messages_inspected"),
            files_scanned: Self::counter(&conn, "files_scanned"),
            urls_checked: Self::counter(&conn, "urls_checked"),
            suspicious_events: suspicious,
            confirmed_threats: malicious,
            quarantined,
            open_alerts,
        })
    }

    // ---------- chats

    pub fn upsert_chat(&self, chat: &ChatUpsert, default_policy: ChatPolicy) -> AppResult<()> {
        let conn = self.lock();
        conn.execute(
            r#"INSERT INTO chats(id,title,kind,username,policy,last_activity,last_preview,member_count,verified,scam,updated_at)
               VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11)
               ON CONFLICT(id) DO UPDATE SET
                 title=excluded.title, kind=excluded.kind, username=excluded.username,
                 last_activity=COALESCE(excluded.last_activity, chats.last_activity),
                 last_preview=COALESCE(excluded.last_preview, chats.last_preview),
                 member_count=COALESCE(excluded.member_count, chats.member_count),
                 verified=excluded.verified, scam=excluded.scam, updated_at=excluded.updated_at"#,
            params![
                chat.id,
                chat.title,
                chat.kind.as_str(),
                chat.username,
                default_policy.as_str(),
                chat.last_activity,
                chat.last_preview,
                chat.member_count,
                chat.verified as i64,
                chat.scam as i64,
                now_iso()
            ],
        )?;
        Ok(())
    }

    fn row_to_chat(r: &Row<'_>) -> rusqlite::Result<Chat> {
        let title: String = r.get("title")?;
        let kind: String = r.get("kind")?;
        let policy: String = r.get("policy")?;
        Ok(Chat {
            id: r.get("id")?,
            initials: initials_for(&title),
            title,
            kind: ChatKind::parse(&kind),
            username: r.get("username")?,
            policy: ChatPolicy::parse(&policy),
            last_activity: r.get("last_activity")?,
            last_preview: r.get("last_preview")?,
            member_count: r.get("member_count")?,
            verified: r.get::<_, i64>("verified")? != 0,
            scam: r.get::<_, i64>("scam")? != 0,
            event_count: r.get("event_count")?,
            threat_count: r.get("threat_count")?,
        })
    }

    const CHAT_SELECT: &'static str = r#"
        SELECT c.*,
          (SELECT COUNT(*) FROM events e WHERE e.chat_id=c.id) AS event_count,
          (SELECT COUNT(*) FROM events e WHERE e.chat_id=c.id AND e.severity IN ('suspicious','malicious')) AS threat_count
        FROM chats c"#;

    pub fn list_chats(&self, include_hidden: bool) -> AppResult<Vec<Chat>> {
        let conn = self.lock();
        let sql = format!(
            "{} {} ORDER BY COALESCE(c.last_activity,'') DESC, c.title COLLATE NOCASE",
            Self::CHAT_SELECT,
            if include_hidden { "" } else { "WHERE c.policy<>'hide'" }
        );
        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt.query_map([], Self::row_to_chat)?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    }

    pub fn get_chat(&self, id: i64) -> AppResult<Option<Chat>> {
        let conn = self.lock();
        let sql = format!("{} WHERE c.id=?1", Self::CHAT_SELECT);
        Ok(conn.query_row(&sql, params![id], Self::row_to_chat).optional()?)
    }

    pub fn chat_policy(&self, id: i64) -> AppResult<Option<ChatPolicy>> {
        let conn = self.lock();
        let p: Option<String> = conn
            .query_row("SELECT policy FROM chats WHERE id=?1", params![id], |r| r.get(0))
            .optional()?;
        Ok(p.map(|s| ChatPolicy::parse(&s)))
    }

    pub fn set_chat_policy(&self, ids: &[i64], policy: ChatPolicy) -> AppResult<usize> {
        let mut conn = self.lock();
        let tx = conn.transaction()?;
        let mut n = 0;
        for id in ids {
            n += tx.execute(
                "UPDATE chats SET policy=?1, updated_at=?2 WHERE id=?3",
                params![policy.as_str(), now_iso(), id],
            )?;
        }
        tx.commit()?;
        Ok(n)
    }

    pub fn chat_counts(&self) -> AppResult<(i64, i64, i64)> {
        let conn = self.lock();
        let f = |p: &str| -> rusqlite::Result<i64> {
            conn.query_row("SELECT COUNT(*) FROM chats WHERE policy=?1", params![p], |r| r.get(0))
        };
        Ok((f("monitor")?, f("ignore")?, f("hide")?))
    }

    pub fn touch_chat(&self, id: i64, when: &str, preview: Option<&str>) -> AppResult<()> {
        self.lock().execute(
            "UPDATE chats SET last_activity=?1, last_preview=COALESCE(?2,last_preview) WHERE id=?3",
            params![when, preview, id],
        )?;
        Ok(())
    }

    pub fn clear_chats(&self) -> AppResult<()> {
        self.lock().execute("DELETE FROM chats", [])?;
        Ok(())
    }

    // ---------- events

    pub fn insert_event(
        &self,
        ev: &SecurityEvent,
        detail: &StoredDetail,
        file_path: Option<&str>,
    ) -> AppResult<()> {
        let conn = self.lock();
        conn.execute(
            r#"INSERT INTO events(id,source,chat_id,chat_name,sender_id,sender_name,message_id,message_kind,severity,status,
                summary,file_name,file_size,mime_type,sha256,urls,detected_at,quarantine_id,detail,file_path)
               VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19,?20)"#,
            params![
                ev.id,
                ev.source.as_str(),
                ev.chat_id,
                ev.chat_name,
                ev.sender_id,
                ev.sender_name,
                ev.message_id,
                ev.message_kind.as_str(),
                ev.severity.as_str(),
                ev.status.as_str(),
                ev.summary,
                ev.file_name,
                ev.file_size.map(|v| v as i64),
                ev.mime_type,
                ev.sha256,
                serde_json::to_string(&ev.urls)?,
                ev.detected_at,
                ev.quarantine_id,
                serde_json::to_string(detail)?,
                file_path
            ],
        )?;
        Ok(())
    }

    fn row_to_event(r: &Row<'_>) -> rusqlite::Result<SecurityEvent> {
        let source: String = r.get("source")?;
        let kind: String = r.get("message_kind")?;
        let severity: String = r.get("severity")?;
        let status: String = r.get("status")?;
        let urls: String = r.get("urls")?;
        Ok(SecurityEvent {
            id: r.get("id")?,
            source: EventSource::parse(&source),
            chat_id: r.get("chat_id")?,
            chat_name: r.get("chat_name")?,
            sender_id: r.get("sender_id")?,
            sender_name: r.get("sender_name")?,
            message_id: r.get("message_id")?,
            message_kind: MessageKind::parse(&kind),
            severity: Severity::parse(&severity),
            status: ScanStatus::parse(&status),
            summary: r.get("summary")?,
            file_name: r.get("file_name")?,
            file_size: r.get::<_, Option<i64>>("file_size")?.map(|v| v as u64),
            mime_type: r.get("mime_type")?,
            sha256: r.get("sha256")?,
            urls: serde_json::from_str(&urls).unwrap_or_default(),
            detected_at: r.get("detected_at")?,
            quarantine_id: r.get("quarantine_id")?,
        })
    }

    pub fn list_events(&self, f: &EventFilter) -> AppResult<Vec<SecurityEvent>> {
        let conn = self.lock();
        let mut sql = String::from("SELECT * FROM events WHERE 1=1");
        let mut args: Vec<Box<dyn rusqlite::types::ToSql>> = Vec::new();
        if let Some(sev) = f.severity {
            sql.push_str(" AND severity=?");
            args.push(Box::new(sev.as_str().to_string()));
        }
        if let Some(src) = f.source {
            sql.push_str(" AND source=?");
            args.push(Box::new(src.as_str().to_string()));
        }
        if let Some(chat) = f.chat_id {
            sql.push_str(" AND chat_id=?");
            args.push(Box::new(chat));
        }
        if f.only_threats {
            sql.push_str(" AND severity IN ('suspicious','malicious')");
        }
        if let Some(q) = f.query.as_ref().map(|q| q.trim()).filter(|q| !q.is_empty()) {
            sql.push_str(" AND (chat_name LIKE ? OR sender_name LIKE ? OR summary LIKE ? OR file_name LIKE ? OR urls LIKE ? OR sha256 LIKE ?)");
            let like = format!("%{q}%");
            for _ in 0..6 {
                args.push(Box::new(like.clone()));
            }
        }
        sql.push_str(" ORDER BY detected_at DESC LIMIT ? OFFSET ?");
        args.push(Box::new(f.limit.unwrap_or(200).min(1000) as i64));
        args.push(Box::new(f.offset.unwrap_or(0) as i64));
        let mut stmt = conn.prepare(&sql)?;
        let refs: Vec<&dyn rusqlite::types::ToSql> = args.iter().map(|a| a.as_ref()).collect();
        let rows = stmt.query_map(refs.as_slice(), Self::row_to_event)?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    }

    pub fn get_event(&self, id: &str) -> AppResult<Option<SecurityEvent>> {
        let conn = self.lock();
        Ok(conn
            .query_row("SELECT * FROM events WHERE id=?1", params![id], Self::row_to_event)
            .optional()?)
    }

    pub fn get_event_detail(
        &self,
        id: &str,
    ) -> AppResult<Option<(SecurityEvent, StoredDetail, Option<String>)>> {
        let conn = self.lock();
        conn.query_row("SELECT * FROM events WHERE id=?1", params![id], |r| {
            let ev = Self::row_to_event(r)?;
            let detail: String = r.get("detail")?;
            let path: Option<String> = r.get("file_path")?;
            Ok((ev, serde_json::from_str(&detail).unwrap_or_default(), path))
        })
        .optional()
        .map_err(AppError::from)
    }

    pub fn set_event_quarantine(&self, event_id: &str, quarantine_id: Option<&str>) -> AppResult<()> {
        self.lock().execute(
            "UPDATE events SET quarantine_id=?1 WHERE id=?2",
            params![quarantine_id, event_id],
        )?;
        Ok(())
    }

    pub fn set_event_file_path(&self, event_id: &str, path: Option<&str>) -> AppResult<()> {
        self.lock()
            .execute("UPDATE events SET file_path=?1 WHERE id=?2", params![path, event_id])?;
        Ok(())
    }

    pub fn last_event_at(&self) -> AppResult<Option<String>> {
        let conn = self.lock();
        Ok(conn
            .query_row("SELECT MAX(detected_at) FROM events", [], |r| r.get(0))
            .optional()?
            .flatten())
    }

    // ---------- alerts

    pub fn insert_alert(&self, a: &Alert) -> AppResult<()> {
        self.lock().execute(
            "INSERT INTO alerts(id,event_id,severity,title,detail,chat_name,file_name,created_at,acknowledged) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9)",
            params![a.id, a.event_id, a.severity.as_str(), a.title, a.detail, a.chat_name, a.file_name, a.created_at, a.acknowledged as i64],
        )?;
        Ok(())
    }

    fn row_to_alert(r: &Row<'_>) -> rusqlite::Result<Alert> {
        let sev: String = r.get("severity")?;
        Ok(Alert {
            id: r.get("id")?,
            event_id: r.get("event_id")?,
            severity: Severity::parse(&sev),
            title: r.get("title")?,
            detail: r.get("detail")?,
            chat_name: r.get("chat_name")?,
            file_name: r.get("file_name")?,
            created_at: r.get("created_at")?,
            acknowledged: r.get::<_, i64>("acknowledged")? != 0,
        })
    }

    pub fn list_alerts(&self, include_acknowledged: bool) -> AppResult<Vec<Alert>> {
        let conn = self.lock();
        let sql = if include_acknowledged {
            "SELECT * FROM alerts ORDER BY created_at DESC LIMIT 500"
        } else {
            "SELECT * FROM alerts WHERE acknowledged=0 ORDER BY created_at DESC LIMIT 500"
        };
        let mut stmt = conn.prepare(sql)?;
        let rows = stmt.query_map([], Self::row_to_alert)?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    }

    pub fn acknowledge_alert(&self, id: &str) -> AppResult<()> {
        self.lock().execute("UPDATE alerts SET acknowledged=1 WHERE id=?1", params![id])?;
        Ok(())
    }

    pub fn acknowledge_all_alerts(&self) -> AppResult<()> {
        self.lock().execute("UPDATE alerts SET acknowledged=1", [])?;
        Ok(())
    }

    // ---------- quarantine

    pub fn insert_quarantine(&self, q: &QuarantineItem) -> AppResult<()> {
        self.lock().execute(
            r#"INSERT INTO quarantine(id,event_id,original_name,original_path,vault_path,sha256,size,reason,severity,quarantined_at,status,source_chat,restored_path)
               VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13)"#,
            params![q.id, q.event_id, q.original_name, q.original_path, q.vault_path, q.sha256, q.size as i64, q.reason, q.severity.as_str(), q.quarantined_at, q.status.as_str(), q.source_chat, q.restored_path],
        )?;
        Ok(())
    }

    fn row_to_quarantine(r: &Row<'_>) -> rusqlite::Result<QuarantineItem> {
        let sev: String = r.get("severity")?;
        let status: String = r.get("status")?;
        Ok(QuarantineItem {
            id: r.get("id")?,
            event_id: r.get("event_id")?,
            original_name: r.get("original_name")?,
            original_path: r.get("original_path")?,
            vault_path: r.get("vault_path")?,
            sha256: r.get("sha256")?,
            size: r.get::<_, i64>("size")? as u64,
            reason: r.get("reason")?,
            severity: Severity::parse(&sev),
            quarantined_at: r.get("quarantined_at")?,
            status: QuarantineStatus::parse(&status),
            source_chat: r.get("source_chat")?,
            restored_path: r.get("restored_path")?,
        })
    }

    pub fn list_quarantine(&self) -> AppResult<Vec<QuarantineItem>> {
        let conn = self.lock();
        let mut stmt = conn.prepare("SELECT * FROM quarantine ORDER BY quarantined_at DESC")?;
        let rows = stmt.query_map([], Self::row_to_quarantine)?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    }

    pub fn get_quarantine(&self, id: &str) -> AppResult<Option<QuarantineItem>> {
        let conn = self.lock();
        Ok(conn
            .query_row("SELECT * FROM quarantine WHERE id=?1", params![id], Self::row_to_quarantine)
            .optional()?)
    }

    pub fn get_quarantine_for_event(&self, event_id: &str) -> AppResult<Option<QuarantineItem>> {
        let conn = self.lock();
        Ok(conn
            .query_row(
                "SELECT * FROM quarantine WHERE event_id=?1 ORDER BY quarantined_at DESC LIMIT 1",
                params![event_id],
                Self::row_to_quarantine,
            )
            .optional()?)
    }

    pub fn update_quarantine_status(
        &self,
        id: &str,
        status: QuarantineStatus,
        restored_path: Option<&str>,
    ) -> AppResult<()> {
        self.lock().execute(
            "UPDATE quarantine SET status=?1, restored_path=COALESCE(?2,restored_path) WHERE id=?3",
            params![status.as_str(), restored_path, id],
        )?;
        Ok(())
    }

    // ---------- scans

    pub fn insert_scan(&self, s: &ScanRecord) -> AppResult<()> {
        self.lock().execute(
            "INSERT INTO scans(id,source,target,severity,summary,sha256,size,scanned_at,duration_ms,event_id) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",
            params![s.id, s.source.as_str(), s.target, s.severity.as_str(), s.summary, s.sha256, s.size.map(|v| v as i64), s.scanned_at, s.duration_ms as i64, s.event_id],
        )?;
        Ok(())
    }

    pub fn list_scans(&self, limit: u32) -> AppResult<Vec<ScanRecord>> {
        let conn = self.lock();
        let mut stmt = conn.prepare("SELECT * FROM scans ORDER BY scanned_at DESC LIMIT ?1")?;
        let rows = stmt.query_map(params![limit.min(2000) as i64], |r| {
            let source: String = r.get("source")?;
            let sev: String = r.get("severity")?;
            Ok(ScanRecord {
                id: r.get("id")?,
                source: EventSource::parse(&source),
                target: r.get("target")?,
                severity: Severity::parse(&sev),
                summary: r.get("summary")?,
                sha256: r.get("sha256")?,
                size: r.get::<_, Option<i64>>("size")?.map(|v| v as u64),
                scanned_at: r.get("scanned_at")?,
                duration_ms: r.get::<_, i64>("duration_ms")? as u64,
                event_id: r.get("event_id")?,
            })
        })?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    }

    // ---------- hash reputation (local only — nothing leaves the device)

    pub fn bad_hash_label(&self, sha256: &str) -> Option<String> {
        let conn = self.lock();
        conn.query_row("SELECT label FROM bad_hashes WHERE sha256=?1", params![sha256], |r| r.get(0))
            .optional()
            .ok()
            .flatten()
    }

    pub fn add_bad_hash(&self, sha256: &str, label: &str) -> AppResult<()> {
        self.lock().execute(
            "INSERT OR REPLACE INTO bad_hashes(sha256,label) VALUES(?1,?2)",
            params![sha256, label],
        )?;
        Ok(())
    }

    // ---------- housekeeping

    pub fn clear_history(&self) -> AppResult<()> {
        let conn = self.lock();
        conn.execute_batch("DELETE FROM events; DELETE FROM alerts; DELETE FROM scans; DELETE FROM counters;")?;
        Ok(())
    }

    pub fn prune_older_than(&self, days: u32) -> AppResult<usize> {
        if days == 0 {
            return Ok(0);
        }
        let cutoff = (chrono::Utc::now() - chrono::Duration::days(days as i64))
            .to_rfc3339_opts(chrono::SecondsFormat::Secs, true);
        let conn = self.lock();
        let n = conn.execute("DELETE FROM events WHERE detected_at < ?1 AND quarantine_id IS NULL", params![cutoff])?;
        conn.execute("DELETE FROM scans WHERE scanned_at < ?1", params![cutoff])?;
        conn.execute("DELETE FROM alerts WHERE created_at < ?1 AND acknowledged=1", params![cutoff])?;
        Ok(n)
    }

    // ---------- Telegram session persistence (consumed by telegram::session)

    pub fn tg_get(&self, key: &str) -> AppResult<Option<String>> {
        let conn = self.lock();
        Ok(conn
            .query_row("SELECT value FROM tg_session WHERE key=?1", params![key], |r| r.get(0))
            .optional()?)
    }

    pub fn tg_set(&self, key: &str, value: &str) -> AppResult<()> {
        self.lock().execute(
            "INSERT INTO tg_session(key,value) VALUES(?1,?2) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            params![key, value],
        )?;
        Ok(())
    }

    pub fn tg_peer_get(&self, id: &str) -> AppResult<Option<String>> {
        let conn = self.lock();
        Ok(conn
            .query_row("SELECT info FROM tg_peers WHERE id=?1", params![id], |r| r.get(0))
            .optional()?)
    }

    pub fn tg_peers_all(&self) -> AppResult<Vec<String>> {
        let conn = self.lock();
        let mut stmt = conn.prepare("SELECT info FROM tg_peers")?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    }

    pub fn tg_peer_set(&self, id: &str, info: &str) -> AppResult<()> {
        self.lock().execute(
            "INSERT INTO tg_peers(id,info) VALUES(?1,?2) ON CONFLICT(id) DO UPDATE SET info=excluded.info",
            params![id, info],
        )?;
        Ok(())
    }

    pub fn tg_clear(&self) -> AppResult<()> {
        self.lock().execute_batch("DELETE FROM tg_session; DELETE FROM tg_peers;")?;
        Ok(())
    }

    pub fn tg_has_session(&self) -> bool {
        self.tg_get("state").ok().flatten().is_some()
    }
}
