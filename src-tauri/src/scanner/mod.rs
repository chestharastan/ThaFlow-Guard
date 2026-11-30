//! Scan engine: file hashing, type detection, name and URL heuristics, YARA.
//! Pure functions over local data. Nothing here touches the network — like the
//! rest of the ThaFlow family, inspection stays on the device.

pub mod rules;

use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Instant;

use sha2::{Digest, Sha256};

use crate::error::AppResult;
use crate::models::{ScannerResult, Severity, UrlFinding};

pub struct NameVerdict {
    pub reasons: Vec<String>,
    pub risk: u8,
    pub extension: Option<String>,
}

pub struct FileVerdict {
    pub sha256: String,
    pub size: u64,
    pub detected_type: Option<String>,
    pub reasons: Vec<String>,
    pub scanners: Vec<ScannerResult>,
    pub yara: Vec<String>,
    pub severity: Severity,
    pub risk: u8,
}

/// (rule identifier, description, severity) per matching YARA rule.
pub type YaraHits = Vec<(String, String, Severity)>;

pub struct ScanEngine {
    #[cfg(feature = "yara")]
    rules: Option<yara_x::Rules>,
    yara_enabled: AtomicBool,
}

fn add(score: &mut u32, by: u32) {
    *score = (*score + by).min(100);
}

fn clamp(score: u32) -> u8 {
    score.min(100) as u8
}

impl ScanEngine {
    pub fn new() -> Self {
        #[cfg(feature = "yara")]
        let rules = {
            let mut compiler = yara_x::Compiler::new();
            match compiler.add_source(rules::BUILTIN_YARA) {
                Ok(_) => Some(compiler.build()),
                Err(e) => {
                    log::error!("built-in YARA rules failed to compile: {e}");
                    None
                }
            }
        };
        ScanEngine {
            #[cfg(feature = "yara")]
            rules,
            yara_enabled: AtomicBool::new(true),
        }
    }

    pub fn set_yara_enabled(&self, on: bool) {
        self.yara_enabled.store(on, Ordering::Relaxed);
    }

    pub fn yara_available(&self) -> bool {
        #[cfg(feature = "yara")]
        {
            self.rules.is_some()
        }
        #[cfg(not(feature = "yara"))]
        {
            false
        }
    }

    pub fn risk_label(score: u8) -> String {
        match score {
            0..=9 => "No risk indicators".into(),
            10..=19 => "Low risk".into(),
            20..=34 => "Moderate risk".into(),
            35..=49 => "Elevated risk".into(),
            50..=74 => "High risk".into(),
            _ => "Critical risk".into(),
        }
    }

    pub fn recommended_action(severity: Severity, has_file: bool, quarantined: bool) -> String {
        match (severity, has_file, quarantined) {
            (Severity::Malicious, _, true) => "Keep the file in quarantine. Do not restore it unless you are certain it is safe, and warn the sender's other contacts.".into(),
            (Severity::Malicious, true, false) => "Quarantine the file now and do not open it. Delete it from Telegram on every device.".into(),
            (Severity::Malicious, false, _) => "Do not open the link. Block or report the sender and do not enter any credentials.".into(),
            (Severity::Suspicious, true, _) => "Do not open the file until the sender confirms it through another channel. Scan again if you have more context.".into(),
            (Severity::Suspicious, false, _) => "Treat the link with care: check the destination before visiting and never sign in from it.".into(),
            (Severity::Unknown, true, _) => "The content was not inspected. Lower the size limit or scan the file manually before opening it.".into(),
            (Severity::Unknown, false, _) => "No verdict was reached. Review the details before acting on the message.".into(),
            (Severity::Clean, _, _) => "No action needed.".into(),
        }
    }

    // ---------- names

