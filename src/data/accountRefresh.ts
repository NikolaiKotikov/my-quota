import type { TrayProviderKey } from './trayRows';
import { readBrowserLink, type BrowserLink } from './browserLink.ts';

export const REFRESH_INTERVALS = [30, 60, 120, 300, 600, 900, 1800, 3600];

export interface AccountSettings {
  unpinned: boolean;
  enabled: boolean;
  intervalSeconds: number;
  browserLink?: BrowserLink;
}

export const DEFAULT_SETTINGS: AccountSettings = { unpinned: false, enabled: false, intervalSeconds: 120 };

export interface QuotaAccount {
  id: string;
  authMode?: string;
  requiresReauthentication?: boolean;
  retryAtMs?: number | null;
  usageUpdatedAt?: number | null;
  quotaQueryLastError?: string | null;
  quotaQueryLastErrorAt?: number | null;
}

export function readAccountSettings(provider: TrayProviderKey) {
  const settings = new Map<string, AccountSettings>();
  try {
    const stored = JSON.parse(window.localStorage.getItem(`quota.accounts.${provider}`) ?? '{}');
    for (const [id, value] of Object.entries(stored)) {
      if (!value || typeof value !== 'object') continue;
      const item = value as Partial<AccountSettings>;
      settings.set(id, {
        browserLink: readBrowserLink(item.browserLink),
        unpinned: item.unpinned === true,
        enabled: item.enabled === true,
        intervalSeconds: item.intervalSeconds && REFRESH_INTERVALS.includes(item.intervalSeconds)
          ? item.intervalSeconds : DEFAULT_SETTINGS.intervalSeconds,
      });
    }
  } catch {
    // Invalid or unavailable storage leaves accounts pinned with auto refresh off.
  }
  return settings;
}

export function storeAccountSettings(provider: TrayProviderKey, settings: Map<string, AccountSettings>) {
  try {
    const key = `quota.accounts.${provider}`;
    if (settings.size) window.localStorage.setItem(key, JSON.stringify(Object.fromEntries(settings)));
    else window.localStorage.removeItem(key);
  } catch {
    // Preferences can still be changed for the current session.
  }
}

export function supportsRefresh(provider: TrayProviderKey, account: QuotaAccount) {
  return provider !== 'codex' || account.authMode !== 'apikey';
}

export function formatInterval(seconds: number) {
  if (seconds < 60) return `${seconds} seconds`;
  if (seconds === 60) return '1 minute';
  if (seconds === 3600) return '1 hour';
  return `${seconds / 60} minutes`;
}

// Some providers store Unix seconds and others store milliseconds.
function timestampMs(value: number | null | undefined) {
  if (!value || !Number.isFinite(value)) return 0;
  return value < 1e12 ? value * 1000 : value;
}

export function nextRefreshAt(
  account: QuotaAccount,
  settings: AccountSettings,
  lastAttempt: number | undefined,
  startup: boolean,
): number {
  if (settings.unpinned || account.requiresReauthentication) return Infinity;
  const retryAfter = account.retryAtMs ?? 0;
  if (startup) return retryAfter;
  if (!settings.enabled) return Infinity;
  const last = Math.max(lastAttempt ?? 0, timestampMs(account.usageUpdatedAt), timestampMs(account.quotaQueryLastErrorAt));
  return Math.max(retryAfter, last ? last + settings.intervalSeconds * 1000 : 0);
}
