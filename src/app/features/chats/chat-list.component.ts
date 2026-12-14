import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TimeAgoPipe, FullDatePipe } from '../../core/format';
import { CHAT_KIND_LABEL, type Chat, type ChatKind, type ChatPolicy } from '../../core/models';
import { UiIcon } from '../../shared/icon.component';
import { ChatStatusControl } from './chat-status-control.component';

const KIND_ICON: Record<ChatKind, string> = { private: 'user', bot: 'zap', group: 'users', supergroup: 'users', channel: 'send' };
const AVATAR_COLORS = ['#e17076', '#eda86c', '#a695e7', '#7bc862', '#6ec9cb', '#65aadd', '#ee7aae'];

/**
 * The chat list, laid out like Telegram's own: profile circle, name, last message under it.
 * The Monitor / Ignore / Hide control sits at the right of every row.
 */
@Component({
  selector: 'chat-list',
  imports: [UiIcon, ChatStatusControl, TimeAgoPipe, FullDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="lhead">
      <label class="all"><input type="checkbox" [checked]="allSelected()" [indeterminate]="someSelected()" (change)="toggleAll.emit()"> Select all</label>
      <span class="grow"></span>
      <span>{{ chats().length }} chat{{ chats().length === 1 ? '' : 's' }}</span>
    </div>
    <div class="rows" role="list">
      @for (c of chats(); track c.id) {
        <div class="row" role="listitem" [class.cur]="selected().has(c.id)">
          <input class="pick" type="checkbox" [checked]="selected().has(c.id)" (change)="toggle.emit(c.id)" [attr.aria-label]="'Select ' + c.title">
          <span class="avatar" [style.background]="c.photo ? null : color(c.id)">
            @if (c.photo) { <img [src]="c.photo" alt=""> } @else { {{ c.initials }} }
          </span>
          <div class="who">
            <div class="name">
              @if (c.kind !== 'private') { <span class="kind"><ui-icon [name]="icon(c.kind)" size="s" /></span> }
              <b class="ellip" [title]="c.title">{{ c.title }}</b>
              @if (c.verified) { <ui-icon name="check-circle" size="s" class="ok-t" /> }
              @if (c.scam) { <span class="badge bad">Scam</span> }
              @if (c.threatCount > 0) { <span class="badge bad" [title]="c.threatCount + ' threat' + (c.threatCount === 1 ? '' : 's') + ' found in this chat'"><ui-icon name="alert" size="s" /> {{ c.threatCount }}</span> }
            </div>
            <span class="sub ellip" [title]="about(c)">{{ c.lastPreview || about(c) }}</span>
          </div>
          <span class="when" [title]="c.lastActivity | fullDate">{{ c.lastActivity | timeAgo }}</span>
          <chat-status-control [policy]="c.policy" [label]="c.title" [disabled]="busyIds().has(c.id)" (change)="policyChange.emit({ id: c.id, policy: $event })" />
        </div>
      }
    </div>
  `,
  styles: `
    /* The list measures itself, so the time drops by the room the card really has. */
    :host{display:block;container:chat-list/inline-size}
    .lhead{display:flex;align-items:center;gap:12px;padding:10px 18px;border-bottom:1px solid var(--line);font-size:12px;color:var(--mut)}
    .all{display:flex;align-items:center;gap:10px;cursor:pointer}
    .row{display:flex;align-items:center;gap:12px;padding:10px 18px;border-bottom:1px solid var(--line-2)}
    .row:last-child{border-bottom:0}
    .row.cur{background:var(--cream)}
    .pick{flex:none}
    .avatar{width:44px;height:44px;font-size:15px;color:#fff;overflow:hidden}
    .avatar img{width:100%;height:100%;object-fit:cover;display:block}
    /* The name column is the only one that gives way: a long name or message truncates. */
    .who{flex:1;min-width:0}
    .name{display:flex;align-items:center;gap:6px;min-width:0}
    .name b{min-width:0;font-weight:500;font-size:14.5px}
    .name .badge{flex:none}
    .kind{display:flex;flex:none;color:var(--mut)}
    .sub{display:block;font-size:12.5px;color:var(--mut)}
    .when{flex:none;font-size:12px;color:var(--mut);white-space:nowrap}
    chat-status-control{flex:none}
    @container chat-list (max-width:699px){.when{display:none}}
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
  /** Username, kind and size: shown under the name when there is no message to preview, and as its tooltip. */
  about(c: Chat): string {
    return [c.username ? '@' + c.username : null, CHAT_KIND_LABEL[c.kind], c.memberCount ? c.memberCount + ' members' : null].filter(Boolean).join(' · ');
  }
  /** Telegram gives a chat without a photo one of seven colours, picked by its id. */
  color(id: number): string { return AVATAR_COLORS[Math.abs(id) % AVATAR_COLORS.length]; }
}
