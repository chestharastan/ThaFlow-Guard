import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TimeAgoPipe } from '../../core/format';
import type { ProtectionStatus } from '../../core/models';
import { UiIcon } from '../../shared/icon.component';

/** The overall protection line: one icon tile, one headline, one sentence, and the facts behind it. */
@Component({
  selector: 'protection-status',
  imports: [UiIcon, TimeAgoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (status(); as s) {
      <div class="status-row">
        <div class="status-ic" [class]="'status-ic ' + tone()"><ui-icon [name]="icon()" size="xl" /></div>
        <div class="grow">
          <h2>{{ s.headline }}</h2>
          <p>{{ s.detail }}</p>
          <div class="chips" style="margin-top:12px">
            <span class="chip" [class.ok]="s.telegram.state === 'connected'" [class.bad]="s.telegram.state === 'error'">
              <ui-icon name="send" size="s" /> {{ telegramText() }}
            </span>
            <span class="chip" [class.ok]="s.monitoring.active" [class.warn]="s.telegram.state === 'connected' && !s.monitoring.active">
              <ui-icon [name]="s.monitoring.active ? 'activity' : 'pause'" size="s" /> {{ s.monitoring.active ? 'Background monitoring on' : 'Monitoring paused' }}
            </span>
            @if (s.monitoring.lastEventAt) {
              <span class="chip"><ui-icon name="clock" size="s" /> Last event {{ s.monitoring.lastEventAt | timeAgo }}</span>
            }
            @if (s.monitoring.pending > 0) {
              <span class="chip"><span class="spin"></span> {{ s.monitoring.pending }} inspecting</span>
            }
          </div>
        </div>
        <div class="acts"><ng-content /></div>
      </div>
    }
  `,
})
export class ProtectionStatusCard {
  readonly status = input.required<ProtectionStatus | null>();
  readonly tone = computed(() => ({ protected: 'ok', attention: 'warn', paused: 'mut', unprotected: 'bad' })[this.status()?.level ?? 'unprotected']);
  readonly icon = computed(() => ({ protected: 'shield', attention: 'shield-alert', paused: 'pause', unprotected: 'shield-off' })[this.status()?.level ?? 'unprotected']);
  readonly telegramText = computed(() => {
    const t = this.status()?.telegram;
    if (!t) return 'Telegram';
    switch (t.state) {
      case 'connected': return t.accountName ? `Telegram · ${t.accountName}` : 'Telegram connected';
      case 'connecting': return 'Connecting to Telegram…';
      case 'awaitingCode': return 'Waiting for login code';
      case 'awaitingPassword': return 'Waiting for password';
      case 'error': return 'Telegram connection problem';
      default: return 'Telegram not connected';
    }
  });
}
