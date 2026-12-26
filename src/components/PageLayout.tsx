import { clsx } from 'clsx';
import { Grid2X2, Plus, RefreshCcw, Settings, type LucideIcon } from 'lucide-react';
import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import type { HeaderRefresh } from '../data/useHeaderRefresh';
import { AccountLoadWarning, type ProviderLoadState } from './AccountLoading';

interface HeaderButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  icon: LucideIcon;
  refreshing?: boolean;
}

export function HeaderButton({ label, icon: Icon, className, refreshing, ...props }: HeaderButtonProps) {
  return (
    <button
      type="button"
      className={clsx('header-button', className)}
      aria-label={label}
      aria-busy={refreshing}
      {...props}
    >
      <Icon size={17} className={refreshing ? 'account-spinner' : undefined} aria-hidden="true" />
    </button>
  );
}

interface PageLayoutProps {
  title: string;
  onDashboard?: () => void;
  onSettings?: () => void;
  refresh?: HeaderRefresh;
  onOpenIntegrations?: () => void;
  contentClassName?: string;
  contentRef?: Ref<HTMLDivElement>;
  children: ReactNode;
}

export function PageLayout({
  title, onDashboard, onSettings, refresh, onOpenIntegrations,
  contentClassName, contentRef, children,
}: PageLayoutProps) {
  return (
    <>
      <header className="page-header">
        <h1>{title}</h1>
        {refresh && <HeaderButton label="Refresh all accounts" icon={RefreshCcw} {...refresh} />}
        {onOpenIntegrations && (
          <HeaderButton label="Add account" icon={Plus} className="button-primary" onClick={onOpenIntegrations} />
        )}
        {onSettings && <HeaderButton label="Settings" icon={Settings} onClick={onSettings} />}
        {onDashboard && <HeaderButton label="Dashboard" icon={Grid2X2} onClick={onDashboard} />}
      </header>
      <div ref={contentRef} className={clsx('page-stack', contentClassName)} role="region" aria-label={title} tabIndex={0}>
        {children}
      </div>
    </>
  );
}

interface AccountsPageLayoutProps {
  provider: string;
  providerKey: string;
  loadState: ProviderLoadState;
  accountCount: number;
  refresh: HeaderRefresh;
  error: string | null;
  onDashboard: () => void;
  onSettings: () => void;
  onOpenIntegrations: () => void;
  children: ReactNode;
}

export function AccountsPageLayout({
  provider,
  providerKey,
  loadState,
  accountCount,
  refresh,
  error,
  onDashboard,
  onSettings,
  onOpenIntegrations,
  children,
}: AccountsPageLayoutProps) {
  return (
    <PageLayout
      title={`${provider} Accounts`}
      onDashboard={onDashboard}
      onSettings={onSettings}
      refresh={refresh}
      onOpenIntegrations={onOpenIntegrations}
    >
      {loadState.loadError && <AccountLoadWarning failures={[{ name: provider, provider: loadState }]} />}
      {error ? <p data-error={providerKey} role="alert" className="account-panel__error">{error}</p> : null}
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
