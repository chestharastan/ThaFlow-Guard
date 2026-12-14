import { Routes } from '@angular/router';
import { OcrRoutePage, ocrTitle } from './features/ocr/ocr-route.page';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'overview' },
  { path: 'overview', loadComponent: () => import('./features/overview/overview.page').then((m) => m.OverviewPage), title: 'Overview · ThaFlow' },
  { path: 'telegram', loadComponent: () => import('./features/telegram-shield/telegram-shield.page').then((m) => m.TelegramShieldPage), title: 'Telegram Shield · ThaFlow' },
  { path: 'activity', loadComponent: () => import('./features/live-activity/live-activity.page').then((m) => m.LiveActivityPage), title: 'Live Activity · ThaFlow' },
  { path: 'chats', loadComponent: () => import('./features/chats/chat-management.page').then((m) => m.ChatManagementPage), title: 'Chat Management · ThaFlow' },
  { path: 'scan/file', loadComponent: () => import('./features/file-scanner/file-scanner.page').then((m) => m.FileScannerPage), title: 'File Scanner · ThaFlow' },
  { path: 'scan/url', loadComponent: () => import('./features/url-scanner/url-scanner.page').then((m) => m.UrlScannerPage), title: 'URL Scanner · ThaFlow' },
  { path: 'alerts', loadComponent: () => import('./features/alerts/security-alerts.page').then((m) => m.SecurityAlertsPage), title: 'Security Alerts · ThaFlow' },
  { path: 'quarantine', loadComponent: () => import('./features/quarantine/quarantine.page').then((m) => m.QuarantinePage), title: 'Quarantine · ThaFlow' },
  { path: 'history', loadComponent: () => import('./features/history/scan-history.page').then((m) => m.ScanHistoryPage), title: 'Scan History · ThaFlow' },
  // The ThaOCR tools: one frame for all of them, addressed as /ocr/<the OCR's own route>
  { path: 'ocr', children: [
    { path: '', pathMatch: 'full', redirectTo: 'scan' },
    { path: '**', component: OcrRoutePage, title: ocrTitle },
  ] },
  { path: 'settings', loadComponent: () => import('./features/settings/settings.page').then((m) => m.SettingsPage), title: 'Settings · ThaFlow' },
  { path: '**', redirectTo: 'overview' },
];
