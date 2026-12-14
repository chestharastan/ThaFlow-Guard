import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { BytesPipe, TimeAgoPipe, FullDatePipe } from '../../core/format';
import type { QuarantineItem } from '../../core/models';
import { UiIcon } from '../../shared/icon.component';
import { ThreatSeverity } from '../../shared/threat-severity.component';

/**
 * The vault table. File, reason, status and the actions always show;
 * the other columns appear as the card gets wider.
 */
@Component({
  selector: 'quarantine-list',
  imports: [UiIcon, ThreatSeverity, BytesPipe, TimeAgoPipe, FullDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="wrap">
      <table class="tbl">
        <thead><tr><th class="c-file">File</th><th class="c-reason">Reason</th><th class="c-source">Source</th><th class="c-size r">Size</th><th>Status</th><th class="c-since r">Since</th><th></th></tr></thead>
        <tbody>
          @for (q of items(); track q.id) {
            <tr [class.done]="q.status !== 'quarantined'">
              <td class="c-file">
                <div class="doc">
                  <span class="ic" [class.bad]="q.severity === 'malicious'"><ui-icon name="lock" /></span>
                  <div class="min"><b class="break">{{ q.originalName }}</b><span class="ellip sub" [title]="(q.size | bytes) + ' · ' + source(q)"><span class="s-size">{{ q.size | bytes }} · </span><span class="s-src">{{ source(q) }} · </span><span class="mono">{{ q.sha256.slice(0, 16) }}…</span></span></div>
                </div>
              </td>
              <td class="c-reason reason"><threat-severity [severity]="q.severity" /><span class="mut small break">{{ q.reason }}</span></td>
              <td class="c-source ellip" [title]="source(q)">{{ source(q) }}</td>
              <td class="c-size r num">{{ q.size | bytes }}</td>
              <td>
                @switch (q.status) {
                  @case ('quarantined') { <span class="badge bad"><span class="dot"></span>In vault</span> }
                  @case ('restored') { <span class="badge warn">Restored</span> }
                  @case ('deleted') { <span class="badge">Deleted</span> }
                }
              </td>
              <td class="c-since r c-time" [title]="q.quarantinedAt | fullDate">{{ q.quarantinedAt | timeAgo }}</td>
              <td class="acts r">
                @if (q.status === 'quarantined') {
                  <button class="btn sm" type="button" title="Restore" [attr.aria-label]="'Restore ' + q.originalName" [disabled]="busyId() === q.id" (click)="restore.emit(q)"><ui-icon name="undo" size="s" /><span class="lbl">Restore</span></button>
                  <button class="btn sm danger" type="button" title="Delete" [attr.aria-label]="'Delete ' + q.originalName" [disabled]="busyId() === q.id" (click)="remove.emit(q)"><ui-icon name="trash" size="s" /><span class="lbl">Delete</span></button>
                } @else if (q.eventId) {
                  <button class="btn sm ghost" type="button" title="Details" [attr.aria-label]="'Details for ' + q.originalName" (click)="open.emit(q)"><ui-icon name="eye" size="s" /><span class="lbl">Details</span></button>
                }
              </td>
            </tr>
          }
        </tbody>
      </table>
    </div>
  `,
  styles: `
    /* The list measures itself, so columns drop by the room the card really has
       (the sidebar can be open or collapsed at the same window width). */
    :host{display:block;container:quarantine/inline-size}
    /* Last resort: scroll inside the card instead of spilling out of it. */
    .wrap{overflow-x:auto}
    /* File and Reason share what the fixed columns leave. The file cell's content has
       no intrinsic width, so a long name wraps inside its column instead of widening
       the table. It is not truncated: the ending is what gives a disguised file away. */
    .c-file,.c-reason{width:50%;min-width:170px}
    .doc{width:0;min-width:100%}
    .min{flex:1;min-width:0}.doc b{font-weight:500}
    .sub{display:block}
    /* Size and Source move to the line under the name while their columns are hidden. */
    .s-size,.s-src{display:none}
    .doc .ic.bad{background:var(--bad-soft);color:var(--bad);border-color:var(--bad-line)}
    .reason threat-severity{margin-right:8px;vertical-align:middle}
    .c-source{max-width:170px}
    tr.done td{opacity:.7}
    td.acts .btn{margin-left:4px}
    /* The fixed columns measure Status 108, Since 94, Size 74, Source up to 206 and
       the two labelled buttons 218 (104 as icons). Breakpoints keep about 200px
       for the file column and as much for the reason. */
    @container quarantine (max-width:1139px){.c-source{display:none}.s-src{display:inline}}
    @container quarantine (max-width:979px){.c-size{display:none}.s-size{display:inline}}
    @container quarantine (max-width:899px){.lbl{display:none}td.acts .btn{width:30px;padding:0}}
    @container quarantine (max-width:779px){.c-since,.doc .ic{display:none}}
  `,
})
export class QuarantineList {
  readonly items = input.required<QuarantineItem[]>();
  readonly busyId = input<string | null>(null);
  readonly restore = output<QuarantineItem>();
  readonly remove = output<QuarantineItem>();
  readonly open = output<QuarantineItem>();

  source(q: QuarantineItem): string { return q.sourceChat ?? (q.originalPath ? 'Manual scan' : '—'); }
}
