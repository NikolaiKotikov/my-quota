import { Pin, PinOff, Trash2 } from 'lucide-react';
import { AccountRefreshControls, type RefreshActions } from './AccountRefreshControls';
import type { BrowserActions } from './BrowserSettingsDialog';

export interface UsageCardActions {
  busy: boolean;
  pinned: boolean;
  refresh?: RefreshActions;
  browser?: BrowserActions;
  dashboardMode?: boolean;
  onTogglePin: () => void;
  onRemove: () => void;
}

interface UsageCardHeaderProps extends UsageCardActions {
  provider: string;
  label: string | null | undefined;
  plan?: string | null;
  organization?: string | null;
}

export function UsageCardHeader({
  provider, label, plan, organization, busy, pinned, refresh, browser, dashboardMode, onTogglePin, onRemove,
}: UsageCardHeaderProps) {
  const name = label?.trim() || 'Unknown account';
  const at = name.indexOf('@');
  const badge = plan?.trim();
  const subtitle = organization?.trim();
  const heading = at > 0 ? <>{name.slice(0, at)}<wbr />{name.slice(at)}</> : name;
  const accountLabel = [provider, name, subtitle].filter(Boolean).join(' · ');

  return (
    <div className="usage-card__header">
      <div className="usage-card__identity">
        <div className="usage-card__title">
          <h2>
            {browser ? (
              <button type="button" className="usage-card__link" title={browser.title} onClick={() => browser.open(accountLabel)}>
                {heading}
              </button>
            ) : heading}
          </h2>
          {badge && badge.toLowerCase() !== 'unknown' ? <span className="plan-badge">{badge}</span> : null}
        </div>
        {subtitle ? <p>{subtitle}</p> : null}
      </div>
      <div className="button-row usage-card__actions">
        {!dashboardMode ? (
          <button
            type="button"
            className={pinned ? 'usage-card__pin usage-card__pin--pinned' : 'usage-card__pin'}
            onClick={onTogglePin}
            aria-label={pinned ? 'Unpin account from dashboard' : 'Pin account to dashboard'}
          >
            {pinned ? <PinOff size={14} /> : <Pin size={14} />}
          </button>
        ) : null}
        {(refresh || browser) && (
          <AccountRefreshControls provider={provider} busy={busy} refresh={refresh}
            onBrowserSettings={browser && (() => browser.edit(accountLabel))} />
        )}
        {!dashboardMode && (
          <button type="button" onClick={onRemove} disabled={busy} aria-label={`Remove ${provider} account`}>
            <Trash2 size={14} />
          </button>
        )}
      </div>
    </div>
  );
}
