/** TypeScript mirror of `src-tauri/src/models.rs`. Keep the two in step. */

export type Severity = 'clean' | 'suspicious' | 'malicious' | 'unknown';
export type ChatKind = 'private' | 'bot' | 'group' | 'supergroup' | 'channel';
export type ChatPolicy = 'monitor' | 'ignore' | 'hide';
export type MessageKind =
  | 'text' | 'document' | 'photo' | 'video' | 'audio' | 'voice' | 'sticker' | 'link' | 'contact' | 'other';
export type ScanStatus = 'scanned' | 'unscanned' | 'partial' | 'error';
export type EventSource = 'telegram' | 'manual-file' | 'manual-url';
export type TelegramState =
  | 'disconnected' | 'connecting' | 'awaitingCode' | 'awaitingPassword' | 'connected' | 'error';
export type ProtectionLevel = 'protected' | 'attention' | 'paused' | 'unprotected';
export type QuarantineStatus = 'quarantined' | 'restored' | 'deleted';

export interface SecurityEvent {
  id: string;
  source: EventSource;
  chatId: number | null;
  chatName: string;
  senderId: number | null;
  senderName: string;
  messageId: number | null;
  messageKind: MessageKind;
  severity: Severity;
  status: ScanStatus;
  summary: string;
  fileName: string | null;
  fileSize: number | null;
  mimeType: string | null;
  sha256: string | null;
  urls: string[];
  detectedAt: string;
  quarantineId: string | null;
}

export interface ScannerResult {
  scanner: string;
  verdict: Severity;
  detail: string;
  durationMs: number;
}

export interface UrlFinding {
  url: string;
  host: string;
  verdict: Severity;
  riskScore: number;
  reasons: string[];
}

export interface EventDetail extends SecurityEvent {
  reasons: string[];
  scannerResults: ScannerResult[];
  yaraMatches: string[];
  urlFindings: UrlFinding[];
  riskScore: number;
  detectedType: string | null;
  messageText: string | null;
  riskLabel: string;
  recommendedAction: string;
  quarantine: QuarantineItem | null;
  filePath: string | null;
  fileAvailable: boolean;
}

export interface Chat {
  id: number;
  title: string;
  kind: ChatKind;
  username: string | null;
  initials: string;
  /** Profile photo as an image URL. The backend does not send one yet, so the list falls back to the initials. */
  photo?: string | null;
  policy: ChatPolicy;
  lastActivity: string | null;
  lastPreview: string | null;
  memberCount: number | null;
  verified: boolean;
  scam: boolean;
  eventCount: number;
  threatCount: number;
}

export interface TelegramStatus {
  state: TelegramState;
  accountName: string | null;
  username: string | null;
  phoneMasked: string | null;
  lastSync: string | null;
  monitoring: boolean;
  monitoringSince: string | null;
  monitoredChats: number;
  ignoredChats: number;
  hiddenChats: number;
  error: string | null;
  apiConfigured: boolean;
  passwordHint: string | null;
  backendAvailable: boolean;
}

export interface MonitoringStatus {
  active: boolean;
  since: string | null;
  lastEventAt: string | null;
  pending: number;
}

export interface Counters {
  monitoredChats: number;
  messagesInspected: number;
  filesScanned: number;
  urlsChecked: number;
  suspiciousEvents: number;
  confirmedThreats: number;
  quarantined: number;
  openAlerts: number;
}

export interface ProtectionStatus {
  level: ProtectionLevel;
  headline: string;
  detail: string;
  telegram: TelegramStatus;
  monitoring: MonitoringStatus;
  counters: Counters;
  updatedAt: string;
}

export interface Alert {
  id: string;
  eventId: string;
  severity: Severity;
  title: string;
  detail: string;
  chatName: string;
  fileName: string | null;
  createdAt: string;
  acknowledged: boolean;
}

export interface QuarantineItem {
  id: string;
  eventId: string | null;
  originalName: string;
  originalPath: string | null;
  vaultPath: string;
  sha256: string;
  size: number;
  reason: string;
  severity: Severity;
  quarantinedAt: string;
  status: QuarantineStatus;
  sourceChat: string | null;
  restoredPath: string | null;
}

export interface ScanRecord {
  id: string;
  source: EventSource;
  target: string;
  severity: Severity;
  summary: string;
  sha256: string | null;
  size: number | null;
  scannedAt: string;
  durationMs: number;
  eventId: string | null;
}

export interface Settings {
  startMonitoringOnLaunch: boolean;
  defaultChatPolicy: ChatPolicy;
  notifyOnSuspicious: boolean;
  notifyOnMalicious: boolean;
  autoQuarantineMalicious: boolean;
  downloadForScanning: boolean;
  maxFileSizeMb: number;
  yaraEnabled: boolean;
  keepHistoryDays: number;
  theme: 'system' | 'light' | 'dark';
  apiConfigured: boolean;
}

export interface EventFilter {
  severity?: Severity | null;
  source?: EventSource | null;
  chatId?: number | null;
  query?: string | null;
  onlyThreats?: boolean;
  limit?: number;
  offset?: number;
}

export interface AppInfo {
  version: string;
  dataDir: string;
  yaraAvailable: boolean;
  telegramBackend: boolean;
}

export const SEVERITY_LABEL: Record<Severity, string> = {
  clean: 'No threats',
  suspicious: 'Suspicious',
  malicious: 'Malicious',
  unknown: 'Unknown',
};

/** Maps a verdict to the design-system tone: green / yellow / red / grey. */
export function severityTone(s: Severity | null | undefined): 'ok' | 'warn' | 'bad' | '' {
  switch (s) {
    case 'clean': return 'ok';
    case 'suspicious': return 'warn';
    case 'malicious': return 'bad';
    default: return '';
  }
}

export const KIND_LABEL: Record<MessageKind, string> = {
  text: 'Text', document: 'File', photo: 'Photo', video: 'Video', audio: 'Audio', voice: 'Voice',
  sticker: 'Sticker', link: 'Link', contact: 'Contact', other: 'Other',
};

/**
 * A message with no file and no link that came back clean: there was nothing to scan.
 * It is still recorded, but the activity lists leave it out unless asked. A text message
 * that was flagged is never treated as plain text.
 */
export function isPlainText(e: Pick<SecurityEvent, 'messageKind' | 'severity'>): boolean {
  return e.messageKind === 'text' && e.severity === 'clean';
}

export const CHAT_KIND_LABEL: Record<ChatKind, string> = {
  private: 'Private', bot: 'Bot', group: 'Group', supergroup: 'Supergroup', channel: 'Channel',
};

export const SOURCE_LABEL: Record<EventSource, string> = {
  telegram: 'Telegram', 'manual-file': 'File scan', 'manual-url': 'Link check',
};
