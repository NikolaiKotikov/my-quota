import { useCallback, useEffect, useRef, useState, type SetStateAction } from 'react';
import type { AccountList } from './accountList';

type ReadAccounts<T> = () => Promise<AccountList<T>>;

interface ProviderSnapshot<T> {
  accounts: T[];
  loadError: string | null;
  source: 'pending' | 'local' | 'refresh' | 'edit';
}

export function useProviderAccounts<T>(list: ReadAccounts<T>, refresh: ReadAccounts<T>) {
  const [{ accounts, loadError, source }, setSnapshot] = useState<ProviderSnapshot<T>>({
    accounts: [], loadError: null, source: 'pending',
  });
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setWorking] = useState(false);
  const inFlight = useRef(false);

  const setBusy = useCallback((value: boolean) => {
    inFlight.current = value;
    setWorking(value);
  }, []);

  function setAccounts(update: SetStateAction<T[]>) {
    setSnapshot((previous) => ({
      accounts: typeof update === 'function' ? update(previous.accounts) : update,
      loadError: previous.loadError,
      source: 'edit',
    }));
  }

  // Check at execution time. An automatic refresh may have been queued before
  // a retry started, and Strict Mode re-runs the initial effect during development.
  const read = useCallback(async (action: 'initial' | 'retry' | 'refresh') => {
    if (inFlight.current) return;
    setBusy(true);
    setRetrying(action === 'retry');
    try {
      const { accounts, unreadableCount } = await (action === 'refresh' ? refresh() : list());
      setSnapshot({
        accounts,
        loadError: unreadableCount > 0
          ? `Could not read ${unreadableCount} account file${unreadableCount === 1 ? '' : 's'}.`
          : null,
        source: action === 'refresh' ? 'refresh' : 'local',
      });
      if (action === 'refresh') setError(null);
    } catch (cause) {
      // Keep the last good data if reading the provider's index fails.
      const message = (cause instanceof Error ? cause.message : String(cause)).trim()
        || 'Could not load saved accounts.';
      setSnapshot((previous) => ({ ...previous, loadError: message, source: 'local' }));
    } finally {
      setRetrying(false);
      setBusy(false);
    }
  }, [list, refresh, setBusy]);

  useEffect(() => {
    void read('initial');
  }, [read]);

  useEffect(() => {
    // Reconnecting or importing can repair one of the unreadable account files.
    if (source === 'edit' && loadError && !busy) void read('retry');
  }, [source, loadError, busy, read]);

  return {
    accounts, setAccounts, busy, setBusy, error, setError,
    loading: source === 'pending',
    notificationAccounts: source === 'refresh' || source === 'edit' ? accounts : null,
    loadError, retrying,
    retry: () => read('retry'),
    refreshAll: () => read('refresh'),
  };
}
