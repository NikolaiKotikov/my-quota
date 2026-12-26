import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { emit } from '@tauri-apps/api/event';
import { act } from 'react';
import { mount } from './mountApp.mjs';

const settings = '.page-header [aria-label="Settings"]';
const dashboard = '.page-header [aria-label="Dashboard"]';
const theme = '[aria-label="Theme"]';
const opacity = 'input[type="range"]';
const resetOpacity = 'button[aria-label="Reset background opacity to 100%"]';
const usage = '[aria-label="Show usage as"]';

function loadStyles(win) {
  const style = win.document.createElement('style');
  style.textContent = readFileSync(new URL('../src/styles/global.css', import.meta.url), 'utf8');
  win.document.head.append(style);
}

function previewOpacity(value) {
  const input = document.querySelector(opacity);
  return act(() => {
    input.focus();
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(input, String(value));
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}

async function commitOpacity(value) {
  await previewOpacity(value);
  await act(() => document.querySelector(opacity).dispatchEvent(new window.Event('change', { bubbles: true })));
}

async function setSystemTheme(mode) {
  window.happyDOM.settings.device.prefersColorScheme = mode;
  // happy-dom checks media queries on resize.
  await act(() => window.dispatchEvent(new window.Event('resize')));
}

test('Appearance offers a labeled background opacity slider from 70% to 100%, initially opaque', async (t) => {
  const { click, find } = await mount(t, {});
  await click(settings);
  const slider = find(opacity);
  assert.ok(slider);
  assert.equal(slider.labels[0].textContent, 'Background opacity');
  assert.deepEqual([slider.min, slider.max, slider.step], ['70', '100', '1']);
  assert.equal(slider.value, '100');
  assert.equal(slider.getAttribute('aria-valuetext'), '100%');
  assert.equal(find('output').textContent, '100%');
});

test('moving the slider previews the same background opacity across themes and pages', async (t) => {
  const { click, find } = await mount(t, {}, loadStyles);
  const background = () => window.getComputedStyle(document.documentElement).backgroundColor;
  await click(settings);
  await click(`${theme} button:last-child`);
  await previewOpacity(85);
  assert.equal(document.activeElement, find(opacity));
  assert.equal(find(opacity).getAttribute('aria-valuetext'), '85%');
  assert.equal(find('output').textContent, '85%');
  assert.equal(background(), 'rgba(244, 247, 247, 0.85)');
  await click(`${theme} button:nth-child(2)`);
  assert.equal(background(), 'rgba(17, 19, 21, 0.85)');
  await click(`${theme} button:first-child`);
  await click(dashboard);
  await setSystemTheme('light');
  assert.equal(background(), 'rgba(244, 247, 247, 0.85)');
  await click(settings);
  assert.equal(find(opacity).value, '85');
});

test('a new launch restores the last committed opacity and theme on the Dashboard', async (t) => {
  const { click, find, remount } = await mount(t, {}, loadStyles);
  await click(settings);
  await click(`${theme} button:nth-child(2)`);
  await commitOpacity(70);
  await previewOpacity(91);
  await remount();
  assert.equal(window.getComputedStyle(document.documentElement).backgroundColor, 'rgba(17, 19, 21, 0.7)');
  await click(settings);
  assert.equal(find(opacity).value, '70');
});

test('Reset restores full opacity immediately and on the next launch', async (t) => {
  const { click, find, remount } = await mount(t, {});
  await click(settings);
  await commitOpacity(84);
  const reset = find(resetOpacity);
  assert.ok(reset);
  reset.focus();
  assert.equal(document.activeElement, reset);
  await click(resetOpacity);
  assert.equal(find('output').textContent, '100%');
  await remount();
  await click(settings);
  assert.equal(find(opacity).value, '100');
});

test('invalid saved percentages fall back to an opaque background', async (t) => {
  let stored;
  const { click, find, remount } = await mount(t, {}, (win) => {
    t.mock.method(win.Storage.prototype, 'getItem', () => stored ?? null);
  });
  for (stored of ['69', '101', '87.5', '85%', '9e1', 'broken']) {
    await remount();
    await click(settings);
    assert.equal(find('output').textContent, '100%', stored);
  }
});

test('Appearance opens at 100% when storage is unavailable', async (t) => {
  const { click, find } = await mount(t, {}, (win) => {
    Object.defineProperty(win, 'localStorage', {
      get() { throw new Error('Storage unavailable'); },
    });
  });
  await click(settings);
  assert.equal(find(opacity).value, '100');
  assert.equal(find(opacity).disabled, false);
});

test('a failed write keeps edits and Reset usable for this session', async (t) => {
  const { click, find, remount } = await mount(t, {});
  await click(settings);
  await commitOpacity(83);
  const errors = [];
  window.addEventListener('error', (event) => errors.push(event.message));
  Object.defineProperty(window.localStorage, 'setItem', {
    value() { throw new Error('Storage full'); },
  });
  await commitOpacity(71);
  await click(dashboard);
  await click(settings);
  assert.equal(find(opacity).value, '71');
  await click(resetOpacity);
  assert.equal(find(opacity).value, '100');
  assert.deepEqual(errors, []);
  await remount();
  await click(settings);
  assert.equal(find(opacity).value, '83');
});

test('unsupported X11 disables opacity without losing the saved preference', async (t) => {
  let supported = true;
  const { click, find, remount } = await mount(t, {
    supports_background_opacity: () => supported,
  }, loadStyles);
  await click(settings);
  await click(`${theme} button:last-child`);
  await commitOpacity(81);
  supported = false;
  await remount();
  assert.equal(window.getComputedStyle(document.documentElement).backgroundColor, 'rgba(244, 247, 247, 1)');
  await click(settings);
  const slider = find(opacity);
  assert.equal(slider.disabled, true);
  assert.equal(slider.value, '100');
  assert.equal(find(resetOpacity).disabled, true);
  const hint = document.getElementById(slider.getAttribute('aria-describedby'));
  assert.match(hint.textContent, /X11.*compositor/i);
  supported = true;
  await remount();
  await click(settings);
  assert.equal(find(opacity).disabled, false);
  assert.equal(find(opacity).value, '81');
});

test('losing and regaining the X11 compositor suspends and restores opacity in the open window', async (t) => {
  const { click, find } = await mount(t, {});
  await click(settings);
  await commitOpacity(85);
  await act(() => emit('background-opacity-support-changed', false));
  assert.equal(find(opacity).disabled, true);
  assert.equal(find('output').textContent, '100%');
  await act(() => emit('background-opacity-support-changed', true));
  assert.equal(find(opacity).disabled, false);
  assert.equal(find('output').textContent, '85%');
});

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
