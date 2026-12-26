import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emit } from '@tauri-apps/api/event';
import { act } from 'react';
import { mount, startupWindow } from './mountApp.mjs';

const settings = '.page-header [aria-label="Settings"]';
const width = '[aria-label="Startup window width"]';
const height = '[aria-label="Startup window height"]';
const current = '.startup-window button:first-child';
const reset = '[aria-label="Reset startup window size to default"]';

async function edit(input, value) {
  await act(() => {
    input.focus();
    // Bypass React's value tracker, as a native keyboard edit would.
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(input, value);
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}

function key(input, key) {
  return act(() => input.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true })));
}

test('Appearance saves only the edited dimension on Enter or blur, and accepts the clamped result', async (t) => {
  const changes = [];
  const { click, find } = await mount(t, {
    set_startup_window_size: ({ change }) => {
      changes.push(change);
      return { width: 1320, height: changes.length === 1 ? 834 : 620 };
    },
  });
  await click(settings);
  const w = find(width);
  const h = find(height);
  assert.deepEqual([w.min, w.max, h.min, h.max], ['640', '1920', '620', '1040']);
  await edit(w, '1');
  assert.equal(w.value, '1');
  await edit(w, '1320');
  assert.deepEqual(changes, []);
  await key(w, 'Enter');
  assert.equal(w.value, '1320');
  await edit(h, '5');
  await act(() => h.blur());
  assert.equal(h.value, '620');
  assert.deepEqual(changes, [{ width: 1320 }, { height: 5 }]);
});

test('the saved size survives a smaller display, focus without edits, Escape and empty input', async (t) => {
  const { click, find, commands } = await mount(t, {});
  await click(settings);
  const w = find(width);
  const h = find(height);
  await act(() => emit('startup-window-limits-changed', {
    ...startupWindow.limits, maximum: { width: 1050, height: 700 },
  }));
  assert.equal(w.max, '1050');
  assert.equal(h.max, '700');
  assert.match(find('#startup-window-hint').textContent, /1050 × 700 px/);
  await act(() => { w.focus(); w.blur(); });
  await edit(h, '640');
  await key(h, 'Escape');
  await act(() => h.blur());
  await edit(w, '');
  await act(() => w.blur());
  assert.equal(w.value, '1180');
  assert.equal(h.value, '834');
  assert.ok(!commands.includes('set_startup_window_size'));
  await act(() => emit('startup-window-limits-changed', startupWindow.limits));
  assert.doesNotMatch(find('#startup-window-hint').textContent, /On this display/);
});

test('capture follows native window state and reset restores the configured default', async (t) => {
  const changes = [];
  const { click, find } = await mount(t, {
    set_startup_window_size: ({ change }) => {
      changes.push(change);
      return change === 'current' ? { width: 988, height: 632 } : startupWindow.defaultSize;
    },
  });
  await click(settings);
  await act(() => emit('startup-window-limits-changed', {
    ...startupWindow.limits, canUseCurrentSize: false,
  }));
  assert.ok(find(current).disabled);
  assert.match(find(current).title, /Restore/);
  await act(() => emit('startup-window-limits-changed', startupWindow.limits));
  await click(current);
  assert.deepEqual([find(width).value, find(height).value], ['988', '632']);
  assert.match(find(reset).title, /1180 × 834/);
  await click(reset);
  assert.deepEqual([find(width).value, find(height).value], ['1180', '834']);
  assert.deepEqual(changes, ['current', 'reset']);
});

test('failed writes restore the saved value and show a recoverable inline error', async (t) => {
  const { click, find } = await mount(t, {
    set_startup_window_size: ({ change }) => {
      if (change === 'reset') return startupWindow.defaultSize;
      throw new Error('Read-only folder');
    },
  });
  await click(settings);
  await edit(find(width), '1234');
  await key(find(width), 'Enter');
  assert.equal(find(width).value, '1180');
  assert.match(find('.startup-window [role="alert"]').textContent, /Could not save/);
  await click(reset);
  assert.equal(find('.startup-window [role="alert"]'), null);
});

test('a pending blur cannot overwrite a later reset', async (t) => {
  const pending = Promise.withResolvers();
  const changes = [];
  const { click, find } = await mount(t, {
    set_startup_window_size: ({ change }) => {
      changes.push(change);
      return change === 'reset' ? startupWindow.defaultSize : pending.promise;
    },
  });
  await click(settings);
  await edit(find(width), '1240');
  await act(() => find(width).blur());
  await click(reset);
  assert.deepEqual(changes, [{ width: 1240 }]);
  await act(() => pending.resolve({ width: 1240, height: 834 }));
  assert.deepEqual(changes, [{ width: 1240 }, 'reset']);
  assert.equal(find(width).value, '1180');
});

test('returning to the original width while the first write is pending saves both edits in order', async (t) => {
  const first = Promise.withResolvers();
  const changes = [];
  const { click, find } = await mount(t, {
    set_startup_window_size: ({ change }) => {
      changes.push(change);
      return changes.length === 1 ? first.promise : startupWindow.size;
    },
  });
  await click(settings);
  const w = find(width);
  await edit(w, '1240');
  await key(w, 'Enter');
  const pendingValue = w.value;
  await edit(w, '1180');
  await key(w, 'Enter');
  await act(() => first.resolve({ width: 1240, height: 834 }));
  assert.deepEqual(changes, [{ width: 1240 }, { width: 1180 }]);
  assert.equal(pendingValue, '1240');
  assert.equal(w.value, '1180');
});
