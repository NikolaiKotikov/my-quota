import assert from 'node:assert/strict';
import { test } from 'node:test';
import { act } from 'react';
import { mount } from './mountApp.mjs';

const codex = { id: 'c', email: 'dev@example.org', authMode: 'oauth', quota: {} };
const list = (...accounts) => () => ({ accounts, unreadableCount: 0 });
const dashboard = '.page-header [aria-label="Dashboard"]';
const add = '.page-header [aria-label="Add account"]';
const settings = '.page-header [aria-label="Settings"]';
const accounts = '[aria-label="View all accounts"]';
const connect = '[data-row="codex"] button:first-child';
const importLocal = '[data-row="codex"] button:last-child';

function assertButtons(container, labels) {
  const buttons = [...document.querySelectorAll(container + ' button')];
  assert.deepEqual(buttons.map(b => b.getAttribute('aria-label')), labels);
  for (const button of buttons) {
    assert.equal(button.textContent, '');
    assert.ok(button.querySelector('svg'));
  }
}

// happy-dom has no layout engine. Record which element React brought into view.
function trackScroll(t) {
  const targets = [];
  t.mock.method(window.HTMLElement.prototype, 'scrollIntoView', function () { targets.push(this); });
  return targets;
}

test('page and provider headers use direct icon actions and always return to Dashboard', async (t) => {
  const { click, find } = await mount(t, { list_codex_accounts: list(codex) }, win => {
    win.localStorage.setItem('quota.sidebarCollapsed', 'true');
  });
  assert.equal(window.localStorage.getItem('quota.sidebarCollapsed'), null);
  assert.equal(find('aside'), null);
  const actions = ['Refresh all accounts', 'Add account', 'Settings'];
  assertButtons('.page-header', actions);
  assertButtons('.provider-section__header', ['Refresh Codex accounts', 'View all accounts', 'Collapse Codex']);
  await click('[aria-label="Collapse Codex"]');
  assert.equal(find('[aria-label="Expand Codex"]').getAttribute('aria-expanded'), 'false');
  await click(accounts);
  assertButtons('.page-header', [...actions, 'Dashboard']);
  assert.equal(find('h1').textContent, 'Codex Accounts');
  await click(settings);
  assertButtons('.page-header', ['Dashboard']);
  assert.ok(find(dashboard + ':last-child'));
  await click(dashboard);
  assert.equal(find('h1').textContent, 'Dashboard');
  await click(add);
  assertButtons('.page-header', ['Settings', 'Dashboard']);
  assert.equal(find('.integration-row--highlighted'), null);
  await click(dashboard);
  assert.equal(find('h1').textContent, 'Dashboard');
});

test('Dashboard remembers scroll across multiple screens, provider shortcuts highlight the correct integration', async (t) => {
  const { click, find, tick } = await mount(t, { list_codex_accounts: list(codex) });
  const targets = trackScroll(t);
  find('.dashboard-view').scrollTop = 317;
  await click(accounts);
  await click(add);
  const row = find('[data-row="codex"]');
  assert.equal(targets.at(-1), row);
  assert.equal(find('.integration-row--highlighted'), row);
  await tick(2000);
  assert.equal(find('.integration-row--highlighted'), null);
  await click(settings);
  await click(dashboard);
  assert.equal(find('.dashboard-view').scrollTop, 317);
});

test('Integrations reveals the active form and error, then returns to the row on cancellation', async (t) => {
  const { click, find } = await mount(t, {
    codex_oauth_login_start: () => ({ loginId: 'login', authUrl: 'https://example.org' }),
    codex_oauth_login_complete: () => { throw new Error('Try signing in again'); },
  });
  const targets = trackScroll(t);
  await click(add);
  await click(connect);
  assert.equal(targets.at(-1), find('.auth-panel'));
  await click('.auth-panel .button-primary');
  assert.equal(targets.at(-1), find('.account-panel__error'));
  assert.match(targets.at(-1).textContent, /Try signing in again/);
  await click('.auth-panel button:last-child');
  assert.equal(find('.auth-panel, .account-panel__error'), null);
  assert.equal(targets.at(-1), find('[data-row="codex"]'));
});

