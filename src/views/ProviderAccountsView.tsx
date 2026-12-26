import { Plus } from 'lucide-react';
import { BrandIcon } from '../components/BrandIcon';
import { AccountsPageLayout } from '../components/PageLayout';
import { ProviderCards, type BrowserActionsForAccount } from '../components/ProviderCards';
import { PROVIDERS } from '../data/providers';
import type { Provider } from '../data/useProviders';

interface ProviderAccountsViewProps {
  provider: Provider;
  browserActions: BrowserActionsForAccount;
  onDashboard: () => void;
  onSettings: () => void;
  onOpenIntegrations: () => void;
}

export function ProviderAccountsView({
  provider, browserActions, onDashboard, onSettings, onOpenIntegrations,
}: ProviderAccountsViewProps) {
  const { name, iconPath, emptyTitle, emptyDescription } = PROVIDERS[provider.key];
  return (
    <AccountsPageLayout
      providerKey={provider.key}
      loadState={provider}
      provider={name}
      accountCount={provider.accounts.length}
      refresh={provider.accountsRefresh}
      error={provider.error}
      onDashboard={onDashboard}
      onSettings={onSettings}
      onOpenIntegrations={onOpenIntegrations}
    >
      {provider.accounts.length === 0 ? (
        <div className="empty-state empty-state--large">
          <BrandIcon src={iconPath} alt="" size="large" />
          <strong>{emptyTitle}</strong>
          <span>{emptyDescription}</span>
          <button type="button" className="button-primary" onClick={onOpenIntegrations}>
            <Plus size={15} />
            Open integrations
          </button>
        </div>
      ) : (
        <section className="accounts-grid" aria-label={`All ${name} accounts`}>
          <ProviderCards provider={provider} browserActions={browserActions} />
        </section>
      )}
    </AccountsPageLayout>
  );
}
