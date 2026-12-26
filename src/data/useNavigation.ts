import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { TrayProviderKey as ProviderKey } from './trayRows';

type View = 'dashboard' | 'settings' | 'integrations' | ProviderKey;

interface ScrollTarget {
  kind: 'provider' | 'row' | 'auth' | 'error';
  provider: ProviderKey;
}

interface Page {
  view: View;
  visit: number;
  target?: ScrollTarget;
}

export function useNavigation() {
  const [{ view, visit, target }, setPage] = useState<Page>({ view: 'dashboard', visit: 0 });
  const shellRef = useRef<HTMLElement>(null);
  const dashboardScroll = useRef(0);

  // Changing the scroll target stays in the same visit. Leaving the page
  // invalidates pending redirects, even if the user returns before completion.
  function navigate(next: View, target?: ScrollTarget) {
    setPage(current => {
      if (current.visit !== visit) return current;
      return { view: next, visit: current.view === next ? visit : visit + 1, target };
    });
  }

  const dashboardRef = useCallback((panel: HTMLDivElement | null) => {
    if (!panel) return;
    panel.scrollTop = dashboardScroll.current;
    return () => { dashboardScroll.current = panel.scrollTop; };
  }, []);

  useLayoutEffect(() => {
    if (!target) return;
    const element = shellRef.current?.querySelector<HTMLElement>(`[data-${target.kind}="${target.provider}"]`);
    // A provider can be hidden in Settings. Keep the restored scroll position in that case.
    if (!element) return;
    element.scrollIntoView({ block: target.kind === 'row' ? 'center' : 'start' });
    if (target.kind !== 'row') return;
    element.classList.add('integration-row--highlighted');
    const timer = setTimeout(() => element.classList.remove('integration-row--highlighted'), 1600);
    return () => {
      clearTimeout(timer);
      element.classList.remove('integration-row--highlighted');
    };
  }, [target]);

  return {
    view, shellRef, dashboardRef,
    focusOpenCodeGo: target?.kind === 'auth' && target.provider === 'opencodeGo',
    openDashboard: () => navigate('dashboard'),
    openSettings: () => navigate('settings'),
    openAccounts: (provider: ProviderKey) => navigate(provider),
    openIntegrations: () => navigate('integrations'),
    showIntegration: (provider: ProviderKey, kind: 'row' | 'auth') => navigate('integrations', { provider, kind }),
    showError: (provider: ProviderKey) => navigate(view, { provider, kind: 'error' }),
    accountConnected: (provider: ProviderKey) => navigate('dashboard', { provider, kind: 'provider' }),
  };
}
