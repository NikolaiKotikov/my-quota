import { useEffect, useMemo, useRef, useState } from 'react';
import type { AccountStatus } from './accountList';
import type { ProviderKey } from './providers';
import { listenForTrayRefresh, updateTrayMenu } from './tray';
import { buildTrayUsageRows } from './trayRows';
import type { UsageDisplayMode } from './usageDisplay';
import type { useProviders } from './useProviders';

type TrayProviders = Pick<ReturnType<typeof useProviders>, 'providers' | 'loading' | 'failures' | 'refreshAllAccounts'>;

export function useTray(
  { providers, loading, failures, refreshAllAccounts }: TrayProviders,
  providerOrder: readonly ProviderKey[],
  usageDisplayMode: UsageDisplayMode,
) {
  const [trayRefreshing, setTrayRefreshing] = useState(false);
  const trayRefreshRunningRef = useRef(false);
  const trayRefreshRef = useRef<() => Promise<void>>(async () => {});
  const { codex, cursor } = providers;
  const accountStatus: AccountStatus = loading ? 'loading' : failures.length ? 'partial' : 'ready';
  const trayUsageRows = useMemo(() => buildTrayUsageRows(
    { codex: codex.accounts, cursor: cursor.accounts }, providerOrder, usageDisplayMode,
  ), [codex.accounts, cursor.accounts, providerOrder, usageDisplayMode]);

  useEffect(() => {
    trayRefreshRef.current = async () => {
      if (loading) return;
      await refreshAllAccounts();
    };
  });

  useEffect(() => {
    let active = true;
    let stopListening: (() => void) | undefined;

    void listenForTrayRefresh(() => {
      if (trayRefreshRunningRef.current) return;

      trayRefreshRunningRef.current = true;
      setTrayRefreshing(true);
      void trayRefreshRef.current().finally(() => {
        trayRefreshRunningRef.current = false;
        setTrayRefreshing(false);
      });
    }).then((unlisten) => {
      if (active) stopListening = unlisten;
      else unlisten();
    }).catch((error) => {
      console.error('Could not listen for tray refresh requests:', error);
    });

    return () => {
      active = false;
      stopListening?.();
    };
  }, []);

  useEffect(() => {
    // Rust initializes the tray before the webview starts. Keep that loading menu
    // until the last provider settles, independently of the Dashboard timer.
    if (loading) return;
    void updateTrayMenu({ rows: trayUsageRows, refreshing: trayRefreshing, accountStatus }).catch((error) => {
      console.error('Could not update tray usage:', error);
    });
  }, [trayUsageRows, trayRefreshing, accountStatus, loading]);
}