    pub fn analyze_name(name: &str, claimed_mime: Option<&str>, size: Option<u64>) -> NameVerdict {
        let mut reasons = Vec::new();
        let mut score = 0u32;
        let lower = name.to_lowercase();

        if name.chars().any(|c| matches!(c, '\u{202E}' | '\u{202B}' | '\u{202D}' | '\u{2066}' | '\u{2067}' | '\u{2068}')) {
            reasons.push("File name contains a right-to-left override character used to disguise the real extension.".into());
            add(&mut score, 70);
        }
        if name.chars().any(|c| matches!(c, '\u{200B}' | '\u{200C}' | '\u{200D}' | '\u{FEFF}')) {
            reasons.push("File name contains invisible zero-width characters.".into());
            add(&mut score, 25);
        }

        let parts: Vec<&str> = lower.rsplit('.').collect();
        let ext = if parts.len() > 1 { Some(parts[0].trim().to_string()) } else { None };
        let inner_ext = if parts.len() > 2 { Some(parts[1].trim().to_string()) } else { None };

        if let Some(e) = &ext {
            if rules::EXECUTABLE_EXT.contains(&e.as_str()) {
                reasons.push(format!("\".{e}\" files run code when opened."));
                add(&mut score, 40);
                if size.map(|s| s < 30_000).unwrap_or(false) {
                    reasons.push("Very small executable, typical of a downloader stub.".into());
                    add(&mut score, 10);
                }
            } else if rules::CONTAINER_EXT.contains(&e.as_str()) {
                reasons.push(format!("\".{e}\" archive can hide executables from inspection."));
                add(&mut score, 12);
            } else if rules::ACTIVE_DOC_EXT.contains(&e.as_str()) {
                reasons.push(format!("\".{e}\" documents can carry macros or active content."));
                add(&mut score, 8);
            }
        } else {
            reasons.push("File has no extension; the operating system will guess how to open it.".into());
            add(&mut score, 6);
        }

        if let (Some(e), Some(inner)) = (&ext, &inner_ext) {
            let inner_is_safe = rules::BENIGN_MEDIA_EXT.contains(&inner.as_str())
                || matches!(inner.as_str(), "pdf" | "doc" | "docx" | "xls" | "xlsx" | "txt" | "ppt" | "pptx");
            if inner_is_safe && rules::EXECUTABLE_EXT.contains(&e.as_str()) {
                reasons.push(format!("Double extension \".{inner}.{e}\" disguises an executable as a document or image."));
                add(&mut score, 45);
            }
        }

        if lower.contains("    ") {
            reasons.push("Long run of spaces in the name pushes the real extension out of view.".into());
            add(&mut score, 30);
        }

        let lure_hits: Vec<&str> = rules::LURE_WORDS
            .iter()
            .copied()
            .filter(|w| lower.split(|c: char| !c.is_alphanumeric()).any(|t| t == *w))
            .collect();
        if !lure_hits.is_empty() && ext.as_deref().map(|e| !rules::BENIGN_MEDIA_EXT.contains(&e)).unwrap_or(true) {
            reasons.push(format!("Name uses bait wording ({}).", lure_hits.join(", ")));
            add(&mut score, (6 * lure_hits.len() as u32).min(18));
        }

        if let (Some(mime), Some(e)) = (claimed_mime, &ext) {
            let mime = mime.to_lowercase();
            let mime_says_media = mime.starts_with("image/") || mime.starts_with("video/") || mime.starts_with("audio/");
            if mime_says_media && rules::EXECUTABLE_EXT.contains(&e.as_str()) {
                reasons.push(format!("Declared type \"{mime}\" does not match the \".{e}\" extension."));
                add(&mut score, 25);
            }
        }

        NameVerdict { reasons, risk: clamp(score), extension: ext }
    }

    // ---------- files

