import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mount } from './mountApp.mjs';

async function cursorCard(t, usage, mode = 'remaining') {
  const account = { id: 'a', email: 'dev@example.org', ...usage };
  const { find } = await mount(t, {
    list_cursor_accounts: () => ({ accounts: [account], unreadableCount: 0 }),
  }, win => win.localStorage.setItem('quota.usageDisplay', mode));
  const card = find('[data-provider="cursor"] .usage-card');
  return {
    card,
    values: [...card.querySelectorAll('.usage-metric__line strong')].map(el => el.textContent),
    bars: [...card.querySelectorAll('.usage-metric__bar span')].map(el => el.style.width),
  };
}

test('unknown Cursor usage shows no percentages, bars or inferred disabled state', async t => {
  const { card, values, bars } = await cursorCard(t, {
    totalPercent: null, onDemandEnabled: null, quotaQueryLastError: 'Refresh failed',
  });
  assert.deepEqual(values, ['—', '—', '—', '—']);
  assert.deepEqual(bars, []);
  assert.match(card.textContent, /Refresh failed/);
});

test('Cursor keeps reported zero, a known reset and an on-demand limit with unknown spend', async t => {
  const { card, values, bars } = await cursorCard(t, {
    autoPercent: 0, apiPercent: 85, billingCycleEnd: 1700000000,
    onDemandEnabled: true, onDemandUsed: null, onDemandLimit: 10,
  });
  assert.deepEqual(values, ['—', '100% left', '15% left', '— / $10.00']);
  assert.deepEqual(bars, ['100%', '15%']);
  assert.match(card.textContent, /Reset: .*2023/);
  assert.equal(card.querySelectorAll('.usage-metric--remaining-low').length, 1);
});

test('Used mode distinguishes unknown Cursor percentages from zero and explicit Disabled', async t => {
  const { values, bars } = await cursorCard(t, {
    totalPercent: 0, autoPercent: null, onDemandEnabled: false,
  }, 'used');
  assert.deepEqual(values, ['0% used', '—', '—', 'Disabled']);
  assert.deepEqual(bars, ['0%']);
});

test('Cursor shows a full remaining bar for zero spend with a positive limit', async t => {
  const { values, bars } = await cursorCard(t, {
    onDemandEnabled: true, onDemandUsed: 0, onDemandLimit: 10,
  });
  assert.equal(values.at(-1), '$0.00 / $10.00');
  assert.deepEqual(bars, ['100%']);
});

test('Cursor preserves dollar amounts when showing the percentage used', async t => {
  const { values, bars } = await cursorCard(t, {
    onDemandEnabled: true, onDemandUsed: 3.5, onDemandLimit: 10,
  }, 'used');
  assert.equal(values.at(-1), '$3.50 / $10.00');
  assert.deepEqual(bars, ['35%']);
});

test('Cursor keeps known spend without an on-demand flag or limit', async t => {
  const { values, bars } = await cursorCard(t, { onDemandUsed: 3.5 });
  assert.equal(values.at(-1), '$3.50');
  assert.deepEqual(bars, []);
});

test('a zero on-demand limit provides no percentage', async t => {
  const { values, bars } = await cursorCard(t, {
    onDemandEnabled: true, onDemandUsed: 0, onDemandLimit: 0,
  });
  assert.equal(values.at(-1), '$0.00 / $0.00');
  assert.deepEqual(bars, []);
});
