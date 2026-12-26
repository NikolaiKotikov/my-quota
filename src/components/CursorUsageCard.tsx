import { useMemo } from 'react';
import { getCursorPlanBadge, type CursorAccountSummary } from '../data/cursor';
import { PROVIDERS } from '../data/providers';
import { UsageCardHeader, type UsageCardActions } from './UsageCardHeader';
import { UsageMetric } from './UsageMetric';

interface CursorUsageCardProps extends UsageCardActions {
  account: CursorAccountSummary;
}

export function CursorUsageCard({ account, ...actions }: CursorUsageCardProps) {
  const resetText = useMemo(() => formatCursorResetDate(account.billingCycleEnd), [account.billingCycleEnd]);

  const totalPercent = account.totalPercent ?? 0;
  const autoPercent = account.autoPercent ?? 0;
  const apiPercent = account.apiPercent ?? 0;

  const onDemandText = account.onDemandEnabled
    ? `$${(account.onDemandUsed ?? 0).toFixed(2)}${account.onDemandLimit != null ? ` / $${account.onDemandLimit.toFixed(2)}` : ''}`
    : 'Disabled';

  const onDemandPercent = (account.onDemandEnabled && account.onDemandLimit && account.onDemandLimit > 0)
    ? Math.round(((account.onDemandUsed ?? 0) / account.onDemandLimit) * 100)
    : 0;

  return (
    <article className="usage-card">
      <UsageCardHeader
        {...actions}
        provider={PROVIDERS.cursor.name}
        label={account.email}
        plan={getCursorPlanBadge(account.membershipType)}
      />

      <div className="usage-card__rows">
        <UsageMetric label="Total Usage" usedPercent={totalPercent} meta={resetText} />
        <UsageMetric label="Auto + Composer" usedPercent={autoPercent} />
        <UsageMetric label="API Usage" usedPercent={apiPercent} />
        <UsageMetric
          label="On-Demand"
          usedPercent={onDemandPercent}
          value={onDemandText}
          inactive={!account.onDemandEnabled}
        />
      </div>

      {account.quotaQueryLastError ? <p className="usage-card__error">{account.quotaQueryLastError}</p> : null}
    </article>
  );
}

function formatCursorResetDate(seconds?: number | null) {
  if (!seconds) return 'Reset: unknown';
  const date = new Date(seconds * 1000);
  if (Number.isNaN(date.getTime())) return 'Reset: unknown';
  const pad = (value: number) => String(value).padStart(2, '0');
  const month = pad(date.getMonth() + 1);
  const day = pad(date.getDate());
  const year = date.getFullYear();
  let hours = date.getHours();
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12;
  hours = hours ? hours : 12;
  const minutes = pad(date.getMinutes());
  return `Reset: ${month}/${day}/${year} ${pad(hours)}:${minutes} ${ampm}`;
}
