import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { GuardApi } from './core/guard-api.service';
import { ThemeService } from './core/theme.service';
import { ToastService } from './core/toast.service';
import { AppHeader } from './layout/app-header.component';
import { AppSidebar } from './layout/app-sidebar.component';
import { OcrFrame } from './features/ocr/ocr-frame.component';
import { OcrHost } from './features/ocr/ocr-host.service';
import { ConfirmService } from './shared/confirm.service';
import { IconSprite, UiIcon } from './shared/icon.component';

const SIDEBAR_KEY = 'thaflow.guard.sidebar';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, AppSidebar, AppHeader, OcrFrame, IconSprite, UiIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App implements OnInit {
  readonly api = inject(GuardApi);
  readonly toast = inject(ToastService);
  readonly confirm = inject(ConfirmService);
  readonly ocr = inject(OcrHost);
  private readonly theme = inject(ThemeService);

  readonly collapsed = signal(this.readCollapsed());

  ngOnInit(): void {
    void this.theme;
    this.api.start();
    window.addEventListener('keydown', (e) => {
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 's') { e.preventDefault(); this.toggleSidebar(); }
    });
  }

  toggleSidebar(): void {
    this.collapsed.update((v) => !v);
    try { localStorage.setItem(SIDEBAR_KEY, this.collapsed() ? 'collapsed' : 'open'); } catch { /* ignore */ }
  }

  private readCollapsed(): boolean {
    try { return localStorage.getItem(SIDEBAR_KEY) === 'collapsed'; } catch { return false; }
  }
}
