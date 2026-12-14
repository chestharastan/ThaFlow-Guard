import { ChangeDetectionStrategy, Component, OnInit, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AsyncState, errorText } from '../../core/async-state';
import { BytesPipe, DateTimePipe, FullDatePipe } from '../../core/format';
import { GuardApi } from '../../core/guard-api.service';
import { SOURCE_LABEL, type EventSource, type ScanRecord } from '../../core/models';
import { ToastService } from '../../core/toast.service';
import { ConfirmService } from '../../shared/confirm.service';
import { UiIcon } from '../../shared/icon.component';
import { PageHeader } from '../../shared/page-header.component';
import { UiEmpty, UiError, UiLoading } from '../../shared/states.component';
import { ThreatSeverity } from '../../shared/threat-severity.component';

@Component({
  selector: 'scan-history-page',
  imports: [FormsModule, UiIcon, PageHeader, ThreatSeverity, UiEmpty, UiError, UiLoading, BytesPipe, DateTimePipe, FullDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './scan-history.page.html',
  styles: `
    /* The table measures its own card and scrolls inside it as a last resort. */
    .wrap{overflow-x:auto;container:history/inline-size}
    /* Target and Summary share what the fixed columns leave (When 144, Source 107,
       Verdict 129, Size 81, Took 75). Their text has no intrinsic width, so a long
       file name or link truncates instead of widening the table. */
    .c-target{width:45%;min-width:160px}
    .c-sum{width:55%;min-width:160px}
    .cut{display:block;width:0;min-width:100%}
    @container history (max-width:999px){.c-size,.c-took{display:none}}
    @container history (max-width:799px){.c-sum{display:none}.c-target{width:100%}}
  `,
})
export class ScanHistoryPage implements OnInit {
  readonly api = inject(GuardApi);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);

  readonly scans = new AsyncState<ScanRecord[]>();
  readonly source = signal<EventSource | 'all'>('all');
  readonly query = signal('');
  readonly sourceLabel = SOURCE_LABEL;

  readonly visible = computed(() => {
    const q = this.query().trim().toLowerCase();
    return (this.scans.data() ?? []).filter((s) => (this.source() === 'all' || s.source === this.source()) && (!q || s.target.toLowerCase().includes(q) || s.summary.toLowerCase().includes(q) || (s.sha256 ?? '').includes(q)));
  });
  readonly stats = computed(() => {
    const all = this.scans.data() ?? [];
    return { total: all.length, threats: all.filter((s) => s.severity === 'malicious').length, suspicious: all.filter((s) => s.severity === 'suspicious').length };
  });

  constructor() {
    effect(() => { if (this.api.liveEvent()) this.load(); });
  }

  ngOnInit(): void { this.load(); }
  load(): void { this.scans.run(() => this.api.listScanHistory(500), { keep: true }); }

  open(r: ScanRecord): void { if (r.eventId) this.router.navigate(['/activity'], { queryParams: { event: r.eventId } }); }

  async clear(): Promise<void> {
    const ok = await this.confirm.ask({ title: 'Clear scan history?', text: 'All events, alerts and scan records are removed from this device. Quarantined files are kept.', confirmLabel: 'Clear history', danger: true });
    if (!ok) return;
    try { await this.api.clearHistory(); this.toast.show('History cleared'); this.load(); this.api.refreshStatus(); }
    catch (e) { this.toast.show(errorText(e)); }
  }
}
