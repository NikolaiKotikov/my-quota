import assert from 'node:assert/strict';
import { test } from 'node:test';
import { act } from 'react';
import { mount } from './mountApp.mjs';

const settings = '.page-header [aria-label="Settings"]';
const dashboard = '.page-header [aria-label="Dashboard"]';
const group = '[aria-label="Start at login"]';
const off = group + ' button:first-child';
const tray = group + ' button:nth-child(2)';
const both = group + ' button:last-child';
const alert = '.autostart [role="alert"]';

function selected() {
  return [...document.querySelectorAll(group + ' [aria-pressed="true"]')].map(button => button.textContent);
}

test('login is off by default and each change saves exactly one mode, even with no accounts', async (t) => {
  const changes = [];
  const { click, commands } = await mount(t, {
    set_autostart_mode: ({ mode }) => changes.push(mode),
  });
  await click(settings);
  assert.deepEqual(selected(), ['Off']);
  await click(off);
  await click(tray);
  assert.deepEqual(selected(), ['Tray only']);
  await click(both);
  assert.deepEqual(selected(), ['Tray and window']);
  await click(off);
  assert.deepEqual(selected(), ['Off']);
  assert.deepEqual(changes, ['trayOnly', 'trayAndWindow', 'off']);
  assert.ok(!commands.includes('set_startup_window_size'));
});

test('opening Settings reads external changes without restoring an old login preference', async (t) => {
  let mode = 'trayOnly';
  const { click, commands } = await mount(t, { get_autostart_mode: () => mode });
  await click(settings);
  assert.deepEqual(selected(), ['Tray only']);
  await click(dashboard);
  mode = 'off';
  await click(settings);
  assert.deepEqual(selected(), ['Off']);
  assert.ok(!commands.includes('set_autostart_mode'));
});

test('an unreadable entry offers a retry without claiming login is disabled', async (t) => {
  let readable = false;
  const { click, find } = await mount(t, {
    get_autostart_mode: () => {
      if (!readable) throw new Error('Unreadable file');
      return 'trayAndWindow';
    },
  });
  await click(settings);
  assert.deepEqual(selected(), []);
  assert.match(find(alert).textContent, /Could not read/);
  readable = true;
  await click('.autostart button');
  assert.deepEqual(selected(), ['Tray and window']);
  assert.equal(find(alert), null);
});

test('a failed save keeps the previous choice and the error clears after a successful retry', async (t) => {
  let writable = false;
  const { click, find } = await mount(t, {
    get_autostart_mode: () => 'trayOnly',
    set_autostart_mode: () => { if (!writable) throw new Error('Read-only folder'); },
  });
  await click(settings);
  await click(off);
  assert.deepEqual(selected(), ['Tray only']);
  assert.match(find(alert).textContent, /Could not save/);
  writable = true;
  await click(off);
  assert.deepEqual(selected(), ['Off']);
  assert.equal(find(alert), null);
});

test('reopening Settings waits for a pending write before reading the system entry', async (t) => {
  const pending = Promise.withResolvers();
  let saved = 'off';
  const { click, find } = await mount(t, {
    get_autostart_mode: () => saved,
    set_autostart_mode: async ({ mode }) => {
      await pending.promise;
      saved = mode;
    },
  });
  await click(settings);
  await click(tray);
  assert.ok(find(both).disabled);
  assert.deepEqual(selected(), ['Off']);
  await click(dashboard);
  await click(settings);
  assert.deepEqual(selected(), []);
  await act(() => pending.resolve());
  assert.deepEqual(selected(), ['Tray only']);
});
