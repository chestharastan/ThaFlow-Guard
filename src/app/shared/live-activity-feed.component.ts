import { booleanAttribute, ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TimeAgoPipe, FullDatePipe } from '../core/format';
import { KIND_LABEL, type MessageKind, type SecurityEvent } from '../core/models';
import { UiIcon } from './icon.component';
import { ThreatSeverity } from './threat-severity.component';

const KIND_ICON: Record<MessageKind, string> = {
  text: 'message', document: 'file', photo: 'image', video: 'video', audio: 'music', voice: 'mic',
  sticker: 'sticker', link: 'link', contact: 'contact', other: 'file',
};

/** Event timeline table. `compact` drops the sender and status columns (Overview). */
@Component({
  selector: 'live-activity-feed',
  imports: [UiIcon, ThreatSeverity, TimeAgoPipe, FullDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <table class="tbl">
      <thead>
        <tr>
          <th>Verdict</th>
          <th>Chat</th>
          @if (!compact()) { <th>Sender</th> }
          <th>Type</th>
          <th>Detection</th>
          @if (!compact()) { <th class="c-opt">Status</th> }
          <th class="r">Time</th>
        </tr>
      </thead>
      <tbody>
        @for (e of events(); track e.id) {
          <tr class="click" [class.cur]="e.id === selectedId()" tabindex="0" (click)="select.emit(e)" (keydown.enter)="select.emit(e)">
            <td><threat-severity [severity]="e.severity" [live]="e.id === liveId()" /></td>
            <td>
              <div class="doc">
                @if (!compact()) { <span class="avatar sm">{{ initials(e.chatName) }}</span> }
                <div class="min"><b class="ellip">{{ e.chatName }}</b>@if (compact()) { <span class="ellip">{{ e.senderName }}</span> }</div>
              </div>
            </td>
            @if (!compact()) { <td class="ellip sender">{{ e.senderName }}</td> }
            <td class="kind"><ui-icon [name]="icon(e.messageKind)" size="s" /> {{ kindLabel(e.messageKind) }}</td>
            <td class="sum"><span class="ellip" [title]="e.summary">{{ e.summary }}</span></td>
            @if (!compact()) {
              <td class="c-opt">
                @switch (e.status) {
                  @case ('scanned') { <span class="badge ok"><ui-icon name="check" size="s" /> Scanned</span> }
                  @case ('unscanned') { <span class="badge">Metadata only</span> }
                  @case ('partial') { <span class="badge">Partial</span> }
                  @case ('error') { <span class="badge warn">Scan error</span> }
                }
              </td>
            }
            <td class="r c-time" [title]="e.detectedAt | fullDate">{{ e.detectedAt | timeAgo }}</td>
          </tr>
        }
      </tbody>
    </table>
  `,
  styles: `
    .min{min-width:0}
    .doc b{font-weight:500}
    .sender{max-width:160px;color:var(--ink-2)}
    .kind{white-space:nowrap;color:var(--ink-2)}
    .kind svg{color:var(--mut)}
    .sum{max-width:0;width:40%}
    .sum .ellip{display:block;max-width:100%}
  `,
})
export class LiveActivityFeed {
  readonly events = input.required<SecurityEvent[]>();
  readonly compact = input(false, { transform: booleanAttribute });
  readonly selectedId = input<string | null>(null);
  readonly liveId = input<string | null>(null);
  readonly select = output<SecurityEvent>();

  icon(k: MessageKind): string { return KIND_ICON[k] ?? 'file'; }
  kindLabel(k: MessageKind): string { return KIND_LABEL[k] ?? 'Other'; }
  initials(name: string): string {
    return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?';
  }
}
