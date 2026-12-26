import { ChevronDown, Grid2X2, LoaderCircle, Plus, RefreshCcw, Users } from 'lucide-react';
import type { ReactNode, Ref } from 'react';
import { AccountLoadWarning, ProviderErrors, useStartupSpinner, type AccountLoadFailure } from '../components/AccountLoading';
import { BrandIcon } from '../components/BrandIcon';
import { HeaderButton, PageLayout } from '../components/PageLayout';
import { ProviderCards, type BrowserActionsForAccount } from '../components/ProviderCards';
import { PROVIDERS, PROVIDER_KEYS, type ProviderKey } from '../data/providers';
import { useCollapsedProviders, type DashboardPreferences } from '../data/useDashboardPreferences';
import type { HeaderRefresh } from '../data/useHeaderRefresh';
import type { Providers } from '../data/useProviders';

interface DashboardViewProps {
  contentRef: Ref<HTMLDivElement>;
  onSettings: () => void;
  loading: boolean;
  failures: AccountLoadFailure[];
  refresh: HeaderRefresh;
  dashboard: Pick<DashboardPreferences, 'connectedProviderOrder' | 'hiddenProviders'>;
  providers: Providers;
  browserActions: BrowserActionsForAccount;
  onOpenIntegrations: () => void;
  onOpenAccounts: (key: ProviderKey) => void;
}

export function DashboardView({
  contentRef, onSettings, loading, failures, refresh, dashboard,
  providers, browserActions, onOpenIntegrations, onOpenAccounts,
}: DashboardViewProps) {
  const showSpinner = useStartupSpinner(loading);
  const waiting = loading || showSpinner;
  const [collapsedProviders, toggleCollapsedProvider] = useCollapsedProviders();
  const { connectedProviderOrder, hiddenProviders } = dashboard;
  const hasAccounts = connectedProviderOrder.length > 0;

  function isProviderVisible(key: ProviderKey) {
    return connectedProviderOrder.includes(key) && (connectedProviderOrder.length === 1 || !hiddenProviders.has(key));
  }

  return (
    <PageLayout
      title="Dashboard"
      contentClassName={`dashboard-view${waiting ? ' dashboard-view--loading' : ''}`}
      contentRef={contentRef}
      onSettings={onSettings}
      refresh={{ ...refresh, disabled: waiting || refresh.disabled }}
      onOpenIntegrations={onOpenIntegrations}
    >
      <ProviderErrors providers={providers} />

      {waiting && (
        <div role="status" aria-label="Loading accounts">
          {showSpinner && <LoaderCircle size={28} className="account-spinner" aria-hidden="true" />}
        </div>
      )}
      {!waiting && <AccountLoadWarning failures={failures} />}
      {!waiting && !hasAccounts && failures.length === 0 && (
        <div className="empty-state empty-state--large">
          <Grid2X2 size={26} />
          <strong>No connected accounts yet.</strong>
          <span>Connect an integration and Quota will turn this into a usage dashboard.</span>
          <button type="button" className="button-primary" onClick={onOpenIntegrations}>
            <Plus size={15} />
            Open integrations
          </button>
        </div>
      )}
      {!waiting && hasAccounts && (
        <div className="dashboard-providers">
          {PROVIDER_KEYS.filter(isProviderVisible).map((key) => (
            <ProviderSection
              key={key}
              provider={key}
              order={connectedProviderOrder.indexOf(key)}
              collapsed={collapsedProviders.has(key)}
              refresh={providers[key].sectionRefresh}
              onToggleCollapsed={() => toggleCollapsedProvider(key)}
              onViewAllAccounts={() => onOpenAccounts(key)}
            >
              <ProviderCards provider={providers[key]} browserActions={browserActions} dashboardMode />
            </ProviderSection>
          ))}
        </div>
      )}
    </PageLayout>
  );
}

interface ProviderSectionProps {
  provider: ProviderKey;
  order: number;
  collapsed: boolean;
  refresh: HeaderRefresh;
  onToggleCollapsed: () => void;
  onViewAllAccounts: () => void;
  children: ReactNode;
}

function ProviderSection({
  provider, order, collapsed, refresh, onToggleCollapsed, onViewAllAccounts, children,
}: ProviderSectionProps) {
  const { name: title, iconPath } = PROVIDERS[provider];
  const titleId = `${provider}-section-title`;
  const bodyId = `${titleId}-body`;

  return (
    <section
      className={`provider-section${collapsed ? ' provider-section--collapsed' : ''}`}
      aria-labelledby={titleId}
      data-provider={provider}
      style={{ order }}
    >
      <div className="provider-section__header">
        <h2 id={titleId}>
          <BrandIcon src={iconPath} alt="" size="small" />
          {title}
        </h2>
        <div className="provider-section__actions">
          <HeaderButton label={`Refresh ${title} accounts`} icon={RefreshCcw} {...refresh} />
          <HeaderButton label="View all accounts" icon={Users} onClick={onViewAllAccounts} />
          <HeaderButton
            label={collapsed ? `Expand ${title}` : `Collapse ${title}`}
            icon={ChevronDown}
            className="provider-section__toggle"
            onClick={onToggleCollapsed}
            aria-expanded={!collapsed}
            aria-controls={bodyId}
          />
        </div>
      </div>
      {collapsed ? null : (
        <div id={bodyId} className="dashboard-grid">
          {children}
        </div>
      )}
    </section>
  );
}
