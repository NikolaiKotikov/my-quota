import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Eye,
  EyeOff,
  ExternalLink,
  Grid2X2,
  LoaderCircle,
  Palette,
  Plus,
  RefreshCcw,
  Users,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode, Ref } from 'react';
import { AccountLoadWarning, useStartupSpinner, type AccountLoadFailure, type ProviderLoadState } from './components/AccountLoading';
import { useBrowserLinks } from './components/BrowserSettingsDialog';
import { AccountsPageLayout, HeaderButton, PageLayout } from './components/PageLayout';
import { ReauthenticationAlert } from './components/ReauthenticationAlert';
import { StartupWindowSizeControl } from './components/StartupWindowSizeControl';
import { UsageCardHeader, type UsageCardActions } from './components/UsageCardHeader';
import { UsageDisplayControl } from './components/UsageDisplayControl';
import { UsageDisplayContext, UsageMetric } from './components/UsageMetric';
import { readStoredUsageDisplayMode, storeUsageDisplayMode, type UsageDisplayMode } from './data/usageDisplay';
import {
  cancelCodexOAuthLogin,
  completeCodexOAuthLogin,
  deleteCodexAccount,
  importCodexFromLocal,
  listCodexAccounts,
  refreshCodexAccount,
  startCodexOAuthLogin,
  type CodexAccountSummary,
} from './data/codex';
import { getCodexWindows } from './data/codexQuota';
import {
  cancelCursorOAuthLogin,
  completeCursorOAuthLogin,
  deleteCursorAccount,
  getCursorPlanBadge,
  importCursorFromLocal,
  listCursorAccounts,
  refreshCursorAccount,
  startCursorOAuthLogin,
  type CursorAccountSummary,
} from './data/cursor';
import type { AccountStatus } from './data/accountList';
import type { QuotaAccount } from './data/accountRefresh';
import { useHeaderRefresh, type HeaderRefresh } from './data/useHeaderRefresh';
import { useNavigation } from './data/useNavigation';
import { useRefreshSchedule } from './data/useRefreshSchedule';
import { useProviderAccounts } from './data/useProviderAccounts';
import { listenForTrayRefresh, updateTrayMenu } from './data/tray';
import { buildTrayUsageRows } from './data/trayRows';
import { PROVIDERS, PROVIDER_KEYS, type ProviderKey } from './data/providers';
import { useConnection } from './data/useConnection';

type ThemeMode = 'system' | 'dark' | 'light';

const THEME_MODE_KEY = 'quota.themeMode';
const PROVIDER_ORDER_KEY = 'quota.providerOrder';
const HIDDEN_PROVIDERS_KEY = 'quota.hiddenProviders';
const COLLAPSED_PROVIDERS_KEY = 'quota.collapsedProviders';
const THEME_MODES: ThemeMode[] = ['system', 'dark', 'light'];

function readStoredThemeMode(): ThemeMode {
  try {
    const stored = window.localStorage.getItem(THEME_MODE_KEY);
    return THEME_MODES.includes(stored as ThemeMode) ? (stored as ThemeMode) : 'system';
  } catch {
    return 'system';
  }
}

function storeThemeMode(value: ThemeMode) {
  try {
    window.localStorage.setItem(THEME_MODE_KEY, value);
  } catch {
    // Preference persistence is best-effort so private browsing/storage errors do not break the UI.
  }
}

function resolveThemeMode(mode: ThemeMode, prefersDark: boolean) {
  return mode === 'system' ? (prefersDark ? 'dark' : 'light') : mode;
}

function readProviderKeys(storageKey: string): Set<ProviderKey> {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(storageKey) ?? '[]');
    if (Array.isArray(stored)) {
      return new Set(stored.filter((key): key is ProviderKey => PROVIDER_KEYS.includes(key)));
    }
  } catch {
    // Use defaults if the saved preferences cannot be read.
  }
  return new Set();
}

