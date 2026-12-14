# ThaFlow

One desktop app for the ThaFlow tools. Everything runs **on this device**; nothing is uploaded.

- **OCR** — the [ThaOCR](https://thaflow-ocr.thareah.com/) tools: read photos, scans and PDFs into Khmer and
  English text, correct it, export Word / PDF / text, and merge, reorder, rotate and split PDF pages.
- **Guard** — the Telegram Shield: continuous security monitoring for the Telegram chats you choose. Files and
  links are inspected locally (hashing, real type detection, name and URL heuristics, YARA rules) and dangerous
  downloads are moved to a quarantine vault.

Built with **Tauri v2** (Rust) and **Angular 22**. The design system is ThaOCR's: the tokens in `src/styles.css`
are the ones from the OCR site's `app.css` (monochrome ink on cream, Inter, 232 px sidebar, 12 px card radius,
light and dark themes).

The app used to be called *ThaFlow Guard*. Guard is now one part of it; the names `Guard`, `GuardApi` and the
`guard://` events in the code are that part's names and stay.

## Pages

| Route | What it does |
| --- | --- |
| `/ocr/pdf` | PDF page tools: merge, reorder, rotate, delete, split, extract |
| `/ocr/scan` | Photo, scan or PDF to editable Khmer and English text |
| `/ocr/select` | Drag a box over text to read and copy it |
| `/ocr/documents`, `/ocr/review/<id>` | Saved documents; review, correct and export one |
| `/ocr/settings`, `/ocr/help`, `/ocr/home` | The OCR's own settings (models, compute, storage), help and introduction |
| `/overview` | Protection status, Telegram and monitoring state, counters, recent activity |
| `/telegram` | Connect / disconnect the account, turn monitoring on or off, notification options |
| `/activity` | Real-time event timeline with severity, filters, search and a detail pane |
| `/chats` | Monitor / Ignore / Hide per chat, bulk actions, separate hidden-chats section |
| `/scan/file`, `/scan/url` | Check one file (hash, type detection, YARA) or one link, locally |
| `/alerts` | Unreviewed findings, with the full evidence view |
| `/quarantine` | Restore or delete vaulted files |
| `/history` | Every inspected file and link, from Telegram or manual checks |
| `/settings` | Theme, OCR links, default chat policy, download limits, notifications, Telegram API credentials |

## How the OCR tools are included

ThaOCR is a static site (plain JavaScript, no build step). ThaFlow does not port it; it **shows it unchanged in a
same-origin frame** and supplies what a website would ask of a browser.

```
public/thaocr/            a copy of the ThaOCR site, made by `npm run sync:ocr`. Do not edit it here.
public/thaocr-embed/      embed.js + embed.css: the only additions. They hide the OCR's own sidebar and top bar
                          inside ThaFlow and point its libraries at the copies bundled with the app.
scripts/sync-thaocr.mjs   copies the site from a ThaOCR checkout and adds the two embed tags to its index.html
src/app/features/ocr/     OcrHost (the glue), OcrFrame (the <iframe>), OcrRoutePage (the empty routed page)
src-tauri/src/tools.rs    save_export and read_dropped_file, the two commands the OCR pages need on a desktop
```

- **Routes.** `/ocr/<x>` in the app is `#/<x>` in the OCR. `OcrHost` keeps the two in step in both directions.
- **One frame, kept.** The frame is created on the first visit to an OCR page and then only hidden, so a scan
  keeps running while you look at a Guard page.
- **Libraries are local.** onnxruntime-web, pdf.js, pdf-lib, docx and harfbuzzjs are npm packages pinned to the
  versions ThaOCR uses (`package.json`) and copied to `thaocr/vendor/` at build time (`angular.json`). No remote
  script runs inside the app. Only the ONNX model files are downloaded, once, from Hugging Face.
- **Saving.** The OCR saves by "downloading" a blob. In the desktop app that becomes the system save dialog
  (`save_export`); the webview never chooses the path.
- **Dropped files.** The window takes file drops natively (the File Scanner needs real paths), so `OcrHost` hands
  dropped images and PDFs to the OCR's drop zone. `read_dropped_file` only reads a path that arrived in the
  latest drop, once.
- **Theme.** ThaFlow's theme is the one theme; the OCR page follows it, and the theme buttons on the OCR's own
  Settings page change ThaFlow's.
- **Storage.** OCR documents live in the webview's IndexedDB and the models in its Cache API, as on the website.

To take a newer ThaOCR: `npm run sync:ocr` (or `npm run sync:ocr -- /path/to/ThaFlow-OCR`). If ThaOCR moved to
newer library versions, change the same versions in `package.json`.

## Architecture

