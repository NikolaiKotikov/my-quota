import assert from 'node:assert/strict';
import { test } from 'node:test';
import { act } from 'react';
import { empty, mount } from './mountApp.mjs';

const codex = { id: 'c', email: 'dev@example.org', authMode: 'oauth', quota: {} };
const cursor = { id: 'a', email: 'test@example.org', totalPercent: 30 };
const spinner = '.dashboard-view [role="status"] .account-spinner';
const card = '.dashboard-view .usage-card';
const warning = '.account-load-warning';

test('fast startup never flashes an empty state or a spinner', async (t) => {
  const last = Promise.withResolvers();
  const { find, tick, tray } = await mount(t, {
    list_codex_accounts: () => ({ accounts: [codex], unreadableCount: 0 }),
    list_cursor_accounts: () => last.promise,
  });
  await tick(149);
  assert.equal(find('.empty-state, .account-spinner, .usage-card'), null);
  assert.ok(find('.page-header button:disabled'));
  assert.equal(tray.length, 0);
  await act(() => last.resolve(empty));
  assert.match(find(card).textContent, /dev@example.org/);
  await tick(1000);
  assert.equal(find('.empty-state, .account-spinner'), null);
  assert.equal(tray[0].accountStatus, 'ready');
  assert.equal(tray[0].rows.length, 1);
});

test('the Dashboard keeps the spinner for 750 ms while tray data is already available', async (t) => {
  const last = Promise.withResolvers();
  const { find, tick, tray } = await mount(t, {
    list_codex_accounts: () => last.promise,
    list_cursor_accounts: () => ({ accounts: [cursor], unreadableCount: 0 }),
  });
  await tick(150);
  assert.ok(find(spinner));
  await act(() => last.resolve({ accounts: [codex], unreadableCount: 0 }));
  assert.equal(tray[0].rows.length, 2);
  await tick(749);
  assert.ok(find(spinner));
  assert.equal(find(card), null);
  await tick(1);
  assert.equal(find(spinner), null);
  assert.equal(document.querySelectorAll(card).length, 2);
});

test('the spinner waits for a slow final provider before confirming an empty list', async (t) => {
  const last = Promise.withResolvers();
  const { find, tick } = await mount(t, { list_cursor_accounts: () => last.promise });
  await tick(150);
  await tick(1000);
  assert.ok(find(spinner));
  assert.equal(find('.empty-state'), null);
  await act(() => last.resolve(empty));
  assert.equal(find(spinner), null);
  assert.match(find('.empty-state').textContent, /No connected accounts yet/);
});

test('navigation and Appearance stay available while counts and account actions wait for local reads', async (t) => {
  const last = Promise.withResolvers();
  const { find, click, tick } = await mount(t, { list_cursor_accounts: () => last.promise });
  await tick(150);
  await click('.page-header [aria-label="Add account"]');
  assert.equal(find('.integration-list button:enabled'), null);
  assert.equal(document.querySelectorAll('.integration-row span').length, 2);
  for (const status of document.querySelectorAll('.integration-row span')) {
    assert.equal(status.textContent, 'Loading…');
  }
  await click('.page-header [aria-label="Settings"]');
  await click('[aria-label="Theme"] button:last-child');
  await act(() => last.resolve(empty));
  assert.equal(find('[aria-label="Theme"] button:last-child').getAttribute('aria-pressed'), 'true');
  await click('.page-header [aria-label="Dashboard"]');
  assert.ok(find('.empty-state'));
});

test('partial reads keep cards and retry only re-reads failed providers', async (t) => {
  const retry = Promise.withResolvers();
  const responses = {
    list_codex_accounts: () => ({ accounts: [codex], unreadableCount: 1 }),
    list_cursor_accounts: () => { throw new Error('Index not readable'); },
  };
  const { commands, tray, find, click } = await mount(t, responses);
  assert.match(find(warning).textContent, /Codex.*1 account file.*Cursor.*Index not readable/);
  assert.ok(find(card));
  assert.equal(tray.at(-1).accountStatus, 'partial');
  responses.list_codex_accounts = () => retry.promise;
  responses.list_cursor_accounts = () => empty;
  const beforeRetry = commands.length;
  await click(warning + ' button');
  assert.deepEqual(commands.slice(beforeRetry).sort(), ['list_codex_accounts', 'list_cursor_accounts']);
  assert.ok(find(warning + ' button:disabled .account-spinner'));
  assert.ok(find(card));
  assert.equal(find(spinner), null);
  await act(() => retry.resolve({ accounts: [codex], unreadableCount: 0 }));
  assert.equal(find(warning), null);
  assert.equal(tray.at(-1).accountStatus, 'ready');
});

test('unreadable accounts never count as a confirmed empty list', async (t) => {
  const responses = { list_cursor_accounts: () => ({ accounts: [], unreadableCount: 1 }) };
  const { find, click, tray } = await mount(t, responses);
  assert.ok(find(warning));
  assert.equal(find('.empty-state'), null);
  assert.equal(tray.at(-1).accountStatus, 'partial');
  responses.list_cursor_accounts = () => empty;
  await click(warning + ' button');
  assert.ok(find('.empty-state'));
});

