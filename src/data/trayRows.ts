import type { CodexAccountSummary } from './codex';
import { getCodexWindows } from './codexQuota.ts';
import type { CursorAccountSummary } from './cursor';
import { PROVIDERS, type ProviderKey } from './providers.ts';
import { displayPercentFromUsed, usageSuffix, type UsageDisplayMode } from './usageDisplay.ts';

interface TrayUsageAccounts {
  codex: CodexAccountSummary[];
  cursor: CursorAccountSummary[];
}

function percentText(label: string, usedPercent: number, mode: UsageDisplayMode): string {
  return `${label} ${displayPercentFromUsed(usedPercent, mode)}% ${usageSuffix(mode)}`;
}

function remaining(label: string, value: number | null | undefined, mode: UsageDisplayMode): string | null {
  return value == null ? null : percentText(label, 100 - value, mode);
}

function used(label: string, value: number | null | undefined, mode: UsageDisplayMode): string | null {
  return value == null ? null : percentText(label, value, mode);
}

function money(value: number): string {
  return `$${value.toFixed(2)}`;
}

function compactRow(provider: string, account: string, metrics: Array<string | null>): string {
  const visibleMetrics = metrics.filter((metric): metric is string => Boolean(metric));
  return `${provider} · ${account || 'Account'} · ${visibleMetrics.join(' · ') || 'No usage data yet'}`;
}

function formatCodexRows(accounts: CodexAccountSummary[], mode: UsageDisplayMode): string[] {
  return accounts.map((account) => {
    const metrics = getCodexWindows(account.quota).map((limit) =>
      remaining(limit.shortLabel, limit.remaining, mode) ?? `${limit.shortLabel} —`);
    return compactRow(PROVIDERS.codex.name, account.email, metrics);
  });
}

function formatCursorRows(accounts: CursorAccountSummary[], mode: UsageDisplayMode): string[] {
  return accounts.map((account) => {
    const onDemand = account.onDemandEnabled
      ? `On-demand ${money(account.onDemandUsed ?? 0)}${account.onDemandLimit != null ? `/${money(account.onDemandLimit)}` : ''}`
      : account.onDemandEnabled === false ? 'On-demand off' : null;

    return compactRow(PROVIDERS.cursor.name, account.email, [
      used('Total', account.totalPercent, mode),
      used('Auto', account.autoPercent, mode),
      used('API', account.apiPercent, mode),
      onDemand,
    ]);
  });
}

export function buildTrayUsageRows(
  accounts: TrayUsageAccounts,
  providerOrder: readonly ProviderKey[],
  mode: UsageDisplayMode,
): string[] {
  const formatters: Record<ProviderKey, () => string[]> = {
    codex: () => formatCodexRows(accounts.codex, mode),
    cursor: () => formatCursorRows(accounts.cursor, mode),
  };

  return providerOrder.flatMap((provider) => formatters[provider]());
}
