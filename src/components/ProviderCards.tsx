import type { ReactNode } from 'react';
import type { QuotaAccount } from '../data/accountRefresh';
import type { useProviderAccounts } from '../data/useProviderAccounts';
import type { Provider } from '../data/useProviders';
import type { useBrowserLinks } from './BrowserSettingsDialog';
import { CodexUsageCard } from './CodexUsageCard';
import { CursorUsageCard } from './CursorUsageCard';
import type { UsageCardActions } from './UsageCardHeader';

export type BrowserActionsForAccount = ReturnType<typeof useBrowserLinks>['actions'];

interface ProviderCardsProps {
  provider: Provider;
  browserActions: BrowserActionsForAccount;
  dashboardMode?: boolean;
}

export function ProviderCards({ provider, browserActions, dashboardMode = false }: ProviderCardsProps) {
  function cards<T extends QuotaAccount>(
    source: ReturnType<typeof useProviderAccounts<T>>,
    render: (account: T, actions: UsageCardActions) => ReactNode,
  ) {
    const visible = source.accounts.flatMap((account) => {
      const actions = source.cardActions(account);
      if (dashboardMode && !actions.pinned) return [];
      const browser = browserActions(source.browserSettings(account));
      return [render(account, { ...actions, dashboardMode, browser })];
    });

    if (dashboardMode && !visible.length) {
      return <p className="dashboard-grid__empty">No pinned accounts</p>;
    }
    return visible;
  }

  switch (provider.key) {
    case 'codex':
      return cards(provider, (account, actions) => (
        <CodexUsageCard
          key={account.id}
          account={account}
          {...actions}
          onReauthenticate={() => provider.connection.start(account)}
        />
      ));
    case 'cursor':
      return cards(provider, (account, actions) => (
        <CursorUsageCard key={account.id} account={account} {...actions} />
      ));
  }
}
