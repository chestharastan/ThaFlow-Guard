import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TimeAgoPipe, FullDatePipe } from '../../core/format';
import { CHAT_KIND_LABEL, type Chat, type ChatKind, type ChatPolicy } from '../../core/models';
import { UiIcon } from '../../shared/icon.component';
import { ChatStatusControl } from './chat-status-control.component';

const KIND_ICON: Record<ChatKind, string> = { private: 'user', bot: 'zap', group: 'users', supergroup: 'users', channel: 'send' };

@Component({
  selector: 'chat-list',
  imports: [UiIcon, ChatStatusControl, TimeAgoPipe, FullDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <table class="tbl">
      <thead>
        <tr>
          <th class="chk"><input type="checkbox" [checked]="allSelected()" [indeterminate]="someSelected()" (change)="toggleAll.emit()" aria-label="Select all"></th>
          <th>Chat</th>
          <th class="c-opt">Type</th>
          <th>Status</th>
          <th class="c-opt">Last activity</th>
          <th class="r">Events</th>
        </tr>
      </thead>
      <tbody>
        @for (c of chats(); track c.id) {
          <tr [class.cur]="selected().has(c.id)">
            <td class="chk"><input type="checkbox" [checked]="selected().has(c.id)" (change)="toggle.emit(c.id)" [attr.aria-label]="'Select ' + c.title"></td>
            <td>
              <div class="doc">
                <span class="avatar" [class.bad]="c.scam">{{ c.initials }}</span>
                <div class="min">
                  <b class="ellip">{{ c.title }}
                    @if (c.verified) { <ui-icon name="check-circle" size="s" class="ok-t" /> }
                    @if (c.scam) { <span class="badge bad">Scam</span> }
                  </b>
                  <span class="ellip">{{ c.username ? '@' + c.username : kindLabel(c.kind) }}@if (c.memberCount) { · {{ c.memberCount }} members }</span>
                </div>
              </div>
            </td>
            <td class="c-opt kind"><ui-icon [name]="icon(c.kind)" size="s" /> {{ kindLabel(c.kind) }}</td>
            <td><chat-status-control [policy]="c.policy" [label]="c.title" [disabled]="busyIds().has(c.id)" (change)="policyChange.emit({ id: c.id, policy: $event })" /></td>
            <td class="c-opt act">
              <span class="c-time" [title]="c.lastActivity | fullDate">{{ c.lastActivity | timeAgo }}</span>
              @if (c.lastPreview) { <span class="ellip prev">{{ c.lastPreview }}</span> }
            </td>
            <td class="r num">
              @if (c.threatCount > 0) { <span class="badge bad">{{ c.threatCount }}</span> }
              <span class="mut">{{ c.eventCount }}</span>
            </td>
          </tr>
        }
      </tbody>
    </table>
  `,
  styles: `
    .chk{width:34px;padding-right:0}
    .min{min-width:0}
    .doc b{font-weight:500;display:flex;align-items:center;gap:6px}
    .kind{white-space:nowrap;color:var(--ink-2)}.kind svg{color:var(--mut)}
    .act{max-width:220px}
    .prev{display:block;font-size:12px;color:var(--mut);max-width:200px}
    td.r .badge{margin-right:6px}
  `,
})
export class ChatList {
  readonly chats = input.required<Chat[]>();
  readonly selected = input<Set<number>>(new Set());
  readonly busyIds = input<Set<number>>(new Set());
  readonly allSelected = input(false);
  readonly someSelected = input(false);
  readonly toggle = output<number>();
  readonly toggleAll = output<void>();
  readonly policyChange = output<{ id: number; policy: ChatPolicy }>();

  icon(k: ChatKind): string { return KIND_ICON[k]; }
  kindLabel(k: ChatKind): string { return CHAT_KIND_LABEL[k]; }
}
