import { invoke } from '@tauri-apps/api/core';
import { emit, listen } from '@tauri-apps/api/event';
import { useEffect, useLayoutEffect, useReducer, useState } from 'react';
import { readStoredUsageDisplayMode, storeUsageDisplayMode } from './usageDisplay';

export type ThemeMode = 'system' | 'dark' | 'light';
export const THEME_MODES: ThemeMode[] = ['system', 'dark', 'light'];
export const MIN_WINDOW_OPACITY = 30;
export const MAX_WINDOW_OPACITY = 100;
export const DEFAULT_WINDOW_OPACITY = MAX_WINDOW_OPACITY;
const THEME_MODE_KEY = 'quota.themeMode';
const WINDOW_OPACITY_KEY = 'quota.windowOpacity';

function readStoredWindowOpacity() {
  try {
    const stored = window.localStorage.getItem(WINDOW_OPACITY_KEY);
    const value = Number(stored);
    if (String(value) === stored && Number.isInteger(value) &&
        value >= MIN_WINDOW_OPACITY && value <= MAX_WINDOW_OPACITY) {
      return value;
    }
  } catch {
    // Storage may be unavailable during startup.
  }
  return DEFAULT_WINDOW_OPACITY;
}

export function storeWindowOpacity(value: number) {
  try {
    window.localStorage.setItem(WINDOW_OPACITY_KEY, String(value));
  } catch {
    // Keep the preview for this session even if saving fails.
  }
}

function readStoredThemeMode(): ThemeMode {
  try {
    const stored = window.localStorage.getItem(THEME_MODE_KEY);
    return THEME_MODES.includes(stored as ThemeMode) ? (stored as ThemeMode) : 'system';
  } catch {
    return 'system';
  }
}

function storeThemeMode(value: ThemeMode) {
  try {
    window.localStorage.setItem(THEME_MODE_KEY, value);
  } catch {
    // Preference persistence is best-effort so private browsing/storage errors do not break the UI.
  }
}

function resolveThemeMode(mode: ThemeMode, prefersDark: boolean) {
  return mode === 'system' ? (prefersDark ? 'dark' : 'light') : mode;
}

function clearRetiredPreferences() {
  try {
    // Retire preferences for removed controls and layouts.
    window.localStorage.removeItem('quota.backgroundOpacity');
    window.localStorage.removeItem('quota.pinnedAccounts');
    window.localStorage.removeItem('quota.autoRefreshEnabled');
    window.localStorage.removeItem('quota.autoRefreshIntervalSeconds');
    window.localStorage.removeItem('quota.dashboardViewMode');
    window.localStorage.removeItem('quota.accountPagesViewMode');
    window.localStorage.removeItem('quota.sidebarCollapsed');
    window.localStorage.removeItem('quota.notificationsEnabled');
    window.localStorage.removeItem('quota.notificationThreshold');
  } catch {
    // Storage may be unavailable during startup.
  }
}

export function useAppearance() {
  const [themeMode, setThemeMode] = useState(readStoredThemeMode);
  const [preferredOpacity, setWindowOpacity] = useState(readStoredWindowOpacity);
  const [opacitySupported, setOpacitySupported] = useState<boolean>();
  const [compositorRevision, recheckCompositor] = useReducer((revision: number) => revision + 1, 0);
  const appearanceReady = opacitySupported !== undefined;
  const windowOpacity = opacitySupported ? preferredOpacity : MAX_WINDOW_OPACITY;
  const [usageDisplayMode, setUsageDisplayMode] = useState(readStoredUsageDisplayMode);

  useEffect(clearRetiredPreferences, []);

  useEffect(() => {
    const stop = listen('window-compositing-changed', () => recheckCompositor()).catch(() => undefined);
    return () => { void stop.then((unlisten) => unlisten?.()); };
  }, []);

  // Apply the saved value before showing the window, and retry it if the X11 compositor changes.
  useEffect(() => {
    let active = true;
    void invoke<boolean>('set_window_opacity', { percent: preferredOpacity })
      .catch(() => false)
      .then((supported) => {
        if (active) setOpacitySupported(supported);
      });
    return () => { active = false; };
  }, [preferredOpacity, compositorRevision]);

  useLayoutEffect(() => {
    storeThemeMode(themeMode);

    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const applyTheme = () => {
      document.documentElement.dataset.theme = resolveThemeMode(themeMode, media.matches);
    };

    applyTheme();

    if (themeMode !== 'system') return undefined;

    media.addEventListener('change', applyTheme);
    return () => media.removeEventListener('change', applyTheme);
  }, [themeMode]);

  useEffect(() => {
    if (!appearanceReady) return;
    const background = window.getComputedStyle(document.documentElement).backgroundColor;
    void emit('appearance-ready', background).catch((error) => console.error('Could not show Quota:', error));
    // WebKitGTK starts animation frames only once the hidden window is shown.
    const frame = window.requestAnimationFrame(() => {
      void emit('first-frame').catch((error) => console.error('Could not clear the startup background:', error));
    });
    return () => window.cancelAnimationFrame(frame);
  }, [appearanceReady]);

  useEffect(() => {
    // WebKitGTK can emit a motion change without reapplying the CSS media query.
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const style = document.documentElement.style;
    const update = () => style.setProperty('--account-spinner-name', motion.matches ? 'none' : 'spin');
    motion.addEventListener('change', update);
    return () => {
      motion.removeEventListener('change', update);
      style.removeProperty('--account-spinner-name');
    };
  }, []);

  useEffect(() => {
    storeUsageDisplayMode(usageDisplayMode);
  }, [usageDisplayMode]);

  return {
    themeMode, setThemeMode,
    windowOpacity, setWindowOpacity, opacitySupported,
    usageDisplayMode, setUsageDisplayMode,
  };
}

export type Appearance = ReturnType<typeof useAppearance>;
