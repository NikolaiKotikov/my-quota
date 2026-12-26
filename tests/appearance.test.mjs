import assert from 'node:assert/strict';
import { test } from 'node:test';
import { act } from 'react';
import { mount } from './mountApp.mjs';

const settings = '.page-header [aria-label="Settings"]';
const dashboard = '.page-header [aria-label="Dashboard"]';
const theme = '[aria-label="Theme"]';
const usage = '[aria-label="Show usage as"]';

async function setSystemTheme(mode) {
  window.happyDOM.settings.device.prefersColorScheme = mode;
  // happy-dom checks media queries on resize.
  await act(() => window.dispatchEvent(new window.Event('resize')));
}

test('only System follows theme changes, including after leaving Settings', async (t) => {
  const { click, find } = await mount(t, {}, (win) => {
    win.happyDOM.settings.device.prefersColorScheme = 'light';
    win.localStorage.setItem('quota.themeMode', 'dark');
  });
  const { dataset } = document.documentElement;
  assert.equal(dataset.theme, 'dark');
  await click(settings);
  assert.equal(find(`${theme} [aria-pressed="true"]`).textContent, 'Dark');
  await click(`${theme} button:first-child`);
  assert.equal(dataset.theme, 'light');
  assert.equal(window.localStorage.getItem('quota.themeMode'), 'system');
  await click(dashboard);
  await setSystemTheme('dark');
  assert.equal(dataset.theme, 'dark');

  await click(settings);
  await click(`${theme} button:last-child`);
  assert.equal(window.localStorage.getItem('quota.themeMode'), 'light');
  await setSystemTheme('light');
  await setSystemTheme('dark');
  assert.equal(dataset.theme, 'light');
});

test('the saved usage mode and later changes apply to both cards and the tray', async (t) => {
  const codex = { id: 'c', email: 'dev@example.org', authMode: 'oauth', quota: {
    hourlyWindowMinutes: 300, hourlyRemainingPercent: 70,
  } };
  const cursor = { id: 'a', email: 'test@example.org', totalPercent: 42 };
  const { click, find, tray } = await mount(t, {
    list_codex_accounts: () => ({ accounts: [codex], unreadableCount: 0 }),
    list_cursor_accounts: () => ({ accounts: [cursor], unreadableCount: 0 }),
  }, (win) => win.localStorage.setItem('quota.usageDisplay', 'used'));
  const value = (key) => find(`[data-provider="${key}"] .usage-metric__line strong`).textContent;
  assert.equal(value('codex'), '30% used');
  assert.equal(value('cursor'), '42% used');
  assert.match(tray.at(-1).rows[0], /5h 30% used/);
  assert.match(tray.at(-1).rows[1], /Total 42% used/);

  await click(settings);
  assert.equal(find(`${usage} [aria-pressed="true"]`).textContent, 'Used');
  await click(`${usage} button:first-child`);
  assert.equal(window.localStorage.getItem('quota.usageDisplay'), 'remaining');
  assert.match(tray.at(-1).rows[0], /5h 70% left/);
  assert.match(tray.at(-1).rows[1], /Total 58% left/);
  await click(dashboard);
  assert.equal(value('codex'), '70% left');
  assert.equal(value('cursor'), '58% left');
});
