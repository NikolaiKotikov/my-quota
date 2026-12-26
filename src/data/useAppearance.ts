import { invoke } from '@tauri-apps/api/core';
import { emit, listen } from '@tauri-apps/api/event';
import { useEffect, useLayoutEffect, useState } from 'react';
import { readStoredUsageDisplayMode, storeUsageDisplayMode } from './usageDisplay';

export type ThemeMode = 'system' | 'dark' | 'light';
export const THEME_MODES: ThemeMode[] = ['system', 'dark', 'light'];
export const MIN_BACKGROUND_OPACITY = 70;
export const MAX_BACKGROUND_OPACITY = 100;
export const DEFAULT_BACKGROUND_OPACITY = MAX_BACKGROUND_OPACITY;
const THEME_MODE_KEY = 'quota.themeMode';
const BACKGROUND_OPACITY_KEY = 'quota.backgroundOpacity';

function readStoredBackgroundOpacity() {
  try {
    const stored = window.localStorage.getItem(BACKGROUND_OPACITY_KEY);
    const value = Number(stored);
    if (String(value) === stored && Number.isInteger(value) &&
        value >= MIN_BACKGROUND_OPACITY && value <= MAX_BACKGROUND_OPACITY) {
      return value;
    }
  } catch {
    // Storage may be unavailable during startup.
  }
  return DEFAULT_BACKGROUND_OPACITY;
}

export function storeBackgroundOpacity(value: number) {
  try {
    window.localStorage.setItem(BACKGROUND_OPACITY_KEY, String(value));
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
  const [preferredOpacity, setBackgroundOpacity] = useState(readStoredBackgroundOpacity);
  const [opacitySupported, setOpacitySupported] = useState<boolean>();
  const appearanceReady = opacitySupported !== undefined;
  const backgroundOpacity = opacitySupported ? preferredOpacity : MAX_BACKGROUND_OPACITY;
  const [usageDisplayMode, setUsageDisplayMode] = useState(readStoredUsageDisplayMode);

  useEffect(clearRetiredPreferences, []);

  useEffect(() => {
    let active = true;
    const stop = listen<boolean>('background-opacity-support-changed', ({ payload }) => {
      if (active) setOpacitySupported(payload);
    }).catch(() => undefined);
    // Only a known unsupported X11 backend should disable the control.
    void invoke<boolean>('supports_background_opacity').catch(() => true).then((supported) => {
      if (active) setOpacitySupported((current) => current ?? supported);
    });
    return () => {
      active = false;
      void stop.then((unlisten) => unlisten?.());
    };
  }, []);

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

  useLayoutEffect(() => {
    document.documentElement.style.setProperty('--background-opacity', String(backgroundOpacity / 100));
  }, [backgroundOpacity]);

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
    backgroundOpacity, setBackgroundOpacity, opacitySupported,
    usageDisplayMode, setUsageDisplayMode,
  };
}

export type Appearance = ReturnType<typeof useAppearance>;
