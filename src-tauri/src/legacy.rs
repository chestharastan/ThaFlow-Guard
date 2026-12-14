//! ThaFlow used to be "ThaFlow Guard", with the identifier `com.thareah.thaflow.guard`. The
//! identifier names the data folder, so after the rename the app would start empty: no Telegram
//! session, no API credentials, no history, no quarantine vault.
//!
//! On the first launch under the new identifier the old folder's data is copied over. It is a
//! copy, never a move: the old folder is left exactly as it was.

use std::fs;
use std::path::Path;

use rusqlite::Connection;

use crate::error::AppResult;

pub const IDENTIFIER: &str = "com.thareah.thaflow";
pub const LEGACY_IDENTIFIER: &str = "com.thareah.thaflow.guard";

const DB: &str = "guard.db";
const DB_PARTIAL: &str = "guard.db.adopting";
/// Folders that hold the user's data. `incoming` (downloads being scanned) is temporary and stays behind.
const DATA_DIRS: [&str; 1] = ["quarantine"];

/// Copies the old app's data into `data_dir` when `data_dir` has no database yet.
/// Returns true when data was adopted.
pub fn adopt_legacy_data(data_dir: &Path, legacy_dir: &Path) -> AppResult<bool> {
    let legacy_db = legacy_dir.join(DB);
    if data_dir.join(DB).exists() || !legacy_db.is_file() {
        return Ok(false);
    }
    fs::create_dir_all(data_dir)?;

    // The old app may still be open and writing. VACUUM INTO takes one consistent snapshot of the
    // database, write-ahead log included, which a plain file copy cannot promise.
    let partial = data_dir.join(DB_PARTIAL);
    if partial.exists() {
        fs::remove_file(&partial)?;
    }
    {
        let conn = Connection::open(&legacy_db)?;
        conn.execute("VACUUM INTO ?1", [partial.to_string_lossy().as_ref()])?;
    }

    for name in DATA_DIRS {
        let from = legacy_dir.join(name);
        if from.is_dir() {
            copy_dir(&from, &data_dir.join(name))?;
        }
    }

    // The database is put in place last: if anything above failed, the next launch starts over.
    fs::rename(&partial, data_dir.join(DB))?;
    Ok(true)
}

fn copy_dir(from: &Path, to: &Path) -> std::io::Result<()> {
    fs::create_dir_all(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let target = to.join(entry.file_name());
        let kind = entry.file_type()?;
        if kind.is_dir() {
            copy_dir(&entry.path(), &target)?;
        } else if kind.is_file() {
            fs::copy(entry.path(), &target)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("thaflow-legacy-{name}-{}-{}", std::process::id(), uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn old_app(root: &Path) -> std::path::PathBuf {
        let legacy = root.join(LEGACY_IDENTIFIER);
        fs::create_dir_all(legacy.join("quarantine")).unwrap();
        fs::create_dir_all(legacy.join("incoming")).unwrap();
        fs::write(legacy.join("quarantine").join("q1.quarantined"), b"vaulted").unwrap();
        fs::write(legacy.join("incoming").join("half-downloaded"), b"tmp").unwrap();
        legacy
    }

    #[test]
    fn adopts_the_old_data_even_while_the_old_app_has_it_open() {
        let root = scratch("adopt");
        let legacy = old_app(&root);
        // the old app, still running: WAL mode, an open connection, rows that live only in the log
        let live = Connection::open(legacy.join(DB)).unwrap();
        live.execute_batch("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; CREATE TABLE kv(k TEXT PRIMARY KEY, v TEXT); INSERT INTO kv VALUES('session','auth-key');").unwrap();
        assert!(legacy.join("guard.db-wal").exists());

        let data = root.join(IDENTIFIER);
        assert!(adopt_legacy_data(&data, &legacy).unwrap());

        let copy = Connection::open(data.join(DB)).unwrap();
        let v: String = copy.query_row("SELECT v FROM kv WHERE k='session'", [], |r| r.get(0)).unwrap();
        assert_eq!(v, "auth-key");
        assert_eq!(fs::read(data.join("quarantine").join("q1.quarantined")).unwrap(), b"vaulted");
        assert!(!data.join("incoming").exists(), "temporary downloads are not carried over");
        assert!(!data.join(DB_PARTIAL).exists());

        // a copy, not a move
        let v: String = live.query_row("SELECT v FROM kv WHERE k='session'", [], |r| r.get(0)).unwrap();
        assert_eq!(v, "auth-key");
        assert!(legacy.join("quarantine").join("q1.quarantined").exists());
        drop(live);
        drop(copy);
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn never_touches_a_folder_that_already_has_data() {
        let root = scratch("keep");
        let legacy = old_app(&root);
        Connection::open(legacy.join(DB)).unwrap().execute_batch("CREATE TABLE kv(k TEXT, v TEXT); INSERT INTO kv VALUES('who','old');").unwrap();
        let data = root.join(IDENTIFIER);
        fs::create_dir_all(&data).unwrap();
        Connection::open(data.join(DB)).unwrap().execute_batch("CREATE TABLE kv(k TEXT, v TEXT); INSERT INTO kv VALUES('who','new');").unwrap();

        assert!(!adopt_legacy_data(&data, &legacy).unwrap());
        let v: String = Connection::open(data.join(DB)).unwrap().query_row("SELECT v FROM kv", [], |r| r.get(0)).unwrap();
        assert_eq!(v, "new");
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn nothing_to_adopt_on_a_fresh_computer() {
        let root = scratch("fresh");
        let data = root.join(IDENTIFIER);
        assert!(!adopt_legacy_data(&data, &root.join(LEGACY_IDENTIFIER)).unwrap());
        assert!(!data.exists(), "no folder is created when there is nothing to copy");
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn a_half_finished_copy_is_redone() {
        let root = scratch("retry");
        let legacy = old_app(&root);
        Connection::open(legacy.join(DB)).unwrap().execute_batch("CREATE TABLE kv(k TEXT, v TEXT); INSERT INTO kv VALUES('who','old');").unwrap();
        let data = root.join(IDENTIFIER);
        fs::create_dir_all(&data).unwrap();
        fs::write(data.join(DB_PARTIAL), b"left over from a crash").unwrap();

        assert!(adopt_legacy_data(&data, &legacy).unwrap());
        let v: String = Connection::open(data.join(DB)).unwrap().query_row("SELECT v FROM kv", [], |r| r.get(0)).unwrap();
        assert_eq!(v, "old");
        fs::remove_dir_all(&root).unwrap();
    }
}
