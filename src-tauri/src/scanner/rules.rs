//! Built-in YARA rules and heuristic word lists. The rules avoid YARA modules so
//! they compile with the lean `yara-x` build; each rule carries a `severity`
//! meta value that the engine maps onto the event severity.

pub const BUILTIN_YARA: &str = r#"
rule EICAR_Test_File {
  meta:
    description = "EICAR anti-virus test file"
    severity = "malicious"
  strings:
    $eicar = "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"
  condition:
    $eicar
}

rule Win_PE_Process_Injection_APIs {
  meta:
    description = "Windows executable importing process-injection APIs"
    severity = "malicious"
  strings:
    $a1 = "VirtualAllocEx" ascii
    $a2 = "WriteProcessMemory" ascii
    $a3 = "CreateRemoteThread" ascii
    $a4 = "NtUnmapViewOfSection" ascii
    $a5 = "QueueUserAPC" ascii
    $a6 = "SetWindowsHookEx" ascii
  condition:
    uint16(0) == 0x5A4D and 2 of ($a*)
}

rule Win_PE_Telegram_Session_Theft {
  meta:
    description = "Executable referencing Telegram Desktop session storage (tdata)"
    severity = "malicious"
  strings:
    $t1 = "tdata" ascii wide nocase
    $t2 = "Telegram Desktop" ascii wide nocase
    $t3 = "D877F783D5D3EF8C" ascii wide
    $t4 = "key_datas" ascii wide
  condition:
    uint16(0) == 0x5A4D and 2 of ($t*)
}

rule Win_PE_Browser_Credential_Theft {
  meta:
    description = "Executable referencing browser and wallet credential stores"
    severity = "malicious"
  strings:
    $c1 = "Login Data" ascii wide
    $c2 = "logins.json" ascii wide
    $c3 = "wallet.dat" ascii wide
    $c4 = "Local State" ascii wide
    $c5 = "\\Cookies" ascii wide
    $c6 = "CryptUnprotectData" ascii
  condition:
    uint16(0) == 0x5A4D and 3 of ($c*)
}

rule PowerShell_Encoded_Downloader {
  meta:
    description = "PowerShell with encoded commands or remote code download"
    severity = "malicious"
  strings:
    $p1 = "-EncodedCommand" nocase
    $p2 = "FromBase64String" nocase
    $p3 = "DownloadString(" nocase
    $p4 = "Invoke-Expression" nocase
    $p5 = "IEX(" nocase
    $p6 = "Net.WebClient" nocase
    $p7 = "Start-BitsTransfer" nocase
    $p8 = "-WindowStyle Hidden" nocase
  condition:
    filesize < 5MB and 2 of ($p*)
}

rule Script_Dropper_Generic {
  meta:
    description = "Script using living-off-the-land binaries to fetch or run payloads"
    severity = "malicious"
  strings:
    $s1 = "WScript.Shell" nocase
    $s2 = "Scripting.FileSystemObject" nocase
    $s3 = "cmd.exe /c" nocase
    $s4 = "mshta" nocase
    $s5 = "certutil -decode" nocase
    $s6 = "bitsadmin /transfer" nocase
    $s7 = "regsvr32 /s /u /i:" nocase
    $s8 = "rundll32" nocase
  condition:
    filesize < 5MB and 2 of ($s*)
}

rule Office_Macro_Auto_Execute {
  meta:
    description = "Office document with auto-running macro that shells out"
    severity = "suspicious"
  strings:
    $m1 = "AutoOpen" nocase
    $m2 = "Auto_Open" nocase
    $m3 = "Document_Open" nocase
    $m4 = "Workbook_Open" nocase
    $x1 = "Shell(" nocase
    $x2 = "CreateObject(" nocase
    $x3 = "URLDownloadToFile" nocase
    $x4 = "WScript.Shell" nocase
  condition:
    uint32(0) == 0xE011CFD0 and 1 of ($m*) and 1 of ($x*)
}

rule HTML_Smuggling_Blob_Download {
  meta:
    description = "HTML page that decodes and auto-downloads an embedded payload"
    severity = "malicious"
  strings:
    $h1 = "atob(" nocase
    $h2 = "msSaveOrOpenBlob" nocase
    $h3 = "createObjectURL" nocase
    $h4 = "download=" nocase
    $h5 = ".click()" nocase
  condition:
    filesize < 4MB and $h1 and 2 of ($h2, $h3, $h4, $h5)
}

rule LNK_Shortcut_Launching_Interpreter {
  meta:
    description = "Windows shortcut that launches a command interpreter"
    severity = "malicious"
  strings:
    $l1 = "cmd.exe" ascii wide nocase
    $l2 = "powershell" ascii wide nocase
    $l3 = "mshta" ascii wide nocase
    $l4 = "wscript" ascii wide nocase
  condition:
    uint32(0) == 0x0000004C and 1 of ($l*)
}

rule Android_APK_Dangerous_Permissions {
  meta:
    description = "Android package requesting SMS or accessibility abuse permissions"
    severity = "suspicious"
  strings:
    $a1 = "AndroidManifest.xml"
    $p1 = "RECEIVE_SMS" ascii wide
    $p2 = "READ_SMS" ascii wide
    $p3 = "SEND_SMS" ascii wide
    $p4 = "BIND_ACCESSIBILITY_SERVICE" ascii wide
    $p5 = "REQUEST_INSTALL_PACKAGES" ascii wide
  condition:
    uint32(0) == 0x04034B50 and $a1 and 1 of ($p*)
}

rule ELF_Dropper_Shell_Commands {
  meta:
    description = "Linux executable embedding shell download-and-execute commands"
    severity = "suspicious"
  strings:
    $e1 = "chmod +x" ascii
    $e2 = "wget http" ascii
    $e3 = "curl -" ascii
    $e4 = "/tmp/" ascii
    $e5 = "crontab" ascii
  condition:
    uint32(0) == 0x464C457F and 2 of ($e*)
}

