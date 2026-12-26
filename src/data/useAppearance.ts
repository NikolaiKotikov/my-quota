import { useEffect, useState } from 'react';
import { readStoredUsageDisplayMode, storeUsageDisplayMode } from './usageDisplay';

export type ThemeMode = 'system' | 'dark' | 'light';
export const THEME_MODES: ThemeMode[] = ['system', 'dark', 'light'];
const THEME_MODE_KEY = 'quota.themeMode';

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
  const [usageDisplayMode, setUsageDisplayMode] = useState(readStoredUsageDisplayMode);

  useEffect(clearRetiredPreferences, []);

  useEffect(() => {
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

  return { themeMode, setThemeMode, usageDisplayMode, setUsageDisplayMode };
}

export type Appearance = ReturnType<typeof useAppearance>;
