import { AlertTriangle, LoaderCircle, RefreshCcw } from 'lucide-react';
import { useEffect, useLayoutEffect, useState } from 'react';
import { PROVIDER_KEYS, type ProviderKey } from '../data/providers';

const SPINNER_DELAY_MS = 150;
const SPINNER_MINIMUM_MS = 750;

// Only the Dashboard waits for the minimum. Other views use the actual load state.
export function useStartupSpinner(loading: boolean) {
  const [delayElapsed, setDelayElapsed] = useState(false);
  const [holding, setHolding] = useState(false);
  const visible = (loading && delayElapsed) || holding;

  useEffect(() => {
    if (!loading) return;
    const timer = setTimeout(() => setDelayElapsed(true), SPINNER_DELAY_MS);
    return () => clearTimeout(timer);
  }, [loading]);

  // A delayed timeout may fire after the data has already rendered. Only hold a
  // spinner that was actually mounted while a read was still pending.
  useLayoutEffect(() => {
    if (!visible) return;
    setHolding(true);
    const timer = setTimeout(() => setHolding(false), SPINNER_MINIMUM_MS);
    return () => clearTimeout(timer);
  }, [visible]);

  return visible;
}

export interface ProviderLoadState {
  loadError: string | null;
  busy: boolean;
  retrying: boolean;
  retry: () => Promise<void>;
}

export interface AccountLoadFailure {
  name: string;
  provider: ProviderLoadState;
}

export function ProviderErrors({ providers }: { providers: Record<ProviderKey, { error: string | null }> }) {
  return PROVIDER_KEYS.map((key) => providers[key].error && (
    <p key={key} data-error={key} role="alert" className="account-panel__error">{providers[key].error}</p>
  ));
}

export function AccountLoadWarning({ failures }: { failures: AccountLoadFailure[] }) {
  if (!failures.length) return null;
  const retrying = failures.some(({ provider }) => provider.retrying);

  return (
    <div className="account-load-warning" role="alert">
      <AlertTriangle size={18} aria-hidden="true" />
      <div>
        {failures.map(({ name, provider }) => (
          <div key={name}><strong>{name}</strong> — {provider.loadError}</div>
        ))}
      </div>
      <button
        type="button"
        disabled={failures.some(({ provider }) => provider.busy)}
        onClick={() => failures.forEach(({ provider }) => void provider.retry())}
      >
        {retrying
          ? <LoaderCircle size={15} aria-hidden="true" className="account-spinner" />
          : <RefreshCcw size={15} aria-hidden="true" />}
        {retrying ? 'Retrying…' : 'Retry'}
      </button>
    </div>
  );
}
