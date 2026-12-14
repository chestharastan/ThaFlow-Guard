import { booleanAttribute, ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { GuardApi } from '../core/guard-api.service';
import { ToastService } from '../core/toast.service';
import { BytesPipe, FullDatePipe } from '../core/format';
import { KIND_LABEL, SOURCE_LABEL, severityTone, type EventDetail } from '../core/models';
import { errorText } from '../core/async-state';
import { UiIcon } from './icon.component';
import { ThreatSeverity } from './threat-severity.component';
import { TauriService } from '../core/tauri.service';

/**
 * Security details for one event: why it was flagged, the file evidence, each scanner's
 * verdict, YARA and URL findings, the risk assessment and the recommended action.
 * Used by Live Activity, Security Alerts and both scanners (as ScanResult).
 */
@Component({
  selector: 'alert-details',
  imports: [UiIcon, ThreatSeverity, BytesPipe, FullDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (detail(); as d) {
      <div class="det">
        <div class="det-head">
          <div class="grow">
            <div class="title-row">
              <threat-severity [severity]="d.severity" />
              @if (d.status !== 'scanned') { <span class="badge">{{ statusLabel() }}</span> }
              <span class="badge">{{ kindLabel() }}</span>
            </div>
            <h2 class="det-title break">{{ d.summary }}</h2>
            <p class="mut small">
              {{ sourceLabel() }} · {{ d.chatName }}@if (d.senderName && d.senderName !== d.chatName) { · from {{ d.senderName }} } · {{ d.detectedAt | fullDate }}
            </p>
          </div>
          @if (closable()) {
            <button class="btn icon ghost" type="button" aria-label="Close details" (click)="close.emit()"><ui-icon name="x" /></button>
          }
        </div>

        <div class="sub-h">Why it was flagged</div>
        @if (d.reasons.length) {
          <ul class="reasons">
            @for (r of d.reasons; track $index) { <li>{{ r }}</li> }
          </ul>
        } @else {
          <div class="allgood"><ui-icon name="check-circle" /> No risk indicators were found.</div>
        }

        @if (d.messageText) {
          <div class="sub-h">Message</div>
          <blockquote class="quote break">{{ d.messageText }}</blockquote>
        }

        @if (d.fileName || d.sha256) {
          <div class="sub-h">File</div>
          <div class="kvs">
            <div class="kv"><span>Name</span><b class="break">{{ d.fileName ?? '—' }}</b></div>
            <div class="kv"><span>Size</span><b>{{ d.fileSize | bytes }}</b></div>
            <div class="kv"><span>Declared type</span><b>{{ d.mimeType ?? '—' }}</b></div>
            <div class="kv"><span>Detected type</span><b>{{ d.detectedType ?? (d.status === 'scanned' ? 'No signature' : 'Not inspected') }}</b></div>
            <div class="kv">
              <span>SHA-256</span>
              <b class="mono break">
                {{ d.sha256 ?? '—' }}
                @if (d.sha256) {
                  <button class="btn sm icon ghost" type="button" aria-label="Copy hash" (click)="copy(d.sha256!)"><ui-icon name="copy" size="s" /></button>
                }
              </b>
            </div>
            @if (d.filePath && d.fileAvailable) {
              <div class="kv"><span>Local copy</span><b class="mono break">{{ d.filePath }}</b></div>
            }
          </div>
        }

        @if (d.scannerResults.length) {
          <div class="sub-h">Scanner results</div>
          <table class="tbl compact">
            <thead><tr><th>Scanner</th><th>Verdict</th><th>Detail</th><th class="r">Time</th></tr></thead>
            <tbody>
              @for (s of d.scannerResults; track s.scanner) {
                <tr>
                  <td>{{ s.scanner }}</td>
                  <td><threat-severity [severity]="s.verdict" /></td>
                  <td class="mut break">{{ s.detail }}</td>
                  <td class="r num mut2">{{ s.durationMs }} ms</td>
                </tr>
              }
            </tbody>
          </table>
        }

        @if (d.yaraMatches.length) {
          <div class="sub-h">YARA detection</div>
          <div class="chips">
            @for (y of d.yaraMatches; track y) { <span class="chip bad mono"><ui-icon name="bug" size="s" />{{ y }}</span> }
          </div>
        }

        @if (d.urlFindings.length) {
          <div class="sub-h">URL reputation</div>
          <div class="urls">
            @for (u of d.urlFindings; track u.url) {
              <div class="url">
                <div class="url-top">
                  <threat-severity [severity]="u.verdict" />
                  <span class="mono break grow">{{ u.url }}</span>
                  <span class="num mut2 small">{{ u.riskScore }}/100</span>
                </div>
                @if (u.reasons.length) {
                  <ul class="reasons small">
                    @for (r of u.reasons; track $index) { <li>{{ r }}</li> }
                  </ul>
                }
              </div>
            }
          </div>
        }

        <div class="sub-h">Risk assessment</div>
        <div class="risk">
          <div class="bar grow"><i [class]="riskTone()" [style.width.%]="d.riskScore"></i></div>
          <b class="num">{{ d.riskScore }}</b><span class="mut small">/ 100 · {{ d.riskLabel }}</span>
        </div>

        <div class="sub-h">Recommended action</div>
        <div class="note" [class.bad]="d.severity === 'malicious'" [class.plain]="d.severity === 'clean'" [class.ok]="false">
          <ui-icon [name]="d.severity === 'clean' ? 'check-circle' : 'alert'" />
          <span>{{ d.recommendedAction }}</span>
        </div>

        @if (d.fileName) {
          <div class="sub-h">Quarantine</div>
          @if (d.quarantine; as q) {
            <div class="kvs">
              <div class="kv"><span>Status</span><b>{{ q.status === 'quarantined' ? 'In quarantine' : q.status === 'restored' ? 'Restored' : 'Deleted' }}</b></div>
              <div class="kv"><span>Since</span><b>{{ q.quarantinedAt | fullDate }}</b></div>
              @if (q.restoredPath) { <div class="kv"><span>Restored to</span><b class="mono break">{{ q.restoredPath }}</b></div> }
              @if (q.status === 'quarantined') { <div class="kv"><span>Vault</span><b class="mono break">{{ q.vaultPath }}</b></div> }
            </div>
          } @else if (d.fileAvailable) {
            <div class="btnrow" style="margin-top:0">
              <button class="btn" [class.danger]="d.severity !== 'clean'" type="button" [disabled]="busy()" (click)="quarantine()"><ui-icon name="box" /> Quarantine this file</button>
              @if (tauri.native) {
                <button class="btn ghost" type="button" (click)="reveal(d.filePath!)"><ui-icon name="folder-open" /> Show in folder</button>
              }
            </div>
          } @else {
            <p class="mut small">No local copy is kept for this file, so it cannot be quarantined from here.</p>
          }
        }
        @if (error()) { <p class="bad-t small" role="alert">{{ error() }}</p> }
      </div>
    }
  `,
  styles: `
    .det{display:flex;flex-direction:column}
    .det-head{display:flex;gap:12px;align-items:flex-start;margin-bottom:6px}
    .det-title{font-size:16px;margin:8px 0 4px;line-height:1.35}
    .quote{margin:0;padding:10px 12px;border-left:2px solid var(--cream-2);background:var(--surface-2);border-radius:0 var(--r-s) var(--r-s) 0;color:var(--ink-2);font-size:13px;white-space:pre-wrap}
    .tbl.compact th,.tbl.compact td{padding:8px 10px}.tbl.compact th:first-child,.tbl.compact td:first-child{padding-left:0}.tbl.compact th:last-child,.tbl.compact td:last-child{padding-right:0}
    .urls{display:flex;flex-direction:column;gap:8px}
    .url{border:1px solid var(--line);border-radius:var(--r-s);padding:10px 12px;background:var(--surface)}
    .url-top{display:flex;gap:10px;align-items:center;font-size:13px}
    .url .reasons{margin-top:8px;color:var(--mut)}
    .risk{display:flex;align-items:center;gap:10px}
    .risk .bar{height:8px}
    .kv b .btn{margin-left:4px;vertical-align:middle}
  `,
})
export class AlertDetails {
  readonly api = inject(GuardApi);
  readonly tauri = inject(TauriService);
  private readonly toast = inject(ToastService);

  readonly detail = input.required<EventDetail | null>();
  readonly closable = input(false, { transform: booleanAttribute });
  readonly close = output<void>();
  readonly changed = output<EventDetail>();

  readonly busy = signal(false);
  readonly error = signal<string | null>(null);

  readonly kindLabel = computed(() => KIND_LABEL[this.detail()?.messageKind ?? 'other']);
  readonly sourceLabel = computed(() => SOURCE_LABEL[this.detail()?.source ?? 'telegram']);
  readonly statusLabel = computed(() => ({ scanned: 'Scanned', unscanned: 'Not inspected', partial: 'Partly inspected', error: 'Scan error' })[this.detail()?.status ?? 'scanned']);
  readonly riskTone = computed(() => severityTone(this.detail()?.severity) || 'mut');

  async copy(text: string): Promise<void> {
    try { await navigator.clipboard.writeText(text); this.toast.show('SHA-256 copied'); } catch { this.toast.show('Could not copy'); }
  }

  async quarantine(): Promise<void> {
    const d = this.detail();
    if (!d) return;
    this.busy.set(true); this.error.set(null);
    try {
      await this.api.quarantineEvent(d.id);
      const fresh = await this.api.getEventDetail(d.id);
      this.changed.emit(fresh);
      this.toast.show('File moved to quarantine');
    } catch (e) { this.error.set(errorText(e)); } finally { this.busy.set(false); }
  }

  async reveal(path: string): Promise<void> {
    try {
      const { revealItemInDir } = await import('@tauri-apps/plugin-opener');
      await revealItemInDir(path);
    } catch (e) { this.toast.show(errorText(e)); }
  }
}