function readStoredProviderOrder() {
  const order = readProviderKeys(PROVIDER_ORDER_KEY);
  for (const key of PROVIDER_KEYS) order.add(key);
  return [...order];
}

function storeProviderKeys(storageKey: string, value: Iterable<ProviderKey>) {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify([...value]));
  } catch {
    // Preferences can still be changed for the current session.
  }
}

export function App() {
  const browserLinks = useBrowserLinks();
  const navigation = useNavigation();
  const { view, shellRef, dashboardRef, openDashboard, openSettings, openAccounts, openIntegrations, showIntegration } = navigation;
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => readStoredThemeMode());
  const [usageDisplayMode, setUsageDisplayMode] = useState<UsageDisplayMode>(() => readStoredUsageDisplayMode());
  const [providerOrder, setProviderOrder] = useState(readStoredProviderOrder);
  const [hiddenProviders, setHiddenProviders] = useState<Set<ProviderKey>>(() => readProviderKeys(HIDDEN_PROVIDERS_KEY));
  const codex = useProviderAccounts('codex', listCodexAccounts, refreshCodexAccount, deleteCodexAccount);
  const cursor = useProviderAccounts('cursor', listCursorAccounts, refreshCursorAccount, deleteCursorAccount);
  const codexConnection = useConnection(codex, {
    start: startCodexOAuthLogin, complete: completeCodexOAuthLogin, cancel: cancelCodexOAuthLogin,
    importLocal: importCodexFromLocal, refreshAfterLogin: true,
  }, navigation, browserLinks.openAuth);
  const cursorConnection = useConnection(cursor, {
    start: startCursorOAuthLogin, complete: completeCursorOAuthLogin, cancel: cancelCursorOAuthLogin,
    importLocal: importCursorFromLocal,
  }, navigation, browserLinks.openAuth);
  const [trayRefreshing, setTrayRefreshing] = useState(false);
  const trayRefreshRunningRef = useRef(false);
  const trayRefreshRef = useRef<() => Promise<void>>(async () => {});

  const providers = { codex, cursor };
  const providerList = Object.values(providers);
  const connectedProviderOrder = providerOrder.filter((key) => providers[key].accounts.length > 0);
  const refreshable = providerList.filter((provider) => !provider.refreshDisabled);
  const loading = providerList.some((provider) => provider.loading);
  const failures = PROVIDER_KEYS.filter((key) => providers[key].loadError !== null)
    .map((key) => ({ name: PROVIDERS[key].name, provider: providers[key] }));
  const accountStatus: AccountStatus = loading ? 'loading' : failures.length ? 'partial' : 'ready';
  const trayUsageRows = useMemo(() => buildTrayUsageRows(
    { codex: codex.accounts, cursor: cursor.accounts }, providerOrder, usageDisplayMode,
  ), [codex.accounts, cursor.accounts, providerOrder, usageDisplayMode]);

  useEffect(() => {
    try {
      // Retire preferences for removed controls and layouts.
      window.localStorage.removeItem('quota.pinnedAccounts');
      window.localStorage.removeItem('quota.autoRefreshEnabled');
      window.localStorage.removeItem('quota.autoRefreshIntervalSeconds');
      window.localStorage.removeItem('quota.dashboardViewMode');
      window.localStorage.removeItem('quota.accountPagesViewMode');
      window.localStorage.removeItem('quota.sidebarCollapsed');
      window.localStorage.removeItem('quota.notificationsEnabled');
      window.localStorage.removeItem('quota.notificationThreshold');
    } catch {
      // Storage may be unavailable during startup.
    }
  }, []);

  useEffect(() => {
    storeProviderKeys(PROVIDER_ORDER_KEY, providerOrder);
  }, [providerOrder]);

  useEffect(() => {
    storeProviderKeys(HIDDEN_PROVIDERS_KEY, hiddenProviders);
  }, [hiddenProviders]);

  useEffect(() => {
    storeThemeMode(themeMode);

    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const applyTheme = () => {
      document.documentElement.dataset.theme = resolveThemeMode(themeMode, media.matches);
    };

    applyTheme();

    if (themeMode !== 'system') return undefined;

    media.addEventListener('change', applyTheme);
    return () => media.removeEventListener('change', applyTheme);
  }, [themeMode]);

  useEffect(() => {
    // WebKitGTK can emit a motion change without reapplying the CSS media query.
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const style = document.documentElement.style;
    const update = () => style.setProperty('--account-spinner-name', motion.matches ? 'none' : 'spin');
    motion.addEventListener('change', update);
    return () => {
      motion.removeEventListener('change', update);
      style.removeProperty('--account-spinner-name');
    };
  }, []);

  useEffect(() => {
    storeUsageDisplayMode(usageDisplayMode);
  }, [usageDisplayMode]);

  useRefreshSchedule(loading, providerList);

  async function refreshAllAccounts() {
    await Promise.all(refreshable.map((provider) => provider.refreshAll()));
  }

  const dashboardRefresh = useHeaderRefresh(refreshAllAccounts, refreshable.length === 0);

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

  function moveProvider(provider: ProviderKey, direction: -1 | 1) {
    const index = connectedProviderOrder.indexOf(provider);
    const neighbor = connectedProviderOrder[index + direction];
    if (index < 0 || !neighbor) return;

    // Swap the two connected providers in place so disconnected ones keep their positions.
    setProviderOrder((order) => order.map((key) => {
      if (key === provider) return neighbor;
      if (key === neighbor) return provider;
      return key;
    }));
  }

  function toggleHiddenProvider(provider: ProviderKey) {
    setHiddenProviders((prev) => {
      const next = new Set(prev);
      if (next.has(provider)) next.delete(provider);
      else next.add(provider);
      return next;
    });
  }

  // Both screens use the same card, settings and per-account request guards.
  function renderCards(key: ProviderKey, dashboardMode: boolean) {
    function cards<T extends QuotaAccount>(
      provider: ReturnType<typeof useProviderAccounts<T>>,
      render: (account: T, actions: UsageCardActions) => ReactNode,
    ) {
      return provider.accounts.flatMap((account) => {
        const actions = provider.cardActions(account);
        if (dashboardMode && !actions.pinned) return [];
        const browser = browserLinks.actions(provider.browserSettings(account));
        return [render(account, { ...actions, dashboardMode, browser })];
      });
    }

    switch (key) {
      case 'codex':
        return cards(codex, (account, actions) => (
          <CodexUsageCard key={account.id} account={account} {...actions} onReauthenticate={() => codexConnection.start(account)} />
        ));
      case 'cursor':
        return cards(cursor, (account, actions) => <CursorUsageCard key={account.id} account={account} {...actions} />);
    }
  }

  return (
    <UsageDisplayContext.Provider value={usageDisplayMode}>
      <main ref={shellRef} className="app-shell">
        {view === 'dashboard' ? (
          <DashboardView
            loading={loading}
            failures={failures}
            refresh={dashboardRefresh}
            providerOrder={connectedProviderOrder}
            hiddenProviders={hiddenProviders}
            providers={providers}
            renderCards={(key) => renderCards(key, true)}
            onOpenIntegrations={openIntegrations}
            onOpenAccounts={openAccounts}
            onSettings={openSettings}
            contentRef={dashboardRef}
          />
        ) : view === 'settings' ? (
          <SettingsView
            onDashboard={openDashboard}
            loading={loading}
            themeMode={themeMode}
            usageDisplayMode={usageDisplayMode}
            providerOrder={connectedProviderOrder}
            hiddenProviders={hiddenProviders}
            onThemeModeChange={setThemeMode}
            onUsageDisplayModeChange={setUsageDisplayMode}
            onMoveProvider={moveProvider}
            onToggleHiddenProvider={toggleHiddenProvider}
          />
        ) : view !== 'integrations' ? (
          <ProviderAccountsView
            providerKey={view}
            provider={providers[view]}
            onDashboard={openDashboard}
            onSettings={openSettings}
            onOpenIntegrations={() => showIntegration(view, 'row')}
          >
            {renderCards(view, false)}
          </ProviderAccountsView>
        ) : (
          <IntegrationsView
            onDashboard={openDashboard}
            onSettings={openSettings}
            loading={loading}
            failures={failures}
            providers={providers}
            connections={{ codex: codexConnection, cursor: cursorConnection }}
          />
        )}
      </main>
      {browserLinks.dialog}
    </UsageDisplayContext.Provider>
  );
}

