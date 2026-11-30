import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import type { ChatPolicy } from '../../core/models';
import { UiIcon } from '../../shared/icon.component';

/** Monitor / Ignore / Hide, as the segmented control from the ThaFlow design system. */
@Component({
  selector: 'chat-status-control',
  imports: [UiIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="seg sm" role="group" [attr.aria-label]="'Status for ' + label()">
      <button type="button" [class.on]="policy() === 'monitor'" [disabled]="disabled()" (click)="pick('monitor')" title="Inspect new messages in this chat"><ui-icon name="shield" size="s" /> Monitor</button>
      <button type="button" [class.on]="policy() === 'ignore'" [disabled]="disabled()" (click)="pick('ignore')" title="Keep in the list but do not inspect"><ui-icon name="pause" size="s" /> Ignore</button>
      <button type="button" [class.on]="policy() === 'hide'" [disabled]="disabled()" (click)="pick('hide')" title="Hide from ThaFlow Guard (Telegram is not changed)"><ui-icon name="eye-off" size="s" /> Hide</button>
    </div>
  `,
})
export class ChatStatusControl {
  readonly policy = input.required<ChatPolicy>();
  readonly label = input('chat');
  readonly disabled = input(false);
  readonly change = output<ChatPolicy>();
  pick(p: ChatPolicy): void { if (p !== this.policy()) this.change.emit(p); }
}
