import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { AsyncState, errorText } from '../../core/async-state';
import { BytesPipe, TimeAgoPipe } from '../../core/format';
import { GuardApi } from '../../core/guard-api.service';
import type { EventDetail, ScanRecord } from '../../core/models';
import { TauriService } from '../../core/tauri.service';
import { ToastService } from '../../core/toast.service';
import { UiIcon } from '../../shared/icon.component';
import { PageHeader } from '../../shared/page-header.component';
import { ScanResult } from '../../shared/scan-result.component';
import { UiEmpty, UiError, UiLoading } from '../../shared/states.component';
import { ThreatSeverity } from '../../shared/threat-severity.component';

@Component({
  selector: 'file-scanner-page',
  imports: [UiIcon, PageHeader, ScanResult, ThreatSeverity, UiEmpty, UiError, UiLoading, BytesPipe, TimeAgoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './file-scanner.page.html',
  styles: `
    /* The table measures its own card and scrolls inside it as a last resort. */
    .wrap{overflow-x:auto;container:scans/inline-size}
    /* File and Summary share what the fixed columns leave (Verdict 129, Size 81,
       When 100). Their content has no intrinsic width, so a long file name
       truncates instead of widening the table. */
    .c-file{width:45%;min-width:200px}
    .c-sum{width:55%;min-width:160px}
    .cut{width:0;min-width:100%}
    .text,.hash{display:block}
    .min{flex:1;min-width:0}
    @container scans (max-width:899px){.c-size{display:none}}
    @container scans (max-width:759px){.c-sum{display:none}.c-file{width:100%}}
  `,
})
export class FileScannerPage implements OnInit, OnDestroy {
  readonly api = inject(GuardApi);
  readonly tauri = inject(TauriService);
  private readonly toast = inject(ToastService);

  readonly result = new AsyncState<EventDetail>();
  readonly recent = new AsyncState<ScanRecord[]>();
  readonly dragging = signal(false);
  readonly scanningName = signal<string | null>(null);
  private unlisten: (() => void) | null = null;

  ngOnInit(): void {
    this.loadRecent();
    if (this.tauri.native) this.hookDragDrop();
  }

  ngOnDestroy(): void { this.unlisten?.(); }

  loadRecent(): void {
    this.recent.run(async () => (await this.api.listScanHistory(200)).filter((s) => s.source === 'manual-file').slice(0, 12));
  }

  async choose(): Promise<void> {
    if (!this.tauri.native) {
      if (this.tauri.preview) { await this.scanPath('/home/sample/Documents/sample-report.pdf'); return; }
      this.toast.show('File picking needs the desktop app.');
      return;
    }
    try {
      const { open } = await import('@tauri-apps/plugin-dialog');
      const picked = await open({ multiple: false, directory: false, title: 'Choose a file to scan' });
      if (typeof picked === 'string') await this.scanPath(picked);
    } catch (e) { this.toast.show(errorText(e)); }
  }

  async scanPath(path: string): Promise<void> {
    this.scanningName.set(path.split(/[\\/]/).pop() ?? path);
    await this.result.run(() => this.api.scanFile(path));
    this.scanningName.set(null);
    this.loadRecent();
    this.api.refreshStatus();
  }

  openRecord(r: ScanRecord): void {
    if (r.eventId) this.result.run(() => this.api.getEventDetail(r.eventId!));
  }

  onHtmlDrop(ev: DragEvent): void {
    ev.preventDefault();
    this.dragging.set(false);
    if (!this.tauri.native) this.toast.show('Drag and drop works in the desktop app. Use "Choose a file" here.');
  }

  private async hookDragDrop(): Promise<void> {
    try {
      const { getCurrentWebview } = await import('@tauri-apps/api/webview');
      this.unlisten = await getCurrentWebview().onDragDropEvent((event) => {
        const p = event.payload;
        if (p.type === 'enter' || p.type === 'over') this.dragging.set(true);
        else if (p.type === 'leave') this.dragging.set(false);
        else if (p.type === 'drop') {
          this.dragging.set(false);
          const first = p.paths[0];
          if (first) this.scanPath(first);
        }
      });
    } catch (e) { console.warn('drag-drop unavailable', e); }
  }
}
