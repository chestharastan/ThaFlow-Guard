import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AsyncState, errorText } from '../../core/async-state';
import { GuardApi } from '../../core/guard-api.service';
import type { ChatPolicy, Settings } from '../../core/models';
import { TauriService } from '../../core/tauri.service';
import { ThemeService, type ThemeChoice } from '../../core/theme.service';
import { ToastService } from '../../core/toast.service';
import { ConfirmService } from '../../shared/confirm.service';
import { UiIcon } from '../../shared/icon.component';
import { PageHeader } from '../../shared/page-header.component';
import { UiError, UiLoading } from '../../shared/states.component';

@Component({
  selector: 'settings-page',
  imports: [FormsModule, RouterLink, UiIcon, PageHeader, UiError, UiLoading],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './settings.page.html',
  styleUrl: './settings.page.css',
})
export class SettingsPage implements OnInit {
  readonly api = inject(GuardApi);
  readonly theme = inject(ThemeService);
  readonly tauri = inject(TauriService);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);

  readonly settings = new AsyncState<Settings>();
  readonly saving = signal(false);
  readonly apiId = signal('');
  readonly apiHash = signal('');
  readonly apiBusy = signal(false);
  readonly apiError = signal<string | null>(null);
  readonly info = this.api.appInfo;
  readonly telegram = this.api.telegram;
  readonly apiConfigured = computed(() => this.telegram()?.apiConfigured ?? this.settings.data()?.apiConfigured ?? false);

  ngOnInit(): void { this.load(); }
  load(): void { this.settings.run(() => this.api.getSettings()); }

  setTheme(c: ThemeChoice): void {
    this.theme.set(c);
    this.patch({ theme: c });
  }

  toggle(key: keyof Settings): void {
    const s = this.settings.data();
    if (!s || typeof s[key] !== 'boolean') return;
    this.patch({ [key]: !s[key] } as Partial<Settings>);
  }

  setPolicy(p: ChatPolicy): void { this.patch({ defaultChatPolicy: p }); }

  setMaxSize(v: string): void {
    const n = Math.max(1, Math.min(2048, Math.round(Number(v) || 0)));
    if (n !== this.settings.data()?.maxFileSizeMb) this.patch({ maxFileSizeMb: n });
  }

  setKeepDays(v: string): void {
    const n = Math.max(0, Math.min(3650, Math.round(Number(v) || 0)));
    if (n !== this.settings.data()?.keepHistoryDays) this.patch({ keepHistoryDays: n });
  }

  private async patch(p: Partial<Settings>): Promise<void> {
    const cur = this.settings.data();
    if (!cur) return;
    const next = { ...cur, ...p };
    this.settings.data.set(next);
    this.saving.set(true);
    try { this.settings.data.set(await this.api.updateSettings(next)); this.toast.show('Saved'); }
    catch (e) { this.settings.data.set(cur); this.toast.show(errorText(e)); }
    finally { this.saving.set(false); }
  }

  async saveApi(ev: Event): Promise<void> {
    ev.preventDefault();
    this.apiBusy.set(true); this.apiError.set(null);
    try {
      await this.api.setTelegramApiCredentials(Number(this.apiId().trim()), this.apiHash().trim());
      this.apiId.set(''); this.apiHash.set('');
      this.toast.show('Telegram API credentials saved');
      this.load(); this.api.refreshStatus();
    } catch (e) { this.apiError.set(errorText(e)); } finally { this.apiBusy.set(false); }
  }

  async clearApi(): Promise<void> {
    const ok = await this.confirm.ask({ title: 'Remove the Telegram API credentials?', text: 'ThaFlow will not be able to connect to Telegram until you add them again.', confirmLabel: 'Remove', danger: true });
    if (!ok) return;
    try { await this.api.clearTelegramApiCredentials(); this.toast.show('Credentials removed'); this.load(); this.api.refreshStatus(); }
    catch (e) { this.toast.show(errorText(e)); }
  }

  async clearHistory(): Promise<void> {
    const ok = await this.confirm.ask({ title: 'Clear all history?', text: 'Events, alerts, scan records and counters are removed. Quarantined files and chat choices are kept.', confirmLabel: 'Clear history', danger: true });
    if (!ok) return;
    try { await this.api.clearHistory(); this.toast.show('History cleared'); this.api.refreshStatus(); }
    catch (e) { this.toast.show(errorText(e)); }
  }

  async openLink(url: string): Promise<void> {
    if (!this.tauri.native) { window.open(url, '_blank', 'noopener'); return; }
    try { const { openUrl } = await import('@tauri-apps/plugin-opener'); await openUrl(url); } catch (e) { this.toast.show(errorText(e)); }
  }

  async revealData(): Promise<void> {
    const d = this.info()?.dataDir;
    if (!d || !this.tauri.native) return;
    try { const { openPath } = await import('@tauri-apps/plugin-opener'); await openPath(d); } catch (e) { this.toast.show(errorText(e)); }
  }
}