    pub fn analyze_file(
        &self,
        path: &Path,
        claimed_name: Option<&str>,
        claimed_mime: Option<&str>,
        bad_hash: &dyn Fn(&str) -> Option<String>,
    ) -> AppResult<FileVerdict> {
        let name = claimed_name
            .map(|s| s.to_string())
            .or_else(|| path.file_name().map(|n| n.to_string_lossy().to_string()))
            .unwrap_or_else(|| "file".into());
        let meta = std::fs::metadata(path)?;
        let size = meta.len();
        let mut scanners = Vec::new();
        let mut reasons = Vec::new();
        let mut score = 0u32;
        let mut severity = Severity::Clean;

        // 1. hash + local reputation
        let t = Instant::now();
        let sha256 = hash_file(path)?;
        let mut hash_detail = format!("SHA-256 computed over {}.", human_size(size));
        let mut hash_verdict = Severity::Clean;
        if let Some(label) = bad_hash(&sha256) {
            hash_detail = format!("Hash matches a known-bad entry: {label}.");
            reasons.push(format!("File hash is on the local blocklist ({label})."));
            hash_verdict = Severity::Malicious;
            severity = Severity::Malicious;
            add(&mut score, 100);
        }
        scanners.push(ScannerResult {
            scanner: "Hash reputation (local)".into(),
            verdict: hash_verdict,
            detail: hash_detail,
            duration_ms: t.elapsed().as_millis() as u64,
        });

        // 2. magic-number type detection vs name
        let t = Instant::now();
        let head = read_head(path, 8192)?;
        let detected = infer::get(&head);
        let detected_type = detected.map(|k| k.mime_type().to_string());
        let name_verdict = Self::analyze_name(&name, claimed_mime, Some(size));
        reasons.extend(name_verdict.reasons.iter().cloned());
        add(&mut score, name_verdict.risk as u32);
        let mut type_detail;
        let mut type_verdict = Severity::Clean;
        match detected {
            Some(kind) => {
                type_detail = format!("Content is {} (.{}).", kind.mime_type(), kind.extension());
                let is_exec = is_executable_mime(kind.mime_type());
                let ext = name_verdict.extension.as_deref().unwrap_or("");
                let ext_is_exec = rules::EXECUTABLE_EXT.contains(&ext);
                if is_exec && !ext_is_exec {
                    type_detail.push_str(" The name does not say so.");
                    reasons.push(format!("Content is an executable ({}) but the name claims \".{}\".", kind.mime_type(), ext));
                    type_verdict = Severity::Malicious;
                    add(&mut score, 60);
                } else if is_exec {
                    type_verdict = Severity::Suspicious;
                    add(&mut score, 10);
                }
                if let Some(mime) = claimed_mime {
                    let claimed = mime.to_lowercase();
                    if !claimed.is_empty()
                        && claimed != "application/octet-stream"
                        && !claimed.starts_with(kind.mime_type().split('/').next().unwrap_or(""))
                        && (claimed.starts_with("image/") || claimed.starts_with("video/") || claimed.starts_with("audio/") || claimed == "application/pdf")
                    {
                        reasons.push(format!("Telegram declared \"{claimed}\" but the bytes are {}.", kind.mime_type()));
                        type_verdict = Severity::worst(type_verdict, Severity::Suspicious);
                        add(&mut score, 25);
                    }
                }
            }
            None => {
                type_detail = "No recognised signature; treated as text or an unknown binary format.".into();
                if head.iter().take(512).filter(|b| **b == 0).count() > 32 {
                    type_detail.push_str(" Contains binary data.");
                }
            }
        }
        scanners.push(ScannerResult {
            scanner: "Type and name heuristics".into(),
            verdict: Severity::worst(type_verdict, Severity::from_risk(name_verdict.risk)),
            detail: type_detail,
            duration_ms: t.elapsed().as_millis() as u64,
        });

        // 3. YARA
        let mut yara_hits: Vec<String> = Vec::new();
        let t = Instant::now();
        let yara_result = self.run_yara(path);
        match yara_result {
            Some(Ok(matches)) => {
                let mut worst = Severity::Clean;
                for (ident, desc, sev) in &matches {
                    yara_hits.push(ident.clone());
                    reasons.push(format!("YARA rule {ident}: {desc}"));
                    worst = Severity::worst(worst, *sev);
                    add(&mut score, if *sev == Severity::Malicious { 70 } else { 30 });
                }
                scanners.push(ScannerResult {
                    scanner: "YARA".into(),
                    verdict: worst,
                    detail: if matches.is_empty() {
                        "No rule matched.".into()
                    } else {
                        format!("{} rule(s) matched.", matches.len())
                    },
                    duration_ms: t.elapsed().as_millis() as u64,
                });
            }
            Some(Err(e)) => scanners.push(ScannerResult {
                scanner: "YARA".into(),
                verdict: Severity::Unknown,
                detail: format!("Scan failed: {e}"),
                duration_ms: t.elapsed().as_millis() as u64,
            }),
            None => scanners.push(ScannerResult {
                scanner: "YARA".into(),
                verdict: Severity::Unknown,
                detail: if self.yara_available() { "Disabled in settings.".into() } else { "Not available in this build.".into() },
                duration_ms: 0,
            }),
        }

        let risk = clamp(score);
        severity = Severity::worst(severity, Severity::from_risk(risk));
        for s in &scanners {
            if s.verdict == Severity::Malicious {
                severity = Severity::Malicious;
            }
        }
        Ok(FileVerdict { sha256, size, detected_type, reasons, scanners, yara: yara_hits, severity, risk })
    }

