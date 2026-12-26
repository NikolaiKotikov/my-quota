import { useState } from 'react';
import { useBrowserLinks } from './components/BrowserSettingsDialog';
import { BuildContext, useRunningBuild } from './data/builds';
import { UsageDisplayContext } from './components/UsageMetric';
import { useAppearance } from './data/useAppearance';
import { useDashboardPreferences } from './data/useDashboardPreferences';
import { useNavigation } from './data/useNavigation';
import { useProviders } from './data/useProviders';
import { useTray } from './data/useTray';
import { DashboardView } from './views/DashboardView';
import { IntegrationsView } from './views/IntegrationsView';
import { ProviderAccountsView } from './views/ProviderAccountsView';
import { SettingsView } from './views/SettingsView';
import { BuildsView } from './views/BuildsView';

export function App() {
  const navigation = useNavigation();
  const browserLinks = useBrowserLinks();
  const appearance = useAppearance();
  const build = useRunningBuild();
  const [switching, setSwitching] = useState(false);
  const providerState = useProviders(navigation, browserLinks.openAuth, switching);
  const { providers, loading, failures, dashboardRefresh } = providerState;
  const dashboard = useDashboardPreferences(providers);
  useTray(providerState, dashboard.providerOrder, appearance.usageDisplayMode);

  function renderView() {
    const { view, openDashboard, openSettings } = navigation;
    switch (view) {
      case 'builds':
        return build && (
          <BuildsView current={build} providers={providers} onSwitching={setSwitching}
            onDashboard={openDashboard} onSettings={openSettings} showLogin={navigation.showIntegration} />
        );
      case 'dashboard':
        return (
          <DashboardView
            contentRef={navigation.dashboardRef}
            loading={loading}
            failures={failures}
            refresh={dashboardRefresh}
            dashboard={dashboard}
            providers={providers}
            browserActions={browserLinks.actions}
            onOpenIntegrations={navigation.openIntegrations}
            onOpenAccounts={navigation.openAccounts}
            onSettings={openSettings}
          />
        );
      case 'settings':
        return (
          <SettingsView
            onDashboard={openDashboard}
            loading={loading}
            appearance={appearance}
            dashboard={dashboard}
          />
        );
      case 'integrations':
        return (
          <IntegrationsView
            onDashboard={openDashboard}
            onSettings={openSettings}
            loading={loading}
            failures={failures}
            providers={providers}
          />
        );
      default:
        return (
          <ProviderAccountsView
            provider={providers[view]}
            browserActions={browserLinks.actions}
            onDashboard={openDashboard}
            onSettings={openSettings}
            onOpenIntegrations={() => navigation.showIntegration(view, 'row')}
          />
        );
    }
  }

  return (
    <UsageDisplayContext.Provider value={appearance.usageDisplayMode}>
      <main ref={navigation.shellRef} className="app-shell">
        <BuildContext.Provider value={build && { build, open: navigation.openBuilds }}>
          {renderView()}
        </BuildContext.Provider>
      </main>
      {browserLinks.dialog}
    </UsageDisplayContext.Provider>
  );
}
