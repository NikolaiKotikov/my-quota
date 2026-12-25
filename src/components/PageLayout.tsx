import { clsx } from 'clsx';
import { ArrowLeft, Plus, RefreshCcw } from 'lucide-react';
import type { ReactNode } from 'react';
import { AccountLoadWarning, type ProviderLoadState } from './AccountLoading';

interface PageLayoutProps {
  title: string;
  actions?: ReactNode;
  contentClassName?: string;
  children: ReactNode;
}

export function PageLayout({ title, actions, contentClassName, children }: PageLayoutProps) {
  return (
    <>
      <header className="page-header">
        <h1>{title}</h1>
        {actions && <div className="button-row">{actions}</div>}
      </header>
      <div className={clsx('page-stack', contentClassName)} role="region" aria-label={title} tabIndex={0}>
        {children}
      </div>
    </>
  );
}

interface AccountsPageLayoutProps {
  provider: string;
  loadState: ProviderLoadState;
  accountCount: number;
  busy: boolean;
  error: string | null;
  onBack: () => void;
  onRefreshAll: () => void;
  onOpenIntegrations: () => void;
  children: ReactNode;
}

export function AccountsPageLayout({
  provider,
  loadState,
  accountCount,
  busy,
  error,
  onBack,
  onRefreshAll,
  onOpenIntegrations,
  children,
}: AccountsPageLayoutProps) {
  return (
    <PageLayout
      title={`${provider} Accounts`}
      actions={
        <>
          <button type="button" onClick={onBack}>
            <ArrowLeft size={15} />
            Dashboard
          </button>
          <button type="button" onClick={onRefreshAll} disabled={busy || accountCount === 0}>
            <RefreshCcw size={15} />
            Refresh all
          </button>
          <button type="button" className="button-primary" onClick={onOpenIntegrations}>
            <Plus size={15} />
            Add account
          </button>
        </>
      }
    >
      {loadState.loadError && <AccountLoadWarning failures={[{ name: provider, provider: loadState }]} />}
      {error ? <p className="account-panel__error">{error}</p> : null}
      <section className="account-view-toolbar" aria-label={`${provider} account summary`}>
        <div>
          <span>{loadState.loadError ? 'Loaded accounts' : 'Total accounts'}</span>
          <strong>{accountCount}</strong>
        </div>
        <div>
          <span>Provider</span>
          <strong>{provider}</strong>
        </div>
      </section>
      {accountCount > 0 || !loadState.loadError ? children : null}
    </PageLayout>
  );
}
