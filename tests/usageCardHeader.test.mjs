import assert from 'node:assert/strict';
import { test } from 'node:test';
import { act } from 'react';
import { mount } from './mountApp.mjs';

const list = (...accounts) => () => ({ accounts, unreadableCount: 0 });
const antigravity = {
  id: 'ag', credits: [],
  quota: { geminiFiveHour: {}, geminiWeekly: {}, thirdPartyFiveHour: {}, thirdPartyWeekly: {} },
};
const section = (provider) => `[aria-labelledby="${provider}-section-title"]`;
const headers = (provider) => document.querySelectorAll(
  `${provider ? section(provider) : '.accounts-grid'} .usage-card__header`,
);

function checkHeader(header, label, plan = null, organization = null) {
  assert.equal(header.querySelector('img'), null);
  assert.equal(header.querySelector('h2').textContent, label);
  assert.equal(header.querySelector('.plan-badge')?.textContent ?? null, plan);
  assert.equal(header.querySelector('p')?.textContent ?? null, organization);
  assert.equal(header.textContent, label + (plan ?? '') + (organization ?? ''));
}

test('each provider keeps its branding in the section and only the account and plan in the card', async (t) => {
  const account = { email: 'dev@example.org', authMode: 'oauth', quota: {} };
  await mount(t, {
    list_github_copilot_accounts: list({ id: 'gh', githubEmail: account.email, githubLogin: 'dev', plan: 'individual', usage: {} }),
    list_codex_accounts: list({ ...account, id: 'codex', plan: 'prolite' }),
    list_cursor_accounts: list({ ...account, id: 'cursor', authId: 'user_hidden', membershipType: 'enterprise' }),
    list_claude_accounts: list({ ...account, id: 'claude', planType: 'Team', organizationName: 'Org' }),
    list_antigravity_accounts: list({ ...antigravity, email: account.email, tierId: 'pro-tier', selectedAuthType: 'oauth-google' }),
    list_kiro_accounts: list({ ...account, id: 'kiro', loginProvider: 'Google', planName: 'KIRO PRO' }),
    list_grok_accounts: list({ ...account, id: 'grok', quota: { productUsage: [] }, tier: 2, teamName: 'Team', hasGrokCodeAccess: true }),
    list_opencode_go_accounts: list({ id: 'go', label: 'Work key', usage: { fiveHour: {}, weekly: {}, monthly: {} } }),
  });

  assert.equal(document.querySelectorAll('.provider-section__header .brand-icon').length, 8);
  assert.equal(document.querySelector('.usage-card__pin'), null);
  for (const [provider, plan] of Object.entries({
    'github-copilot': 'Pro', codex: 'Pro Lite', cursor: 'ENTERPRISE', claude: 'Team',
    antigravity: 'Pro', kiro: 'PRO', grok: 'TIER 2',
  })) {
    checkHeader(headers(provider)[0], account.email, plan);
  }
  checkHeader(headers('opencode-go')[0], 'Work key');
});

test('missing profiles and API keys never create a plan or expose auth details', async (t) => {
  await mount(t, {
    list_github_copilot_accounts: list({ id: 'gh', githubLogin: 'dev', usage: {} }),
    list_codex_accounts: list(
      { id: 'c', email: 'api-key-abcd1234', authMode: 'apikey', plan: 'API Key', quota: {} },
      { id: 'c2', email: 'dev@example.org', authMode: 'oauth', plan: null, quota: {} },
    ),
    list_cursor_accounts: list(
      { id: 'cursor1', email: '', authId: 'user_hidden' },
      { id: 'cursor2', email: 'free@example.org', membershipType: 'free' },
    ),
    list_antigravity_accounts: list({ ...antigravity, email: 'unknown@gmail.com', name: 'Alex', source: 'local' }),
    list_kiro_accounts: list(
      { id: 'kiro', email: '', planName: '  ', loginProvider: 'Google' },
      { id: 'kiro2', email: 'dev@example.org', planName: 'CREDITS' },
    ),
    list_grok_accounts: list(
      { id: 'grok', email: '', displayName: 'Sam', quota: { productUsage: [] } },
      { id: 'grok2', email: 'dev@example.org', plan: 'Unknown', tier: 0, quota: { productUsage: [] } },
    ),
  });

  checkHeader(headers('github-copilot')[0], '@dev');
  checkHeader(headers('codex')[0], 'api-key-abcd1234');
  checkHeader(headers('codex')[1], 'dev@example.org');
  checkHeader(headers('cursor')[0], 'Unknown account');
  checkHeader(headers('cursor')[1], 'free@example.org', 'FREE');
  checkHeader(headers('antigravity')[0], 'Alex');
  checkHeader(headers('kiro')[0], 'Unknown account');
  checkHeader(headers('kiro')[1], 'dev@example.org');
  checkHeader(headers('grok')[0], 'Sam');
  checkHeader(headers('grok')[1], 'dev@example.org', 'TIER 0');
});

for (const provider of ['claude', 'grok']) {
  test(`${provider} checks duplicate emails across the full provider list even when pinned`, async (t) => {
    const quota = { productUsage: [] };
    const { click } = await mount(t, {
      [`list_${provider}_accounts`]: list(
        { id: 'a', email: 'dev@example.org', quota, organizationName: 'First', teamName: 'Team A' },
        { id: 'b', email: 'other@example.org', quota, organizationName: 'Second' },
        { id: 'c', email: 'DEV@EXAMPLE.ORG', quota, organizationName: 'Third' },
      ),
    }, (win) => win.localStorage.setItem(`quota.accounts.${provider}`, JSON.stringify({
      b: { unpinned: true }, c: { unpinned: true },
    })));

    const first = provider === 'grok' ? 'Team A' : 'First';
    assert.equal(headers(provider).length, 1);
    checkHeader(headers(provider)[0], 'dev@example.org', null, first);
    assert.equal(document.querySelector('.usage-card__pin'), null);
    await click('.provider-section__actions [aria-label="View all accounts"]');
    checkHeader(headers()[0], 'dev@example.org', null, first);
    checkHeader(headers()[1], 'other@example.org');
    checkHeader(headers()[2], 'DEV@EXAMPLE.ORG', null, 'Third');
    await click('[aria-label="Unpin account from dashboard"]');
    await click('.page-header [aria-label="Dashboard"]');
    assert.equal(headers(provider).length, 0);
    assert.ok(document.querySelector('.dashboard-grid__empty'));
    await click('.provider-section__actions [aria-label="View all accounts"]');
    await click('[aria-label="Pin account to dashboard"]');
    await click('.page-header [aria-label="Dashboard"]');
    assert.equal(headers(provider).length, 1);
    checkHeader(headers(provider)[0], 'dev@example.org', null, first);
  });
}

test('card removal stays disabled during a provider refresh', async (t) => {
  const refresh = Promise.withResolvers();
  const accounts = list({ id: 'c', email: 'dev@example.org', quota: {} });
  const responses = { list_codex_accounts: accounts };
  const { find, click } = await mount(t, responses);
  responses.refresh_codex_account = () => refresh.promise;
  assert.equal(find('[aria-label="Remove Codex account"]'), null);
  await click('.provider-section__actions button');
  await click('.provider-section__actions [aria-label="View all accounts"]');
  assert.ok(find('[aria-label="Remove Codex account"]').disabled);
  await act(() => refresh.resolve(accounts().accounts[0]));
  assert.ok(!find('[aria-label="Remove Codex account"]').disabled);
});
