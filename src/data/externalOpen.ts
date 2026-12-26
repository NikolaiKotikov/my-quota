import { invoke } from '@tauri-apps/api/core';
import type { ChromeProfile } from './browserLink';

export async function openExternalUrl(url: string, profileId?: string): Promise<void> {
  await invoke('open_external_url', { url, profileId });
}

export function listChromeProfiles() {
  return invoke<ChromeProfile[]>('list_chrome_profiles');
}

export function openAccountUrl(url: string, profileId?: string) {
  return invoke<void>('open_account_url', { url, profileId });
}