    #[cfg(feature = "yara")]
    fn run_yara(&self, path: &Path) -> Option<Result<YaraHits, String>> {
        if !self.yara_enabled.load(Ordering::Relaxed) {
            return None;
        }
        let rules = self.rules.as_ref()?;
        let mut scanner = yara_x::Scanner::new(rules);
        scanner.set_timeout(std::time::Duration::from_secs(20));
        scanner.max_scan_size(256 * 1024 * 1024);
        let res = match scanner.scan_file(path) {
            Ok(r) => r,
            Err(e) => return Some(Err(e.to_string())),
        };
        let mut out = Vec::new();
        for rule in res.matching_rules() {
            let mut desc = String::new();
            let mut sev = Severity::Malicious;
            for (k, v) in rule.metadata() {
                if let yara_x::MetaValue::String(s) = v {
                    if k == "description" {
                        desc = s.to_string();
                    } else if k == "severity" {
                        sev = Severity::parse(s);
                    }
                }
            }
            out.push((rule.identifier().to_string(), desc, sev));
        }
        Some(Ok(out))
    }

    #[cfg(not(feature = "yara"))]
    fn run_yara(&self, _path: &Path) -> Option<Result<YaraHits, String>> {
        None
    }

    // ---------- URLs

    pub fn extract_urls(text: &str) -> Vec<String> {
        let mut out: Vec<String> = Vec::new();
        for raw in text.split(|c: char| c.is_whitespace() || matches!(c, '<' | '>' | '"' | '\'' | '(' | ')' | '[' | ']' | '{' | '}' | ',' | ';')) {
            let token = raw.trim_end_matches(['.', '!', '?', ':']);
            if token.len() < 4 {
                continue;
            }
            let lower = token.to_lowercase();
            let candidate = if lower.starts_with("http://") || lower.starts_with("https://") || lower.starts_with("tg://") {
                token.to_string()
            } else if lower.starts_with("www.")
                || lower.starts_with("t.me/")
                || lower.starts_with("telegram.me/")
                || is_shortener(&lower)
                || looks_like_domain(&lower)
            {
                format!("https://{token}")
            } else {
                continue;
            };
            if !out.contains(&candidate) {
                out.push(candidate);
            }
            if out.len() >= 25 {
                break;
            }
        }
        out
    }

