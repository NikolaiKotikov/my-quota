import assert from 'node:assert/strict';
import { test } from 'node:test';
import { act } from 'react';
import { defaultAccountUrl, isAccountUrl, readBrowserLink } from '../src/data/browserLink.ts';
import { mount } from './mountApp.mjs';

const list = (...accounts) => () => ({ accounts, unreadableCount: 0 });
const account = { id: 'a', email: 'dev@example.org', authMode: 'oauth', quota: {} };
const personal = { id: 'Profile 1', name: 'Личный' };
const work = { id: 'Default', name: 'Work' };
const url = 'https://chatgpt.com/settings/usage';
const custom = 'https://billing.example.org/workspace?report=2&year=2026#plans';
const title = '.usage-card__link';
const menu = 'button[aria-label="Codex account settings"]';
const edit = '.refresh-popover button';
const profileSelect = 'dialog label:has(option[value="Profile 1"]) select';
const browserSelect = 'dialog label:has(option[value="default"]) select';
const address = 'dialog input[type="url"]';
const submit = 'dialog button[type="submit"]';
const stored = () => JSON.parse(window.localStorage.getItem('quota.accounts.codex'));
const saved = (browserLink, key = 'codex') => (win) => {
  win.localStorage.setItem('quota.accounts.' + key, JSON.stringify({
    a: { enabled: true, intervalSeconds: 30, browserLink },
  }));
};

function change(selector, value) {
  return act(() => {
    const input = document.querySelector(selector);
    if (input.tagName === 'SELECT') {
      input.value = value;
      input.dispatchEvent(new window.Event('change', { bubbles: true }));
    } else {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(input, value);
      input.dispatchEvent(new window.Event('input', { bubbles: true }));
    }
  });
}

test('default pages follow provider, API server and plan', () => {
  const defaults = {
    codex: url, cursor: 'https://cursor.com/dashboard/usage', kiro: 'https://app.kiro.dev/account/usage',
    githubCopilot: 'https://github.com/settings/billing', claude: 'https://claude.ai/settings/usage',
    grok: 'https://grok.com/dashboard/usage', antigravity: 'https://antigravity.google.com/',
    opencodeGo: 'https://opencode.ai/workspace',
  };
  for (const [provider, value] of Object.entries(defaults)) {
    assert.equal(defaultAccountUrl(provider, account), value);
  }
  assert.equal(defaultAccountUrl('githubCopilot', { plan: 'business' }), 'https://github.com/settings/copilot/features');
  for (const apiBaseUrl of [undefined, 'https://api.openai.com/v1/']) {
    assert.equal(defaultAccountUrl('codex', { authMode: 'apikey', apiBaseUrl }), 'https://platform.openai.com/usage');
  }
  assert.equal(defaultAccountUrl('codex', { authMode: 'apikey', apiBaseUrl: 'https://custom.example.org' }), '');
});

test('invalid saved links cannot silently become default-browser links', () => {
  for (const value of ['javascript:1', 'file:///tmp/file', 'https:host', 'https:///host', 'http://host',
    'https://user:pass@example.org', 'https://test.org/\nnext', 'https://test.org\\path']) {
    assert.equal(isAccountUrl(value), false, value);
    assert.equal(readBrowserLink({ browser: 'default', url: value }), undefined);
  }
  assert.equal(readBrowserLink({ browser: 'chrome' }), undefined);
  assert.equal(readBrowserLink({ browser: 'chrome', profile: {} }), undefined);
});

test('a first click saves one profile per account id, with no cross-talk between equal emails', async (t) => {
  const opened = [];
  const { click, find, commands } = await mount(t, {
    list_codex_accounts: list(account, { ...account, id: 'b' }),
    list_chrome_profiles: () => [work, personal],
    open_account_url: (args) => opened.push(args),
  });
  assert.equal(find(title).title, 'Configure browser link');
  assert.ok(!commands.includes('list_chrome_profiles'));
  await click(title);
  assert.ok(find('dialog').open);
  assert.equal(find(address).value, url);
  assert.equal(find(browserSelect).value, 'chrome');
  assert.equal(find(profileSelect).value, '');
  assert.ok(find(submit).disabled);
  await change(profileSelect, personal.id);
  await click(submit);
  assert.equal(find('dialog'), null);
  assert.deepEqual(stored().a.browserLink, { browser: 'chrome', profile: personal });
  assert.equal(stored().b, undefined);
  assert.equal(find(title).title, 'Open in Chrome · Личный\n' + url);
  await click('[aria-label="View all accounts"]');
  await click(title);
  assert.deepEqual(opened, [{ url, profileId: personal.id }, { url, profileId: personal.id }]);
  await click('.usage-card:nth-child(2) ' + title);
  await change(address, custom);
  await change(profileSelect, work.id);
  await click(submit);
  assert.deepEqual(opened.at(-1), { url: custom, profileId: work.id });
  await click('[aria-label="Unpin account from dashboard"]');
  assert.equal(stored().a.browserLink.profile.id, personal.id);
  await click('[aria-label="Remove Codex account"]');
  assert.equal(stored().a, undefined);
  assert.equal(stored().b.browserLink.url, custom);
});

