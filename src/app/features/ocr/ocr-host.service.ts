import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { ThemeService, type ThemeChoice } from '../../core/theme.service';
import { TauriService } from '../../core/tauri.service';
import { ToastService } from '../../core/toast.service';
import { errorText } from '../../core/async-state';

/** App URL prefix of every OCR page: `/ocr/scan` shows the OCR's `#/scan`. */
export const OCR_PREFIX = '/ocr';
/** The copied ThaOCR site (public/thaocr, see scripts/sync-thaocr.mjs). */
const OCR_PAGE = 'thaocr/index.html';
const OCR_THEME_KEY = 'thaocr.theme';
/** OCR pages that use the full width; the top bar follows them. */
const WIDE = new Set(['review', 'select', 'pdf']);

const MIME: Record<string, string> = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif',
  bmp: 'image/bmp', tif: 'image/tiff', tiff: 'image/tiff', heic: 'image/heic', heif: 'image/heif', avif: 'image/avif',
};

type FrameWindow = Window & typeof globalThis & {
  applyTheme?: (animate?: boolean) => void;
  addAndShow?: (files: File[]) => unknown;
};
type DropTarget = HTMLElement & { ondrop: ((ev: DragEvent) => unknown) | null };

/**
 * Hosts the ThaOCR tools (PDF, Scan, Select, Documents) inside ThaFlow.
 *
 * ThaOCR stays what it is, a static site in a same-origin frame, so its code is reused unchanged. This service is
 * the glue around it: the app URL and the OCR's own hash route follow each other, the theme is shared, and the
 * things a website asks of a browser are answered by the desktop app (a save dialog for exports, the system
 * browser for outside links, files dropped on the window).
 */
@Injectable({ providedIn: 'root' })
export class OcrHost {
  private readonly router = inject(Router);
  private readonly theme = inject(ThemeService);
  private readonly tauri = inject(TauriService);
  private readonly toast = inject(ToastService);

  private readonly url = signal(this.router.url);
  /** An OCR page is the current page. */
  readonly active = computed(() => isOcrUrl(this.url()));
  /** The OCR route name while one is shown: `scan`, `pdf`, `review`… */
  readonly section = computed(() => (this.active() ? ocrPath(this.url()).split('/')[1] || 'scan' : null));
  readonly wide = computed(() => WIDE.has(this.section() ?? ''));
  /** True from the first visit on: the frame is created once and kept, so a running scan survives page changes. */
  readonly needed = signal(false);
  readonly ready = signal(false);
  /** The OCR's "running" chip, mirrored in ThaFlow's sidebar. */
  readonly running = signal<{ text: string; percent: string } | null>(null);
  readonly documents = signal<number | null>(null);

  private frame: HTMLIFrameElement | null = null;
  private watchers: MutationObserver[] = [];
  private saving: Promise<void> = Promise.resolve();
  private dropHooked = false;
  private dropHover: HTMLElement | null = null;

  constructor() {
    this.router.events.subscribe((e) => {
      if (!(e instanceof NavigationEnd)) return;
      this.url.set(e.urlAfterRedirects);
      this.followApp();
    });
    // ThaFlow's theme is the one theme; the OCR page follows it.
    effect(() => this.pushTheme(this.theme.choice()));
    // The theme buttons on the OCR's own Settings page write the OCR key; take the choice over.
    window.addEventListener('storage', (e) => {
      if (e.key !== OCR_THEME_KEY) return;
      const choice: ThemeChoice = e.newValue === 'light' || e.newValue === 'dark' ? e.newValue : 'system';
      if (choice !== this.theme.choice()) this.theme.set(choice);
    });
    this.followApp();
  }

  /** Called by the frame component once its <iframe> exists. */
  mount(frame: HTMLIFrameElement): void {
    this.frame = frame;
    frame.addEventListener('load', () => this.onLoad());
    this.pushTheme(this.theme.choice());
    frame.src = OCR_PAGE + '#' + ocrPath(this.url());
    if (this.tauri.native) void this.hookDrop();
  }

  // ---------------------------------------------------------------- routes

  /** The app moved: create the frame on the first OCR page, then point the OCR at the same page. */
  private followApp(): void {
    if (!this.active()) return;
    if (!this.needed()) { this.needed.set(true); return; }
    const win = this.window();
    if (!win || !this.ready() || !isOcrPage(win)) return;
    const want = '#' + ocrPath(this.url());
    if (win.location.hash === want) return;
    // An absolute URL: a bare "#/pdf" handed to another window's location is resolved against THIS page, which
    // would load ThaFlow itself inside the frame. replace(): the app's own navigation already made the history entry.
    const target = new URL(win.location.href);
    target.hash = want;
    win.location.replace(target.href);
  }

