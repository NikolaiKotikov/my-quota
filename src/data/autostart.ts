import { invoke } from '@tauri-apps/api/core';

export const AUTOSTART_MODES = ['off', 'trayOnly', 'trayAndWindow'] as const;
export type AutostartMode = typeof AUTOSTART_MODES[number];

export function getAutostartMode(): Promise<AutostartMode> {
  return invoke('get_autostart_mode');
}

export function setAutostartMode(mode: AutostartMode): Promise<void> {
  return invoke('set_autostart_mode', { mode });
}
