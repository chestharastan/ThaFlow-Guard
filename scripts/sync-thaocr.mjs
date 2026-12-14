#!/usr/bin/env node
// Copies the ThaOCR static site into public/thaocr/ so ThaFlow can show its tools (PDF, Scan, Select,
// Documents) inside the desktop app.
//
//   npm run sync:ocr                      # from the default checkout (see DEFAULT_SOURCES)
//   npm run sync:ocr -- /path/to/ThaFlow-OCR
//   THAOCR_SRC=/path/to/ThaFlow-OCR npm run sync:ocr
//
// The copy is the OCR site as it is, with one change: index.html also loads ../thaocr-embed/embed.css
// and ../thaocr-embed/embed.js (kept in this repo, next to the copy), which hide the OCR's own sidebar
// and point its libraries at the copies bundled with the app. Nothing in the OCR repository is touched.

import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEST = join(ROOT, 'public', 'thaocr');
const DEFAULT_SOURCES = [
  join(ROOT, '..', 'ThaFlow-OCR'),
  join(homedir(), 'Desktop', 'Tha-Flow app', 'ThaOCR', 'ThaFlow-OCR'),
];

/** Never copied: repository files, hosting config, the dev server, the engine test page, and local library copies
 *  (the app bundles the libraries from node_modules instead, see angular.json). Dotfiles are skipped as well. */
const SKIP = new Set(['CLAUDE.md', 'README.md', 'serve.py', 'test.html', 'vercel.json', '_headers', 'ThaASR', 'vendor', 'node_modules']);

const EMBED_CSS = '<link rel="stylesheet" href="../thaocr-embed/embed.css">';
const EMBED_JS = '<script src="../thaocr-embed/embed.js"></script>';

function fail(message) {
  console.error(`sync-thaocr: ${message}`);
  process.exit(1);
}

function findSource() {
  const asked = process.argv[2] || process.env.THAOCR_SRC;
  const candidates = asked ? [resolve(asked)] : DEFAULT_SOURCES;
  const found = candidates.find((dir) => existsSync(join(dir, 'index.html')) && existsSync(join(dir, 'ocr', 'engine.js')));
  if (!found) fail(`no ThaOCR checkout found. Looked in:\n  ${candidates.join('\n  ')}\nPass the folder as an argument or set THAOCR_SRC.`);
  return found;
}

function git(dir, ...args) {
  try { return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); }
  catch { return ''; }
}

/** Insert `addition` right before the one place `anchor` appears; anything else means the OCR page changed shape. */
function insertBefore(html, anchor, addition) {
  const first = html.indexOf(anchor);
  if (first < 0 || html.indexOf(anchor, first + anchor.length) >= 0) fail(`index.html: expected exactly one "${anchor}". The OCR page changed; update scripts/sync-thaocr.mjs.`);
  return html.slice(0, first) + addition + '\n' + html.slice(first);
}

const src = findSource();
const dirty = git(src, 'status', '--porcelain');
if (dirty) console.warn('sync-thaocr: the ThaOCR checkout has uncommitted changes; they are copied too.');

rmSync(DEST, { recursive: true, force: true });
mkdirSync(DEST, { recursive: true });
let files = 0;
let bytes = 0;
for (const name of readdirSync(src)) {
  if (name.startsWith('.') || SKIP.has(name)) continue;
  cpSync(join(src, name), join(DEST, name), {
    recursive: true,
    filter: (from) => {
      const base = from.split(/[\\/]/).pop();
      if (base.startsWith('.')) return false;
      const st = statSync(from);
      if (st.isFile()) { files++; bytes += st.size; }
      return true;
    },
  });
}

// The embed hook: the stylesheet last in <head>, the script after every OCR module and before the app boots.
const indexPath = join(DEST, 'index.html');
let html = readFileSync(indexPath, 'utf8');
html = insertBefore(html, '</head>', EMBED_CSS);
html = insertBefore(html, '<script src="app.js"></script>', EMBED_JS);
writeFileSync(indexPath, html);

// Every local script and stylesheet the page asks for must have been copied.
for (const [, ref] of html.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)="([^"#?]+)"/g)) {
  if (/^[a-z]+:/i.test(ref) || ref.startsWith('../thaocr-embed/')) continue;
  if (!existsSync(join(DEST, ref))) fail(`index.html refers to "${ref}", which was not copied.`);
}

writeFileSync(join(DEST, 'SOURCE.json'), JSON.stringify({
  project: 'ThaOCR (ThaFlow-OCR)',
  commit: git(src, 'rev-parse', 'HEAD') || null,
  subject: git(src, 'log', '-1', '--format=%s') || null,
  committedAt: git(src, 'log', '-1', '--format=%cI') || null,
  uncommittedChanges: !!dirty,
  note: 'Copied by scripts/sync-thaocr.mjs. Do not edit here: change ThaOCR, then run "npm run sync:ocr".',
}, null, 2) + '\n');

console.log(`sync-thaocr: ${files} files, ${(bytes / 1e6).toFixed(1)} MB -> public/thaocr (${git(src, 'rev-parse', '--short', 'HEAD') || 'no git'})`);
