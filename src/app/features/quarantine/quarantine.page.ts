import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AsyncState, errorText } from '../../core/async-state';
import { GuardApi } from '../../core/guard-api.service';
import type { QuarantineItem } from '../../core/models';
import { ToastService } from '../../core/toast.service';
import { ConfirmService } from '../../shared/confirm.service';
import { UiIcon } from '../../shared/icon.component';
import { PageHeader } from '../../shared/page-header.component';
import { UiEmpty, UiError, UiLoading } from '../../shared/states.component';
import { QuarantineList } from './quarantine-list.component';

@Component({
  selector: 'quarantine-page',
  imports: [UiIcon, PageHeader, QuarantineList, UiEmpty, UiError, UiLoading],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './quarantine.page.html',
})
export class QuarantinePage implements OnInit {
  readonly api = inject(GuardApi);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);

  readonly items = new AsyncState<QuarantineItem[]>();
  readonly showAll = signal(false);
  readonly busyId = signal<string | null>(null);
  readonly visible = computed(() => (this.items.data() ?? []).filter((q) => this.showAll() || q.status === 'quarantined'));
  readonly held = computed(() => (this.items.data() ?? []).filter((q) => q.status === 'quarantined').length);
  readonly vaultDir = computed(() => { const d = this.api.appInfo()?.dataDir; return d ? `${d}/quarantine` : null; });

  ngOnInit(): void { this.load(); }
  load(): void { this.items.run(() => this.api.listQuarantine(), { keep: true }); }

  async restore(q: QuarantineItem): Promise<void> {
    const ok = await this.confirm.ask({ title: `Restore "${q.originalName}"?`, text: 'The file is moved back out of the vault. Only do this if you are sure it is safe; the original verdict stays on record.', confirmLabel: 'Restore file', danger: q.severity === 'malicious' });
    if (!ok) return;
    this.busyId.set(q.id);
    try { const r = await this.api.restoreQuarantine(q.id); this.toast.show(`Restored to ${r.restoredPath ?? 'its folder'}`); this.load(); this.api.refreshStatus(); }
    catch (e) { this.toast.show(errorText(e)); } finally { this.busyId.set(null); }
  }

  async remove(q: QuarantineItem): Promise<void> {
    const ok = await this.confirm.ask({ title: `Delete "${q.originalName}" permanently?`, text: 'The quarantined copy is removed from this computer. This cannot be undone.', confirmLabel: 'Delete file', danger: true });
    if (!ok) return;
    this.busyId.set(q.id);
    try { await this.api.deleteQuarantine(q.id); this.toast.show('File deleted'); this.load(); this.api.refreshStatus(); }
    catch (e) { this.toast.show(errorText(e)); } finally { this.busyId.set(null); }
  }

  open(q: QuarantineItem): void { if (q.eventId) this.router.navigate(['/activity'], { queryParams: { event: q.eventId } }); }
}
