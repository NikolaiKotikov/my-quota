import { PROVIDERS, type ProviderKey } from './providers.ts';

export interface ChromeProfile {
  id: string;
  name: string;
}

// An omitted URL follows the provider default. A null Chrome profile means
// "Ask every time", never "let Chrome pick the last active profile".
export type BrowserLink = { url?: string } & (
  | { browser: 'default' }
  | { browser: 'chrome'; profile: ChromeProfile | null }
);

export interface AccountBrowserSettings {
  defaultUrl: string;
  link?: BrowserLink;
  save: (link: BrowserLink | undefined) => void;
}

export function defaultAccountUrl(
  provider: ProviderKey,
  account: { authMode?: string; apiBaseUrl?: string | null },
) {
  if (provider === 'codex' && account.authMode === 'apikey') {
    const base = account.apiBaseUrl?.trim();
    return !base || /^https:\/\/api\.openai\.com(?:\/v1)?\/?$/i.test(base) ? 'https://platform.openai.com/usage' : '';
  }
  return PROVIDERS[provider].defaultUrl;
}

export function isAccountUrl(value: string) {
  if (!/^https:\/\/[^/?#@\s]+(?:[/?#]|$)/.test(value) || /[\p{Cc}\\]/u.test(value)) return false;
  try {
    const url = new URL(value);
    return !!url.hostname && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function readBrowserLink(value: unknown): BrowserLink | undefined {
  if (!value || typeof value !== 'object') return;
  const { browser, url, profile } = value as Partial<{ browser: string; url: string; profile: ChromeProfile | null }>;
  if (url !== undefined && (typeof url !== 'string' || !isAccountUrl(url))) return;
  if (browser === 'default') return { browser, url };
  if (browser !== 'chrome') return;
  if (profile === null) return { browser, url, profile };
  if (typeof profile?.id === 'string' && profile.id && typeof profile.name === 'string' && profile.name) {
    return { browser, url, profile: { id: profile.id, name: profile.name } };
  }
}
