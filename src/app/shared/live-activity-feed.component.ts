import { booleanAttribute, ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TimeAgoPipe, FullDatePipe } from '../core/format';
import { KIND_LABEL, type MessageKind, type SecurityEvent } from '../core/models';
import { UiIcon } from './icon.component';
import { ThreatSeverity } from './threat-severity.component';

const KIND_ICON: Record<MessageKind, string> = {
  text: 'message', document: 'file', photo: 'image', video: 'video', audio: 'music', voice: 'mic',
  sticker: 'sticker', link: 'link', contact: 'contact', other: 'file',
};

/**
 * Event timeline table. `compact` is the Overview variant: no avatar and no status column.
 * Verdict, chat and time always show; the other columns appear as the card gets wider.
 */
@Component({
  selector: 'live-activity-feed',
  imports: [UiIcon, ThreatSeverity, TimeAgoPipe, FullDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="wrap">
      <table class="tbl" [class.is-compact]="compact()" [class.is-full]="!compact()">
        <thead>
          <tr>
            <th>Verdict</th>
            <th class="c-chat">Chat</th>
            <th class="c-type">Type</th>
            <th class="c-sum">Detection</th>
            @if (!compact()) { <th class="c-status">Status</th> }
            <th class="r">Time</th>
          </tr>
        </thead>
        <tbody>
          @for (e of events(); track e.id) {
            <tr class="click" [class.cur]="e.id === selectedId()" tabindex="0" (click)="select.emit(e)" (keydown.enter)="select.emit(e)">
              <td><threat-severity [severity]="e.severity" [live]="e.id === liveId()" /></td>
              <td class="c-chat">
                <div class="doc">
                  @if (!compact()) { <span class="avatar sm">{{ initials(e.chatName) }}</span> }
                  <div class="min">
                    <b class="ellip" [title]="e.chatName">{{ e.chatName }}</b>
                    <span class="sub ellip who">{{ e.senderName }}</span>
                    <span class="sub ellip what" [title]="e.summary">{{ e.summary }}</span>
                  </div>
                </div>
              </td>
              <td class="c-type kind"><ui-icon [name]="icon(e.messageKind)" size="s" /> {{ kindLabel(e.messageKind) }}</td>
              <td class="c-sum"><span class="ellip" [title]="e.summary">{{ e.summary }}</span></td>
              @if (!compact()) {
                <td class="c-status">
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
    </div>
  `,
  styles: `
    /* The feed measures itself: the same table sits in cards from ~385px to ~1160px wide. */
    :host{display:block;container:feed/inline-size}
    /* Last resort: scroll inside the card instead of spilling out of it. */
    .wrap{overflow-x:auto}
    /* Chat and Detection share what the fixed columns leave (40/60). Their content has
       no intrinsic width, so a long name or summary truncates instead of widening the table. */
    .c-chat{width:40%;min-width:140px}
    .c-sum{width:60%}
    .doc,.c-sum .ellip{width:0;min-width:100%}
    .c-sum .ellip{display:block}
    .min{flex:1;min-width:0}
    .doc b{font-weight:500}
    .sub{display:block}
    .what{display:none}
    .kind{white-space:nowrap;color:var(--ink-2)}
    .kind svg{color:var(--mut)}
    /* Narrow cards: the Detection column folds into the line under the chat name
       (replacing the sender), then Type and Status return as room allows. Breakpoints
       keep roughly 150px for the name and 250px for the detection text; the fixed
       columns measure Verdict 129, Time 100, Type 91, Status 136. */
    @container feed (max-width:809px){.is-compact .c-type{display:none}}
    @container feed (max-width:719px){
      .is-compact .c-sum,.is-compact .who{display:none}
      .is-compact .c-chat{width:100%}
      .is-compact .what{display:block}
    }
    @container feed (max-width:1049px){.is-full .c-status{display:none}}
    @container feed (max-width:889px){.is-full .c-type{display:none}}
    @container feed (max-width:799px){
      .is-full .c-sum,.is-full .who{display:none}
      .is-full .c-chat{width:100%}
      .is-full .what{display:block}
    }
    @container feed (max-width:479px){.is-full .avatar{display:none}}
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
