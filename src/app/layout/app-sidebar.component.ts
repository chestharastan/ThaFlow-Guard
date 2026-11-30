import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { GuardApi } from '../core/guard-api.service';
import { ThemeService } from '../core/theme.service';
import { UiIcon } from '../shared/icon.component';

export interface NavItem { path: string; label: string; icon: string; count?: () => number | null; countTone?: 'bad'; }

/** The ThaFlow sidebar: brand block, page tabs, the "running" chip, and the private-device foot. */
@Component({
  selector: 'app-sidebar',
  imports: [RouterLink, RouterLinkActive, UiIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'side', role: 'complementary', 'aria-label': 'Main' },
  template: `
    <div class="side-top">
      <a class="brand" routerLink="/overview" aria-label="ThaFlow Guard overview">
        <svg class="mark" viewBox="0 0 792.53 791.42" aria-hidden="true">
          <path fill="#f2eee3" d="m5.74,347.98c2.95-32.15,5.25-64.36,6.35-96.63C18.74,55.04,169.58,48.29,378.34,7.01c221.05-43.71,381.76,124.54,408.37,292.23,24.98,157.35-28.72,457.08-197.32,488.3-167.89,31.09-510.61-133.44-561.98-187.33C-8.02,563.05-1.58,427.75,5.74,347.98Z"/>
          <g transform="translate(396.27 395.71) scale(21.5) translate(-12 -12)" fill="none" stroke="#111" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="m9 12 2 2 4-4"/>
          </g>
        </svg>
        <div><b>ThaFlow Guard</b><span>Telegram Shield</span></div>
      </a>
      <button class="sidetog" type="button" [title]="collapsed() ? 'Open sidebar' : 'Close sidebar'" [attr.aria-label]="collapsed() ? 'Open sidebar' : 'Close sidebar'" [attr.aria-expanded]="!collapsed()" (click)="toggle.emit()">
        <ui-icon name="panel" />
      </button>
    </div>

    <nav class="tabs" aria-label="Pages">
      @for (item of items; track item.path) {
        <a class="nav" [class.more]="$index >= 5" [routerLink]="item.path" routerLinkActive="cur" [attr.aria-label]="item.label">
          <ui-icon [name]="item.icon" />
          <span class="t">{{ item.label }}</span>
          @if (item.count) {
            <span class="count" [class.bad]="item.countTone === 'bad' && (item.count() ?? 0) > 0">{{ (item.count() ?? 0) > 0 ? item.count() : '' }}</span>
          }
        </a>
      }
    </nav>

    @if (telegram(); as tg) {
      <a class="running" [class.paused]="tg.state === 'connected' && !tg.monitoring" [class.off]="tg.state !== 'connected'" routerLink="/telegram" aria-label="Monitoring status">
        <span class="dot"></span>
        <span class="grow ellip">{{ runningText() }}</span>
        @if (tg.state === 'connected' && tg.monitoring) { <b class="num">{{ tg.monitoredChats }}</b> }
      </a>
    }

    <div class="spacer"></div>
    <div class="foot">
      <span class="devchip" title="Inspection runs on this device. Nothing is uploaded.">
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
  readonly collapsed = input(false);
  readonly toggle = output<void>();

  readonly telegram = this.api.telegram;
  readonly items: NavItem[] = [
    { path: '/overview', label: 'Overview', icon: 'shield' },
    { path: '/telegram', label: 'Telegram Shield', icon: 'send' },
    { path: '/activity', label: 'Live Activity', icon: 'activity' },
    { path: '/chats', label: 'Chat Management', icon: 'chats', count: () => this.api.status()?.counters.monitoredChats ?? null },
    { path: '/alerts', label: 'Security Alerts', icon: 'bell', count: () => this.api.status()?.counters.openAlerts ?? null, countTone: 'bad' },
    { path: '/scan/file', label: 'File Scanner', icon: 'file-search' },
    { path: '/scan/url', label: 'URL Scanner', icon: 'link' },
    { path: '/quarantine', label: 'Quarantine', icon: 'box', count: () => this.api.status()?.counters.quarantined ?? null },
    { path: '/history', label: 'Scan History', icon: 'clock' },
    { path: '/settings', label: 'Settings', icon: 'sliders' },
  ];

  readonly runningText = computed(() => {
    const tg = this.telegram();
    if (!tg) return '';
    if (tg.state === 'connecting') return 'Connecting…';
    if (tg.state !== 'connected') return 'Telegram not connected';
    return tg.monitoring ? 'Monitoring' : 'Monitoring paused';
  });
}
