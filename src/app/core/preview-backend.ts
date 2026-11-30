/**
 * Browser-only sample backend for design review (`?preview` in the URL).
 * It is never loaded inside the desktop app, where every call goes to Rust.
 * All names below are invented placeholders and are labelled as such in the UI.
 */
import type {
  Alert, Chat, EventDetail, ProtectionStatus, QuarantineItem, ScanRecord, SecurityEvent, Settings, TelegramStatus,
} from './models';

type Handler = (payload: unknown) => void;

const iso = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();

export class PreviewBackend {
  private listeners = new Map<string, Set<Handler>>();
  private monitoring = true;
  private telegram: TelegramStatus = {
    state: 'connected', accountName: 'Sample account', username: 'sample_user', phoneMasked: '+855 ••• •• 42',
    lastSync: iso(6), monitoring: true, monitoringSince: iso(312), monitoredChats: 5, ignoredChats: 2, hiddenChats: 1,
    error: null, apiConfigured: true, passwordHint: null, backendAvailable: true,
  };
  private settings: Settings = {
    startMonitoringOnLaunch: true, defaultChatPolicy: 'monitor', notifyOnSuspicious: true, notifyOnMalicious: true,
    autoQuarantineMalicious: true, downloadForScanning: true, maxFileSizeMb: 50, yaraEnabled: true, keepHistoryDays: 90,
    theme: 'system', apiConfigured: true,
  };
  private chats: Chat[] = [
    { id: 1001, title: 'Sample Design Team', kind: 'supergroup', username: 'sample_design', initials: 'SD', policy: 'monitor', lastActivity: iso(3), lastPreview: '📎 invoice_0921.pdf.exe', memberCount: 48, verified: false, scam: false, eventCount: 14, threatCount: 2 },
    { id: 1002, title: 'Sample Vendor (demo)', kind: 'private', username: null, initials: 'SV', policy: 'monitor', lastActivity: iso(18), lastPreview: 'Please check the attached statement', memberCount: null, verified: false, scam: false, eventCount: 6, threatCount: 1 },
    { id: 1003, title: 'Sample Family Group', kind: 'group', username: null, initials: 'SF', policy: 'monitor', lastActivity: iso(41), lastPreview: 'Photo', memberCount: 7, verified: false, scam: false, eventCount: 22, threatCount: 0 },
    { id: 1004, title: 'Sample News Channel', kind: 'channel', username: 'sample_news', initials: 'SN', policy: 'ignore', lastActivity: iso(55), lastPreview: 'Morning briefing', memberCount: 12400, verified: true, scam: false, eventCount: 0, threatCount: 0 },
    { id: 1005, title: 'Sample Deals Bot', kind: 'bot', username: 'sample_deals_bot', initials: 'SD', policy: 'monitor', lastActivity: iso(120), lastPreview: 'https://telegram-premium-gift.xyz/claim', memberCount: null, verified: false, scam: true, eventCount: 3, threatCount: 1 },
    { id: 1006, title: 'Sample Reading Club', kind: 'supergroup', username: null, initials: 'SR', policy: 'monitor', lastActivity: iso(400), lastPreview: 'Chapter 4 this week', memberCount: 19, verified: false, scam: false, eventCount: 2, threatCount: 0 },
    { id: 1007, title: 'Sample Saved Messages', kind: 'private', username: null, initials: 'SM', policy: 'ignore', lastActivity: iso(900), lastPreview: 'Notes', memberCount: null, verified: false, scam: false, eventCount: 0, threatCount: 0 },
    { id: 1008, title: 'Sample Old Project', kind: 'group', username: null, initials: 'SO', policy: 'hide', lastActivity: iso(20000), lastPreview: 'Archived', memberCount: 4, verified: false, scam: false, eventCount: 0, threatCount: 0 },
  ];
  private events: EventDetail[] = [
    this.ev('e1', { chatId: 1001, chatName: 'Sample Design Team', senderName: 'Sample Sender A', messageKind: 'document', severity: 'malicious', status: 'scanned', summary: 'File "invoice_0921.pdf.exe" is malicious: double extension ".pdf.exe" disguises an executable as a document or image', fileName: 'invoice_0921.pdf.exe', fileSize: 18_432, mimeType: 'application/x-msdownload', sha256: '275a021bbfb6489e54d471899f7db9d1663fc695ec2fe2a2c4538aabf651fd0f', urls: [], detectedAt: iso(3), quarantineId: 'q1' }, {
      reasons: ['Double extension ".pdf.exe" disguises an executable as a document or image.', '".exe" files run code when opened.', 'Very small executable, typical of a downloader stub.', 'YARA rule EICAR_Test_File: EICAR anti-virus test file'],
      scannerResults: [
        { scanner: 'Hash reputation (local)', verdict: 'malicious', detail: 'Hash matches a known-bad entry: EICAR anti-virus test file.', durationMs: 2 },
        { scanner: 'Type and name heuristics', verdict: 'malicious', detail: 'Content is application/vnd.microsoft.portable-executable (.exe). The name does not say so.', durationMs: 1 },
        { scanner: 'YARA', verdict: 'malicious', detail: '1 rule(s) matched.', durationMs: 14 },
      ],
      yaraMatches: ['EICAR_Test_File'], urlFindings: [], riskScore: 100, detectedType: 'application/vnd.microsoft.portable-executable', messageText: 'Invoice for September attached, please pay today.',
      riskLabel: 'Critical risk', recommendedAction: 'Keep the file in quarantine. Do not restore it unless you are certain it is safe, and warn the sender\'s other contacts.',
      quarantine: null, filePath: null, fileAvailable: false,
    }),
    this.ev('e2', { chatId: 1005, chatName: 'Sample Deals Bot', senderName: 'Sample Deals Bot', messageKind: 'link', severity: 'malicious', status: 'scanned', summary: 'Link is malicious: host mentions "telegram" but is not an official telegram domain', fileName: null, fileSize: null, mimeType: null, sha256: null, urls: ['https://telegram-premium-gift.xyz/claim/verify'], detectedAt: iso(120), quarantineId: null }, {
      reasons: ['Host mentions "telegram" but is not an official telegram domain.', '".xyz" top-level domain is heavily used in phishing campaigns.', 'Path uses credential-harvesting wording (verify, claim).'],
      scannerResults: [], yaraMatches: [],
      urlFindings: [{ url: 'https://telegram-premium-gift.xyz/claim/verify', host: 'telegram-premium-gift.xyz', verdict: 'malicious', riskScore: 78, reasons: ['Host mentions "telegram" but is not an official telegram domain.', '".xyz" top-level domain is heavily used in phishing campaigns.', 'Path uses credential-harvesting wording (verify, claim).'] }],
      riskScore: 78, detectedType: null, messageText: '🎁 You won 1 year of Telegram Premium! Claim here: https://telegram-premium-gift.xyz/claim/verify',
      riskLabel: 'Critical risk', recommendedAction: 'Do not open the link. Block or report the sender and do not enter any credentials.', quarantine: null, filePath: null, fileAvailable: false,
    }),
    this.ev('e3', { chatId: 1002, chatName: 'Sample Vendor (demo)', senderName: 'Sample Vendor (demo)', messageKind: 'document', severity: 'suspicious', status: 'unscanned', summary: 'File "Statement_Q3.zip" looks suspicious: ".zip" archive can hide executables from inspection', fileName: 'Statement_Q3.zip', fileSize: 83_000_000, mimeType: 'application/zip', sha256: null, urls: [], detectedAt: iso(18), quarantineId: null }, {
      reasons: ['".zip" archive can hide executables from inspection.', 'Name uses bait wording (statement).', 'File (79.2 MB) is above the 50 MB scan limit; its content was not inspected.'],
      scannerResults: [{ scanner: 'Type and name heuristics', verdict: 'suspicious', detail: 'Only the file name and declared type were checked.', durationMs: 0 }],
      yaraMatches: [], urlFindings: [], riskScore: 24, detectedType: null, messageText: 'Please check the attached statement',
      riskLabel: 'Moderate risk', recommendedAction: 'Do not open the file until the sender confirms it through another channel. Scan again if you have more context.', quarantine: null, filePath: null, fileAvailable: false,
    }),
    this.ev('e4', { chatId: 1003, chatName: 'Sample Family Group', senderName: 'Sample Sender B', messageKind: 'photo', severity: 'clean', status: 'scanned', summary: 'Photo: no threats detected', fileName: null, fileSize: 2_300_000, mimeType: 'image/jpeg', sha256: null, urls: [], detectedAt: iso(41), quarantineId: null }, { reasons: [], scannerResults: [], yaraMatches: [], urlFindings: [], riskScore: 0, detectedType: null, messageText: null, riskLabel: 'No risk indicators', recommendedAction: 'No action needed.', quarantine: null, filePath: null, fileAvailable: false }),
    this.ev('e5', { chatId: 1001, chatName: 'Sample Design Team', senderName: 'Sample Sender C', messageKind: 'document', severity: 'clean', status: 'scanned', summary: 'File "brand-guidelines-v3.pdf": no threats detected', fileName: 'brand-guidelines-v3.pdf', fileSize: 4_900_000, mimeType: 'application/pdf', sha256: '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08', urls: [], detectedAt: iso(66), quarantineId: null }, {
      reasons: ['".pdf" documents can carry macros or active content.'],
      scannerResults: [{ scanner: 'Hash reputation (local)', verdict: 'clean', detail: 'SHA-256 computed over 4.7 MB.', durationMs: 9 }, { scanner: 'Type and name heuristics', verdict: 'clean', detail: 'Content is application/pdf (.pdf).', durationMs: 1 }, { scanner: 'YARA', verdict: 'clean', detail: 'No rule matched.', durationMs: 31 }],
      yaraMatches: [], urlFindings: [], riskScore: 8, detectedType: 'application/pdf', messageText: 'Updated guidelines', riskLabel: 'No risk indicators', recommendedAction: 'No action needed.', quarantine: null, filePath: null, fileAvailable: false,
    }),
    this.ev('e6', { chatId: 1003, chatName: 'Sample Family Group', senderName: 'Sample Sender D', messageKind: 'link', severity: 'clean', status: 'scanned', summary: 'Link: no threats detected', fileName: null, fileSize: null, mimeType: null, sha256: null, urls: ['https://t.me/sample_reading'], detectedAt: iso(95), quarantineId: null }, { reasons: [], scannerResults: [], yaraMatches: [], urlFindings: [{ url: 'https://t.me/sample_reading', host: 't.me', verdict: 'clean', riskScore: 0, reasons: [] }], riskScore: 0, detectedType: null, messageText: 'Join us: https://t.me/sample_reading', riskLabel: 'No risk indicators', recommendedAction: 'No action needed.', quarantine: null, filePath: null, fileAvailable: false }),
    this.ev('e7', { chatId: 1006, chatName: 'Sample Reading Club', senderName: 'Sample Sender E', messageKind: 'voice', severity: 'clean', status: 'scanned', summary: 'Voice message: no threats detected', fileName: null, fileSize: 240_000, mimeType: 'audio/ogg', sha256: null, urls: [], detectedAt: iso(400), quarantineId: null }, { reasons: [], scannerResults: [], yaraMatches: [], urlFindings: [], riskScore: 0, detectedType: null, messageText: null, riskLabel: 'No risk indicators', recommendedAction: 'No action needed.', quarantine: null, filePath: null, fileAvailable: false }),
    this.ev('e8', { chatId: 1002, chatName: 'Sample Vendor (demo)', senderName: 'Sample Vendor (demo)', messageKind: 'document', severity: 'unknown', status: 'error', summary: 'File "catalogue.rar" could not be scanned', fileName: 'catalogue.rar', fileSize: 12_000_000, mimeType: 'application/x-rar', sha256: null, urls: [], detectedAt: iso(1500), quarantineId: null }, { reasons: ['".rar" archive can hide executables from inspection.', 'Download for scanning failed: connection reset'], scannerResults: [{ scanner: 'Type and name heuristics', verdict: 'clean', detail: 'Only the file name and declared type were checked.', durationMs: 0 }], yaraMatches: [], urlFindings: [], riskScore: 12, detectedType: null, messageText: null, riskLabel: 'Low risk', recommendedAction: 'The content was not inspected. Lower the size limit or scan the file manually before opening it.', quarantine: null, filePath: null, fileAvailable: false }),
  ];
  private quarantine: QuarantineItem[] = [
    { id: 'q1', eventId: 'e1', originalName: 'invoice_0921.pdf.exe', originalPath: null, vaultPath: '~/.local/share/com.thareah.thaflow.guard/quarantine/q1.quarantined', sha256: '275a021bbfb6489e54d471899f7db9d1663fc695ec2fe2a2c4538aabf651fd0f', size: 18_432, reason: 'Double extension ".pdf.exe" disguises an executable as a document or image.', severity: 'malicious', quarantinedAt: iso(3), status: 'quarantined', sourceChat: 'Sample Design Team', restoredPath: null },
    { id: 'q2', eventId: null, originalName: 'setup_free_premium.exe', originalPath: '/home/sample/Downloads/setup_free_premium.exe', vaultPath: '~/.local/share/com.thareah.thaflow.guard/quarantine/q2.quarantined', sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', size: 1_204_000, reason: 'YARA rule Win_PE_Telegram_Session_Theft matched.', severity: 'malicious', quarantinedAt: iso(2900), status: 'restored', sourceChat: null, restoredPath: '/home/sample/Downloads/setup_free_premium.exe' },
  ];
  private alerts: Alert[] = [
    { id: 'a1', eventId: 'e1', severity: 'malicious', title: 'Threat blocked in Sample Design Team', detail: 'File "invoice_0921.pdf.exe" is malicious: double extension ".pdf.exe" disguises an executable as a document or image', chatName: 'Sample Design Team', fileName: 'invoice_0921.pdf.exe', createdAt: iso(3), acknowledged: false },
    { id: 'a2', eventId: 'e3', severity: 'suspicious', title: 'Suspicious content in Sample Vendor (demo)', detail: 'File "Statement_Q3.zip" looks suspicious: ".zip" archive can hide executables from inspection', chatName: 'Sample Vendor (demo)', fileName: 'Statement_Q3.zip', createdAt: iso(18), acknowledged: false },
    { id: 'a3', eventId: 'e2', severity: 'malicious', title: 'Threat blocked in Sample Deals Bot', detail: 'Link is malicious: host mentions "telegram" but is not an official telegram domain', chatName: 'Sample Deals Bot', fileName: null, createdAt: iso(120), acknowledged: true },
  ];
  private scans: ScanRecord[] = this.events
    .filter((e) => e.fileName || e.urls.length)
    .map((e) => ({ id: 's-' + e.id, source: e.source, target: e.fileName ?? e.urls[0], severity: e.severity, summary: e.summary, sha256: e.sha256, size: e.fileSize, scannedAt: e.detectedAt, durationMs: 40 + e.id.length * 7, eventId: e.id }));

  private ev(id: string, e: Partial<SecurityEvent>, d: Partial<EventDetail>): EventDetail {
    return {
      id, source: 'telegram', chatId: null, chatName: '', senderId: null, senderName: '', messageId: null, messageKind: 'text',
      severity: 'clean', status: 'scanned', summary: '', fileName: null, fileSize: null, mimeType: null, sha256: null, urls: [],
      detectedAt: iso(0), quarantineId: null, reasons: [], scannerResults: [], yaraMatches: [], urlFindings: [], riskScore: 0,
      detectedType: null, messageText: null, riskLabel: '', recommendedAction: '', quarantine: null, filePath: null, fileAvailable: false,
      ...e, ...d,
    } as EventDetail;
  }

  private status(): ProtectionStatus {
    const openAlerts = this.alerts.filter((a) => !a.acknowledged).length;
    const monitored = this.chats.filter((c) => c.policy === 'monitor').length;
    const connected = this.telegram.state === 'connected';
    const level = !connected ? 'unprotected' : !this.monitoring ? 'paused' : openAlerts ? 'attention' : 'protected';
    const headline = { unprotected: 'Not protected', paused: 'Monitoring paused', attention: 'Needs attention', protected: 'Protected' }[level];
    const detail = {
      unprotected: 'Connect your Telegram account to start watching your chats.',
      paused: 'Telegram is connected but new messages are not being inspected.',
      attention: `${openAlerts} unreviewed alert${openAlerts === 1 ? '' : 's'} waiting in Security Alerts.`,
      protected: `Watching ${monitored} chats for dangerous files and links.`,
    }[level];
    this.telegram = { ...this.telegram, monitoring: this.monitoring && connected, monitoredChats: monitored, ignoredChats: this.chats.filter((c) => c.policy === 'ignore').length, hiddenChats: this.chats.filter((c) => c.policy === 'hide').length };
    return {
      level, headline, detail, telegram: this.telegram,
      monitoring: { active: this.monitoring && connected, since: this.telegram.monitoringSince, lastEventAt: this.events[0]?.detectedAt ?? null, pending: 0 },
      counters: { monitoredChats: monitored, messagesInspected: 1284, filesScanned: 96, urlsChecked: 211, suspiciousEvents: this.events.filter((e) => e.severity === 'suspicious').length, confirmedThreats: this.events.filter((e) => e.severity === 'malicious').length, quarantined: this.quarantine.filter((q) => q.status === 'quarantined').length, openAlerts },
      updatedAt: new Date().toISOString(),
    };
  }

  private emit(event: string, payload: unknown): void {
    this.listeners.get(event)?.forEach((h) => h(payload));
  }

  private push(): void {
    this.emit('guard://telegram', this.telegram);
    this.emit('guard://status', this.status());
  }

  listen<T>(event: string, handler: (payload: T) => void): () => void {
    const set = this.listeners.get(event) ?? new Set<Handler>();
    set.add(handler as Handler);
    this.listeners.set(event, set);
    return () => set.delete(handler as Handler);
  }

  async invoke<T>(cmd: string, args: Record<string, unknown>): Promise<T> {
    await new Promise((r) => setTimeout(r, 120));
    const strip = (e: EventDetail): SecurityEvent => {
      const { reasons, scannerResults, yaraMatches, urlFindings, riskScore, detectedType, messageText, riskLabel, recommendedAction, quarantine, filePath, fileAvailable, ...rest } = e;
      void reasons; void scannerResults; void yaraMatches; void urlFindings; void riskScore; void detectedType; void messageText; void riskLabel; void recommendedAction; void quarantine; void filePath; void fileAvailable;
      return rest;
    };
    switch (cmd) {
      case 'get_app_info': return { version: '0.1.0-preview', dataDir: '(browser preview)', yaraAvailable: true, telegramBackend: true } as T;
      case 'get_protection_status': return this.status() as T;
      case 'get_telegram_status': { this.status(); return this.telegram as T; }
      case 'telegram_connect': this.telegram = { ...this.telegram, state: 'awaitingCode', error: null, phoneMasked: '+855 ••• •• 42' }; this.push(); return this.telegram as T;
      case 'telegram_submit_code': this.telegram = { ...this.telegram, state: 'awaitingPassword', passwordHint: 'sample hint' }; this.push(); return this.telegram as T;
      case 'telegram_submit_password': this.telegram = { ...this.telegram, state: 'connected', accountName: 'Sample account', lastSync: new Date().toISOString(), passwordHint: null }; this.monitoring = true; this.push(); return this.telegram as T;
      case 'telegram_disconnect': this.telegram = { ...this.telegram, state: 'disconnected', accountName: null, username: null, phoneMasked: null, lastSync: null, monitoring: false }; this.monitoring = false; this.push(); return this.telegram as T;
      case 'telegram_sync_chats': this.telegram = { ...this.telegram, lastSync: new Date().toISOString() }; this.push(); return this.chats as T;
      case 'set_monitoring': this.monitoring = !!args['enabled']; this.push(); return this.status() as T;
      case 'list_chats': return (args['includeHidden'] ? this.chats : this.chats.filter((c) => c.policy !== 'hide')) as T;
      case 'set_chat_policy': {
        const ids = args['chatIds'] as number[]; const policy = args['policy'] as Chat['policy'];
        this.chats = this.chats.map((c) => (ids.includes(c.id) ? { ...c, policy } : c));
        this.emit('guard://chats', this.chats); this.push();
        return this.chats as T;
      }
      case 'list_events': {
        const f = (args['filter'] ?? {}) as { severity?: string; source?: string; chatId?: number; query?: string; onlyThreats?: boolean };
        const q = (f.query ?? '').toLowerCase();
        return this.events.filter((e) => (!f.severity || e.severity === f.severity) && (!f.source || e.source === f.source) && (!f.chatId || e.chatId === f.chatId) && (!f.onlyThreats || e.severity === 'suspicious' || e.severity === 'malicious') && (!q || `${e.chatName} ${e.senderName} ${e.summary} ${e.fileName ?? ''}`.toLowerCase().includes(q))).map(strip) as T;
      }
      case 'get_event_detail': {
        const e = this.events.find((x) => x.id === args['id']);
        if (!e) throw new Error('not found: event');
        return { ...e, quarantine: this.quarantine.find((q) => q.eventId === e.id) ?? null } as T;
      }
      case 'scan_file': {
        const path = String(args['path']);
        const name = path.split(/[\\/]/).pop() ?? path;
        const e = this.ev('m' + Date.now(), { source: 'manual-file', chatName: 'Manual scan', senderName: 'You', messageKind: 'document', severity: 'clean', summary: `File "${name}": no threats detected`, fileName: name, fileSize: 52_120, sha256: 'd7a8fbb307d7809469ca9abcb0082e4f8d5651e46d3cdb762d02d0bf37c9e592', detectedAt: new Date().toISOString() }, { scannerResults: [{ scanner: 'Hash reputation (local)', verdict: 'clean', detail: 'SHA-256 computed over 50.9 KB.', durationMs: 1 }, { scanner: 'Type and name heuristics', verdict: 'clean', detail: 'No recognised signature; treated as text or an unknown binary format.', durationMs: 0 }, { scanner: 'YARA', verdict: 'clean', detail: 'No rule matched.', durationMs: 6 }], riskLabel: 'No risk indicators', recommendedAction: 'No action needed.', filePath: path, fileAvailable: true });
        this.events.unshift(e); this.scans.unshift({ id: 's-' + e.id, source: 'manual-file', target: name, severity: 'clean', summary: e.summary, sha256: e.sha256, size: e.fileSize, scannedAt: e.detectedAt, durationMs: 7, eventId: e.id });
        this.emit('guard://event', strip(e)); this.push();
        return e as T;
      }
      case 'scan_url': {
        const url = String(args['url']);
        const bad = /telegram|gift|verify|login|\.xyz|\.top/i.test(url) && !/^https?:\/\/(t\.me|telegram\.org)/i.test(url);
        const e = this.ev('u' + Date.now(), { source: 'manual-url', chatName: 'Manual check', senderName: 'You', messageKind: 'link', severity: bad ? 'suspicious' : 'clean', summary: bad ? 'Link looks suspicious: path uses credential-harvesting wording' : 'Link: no threats detected', urls: [url], detectedAt: new Date().toISOString() }, { urlFindings: [{ url, host: url.replace(/^https?:\/\//, '').split('/')[0], verdict: bad ? 'suspicious' : 'clean', riskScore: bad ? 35 : 0, reasons: bad ? ['Path uses credential-harvesting wording.'] : [] }], reasons: bad ? ['Path uses credential-harvesting wording.'] : [], riskScore: bad ? 35 : 0, riskLabel: bad ? 'Elevated risk' : 'No risk indicators', recommendedAction: bad ? 'Treat the link with care: check the destination before visiting and never sign in from it.' : 'No action needed.' });
        this.events.unshift(e); this.scans.unshift({ id: 's-' + e.id, source: 'manual-url', target: url, severity: e.severity, summary: e.summary, sha256: null, size: null, scannedAt: e.detectedAt, durationMs: 1, eventId: e.id });
        this.emit('guard://event', strip(e)); this.push();
        return e as T;
      }
      case 'list_alerts': return (args['includeAcknowledged'] ? this.alerts : this.alerts.filter((a) => !a.acknowledged)) as T;
      case 'acknowledge_alert': this.alerts = this.alerts.map((a) => (a.id === args['id'] ? { ...a, acknowledged: true } : a)); this.push(); return undefined as T;
      case 'acknowledge_all_alerts': this.alerts = this.alerts.map((a) => ({ ...a, acknowledged: true })); this.push(); return undefined as T;
      case 'list_quarantine': return this.quarantine as T;
      case 'quarantine_event': {
        const e = this.events.find((x) => x.id === args['eventId']);
        if (!e || !e.fileName) throw new Error('No local copy of this file is available to quarantine.');
        const item: QuarantineItem = { id: 'q' + Date.now(), eventId: e.id, originalName: e.fileName, originalPath: e.filePath, vaultPath: '(preview vault)', sha256: e.sha256 ?? '', size: e.fileSize ?? 0, reason: e.reasons[0] ?? 'Quarantined by the user', severity: e.severity, quarantinedAt: new Date().toISOString(), status: 'quarantined', sourceChat: e.source === 'telegram' ? e.chatName : null, restoredPath: null };
        this.quarantine.unshift(item); e.quarantineId = item.id; e.fileAvailable = false; this.push();
        return item as T;
      }
      case 'restore_quarantine': { const q = this.quarantine.find((x) => x.id === args['id']); if (!q) throw new Error('not found'); q.status = 'restored'; q.restoredPath = q.originalPath ?? '/home/sample/Downloads/ThaFlow Guard restored/' + q.originalName; this.push(); return q as T; }
      case 'delete_quarantine': { const q = this.quarantine.find((x) => x.id === args['id']); if (q) q.status = 'deleted'; this.push(); return undefined as T; }
      case 'list_scan_history': return this.scans as T;
      case 'get_settings': return this.settings as T;
      case 'update_settings': this.settings = { ...(args['settings'] as Settings), apiConfigured: true }; return this.settings as T;
      case 'set_telegram_api_credentials': this.telegram = { ...this.telegram, apiConfigured: true }; this.push(); return this.telegram as T;
      case 'clear_telegram_api_credentials': this.telegram = { ...this.telegram, apiConfigured: false }; this.push(); return this.telegram as T;
      case 'clear_history': this.events = []; this.scans = []; this.alerts = []; this.push(); return undefined as T;
      default: throw new Error(`Unknown command ${cmd}`);
    }
  }
}
