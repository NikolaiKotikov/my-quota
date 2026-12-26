import assert from 'node:assert/strict';
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { Window } from 'happy-dom';
import { act, createElement, StrictMode } from 'react';
import { loadComponent } from './loadComponent.mjs';

const { App } = await loadComponent('/src/App.tsx');

export const empty = { accounts: [], unreadableCount: 0 };
export const startupWindow = {
  size: { width: 1180, height: 834 },
  defaultSize: { width: 1180, height: 834 },
  limits: {
    minimum: { width: 640, height: 620 },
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
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
  const commands = [];
  const tray = [];
  const windowOpacities = [];
  const listed = new Map();
  mockIPC(async (command, args) => {
    if (command === 'running_build') return responses[command]?.() ?? null;
    if (command === 'set_window_opacity') {
      windowOpacities.push(args.percent);
      return responses[command]?.(args) ?? true;
    }
    if (command === 'update_tray_menu') {
      tray.push(args.snapshot);
      return;
    }
    commands.push(command);
    if (command === 'get_autostart_mode' && !responses[command]) return 'off';
    if (command === 'get_startup_window_size' && !responses[command]) return startupWindow;
    if (command === 'list_chrome_profiles') return responses[command]?.(args) ?? [];
    if (command.startsWith('list_')) {
      const result = await (responses[command]?.(args) ?? empty);
      for (const account of result.accounts) {
        const refresh = command.replace(/^list_/, 'refresh_').slice(0, -1);
        listed.set(refresh + account.id, account);
      }
      return result;
    }
    if (!responses[command] && listed.has(command + args?.accountId)) {
      return listed.get(command + args.accountId);
    }
    return responses[command]?.(args) ?? empty;
  }, { shouldMockEvents: true });

  // The event plugin sends eventId, while the current Tauri mock looks up id.
  // Remove Strict Mode's first registration from both mock callback lists.
  const ipc = window.__TAURI_INTERNALS__;
  const invoke = ipc.invoke;
  ipc.invoke = (command, args, options) => invoke(command,
    command === 'plugin:event|unlisten' ? { ...args, id: args.eventId } : args, options);

  const root = createRoot(document.body);
  t.after(async () => {
    await act(() => root.unmount());
    clearMocks();
    await window.happyDOM.close();
    delete globalThis.window;
    delete globalThis.document;
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });
  const render = () => act(() => root.render(createElement(StrictMode, null, createElement(App))));
  await render();
  assert.deepEqual(commands.slice(0, 2).sort(), ['list_codex_accounts', 'list_cursor_accounts']);
  assert.ok(commands.slice(2).every((command) => /^refresh_(codex|cursor)_account$/.test(command)));
  return {
    commands, tray, windowOpacities,
    remount: async () => {
      await act(() => root.render(null));
      await render();
    },
    tick: (ms) => act(() => t.mock.timers.tick(ms)),
    click: (selector) => act(() => document.querySelector(selector).click()),
    find: (selector) => document.querySelector(selector),
  };
}
