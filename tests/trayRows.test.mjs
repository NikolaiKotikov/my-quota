import assert from 'node:assert/strict';
import test from 'node:test';
import { buildTrayUsageRows } from '../src/data/trayRows.ts';

const order = ['githubCopilot', 'codex', 'antigravity', 'claude', 'kiro', 'cursor', 'grok'];

function emptyAccounts() {
  return {
    githubCopilot: [],
    codex: [],
    antigravity: [],
    claude: [],
    kiro: [],
    cursor: [],
    grok: [],
  };
}

test('builds compact rows in the saved provider order', () => {
  const accounts = emptyAccounts();
  accounts.codex.push({
    id: 'codex-1',
    email: 'dev@example.com',
    authMode: 'oauth',
    quota: {
      hourlyWindowMinutes: 300, hourlyRemainingPercent: 82.4,
      weeklyWindowMinutes: 10080, weeklyRemainingPercent: 63.6,
    },
    requiresReauthentication: false,
    createdAt: 1,
    lastUsed: 1,
  });
  accounts.cursor.push({
    id: 'cursor-1',
    email: 'cursor@example.com',
    source: 'oauth',
    totalPercent: 41.2,
    autoPercent: 30,
    apiPercent: 11,
    onDemandEnabled: false,
    createdAt: 1,
    lastUsed: 1,
  });

  assert.deepEqual(buildTrayUsageRows(accounts, ['cursor', 'codex'], 'remaining'), [
    'Cursor · cursor@example.com · Total 59% left · Auto 70% left · API 89% left · On-demand off',
    'Codex · dev@example.com · 5h 82% left · Week 64% left',
  ]);
  assert.deepEqual(buildTrayUsageRows(accounts, ['cursor', 'codex'], 'used'), [
    'Cursor · cursor@example.com · Total 41% used · Auto 30% used · API 11% used · On-demand off',
    'Codex · dev@example.com · 5h 18% used · Week 36% used',
  ]);
});

test('uses the actual period of each Codex window and omits reset credits from the tray', () => {
  const accounts = emptyAccounts();
  accounts.codex.push(
    { email: 'prolite', quota: { hourlyWindowMinutes: 10080, hourlyRemainingPercent: 76, availableLimitResets: 3 } },
    {
      email: 'reversed',
      quota: {
        hourlyWindowMinutes: 43200, hourlyRemainingPercent: 23,
        weeklyWindowMinutes: 180, weeklyRemainingPercent: 0,
      },
    },
    { email: 'unknown', quota: { hourlyRemainingPercent: 42, weeklyRemainingPercent: 60 } },
    { email: 'partial', quota: { weeklyWindowMinutes: 1440, weeklyResetAt: 1771736400 } },
    { email: 'empty', quota: {} },
  );

  assert.deepEqual(buildTrayUsageRows(accounts, ['codex'], 'remaining'), [
    'Codex · prolite · Week 76% left',
    'Codex · reversed · 3h 0% left · 30d 23% left',
    'Codex · unknown · Primary 42% left · Secondary 60% left',
    'Codex · partial · Day —',
    'Codex · empty · No usage data yet',
  ]);
});

test('clamps percentages and keeps count-based Copilot usage', () => {
  const accounts = emptyAccounts();
  accounts.githubCopilot.push({
    id: 'copilot-1',
    githubLogin: 'octocat',
    usage: {
      inlineSuggestionsUsedPercent: -5,
      chatMessagesUsedPercent: 104,
      premiumRequestsUsedPercent: null,
      inlineIncluded: false,
      chatIncluded: false,
      premiumIncluded: false,
      usedPremiumRequests: 12,
      totalPremiumRequests: 300,
    },
    createdAt: 1,
    lastUsed: 1,
  });

  assert.deepEqual(buildTrayUsageRows(accounts, order, 'used'), [
    'Copilot · @octocat · Premium 12/300 used · Chat 100% used · Inline 0% used',
  ]);
});

test('keeps connected accounts visible when usage has not loaded', () => {
  const accounts = emptyAccounts();
  accounts.claude.push({
    id: 'claude-1',
    email: 'claude@example.com',
    authMode: 'oauth',
    quota: {},
    requiresReauthentication: true,
    createdAt: 1,
    lastUsed: 1,
  });

  assert.deepEqual(buildTrayUsageRows(accounts, order, 'remaining'), [
    'Claude · claude@example.com · No usage data yet',
  ]);
});
