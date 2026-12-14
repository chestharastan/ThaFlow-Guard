//! Desktop bridges for the document tools (the ThaOCR pages shown inside ThaFlow).
//!
//! Those pages are a website: they save a file by "downloading" a blob and take files by HTML
//! drag and drop. A desktop webview has no downloads bar, and the window takes file drops
//! natively, so two small commands stand in:
//!
//! - `save_export`: the bytes and a suggested name go to the system save dialog. The webview
//!   never names the path; a file is only ever written where the user pointed.
//! - `read_dropped_file`: the bytes of a file the user dropped on the window. Only a path that
//!   arrived in the latest native drop can be read, and only once.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, DragDropEvent, State};
use tauri_plugin_dialog::DialogExt;

use crate::error::{AppError, AppResult};

/// Largest dropped file handed to the document tools.
pub const MAX_DROP_BYTES: u64 = 512 * 1024 * 1024;
/// More files than this in one drop is not a document drop.
const MAX_DROP_FILES: usize = 256;

/// The paths of the latest file drop on the window.
#[derive(Default)]
pub struct DroppedFiles(Mutex<Vec<PathBuf>>);

impl DroppedFiles {
    /// A new drop replaces the previous one.
    pub fn remember(&self, paths: &[PathBuf]) {
        let mut held = self.0.lock().unwrap_or_else(|e| e.into_inner());
        held.clear();
        held.extend(paths.iter().take(MAX_DROP_FILES).cloned());
    }

    /// True once for a path of the latest drop.
    pub fn take(&self, path: &Path) -> bool {
        let mut held = self.0.lock().unwrap_or_else(|e| e.into_inner());
        match held.iter().position(|p| p == path) {
            Some(i) => {
                held.swap_remove(i);
                true
            }
            None => false,
        }
    }

    /// Called for every native drag-and-drop event of the window.
    pub fn observe(&self, event: &DragDropEvent) {
        if let DragDropEvent::Drop { paths, .. } = event {
            self.remember(paths);
        }
    }
}

#[tauri::command]
pub async fn read_dropped_file(dropped: State<'_, DroppedFiles>, path: String) -> AppResult<Response> {
    let path = PathBuf::from(path);
    if !dropped.take(&path) {
        return Err("That file was not dropped on this window.".into());
    }
    let meta = tokio::fs::metadata(&path).await?;
    if !meta.is_file() {
        return Err("Only files can be dropped here, not folders.".into());
    }
    if meta.len() > MAX_DROP_BYTES {
        return Err(format!("That file is larger than {} MB.", MAX_DROP_BYTES / (1024 * 1024)).into());
    }
    Ok(Response::new(tokio::fs::read(&path).await?))
}

/// Request body: the file bytes. Header `x-file-name`: the suggested name, percent-encoded.
/// Returns the path the file was saved to, or `None` when the dialog was cancelled.
#[tauri::command]
pub async fn save_export(app: AppHandle, request: Request<'_>) -> AppResult<Option<String>> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("save_export expects the file bytes as the request body.".into());
    };
    let bytes = bytes.clone();
    let name = request
        .headers()
        .get("x-file-name")
        .and_then(|v| v.to_str().ok())
        .map(|v| safe_file_name(&percent_decode(v)))
        .unwrap_or_else(|| "download".to_string());

    let mut dialog = app.dialog().file().set_file_name(&name);
    if let Some(dir) = dirs::download_dir() {
        dialog = dialog.set_directory(dir);
    }
    if let Some(ext) = Path::new(&name).extension().and_then(|e| e.to_str()) {
        dialog = dialog.add_filter(ext.to_uppercase(), &[ext]);
    }
    // the dialog blocks until the user answers; it must not run on the main thread
    let picked = tauri::async_runtime::spawn_blocking(move || dialog.blocking_save_file())
        .await
        .map_err(|e| AppError::Message(e.to_string()))?;
    let Some(picked) = picked else { return Ok(None) };
    let path = picked.into_path().map_err(|e| AppError::Message(e.to_string()))?;
    tokio::fs::write(&path, &bytes).await?;
    Ok(Some(path.to_string_lossy().to_string()))
}

/// `encodeURIComponent` in reverse. Bytes that do not form UTF-8 are replaced, never rejected:
/// the result is only a suggestion shown in the save dialog.
fn percent_decode(input: &str) -> String {
    let raw = input.as_bytes();
    let mut out = Vec::with_capacity(raw.len());
    let mut i = 0;
    while i < raw.len() {
        let hex = |b: u8| (b as char).to_digit(16).map(|d| d as u8);
        match (raw[i], raw.get(i + 1).copied().and_then(hex), raw.get(i + 2).copied().and_then(hex)) {
            (b'%', Some(hi), Some(lo)) => {
                out.push(hi * 16 + lo);
                i += 3;
            }
            (b, _, _) => {
                out.push(b);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// The last path component, without characters a file name cannot hold.
fn safe_file_name(name: &str) -> String {
    let last = name.rsplit(['/', '\\']).next().unwrap_or("");
    let clean: String = last.chars().map(|c| if c.is_control() || matches!(c, ':' | '*' | '?' | '"' | '<' | '>' | '|') { '_' } else { c }).collect();
    let clean = clean.trim().trim_start_matches('.').trim();
    if clean.is_empty() {
        "download".to_string()
    } else {
        clean.to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn file_names_survive_the_header() {
        // encodeURIComponent("ឯកសារ 1 (final).docx")
        let sent = "%E1%9E%AF%E1%9E%80%E1%9E%9F%E1%9E%B6%E1%9E%9A%201%20(final).docx";
        assert_eq!(percent_decode(sent), "ឯកសារ 1 (final).docx");
        assert_eq!(percent_decode("100%.txt"), "100%.txt");
        assert_eq!(percent_decode("a%2"), "a%2");
        assert_eq!(percent_decode("a%zzb"), "a%zzb");
    }

    #[test]
    fn suggested_names_cannot_carry_a_path() {
        assert_eq!(safe_file_name("../../etc/passwd"), "passwd");
        assert_eq!(safe_file_name("C:\\Users\\x\\report.pdf"), "report.pdf");
        assert_eq!(safe_file_name("scan: page 1?.txt"), "scan_ page 1_.txt");
        assert_eq!(safe_file_name(".."), "download");
        assert_eq!(safe_file_name("  "), "download");
        assert_eq!(safe_file_name("ឯកសារ.docx"), "ឯកសារ.docx");
    }

    #[test]
    fn only_the_latest_drop_can_be_read_and_only_once() {
        let dropped = DroppedFiles::default();
        let a = PathBuf::from("/tmp/a.pdf");
        let b = PathBuf::from("/tmp/b.png");
        assert!(!dropped.take(&a), "nothing was dropped yet");

        dropped.remember(&[a.clone(), b.clone()]);
        assert!(dropped.take(&a));
        assert!(!dropped.take(&a), "a path is readable once");
        assert!(!dropped.take(Path::new("/tmp/other.pdf")), "a path that was never dropped");

        dropped.remember(std::slice::from_ref(&a));
        assert!(!dropped.take(&b), "a new drop replaces the previous one");
        assert!(dropped.take(&a));
    }
}