test('browser settings preserve refresh preferences, support custom pages, cancel and reset', async (t) => {
  const opened = [];
  const { click, find } = await mount(t, {
    list_codex_accounts: list(account),
    list_chrome_profiles: () => [personal],
    open_account_url: (args) => opened.push(args),
  }, saved({ browser: 'chrome', profile: personal, url: custom }));
  await click(title);
  assert.deepEqual(opened, [{ url: custom, profileId: personal.id }]);
  await click(menu);
  await click(edit);
  assert.equal(find('.refresh-popover'), null);
  assert.equal(find(address).value, custom);
  await change(address, 'http://example.org');
  assert.ok(find(submit).disabled);
  assert.match(find('dialog [role="alert"]').textContent, /HTTPS/);
  await click('dialog [aria-label="Close"]');
  assert.equal(stored().a.browserLink.url, custom);
  await click(menu);
  await click(edit);
  await change(browserSelect, 'default');
  await click(submit);
  assert.equal(opened.length, 1);
  await click(title);
  assert.deepEqual(opened.at(-1), { url: custom, profileId: undefined });
  await click(menu);
  await click(edit);
  await click('.browser-dialog__reset');
  assert.deepEqual(stored().a, { unpinned: false, enabled: true, intervalSeconds: 30 });
  await click(title);
  assert.equal(find(address).value, url);
  assert.equal(find(profileSelect).value, personal.id);
});

test('no Chrome offers the system browser and API keys get a menu without refresh controls', async (t) => {
  const opened = [];
  const { click, find } = await mount(t, {
    list_codex_accounts: list({ ...account, email: 'api-key-test', authMode: 'apikey', apiBaseUrl: 'https://private.example.org' }),
    open_account_url: (args) => opened.push(args),
  });
  await click(menu);
  assert.equal(find('.refresh-popover input'), null);
  await click(edit);
  assert.equal(find(browserSelect).value, 'default');
  assert.equal(find(address).value, '');
  assert.ok(find(submit).disabled);
  await change(address, custom);
  await click(submit);
  await click(title);
  assert.deepEqual(opened, [{ url: custom, profileId: undefined }]);
});

test('ask every time remembers the page but waits for an explicit profile on each click', async (t) => {
  const opened = [];
  const { click, find } = await mount(t, {
    list_codex_accounts: list(account),
    list_chrome_profiles: () => [personal, work],
    open_account_url: (args) => opened.push(args),
  });
  await click(title);
  await change(profileSelect, personal.id);
  await click('dialog input[type="checkbox"]');
  await click(submit);
  assert.equal(stored().a.browserLink.profile, null);
  await click(title);
  assert.equal(opened.length, 1);
  assert.equal(find('dialog input[type="checkbox"]').checked, false);
  await click('.browser-dialog__profiles button:last-child');
  assert.deepEqual(opened.at(-1), { url, profileId: work.id });
  await click(title);
  assert.ok(find('dialog'));
  assert.equal(opened.length, 2);
});

test('a missing saved profile requires explicit replacement even when just one remains', async (t) => {
  const attempts = [];
  const { click, find } = await mount(t, {
    list_codex_accounts: list(account),
    list_chrome_profiles: () => [work],
    open_account_url: ({ profileId }) => {
      attempts.push(profileId);
      if (profileId === personal.id) throw 'CHROME_PROFILE_UNAVAILABLE: removed';
    },
  }, saved({ browser: 'chrome', profile: personal }));
  await click(title);
  assert.match(find('dialog [role="alert"]').textContent, /unavailable/);
  assert.deepEqual(attempts, [personal.id]);
  await click('.browser-dialog__profiles button');
  assert.equal(stored().a.browserLink.profile.id, work.id);
  assert.deepEqual(attempts, [personal.id, work.id]);
});

