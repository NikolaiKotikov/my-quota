import type { useBrowserLinks } from '../components/BrowserSettingsDialog';
import {
  cancelCodexOAuthLogin,
  completeCodexOAuthLogin,
  deleteCodexAccount,
  importCodexFromLocal,
  listCodexAccounts,
  refreshCodexAccount,
  startCodexOAuthLogin,
} from './codex';
import {
  cancelCursorOAuthLogin,
  completeCursorOAuthLogin,
  deleteCursorAccount,
  importCursorFromLocal,
  listCursorAccounts,
  refreshCursorAccount,
  startCursorOAuthLogin,
} from './cursor';
import { PROVIDERS, PROVIDER_KEYS, type ProviderKey } from './providers';
import { useConnection } from './useConnection';
import { useHeaderRefresh } from './useHeaderRefresh';
import type { useNavigation } from './useNavigation';
import { useProviderAccounts } from './useProviderAccounts';
import { useRefreshSchedule } from './useRefreshSchedule';

export function useProviders(
  navigation: ReturnType<typeof useNavigation>,
  openAuth: ReturnType<typeof useBrowserLinks>['openAuth'],
  paused: boolean,
) {
  const codex = useProviderAccounts('codex', listCodexAccounts, refreshCodexAccount, deleteCodexAccount);
  const cursor = useProviderAccounts('cursor', listCursorAccounts, refreshCursorAccount, deleteCursorAccount);
  const codexConnection = useConnection(codex, {
    start: startCodexOAuthLogin, complete: completeCodexOAuthLogin, cancel: cancelCodexOAuthLogin,
    importLocal: importCodexFromLocal, refreshAfterLogin: true,
  }, navigation, openAuth);
  const cursorConnection = useConnection(cursor, {
    start: startCursorOAuthLogin, complete: completeCursorOAuthLogin, cancel: cancelCursorOAuthLogin,
    importLocal: importCursorFromLocal,
  }, navigation, openAuth);

  const providers = {
    codex: { ...codex, connection: codexConnection },
    cursor: { ...cursor, connection: cursorConnection },
  };
  const providerList = Object.values(providers);
  const refreshable = providerList.filter((provider) => !provider.refreshDisabled);
  const loading = providerList.some((provider) => provider.loading);
  const failures = PROVIDER_KEYS.filter((key) => providers[key].loadError !== null)
    .map((key) => ({ name: PROVIDERS[key].name, provider: providers[key] }));

  useRefreshSchedule(loading || paused, providerList);

  async function refreshAllAccounts() {
    if (paused) return;
    await Promise.all(refreshable.map((provider) => provider.refreshAll()));
  }

  const dashboardRefresh = useHeaderRefresh(refreshAllAccounts, refreshable.length === 0);
  return { providers, loading, failures, refreshAllAccounts, dashboardRefresh };
}

export type Providers = ReturnType<typeof useProviders>['providers'];
export type Provider = Providers[ProviderKey];
