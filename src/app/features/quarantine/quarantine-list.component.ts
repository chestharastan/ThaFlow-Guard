import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { BytesPipe, TimeAgoPipe, FullDatePipe } from '../../core/format';
import type { QuarantineItem } from '../../core/models';
import { UiIcon } from '../../shared/icon.component';
import { ThreatSeverity } from '../../shared/threat-severity.component';

@Component({
  selector: 'quarantine-list',
  imports: [UiIcon, ThreatSeverity, BytesPipe, TimeAgoPipe, FullDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <table class="tbl">
      <thead><tr><th>File</th><th>Reason</th><th class="c-opt">Source</th><th class="c-opt r">Size</th><th>Status</th><th class="r">Since</th><th></th></tr></thead>
      <tbody>
        @for (q of items(); track q.id) {
          <tr [class.done]="q.status !== 'quarantined'">
            <td>
              <div class="doc">
                <span class="ic" [class.bad]="q.severity === 'malicious'"><ui-icon name="lock" /></span>
                <div class="min"><b class="ellip">{{ q.originalName }}</b><span class="mono">{{ q.sha256.slice(0, 16) }}…</span></div>
              </div>
            </td>
            <td class="reason"><threat-severity [severity]="q.severity" /><span class="mut small break">{{ q.reason }}</span></td>
            <td class="c-opt">{{ q.sourceChat ?? (q.originalPath ? 'Manual scan' : '—') }}</td>
            <td class="c-opt r num">{{ q.size | bytes }}</td>
            <td>
              @switch (q.status) {
                @case ('quarantined') { <span class="badge bad"><span class="dot"></span>In vault</span> }
                @case ('restored') { <span class="badge warn">Restored</span> }
                @case ('deleted') { <span class="badge">Deleted</span> }
              }
            </td>
            <td class="r c-time" [title]="q.quarantinedAt | fullDate">{{ q.quarantinedAt | timeAgo }}</td>
            <td class="acts r">
              @if (q.status === 'quarantined') {
                <button class="btn sm" type="button" [disabled]="busyId() === q.id" (click)="restore.emit(q)"><ui-icon name="undo" size="s" /> Restore</button>
                <button class="btn sm danger" type="button" [disabled]="busyId() === q.id" (click)="remove.emit(q)"><ui-icon name="trash" size="s" /> Delete</button>
              } @else if (q.eventId) {
                <button class="btn sm ghost" type="button" (click)="open.emit(q)"><ui-icon name="eye" size="s" /> Details</button>
              }
            </td>
          </tr>
        }
      </tbody>
    </table>
  `,
  styles: `
    .min{min-width:0}.doc b{font-weight:500}
    .doc .ic.bad{background:var(--bad-soft);color:var(--bad);border-color:var(--bad-line)}
    .reason{max-width:320px}.reason .badge{margin-right:8px;vertical-align:middle}
    tr.done td{opacity:.7}
    td.acts .btn{margin-left:4px}
  `,
})
export class QuarantineList {
  readonly items = input.required<QuarantineItem[]>();
  readonly busyId = input<string | null>(null);
  readonly restore = output<QuarantineItem>();
  readonly remove = output<QuarantineItem>();
  readonly open = output<QuarantineItem>();
}