test('a reconnect using Ask every time never saves the provider sign-in URL', async (t) => {
  const opened = [];
  const authUrl = 'https://auth.openai.com/oauth/authorize?state=temporary';
  const { click, find, commands } = await mount(t, {
    list_codex_accounts: list({ ...account, requiresReauthentication: true }),
    list_chrome_profiles: () => [personal],
    codex_oauth_login_start: () => ({ authUrl, loginId: 'login' }),
    open_external_url: (args) => opened.push(args),
    codex_oauth_login_complete: () => { throw 'REAUTH_ACCOUNT_MISMATCH'; },
  }, saved({ browser: 'chrome', profile: null, url: custom }));
  await click('.reauthentication-alert button');
  await click('.auth-panel button:first-child');
  assert.equal(opened.length, 0);
  assert.equal(find(address), null);
  await click('dialog input[type="checkbox"]');
  await click('.browser-dialog__profiles button');
  assert.deepEqual(opened, [{ url: authUrl, profileId: personal.id }]);
  assert.deepEqual(stored().a.browserLink, { browser: 'chrome', profile: personal, url: custom });
  await click('.auth-panel .button-primary');
  assert.match(find('.account-panel__error').textContent, /signed in with a different account/);
  assert.equal(find('.auth-panel'), null);
  assert.ok(!commands.includes('refresh_codex_account'));
  await click('.page-header [aria-label="Dashboard"]');
  assert.ok(find('.reauthentication-alert'));
  assert.equal(find(title).title, 'Open in Chrome · Личный\n' + custom);
});

test('Grok never falls back to another browser when a bound profile goes missing during sign-in', async (t) => {
  const { click, find } = await mount(t, {
    list_grok_accounts: list({ ...account, quota: { productUsage: [] }, requiresReauthentication: true }),
    grok_oauth_login_start: () => ({ authUrl: 'https://accounts.x.ai/oauth2/device', loginId: 'login' }),
    open_external_url: () => { throw 'CHROME_PROFILE_UNAVAILABLE: removed'; },
  }, saved({ browser: 'chrome', profile: personal }, 'grok'));
  const fallback = t.mock.method(window, 'open', () => null);
  await click('.reauthentication-alert button');
  await click('.auth-panel button:first-child');
  assert.match(find('dialog').textContent, /No Chrome profiles found/);
  assert.equal(fallback.mock.callCount(), 0);
});

test('the safe export contains no browser preferences', async (t) => {
  const { click } = await mount(t, { list_codex_accounts: list(account) },
    saved({ browser: 'chrome', profile: personal, url: custom }));
  let exported;
  t.mock.method(URL, 'createObjectURL', (blob) => {
    exported = blob;
    return 'blob:example';
  });
  t.mock.method(window.HTMLAnchorElement.prototype, 'click', () => {});
  await click('.page-header [aria-label="Settings"]');
  await click('.settings-action button');
  const contents = await exported.text();
  assert.equal(JSON.parse(contents).providers.codex[0].id, account.id);
  assert.doesNotMatch(contents, /browserLink|Личный|Profile 1|billing.example.org/);
});

for (const provider of ['codex', 'claude', 'grok']) {
  test(provider + ' reconnect binds the account and opens only the provider URL, normal sign-in stays independent', async (t) => {
    const starts = [];
    const opened = [];
    const authUrl = 'https://example.test/authorize?code=temp';
    const { click, find } = await mount(t, {
      ['list_' + provider + '_accounts']: list({ ...account, quota: { productUsage: [] }, requiresReauthentication: true }),
      [provider + '_oauth_login_start']: ({ expectedAccountId }) => {
        starts.push(expectedAccountId);
        return { authUrl, loginId: 'login' };
      },
      open_external_url: (args) => opened.push(args),
      open_account_url: () => assert.fail('sign-in must use the allowlisted command'),
    }, saved({ browser: 'chrome', profile: personal, url: custom }, provider));
    await click('.reauthentication-alert button');
    assert.match(find('.auth-panel').textContent, /dev@example.org/);
    await click('.auth-panel button:first-child');
    assert.deepEqual(opened, [{ url: authUrl, profileId: personal.id }]);
    await click('.auth-panel button:last-child');
    await click('[data-row="' + provider + '"] button');
    await click('.auth-panel button:first-child');
    assert.deepEqual(starts, [account.id, undefined]);
    assert.deepEqual(opened.at(-1), { url: authUrl, profileId: undefined });
  });
}