interface SettingsViewProps {
  onDashboard: () => void;
  loading: boolean;
  themeMode: ThemeMode;
  usageDisplayMode: UsageDisplayMode;
  providerOrder: ProviderKey[];
  hiddenProviders: Set<ProviderKey>;
  onThemeModeChange: (mode: ThemeMode) => void;
  onUsageDisplayModeChange: (mode: UsageDisplayMode) => void;
  onMoveProvider: (provider: ProviderKey, direction: -1 | 1) => void;
  onToggleHiddenProvider: (provider: ProviderKey) => void;
}

function SettingsView({
  onDashboard,
  loading,
  themeMode,
  usageDisplayMode,
  providerOrder,
  hiddenProviders,
  onThemeModeChange,
  onUsageDisplayModeChange,
  onMoveProvider,
  onToggleHiddenProvider,
}: SettingsViewProps) {
  const showDashboardOrder = !loading && providerOrder.length > 1;

  return (
    <PageLayout title="Settings" onDashboard={onDashboard}>
      <section className="settings-section" aria-labelledby="appearance-title">
        <div className="settings-section__header">
          <div className="settings-section__icon">
            <Palette size={18} />
          </div>
          <div>
            <h2 id="appearance-title">Appearance</h2>
            <p>
              {showDashboardOrder
                ? 'Customize the theme, usage display, startup window size, and dashboard order.'
                : 'Customize the theme, usage display, and startup window size.'}
            </p>
          </div>
        </div>

        <div className="settings-list">
          <SettingsControlRow label="Theme">
            <ThemeModeControl
              value={themeMode}
              onChange={onThemeModeChange}
            />
          </SettingsControlRow>
          <SettingsControlRow label="Show usage as">
            <UsageDisplayControl
              value={usageDisplayMode}
              onChange={onUsageDisplayModeChange}
            />
          </SettingsControlRow>
          <SettingsControlRow label="Startup window size">
            <StartupWindowSizeControl />
          </SettingsControlRow>
          {showDashboardOrder && (
            <>
              <SettingsControlRow label="Dashboard order">
                <ProviderOrderControl
                  providerOrder={providerOrder}
                  hiddenProviders={hiddenProviders}
                  onMoveProvider={onMoveProvider}
                  onToggleHiddenProvider={onToggleHiddenProvider}
                />
              </SettingsControlRow>
              <div className="settings-hint">
                Accounts are pinned by default. Use View all accounts to unpin an account and pause auto refresh.
              </div>
            </>
          )}
        </div>
      </section>
    </PageLayout>
  );
}

