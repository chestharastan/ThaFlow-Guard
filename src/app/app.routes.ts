import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'overview' },
  { path: 'overview', loadComponent: () => import('./features/overview/overview.page').then((m) => m.OverviewPage), title: 'Overview · ThaFlow Guard' },
  { path: 'telegram', loadComponent: () => import('./features/telegram-shield/telegram-shield.page').then((m) => m.TelegramShieldPage), title: 'Telegram Shield · ThaFlow Guard' },
  { path: 'activity', loadComponent: () => import('./features/live-activity/live-activity.page').then((m) => m.LiveActivityPage), title: 'Live Activity · ThaFlow Guard' },
  { path: 'chats', loadComponent: () => import('./features/chats/chat-management.page').then((m) => m.ChatManagementPage), title: 'Chat Management · ThaFlow Guard' },
  { path: 'scan/file', loadComponent: () => import('./features/file-scanner/file-scanner.page').then((m) => m.FileScannerPage), title: 'File Scanner · ThaFlow Guard' },
  { path: 'scan/url', loadComponent: () => import('./features/url-scanner/url-scanner.page').then((m) => m.UrlScannerPage), title: 'URL Scanner · ThaFlow Guard' },
  { path: 'alerts', loadComponent: () => import('./features/alerts/security-alerts.page').then((m) => m.SecurityAlertsPage), title: 'Security Alerts · ThaFlow Guard' },
  { path: 'quarantine', loadComponent: () => import('./features/quarantine/quarantine.page').then((m) => m.QuarantinePage), title: 'Quarantine · ThaFlow Guard' },
  { path: 'history', loadComponent: () => import('./features/history/scan-history.page').then((m) => m.ScanHistoryPage), title: 'Scan History · ThaFlow Guard' },
  { path: 'settings', loadComponent: () => import('./features/settings/settings.page').then((m) => m.SettingsPage), title: 'Settings · ThaFlow Guard' },
  { path: '**', redirectTo: 'overview' },
];
