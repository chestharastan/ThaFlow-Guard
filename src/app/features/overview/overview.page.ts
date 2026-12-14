import { ChangeDetectionStrategy, Component, OnInit, computed, effect, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AsyncState, errorText } from '../../core/async-state';
import { TimeAgoPipe } from '../../core/format';
import { GuardApi } from '../../core/guard-api.service';
import { isPlainText, type SecurityEvent } from '../../core/models';
import { ToastService } from '../../core/toast.service';
import { OcrHost } from '../ocr/ocr-host.service';
import { UiIcon } from '../../shared/icon.component';
import { LiveActivityFeed } from '../../shared/live-activity-feed.component';
import { PageHeader } from '../../shared/page-header.component';
import { UiEmpty, UiError, UiLoading } from '../../shared/states.component';
import { ProtectionStatusCard } from './protection-status.component';
import { SecuritySummary } from './security-summary.component';

@Component({
  selector: 'overview-page',
  imports: [RouterLink, UiIcon, PageHeader, ProtectionStatusCard, SecuritySummary, LiveActivityFeed, UiEmpty, UiError, UiLoading, TimeAgoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './overview.page.html',
})
export class OverviewPage implements OnInit {
  readonly api = inject(GuardApi);
  readonly ocr = inject(OcrHost);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  readonly recent = new AsyncState<SecurityEvent[]>();
  readonly busy = signal(false);
  readonly liveId = signal<string | null>(null);

  readonly status = this.api.status;
  readonly telegram = computed(() => this.status()?.telegram ?? this.api.telegram());
  readonly connected = computed(() => this.telegram()?.state === 'connected');

  constructor() {
    effect(() => {
      const live = this.api.liveEvent();
      if (!live || isPlainText(live.event)) return;
      const cur = this.recent.data() ?? [];
      if (cur.some((e) => e.id === live.event.id)) return;
      this.recent.data.set([live.event, ...cur].slice(0, 8));
      this.liveId.set(live.event.id);
    });
  }

  ngOnInit(): void { this.load(); }

  load(): void {
    this.api.refreshStatus();
    // Plain text messages are left out here, so look as far back as the backend allows for the eight rows shown.
    this.recent.run(async () => (await this.api.listEvents({ limit: 1000 })).filter((e) => !isPlainText(e)).slice(0, 8));
  }

  async toggleMonitoring(): Promise<void> {
    const s = this.status();
    if (!s) return;
    this.busy.set(true);
    try {
      await this.api.setMonitoring(!s.monitoring.active);
      await this.api.refreshStatus();
      this.toast.show(s.monitoring.active ? 'Monitoring paused' : 'Monitoring resumed');
    } catch (e) { this.toast.show(errorText(e)); } finally { this.busy.set(false); }
  }

  open(e: SecurityEvent): void {
    this.router.navigate(['/activity'], { queryParams: { event: e.id } });
  }
}
