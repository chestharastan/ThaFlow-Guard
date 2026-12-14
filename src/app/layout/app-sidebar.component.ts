import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { GuardApi } from '../core/guard-api.service';
import { ThemeService } from '../core/theme.service';
import { OcrHost } from '../features/ocr/ocr-host.service';
import { UiIcon } from '../shared/icon.component';

export interface NavItem {
  path: string; label: string; icon: string;
  count?: () => number | null; countTone?: 'bad';
  /** OCR pages: the OCR routes this item stands for (Scan is also the running job, Documents also one document). */
  ocr?: string[];
}
export interface NavGroup { label: string; items: NavItem[]; }

/** The ThaFlow sidebar: brand block, the tools of each product, the "running" chips, and the private-device foot. */
@Component({
  selector: 'app-sidebar',
  imports: [RouterLink, RouterLinkActive, UiIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'side', role: 'complementary', 'aria-label': 'Main' },
  template: `
    <div class="side-top">
      <a class="brand" routerLink="/overview" aria-label="ThaFlow overview">
        <svg class="mark" viewBox="0 0 792.53 791.42" aria-hidden="true">
          <path fill="#f2eee3" d="m5.74,347.98c2.95-32.15,5.25-64.36,6.35-96.63C18.74,55.04,169.58,48.29,378.34,7.01c221.05-43.71,381.76,124.54,408.37,292.23,24.98,157.35-28.72,457.08-197.32,488.3-167.89,31.09-510.61-133.44-561.98-187.33C-8.02,563.05-1.58,427.75,5.74,347.98Z"/>
          <path fill="#111" d="m318.8,452.55c0,41.06,31.32,76.2,72.29,78.87,23.42,1.52,44.78-7.4,59.92-22.54,14.02-14.02,22.71-33.37,22.71-54.76v-77.46h0c-15.43,0-27.94-12.51-27.94-27.94h0c0-15.43,12.51-27.94,27.94-27.94h55.87v131.22c0,71.24-55.06,131.56-126.21,135.27-76.86,4-140.47-57.16-140.47-133.15v-245.08h210.8v-55.87s55.87,0,55.87,0v111.75h-210.8v187.64Z"/>
        </svg>
        <div><b>ThaFlow</b><span>OCR · Guard</span></div>
      </a>
      <button class="sidetog" type="button" [title]="collapsed() ? 'Open sidebar' : 'Close sidebar'" [attr.aria-label]="collapsed() ? 'Open sidebar' : 'Close sidebar'" [attr.aria-expanded]="!collapsed()" (click)="toggle.emit()">
        <ui-icon name="panel" />
      </button>
    </div>

    <nav class="tabs" aria-label="Pages">
      @for (group of groups; track $index; let g = $index) {
        @if (group.label) { <div class="nav-group" [class.first]="g === 0">{{ group.label }}</div> } @else { <div class="nav-gap"></div> }
        @for (item of group.items; track item.path) {
          @if (item.ocr) {
            <a class="nav" [class.more]="isMore(item)" [routerLink]="item.path" [class.cur]="item.ocr.includes(ocr.section() ?? '')" [attr.aria-current]="item.ocr.includes(ocr.section() ?? '') ? 'page' : null" [attr.aria-label]="item.label">
              <ui-icon [name]="item.icon" />
              <span class="t">{{ item.label }}</span>
              @if (item.count) { <span class="count">{{ (item.count() ?? 0) > 0 ? item.count() : '' }}</span> }
            </a>
          } @else {
            <a class="nav" [class.more]="isMore(item)" [routerLink]="item.path" routerLinkActive="cur" ariaCurrentWhenActive="page" [attr.aria-label]="item.label">
              <ui-icon [name]="item.icon" />
              <span class="t">{{ item.label }}</span>
              @if (item.count) {
                <span class="count" [class.bad]="item.countTone === 'bad' && (item.count() ?? 0) > 0">{{ (item.count() ?? 0) > 0 ? item.count() : '' }}</span>
              }
            </a>
          }
        }
      }
    </nav>

    @if (ocr.running(); as job) {
      <a class="running" routerLink="/ocr/process" aria-label="OCR running · show progress">
        <span class="spin"></span>
        <span class="grow ellip">{{ job.text }}</span>
        @if (job.percent) { <b class="num">{{ job.percent }}</b> }
      </a>
    }
    @if (telegram(); as tg) {
      <a class="running" [class.paused]="tg.state === 'connected' && !tg.monitoring" [class.off]="tg.state !== 'connected'" routerLink="/telegram" aria-label="Monitoring status">
        <span class="dot"></span>
        <span class="grow ellip">{{ runningText() }}</span>
        @if (tg.state === 'connected' && tg.monitoring) { <b class="num">{{ tg.monitoredChats }}</b> }
      </a>
    }

    <div class="spacer"></div>
    <div class="foot">
      <span class="devchip" title="OCR and inspection run on this device. Nothing is uploaded.">
        <ui-icon name="shield" size="s" /><span>Private · On-device</span>
      </span>
      <button class="iconbtn themetog" type="button" [title]="theme.effective() === 'dark' ? 'Light mode' : 'Dark mode'" [attr.aria-label]="theme.effective() === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'" (click)="theme.toggle()">
        <svg class="i ic-moon" aria-hidden="true"><use href="#i-moon"/></svg>
        <svg class="i ic-sun" aria-hidden="true"><use href="#i-sun"/></svg>
      </button>
    </div>
  `,
})
export class AppSidebar {
  readonly api = inject(GuardApi);
  readonly theme = inject(ThemeService);
  readonly ocr = inject(OcrHost);
  readonly collapsed = input(false);
  readonly toggle = output<void>();

  readonly telegram = this.api.telegram;
  /**
   * Three places only. Every other page still exists and is opened from Overview (the OCR card for the
   * other OCR tools, the Guard card and the sections under it for Telegram, alerts, scanners and Settings).
   */
  readonly groups: NavGroup[] = [
    { label: '', items: [
      { path: '/overview', label: 'Overview', icon: 'shield' },
      // current on every OCR page, not only Scan
      { path: '/ocr/scan', label: 'OCR Scan', icon: 'scan', ocr: ['scan', 'process', 'pdf', 'select', 'documents', 'review', 'settings', 'help', 'home'] },
      { path: '/chats', label: 'Chat Management', icon: 'chats', count: () => this.api.status()?.counters.monitoredChats ?? null },
    ] },
  ];
  /** A narrow window shows the same three as tabs at the bottom. */
  private readonly primary = new Set(['/overview', '/ocr/scan', '/chats']);

  isMore(item: NavItem): boolean { return !this.primary.has(item.path); }

  readonly runningText = computed(() => {
    const tg = this.telegram();
    if (!tg) return '';
    if (tg.state === 'connecting') return 'Connecting…';
    if (tg.state !== 'connected') return 'Telegram not connected';
    return tg.monitoring ? 'Monitoring' : 'Monitoring paused';
  });
}
