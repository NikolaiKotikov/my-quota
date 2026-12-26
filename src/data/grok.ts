import { invoke } from '@tauri-apps/api/core';
import { invokeAccountList } from './accountList';

export interface GrokProductUsage {
  product: string;
  usedPercent: number;
  remainingPercent: number;
}

export interface GrokQuotaSummary {
  creditRemainingPercent?: number | null;
  creditUsedPercent?: number | null;
  periodLabel?: string | null;
  periodStartAt?: number | null;
  periodResetAt?: number | null;
  periodWindowMinutes?: number | null;
  monthlyUsed?: number | null;
  monthlyLimit?: number | null;
  monthlyPeriodStartAt?: number | null;
  monthlyPeriodEndAt?: number | null;
  onDemandUsed?: number | null;
  onDemandCap?: number | null;
  prepaidBalance?: number | null;
  productUsage: GrokProductUsage[];
}

export interface GrokAccountSummary {
  id: string;
  email: string;
  displayName?: string | null;
  userId?: string | null;
  teamId?: string | null;
  teamName?: string | null;
  organizationId?: string | null;
  organizationName?: string | null;
  plan?: string | null;
  tier?: number | null;
  hasGrokCodeAccess: boolean;
  quota: GrokQuotaSummary;
  quotaQueryLastError?: string | null;
  quotaQueryLastErrorAt?: number | null;
  requiresReauthentication: boolean;
  usageUpdatedAt?: number | null;
  createdAt: number;
  lastUsed: number;
}

export interface GrokOAuthStartResponse {
  loginId: string;
  authUrl: string;
  callbackUrl: string;
  userCode: string;
  expiresAt: number;
}

export function listGrokAccounts() {
  return invokeAccountList<GrokAccountSummary>('list_grok_accounts');
}

export function importGrokFromLocal() {
  return invoke<GrokAccountSummary[]>('import_grok_from_local');
}

export function startGrokOAuthLogin(expectedAccountId?: string) {
  return invoke<GrokOAuthStartResponse>('grok_oauth_login_start', { expectedAccountId });
}

export function completeGrokOAuthLogin(loginId: string) {
  return invoke<GrokAccountSummary>('grok_oauth_login_complete', { loginId });
}

export function cancelGrokOAuthLogin(loginId?: string | null) {
  return invoke<void>('grok_oauth_login_cancel', { loginId: loginId ?? null });
}

export function refreshGrokAccount(accountId: string) {
  return invoke<GrokAccountSummary>('refresh_grok_account', { accountId });
}

export function refreshAllGrokAccounts() {
  return invokeAccountList<GrokAccountSummary>('refresh_all_grok_accounts');
}

export function deleteGrokAccount(accountId: string) {
  return invoke<void>('delete_grok_account', { accountId });
}

export function getGrokPlanDisplayName(
  plan: string | null | undefined,
  tier: number | null | undefined,
): string | null {
  const normalized = plan?.trim().toUpperCase();
  if (normalized && normalized !== 'UNKNOWN' && normalized !== 'GROK CLI') {
    return normalized;
  }
  if (tier != null) {
    return `TIER ${tier}`;
  }
  return null;
}
