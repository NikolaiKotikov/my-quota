import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

interface Size {
  width: number;
  height: number;
}

interface Limits {
  minimum: Size;
  maximum: Size;
  canUseCurrentSize: boolean;
}

export interface StartupWindowSize {
  size: Size;
  defaultSize: Size;
  limits: Limits;
}

export type SizeChange = { width: number } | { height: number } | 'current' | 'reset';

export function getStartupWindowSize(): Promise<StartupWindowSize> {
  return invoke('get_startup_window_size');
}

export function setStartupWindowSize(change: SizeChange): Promise<Size> {
  return invoke('set_startup_window_size', { change });
}

export function listenForWindowLimits(handler: (limits: Limits) => void) {
  return listen<Limits>('startup-window-limits-changed', ({ payload }) => handler(payload));
}
