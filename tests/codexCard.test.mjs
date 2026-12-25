import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

// Load the real TSX components without a browser, a listening port or a Tauri process.
const vite = await createServer({
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
});
after(() => vite.close());
const { CodexUsageCard } = await vite.ssrLoadModule('/src/App.tsx');

function card(plan, quota, extra = {}) {
  const account = { email: 'dev@example.com', authMode: 'oauth', plan, quota, ...extra };
  const html = renderToStaticMarkup(createElement(CodexUsageCard, { account }));
  return {
    text: html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
    bars: html.match(/class="usage-metric__bar"/g)?.length ?? 0,
  };
}

test('Pro Lite shows only the weekly window and one account-level reset count', () => {
  const { text, bars } = card('prolite', {
    hourlyWindowMinutes: 10080, hourlyRemainingPercent: 76, availableLimitResets: 3,
  });
  assert.match(text, /Pro Lite Weekly Limit 76% left/);
  assert.doesNotMatch(text, /5 Hour Limit/);
  assert.match(text, /Available limit resets 3$/);
  assert.equal(bars, 1);
});

test('Team shows short windows first and keeps zero resets visible', () => {
  const { text, bars } = card('team', {
    hourlyWindowMinutes: 10080, hourlyRemainingPercent: 61,
    weeklyWindowMinutes: 300, weeklyRemainingPercent: 0,
    availableLimitResets: 0,
  });
  assert.match(text, /Team 5 Hour Limit 0% left .*Weekly Limit 61% left .*Available limit resets 0$/);
  assert.equal(bars, 2);
});

test('unknown usage keeps the period and reset without an invented percentage or bar', () => {
  const { text, bars } = card('free', { weeklyWindowMinutes: 1440, weeklyResetAt: 1700000000 });
  assert.match(text, /Free Daily Limit — 1d window · Reset due/);
  assert.doesNotMatch(text, /%|Available limit resets/);
  assert.equal(bars, 0);
});

test('unnamed periods retain their slots, with known durations sorted first', () => {
  const { text, bars } = card('plus', {
    primaryWindowPresent: true, weeklyWindowMinutes: 43200, weeklyRemainingPercent: 43,
  });
  assert.match(text, /Plus 30 Day Limit 43% left .*Primary Limit —/);
  assert.equal(bars, 1);
  assert.match(card('pro', { weeklyRemainingPercent: 20 }).text, /Pro Secondary Limit 20% left/);
});

test('errors take the place of the empty state', () => {
  assert.match(card('pro', {}).text, /No usage data yet/);
  assert.doesNotMatch(card('pro', {}, { quotaQueryLastError: 'Refresh failed' }).text, /No usage data yet/);
  assert.doesNotMatch(card('pro', {}, { requiresReauthentication: true }).text, /No usage data yet/);
});

test('refresh and reauthentication alerts appear between cached limits and available resets', () => {
  const quota = { hourlyWindowMinutes: 90, hourlyRemainingPercent: 74, availableLimitResets: 1 };
  const failed = card('pro', quota, { quotaQueryLastError: 'Refresh failed' });
  assert.match(failed.text, /90 Minute Limit 74% left .*Refresh failed Available limit resets 1$/);
  const expired = card('pro', quota, { requiresReauthentication: true });
  assert.match(expired.text, /90 Minute Limit 74% left .*Reauthentication required .*Available limit resets 1$/);
});
