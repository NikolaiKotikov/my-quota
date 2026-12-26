import assert from 'node:assert/strict';
import { test } from 'node:test';
import { act } from 'react';
import { mount } from './mountApp.mjs';

const list = (...accounts) => () => ({ accounts, unreadableCount: 0 });
const section = (provider) => `[aria-labelledby="${provider}-section-title"]`;
const headers = (provider) => document.querySelectorAll(
  `${provider ? section(provider) : '.accounts-grid'} .usage-card__header`,
);

function checkHeader(header, label, plan = null) {
  assert.equal(header.querySelector('img'), null);
  assert.equal(header.querySelector('h2').textContent, label);
  assert.equal(header.querySelector('.plan-badge')?.textContent ?? null, plan);
  assert.equal(header.querySelector('p'), null);
  assert.equal(header.textContent, label + (plan ?? ''));
}

test('each provider keeps its branding in the section and only the account and plan in the card', async (t) => {
  const account = { email: 'dev@example.org', authMode: 'oauth', quota: {} };
  await mount(t, {
    list_codex_accounts: list({ ...account, id: 'codex', plan: 'prolite' }),
    list_cursor_accounts: list({ ...account, id: 'cursor', authId: 'user_hidden', membershipType: 'enterprise' }),
  });

  assert.equal(document.querySelectorAll('.provider-section__header .brand-icon').length, 2);
  assert.equal(document.querySelector('.usage-card__pin'), null);
  checkHeader(headers('codex')[0], account.email, 'Pro Lite');
  checkHeader(headers('cursor')[0], account.email, 'ENTERPRISE');
});

test('missing profiles and API keys never create a plan or expose auth details', async (t) => {
  await mount(t, {
    list_codex_accounts: list(
      { id: 'c', email: 'api-key-abcd1234', authMode: 'apikey', plan: 'API Key', quota: {} },
      { id: 'c2', email: 'dev@example.org', authMode: 'oauth', plan: null, quota: {} },
    ),
    list_cursor_accounts: list(
      { id: 'cursor1', email: '', authId: 'user_hidden' },
      { id: 'cursor2', email: 'free@example.org', membershipType: 'free' },
    ),
  });

  checkHeader(headers('codex')[0], 'api-key-abcd1234');
  checkHeader(headers('codex')[1], 'dev@example.org');
  checkHeader(headers('cursor')[0], 'Unknown account');
  checkHeader(headers('cursor')[1], 'free@example.org', 'FREE');
});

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