interface SettingsControlRowProps {
  label: string;
  children: ReactNode;
}

function SettingsControlRow({ label, children }: SettingsControlRowProps) {
  return (
    <div className="settings-row">
      <span>{label}</span>
      {children}
    </div>
  );
}

interface ThemeModeControlProps {
  value: ThemeMode;
  onChange: (mode: ThemeMode) => void;
}

function ThemeModeControl({ value, onChange }: ThemeModeControlProps) {
  return (
    <div className="segmented-control" role="group" aria-label="Theme">
      {THEME_MODES.map((mode) => (
        <button
          key={mode}
          type="button"
          className={mode === value ? 'segmented-control__item segmented-control__item--active' : 'segmented-control__item'}
          onClick={() => onChange(mode)}
          aria-pressed={mode === value}
        >
          {formatThemeMode(mode)}
        </button>
      ))}
    </div>
  );
}

function formatThemeMode(mode: ThemeMode) {
  return mode[0].toUpperCase() + mode.slice(1);
}

interface ProviderOrderControlProps {
  providerOrder: ProviderKey[];
  hiddenProviders: Set<ProviderKey>;
  onMoveProvider: (provider: ProviderKey, direction: -1 | 1) => void;
  onToggleHiddenProvider: (provider: ProviderKey) => void;
}