rule MachO_Persistence_Strings {
  meta:
    description = "macOS binary referencing persistence and scripting"
    severity = "suspicious"
  strings:
    $m1 = "osascript" ascii
    $m2 = "/Library/LaunchAgents" ascii
    $m3 = "launchctl" ascii
    $m4 = "security find-generic-password" ascii
  condition:
    (uint32(0) == 0xFEEDFACF or uint32(0) == 0xFEEDFACE or uint32(0) == 0xBEBAFECA) and 2 of ($m*)
}

rule Crypto_Wallet_Seed_Phrase_Lure {
  meta:
    description = "Document asking for wallet seed phrases or private keys"
    severity = "suspicious"
  strings:
    $w1 = "seed phrase" nocase
    $w2 = "recovery phrase" nocase
    $w3 = "private key" nocase
    $b1 = "metamask" nocase
    $b2 = "trust wallet" nocase
    $b3 = "connect wallet" nocase
    $b4 = "binance" nocase
    $b5 = "airdrop" nocase
  condition:
    filesize < 2MB and 1 of ($w*) and 1 of ($b*)
}
"#;

/// Extensions that run code directly when opened.
pub const EXECUTABLE_EXT: &[&str] = &[
    "exe", "scr", "pif", "com", "bat", "cmd", "ps1", "psm1", "vbs", "vbe", "js", "jse", "wsf",
    "wsh", "hta", "msi", "msp", "cpl", "jar", "lnk", "reg", "dll", "apk", "xapk", "dmg", "pkg",
    "sh", "run", "appimage", "deb", "rpm", "elf", "bin", "gadget", "inf", "sct", "url",
];

/// Containers and formats that commonly carry something else.
pub const CONTAINER_EXT: &[&str] =
    &["zip", "rar", "7z", "gz", "tgz", "tar", "bz2", "xz", "iso", "img", "vhd", "cab", "ace", "arj"];

/// Documents with macro or active-content capability.
pub const ACTIVE_DOC_EXT: &[&str] =
    &["docm", "xlsm", "pptm", "dotm", "xltm", "doc", "xls", "ppt", "rtf", "one", "html", "htm", "svg", "chm", "pdf"];

/// Formats that are inert when rendered by Telegram itself.
pub const BENIGN_MEDIA_EXT: &[&str] =
    &["jpg", "jpeg", "png", "gif", "webp", "heic", "mp4", "mov", "mp3", "ogg", "oga", "m4a", "wav", "tgs", "webm"];

pub const LURE_WORDS: &[&str] = &[
    "invoice", "payment", "receipt", "statement", "password", "wallet", "seed", "airdrop", "crack",
    "keygen", "setup", "update", "telegram", "premium", "gift", "voucher", "bonus", "urgent", "verify",
    "unlock", "activation", "license", "hack", "cheat", "mod", "free", "winner", "prize", "tax",
    "refund", "salary", "resume", "cv", "contract", "scan", "photo", "video", "document", "screenshot",
];

pub const SUSPICIOUS_TLDS: &[&str] = &[
    "zip", "mov", "top", "xyz", "tk", "ml", "ga", "cf", "gq", "click", "link", "work", "rest", "icu",
    "cam", "buzz", "monster", "quest", "cyou", "sbs", "cfd", "bond", "surf", "loan", "men", "party",
    "review", "win", "bid", "stream", "download", "racing", "accountant", "science", "date",
];

pub const URL_SHORTENERS: &[&str] = &[
    "bit.ly", "tinyurl.com", "t.co", "goo.gl", "is.gd", "cutt.ly", "rb.gy", "shorturl.at", "ow.ly",
    "buff.ly", "rebrand.ly", "tiny.cc", "lnkd.in", "s.id", "v.gd", "clck.ru", "qr.ae",
];

/// Brands often impersonated, with the hosts that legitimately serve them.
pub const BRANDS: &[(&str, &[&str])] = &[
    ("telegram", &["telegram.org", "t.me", "telegram.me", "telegram.dog", "telesco.pe", "tg.dev", "core.telegram.org", "desktop.telegram.org", "web.telegram.org"]),
    ("metamask", &["metamask.io"]),
    ("binance", &["binance.com", "binance.us"]),
    ("coinbase", &["coinbase.com"]),
    ("trustwallet", &["trustwallet.com"]),
    ("paypal", &["paypal.com", "paypal.me"]),
    ("google", &["google.com", "goo.gl", "google.co.uk", "googleusercontent.com", "gstatic.com"]),
    ("microsoft", &["microsoft.com", "live.com", "office.com", "microsoftonline.com"]),
    ("apple", &["apple.com", "icloud.com"]),
    ("facebook", &["facebook.com", "fb.com", "fb.me"]),
    ("instagram", &["instagram.com"]),
    ("whatsapp", &["whatsapp.com", "wa.me"]),
    ("steam", &["steampowered.com", "steamcommunity.com"]),
    ("discord", &["discord.com", "discord.gg", "discordapp.com"]),
    ("aba", &["ababank.com", "payway.com.kh"]),
    ("wing", &["wingmoney.com"]),
    ("acleda", &["acledabank.com.kh"]),
    ("bakong", &["bakong.nbc.gov.kh", "nbc.gov.kh"]),
];

pub const PHISHING_PATH_WORDS: &[&str] = &[
    "login", "signin", "verify", "verification", "secure", "account", "update", "confirm", "wallet",
    "airdrop", "claim", "gift", "bonus", "unlock", "suspended", "recover", "password", "2fa", "otp",
    "billing", "invoice", "prize", "reward", "giveaway", "premium",
];