test('a successful import reveals the provider without undoing collapse or visibility preferences', async (t) => {
  const { click, find } = await mount(t, {
    list_cursor_accounts: list({ id: 'a', email: 'test@example.org' }),
    import_codex_from_local: () => codex,
  }, win => win.localStorage.setItem('quota.collapsedProviders', '["codex"]'));
  const targets = trackScroll(t);
  await click(add);
  await click(importLocal);
  assert.equal(targets.at(-1), find('[data-provider="codex"]'));
  assert.ok(find('[aria-label="Expand Codex"]'));
  await click(settings);
  await click('[aria-label="Hide Codex from dashboard"]');
  await click(dashboard);
  find('.dashboard-view').scrollTop = 75;
  await click(add);
  await click(importLocal);
  assert.equal(find('[data-provider="codex"]'), null);
  assert.equal(find('.dashboard-view').scrollTop, 75);
});

test('Cursor opens its verification link and completes the login without a second usage request', async (t) => {
  const account = { id: 'user', email: 'work@example.org', totalPercent: 35 };
  const verificationUri = 'https://cursor.com/loginDeepControl?uuid=test';
  const opened = [];
  const { click, find, commands } = await mount(t, {
    cursor_oauth_login_start: () => ({ loginId: 'cursor-login', verificationUri }),
    open_external_url: ({ url }) => opened.push(url),
    cursor_oauth_login_complete: ({ loginId }) => {
      assert.equal(loginId, 'cursor-login');
      return account;
    },
  });
  const targets = trackScroll(t);
  await click(add);
  assert.deepEqual([...document.querySelectorAll('.integration-row h2')].map(el => el.textContent), ['Codex', 'Cursor']);
  await click('[data-row="cursor"] button');
  await click('[data-auth="cursor"] button:first-child');
  assert.deepEqual(opened, [verificationUri]);
  await click('[data-auth="cursor"] .button-primary');
  assert.equal(find('h1').textContent, 'Dashboard');
  assert.equal(targets.at(-1), find('[data-provider="cursor"]'));
  assert.match(find('.usage-card').textContent, /work@example.org.*65% left/);
  assert.ok(!commands.includes('refresh_cursor_account'));
});

for (const revisit of [false, true]) {
  test('an import cannot redirect after leaving Integrations' + (revisit ? ' and returning' : ''), async (t) => {
    const pending = Promise.withResolvers();
    const { click, find } = await mount(t, { import_codex_from_local: () => pending.promise });
    await click(add);
    await click(importLocal);
    await click(settings);
    if (revisit) {
      await click(dashboard);
      await click(add);
    }
    await act(() => pending.resolve(codex));
    assert.equal(find('h1').textContent, revisit ? 'Integrations' : 'Settings');
    await click(dashboard);
    assert.ok(find('[data-provider="codex"]'));
  });
}

test('showing another login panel within Integrations does not invalidate a pending import', async (t) => {
  const login = Promise.withResolvers();
  const pending = Promise.withResolvers();
  const { click, find } = await mount(t, {
    cursor_oauth_login_start: () => login.promise,
    import_codex_from_local: () => pending.promise,
  });
  const targets = trackScroll(t);
  await click(add);
  await click('[data-row="cursor"] button');
  await click(importLocal);
  await act(() => login.resolve({ loginId: 'cursor' }));
  assert.equal(targets.at(-1), find('[data-auth="cursor"]'));
  await act(() => pending.resolve(codex));
  assert.equal(find('h1').textContent, 'Dashboard');
  assert.equal(targets.at(-1), find('[data-provider="codex"]'));
});

test('failed reauthentication reveals the error on the current page, including a repeated failure', async (t) => {
  const { click, find } = await mount(t, {
    list_codex_accounts: list({ ...codex, requiresReauthentication: true }),
    codex_oauth_login_start: () => { throw new Error('Cannot start sign-in'); },
  });
  const targets = trackScroll(t);
  for (const title of ['Dashboard', 'Codex Accounts']) {
    if (title !== 'Dashboard') await click(accounts);
    await click('.reauthentication-alert button');
    assert.equal(find('h1').textContent, title);
    assert.equal(targets.at(-1), find('.account-panel__error'));
    assert.equal(targets.at(-1).textContent, 'Cannot start sign-in');
  }
});
