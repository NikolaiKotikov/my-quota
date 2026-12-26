import { Globe, RotateCcw, X } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { isAccountUrl, type AccountBrowserSettings, type BrowserLink, type ChromeProfile } from '../data/browserLink';
import { listChromeProfiles, openAccountUrl, openExternalUrl } from '../data/externalOpen';

export interface BrowserActions {
  title: string;
  open: (label: string) => void;
  edit: (label: string) => void;
}

interface BrowserRequest {
  settings: AccountBrowserSettings;
  label: string;
  mode: 'edit' | 'open' | 'pick';
  authUrl?: string;
  error?: string;
}

function launchError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return message.startsWith('CHROME_PROFILE_UNAVAILABLE:')
    ? 'The saved Chrome profile is unavailable. Choose another profile to continue.'
    : 'Could not open the link. Check your browser settings and try again.';
}

export function useBrowserLinks() {
  const [request, setRequest] = useState<BrowserRequest | null>(null);

  async function open(settings: AccountBrowserSettings, label: string, authUrl?: string) {
    const { link, defaultUrl } = settings;
    const url = link?.url ?? defaultUrl;
    if (!authUrl && (!link || !url)) {
      setRequest({ settings, label, mode: 'open' });
      return;
    }
    const profile = link?.browser === 'chrome' ? link.profile : undefined;
    if (profile === null) {
      setRequest({ settings, label, mode: 'pick', authUrl });
      return;
    }
    try {
      if (authUrl) await openExternalUrl(authUrl, profile?.id);
      else await openAccountUrl(url, profile?.id);
    } catch (error) {
      setRequest({ settings, label, mode: profile ? 'pick' : 'open', authUrl, error: launchError(error) });
    }
  }

  function actions(settings: AccountBrowserSettings): BrowserActions {
    const { link, defaultUrl } = settings;
    const url = link?.url ?? defaultUrl;
    const browser = link?.browser === 'chrome' ? `Chrome · ${link.profile?.name ?? 'Ask every time'}` : 'default browser';
    return {
      title: link && url ? `Open in ${browser}\n${url}` : 'Configure browser link',
      open: (label) => void open(settings, label),
      edit: (label) => setRequest({ settings, label, mode: 'edit' }),
    };
  }

  return {
    actions,
    openAuth: (settings: AccountBrowserSettings, label: string, url: string) => open(settings, label, url),
    dialog: request && <BrowserSettingsDialog {...request} onDismiss={() => setRequest(null)} />,
  };
}

