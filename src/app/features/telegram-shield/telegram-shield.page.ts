import { ChangeDetectionStrategy, Component, OnInit, computed, effect, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AsyncState, errorText } from '../../core/async-state';
import { TimeAgoPipe } from '../../core/format';
import { GuardApi } from '../../core/guard-api.service';
import type { SecurityEvent, Settings } from '../../core/models';
import { ToastService } from '../../core/toast.service';
import { UiIcon } from '../../shared/icon.component';
import { LiveActivityFeed } from '../../shared/live-activity-feed.component';
import { PageHeader } from '../../shared/page-header.component';
import { UiEmpty, UiError, UiLoading } from '../../shared/states.component';
import { TelegramConnection } from './telegram-connection.component';

@Component({
  selector: 'telegram-shield-page',
  imports: [RouterLink, UiIcon, PageHeader, TelegramConnection, LiveActivityFeed, UiEmpty, UiError, UiLoading, TimeAgoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './telegram-shield.page.html',
})
export class TelegramShieldPage implements OnInit {
  readonly api = inject(GuardApi);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  readonly telegram = this.api.telegram;
  readonly status = this.api.status;
  readonly connected = computed(() => this.telegram()?.state === 'connected');
  readonly recent = new AsyncState<SecurityEvent[]>();
  readonly settings = new AsyncState<Settings>();
  readonly busy = signal(false);

  constructor() {
    effect(() => {
      const live = this.api.liveEvent();
      if (!live || live.event.severity === 'clean') return;
      const cur = this.recent.data() ?? [];
      if (cur.some((e) => e.id === live.event.id)) return;
      this.recent.data.set([live.event, ...cur].slice(0, 10));
    });
  }

  ngOnInit(): void { this.load(); }

  load(): void {
    this.api.refreshStatus();
    this.recent.run(() => this.api.listEvents({ onlyThreats: true, limit: 10 }));
    this.settings.run(() => this.api.getSettings());
  }

  async setMonitoring(on: boolean): Promise<void> {
    if (this.status()?.monitoring.active === on) return;
    this.busy.set(true);
    try { await this.api.setMonitoring(on); await this.api.refreshStatus(); this.toast.show(on ? 'Monitoring enabled' : 'Monitoring paused'); }
    catch (e) { this.toast.show(errorText(e)); } finally { this.busy.set(false); }
  }

  async toggleSetting(key: 'notifyOnSuspicious' | 'notifyOnMalicious' | 'autoQuarantineMalicious' | 'startMonitoringOnLaunch'): Promise<void> {
    const s = this.settings.data();
    if (!s) return;
    const next = { ...s, [key]: !s[key] };
    this.settings.data.set(next);
    try { this.settings.data.set(await this.api.updateSettings(next)); this.toast.show('Saved'); }
    catch (e) { this.settings.data.set(s); this.toast.show(errorText(e)); }
  }

  open(e: SecurityEvent): void { this.router.navigate(['/activity'], { queryParams: { event: e.id } }); }
}
