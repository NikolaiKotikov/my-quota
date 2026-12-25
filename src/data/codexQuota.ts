import type { CodexQuotaSummary } from './codex';

function windowLabels(minutes: number | null | undefined, slot: string) {
  if (!minutes) return { label: `${slot} Limit`, shortLabel: slot };
  if (minutes === 10080) return { label: 'Weekly Limit', shortLabel: 'Week' };
  if (minutes === 1440) return { label: 'Daily Limit', shortLabel: 'Day' };
  if (minutes % 1440 === 0) return { label: `${minutes / 1440} Day Limit`, shortLabel: `${minutes / 1440}d` };
  if (minutes % 60 === 0) return { label: `${minutes / 60} Hour Limit`, shortLabel: `${minutes / 60}h` };
  return { label: `${minutes} Minute Limit`, shortLabel: `${minutes}m` };
}

/** The first window may be weekly. Older saved accounts have no presence flags. */
export function getCodexWindows(quota: CodexQuotaSummary) {
  const slots = [
    {
      slot: 'Primary',
      present: quota.primaryWindowPresent,
      remaining: quota.hourlyRemainingPercent,
      resetAt: quota.hourlyResetAt,
      windowMinutes: quota.hourlyWindowMinutes,
    },
    {
      slot: 'Secondary',
      present: quota.secondaryWindowPresent,
      remaining: quota.weeklyRemainingPercent,
      resetAt: quota.weeklyResetAt,
      windowMinutes: quota.weeklyWindowMinutes,
    },
  ];

  return slots
    .filter(({ present, remaining, resetAt, windowMinutes }) =>
      present || remaining != null || resetAt != null || windowMinutes != null)
    .sort((a, b) => (a.windowMinutes ?? Number.MAX_SAFE_INTEGER) - (b.windowMinutes ?? Number.MAX_SAFE_INTEGER))
    .map(({ slot, remaining, resetAt, windowMinutes }) => ({
      slot, remaining, resetAt, windowMinutes, ...windowLabels(windowMinutes, slot),
    }));
}
