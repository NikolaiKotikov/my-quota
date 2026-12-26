import type { CodexAccountSummary } from '../data/codex';
import { getCodexWindows } from '../data/codexQuota';
import { PROVIDERS } from '../data/providers';
import { ReauthenticationAlert } from './ReauthenticationAlert';
import { UsageCardHeader, type UsageCardActions } from './UsageCardHeader';
import { UsageMetric } from './UsageMetric';

interface CodexUsageCardProps extends UsageCardActions {
  account: CodexAccountSummary;
  onReauthenticate: () => void;
}

export function CodexUsageCard({ account, onReauthenticate, ...actions }: CodexUsageCardProps) {
  const windows = getCodexWindows(account.quota);
  const { availableLimitResets } = account.quota;
  const showPlaceholder = windows.length === 0 && !account.requiresReauthentication && !account.quotaQueryLastError;

  return (
    <article className="usage-card usage-card--codex">
      <UsageCardHeader
        {...actions}
        provider={PROVIDERS.codex.name}
        label={account.email}
        plan={account.authMode === 'apikey' ? null : formatCodexPlan(account.plan)}
      />

      <div className="usage-card__rows">
        {windows.map((limit) => (
          <CodexMetricRow
            key={limit.slot}
            label={limit.label}
            remaining={limit.remaining}
            resetAt={limit.resetAt}
            windowMinutes={limit.windowMinutes}
            unavailable={limit.remaining == null}
          />
        ))}
        {showPlaceholder ? <p>No usage data yet</p> : null}

        {account.requiresReauthentication ? (
          <ReauthenticationAlert
            message={account.quotaQueryLastError ?? 'Codex authorization expired. Reauthenticate to continue.'}
            busy={actions.busy}
            onReauthenticate={onReauthenticate}
          />
        ) : account.quotaQueryLastError ? (
          <p className="usage-card__error" role="alert">{account.quotaQueryLastError}</p>
        ) : null}

        {availableLimitResets != null ? (
          <div className="usage-metric--credits">
            <div className="usage-metric__line">
              <span>Available limit resets</span>
              <strong>{availableLimitResets}</strong>
            </div>
          </div>
        ) : null}
      </div>
    </article>
  );
}

interface CodexMetricRowProps {
  label: string;
  remaining?: number | null;
  resetAt?: number | null;
  windowMinutes?: number | null;
  unavailable?: boolean;
}

function CodexMetricRow({ label, remaining, resetAt, windowMinutes, unavailable }: CodexMetricRowProps) {
  const windowText = windowMinutes ? `${formatWindowMinutes(windowMinutes)} window` : 'Window unknown';
  const details = [
    windowMinutes || !unavailable ? windowText : null,
    resetAt || !unavailable ? formatResetLine(resetAt) : null,
  ].filter(Boolean).join(' · ');

  return (
    <UsageMetric
      label={label}
      usedPercent={remaining == null ? null : 100 - remaining}
      hideBar={unavailable}
      inactive={unavailable}
      value={unavailable ? '—' : undefined}
      meta={details}
    />
  );
}

function formatPlan(plan?: string | null) {
  if (!plan) return null;
  const lower = plan.toLowerCase();
  if (lower.includes('individual')) return 'Pro';
  if (lower.includes('pro_plus') || lower.includes('pro+')) return 'Pro+';
  return plan.replace(/_/g, ' ');
}

function formatCodexPlan(plan?: string | null) {
  switch (plan?.trim().toLowerCase()) {
    case 'api key': return null;
    case 'prolite': return 'Pro Lite';
    case 'team': return 'Team';
    case 'plus': return 'Plus';
    case 'pro': return 'Pro';
    case 'free': return 'Free';
    default: return formatPlan(plan);
  }
}

function formatWindowMinutes(minutes: number) {
  if (minutes % 1440 === 0) return `${minutes / 1440}d`;
  if (minutes % 60 === 0) return `${minutes / 60}h`;
  return `${minutes}m`;
}

function formatResetLine(seconds?: number | null) {
  if (!seconds) return 'Reset unknown';

  const resetDate = new Date(seconds * 1000);
  if (Number.isNaN(resetDate.getTime())) return 'Reset unknown';

  const now = Date.now();
  const diffMs = resetDate.getTime() - now;
  const absolute = formatShortDate(resetDate);
  if (diffMs <= 0) return `Reset due (${absolute})`;

  const totalMinutes = Math.floor(diffMs / 60000);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  const relativeParts = [
    days > 0 ? `${days}d` : '',
    hours > 0 ? `${hours}h` : '',
    days === 0 && hours === 0 ? `${Math.max(1, minutes)}m` : '',
  ].filter(Boolean);

  return `${relativeParts.join(' ')} (${absolute})`;
}

function formatShortDate(date: Date) {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