function ProviderOrderControl({ providerOrder, hiddenProviders, onMoveProvider, onToggleHiddenProvider }: ProviderOrderControlProps) {
  return (
    <div className="provider-order-list">
      {providerOrder.map((providerKey, index) => {
        const provider = PROVIDERS[providerKey];
        const hidden = hiddenProviders.has(providerKey);

        return (
          <div className={`provider-order-row${hidden ? ' provider-order-row--hidden' : ''}`} key={providerKey}>
            <div className="provider-order-row__label">
              <BrandIcon src={provider.iconPath} alt="" size="small" />
              <strong>{provider.name}</strong>
            </div>
            <div className="provider-order-row__actions">
              <button
                type="button"
                className={hidden ? 'provider-order-row__visibility provider-order-row__visibility--hidden' : 'provider-order-row__visibility'}
                onClick={() => onToggleHiddenProvider(providerKey)}
                aria-label={hidden ? `Show ${provider.name} on dashboard` : `Hide ${provider.name} from dashboard`}
              >
                {hidden ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
              <button
                type="button"
                onClick={() => onMoveProvider(providerKey, -1)}
                disabled={index === 0}
                aria-label={`Move ${provider.name} up`}
              >
                <ArrowUp size={14} />
              </button>
              <button
                type="button"
                onClick={() => onMoveProvider(providerKey, 1)}
                disabled={index === providerOrder.length - 1}
                aria-label={`Move ${provider.name} down`}
              >
                <ArrowDown size={14} />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

interface ProviderSectionProps {
  provider: ProviderKey;
  titleId: string;
  iconSrc: string;
  title: string;
  order: number;
  collapsed: boolean;
  refresh: HeaderRefresh;
  onToggleCollapsed: () => void;
  onViewAllAccounts: () => void;
  children: ReactNode;
}

function ProviderSection({
  provider,
  titleId,
  iconSrc,
  title,
  order,
  collapsed,
  refresh,
  onToggleCollapsed,
  onViewAllAccounts,
  children,
}: ProviderSectionProps) {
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
          <BrandIcon src={iconSrc} alt="" size="small" />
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

interface ProviderView extends ProviderLoadState {
  accounts: QuotaAccount[];
  sectionRefresh: HeaderRefresh;
  accountsRefresh: HeaderRefresh;
  error: string | null;
}

interface DashboardViewProps {
  contentRef: Ref<HTMLDivElement>;
  onSettings: () => void;
  loading: boolean;
  failures: AccountLoadFailure[];
  refresh: HeaderRefresh;
  providerOrder: ProviderKey[];
  hiddenProviders: Set<ProviderKey>;
  providers: Record<ProviderKey, ProviderView>;
  renderCards: (key: ProviderKey) => ReactNode[];
  onOpenIntegrations: () => void;
  onOpenAccounts: (key: ProviderKey) => void;
}

function DashboardView({
  contentRef, onSettings,
  loading, failures, refresh, providerOrder, hiddenProviders,
  providers, renderCards, onOpenIntegrations, onOpenAccounts,
}: DashboardViewProps) {
  const showSpinner = useStartupSpinner(loading);
  const waiting = loading || showSpinner;
  const [collapsedProviders, setCollapsedProviders] = useState<Set<ProviderKey>>(() => readProviderKeys(COLLAPSED_PROVIDERS_KEY));
  const hasAccounts = providerOrder.length > 0;

  function isProviderVisible(key: ProviderKey) {
    return providerOrder.includes(key) && (providerOrder.length === 1 || !hiddenProviders.has(key));
  }

  useEffect(() => {
    storeProviderKeys(COLLAPSED_PROVIDERS_KEY, collapsedProviders);
  }, [collapsedProviders]);

  function toggleCollapsedProvider(provider: ProviderKey) {
    setCollapsedProviders((prev) => {
      const next = new Set(prev);
      if (next.has(provider)) next.delete(provider);
      else next.add(provider);
      return next;
    });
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
      {PROVIDER_KEYS.map((key) => providers[key].error && (
        <p key={key} data-error={key} role="alert" className="account-panel__error">{providers[key].error}</p>
      ))}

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
          {PROVIDER_KEYS.filter(isProviderVisible).map((key) => {
            const { name, iconPath } = PROVIDERS[key];
            const provider = providers[key];
            const cards = renderCards(key);
            return (
              <ProviderSection
                key={key}
                provider={key}
                titleId={`${key}-section-title`}
                iconSrc={iconPath}
                title={name}
                order={providerOrder.indexOf(key)}
                collapsed={collapsedProviders.has(key)}
                refresh={provider.sectionRefresh}
                onToggleCollapsed={() => toggleCollapsedProvider(key)}
                onViewAllAccounts={() => onOpenAccounts(key)}
              >
                {cards.length ? cards : <p className="dashboard-grid__empty">No pinned accounts</p>}
              </ProviderSection>
            );
          })}
        </div>
      )}
    </PageLayout>
  );
}

interface ProviderAccountsViewProps {
  providerKey: ProviderKey;
  provider: ProviderView;
  onDashboard: () => void;
  onSettings: () => void;
  onOpenIntegrations: () => void;
  children: ReactNode;
}

function ProviderAccountsView({
  providerKey, provider, onDashboard, onSettings, onOpenIntegrations, children,
}: ProviderAccountsViewProps) {
  const { name, iconPath, emptyTitle, emptyDescription } = PROVIDERS[providerKey];
  return (
    <AccountsPageLayout
      providerKey={providerKey}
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
          {children}
        </section>
      )}
    </AccountsPageLayout>
  );
}

interface IntegrationsViewProps {
  onDashboard: () => void;
  onSettings: () => void;
  loading: boolean;
  failures: AccountLoadFailure[];
  providers: Record<ProviderKey, ProviderView>;
  connections: Record<ProviderKey, ReturnType<typeof useConnection>>;
}

function IntegrationsView({
  onDashboard, onSettings, loading, failures, providers, connections,
}: IntegrationsViewProps) {
  return (
    <PageLayout title="Integrations" onDashboard={onDashboard} onSettings={onSettings}>
      {!loading && <AccountLoadWarning failures={failures} />}
      {PROVIDER_KEYS.map((key) => providers[key].error && (
        <p key={key} data-error={key} role="alert" className="account-panel__error">{providers[key].error}</p>
      ))}

      {PROVIDER_KEYS.map((key) => {
        const { login, open, complete, cancel } = connections[key];
        if (!login) return null;
        const { name, signInName, signInHint } = PROVIDERS[key];
        const busy = loading || providers[key].busy;
        return (
          <div className="auth-panel" data-auth={key} key={key}>
            <div>
              <span className="auth-panel__label">{name} browser login</span>
              <strong>{login.reconnect?.email || signInName}</strong>
            </div>
            <p>{signInHint}</p>
            <div className="button-row">
              <button type="button" onClick={open} disabled={busy}>
                <ExternalLink size={15} />
                Open {signInName}
              </button>
              <button type="button" className="button-primary" onClick={complete} disabled={busy}>
                Complete connection
              </button>
              <button type="button" onClick={cancel} disabled={busy}>
                Cancel
              </button>
            </div>
          </div>
        );
      })}

      <section className="integration-list" aria-label="Available integrations">
        {PROVIDER_KEYS.map((key) => {
          const { name, iconPath, description, status } = PROVIDERS[key];
          const { accounts, loadError, busy } = providers[key];
          const { start, importLocal } = connections[key];
          const count = accounts.length;
          let summary = `${count} ${status}`;
          if (loading) summary = 'Loading…';
          else if (loadError) summary = count ? `${count} loaded` : 'Unavailable';
          return (
            <article className="integration-row" data-row={key} key={key}>
              <div className="integration-row__icon">
                <BrandIcon src={iconPath} alt="" />
              </div>
              <div className="integration-row__body">
                <div>
                  <h2>{name}</h2>
                  <span>{summary}</span>
                </div>
                <p>{description}</p>
              </div>
              <div className="button-row integration-row__actions">
                <button type="button" className="button-primary" onClick={() => start()} disabled={loading || busy}>
                  <ExternalLink size={15} />
                  Connect
                </button>
                <button type="button" onClick={importLocal} disabled={loading || busy}>
                  <Plus size={15} />
                  Import local
                </button>
              </div>
            </article>
          );
        })}
      </section>
    </PageLayout>
  );
}

interface CodexUsageCardProps extends UsageCardActions {
  account: CodexAccountSummary;
  onReauthenticate: () => void;
}

export function CodexUsageCard({ account, onReauthenticate, ...actions }: CodexUsageCardProps) {
  const windows = getCodexWindows(account.quota);
  const { availableLimitResets } = account.quota;
  const showPlaceholder = windows.length === 0 && !account.requiresReauthentication && !account.quotaQueryLastError;

  return (
    <article className="usage-card usage-card--codex">
      <UsageCardHeader
        {...actions}
        provider={PROVIDERS.codex.name}
        label={account.email}
        plan={account.authMode === 'apikey' ? null : formatCodexPlan(account.plan)}
      />

      <div className="usage-card__rows">
        {windows.map((limit) => (
          <CodexMetricRow
            key={limit.slot}
            label={limit.label}
            remaining={limit.remaining}
            resetAt={limit.resetAt}
            windowMinutes={limit.windowMinutes}
            unavailable={limit.remaining == null}
          />
        ))}
        {showPlaceholder ? <p>No usage data yet</p> : null}

        {account.requiresReauthentication ? (
          <ReauthenticationAlert
            message={account.quotaQueryLastError ?? 'Codex authorization expired. Reauthenticate to continue.'}
            busy={actions.busy}
            onReauthenticate={onReauthenticate}
          />
        ) : account.quotaQueryLastError ? (
          <p className="usage-card__error" role="alert">{account.quotaQueryLastError}</p>
        ) : null}

        {availableLimitResets != null ? (
          <div className="usage-metric--credits">
            <div className="usage-metric__line">
              <span>Available limit resets</span>
              <strong>{availableLimitResets}</strong>
            </div>
          </div>
        ) : null}
      </div>
    </article>
  );
}

interface CodexMetricRowProps {
  label: string;
  remaining?: number | null;
  resetAt?: number | null;
  windowMinutes?: number | null;
  unavailable?: boolean;
}

function CodexMetricRow({ label, remaining, resetAt, windowMinutes, unavailable }: CodexMetricRowProps) {
  const windowText = windowMinutes ? `${formatWindowMinutes(windowMinutes)} window` : 'Window unknown';
  const details = [
    windowMinutes || !unavailable ? windowText : null,
    resetAt || !unavailable ? formatResetLine(resetAt) : null,
  ].filter(Boolean).join(' · ');

  return (
    <UsageMetric
      label={label}
      usedPercent={remaining == null ? null : 100 - remaining}
      hideBar={unavailable}
      inactive={unavailable}
      value={unavailable ? '—' : undefined}
      meta={details}
    />
  );
}

interface BrandIconProps {
  src: string;
  alt: string;
  size?: 'small' | 'default' | 'large';
}

function BrandIcon({ src, alt, size = 'default' }: BrandIconProps) {
  return <img className={`brand-icon brand-icon--${size}`} src={src} alt={alt} />;
}

function formatPlan(plan?: string | null) {
  if (!plan) return null;
  const lower = plan.toLowerCase();
  if (lower.includes('individual')) return 'Pro';
  if (lower.includes('pro_plus') || lower.includes('pro+')) return 'Pro+';
  return plan.replace(/_/g, ' ');
}

function formatCodexPlan(plan?: string | null) {
  switch (plan?.trim().toLowerCase()) {
    case 'api key': return null;
    case 'prolite': return 'Pro Lite';
    case 'team': return 'Team';
    case 'plus': return 'Plus';
    case 'pro': return 'Pro';
    case 'free': return 'Free';
    default: return formatPlan(plan);
  }
}

function formatWindowMinutes(minutes: number) {
  if (minutes % 1440 === 0) return `${minutes / 1440}d`;
  if (minutes % 60 === 0) return `${minutes / 60}h`;
  return `${minutes}m`;
}

function formatResetLine(seconds?: number | null) {
  if (!seconds) return 'Reset unknown';

  const resetDate = new Date(seconds * 1000);
  if (Number.isNaN(resetDate.getTime())) return 'Reset unknown';

  const now = Date.now();
  const diffMs = resetDate.getTime() - now;
  const absolute = formatShortDate(resetDate);
  if (diffMs <= 0) return `Reset due (${absolute})`;

  const totalMinutes = Math.floor(diffMs / 60000);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  const relativeParts = [
    days > 0 ? `${days}d` : '',
    hours > 0 ? `${hours}h` : '',
    days === 0 && hours === 0 ? `${Math.max(1, minutes)}m` : '',
  ].filter(Boolean);

  return `${relativeParts.join(' ')} (${absolute})`;
}

function formatShortDate(date: Date) {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function formatCursorResetDate(seconds?: number | null) {
  if (!seconds) return 'Reset: unknown';
  const date = new Date(seconds * 1000);
  if (Number.isNaN(date.getTime())) return 'Reset: unknown';
  const pad = (value: number) => String(value).padStart(2, '0');
  const month = pad(date.getMonth() + 1);
  const day = pad(date.getDate());
  const year = date.getFullYear();
  let hours = date.getHours();
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12;
  hours = hours ? hours : 12;
  const minutes = pad(date.getMinutes());
  return `Reset: ${month}/${day}/${year} ${pad(hours)}:${minutes} ${ampm}`;
}

export interface CursorUsageCardProps extends UsageCardActions {
  account: CursorAccountSummary;
}

export function CursorUsageCard({ account, ...actions }: CursorUsageCardProps) {
  const resetText = useMemo(() => formatCursorResetDate(account.billingCycleEnd), [account.billingCycleEnd]);

  const totalPercent = account.totalPercent ?? 0;
  const autoPercent = account.autoPercent ?? 0;
  const apiPercent = account.apiPercent ?? 0;

  const onDemandText = account.onDemandEnabled
    ? `$${(account.onDemandUsed ?? 0).toFixed(2)}${account.onDemandLimit != null ? ` / $${account.onDemandLimit.toFixed(2)}` : ''}`
    : 'Disabled';

  const onDemandPercent = (account.onDemandEnabled && account.onDemandLimit && account.onDemandLimit > 0)
    ? Math.round(((account.onDemandUsed ?? 0) / account.onDemandLimit) * 100)
    : 0;

  return (
    <article className="usage-card">
      <UsageCardHeader
        {...actions}
        provider={PROVIDERS.cursor.name}
        label={account.email}
        plan={getCursorPlanBadge(account.membershipType)}
      />

      <div className="usage-card__rows">
        <UsageMetric label="Total Usage" usedPercent={totalPercent} meta={resetText} />
        <UsageMetric label="Auto + Composer" usedPercent={autoPercent} />
        <UsageMetric label="API Usage" usedPercent={apiPercent} />
        <UsageMetric
          label="On-Demand"
          usedPercent={onDemandPercent}
          value={onDemandText}
          inactive={!account.onDemandEnabled}
        />
      </div>

      {account.quotaQueryLastError ? <p className="usage-card__error">{account.quotaQueryLastError}</p> : null}
    </article>
  );
}
