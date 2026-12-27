import type { CursorAccountSummary } from './cursor';

function money(value: number) {
  return `$${value.toFixed(2)}`;
}

export function getCursorOnDemand(account: CursorAccountSummary) {
  const { onDemandEnabled: enabled, onDemandUsed: used, onDemandLimit: limit } = account;
  if (enabled === false) return { value: 'Disabled', trayValue: 'off', usedPercent: null };
  if (enabled == null && used == null && limit == null) return null;

  const amounts = [used == null ? '—' : money(used)];
  if (limit != null) amounts.push(money(limit));
  return {
    value: amounts.join(' / '),
    trayValue: amounts.join('/'),
    usedPercent: used != null && limit != null && limit > 0 ? (used / limit) * 100 : null,
  };
}
