import { useCallback, useEffect, useRef, useState, type SetStateAction } from 'react';
import type { AccountList } from './accountList';
import {
  DEFAULT_SETTINGS, nextRefreshAt, readAccountSettings, storeAccountSettings,
  supportsRefresh, type AccountSettings, type QuotaAccount,
} from './accountRefresh';
import type { TrayProviderKey } from './trayRows';
import { defaultAccountUrl, type AccountBrowserSettings } from './browserLink';

interface ProviderSnapshot<T> {
  accounts: T[];
  notificationAccounts?: T[];
  loadError: string | null;
  source: 'pending' | 'local' | 'refresh' | 'edit';
}

function messageOf(cause: unknown) {
  return (cause instanceof Error ? cause.message : String(cause)).trim();
}

export function useProviderAccounts<T extends QuotaAccount>(
  provider: TrayProviderKey,
  list: () => Promise<AccountList<T>>,
  refresh: (id: string) => Promise<T>,
  remove: (id: string) => Promise<void>,
) {
  const [{ accounts, loadError, source, notificationAccounts }, setSnapshot] = useState<ProviderSnapshot<T>>({
    accounts: [], loadError: null, source: 'pending',
  });
  const [settings, setSettings] = useState(() => readAccountSettings(provider));
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const exclusive = useRef(false);
  const inFlight = useRef(new Set<string>());
  const [refreshing, setRefreshing] = useState(new Set<string>());
  const startupPending = useRef(new Set<string>());
  const lastAttempt = useRef(new Map<string, number>());

  useEffect(() => storeAccountSettings(provider, settings), [provider, settings]);

  function updateSettings(id: string, patch: Partial<AccountSettings> | null) {
    setSettings((current) => {
      const next = new Map(current);
      if (patch) next.set(id, { ...DEFAULT_SETTINGS, ...current.get(id), ...patch });
      else next.delete(id);
      return next;
    });
  }

  const setBusy = useCallback((value: boolean) => {
    exclusive.current = value;
    setWorking(value);
  }, []);

  function setAccounts(update: SetStateAction<T[]>) {
    setSnapshot((previous) => {
      const accounts = typeof update === 'function' ? update(previous.accounts) : update;
      return {
        accounts,
        notificationAccounts: accounts.filter((item) => !item.quotaQueryLastError &&
          (!previous.accounts.includes(item) || previous.notificationAccounts?.includes(item))),
        loadError: previous.loadError,
        source: 'edit',
      };
    });
  }

  // Local reads and account edits must not replace a refresh in progress.
  const read = useCallback(async (action: 'initial' | 'retry' | 'manual') => {
    if (exclusive.current || inFlight.current.size) return;
    setBusy(true);
    setRetrying(action === 'retry');
    try {
      const { accounts, unreadableCount } = await list();
      setSnapshot({
        accounts,
        loadError: unreadableCount > 0
          ? `Could not read ${unreadableCount} account file${unreadableCount === 1 ? '' : 's'}.`
          : null,
        source: 'local',
      });
      return accounts;
    } catch (cause) {
      // Keep the last good data if reading the provider's index fails.
      const message = messageOf(cause) || 'Could not load saved accounts.';
      setSnapshot((previous) => ({ ...previous, loadError: message, source: 'local' }));
    } finally {
      setRetrying(false);
      setBusy(false);
    }
  }, [list, setBusy]);

  useEffect(() => {
    void read('initial');
  }, [read]);

  const busy = working || refreshing.size > 0;
  useEffect(() => {
    // Reconnecting or importing can repair one of the unreadable account files.
    if (source === 'edit' && loadError && !busy) void read('retry');
  }, [source, loadError, busy, read]);

  function canRefresh(account: T) {
    return supportsRefresh(provider, account) && (account.retryAtMs ?? 0) <= Date.now();
  }

  async function refreshOne(account: T) {
    const { id } = account;
    if (exclusive.current || inFlight.current.has(id) || !canRefresh(account)) return;
    // This guard is synchronous even when React batches several trigger events.
    startupPending.current.delete(id);
    inFlight.current.add(id);
    setRefreshing(new Set(inFlight.current));
    try {
      const result = await refresh(id);
      setSnapshot((previous) => {
        // A single refresh must not activate low-quota alerts for cached siblings.
        const fresh = previous.notificationAccounts?.filter((item) => item.id !== id) ?? [];
        if (!result.quotaQueryLastError && !result.requiresReauthentication) fresh.push(result);
        return {
          ...previous,
          accounts: previous.accounts.map((item) => item.id === id ? result : item),
          notificationAccounts: fresh,
          source: 'refresh',
        };
      });
    } catch (cause) {
      const message = messageOf(cause) || 'Refresh failed. Showing saved usage.';
      const failedAt = Date.now();
      setSnapshot((previous) => ({
        ...previous,
        accounts: previous.accounts.map((item) => item.id === id
          ? { ...item, quotaQueryLastError: message, quotaQueryLastErrorAt: failedAt } : item),
        notificationAccounts: previous.notificationAccounts?.filter((item) => item.id !== id),
      }));
    } finally {
      lastAttempt.current.set(id, Date.now());
      inFlight.current.delete(id);
      setRefreshing(new Set(inFlight.current));
    }
  }

  async function refreshAll() {
    // Check the index for new or unreadable files on an explicit bulk refresh.
    // If another card is refreshing, keep its live snapshot and skip that card.
    const current = inFlight.current.size ? accounts : await read('manual');
    if (current) await Promise.all(current.map(refreshOne));
  }

  function runDue(now: number, startup: boolean) {
    let next = Infinity;
    for (const account of accounts) {
      const { id, retryAtMs } = account;
      if (!supportsRefresh(provider, account)) continue;
      const prefs = settings.get(id) ?? DEFAULT_SETTINGS;
      if (startup) startupPending.current.add(id);
      if (prefs.unpinned || account.requiresReauthentication) startupPending.current.delete(id);

      // Wake up to re-enable manual refresh too, even if the periodic timer is off.
      if (retryAtMs && retryAtMs > now) next = Math.min(next, retryAtMs);
      if (exclusive.current || inFlight.current.has(id)) continue;
      const deadline = nextRefreshAt(account, prefs, lastAttempt.current.get(id), startupPending.current.has(id));
      if (deadline <= now) void refreshOne(account);
      else next = Math.min(next, deadline);
    }
    return next;
  }

  async function removeAccount(id: string) {
    if (exclusive.current || inFlight.current.has(id)) return;
    setBusy(true);
    try {
      await remove(id);
      setAccounts((previous) => previous.filter((item) => item.id !== id));
      lastAttempt.current.delete(id);
      startupPending.current.delete(id);
      updateSettings(id, null);
      setError(null);
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(false);
    }
  }

  function browserSettings(account: QuotaAccount): AccountBrowserSettings {
    return {
      defaultUrl: defaultAccountUrl(provider, account),
      link: settings.get(account.id)?.browserLink,
      save: (browserLink) => updateSettings(account.id, { browserLink }),
    };
  }

  function cardActions(account: T) {
    const { id } = account;
    const prefs = settings.get(id) ?? DEFAULT_SETTINGS;
    return {
      busy: working || refreshing.has(id),
      pinned: !prefs.unpinned,
      onTogglePin: () => updateSettings(id, { unpinned: !prefs.unpinned }),
      onRemove: () => void removeAccount(id),
      refresh: supportsRefresh(provider, account) ? {
        settings: prefs,
        refreshing: refreshing.has(id),
        requiresReauthentication: !!account.requiresReauthentication,
        rateLimited: !canRefresh(account),
        onChange: (patch: Partial<AccountSettings>) => updateSettings(id, patch),
        onRefresh: () => void refreshOne(account),
      } : undefined,
    };
  }

  return {
    accounts, setAccounts, busy, setBusy, error, setError,
    loading: source === 'pending',
    notificationAccounts,
    loadError, retrying,
    retry: async () => { await read('retry'); },
    refreshDisabled: working || !accounts.some((a) => canRefresh(a) && !refreshing.has(a.id)),
    refreshAll, refreshOne, runDue, cardActions, browserSettings,
  };
}
