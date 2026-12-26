import { invoke } from '@tauri-apps/api/core';
import type { ChromeProfile } from './browserLink';

/**
 * Opens a provider's allowlisted sign-in link.
 *
 * This goes through a Rust command instead of the opener plugin because the
 * plugin hands the URL to a child process that inherits the AppImage
 * environment, which makes the browser fail to start. The Rust side strips
 * those variables and reports a real error when no launcher worked.
 */
export async function openExternalUrl(url: string, profileId?: string): Promise<void> {
  await invoke('open_external_url', { url, profileId });
}

export function listChromeProfiles() {
  return invoke<ChromeProfile[]>('list_chrome_profiles');
}

export function openAccountUrl(url: string, profileId?: string) {
  return invoke<void>('open_account_url', { url, profileId });
}
