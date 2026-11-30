import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { errorText } from '../../core/async-state';
import { TimeAgoPipe } from '../../core/format';
import { GuardApi } from '../../core/guard-api.service';
import type { TelegramStatus } from '../../core/models';
import { ToastService } from '../../core/toast.service';
import { ConfirmService } from '../../shared/confirm.service';
import { UiIcon } from '../../shared/icon.component';

/**
 * Account connection card. The login runs entirely in Rust; this component only
 * forwards the phone number, the code Telegram sends, and the 2FA password.
 */
@Component({
  selector: 'telegram-connection',
  imports: [FormsModule, RouterLink, UiIcon, TimeAgoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (status(); as tg) {
      <div class="status-row">
        <div class="status-ic" [class]="'status-ic ' + tone()"><ui-icon [name]="tg.state === 'connected' ? 'send' : tg.state === 'error' ? 'wifi-off' : 'send'" size="xl" /></div>
        <div class="grow">
          <h2>{{ headline() }}</h2>
          <p>{{ subline() }}</p>
        </div>
        @if (tg.state === 'connected') {
          <div class="acts">
            <button class="btn" type="button" [class.busy]="syncing()" [disabled]="syncing()" (click)="sync()"><ui-icon name="refresh" /> Sync chats</button>
            <button class="btn danger" type="button" [disabled]="busy()" (click)="disconnect()"><ui-icon name="plug" /> Disconnect</button>
          </div>
        }
      </div>

      @if (!tg.backendAvailable) {
        <div class="note bad" style="margin-top:16px"><ui-icon name="alert" /><span>This build was compiled without the Telegram client, so the account cannot be connected. Manual scanning still works.</span></div>
      } @else if (!tg.apiConfigured) {
        <div class="note" style="margin-top:16px">
          <ui-icon name="key" />
          <span>Telegram requires an API ID and hash for third-party clients. Add yours in <a class="lnk" routerLink="/settings">Settings</a> first; they stay in the local database and never reach this screen.</span>
        </div>
      } @else {
        @switch (tg.state) {
          @case ('connected') {
            <div class="kvs" style="margin-top:14px">
              <div class="kv"><span>Account</span><b>{{ tg.accountName ?? '—' }}</b></div>
              <div class="kv"><span>Username</span><b>{{ tg.username ? '@' + tg.username : '—' }}</b></div>
              <div class="kv"><span>Phone</span><b class="num">{{ tg.phoneMasked ?? '—' }}</b></div>
              <div class="kv"><span>Last synchronisation</span><b>{{ tg.lastSync | timeAgo }}</b></div>
            </div>
          }
          @case ('connecting') {
            <div class="row-set" style="margin-top:16px"><span class="spin"></span><span class="mut">Reaching Telegram…</span></div>
          }
          @default {
            <div class="login">
              <div class="pipe">
                <div class="step" [class.done]="stepIndex() > 0" [class.run]="stepIndex() === 0"><span class="n">{{ stepIndex() > 0 ? '✓' : '1' }}</span><div><b>Phone number</b><div class="sub">{{ tg.phoneMasked ?? 'International format' }}</div></div></div>
                <div class="step" [class.done]="stepIndex() > 1" [class.run]="stepIndex() === 1"><span class="n">{{ stepIndex() > 1 ? '✓' : '2' }}</span><div><b>Login code</b><div class="sub">Sent by Telegram to your other devices</div></div></div>
                <div class="step" [class.done]="stepIndex() > 2" [class.run]="stepIndex() === 2"><span class="n">3</span><div><b>Two-step password</b><div class="sub">Only if your account has one</div></div></div>
              </div>
              <form class="form" (submit)="submit($event)">
                @switch (tg.state) {
                  @case ('awaitingCode') {
                    <div class="field">
                      <label for="tg_code">Code from Telegram</label>
                      <div class="sel"><input id="tg_code" name="code" inputmode="numeric" autocomplete="one-time-code" [(ngModel)]="code" placeholder="12345" [disabled]="busy()" required></div>
                      <span class="hint">Check the Telegram app on your phone or another signed-in device.</span>
                    </div>
                  }
                  @case ('awaitingPassword') {
                    <div class="field">
                      <label for="tg_pw">Two-step verification password</label>
                      <div class="sel"><input id="tg_pw" name="password" type="password" autocomplete="current-password" [(ngModel)]="password" [disabled]="busy()" required></div>
                      @if (tg.passwordHint) { <span class="hint">Hint: {{ tg.passwordHint }}</span> }
                    </div>
                  }
                  @default {
                    <div class="field">
                      <label for="tg_phone">Phone number</label>
                      <div class="sel"><input id="tg_phone" name="phone" type="tel" autocomplete="tel" [(ngModel)]="phone" placeholder="+855 12 345 678" [disabled]="busy()" required></div>
                      <span class="hint">The number of the Telegram account to protect.</span>
                    </div>
                  }
                }
                @if (error()) { <div class="note bad" role="alert"><ui-icon name="alert" /><span>{{ error() }}</span></div> }
                <div class="btnrow">
                  <button class="btn p" type="submit" [class.busy]="busy()" [disabled]="busy()">
                    @if (busy()) { <span class="spin"></span> } @else { <ui-icon [name]="tg.state === 'disconnected' || tg.state === 'error' ? 'send' : 'check'" /> }
                    {{ tg.state === 'awaitingCode' ? 'Verify code' : tg.state === 'awaitingPassword' ? 'Sign in' : 'Send login code' }}
                  </button>
                  @if (tg.state === 'awaitingCode' || tg.state === 'awaitingPassword' || tg.state === 'error') {
                    <button class="btn ghost" type="button" [disabled]="busy()" (click)="startOver()">Start over</button>
                  }
                </div>
              </form>
              <p class="fine"><ui-icon name="lock" size="s" /> The session key is stored in ThaFlow Guard's local database on this device. Your password is sent to Telegram only and never saved.</p>
            </div>
          }
        }
      }
    }
  `,
  styles: `
    .login{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.3fr);gap:24px;margin-top:18px;align-items:start}
    .form{display:flex;flex-direction:column;gap:12px}
    .form .btnrow{margin-top:2px}
    .fine{grid-column:1/-1;margin-top:4px}
    @media(max-width:860px){.login{grid-template-columns:minmax(0,1fr)}}
  `,
})
export class TelegramConnection {
  private readonly api = inject(GuardApi);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);

  readonly status = input.required<TelegramStatus | null>();
  readonly changed = output<void>();

  phone = '';
  code = '';
  password = '';
  readonly busy = signal(false);
  readonly syncing = signal(false);
  readonly error = signal<string | null>(null);

  readonly tone = computed(() => {
    switch (this.status()?.state) {
      case 'connected': return 'ok';
      case 'awaitingCode': case 'awaitingPassword': case 'connecting': return 'warn';
      case 'error': return 'bad';
      default: return 'mut';
    }
  });
  readonly stepIndex = computed(() => ({ disconnected: 0, connecting: 0, error: 0, awaitingCode: 1, awaitingPassword: 2, connected: 3 })[this.status()?.state ?? 'disconnected']);
  readonly headline = computed(() => {
    const t = this.status();
    switch (t?.state) {
      case 'connected': return t.accountName ? `Connected as ${t.accountName}` : 'Connected';
      case 'connecting': return 'Connecting…';
      case 'awaitingCode': return 'Enter the login code';
      case 'awaitingPassword': return 'Enter your two-step password';
      case 'error': return 'Connection problem';
      default: return 'Telegram not connected';
    }
  });
  readonly subline = computed(() => {
    const t = this.status();
    switch (t?.state) {
      case 'connected': return 'ThaFlow Guard is signed in as a Telegram session and can inspect new messages in the chats you choose.';
      case 'error': return t.error ?? 'Something went wrong while talking to Telegram.';
      case 'awaitingCode': return 'Telegram sent a code to your other signed-in devices.';
      case 'awaitingPassword': return 'Your account has two-step verification enabled.';
      default: return 'Connect the account whose chats you want to protect. Nothing is read until you choose which chats to monitor.';
    }
  });

  async submit(ev: Event): Promise<void> {
    ev.preventDefault();
    const state = this.status()?.state;
    this.busy.set(true); this.error.set(null);
    try {
      if (state === 'awaitingCode') await this.api.telegramSubmitCode(this.code.trim());
      else if (state === 'awaitingPassword') await this.api.telegramSubmitPassword(this.password);
      else await this.api.telegramConnect(this.phone.trim());
      this.code = ''; this.password = '';
      this.changed.emit();
    } catch (e) { this.error.set(errorText(e)); } finally { this.busy.set(false); }
  }

  async startOver(): Promise<void> {
    this.busy.set(true); this.error.set(null);
    try { await this.api.telegramDisconnect(); this.changed.emit(); } catch (e) { this.error.set(errorText(e)); } finally { this.busy.set(false); }
  }

  async sync(): Promise<void> {
    this.syncing.set(true);
    try { const chats = await this.api.telegramSyncChats(); this.toast.show(`${chats.length} chats synchronised`); this.changed.emit(); }
    catch (e) { this.toast.show(errorText(e)); } finally { this.syncing.set(false); }
  }

  async disconnect(): Promise<void> {
    const ok = await this.confirm.ask({ title: 'Disconnect Telegram?', text: 'Monitoring stops and the local session is removed. Your chat choices are cleared too; Telegram itself is not changed.', confirmLabel: 'Disconnect', danger: true });
    if (!ok) return;
    this.busy.set(true);
    try { await this.api.telegramDisconnect(); this.toast.show('Telegram disconnected'); this.changed.emit(); }
    catch (e) { this.toast.show(errorText(e)); } finally { this.busy.set(false); }
  }
}