    pub fn analyze_url(raw: &str) -> UrlFinding {
        let mut reasons = Vec::new();
        let mut score = 0u32;
        let parsed = url::Url::parse(raw);
        let (host, scheme, path, query, port) = match &parsed {
            Ok(u) => (
                u.host_str().unwrap_or("").to_lowercase(),
                u.scheme().to_lowercase(),
                u.path().to_lowercase(),
                u.query().unwrap_or("").to_lowercase(),
                u.port(),
            ),
            Err(_) => {
                reasons.push("The link is malformed and may be crafted to confuse link previews.".into());
                return UrlFinding { url: raw.into(), host: String::new(), verdict: Severity::Suspicious, risk_score: 25, reasons };
            }
        };
        if let Ok(u) = &parsed {
            if !u.username().is_empty() {
                reasons.push("Link embeds a user name before the host, a classic way to fake the destination.".into());
                add(&mut score, 40);
            }
        }
        if scheme == "http" {
            reasons.push("Plain HTTP: anything entered on the page travels unencrypted.".into());
            add(&mut score, 10);
        }
        if scheme == "tg" {
            reasons.push("Telegram deep link: can open a bot or proxy setting without a preview.".into());
            add(&mut score, 8);
        }
        if host.is_empty() {
            reasons.push("No host in the link.".into());
            add(&mut score, 10);
        }
        if is_ip_host(&host) {
            reasons.push("Host is a bare IP address rather than a domain name.".into());
            add(&mut score, 35);
        }
        if host.contains("xn--") {
            reasons.push("Internationalised domain (punycode) can imitate a familiar name with look-alike letters.".into());
            add(&mut score, 30);
        }
        let labels: Vec<&str> = host.split('.').filter(|l| !l.is_empty()).collect();
        if labels.len() >= 5 {
            reasons.push(format!("Unusually deep sub-domain chain ({} levels).", labels.len()));
            add(&mut score, 15);
        }
        if let Some(tld) = labels.last() {
            if rules::SUSPICIOUS_TLDS.contains(tld) {
                reasons.push(format!("\".{tld}\" top-level domain is heavily used in phishing campaigns."));
                add(&mut score, 18);
            }
        }
        if host.len() > 45 {
            reasons.push("Very long host name.".into());
            add(&mut score, 8);
        }
        if host.matches('-').count() >= 3 {
            reasons.push("Many hyphens in the host, typical of generated phishing domains.".into());
            add(&mut score, 10);
        }
        if rules::URL_SHORTENERS.iter().any(|s| host == *s) {
            reasons.push("URL shortener hides the real destination.".into());
            add(&mut score, 15);
        }
        if let Some(p) = port {
            if !matches!(p, 80 | 443) {
                reasons.push(format!("Non-standard port {p}."));
                add(&mut score, 12);
            }
        }
        for (brand, official) in rules::BRANDS {
            let host_mentions = host.contains(brand);
            let path_mentions = path.contains(brand) || query.contains(brand);
            let is_official = official.iter().any(|o| host == *o || host.ends_with(&format!(".{o}")));
            if host_mentions && !is_official {
                reasons.push(format!("Host mentions \"{brand}\" but is not an official {brand} domain."));
                add(&mut score, 45);
            } else if path_mentions && !is_official && labels.len() >= 2 {
                reasons.push(format!("Path refers to \"{brand}\" on an unrelated domain."));
                add(&mut score, 15);
            }
        }
        let path_words: Vec<&str> = rules::PHISHING_PATH_WORDS
            .iter()
            .copied()
            .filter(|w| path.contains(w) || query.contains(w))
            .collect();
        if path_words.len() >= 2 {
            reasons.push(format!("Path uses credential-harvesting wording ({}).", path_words.join(", ")));
            add(&mut score, 15);
        } else if path_words.len() == 1 {
            add(&mut score, 5);
        }
        if let Some(ext) = path.rsplit('.').next().filter(|_| path.contains('.')) {
            if rules::EXECUTABLE_EXT.contains(&ext) {
                reasons.push(format!("Link points straight at a \".{ext}\" executable."));
                add(&mut score, 35);
            } else if rules::CONTAINER_EXT.contains(&ext) {
                reasons.push(format!("Link downloads a \".{ext}\" archive."));
                add(&mut score, 10);
            }
        }
        if path.len() > 120 || query.len() > 200 {
            reasons.push("Very long path or query string, often used to hide the real page.".into());
            add(&mut score, 8);
        }
        if query.contains("redirect=") || query.contains("url=") || query.contains("next=") || query.contains("continue=") {
            reasons.push("Open-redirect style parameter in the query.".into());
            add(&mut score, 12);
        }
        let risk = clamp(score);
        UrlFinding { url: raw.into(), host, verdict: Severity::from_risk(risk), risk_score: risk, reasons }
    }
}

impl Default for ScanEngine {
    fn default() -> Self {
        Self::new()
    }
}

pub fn hash_file(path: &Path) -> AppResult<String> {
    use std::io::Read;
    let mut f = std::fs::File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; 1 << 16];
    loop {
        let n = f.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hex::encode(hasher.finalize()))
}

fn read_head(path: &Path, n: usize) -> AppResult<Vec<u8>> {
    use std::io::Read;
    let mut f = std::fs::File::open(path)?;
    let mut buf = vec![0u8; n];
    let mut filled = 0;
    while filled < n {
        let r = f.read(&mut buf[filled..])?;
        if r == 0 {
            break;
        }
        filled += r;
    }
    buf.truncate(filled);
    Ok(buf)
}

