import { EllipsisVertical, Globe, Pause, RefreshCcw } from 'lucide-react';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { DEFAULT_SETTINGS, formatInterval, REFRESH_INTERVALS, type AccountSettings } from '../data/accountRefresh';

export interface RefreshActions {
  settings: AccountSettings;
  refreshing: boolean;
  requiresReauthentication: boolean;
  rateLimited: boolean;
  onChange: (patch: Partial<AccountSettings>) => void;
  onRefresh: () => void;
}

interface Props {
  provider: string;
  busy: boolean;
  refresh?: RefreshActions;
  onBrowserSettings?: () => void;
}

export function AccountRefreshControls({ provider, busy, refresh, onBrowserSettings }: Props) {
  const { enabled, intervalSeconds, unpinned } = refresh?.settings ?? DEFAULT_SETTINGS;
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const id = useId();
  const pause = unpinned ? 'Paused until pinned to dashboard'
    : refresh?.requiresReauthentication ? 'Paused until reauthentication' : null;
  const active = enabled && !pause;
  const tooltip = active ? `Auto refresh every ${formatInterval(intervalSeconds)}` : 'Refresh now';

  useLayoutEffect(() => {
    const button = trigger.current;
    const panel = popover.current;
    if (!open || !button || !panel) return;

    // Position relative to the viewport so the provider's clipped grid cannot hide the menu.
    const position = () => {
      const anchor = button.getBoundingClientRect();
      const viewport = button.closest('.page-stack')?.getBoundingClientRect();
      if (viewport?.height && (anchor.bottom <= viewport.top || anchor.top >= viewport.bottom)) {
        setOpen(false);
        return;
      }
      const bounds = panel.getBoundingClientRect();
      const top = anchor.bottom + 6 + bounds.height <= window.innerHeight - 8
        ? anchor.bottom + 6 : anchor.top - bounds.height - 6;
      panel.style.top = `${Math.max(8, top)}px`;
      panel.style.left = `${Math.max(8, anchor.right - bounds.width)}px`;
    };
    const dismiss = (event: Event) => {
      const target = event.target as Node;
      if (!button.contains(target) && !panel.contains(target)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      button.focus();
    };
    position();
    panel.querySelector<HTMLElement>('input, button')?.focus({ preventScroll: true });
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    document.addEventListener('keydown', escape);
    document.addEventListener('scroll', position, true);
    window.addEventListener('resize', position);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
      document.removeEventListener('keydown', escape);
      document.removeEventListener('scroll', position, true);
      window.removeEventListener('resize', position);
    };
  }, [open, enabled, pause]);

  return (
    <>
      {refresh && (
        <button
          type="button"
          className={active ? 'usage-card__refresh usage-card__refresh--active' : 'usage-card__refresh'}
          onClick={refresh.onRefresh}
          disabled={busy || refresh.rateLimited}
          aria-label={`Refresh ${provider} account`}
          aria-busy={refresh.refreshing}
          title={refresh.refreshing ? 'Refreshing…' : refresh.rateLimited ? 'Waiting for provider rate limit' : tooltip}
        >
          <RefreshCcw size={15} className={refresh.refreshing ? 'account-spinner' : undefined} aria-hidden="true" />
        </button>
      )}
      <button
        type="button"
        ref={trigger}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={`${provider} account settings`}
        title="Account settings"
        onClick={() => setOpen(!open)}
      >
        <EllipsisVertical size={17} aria-hidden="true" />
      </button>
      {open && (
        <div ref={popover} className="refresh-popover" id={id} role="dialog" aria-label="Account settings">
          {refresh && (
            <>
              <label className="refresh-popover__toggle">
                Auto refresh
                <input
                  type="checkbox"
                  role="switch"
                  checked={enabled}
                  onChange={(event) => refresh.onChange({ enabled: event.currentTarget.checked })}
                />
              </label>
              <label className="refresh-popover__interval">
                Interval
                <select
                  value={intervalSeconds}
                  disabled={!enabled}
                  onChange={(event) => refresh.onChange({ intervalSeconds: Number(event.currentTarget.value) })}
                >
                  {REFRESH_INTERVALS.map((seconds) => (
                    <option key={seconds} value={seconds}>{formatInterval(seconds)}</option>
                  ))}
                </select>
              </label>
              {enabled && pause && <span className="refresh-popover__pause"><Pause size={13} />{pause}</span>}
            </>
          )}
          {onBrowserSettings && (
            <button type="button" onClick={() => {
              setOpen(false);
              trigger.current?.focus({ preventScroll: true });
              onBrowserSettings();
            }}>
              <Globe size={15} /> Browser settings
            </button>
          )}
        </div>
      )}
    </>
  );
}