  /** The OCR moved by itself (a link, the end of a scan): the app URL follows, while an OCR page is shown. */
  private followFrame(): void {
    const win = this.window();
    if (!win || !this.active()) return;
    const hash = win.location.hash;
    if (!hash.startsWith('#/')) return;
    const want = OCR_PREFIX + hash.slice(1);
    if (this.router.url !== want) void this.router.navigateByUrl(want, { replaceUrl: true });
  }

  // ---------------------------------------------------------------- frame

  private window(): FrameWindow | null {
    try { return (this.frame?.contentWindow as FrameWindow | null) ?? null; } catch { return null; }
  }

  /** Runs on every load of the OCR page (it reloads itself after "Reset everything"). */
  private onLoad(): void {
    const win = this.window();
    if (!win || !isOcrPage(win)) return;
    this.watchers.forEach((w) => w.disconnect());
    this.watchers = [];
    const doc = win.document;

    win.addEventListener('hashchange', () => this.followFrame());
    this.watch(doc.getElementById('running'), (el) => {
      this.running.set(el.classList.contains('hide') ? null : {
        text: doc.getElementById('running_txt')?.textContent?.trim() || 'Working…',
        percent: doc.getElementById('running_pct')?.textContent?.trim() ?? '',
      });
    });
    this.watch(doc.getElementById('n_docs'), (el) => this.documents.set(Number(el.textContent) || 0));
    if (this.tauri.native) this.installDesktopBridge(win);

    this.ready.set(true);
    this.followApp();  // the app may have moved on while the page was loading
  }

  private watch(el: HTMLElement | null, read: (el: HTMLElement) => void): void {
    if (!el) return;
    read(el);
    const mo = new MutationObserver(() => read(el));
    mo.observe(el, { attributes: true, childList: true, characterData: true, subtree: true });
    this.watchers.push(mo);
  }

  private pushTheme(choice: ThemeChoice): void {
    try {
      if (choice === 'system') localStorage.removeItem(OCR_THEME_KEY); else localStorage.setItem(OCR_THEME_KEY, choice);
    } catch { /* private mode */ }
    try { this.window()?.applyTheme?.(true); } catch { /* the page is still loading */ }
  }

  // ---------------------------------------------------------------- desktop: saving and outside links

  /**
   * A website saves a file by clicking a hidden `<a download>` on a blob. A desktop webview has no downloads bar,
   * so those clicks become a save dialog; `target="_blank"` links and `window.open` go to the system browser.
   */
  private installDesktopBridge(win: FrameWindow): void {
    const anchor = win.HTMLAnchorElement.prototype;
    const click = anchor.click;
    const host = this;
    anchor.click = function (this: HTMLAnchorElement): void {
      if (!host.takeSave(win, this)) click.call(this);
    };
    win.document.addEventListener('click', (e) => {
      const a = (e.target as Element | null)?.closest?.('a') as HTMLAnchorElement | null;
      if (!a) return;
      if (this.takeSave(win, a) || this.takeOutside(a)) e.preventDefault();
    }, true);
    win.open = (url?: string | URL): WindowProxy | null => {
      const target = String(url ?? '');
      if (/^https?:/i.test(target)) void this.openOutside(target);
      else this.toast.show('There are no tabs in the desktop app. Use Download to save the picture.');
      return null;
    };
  }

  private takeSave(win: FrameWindow, a: HTMLAnchorElement): boolean {
    if (!a.hasAttribute('download') || !/^(blob|data):/i.test(a.href)) return false;
    const name = a.download || 'download';
    // fetch now: the page revokes its blob URL a moment after the click
    const body = win.fetch(a.href).then((r) => r.arrayBuffer());
    this.saving = this.saving.then(() => this.save(name, body));
    return true;
  }

  private async save(name: string, body: Promise<ArrayBuffer>): Promise<void> {
    try {
      const saved = await this.tauri.invokeBytes<string | null>('save_export', new Uint8Array(await body), { 'x-file-name': encodeURIComponent(name) });
      if (saved) this.toast.show('Saved · ' + (saved.split(/[\\/]/).pop() ?? name));
    } catch (e) {
      this.toast.show('Could not save ' + name + ' · ' + errorText(e), 5000);
    }
  }

  private takeOutside(a: HTMLAnchorElement): boolean {
    if (a.target !== '_blank' || !/^https?:/i.test(a.href)) return false;
    void this.openOutside(a.href);
    return true;
  }

