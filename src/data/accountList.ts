import { invoke } from '@tauri-apps/api/core';

export interface AccountList<T> {
  accounts: T[];
  unreadableCount: number;
}

export type AccountStatus = 'loading' | 'ready' | 'partial';

export async function invokeAccountList<T>(command: string): Promise<AccountList<T>> {
  // A running desktop host can still return the original array during a webview reload.
  const result = await invoke<AccountList<T> | T[]>(command);
  return Array.isArray(result) ? { accounts: result, unreadableCount: 0 } : result;
}
