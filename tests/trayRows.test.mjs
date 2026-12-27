import assert from 'node:assert/strict';
import test from 'node:test';
import { buildTrayUsageRows } from '../src/data/trayRows.ts';

const order = ['codex', 'cursor'];

function emptyAccounts() {
  return { codex: [], cursor: [] };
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

test('clamps Cursor percentages and keeps on-demand amounts', () => {
  const accounts = emptyAccounts();
  accounts.cursor.push({
    email: 'user@example.com', apiPercent: -5, autoPercent: 104,
    onDemandEnabled: true, onDemandUsed: 3.5, onDemandLimit: 10,
  });

  assert.deepEqual(buildTrayUsageRows(accounts, order, 'used'), [
    'Cursor · user@example.com · Auto 100% used · API 0% used · On-demand $3.50/$10.00',
  ]);
});

test('Cursor tray rows distinguish unknown spend from a reported zero', () => {
  const accounts = emptyAccounts();
  accounts.cursor.push(
    { email: 'limit', onDemandEnabled: true, onDemandLimit: 10 },
    { email: 'zero', totalPercent: 0, onDemandEnabled: true, onDemandUsed: 0, onDemandLimit: 10 },
    { email: 'spend', onDemandUsed: 3.5 },
  );
  assert.deepEqual(buildTrayUsageRows(accounts, order, 'remaining'), [
    'Cursor · limit · On-demand —/$10.00',
    'Cursor · zero · Total 100% left · On-demand $0.00/$10.00',
    'Cursor · spend · On-demand $3.50',
  ]);
});

test('keeps connected accounts visible when usage has not loaded', () => {
  const accounts = emptyAccounts();
  accounts.cursor.push({ id: 'cursor-1', email: 'work@example.com' });

  assert.deepEqual(buildTrayUsageRows(accounts, order, 'remaining'), [
    'Cursor · work@example.com · No usage data yet',
  ]);
});