  private async openOutside(url: string): Promise<void> {
    try {
      const { openUrl } = await import('@tauri-apps/plugin-opener');
      await openUrl(url);
    } catch (e) { this.toast.show(errorText(e)); }
  }

  // ---------------------------------------------------------------- desktop: files dropped on the window

  /**
   * The desktop window takes file drops natively (the File Scanner needs real paths), so the OCR page never sees
   * an HTML drop. While an OCR page is shown, dropped images and PDFs are read by the backend and handed to the
   * drop zone under the pointer, as the files of a normal drop.
   */
  private async hookDrop(): Promise<void> {
    if (this.dropHooked) return;
    this.dropHooked = true;
    try {
      const { getCurrentWebview } = await import('@tauri-apps/api/webview');
      await getCurrentWebview().onDragDropEvent((event) => {
        const p = event.payload;
        if (!this.active() || !this.ready()) { this.hover(null); return; }
        if (p.type === 'leave') { this.hover(null); return; }
        const x = p.position.x / window.devicePixelRatio, y = p.position.y / window.devicePixelRatio;
        if (p.type !== 'drop') { this.hover(this.dropZoneAt(x, y, false)); return; }
        this.hover(null);
        void this.deliverDrop(p.paths, this.dropZoneAt(x, y, true));
      });
    } catch (e) { console.warn('drag-drop unavailable', e); }
  }

  private hover(zone: HTMLElement | null): void {
    if (this.dropHover === zone) return;
    this.dropHover?.classList.remove('on');
    zone?.classList.add('on');
    this.dropHover = zone;
  }

  /**
   * The OCR element that accepts drops at a point of ThaFlow's window; failing that, the page's drop zone.
   * `anywhere` also looks at every other element of the page (the PDF page grid takes drops without being a
   * `.drop` box); that is for the drop itself, not for each pointer move.
   */
  private dropZoneAt(x: number, y: number, anywhere: boolean): DropTarget | null {
    const win = this.window();
    if (!win || !this.frame) return null;
    const box = this.frame.getBoundingClientRect();
    const accepts = (el: Element | null): el is DropTarget => !!el && typeof (el as DropTarget).ondrop === 'function';
    let el = win.document.elementFromPoint(x - box.left, y - box.top);
    while (el && !accepts(el)) el = el.parentElement;
    if (accepts(el)) return el;
    const view = win.document.getElementById('view') ?? win.document.body;
    return Array.from(view.querySelectorAll<HTMLElement>(anywhere ? '*' : '.drop')).find(accepts) ?? null;
  }

  private async deliverDrop(paths: string[], zone: DropTarget | null): Promise<void> {
    const win = this.window();
    if (!win) return;
    const wanted = paths.filter((p) => extension(p) in MIME);
    if (!wanted.length) { this.toast.show('Drop images or PDF files here.'); return; }
    try {
      const files: File[] = [];
      for (const path of wanted) {
        const bytes = await this.tauri.invoke<ArrayBuffer>('read_dropped_file', { path });
        files.push(new win.File([bytes], path.split(/[\\/]/).pop() ?? 'file', { type: MIME[extension(path)] }));
      }
      // the drop handlers read `dataTransfer.files`; this is the same call a real drop makes
      const drop = { preventDefault() { /* nothing to cancel */ }, stopPropagation() { /* same */ }, dataTransfer: { files } };
      if (zone?.ondrop) await zone.ondrop(drop as unknown as DragEvent);
      else if (win.addAndShow) await win.addAndShow(files);
      else this.toast.show('Open Scan, Select or PDF to drop files.');
    } catch (e) {
      this.toast.show('Could not read the dropped file · ' + errorText(e), 5000);
    }
  }
}

/** The frame shows the OCR page (and not a blank document while it loads). */
function isOcrPage(win: Window): boolean {
  return win.location.pathname.endsWith('/' + OCR_PAGE);
}

function isOcrUrl(url: string): boolean {
  return url === OCR_PREFIX || url.startsWith(OCR_PREFIX + '/');
}

/** `/ocr/review/abc` -> `/review/abc`; the bare prefix means Scan. */
function ocrPath(url: string): string {
  const rest = isOcrUrl(url) ? url.slice(OCR_PREFIX.length).split(/[?#]/)[0] : '';
  return rest.length > 1 ? rest : '/scan';
}

function extension(path: string): string {
  return (/\.([a-z0-9]+)$/i.exec(path)?.[1] ?? '').toLowerCase();
}
