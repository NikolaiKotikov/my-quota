import assert from 'node:assert/strict';
import { test } from 'node:test';
import { act } from 'react';
import { mount } from './mountApp.mjs';

const codex = { id: 'c', email: 'dev@example.org', authMode: 'oauth', quota: {} };
const cursor = { id: 'a', email: 'test@example.org', totalPercent: 30 };
const settings = '.page-header [aria-label="Settings"]';
const dashboard = '.page-header [aria-label="Dashboard"]';

function listAccounts(...accounts) {
  return () => ({ accounts, unreadableCount: 0 });
}

function providerNames() {
  return [...document.querySelectorAll('.provider-order-row strong')].map((row) => row.textContent);
}

function assertOrderHidden() {
  const appearance = document.querySelector('.settings-section');
  assert.ok(!appearance.querySelector('.provider-order-list, .settings-hint'));
  assert.doesNotMatch(appearance.textContent, /dashboard order/i);
}

test('Dashboard order and the pin hint are absent without connected providers', async (t) => {
  const { click } = await mount(t, {});
  await click(settings);
  assertOrderHidden();
});

test('multiple accounts with one provider still count as one provider', async (t) => {
  const { click } = await mount(t, {
    list_codex_accounts: listAccounts(codex, { ...codex, id: 'c2', email: 'other@example.org' }),
  }, (window) => window.localStorage.setItem('quota.hiddenProviders', '["codex"]'));
  assert.equal(document.querySelectorAll('.dashboard-view .usage-card').length, 2);
  await click(settings);
  assertOrderHidden();
});

test('saved order ignores unknown and duplicate entries and arrows reorder both providers', async (t) => {
  const last = Promise.withResolvers();
  const { click, find, tray } = await mount(t, {
    list_codex_accounts: listAccounts({ ...codex, quotaQueryLastError: 'Refresh failed' }),
    list_cursor_accounts: () => last.promise,
  }, (window) => window.localStorage.setItem('quota.providerOrder', '["cursor","retired","codex","cursor"]'));
  await click(settings);
  assertOrderHidden();
  await act(() => last.resolve({ accounts: [cursor], unreadableCount: 0 }));
  assert.deepEqual(providerNames(), ['Cursor', 'Codex']);
  assert.match(find('.settings-hint').textContent, /pinned by default/);
  assert.ok(find('[aria-label="Move Cursor up"]').disabled);
  assert.ok(find('[aria-label="Move Codex down"]').disabled);

  await click('[aria-label="Move Codex up"]');
  assert.deepEqual(providerNames(), ['Codex', 'Cursor']);
  const saved = JSON.parse(window.localStorage.getItem('quota.providerOrder'));
  assert.deepEqual(saved, ['codex', 'cursor']);
  assert.match(tray.at(-1).rows[0], /^Codex/);
  await click('[aria-label="Move Codex down"]');
  assert.deepEqual(providerNames(), ['Cursor', 'Codex']);
  await click(dashboard);
  const order = (id) => Number(find(`[aria-labelledby="${id}-section-title"]`).style.order);
  assert.ok(order('cursor') < order('codex'));
});

test('a hidden provider is visible only while it is the sole connected provider', async (t) => {
  const { click, find } = await mount(t, {
    list_codex_accounts: listAccounts(codex),
    list_cursor_accounts: listAccounts(cursor),
    import_codex_from_local: () => codex,
  });
  await click(settings);
  await click('[aria-label="Hide Cursor from dashboard"]');
  assert.deepEqual(providerNames(), ['Codex', 'Cursor']);
  assert.ok(find('[aria-label="Show Cursor on dashboard"]'));
  await click(dashboard);
  assert.ok(!find('#cursor-section-title'));

  await click('.provider-section__actions [aria-label="View all accounts"]');
  await click('[aria-label="Remove Codex account"]');
  await click(dashboard);
  assert.ok(find('#cursor-section-title'));
  assert.equal(window.localStorage.getItem('quota.hiddenProviders'), '["cursor"]');
  await click(settings);
  assertOrderHidden();
  await click(dashboard);

  await click('.page-header [aria-label="Add account"]');
  const row = [...document.querySelectorAll('.integration-row')].find(el => el.querySelector('h2').textContent === 'Codex');
  await act(() => row.querySelector('button:last-child').click());
  assert.ok(find('#codex-section-title'));
  assert.ok(!find('#cursor-section-title'));
  await click(settings);
  assert.deepEqual(providerNames(), ['Codex', 'Cursor']);
  await click('[aria-label="Show Cursor on dashboard"]');
  await click(dashboard);
  assert.ok(find('#cursor-section-title'));
});

test('settings from removed providers cannot hide active cards or start background work', async (t) => {
  const retiredSettings = JSON.stringify({ c: { enabled: true, intervalSeconds: 30, unpinned: true } });
  const { find, commands, tick } = await mount(t, {
    list_codex_accounts: listAccounts(codex),
    list_cursor_accounts: listAccounts(cursor),
  }, ({ localStorage }) => {
    localStorage.setItem('quota.accounts.retired', retiredSettings);
    localStorage.setItem('quota.hiddenProviders', '["retired"]');
    localStorage.setItem('quota.collapsedProviders', '["retired","cursor"]');
  });
  assert.equal(find('[data-provider="codex"] .usage-card h2').textContent, codex.email);
  assert.ok(find('[aria-label="Expand Cursor"]'));
  await tick(60_000);
  assert.deepEqual(commands.filter(cmd => cmd.startsWith('refresh_')).sort(), [
    'refresh_codex_account', 'refresh_cursor_account',
  ]);
  assert.equal(window.localStorage.getItem('quota.accounts.retired'), retiredSettings);
});
