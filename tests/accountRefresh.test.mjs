import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emit } from '@tauri-apps/api/event';
import { act } from 'react';
import { DEFAULT_SETTINGS, nextRefreshAt, supportsRefresh } from '../src/data/accountRefresh.ts';
import { mount } from './mountApp.mjs';

const codex = (id, extra = {}) => ({ id, email: id + '@example.org', authMode: 'oauth', quota: {}, ...extra });
const list = (...accounts) => () => ({ accounts, unreadableCount: 0 });
const prefs = (win, settings, provider = 'codex') =>
  win.localStorage.setItem('quota.accounts.' + provider, JSON.stringify(settings));
const enabled = { enabled: true, intervalSeconds: 30 };
const menu = 'button[aria-label="Codex account settings"]';
const toggle = '.refresh-popover [role="switch"]';
const refresh = 'button[aria-label="Refresh Codex account"]';
const pin = 'button[aria-label="Pin account to dashboard"]';
const unpin = 'button[aria-label="Unpin account from dashboard"]';
const viewAll = '.provider-section__actions [aria-label="View all accounts"]';
const dashboard = '.page-header [aria-label="Dashboard"]';
const settings = '.page-header [aria-label="Settings"]';
const bulk = '.page-header [aria-label="Refresh all accounts"]';
const sectionRefresh = '.provider-section__actions [aria-label="Refresh Codex accounts"]';

function assertRefreshingHeader(selector) {
  const expected = selector && document.querySelector(selector);
  if (selector) assert.ok(expected, selector);
  for (const button of document.querySelectorAll('.header-button')) {
    const label = button.getAttribute('aria-label');
    assert.equal(!!button.querySelector('svg.account-spinner'), button === expected, label);
    assert.equal(button.getAttribute('aria-busy') === 'true', button === expected, label);
  }
}

test('absolute deadlines use seconds or milliseconds, prefer a newer attempt, and pause when required', () => {
  const ms = 1_798_000_000_000;
  const account = codex('a', { usageUpdatedAt: ms / 1000 });
  assert.equal(nextRefreshAt(account, enabled, undefined, false), ms + 30_000);
  assert.equal(nextRefreshAt({ ...account, usageUpdatedAt: ms }, enabled, undefined, false), ms + 30_000);
  assert.equal(nextRefreshAt(account, enabled, ms + 900, false), ms + 30_900);
  assert.equal(nextRefreshAt(account, DEFAULT_SETTINGS, undefined, true), 0);
  assert.equal(nextRefreshAt(account, DEFAULT_SETTINGS, undefined, false), Infinity);
  assert.equal(nextRefreshAt(account, { ...enabled, unpinned: true }, undefined, true), Infinity);
  assert.equal(nextRefreshAt({ ...account, requiresReauthentication: true }, enabled, undefined, false), Infinity);
  assert.equal(supportsRefresh('codex', { ...account, authMode: 'apikey' }), false);
  assert.equal(supportsRefresh('opencodeGo', { id: 'key' }), true);
});

test('legacy preferences reset once, all supported accounts start pinned, cached cards render during refresh', async (t) => {
  const pending = Promise.withResolvers();
  const calls = [];
  const { find, click, tick } = await mount(t, {
    list_codex_accounts: list(codex('a'), codex('b'), codex('c'), codex('d', { authMode: 'apikey' })),
    refresh_codex_account: ({ accountId }) => {
      calls.push(accountId);
      return accountId === 'a' ? pending.promise : codex(accountId);
    },
  }, (win) => {
    win.localStorage.setItem('quota.autoRefreshEnabled', 'true');
    win.localStorage.setItem('quota.autoRefreshIntervalSeconds', '30');
    win.localStorage.setItem('quota.pinnedAccounts', '["b"]');
  });
  assert.deepEqual(calls, ['a', 'b', 'c']);
  assert.equal(document.querySelectorAll('.usage-card').length, 4);
  assert.equal(document.querySelectorAll(menu).length, 4);
  assert.equal(document.querySelectorAll(refresh).length, 3);
  assert.ok(find(refresh).disabled);
  assert.ok(find(refresh + ' .account-spinner'));
  assertRefreshingHeader(null);
  assert.equal(find(refresh).textContent, '');
  assert.equal(find('[aria-label^="Remove"], .usage-card__pin'), null);
  assert.equal(window.localStorage.getItem('quota.autoRefreshEnabled'), null);
  assert.equal(window.localStorage.getItem('quota.autoRefreshIntervalSeconds'), null);
  assert.equal(window.localStorage.getItem('quota.pinnedAccounts'), null);
  await click(menu);
  assert.equal(find(toggle).checked, false);
  assert.equal(find('.refresh-popover select').value, '120');
  assert.equal(find('.refresh-popover select').disabled, true);
  await act(() => pending.resolve(codex('a', { plan: 'team' })));
  assert.match(find('.usage-card').textContent, /Team/);
  await click(settings);
  assert.doesNotMatch(find('.page-stack').textContent, /Automatically refresh|Shorter intervals/);
  await click(dashboard);
  await tick(120_000);
  assert.deepEqual(calls, ['a', 'b', 'c']);
});

