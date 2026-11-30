import { Injectable, inject, signal } from '@angular/core';
import { TauriService } from './tauri.service';
import type {
  Alert, AppInfo, Chat, ChatPolicy, EventDetail, EventFilter, ProtectionStatus, QuarantineItem,
  ScanRecord, SecurityEvent, Settings, TelegramStatus,
} from './models';

/** Typed access to every backend command plus the live state pushed by Rust. */
@Injectable({ providedIn: 'root' })
export class GuardApi {
  private readonly tauri = inject(TauriService);

  /** Pushed by the backend on every change. `null` until the first load. */
  readonly status = signal<ProtectionStatus | null>(null);
  readonly telegram = signal<TelegramStatus | null>(null);
  readonly chats = signal<Chat[] | null>(null);
  /** Last event received live, with a sequence number so effects can react to repeats. */
  readonly liveEvent = signal<{ seq: number; event: SecurityEvent } | null>(null);
  readonly liveAlert = signal<{ seq: number; alert: Alert } | null>(null);
  readonly statusError = signal<string | null>(null);
  readonly appInfo = signal<AppInfo | null>(null);

  private seq = 0;
  private started = false;

  get available(): boolean { return this.tauri.available; }
  get preview(): boolean { return this.tauri.preview; }

  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    await Promise.all([
      this.tauri.listen<ProtectionStatus>('guard://status', (s) => this.status.set(s)),
      this.tauri.listen<TelegramStatus>('guard://telegram', (t) => this.telegram.set(t)),
      this.tauri.listen<Chat[]>('guard://chats', (c) => this.chats.set(c)),
      this.tauri.listen<SecurityEvent>('guard://event', (e) => this.liveEvent.set({ seq: ++this.seq, event: e })),
      this.tauri.listen<Alert>('guard://alert', (a) => this.liveAlert.set({ seq: ++this.seq, alert: a })),
    ]);
    await this.refreshStatus();
    this.getAppInfo().then((i) => this.appInfo.set(i)).catch(() => undefined);
  }

  async refreshStatus(): Promise<ProtectionStatus | null> {
    try {
      const s = await this.getProtectionStatus();
      this.status.set(s);
      this.telegram.set(s.telegram);
      this.statusError.set(null);
      return s;
    } catch (e) {
      this.statusError.set(String((e as Error)?.message ?? e));
      return null;
    }
  }

  // ---------- status
  getAppInfo() { return this.tauri.invoke<AppInfo>('get_app_info'); }
  getProtectionStatus() { return this.tauri.invoke<ProtectionStatus>('get_protection_status'); }
  getTelegramStatus() { return this.tauri.invoke<TelegramStatus>('get_telegram_status'); }

  // ---------- telegram
  telegramConnect(phone: string) { return this.tauri.invoke<TelegramStatus>('telegram_connect', { phone }); }
  telegramSubmitCode(code: string) { return this.tauri.invoke<TelegramStatus>('telegram_submit_code', { code }); }
  telegramSubmitPassword(password: string) { return this.tauri.invoke<TelegramStatus>('telegram_submit_password', { password }); }
  telegramDisconnect() { return this.tauri.invoke<TelegramStatus>('telegram_disconnect'); }
  telegramSyncChats() { return this.tauri.invoke<Chat[]>('telegram_sync_chats'); }
  setMonitoring(enabled: boolean) { return this.tauri.invoke<ProtectionStatus>('set_monitoring', { enabled }); }

  // ---------- chats
  listChats(includeHidden = true) { return this.tauri.invoke<Chat[]>('list_chats', { includeHidden }); }
  setChatPolicy(chatIds: number[], policy: ChatPolicy) { return this.tauri.invoke<Chat[]>('set_chat_policy', { chatIds, policy }); }

  // ---------- events
  listEvents(filter: EventFilter = {}) { return this.tauri.invoke<SecurityEvent[]>('list_events', { filter }); }
  getEventDetail(id: string) { return this.tauri.invoke<EventDetail>('get_event_detail', { id }); }

  // ---------- scanners
  scanFile(path: string) { return this.tauri.invoke<EventDetail>('scan_file', { path }); }
  scanUrl(url: string) { return this.tauri.invoke<EventDetail>('scan_url', { url }); }

  // ---------- alerts
  listAlerts(includeAcknowledged = false) { return this.tauri.invoke<Alert[]>('list_alerts', { includeAcknowledged }); }
  acknowledgeAlert(id: string) { return this.tauri.invoke<void>('acknowledge_alert', { id }); }
  acknowledgeAllAlerts() { return this.tauri.invoke<void>('acknowledge_all_alerts'); }

  // ---------- quarantine
  listQuarantine() { return this.tauri.invoke<QuarantineItem[]>('list_quarantine'); }
  quarantineEvent(eventId: string) { return this.tauri.invoke<QuarantineItem>('quarantine_event', { eventId }); }
  restoreQuarantine(id: string, destination?: string) { return this.tauri.invoke<QuarantineItem>('restore_quarantine', { id, destination: destination ?? null }); }
  deleteQuarantine(id: string) { return this.tauri.invoke<void>('delete_quarantine', { id }); }

  // ---------- history & settings
  listScanHistory(limit = 300) { return this.tauri.invoke<ScanRecord[]>('list_scan_history', { limit }); }
  getSettings() { return this.tauri.invoke<Settings>('get_settings'); }
  updateSettings(settings: Settings) { return this.tauri.invoke<Settings>('update_settings', { settings }); }
  setTelegramApiCredentials(apiId: number, apiHash: string) { return this.tauri.invoke<TelegramStatus>('set_telegram_api_credentials', { apiId, apiHash }); }
  clearTelegramApiCredentials() { return this.tauri.invoke<TelegramStatus>('clear_telegram_api_credentials'); }
  clearHistory() { return this.tauri.invoke<void>('clear_history'); }
}