```
src/                      Angular (UI only — no security logic here)
  app/core/               models.ts (mirror of Rust models), guard-api.service.ts (commands + events),
                          tauri.service.ts (the only door to the backend), theme, formatting
  app/layout/             AppSidebar, AppHeader
  app/shared/             AlertDetails, LiveActivityFeed, ThreatSeverity, ScanResult, states…
  app/features/<page>/    one folder per page plus its components; features/ocr hosts the OCR tools
src-tauri/src/
  models.rs               serde types shared with the frontend (camelCase)
  db.rs                   SQLite store (rusqlite, WAL) — events, alerts, chats, quarantine, scans, settings
  scanner/                hash + infer type detection + name/URL heuristics + yara-x; rules.rs holds the rules
  quarantine.rs           the vault (app data dir / quarantine)
  monitor.rs              the inspection pipeline, alerts, notifications, protection status
  telegram/               connection state machine; client.rs = grammers MTProto client;
                          session.rs = grammers Session persisted in the same SQLite file
  commands.rs             the Guard command surface
  tools.rs                desktop bridges for the OCR tools (save dialog, dropped files)
  legacy.rs               one-time copy of the data kept under the old "ThaFlow Guard" identifier
```

Backend → UI events: `guard://status`, `guard://telegram`, `guard://event`, `guard://alert`, `guard://chats`.

### Names

| | |
| --- | --- |
| App name, window title | ThaFlow |
| Identifier (data folder, bundle id) | `com.thareah.thaflow` |
| Executable, Cargo package | `thaflow-desktop` (not `thaflow`, see the note in `src-tauri/Cargo.toml`) |
| npm / Angular project | `thaflow` |

The identifier was `com.thareah.thaflow.guard`. On the first launch under the new one, `legacy.rs` copies the old
folder's database (Telegram session, API credentials, history, settings) and quarantine vault into the new
folder. It is a copy: the old folder is left as it was and can be deleted by hand once the app is seen to work.

## Development

Requirements: Node 20+, Rust 1.80+, and the [Tauri v2 prerequisites](https://v2.tauri.app/start/prerequisites/)
for your platform (on Linux: `libwebkit2gtk-4.1-dev`, `libgtk-3-dev`, `librsvg2-dev`, `libayatana-appindicator3-dev`).

```bash
npm install
npm run dev              # Angular dev server + the desktop app
npm run app              # installers in src-tauri/target/release/bundle
npm run build            # Angular only
npm run sync:ocr         # refresh public/thaocr from a ThaOCR checkout
cd src-tauri && cargo test && cargo clippy --all-targets
```

### Telegram API credentials

Telegram requires an **API ID** and **API hash** for every third-party client
(create them once at <https://my.telegram.org/apps>). They never appear in frontend code. Provide
them either

- at build time: `THAFLOW_TG_API_ID=… THAFLOW_TG_API_HASH=… npm run app`, or
- at run time, once, in **Settings → Telegram API** (stored in the local SQLite database).

The MTProto session key is also kept in that database, in the app data directory.

### Cargo features

- `telegram` (default) — the grammers client. Without it the app still scans files and links.
- `yara` (default) — the pure-Rust `yara-x` engine and the built-in rules.

### Browser preview

`npm start` then open `http://localhost:4200/?preview` to review the UI in a browser with
clearly labelled sample data. Without `?preview` the browser build shows its error states, because
there is no backend outside the desktop app. The OCR pages work in the browser as they do on the website.
The desktop app never loads the preview backend.

### Content security policy

The policy in `src-tauri/tauri.conf.json` is applied to a **built** app only; `npm run dev` loads the dev server
and applies none. Check anything that loads a script, a worker, a font or a network address in a built app
(`npx tauri build --debug`) before trusting it.

- `script-src 'self' 'wasm-unsafe-eval'`: no remote scripts; WebAssembly for the OCR runtime and HarfBuzz.
- `connect-src` allows Hugging Face (`huggingface.co`, `*.hf.co`) for the model files, nothing else outside.
- `dangerousDisableAssetCspModification: ["style-src"]`: Angular adds component styles and style attributes at
  run time. Tauri would otherwise add a nonce to `style-src`, and a nonce turns `'unsafe-inline'` off, which
  blocked every component style in a built app.

## Verification

- EICAR test file: scan it with the File Scanner — the local hash blocklist and the
  `EICAR_Test_File` YARA rule both fire and the verdict is *Malicious*.
- `cargo test` covers the heuristics (double extensions, look-alike Telegram domains, URL extraction), the
  EICAR YARA path, the legacy data copy, and the save / drop bridges (file names, the one-time drop list).
- OCR in a built app: open Scan, add a photo, start. The first scan downloads the models (about 40 MB); the
  review page should show the text, Export should open a save dialog, and after a restart Documents still lists it.
