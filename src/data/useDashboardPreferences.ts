import { useEffect, useState } from 'react';
import { PROVIDER_KEYS, type ProviderKey } from './providers';
import type { Providers } from './useProviders';

const PROVIDER_ORDER_KEY = 'quota.providerOrder';
const HIDDEN_PROVIDERS_KEY = 'quota.hiddenProviders';
const COLLAPSED_PROVIDERS_KEY = 'quota.collapsedProviders';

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

function useProviderSet(storageKey: string) {
  const [keys, setKeys] = useState(() => readProviderKeys(storageKey));

  useEffect(() => {
    storeProviderKeys(storageKey, keys);
  }, [storageKey, keys]);

  function toggle(provider: ProviderKey) {
    setKeys((prev) => {
      const next = new Set(prev);
      if (next.has(provider)) next.delete(provider);
      else next.add(provider);
      return next;
    });
  }

  return [keys, toggle] as const;
}

export function useCollapsedProviders() {
  return useProviderSet(COLLAPSED_PROVIDERS_KEY);
}

export function useDashboardPreferences(providers: Providers) {
  const [providerOrder, setProviderOrder] = useState(readStoredProviderOrder);
  const [hiddenProviders, toggleHiddenProvider] = useProviderSet(HIDDEN_PROVIDERS_KEY);
  const connectedProviderOrder = providerOrder.filter((key) => providers[key].accounts.length > 0);

  useEffect(() => {
    storeProviderKeys(PROVIDER_ORDER_KEY, providerOrder);
  }, [providerOrder]);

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

  return { providerOrder, connectedProviderOrder, hiddenProviders, moveProvider, toggleHiddenProvider };
}

export type DashboardPreferences = ReturnType<typeof useDashboardPreferences>;
