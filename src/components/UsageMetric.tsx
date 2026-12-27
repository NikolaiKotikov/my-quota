import { createContext, useContext } from 'react';
import {
  DEFAULT_USAGE_DISPLAY_MODE,
  LOW_REMAINING_PERCENT,
  clampPercent,
  displayPercentFromUsed,
  usageSuffix,
  type UsageDisplayMode,
} from '../data/usageDisplay';

export const UsageDisplayContext = createContext<UsageDisplayMode>(DEFAULT_USAGE_DISPLAY_MODE);

interface UsageMetricProps {
  label: string;
  /** Percent of the limit used. Drives the bar, the percent text, and the low tone. */
  usedPercent?: number | null;
  /** Replaces the percent text, for rows that read better as counts or dollars. */
  value?: string;
  meta?: string;
}

export function UsageMetric({ label, usedPercent, value, meta }: UsageMetricProps) {
  const mode = useContext(UsageDisplayContext);
  const used = usedPercent == null ? null : clampPercent(usedPercent);
  const shown = used == null ? null : displayPercentFromUsed(used, mode);
  const low = used != null && 100 - used <= LOW_REMAINING_PERCENT;
  const text = value ?? (shown == null ? '—' : `${shown}% ${usageSuffix(mode)}`);
  const classes = [
    'usage-metric',
    low ? 'usage-metric--remaining-low' : '',
    shown == null ? 'usage-metric--inactive' : '',
  ].filter(Boolean).join(' ');

  return (
    <div className={classes}>
      <div className="usage-metric__line">
        <span>{label}</span>
        <strong>{text}</strong>
      </div>
      {shown != null && (
        <div className="usage-metric__bar" aria-hidden="true">
          <span style={{ width: `${shown}%` }} />
        </div>
      )}
      {meta && <div className="usage-metric__meta">{meta}</div>}
    </div>
  );
}
