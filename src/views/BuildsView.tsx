import { ArrowDownToLine, GitBranch, RefreshCcw, RotateCcw, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { HeaderButton, PageLayout } from '../components/PageLayout';
import { branchName, deleteBuild, getCatalog, switchBuild, type Build, type BuildEntry, type Catalog } from '../data/builds';
import { PROVIDERS, PROVIDER_KEYS, type ProviderKey } from '../data/providers';
import type { Providers } from '../data/useProviders';

interface BuildsViewProps {
  current: Build;
  providers: Providers;
  onDashboard: () => void;
  onSettings: () => void;
  showLogin: (key: ProviderKey, kind: 'auth') => void;
  onSwitching: (active: boolean) => void;
}

function BuildDetails({ build }: { build: Build }) {
  return (
    <div className="build-details">
      <div className="build-title">
        <GitBranch size={16} aria-hidden="true" />
        <strong>{branchName(build)}</strong>
        <span>v{build.version}</span>
      </div>
      <div className="build-meta">
        <code title={build.commit}>{build.commit.slice(0, 7)}</code>
        <time dateTime={build.builtAt}>{new Date(build.builtAt).toLocaleString()}</time>
        <code title={build.id}>ID {build.id.slice(0, 8)}</code>
        {build.dirty && <span>Modified</span>}
        {build.testsSkipped && <span>Tests skipped</span>}
      </div>
    </div>
  );
}

type Confirmation = { id: string; kind: 'downgrade' | 'delete' };

export function BuildsView({ current, providers, onDashboard, onSettings, showLogin, onSwitching }: BuildsViewProps) {
  const [catalog, setCatalog] = useState<Catalog>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState<Confirmation>();
  const [queued, setQueued] = useState<BuildEntry>();
  const submitted = useRef(false);
  const notice = useRef<HTMLDivElement>(null);
  const login = PROVIDER_KEYS.find(key => providers[key].connection.login);
  const busy = PROVIDER_KEYS.some(key => providers[key].busy);
  const locked = loading || !!queued;

  const reload = useCallback(async (remove?: string) => {
    setLoading(true);
    setError('');
    setConfirm(undefined);
    try {
      if (remove) await deleteBuild(remove);
      setCatalog(await getCatalog());
    } catch (cause) {
      setError(String(cause));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void reload(); }, [reload]);
  useEffect(() => () => onSwitching(false), [onSwitching]);
  useEffect(() => {
    if (error || queued) notice.current?.scrollIntoView({ block: 'nearest' });
  }, [error, queued]);

  function queue(entry?: BuildEntry) {
    setError('');
    setConfirm(undefined);
    onSwitching(!!entry);
    setQueued(entry);
  }

  useEffect(() => {
    if (!queued || busy || login || submitted.current) return;
    submitted.current = true;
    void switchBuild(queued).catch((cause) => {
      submitted.current = false;
      setQueued(undefined);
      onSwitching(false);
      setError(String(cause));
    });
  }, [queued, busy, login, onSwitching]);

  const entries = catalog?.entries ?? [];
  const previous = entries.find(entry => entry.build.id === catalog?.previous);
  const others = entries.filter(entry => entry !== previous).sort((a, b) =>
    Number(b.build.branch === 'main') - Number(a.build.branch === 'main'));

  function renderEntry(entry: BuildEntry) {
    const { build, issue, downgrade } = entry;
    const restore = entry === previous;
    const confirmation = confirm?.id === build.id ? confirm.kind : undefined;
    const disabled = locked || !!login || !!catalog?.blocked || !!issue;
    return (
      <div className="build-entry" key={build.id}>
        <div className="build-row">
          <BuildDetails build={build} />
          <div className="build-actions">
            <button type="button" className={restore ? '' : 'button-primary'} disabled={disabled}
              onClick={() => downgrade ? setConfirm({ id: build.id, kind: 'downgrade' }) : queue(entry)}>
              {restore ? <RotateCcw size={15} /> : <ArrowDownToLine size={15} />}
              {restore ? 'Restore' : 'Install'} &amp; restart
            </button>
            {!restore && <HeaderButton label={`Remove saved build of ${branchName(build)}`} icon={Trash2}
              disabled={locked} onClick={() => setConfirm({ id: build.id, kind: 'delete' })} />}
          </div>
        </div>
        {issue && <p className="build-warning">{issue}</p>}
        {confirmation && (
          <div className="build-confirm" role="group" aria-label="Confirm action">
            {confirmation === 'delete' ? (
              <>
                <span>Delete this saved package? Your checkout and accounts will stay intact.</span>
                <button type="button" disabled={locked} onClick={() => void reload(build.id)}>Delete package</button>
              </>
            ) : (
              <>
                <span>Downgrade from {current.version} to {build.version}? Account data will stay as it is.</span>
                <button type="button" disabled={disabled} onClick={() => queue(entry)}>Downgrade &amp; restart</button>
              </>
            )}
            <button type="button" onClick={() => setConfirm(undefined)}>Cancel</button>
          </div>
        )}
      </div>
    );
  }

  return (
    <PageLayout title="Builds" hideBuild contentClassName="builds-view"
      onDashboard={queued ? undefined : onDashboard} onSettings={queued ? undefined : onSettings}>
      <section className="build-panel build-running">
        <h2><i aria-hidden="true" />Running</h2>
        <BuildDetails build={current} />
      </section>
      {error && <div ref={notice} role="alert" className="account-panel__error">{error}</div>}
      {catalog?.blocked && <div role="alert" className="build-warning">{catalog.blocked}</div>}
      {login && (
        <div className="build-confirm" role="status">
          <span>Finish or cancel the {PROVIDERS[login].name} sign-in before switching.</span>
          <button type="button" onClick={() => showLogin(login, 'auth')}>Go to sign-in</button>
        </div>
      )}
      {queued && (
        <div className="build-confirm" role="status" ref={notice}>
          {busy || login ? (
            <><span>Waiting for account operations to finish…</span>
              <button type="button" onClick={() => queue()}>Cancel</button></>
          ) : <span>Installing {branchName(queued.build)}… Approve the system prompt to restart Quota.</span>}
        </div>
      )}
      {previous && (
        <section className="build-panel">
          <h2>Previous build</h2>
          {renderEntry(previous)}
        </section>
      )}
      <section className="build-panel" aria-busy={loading}>
        <div className="build-row">
          <h2>Local builds</h2>
          <button type="button" disabled={locked} onClick={() => void reload()}><RefreshCcw size={14} />Refresh</button>
        </div>
        {others.map(renderEntry)}
        {!others.length && !loading && !error && (
          <p>Run <code>npm run build:release</code> in another branch, then refresh this list.</p>
        )}
      </section>
    </PageLayout>
  );
}