fn is_executable_mime(mime: &str) -> bool {
    matches!(
        mime,
        "application/vnd.microsoft.portable-executable"
            | "application/x-executable"
            | "application/x-mach-binary"
            | "application/x-msdownload"
            | "application/vnd.android.package-archive"
            | "application/x-sharedlib"
            | "application/x-elf"
            | "application/java-archive"
            | "application/x-ms-shortcut"
    ) || mime.contains("executable")
}

fn is_ip_host(host: &str) -> bool {
    host.parse::<std::net::IpAddr>().is_ok() || host.trim_matches(|c| c == '[' || c == ']').parse::<std::net::IpAddr>().is_ok()
}

fn is_shortener(token: &str) -> bool {
    let host = token.split('/').next().unwrap_or("");
    rules::URL_SHORTENERS.contains(&host)
}

fn looks_like_domain(token: &str) -> bool {
    let host = token.split('/').next().unwrap_or("");
    if !host.contains('.') || host.contains("..") || host.starts_with('.') || host.ends_with('.') {
        return false;
    }
    let tld = host.rsplit('.').next().unwrap_or("");
    if tld.len() < 2 || tld.len() > 12 || !tld.chars().all(|c| c.is_ascii_alphabetic()) {
        return false;
    }
    if host.chars().any(|c| !(c.is_ascii_alphanumeric() || matches!(c, '.' | '-'))) {
        return false;
    }
    let known = ["com", "net", "org", "io", "me", "kh", "ru", "cn", "app", "dev", "info", "biz", "co", "uk", "us", "in", "de", "fr", "th", "vn", "sg", "xyz", "top", "link", "click", "zip", "mov", "site", "online", "store", "shop", "live", "ly", "gl", "to", "cc", "gg", "fm", "tv", "ai", "at", "id", "ae", "tk", "ml", "ga", "cf", "gq", "icu", "buzz", "cam", "work", "rest", "cyou", "sbs"];
    known.contains(&tld)
}

pub fn human_size(bytes: u64) -> String {
    const UNITS: [&str; 5] = ["B", "KB", "MB", "GB", "TB"];
    let mut v = bytes as f64;
    let mut i = 0;
    while v >= 1024.0 && i < UNITS.len() - 1 {
        v /= 1024.0;
        i += 1;
    }
    if i == 0 {
        format!("{bytes} B")
    } else {
        format!("{v:.1} {}", UNITS[i])
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn double_extension_is_flagged() {
        let v = ScanEngine::analyze_name("invoice.pdf.exe", None, Some(12_000));
        assert!(v.risk >= 50, "risk {}", v.risk);
    }

    #[test]
    fn benign_image_is_clean() {
        let v = ScanEngine::analyze_name("holiday.jpg", Some("image/jpeg"), Some(2_000_000));
        assert_eq!(v.risk, 0);
    }

    #[test]
    fn telegram_lookalike_url_is_suspicious() {
        let f = ScanEngine::analyze_url("https://telegram-premium-gift.xyz/claim/verify");
        assert!(f.risk_score >= 50, "{:?}", f.reasons);
    }

    #[test]
    fn official_telegram_url_is_clean() {
        let f = ScanEngine::analyze_url("https://t.me/durov");
        assert_eq!(f.verdict, Severity::Clean, "{:?}", f.reasons);
    }

    #[test]
    fn extracts_urls_from_text() {
        let urls = ScanEngine::extract_urls("see https://example.com/a and t.me/x, also bit.ly/abc!");
        assert_eq!(urls.len(), 3, "{urls:?}");
    }

    #[cfg(feature = "yara")]
    #[test]
    fn eicar_matches_yara_and_hash() {
        let engine = ScanEngine::new();
        let dir = std::env::temp_dir().join(format!("thaflow-guard-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let p = dir.join("eicar.com");
        std::fs::write(&p, b"X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*").unwrap();
        let v = engine.analyze_file(&p, None, None, &|h| (h == crate::db::EICAR_SHA256).then(|| "EICAR".to_string())).unwrap();
        assert_eq!(v.severity, Severity::Malicious);
        assert!(v.yara.iter().any(|r| r == "EICAR_Test_File"));
        let _ = std::fs::remove_dir_all(dir);
    }
}
