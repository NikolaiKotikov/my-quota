import { useState } from 'react';
import type { useBrowserLinks } from '../components/BrowserSettingsDialog';
import type { QuotaAccount } from './accountRefresh';
import { openExternalUrl } from './externalOpen';
import type { useNavigation } from './useNavigation';
import type { useProviderAccounts } from './useProviderAccounts';

interface Login {
  loginId: string;
  authUrl: string;
  reconnect?: QuotaAccount & { email: string };
}

interface ConnectionApi<T> {
  start: (expectedAccountId?: string) => Promise<Login>;
  complete: (loginId: string) => Promise<T>;
  cancel: (loginId: string) => Promise<void>;
  importLocal: () => Promise<T>;
  refreshAfterLogin?: boolean;
}

// Each provider keeps its own pending login while the user moves between pages.
export function useConnection<T extends QuotaAccount>(
  provider: ReturnType<typeof useProviderAccounts<T>>,
  api: ConnectionApi<T>,
  navigation: ReturnType<typeof useNavigation>,
  openAuth: ReturnType<typeof useBrowserLinks>['openAuth'],
) {
  const { key } = provider;
  const [login, setLogin] = useState<Login | null>(null);

  function fail(message: string) {
    provider.setError(message);
    navigation.showError(key);
  }

  async function run<R>(action: () => Promise<R>) {
    provider.setBusy(true);
    try {
      const result = await action();
      provider.setError(null);
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message === 'REAUTH_ACCOUNT_MISMATCH') {
        // The authorization code has already been consumed.
        setLogin(null);
        fail('You signed in with a different account. Please sign in with the account you are trying to reconnect.');
      } else {
        fail(message);
      }
    } finally {
      provider.setBusy(false);
    }
  }

  function connected(account: T) {
    provider.setAccounts((accounts) => [account, ...accounts.filter((item) => item.id !== account.id)]);
    navigation.accountConnected(key);
  }

  function start(reconnect?: Login['reconnect']) {
    return run(async () => {
      setLogin({ ...await api.start(reconnect?.id), reconnect });
      navigation.showIntegration(key, 'auth');
    });
  }

  async function open() {
    if (!login?.authUrl) return;
    provider.setError(null);
    const { reconnect, authUrl } = login;
    try {
      const settings = reconnect && provider.browserSettings(reconnect);
      if (settings?.link?.browser === 'chrome' && reconnect) {
        await openAuth(settings, reconnect.email, authUrl);
      } else {
        await openExternalUrl(authUrl);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      fail(`Could not open the link automatically. Copy it into your browser instead. ${message}`);
    }
  }

  async function complete() {
    if (!login) return;
    const account = await run(async () => {
      const result = await api.complete(login.loginId);
      connected(result);
      setLogin(null);
      return result;
    });
    // The per-account refresh guard must be released before starting this request.
    if (account && api.refreshAfterLogin) void provider.refreshOne(account);
  }

  function cancel() {
    if (!login) return;
    return run(async () => {
      await api.cancel(login.loginId);
      setLogin(null);
      navigation.showIntegration(key, 'row');
    });
  }

  return {
    login, start, open, complete, cancel,
    importLocal: () => run(async () => connected(await api.importLocal())),
  };
}
