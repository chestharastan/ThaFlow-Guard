import { ChangeDetectionStrategy, Component, OnInit, computed, effect, inject, signal } from '@angular/core';
import { AsyncState, errorText } from '../../core/async-state';
import { TimeAgoPipe, FullDatePipe } from '../../core/format';
import { GuardApi } from '../../core/guard-api.service';
import type { Alert, EventDetail } from '../../core/models';
import { ToastService } from '../../core/toast.service';
import { AlertDetails } from '../../shared/alert-details.component';
import { UiIcon } from '../../shared/icon.component';
import { PageHeader } from '../../shared/page-header.component';
import { UiEmpty, UiError, UiLoading } from '../../shared/states.component';
import { ThreatSeverity } from '../../shared/threat-severity.component';

@Component({
  selector: 'security-alerts-page',
  imports: [UiIcon, PageHeader, AlertDetails, ThreatSeverity, UiEmpty, UiError, UiLoading, TimeAgoPipe, FullDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './security-alerts.page.html',
  styleUrl: './security-alerts.page.css',
})
export class SecurityAlertsPage implements OnInit {
  readonly api = inject(GuardApi);
  private readonly toast = inject(ToastService);

  readonly alerts = new AsyncState<Alert[]>();
  readonly detail = new AsyncState<EventDetail>();
  readonly showAll = signal(false);
  readonly selected = signal<Alert | null>(null);
  readonly openCount = computed(() => (this.alerts.data() ?? []).filter((a) => !a.acknowledged).length);

  constructor() {
    effect(() => {
      const live = this.api.liveAlert();
      if (!live) return;
      const cur = this.alerts.data() ?? [];
      if (cur.some((a) => a.id === live.alert.id)) return;
      this.alerts.data.set([live.alert, ...cur]);
    });
  }

  ngOnInit(): void { this.load(); }

  load(): void { this.alerts.run(() => this.api.listAlerts(this.showAll()), { keep: true }); }
  setShowAll(v: boolean): void { this.showAll.set(v); this.load(); }

  review(a: Alert): void {
    this.selected.set(a);
    this.detail.run(() => this.api.getEventDetail(a.eventId));
  }

  closeDetail(): void { this.selected.set(null); this.detail.data.set(null); }

  async acknowledge(a: Alert): Promise<void> {
    try {
      await this.api.acknowledgeAlert(a.id);
      this.alerts.data.update((list) => (list ?? []).map((x) => (x.id === a.id ? { ...x, acknowledged: true } : x)).filter((x) => this.showAll() || !x.acknowledged));
      this.api.refreshStatus();
    } catch (e) { this.toast.show(errorText(e)); }
  }

  async acknowledgeAll(): Promise<void> {
    try {
      await this.api.acknowledgeAllAlerts();
      this.toast.show('All alerts marked as reviewed');
      this.load();
      this.api.refreshStatus();
    } catch (e) { this.toast.show(errorText(e)); }
  }
}
