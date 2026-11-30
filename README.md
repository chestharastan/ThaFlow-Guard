# ThaFlow Guard — Telegram Shield

Desktop companion to [ThaFlow OCR](https://thaflow-ocr.thareah.com/): continuous security
monitoring for the Telegram chats you choose. Files and links are inspected **on this device**
(hashing, real type detection, name and URL heuristics, YARA rules) and dangerous downloads are
moved to a quarantine vault. Nothing is uploaded anywhere.

Built with **Tauri v2** (Rust) and **Angular 22**. Same design system as ThaFlow OCR: the tokens
in `src/styles.css` are the ones from the OCR site's `app.css` (monochrome ink on cream, Inter,
232 px sidebar, 12 px card radius, light and dark themes).

## Pages

| Route | What it does |
| --- | --- |
| Overview | Protection status, Telegram and monitoring state, counters, recent activity |
| Telegram Shield | Connect / disconnect the account, turn monitoring on or off, notification options |
| Live Activity | Real-time event timeline with severity, filters, search and a detail pane |
| Chat Management | Monitor / Ignore / Hide per chat, bulk actions, separate hidden-chats section |
| File Scanner | Drop or choose a file; hash, type detection and YARA, locally |
| URL Scanner | Offline link analysis: look-alike brands, risky TLDs, phishing paths |
| Security Alerts | Unreviewed findings, with the full evidence view |
| Quarantine | Restore or delete vaulted files |
| Scan History | Every inspected file and link, from Telegram or manual checks |
| Settings | Theme, default chat policy, download limits, notifications, Telegram API credentials |

## Architecture

```
src/                      Angular (UI only — no security logic here)
  app/core/               models.ts (mirror of Rust models), guard-api.service.ts (commands + events),
                          tauri.service.ts (the only door to the backend), theme, formatting
  app/layout/             AppSidebar, AppHeader
  app/shared/             AlertDetails, LiveActivityFeed, ThreatSeverity, ScanResult, states…
  app/features/<page>/    one folder per page plus its components
src-tauri/src/
  models.rs               serde types shared with the frontend (camelCase)
  db.rs                   SQLite store (rusqlite, WAL) — events, alerts, chats, quarantine, scans, settings
  scanner/                hash + infer type detection + name/URL heuristics + yara-x; rules.rs holds the rules
  quarantine.rs           the vault (app data dir / quarantine)
  monitor.rs              the inspection pipeline, alerts, notifications, protection status
  telegram/               connection state machine; client.rs = grammers MTProto client;
                          session.rs = grammers Session persisted in the same SQLite file
  commands.rs             the Tauri command surface
```

Backend → UI events: `guard://status`, `guard://telegram`, `guard://event`, `guard://alert`, `guard://chats`.

## Development

Requirements: Node 20+, Rust 1.80+, and the [Tauri v2 prerequisites](https://v2.tauri.app/start/prerequisites/)
for your platform (on Linux: `libwebkit2gtk-4.1-dev`, `libgtk-3-dev`, `librsvg2-dev`, `libayatana-appindicator3-dev`).

```bash
npm install
npm run tauri dev        # Angular dev server + the desktop app
npm run tauri build      # installers in src-tauri/target/release/bundle
npm run build            # Angular only
cd src-tauri && cargo test && cargo clippy --all-targets
```

### Telegram API credentials

Telegram requires an **API ID** and **API hash** for every third-party client
(create them once at <https://my.telegram.org/apps>). They never appear in frontend code. Provide
them either

- at build time: `THAFLOW_TG_API_ID=… THAFLOW_TG_API_HASH=… npm run tauri build`, or
- at run time, once, in **Settings → Telegram API** (stored in the local SQLite database).

The MTProto session key is also kept in that database, in the app data directory.

### Cargo features

- `telegram` (default) — the grammers client. Without it the app still scans files and links.
- `yara` (default) — the pure-Rust `yara-x` engine and the built-in rules.

### Browser preview

`npm start` then open `http://localhost:4200/?preview` to review the UI in a browser with
clearly labelled sample data. Without `?preview` the browser build shows its error states, because
there is no backend outside the desktop app. The desktop app never loads the preview backend.

## Verification

- EICAR test file: scan it with the File Scanner — the local hash blocklist and the
  `EICAR_Test_File` YARA rule both fire and the verdict is *Malicious*.
- `cargo test` covers the heuristics (double extensions, look-alike Telegram domains, URL extraction)
  and the EICAR YARA path.
