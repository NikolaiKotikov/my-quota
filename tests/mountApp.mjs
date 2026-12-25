import assert from 'node:assert/strict';
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { Window } from 'happy-dom';
import { act, createElement, StrictMode } from 'react';
import { loadApp } from './loadApp.mjs';

const { App } = await loadApp();

export const empty = { accounts: [], unreadableCount: 0 };
export const startupWindow = {
  size: { width: 1180, height: 834 },
  defaultSize: { width: 1180, height: 834 },
  limits: {
    minimum: { width: 920, height: 620 },
    maximum: { width: 1920, height: 1040 },
    canUseCurrentSize: true,
  },
};

export async function mount(t, responses, setup) {
  globalThis.window = new Window();
  globalThis.document = window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  // React checks for input event support when its DOM renderer loads.
  const { createRoot } = await import('react-dom/client');
  setup?.(window);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const commands = [];
  const tray = [];
  mockIPC((command, args) => {
    if (command === 'update_tray_menu') {
      tray.push(args.snapshot);
      return;
    }
    commands.push(command);
    if (command === 'get_startup_window_size' && !responses[command]) return startupWindow;
    return responses[command]?.(args) ?? empty;
  }, { shouldMockEvents: true });

  const root = createRoot(document.body);
  t.after(async () => {
    await act(() => root.unmount());
    clearMocks();
    await window.happyDOM.close();
    delete globalThis.window;
    delete globalThis.document;
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });
  await act(() => root.render(createElement(StrictMode, null, createElement(App))));
  assert.equal(commands.length, 8);
  assert.equal(new Set(commands).size, 8);
  assert.ok(commands.every((command) => command.startsWith('list_')));
  return {
    commands, tray,
    tick: (ms) => act(() => t.mock.timers.tick(ms)),
    click: (selector) => act(() => document.querySelector(selector).click()),
    find: (selector) => document.querySelector(selector),
  };
}