test('the menu saves presets, closes on Escape or outside click and only changes its own card', async (t) => {
  const calls = [];
  const { find, click, tick } = await mount(t, {
    list_codex_accounts: list(codex('a'), codex('b')),
    refresh_codex_account: ({ accountId }) => { calls.push(accountId); return codex(accountId); },
  });
  await click(menu);
  await click(toggle);
  const select = find('.refresh-popover select');
  assert.deepEqual([...select.options].map((option) => Number(option.value)), [30, 60, 120, 300, 600, 900, 1800, 3600]);
  await act(() => {
    select.value = '60';
    select.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
  assert.equal(find(refresh).title, 'Auto refresh every 1 minute');
  assert.equal(document.querySelectorAll('.usage-card__refresh--active').length, 1);
  await click(toggle);
  assert.equal(select.value, '60');
  assert.ok(select.disabled);
  await click(toggle);
  await act(() => document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' })));
  assert.equal(find('.refresh-popover'), null);
  assert.equal(document.activeElement, find(menu));
  assert.deepEqual(JSON.parse(window.localStorage.getItem('quota.accounts.codex')), {
    a: { enabled: true, unpinned: false, intervalSeconds: 60 },
  });
  await click(viewAll);
  await click(menu);
  assert.equal(find('.refresh-popover select').value, '60');
  await act(() => document.body.dispatchEvent(new window.PointerEvent('pointerdown', { bubbles: true })));
  assert.equal(find('.refresh-popover'), null);
  await tick(59_999);
  assert.deepEqual(calls, ['a', 'b']);
  await tick(1);
  assert.deepEqual(calls, ['a', 'b', 'a']);
});

test('separate intervals survive hidden providers, collapsed sections, navigation, sleep and tray restore', async (t) => {
  const calls = [];
  const { click, tick } = await mount(t, {
    list_codex_accounts: list(codex('a'), codex('b')),
    list_claude_accounts: list(codex('a')),
    refresh_codex_account: ({ accountId }) => { calls.push(accountId); return codex(accountId); },
    refresh_claude_account: () => { calls.push('claude'); return codex('a'); },
  }, (win) => {
    prefs(win, { a: enabled, b: { ...enabled, intervalSeconds: 60 } });
    win.localStorage.setItem('quota.hiddenProviders', '["codex"]');
    win.localStorage.setItem('quota.collapsedProviders', '["claude"]');
  });
  assert.equal(document.querySelector('.usage-card'), null);
  assert.deepEqual(calls, ['a', 'b', 'claude']);
  await click(settings);
  await tick(30_000);
  assert.deepEqual(calls.splice(3), ['a']);
  await tick(30_000);
  assert.deepEqual(calls.splice(3), ['a', 'b']);
  t.mock.timers.setTime(Date.now() + 3_600_000);
  await act(() => emit('refresh-due'));
  assert.deepEqual(calls.splice(3), ['a', 'b']);
  await act(() => window.dispatchEvent(new window.Event('focus')));
  await act(() => document.dispatchEvent(new window.Event('visibilitychange')));
  await click(dashboard);
  assert.equal(calls.length, 3);
});

test('the native alarm follows the nearest deadline and is cancelled when the last timer stops', async (t) => {
  const alarms = [];
  let calls = 0;
  const { click, tick } = await mount(t, {
    list_codex_accounts: list(codex('a')),
    refresh_codex_account: () => { calls++; return codex('a'); },
    set_refresh_alarm: ({ deadlineMs }) => { alarms.push(deadlineMs); },
  });
  globalThis.isTauri = true;
  t.after(() => { delete globalThis.isTauri; });
  const now = Date.now();
  await click(menu);
  await tick(20_000);
  await click(toggle);
  assert.deepEqual(alarms, [now + 120_000]);
  t.mock.timers.setTime(now + 120_000);
  await act(() => emit('refresh-due'));
  await tick(0);
  assert.equal(calls, 2);
  assert.equal(alarms.at(-1), now + 240_000);
  await click(toggle);
  assert.equal(alarms.at(-1), null);
  await tick(120_000);
  await act(() => emit('refresh-due'));
  assert.equal(calls, 2);
});

test('unpin pauses the schedule, manual refresh works and re-pinning uses the remaining interval', async (t) => {
  let count = 0;
  const { click, find, tick } = await mount(t, {
    list_codex_accounts: list(codex('a')),
    refresh_codex_account: () => { count++; return codex('a'); },
  }, (win) => prefs(win, { a: { ...enabled, unpinned: true } }));
  assert.equal(count, 0);
  assert.equal(find('.dashboard-grid__empty').textContent, 'No pinned accounts');
  await click(viewAll);
  await click(menu);
  assert.ok(find(toggle).checked);
  assert.match(find('.refresh-popover').textContent, /Paused until pinned/);
  assert.equal(find('.usage-card__refresh--active'), null);
  await click(menu);
  await tick(180_000);
  assert.equal(count, 0);
  await click(refresh);
  await tick(15_000);
  await click(pin);
  await tick(14_999);
  assert.equal(count, 1);
  await tick(1);
  assert.equal(count, 2);
  await click(unpin);
  await tick(50_000);
  assert.equal(count, 2);
  await click(pin);
  assert.equal(count, 3);
});

test('concurrent requests are per account, bulk refresh skips in-flight cards and keeps both results', async (t) => {
  const first = Promise.withResolvers();
  const calls = [];
  const { click, find, tick } = await mount(t, {
    list_codex_accounts: list(codex('a'), codex('b')),
    refresh_codex_account: ({ accountId }) => {
      calls.push(accountId);
      return accountId === 'a' ? first.promise : codex('b', { plan: 'team' });
    },
  }, (win) => prefs(win, { a: enabled }));
  assert.ok(find(refresh).disabled);
  assert.ok(!document.querySelectorAll(refresh)[1].disabled);
  await click(bulk);
  assertRefreshingHeader(null);
  await tick(40_000);
  await act(() => emit('tray-refresh-requested'));
  assert.deepEqual(calls, ['a', 'b', 'b', 'b']);
  await act(() => first.resolve(codex('a', { plan: 'pro' })));
  assert.deepEqual([...document.querySelectorAll('.plan-badge')].map((badge) => badge.textContent), ['Pro', 'Team']);
  assert.equal(find('.account-spinner'), null);
  await tick(29_999);
  assert.equal(calls.length, 4);
  await tick(1);
  assert.equal(calls.at(-1), 'a');
});

test('card, scheduled and tray refreshes spin the card without activating headers', async (t) => {
  const responses = { list_codex_accounts: list(codex('a')) };
  const { click, tick, find } = await mount(t, responses, win => prefs(win, { a: enabled }));
  for (const start of [() => click(refresh), () => tick(30_000), () => act(() => emit('tray-refresh-requested'))]) {
    const request = Promise.withResolvers();
    responses.refresh_codex_account = () => request.promise;
    await start();
    assert.ok(find(refresh + ' .account-spinner'));
    assertRefreshingHeader(null);
    await act(() => request.resolve(codex('a')));
    assert.ok(!find('.account-spinner'));
  }
});

test('motion changes during a refresh keep the header and card busy', async (t) => {
  const request = Promise.withResolvers();
  const responses = { list_codex_accounts: list(codex('a')) };
  const { click, find } = await mount(t, responses);
  responses.refresh_codex_account = () => request.promise;
  await click(bulk);
  for (const [motion, animation] of [['reduce', 'none'], ['no-preference', 'spin']]) {
    window.happyDOM.settings.device.prefersReducedMotion = motion;
    // happy-dom checks media queries on resize.
    await act(() => window.dispatchEvent(new window.Event('resize')));
    assert.equal(document.documentElement.style.getPropertyValue('--account-spinner-name'), animation);
    assertRefreshingHeader(bulk);
    assert.equal(find(refresh).getAttribute('aria-busy'), 'true');
  }
  await act(() => request.resolve(codex('a')));
});

test('section and accounts page keep their own refresh progress across navigation', async (t) => {
  const sectionRequest = Promise.withResolvers();
  const pageRequest = Promise.withResolvers();
  const responses = { list_codex_accounts: list(codex('a'), codex('b')) };
  const { click, find } = await mount(t, responses);
  responses.refresh_codex_account = ({ accountId }) => accountId === 'a' ? sectionRequest.promise : codex('b');
  await click(sectionRefresh);
  assertRefreshingHeader(sectionRefresh);
  assert.equal(find(sectionRefresh).disabled, false);
  await click(viewAll);
  assertRefreshingHeader(null);
  assert.ok(find(refresh + ' .account-spinner'));

  responses.refresh_codex_account = () => pageRequest.promise;
  await click(bulk);
  assertRefreshingHeader(bulk);
  assert.equal(document.querySelectorAll(refresh + ' .account-spinner').length, 2);
  await click(dashboard);
  assertRefreshingHeader(sectionRefresh);
  await act(() => sectionRequest.resolve(codex('a')));
  assertRefreshingHeader(null);
  await click(viewAll);
  assertRefreshingHeader(bulk);
  await act(() => pageRequest.reject(new Error('Offline')));
  assertRefreshingHeader(null);
  assert.ok(!find('.account-spinner'));
});

test('Dashboard keeps spinning until both overlapping bulk refreshes finish', async (t) => {
  const first = Promise.withResolvers();
  const second = Promise.withResolvers();
  const responses = { list_codex_accounts: list(codex('a')), list_claude_accounts: list(codex('b')) };
  const { click, find, commands } = await mount(t, responses);
  responses.refresh_codex_account = () => first.promise;
  await click(bulk);
  assertRefreshingHeader(bulk);
  assert.equal(find(bulk).disabled, false);
  responses.refresh_claude_account = () => second.promise;
  await click(bulk);
  assert.equal(find(bulk).disabled, true);
  assert.equal(commands.filter(cmd => cmd === 'refresh_codex_account').length, 2); // Startup and first click.
  await act(() => second.resolve(codex('b')));
  assertRefreshingHeader(bulk);
  await act(() => first.resolve(codex('a')));
  assertRefreshingHeader(null);
});

test('manual card, section, dashboard and tray refresh restart the interval including unpinned accounts in bulk', async (t) => {
  const calls = [];
  const { click, tick } = await mount(t, {
    list_codex_accounts: list(codex('a'), codex('b')),
    refresh_codex_account: ({ accountId }) => { calls.push(accountId); return codex(accountId); },
  }, (win) => prefs(win, { a: enabled, b: { unpinned: true } }));
  for (const action of [refresh, '.provider-section__actions button', bulk, 'tray']) {
    await tick(29_000);
    if (action === 'tray') await act(() => emit('tray-refresh-requested'));
    else await click(action);
  }
  assert.deepEqual(calls, ['a', 'a', 'a', 'b', 'a', 'b', 'a', 'b']);
  await tick(29_999);
  assert.equal(calls.length, 8);
  await tick(1);
  assert.deepEqual(calls.slice(8), ['a']);
});

test('errors preserve usage, retry after one interval, honor provider cooldown and pause for reauthentication', async (t) => {
  let count = 0;
  const account = codex('a', { quota: { hourlyRemainingPercent: 75, hourlyWindowMinutes: 300 } });
  const { tick, find } = await mount(t, {
    list_codex_accounts: list(account),
    refresh_codex_account: () => {
      count++;
      if (count === 1) throw new Error('Offline');
      if (count === 2) return { ...account, quotaQueryLastError: 'Rate limited', retryAtMs: Date.now() + 90_000 };
      return { ...account, requiresReauthentication: true };
    },
  }, (win) => prefs(win, { a: enabled }));
  assert.match(find('.usage-card').textContent, /75%.*Offline/);
  await tick(29_999);
  assert.equal(count, 1);
  await tick(1);
  assert.equal(count, 2);
  await tick(89_999);
  assert.equal(count, 2);
  await tick(1);
  assert.ok(find('.reauthentication-alert'));
  assert.equal(find('.usage-card__refresh--active'), null);
  await tick(300_000);
  assert.equal(count, 3);
});

test('delete clears preferences only on success, re-adding starts pinned and disabled', async (t) => {
  const responses = {
    list_codex_accounts: list(codex('a')),
    delete_codex_account: () => { throw new Error('Delete failed'); },
    import_codex_from_local: () => codex('a'),
  };
  const { click, find, tick } = await mount(t, responses, (win) => prefs(win, { a: { ...enabled, unpinned: true } }));
  const remove = '[aria-label="Remove Codex account"]';
  await click(viewAll);
  await click(remove);
  assert.ok(find(pin));
  assert.ok(window.localStorage.getItem('quota.accounts.codex'));
  responses.delete_codex_account = () => {};
  await click(remove);
  assert.equal(window.localStorage.getItem('quota.accounts.codex'), null);
  await click('.page-header [aria-label="Add account"]');
  const row = [...document.querySelectorAll('.integration-row')].find(el => el.querySelector('h2').textContent === 'Codex');
  await act(() => row.querySelector('button:last-child').click());
  await tick(1000);
  await click(menu);
  assert.equal(find(toggle).checked, false);
  assert.equal(find('.refresh-popover select').value, '120');
});

test('all eight providers support individual refresh and expose consistent actions in both views', async (t) => {
  const providers = {
    github_copilot: { githubLogin: 'dev', usage: {} },
    codex: codex('test'),
    antigravity: { email: 'dev', credits: [], quota: { geminiFiveHour: {}, geminiWeekly: {}, thirdPartyFiveHour: {}, thirdPartyWeekly: {} } },
    claude: codex('test'),
    kiro: codex('test'),
    cursor: { email: 'dev' },
    grok: { email: 'dev', quota: { productUsage: [] } },
    opencode_go: { label: 'Work', usage: { fiveHour: {}, weekly: {}, monthly: {} } },
  };
  const commands = [];
  const responses = {};
  for (const [key, account] of Object.entries(providers)) {
    const row = { ...account, id: key };
    responses['list_' + key + '_accounts'] = list(row);
    responses['refresh_' + key + '_account'] = ({ accountId }) => {
      commands.push([key, accountId]);
      return row;
    };
  }
  const { click, find } = await mount(t, responses);
  assert.deepEqual(commands.splice(0), Object.keys(providers).map(key => [key, key]));
  for (const key of Object.keys(providers)) {
    const section = `[aria-labelledby="${key.replaceAll('_', '-')}-section-title"]`;
    assert.equal(find(section + ' .usage-card__actions').children.length, 2);
    await click(section + ' .usage-card__refresh');
    await click(section + ' ' + viewAll);
    assert.equal(find('.usage-card__actions').children.length, 4);
    await click('.usage-card__refresh');
    assert.deepEqual(commands.splice(0), [[key, key], [key, key]]);
    await click(dashboard);
  }
});

test('a saved rate limit delays a single startup refresh even with auto refresh off and blocks manual requests', async (t) => {
  const calls = [];
  const { click, tick, find } = await mount(t, {
    list_codex_accounts: () => list(codex('a', { retryAtMs: Date.now() + 60_000 }), codex('b'))(),
    refresh_codex_account: ({ accountId }) => { calls.push(accountId); return codex(accountId); },
  });
  assert.deepEqual(calls, ['b']);
  assert.ok(find(refresh).disabled);
  await click(bulk);
  assert.deepEqual(calls, ['b', 'b']);
  await click(settings);
  await tick(59_999);
  assert.equal(calls.length, 2);
  await tick(1);
  assert.deepEqual(calls, ['b', 'b', 'a']);
  await tick(300_000);
  assert.equal(calls.length, 3);
  await click(dashboard);
  assert.ok(!find(refresh).disabled);
});

test('unpinning cancels deferred startup refresh and a manual cooldown ends without a new request', async (t) => {
  let calls = 0;
  const { click, tick, find } = await mount(t, {
    list_codex_accounts: () => list(codex('a', { retryAtMs: Date.now() + 60_000 }))(),
    refresh_codex_account: () => { calls++; return codex('a'); },
  });
  await click(viewAll);
  await click(unpin);
  await tick(60_000);
  assert.equal(calls, 0);
  assert.equal(find(refresh).disabled, false);
  await click(pin);
  assert.equal(calls, 0);
  await click(refresh);
  assert.equal(calls, 1);
});

test('a quota request failing after Codex sign-in leaves authorization restored and keeps the configured schedule', async (t) => {
  let calls = 0;
  const { click, tick, find } = await mount(t, {
    list_codex_accounts: list(codex('a', { requiresReauthentication: true })),
    codex_oauth_login_start: () => ({ loginId: 'login', authUrl: 'https://example.org' }),
    codex_oauth_login_complete: () => codex('a'),
    refresh_codex_account: () => {
      if (++calls === 1) throw new Error('Offline after sign-in');
      return codex('a', { plan: 'team' });
    },
  }, (win) => prefs(win, { a: enabled }));
  assert.equal(calls, 0);
  await click('.reauthentication-alert button');
  await click('.auth-panel .button-primary');
  assert.match(find('.usage-card').textContent, /Offline after sign-in/);
  assert.equal(find('.reauthentication-alert'), null);
  assert.equal(calls, 1);
  await tick(30_000);
  assert.equal(calls, 2);
  assert.match(find('.usage-card').textContent, /Team/);
  assert.equal(find('.usage-card__error'), null);
});
