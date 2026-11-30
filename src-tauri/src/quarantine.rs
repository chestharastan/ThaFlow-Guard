//! The quarantine vault: a folder inside the app's data directory where
//! dangerous files are moved so nothing else on the system opens them.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use crate::db::Store;
use crate::error::{AppError, AppResult};
use crate::models::*;
use crate::scanner::hash_file;

pub struct Vault {
    dir: PathBuf,
}

impl Vault {
    pub fn new(data_dir: &Path) -> AppResult<Self> {
        let dir = data_dir.join("quarantine");
        std::fs::create_dir_all(&dir)?;
        Ok(Vault { dir })
    }

    pub fn dir(&self) -> &Path {
        &self.dir
    }

    /// Move `path` into the vault and record it. `original_path` is what the
    /// user would recognise (the message's file name for Telegram downloads,
    /// the real path for manual scans).
    pub fn quarantine(
        &self,
        store: &Arc<Store>,
        event: &SecurityEvent,
        path: &Path,
        reason: &str,
        original_path: Option<&Path>,
    ) -> AppResult<QuarantineItem> {
        if !path.exists() {
            return Err(AppError::NotFound(format!("file to quarantine: {}", path.display())));
        }
        let id = uuid::Uuid::new_v4().to_string();
        let vault_path = self.dir.join(format!("{id}.quarantined"));
        let sha256 = match &event.sha256 {
            Some(h) => h.clone(),
            None => hash_file(path)?,
        };
        let size = std::fs::metadata(path)?.len();
        move_file(path, &vault_path)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = std::fs::set_permissions(&vault_path, std::fs::Permissions::from_mode(0o400));
        }
        let item = QuarantineItem {
            id: id.clone(),
            event_id: Some(event.id.clone()),
            original_name: event
                .file_name
                .clone()
                .or_else(|| path.file_name().map(|n| n.to_string_lossy().to_string()))
                .unwrap_or_else(|| "file".into()),
            original_path: original_path.map(|p| p.to_string_lossy().to_string()),
            vault_path: vault_path.to_string_lossy().to_string(),
            sha256,
            size,
            reason: reason.to_string(),
            severity: event.severity,
            quarantined_at: now_iso(),
            status: QuarantineStatus::Quarantined,
            source_chat: if event.source == EventSource::Telegram { Some(event.chat_name.clone()) } else { None },
            restored_path: None,
        };
        store.insert_quarantine(&item)?;
        store.set_event_quarantine(&event.id, Some(&id))?;
        store.set_event_file_path(&event.id, None)?;
        Ok(item)
    }

    pub fn restore(&self, store: &Arc<Store>, id: &str, dest_dir: Option<PathBuf>) -> AppResult<QuarantineItem> {
        let mut item = store
            .get_quarantine(id)?
            .ok_or_else(|| AppError::NotFound(format!("quarantine item {id}")))?;
        if item.status != QuarantineStatus::Quarantined {
            return Err(AppError::Message("This item is no longer in quarantine.".into()));
        }
        let src = PathBuf::from(&item.vault_path);
        if !src.exists() {
            return Err(AppError::NotFound("the quarantined file is missing from the vault".into()));
        }
        let target_dir = match (&item.original_path, dest_dir) {
            (_, Some(d)) => d,
            (Some(orig), None) => {
                let p = PathBuf::from(orig);
                match p.parent() {
                    Some(parent) if parent.is_dir() => parent.to_path_buf(),
                    _ => default_restore_dir(),
                }
            }
            (None, None) => default_restore_dir(),
        };
        std::fs::create_dir_all(&target_dir)?;
        let dest = unique_path(&target_dir.join(&item.original_name));
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = std::fs::set_permissions(&src, std::fs::Permissions::from_mode(0o600));
        }
        move_file(&src, &dest)?;
        let restored = dest.to_string_lossy().to_string();
        store.update_quarantine_status(id, QuarantineStatus::Restored, Some(&restored))?;
        if let Some(ev) = &item.event_id {
            store.set_event_file_path(ev, Some(&restored))?;
        }
        item.status = QuarantineStatus::Restored;
        item.restored_path = Some(restored);
        Ok(item)
    }

    pub fn delete(&self, store: &Arc<Store>, id: &str) -> AppResult<()> {
        let item = store
            .get_quarantine(id)?
            .ok_or_else(|| AppError::NotFound(format!("quarantine item {id}")))?;
        let p = PathBuf::from(&item.vault_path);
        if p.exists() {
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                let _ = std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o600));
            }
            std::fs::remove_file(&p)?;
        }
        store.update_quarantine_status(id, QuarantineStatus::Deleted, None)?;
        Ok(())
    }
}

fn default_restore_dir() -> PathBuf {
    dirs::download_dir()
        .or_else(dirs::home_dir)
        .unwrap_or_else(std::env::temp_dir)
        .join("ThaFlow Guard restored")
}

fn unique_path(p: &Path) -> PathBuf {
    if !p.exists() {
        return p.to_path_buf();
    }
    let stem = p.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_else(|| "file".into());
    let ext = p.extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default();
    let dir = p.parent().map(|d| d.to_path_buf()).unwrap_or_default();
    for i in 1..1000 {
        let candidate = dir.join(format!("{stem} ({i}){ext}"));
        if !candidate.exists() {
            return candidate;
        }
    }
    dir.join(format!("{stem}-{}{ext}", uuid::Uuid::new_v4()))
}

pub fn move_file(from: &Path, to: &Path) -> AppResult<()> {
    if std::fs::rename(from, to).is_ok() {
        return Ok(());
    }
    std::fs::copy(from, to)?;
    std::fs::remove_file(from)?;
    Ok(())
}
