import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AsyncState } from '../../core/async-state';
import { TimeAgoPipe } from '../../core/format';
import { GuardApi } from '../../core/guard-api.service';
import type { EventDetail, ScanRecord } from '../../core/models';
import { UiIcon } from '../../shared/icon.component';
import { PageHeader } from '../../shared/page-header.component';
import { ScanResult } from '../../shared/scan-result.component';
import { UiEmpty, UiError, UiLoading } from '../../shared/states.component';
import { ThreatSeverity } from '../../shared/threat-severity.component';

@Component({
  selector: 'url-scanner-page',
  imports: [FormsModule, UiIcon, PageHeader, ScanResult, ThreatSeverity, UiEmpty, UiError, UiLoading, TimeAgoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './url-scanner.page.html',
})
export class UrlScannerPage implements OnInit {
  readonly api = inject(GuardApi);
  readonly result = new AsyncState<EventDetail>();
  readonly recent = new AsyncState<ScanRecord[]>();
  readonly url = signal('');

  ngOnInit(): void { this.loadRecent(); }

  loadRecent(): void {
    this.recent.run(async () => (await this.api.listScanHistory(200)).filter((s) => s.source === 'manual-url').slice(0, 12));
  }

  async check(ev?: Event): Promise<void> {
    ev?.preventDefault();
    const u = this.url().trim();
    if (!u) return;
    await this.result.run(() => this.api.scanUrl(u));
    this.loadRecent();
    this.api.refreshStatus();
  }

  recheck(r: ScanRecord): void {
    this.url.set(r.target);
    if (r.eventId) this.result.run(() => this.api.getEventDetail(r.eventId!));
  }
}
