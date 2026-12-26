import { ExternalLink, Plus } from 'lucide-react';
import { AccountLoadWarning, ProviderErrors, type AccountLoadFailure } from '../components/AccountLoading';
import { BrandIcon } from '../components/BrandIcon';
import { PageLayout } from '../components/PageLayout';
import { PROVIDERS, PROVIDER_KEYS } from '../data/providers';
import type { Providers } from '../data/useProviders';

interface IntegrationsViewProps {
  onDashboard: () => void;
  onSettings: () => void;
  loading: boolean;
  failures: AccountLoadFailure[];
  providers: Providers;
}

export function IntegrationsView({ onDashboard, onSettings, loading, failures, providers }: IntegrationsViewProps) {
  return (
    <PageLayout title="Integrations" onDashboard={onDashboard} onSettings={onSettings}>
      {!loading && <AccountLoadWarning failures={failures} />}
      <ProviderErrors providers={providers} />

      {PROVIDER_KEYS.map((key) => {
        const { login, open, complete, cancel } = providers[key].connection;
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
          const { start, importLocal } = providers[key].connection;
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