function BrowserSettingsDialog({
  settings, label, mode, authUrl, error, onDismiss,
}: BrowserRequest & { onDismiss: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const { link, defaultUrl } = settings;
  const picking = mode === 'pick';
  const saved = link?.browser === 'chrome' ? link.profile : undefined;
  const [profiles, setProfiles] = useState<ChromeProfile[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [url, setUrl] = useState(link?.url ?? defaultUrl);
  const [browser, setBrowser] = useState(link?.browser);
  const [selection, setSelection] = useState<string>();
  const [remember, setRemember] = useState(saved !== null);
  const [failure, setFailure] = useState(error);
  const [busy, setBusy] = useState(false);

  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  useEffect(() => {
    let active = true;
    listChromeProfiles().then((items) => {
      if (active) setProfiles(items);
    }).catch(() => {
      if (active) {
        setLoadError(true);
        setProfiles([]);
      }
    });
    return () => { active = false; };
  }, []);

  const chrome = (browser ?? (profiles?.length ? 'chrome' : 'default')) === 'chrome';
  const missing = saved && profiles && !profiles.some(({ id }) => id === saved.id);
  const suggested = saved ? (missing ? '' : saved.id) : profiles?.length === 1 ? profiles[0].id : '';
  const chosen = selection ?? (mode === 'edit' && saved === null ? 'ask' : suggested);
  const profile = profiles?.find(({ id }) => id === chosen);
  const valid = isAccountUrl(url.trim());
  const canSave = profiles && valid && (!chrome || profile || chosen === 'ask');

  async function submit(selected?: ChromeProfile) {
    const address = url.trim();
    const custom = address === defaultUrl && address !== link?.url ? undefined : address;
    const next: BrowserLink = chrome
      ? { browser: 'chrome', profile: remember || mode === 'edit' ? selected ?? null : null, url: custom }
      : { browser: 'default', url: custom };
    setBusy(true);
    try {
      if (authUrl) await openExternalUrl(authUrl, selected?.id);
      else if (mode !== 'edit') await openAccountUrl(address, selected?.id);
      if (!dialog.current?.open) return;
      if (!picking || remember) settings.save(next);
      onDismiss();
    } catch (cause) {
      setFailure(launchError(cause));
      setBusy(false);
    }
  }

  function profileName(item: ChromeProfile) {
    return profiles?.some((other) => other.id !== item.id && other.name === item.name)
      ? `${item.name} (${item.id})` : item.name;
  }

  return (
    <dialog className="browser-dialog" ref={dialog} aria-labelledby={titleId} onCancel={onDismiss}>
      <form noValidate onSubmit={(event) => {
        event.preventDefault();
        if (!picking && canSave && !busy) void submit(chrome ? profile : undefined);
      }}>
        <div className="browser-dialog__heading">
          <Globe size={19} aria-hidden="true" />
          <h2 id={titleId}>{picking ? 'Choose a Chrome profile' : 'Browser settings'}</h2>
          <button type="button" aria-label="Close" onClick={onDismiss}><X size={17} aria-hidden="true" /></button>
        </div>
        <div className="browser-dialog__label">{label}</div>
        {failure && <div role="alert" className="account-panel__error">{failure}</div>}
        {!picking && (
          <label>
            URL
            <input type="url" placeholder="https://" value={url} autoComplete="off" spellCheck={false}
              aria-invalid={!!url && !valid}
              onChange={(event) => setUrl(event.currentTarget.value)} />
            {url && !valid && <span role="alert">Enter an HTTPS URL without a username or password.</span>}
          </label>
        )}
        {!profiles ? <div role="status">Loading browsers…</div> : (
          <>
            {!picking && (
              <label>
                Browser
                <select value={chrome ? 'chrome' : 'default'}
                  onChange={(event) => setBrowser(event.currentTarget.value === 'chrome' ? 'chrome' : 'default')}>
                  <option value="default">Default browser</option>
                  <option value="chrome" disabled={!profiles.length}>Google Chrome</option>
                </select>
              </label>
            )}
            {loadError && <span role="alert">Could not read Chrome profiles. Please try again.</span>}
            {chrome && !profiles.length && !loadError && (
              <span role="alert">No Chrome profiles found. Check your Chrome installation or change the browser in Browser settings.</span>
            )}
            {picking ? (
              <div className="browser-dialog__profiles">
                {profiles.map((item) => (
                  <button type="button" disabled={busy} key={item.id} onClick={() => void submit(item)}>
                    {profileName(item)}
                  </button>
                ))}
              </div>
            ) : chrome && profiles.length > 0 && (
              <label>
                Profile
                <select value={chosen} onChange={(event) => setSelection(event.currentTarget.value)}>
                  <option value="" disabled>{missing ? 'Saved profile unavailable' : 'Choose a profile'}</option>
                  {profiles.map((item) => <option key={item.id} value={item.id}>{profileName(item)}</option>)}
                  {mode === 'edit' && <option value="ask">Ask every time</option>}
                </select>
              </label>
            )}
            {chrome && profiles.length > 0 && mode !== 'edit' && (
              <label className="browser-dialog__remember">
                <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.currentTarget.checked)} />
                Remember this profile for this account
              </label>
            )}
          </>
        )}
        <div className="button-row">
          {link && mode === 'edit' && (
            <button type="button" className="browser-dialog__reset" onClick={() => { settings.save(undefined); onDismiss(); }}>
              <RotateCcw size={14} /> Reset
            </button>
          )}
          <button type="button" onClick={onDismiss}>Cancel</button>
          {!picking && (
            <button type="submit" className="button-primary" disabled={busy || !canSave}>
              {mode === 'edit' ? 'Save' : 'Save & Open'}
            </button>
          )}
        </div>
      </form>
    </dialog>
  );
}
