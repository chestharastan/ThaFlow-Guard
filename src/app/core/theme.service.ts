import { Injectable, signal } from '@angular/core';

export type ThemeChoice = 'system' | 'light' | 'dark';
const KEY = 'thaflow.guard.theme';

/** Same behaviour as ThaFlow OCR: saved choice, else the system setting; the
 *  <html data-theme> attribute drives every token in styles.css. */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  readonly choice = signal<ThemeChoice>(this.readChoice());
  readonly effective = signal<'light' | 'dark'>('light');
  private readonly media = window.matchMedia?.('(prefers-color-scheme: dark)');

  constructor() {
    this.apply(false);
    this.media?.addEventListener?.('change', () => { if (this.choice() === 'system') this.apply(true); });
  }

  set(choice: ThemeChoice): void {
    this.choice.set(choice);
    try { if (choice === 'system') localStorage.removeItem(KEY); else localStorage.setItem(KEY, choice); } catch { /* private mode */ }
    this.apply(true);
  }

  toggle(): void {
    this.set(this.effective() === 'dark' ? 'light' : 'dark');
  }

  private readChoice(): ThemeChoice {
    try {
      const v = localStorage.getItem(KEY);
      return v === 'light' || v === 'dark' ? v : 'system';
    } catch { return 'system'; }
  }

  private apply(animate: boolean): void {
    const c = this.choice();
    const dark = c === 'dark' || (c === 'system' && !!this.media?.matches);
    const root = document.documentElement;
    if (animate) {
      root.classList.add('theme-anim');
      setTimeout(() => root.classList.remove('theme-anim'), 300);
    }
    root.setAttribute('data-theme', dark ? 'dark' : 'light');
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0f0f10' : '#f7f7f5');
    this.effective.set(dark ? 'dark' : 'light');
  }
}
