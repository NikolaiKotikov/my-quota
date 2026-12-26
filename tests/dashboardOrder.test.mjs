import assert from 'node:assert/strict';
import { test } from 'node:test';
import { act } from 'react';
import { empty, mount } from './mountApp.mjs';

const codex = { id: 'c', email: 'dev@example.org', authMode: 'oauth', quota: {} };
const claude = { id: 'a', email: 'test@example.org', authMode: 'oauth', quota: {} };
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

test('arrows swap connected neighbors without moving disconnected providers', async (t) => {
  const last = Promise.withResolvers();
  const { click, find, tray } = await mount(t, {
    list_codex_accounts: listAccounts({ ...codex, quotaQueryLastError: 'Refresh failed' }),
    list_claude_accounts: listAccounts(claude),
    list_cursor_accounts: () => last.promise,
  }, (window) => window.localStorage.setItem('quota.providerOrder', '["claude","antigravity","codex"]'));
  await click(settings);
  assertOrderHidden();
  await act(() => last.resolve(empty));
  assert.deepEqual(providerNames(), ['Claude', 'Codex']);
  assert.match(find('.settings-hint').textContent, /pinned by default/);
  assert.ok(find('[aria-label="Move Claude up"]').disabled);
  assert.ok(find('[aria-label="Move Codex down"]').disabled);

  await click('[aria-label="Move Codex up"]');
  assert.deepEqual(providerNames(), ['Codex', 'Claude']);
  const saved = JSON.parse(window.localStorage.getItem('quota.providerOrder'));
  assert.deepEqual(saved.slice(0, 3), ['codex', 'antigravity', 'claude']);
  assert.match(tray.at(-1).rows[0], /^Codex/);
  await click('[aria-label="Move Codex down"]');
  assert.deepEqual(providerNames(), ['Claude', 'Codex']);
  await click(dashboard);
  const order = (id) => Number(find(`[aria-labelledby="${id}-section-title"]`).style.order);
  assert.ok(order('claude') < order('codex'));
});

test('a hidden provider is visible only while it is the sole connected provider', async (t) => {
  const { click, find } = await mount(t, {
    list_codex_accounts: listAccounts(codex),
    list_claude_accounts: listAccounts(claude),
    import_codex_from_local: () => codex,
  });
  await click(settings);
  await click('[aria-label="Hide Claude from dashboard"]');
  assert.deepEqual(providerNames(), ['Codex', 'Claude']);
  assert.ok(find('[aria-label="Show Claude on dashboard"]'));
  await click(dashboard);
  assert.ok(!find('#claude-section-title'));

  await click('.provider-section__actions [aria-label="View all accounts"]');
  await click('[aria-label="Remove Codex account"]');
  await click(dashboard);
  assert.ok(find('#claude-section-title'));
  assert.equal(window.localStorage.getItem('quota.hiddenProviders'), '["claude"]');
  await click(settings);
  assertOrderHidden();
  await click(dashboard);

  await click('.page-header [aria-label="Add account"]');
  const row = [...document.querySelectorAll('.integration-row')].find(el => el.querySelector('h2').textContent === 'Codex');
  await act(() => row.querySelector('button:last-child').click());
  assert.ok(find('#codex-section-title'));
  assert.ok(!find('#claude-section-title'));
  await click(settings);
  assert.deepEqual(providerNames(), ['Codex', 'Claude']);
  await click('[aria-label="Show Claude on dashboard"]');
  await click(dashboard);
  assert.ok(find('#claude-section-title'));
});