test('an ordinary refresh keeps visible cards, including when the index read fails', async (t) => {
  const refresh = Promise.withResolvers();
  const responses = { list_codex_accounts: () => ({ accounts: [codex], unreadableCount: 0 }) };
  const { find, click, tick, commands } = await mount(t, responses);
  responses.list_codex_accounts = () => refresh.promise;
  await click('.page-header [aria-label="Refresh all accounts"]');
  await tick(1000);
  assert.deepEqual(commands.slice(2), ['refresh_codex_account', 'list_codex_accounts']);
  assert.ok(find('.page-header [aria-busy="true"] .account-spinner'));
  assert.ok(!find('.provider-section .account-spinner'));
  assert.equal(find(spinner), null);
  assert.ok(find(card));
  await act(() => refresh.reject('Could not read account index'));
  assert.ok(!find('.header-button .account-spinner'));
  assert.ok(find(card));
  assert.ok(find(warning));
});

test('a delayed timer batched with completion cannot bring back the loading screen', async (t) => {
  const last = Promise.withResolvers();
  const { find } = await mount(t, { list_codex_accounts: () => last.promise });
  await act(async () => {
    last.resolve({ accounts: [codex], unreadableCount: 0 });
    // Let the IPC promise settle before delivering the overdue timer in the same render.
    await new Promise(resolve => setImmediate(resolve));
    t.mock.timers.tick(150);
  });
  assert.ok(find(card));
  assert.equal(find(spinner), null);
});

test('removing the last readable account keeps the warning and shows independent action errors', async (t) => {
  const responses = {
    list_codex_accounts: () => ({ accounts: [codex], unreadableCount: 1 }),
    delete_codex_account: () => { throw new Error('Removal failed'); },
  };
  const { find, click } = await mount(t, responses);
  await click('.provider-section__actions [aria-label="View all accounts"]');
  await click('[aria-label="Remove Codex account"]');
  assert.ok(find(warning));
  assert.match(find('.account-panel__error').textContent, /Removal failed/);
  responses.delete_codex_account = () => {};
  responses.list_codex_accounts = () => ({ accounts: [], unreadableCount: 1 });
  await click('[aria-label="Remove Codex account"]');
  assert.ok(find(warning));
  assert.equal(find('.empty-state, .usage-card'), null);
  assert.doesNotMatch(find('.account-view-toolbar').textContent, /Total accounts/);
});

test('an import that repairs a broken account clears the warning after a local check', async (t) => {
  const responses = {
    list_codex_accounts: () => ({ accounts: [], unreadableCount: 1 }),
    import_codex_from_local: () => codex,
  };
  const { find, click, commands, tray } = await mount(t, responses);
  await click('.page-header [aria-label="Add account"]');
  responses.list_codex_accounts = () => ({ accounts: [codex], unreadableCount: 0 });
  const row = [...document.querySelectorAll('.integration-row')].find(el => el.querySelector('h2').textContent === 'Codex');
  await act(() => row.querySelector('button:last-child').click());
  assert.deepEqual(commands.slice(2), ['import_codex_from_local', 'list_codex_accounts']);
  assert.ok(find(card));
  assert.equal(find(warning), null);
  assert.equal(tray.at(-1).accountStatus, 'ready');
});

test('startup clears retired alert preferences and Settings groups launch options under Startup', async (t) => {
  const { click, find } = await mount(t, {
    list_codex_accounts: () => ({ accounts: [codex], unreadableCount: 0 }),
    list_cursor_accounts: () => ({ accounts: [cursor], unreadableCount: 0 }),
  }, (window) => {
    window.localStorage.setItem('quota.notificationsEnabled', 'true');
    window.localStorage.setItem('quota.notificationThreshold', '35');
    window.localStorage.setItem('quota.themeMode', 'light');
  });
  assert.equal(window.localStorage.getItem('quota.notificationsEnabled'), null);
  assert.equal(window.localStorage.getItem('quota.notificationThreshold'), null);
  await click('.page-header [aria-label="Settings"]');
  assert.deepEqual([...document.querySelectorAll('.page-stack h2')].map(h => h.textContent), ['Appearance', 'Startup']);
  assert.equal(find('[aria-label="Theme"] [aria-pressed="true"]').textContent, 'Light');
  assert.ok(find('[aria-label="Show usage as"]'));
  const startup = find('section[aria-labelledby="startup-title"]');
  assert.ok(startup.querySelector('[aria-label="Start at login"]'));
  assert.ok(startup.querySelector('[aria-label="Startup window size"]'));
  assert.ok(find('.provider-order-list'));
  assert.doesNotMatch(find('.page-stack').textContent, /Export JSON|Alert at/);
});

test('a Cursor refresh failure shows a warning on the cached card without offering a disk retry', async (t) => {
  const { find, click, tray } = await mount(t, {
    list_cursor_accounts: () => ({ accounts: [cursor], unreadableCount: 0 }),
    refresh_cursor_account: () => { throw new Error('Refresh failed. Showing saved usage.'); },
  });
  await click('.page-header [aria-label="Refresh all accounts"]');
  assert.match(find(card).textContent, /test@example.org.*70% left.*Refresh failed/);
  assert.equal(find(warning), null);
  assert.equal(tray.at(-1).accountStatus, 'ready');
});
