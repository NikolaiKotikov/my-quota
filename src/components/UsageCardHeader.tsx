import { Pin, PinOff, Trash2 } from 'lucide-react';
import { AccountRefreshControls, type RefreshActions } from './AccountRefreshControls';

export interface UsageCardActions {
  busy: boolean;
  pinned: boolean;
  refresh?: RefreshActions;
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
  provider, label, plan, organization, busy, pinned, refresh, dashboardMode, onTogglePin, onRemove,
}: UsageCardHeaderProps) {
  const name = label?.trim() || 'Unknown account';
  const at = name.indexOf('@');
  const badge = plan?.trim();
  const subtitle = organization?.trim();

  return (
    <div className="usage-card__header">
      <div className="usage-card__identity">
        <div className="usage-card__title">
          <h2>{at > 0 ? <>{name.slice(0, at)}<wbr />{name.slice(at)}</> : name}</h2>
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
        {refresh && <AccountRefreshControls provider={provider} busy={busy} {...refresh} />}
        {!dashboardMode && (
          <button type="button" onClick={onRemove} disabled={busy} aria-label={`Remove ${provider} account`}>
            <Trash2 size={14} />
          </button>
        )}
      </div>
    </div>
  );
}
