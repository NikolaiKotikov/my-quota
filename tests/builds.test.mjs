import assert from 'node:assert/strict';
import { test } from 'node:test';
import { act } from 'react';
import { mount } from './mountApp.mjs';
import { buildInfo } from '../scripts/build-info.mjs';

const running = {
  branch: 'main', version: '1.7.1', id: '1'.repeat(32), commit: 'a'.repeat(40),
  dirty: false, testsSkipped: false, dataFormat: 1, arch: 'amd64', builtAt: '2026-01-01T10:00:00Z',
};
const entry = (branch, id, patch = {}) => ({
  build: { ...running, branch, id: id.repeat(32), ...patch }, issue: null, downgrade: false,
});
const available = entry('feature/local', '2', { dirty: true, testsSkipped: true });
const main = entry('main', '3');
const open = '.build-badge';
const install = '.build-actions .button-primary';
const remove = '.build-actions .header-button';
const refresh = '.build-panel:last-child > .build-row button';
const confirm = '.build-confirm button:first-of-type';

function mockBuilds(entries, options = {}) {
  return {
    running_build: () => available.build,
    build_catalog: () => ({ entries, previous: null, blocked: null }),
    ...options,
  };
}

test('rebuilding one checkout preserves the version but produces a distinct identity', () => {
  const full = buildInfo('1.7.1', 'amd64', false);
  const fast = buildInfo('1.7.1', 'amd64', true);
  assert.match(full.id, /^[a-f0-9]{32}$/);
  assert.notEqual(full.id, fast.id);
  assert.equal(full.version, fast.version);
  assert.equal(full.testsSkipped, false);
  assert.equal(fast.testsSkipped, true);
});

test('clean main opens Builds through Settings and shows exact local identities on demand', async (t) => {
  const previous = entry(null, '4');
  const { click, find, commands } = await mount(t, mockBuilds([], {
    running_build: () => running,
    build_catalog: () => ({ entries: [available, previous], previous: previous.build.id, blocked: null }),
    switch_build: ({ id, downgrade }) => {
      assert.equal(id, previous.build.id);
      assert.equal(downgrade, false);
      throw new Error('Installation cancelled.');
    },
  }));
  assert.equal(find(open), null);
  await click('[aria-label="Settings"]');
  assert.ok(!commands.includes('build_catalog'));
  await click('[aria-label="Builds"]');
  assert.equal(find('h1').textContent, 'Builds');
  assert.match(find('.build-running').textContent, /main.*1\.7\.1.*11111111/);
  const restore = find('.build-entry');
  assert.match(restore.textContent, /Detached HEAD.*Restore & restart/);
  assert.equal(restore.querySelector('.header-button'), null);
  assert.match(find('.build-panel:last-child').textContent, /feature\/local.*22222222.*Modified.*Tests skipped/);
  await click('.build-actions button');
  assert.match(find('[role="alert"]').textContent, /cancelled/);
  assert.equal(find(install).disabled, false);
  await click('.page-header [aria-label="Dashboard"]');
  assert.equal(find('h1').textContent, 'Dashboard');
});

test('a modified main has a shortcut and an outdated selection never silently changes ID', async (t) => {
  const entries = [available];
  const requests = [];
  const { click, find } = await mount(t, mockBuilds(entries, {
    running_build: () => ({ ...running, dirty: true }),
    switch_build: args => { requests.push(args); throw new Error('Refresh the list.'); },
  }));
  assert.match(find(open).textContent, /main.*Modified/);
  await click(open);
  entries[0] = entry('feature/local', '5');
  await click(install);
  assert.deepEqual(requests, [{ id: available.build.id, downgrade: false }]);
  assert.match(find('[role="alert"]').textContent, /Refresh the list/);
  await click(refresh);
  assert.match(find('.build-entry').textContent, /55555555/);
  assert.equal(find('[role="alert"]'), null);
});

test('downgrades and removing a local copy require distinct explicit confirmations', async (t) => {
  const older = { ...entry('old', '6', { version: '1.6.1' }), downgrade: true };
  const entries = [older, main];
  const requests = [];
  const { click, find } = await mount(t, mockBuilds(entries, {
    delete_build: ({ id }) => { requests.push(id); entries.shift(); },
    switch_build: args => { requests.push(args); throw new Error('cancelled'); },
  }));
  await click(open);
  assert.match(find('.build-entry').textContent, /main/);
  await click('.build-entry:last-child .button-primary');
  assert.match(find('.build-confirm').textContent, /Downgrade from 1.7.1 to 1.6.1/);
  assert.equal(requests.length, 0);
  await click(confirm);
  assert.deepEqual(requests, [{ id: older.build.id, downgrade: true }]);
  await click('.build-entry:last-child .header-button');
  await click('.build-confirm button:last-child');
  assert.equal(requests.length, 1);
  await click('.build-entry:last-child .header-button');
  await click(confirm);
  assert.equal(requests[1], older.build.id);
  assert.equal(document.querySelectorAll('.build-entry').length, 1);
});

test('missing recovery and incompatible builds disable switching without losing cleanup', async (t) => {
  let blocked = 'Missing recovery package';
  const bad = { ...entry('incompatible', '4'), issue: 'Different account format' };
  const { click, find } = await mount(t, mockBuilds([], {
    build_catalog: () => ({ entries: [main, bad], previous: null, blocked }),
  }));
  await click(open);
  assert.match(find('[role="alert"]').textContent, /Missing recovery/);
  assert.equal(find(install).disabled, true);
  assert.equal(find(remove).disabled, false);
  blocked = null;
  await click(refresh);
  assert.equal(find(install).disabled, false);
  assert.equal(find('.build-entry:last-child .button-primary').disabled, true);
  assert.match(find('.build-warning').textContent, /Different account format/);
});

test('switch waits for the account refresh, allows cancellation and submits once', async (t) => {
  const account = { id: 'c', email: 'dev@example.com', authMode: 'oauth', quota: {} };
  const pending = Promise.withResolvers();
  const requests = [];
  const { click, find } = await mount(t, mockBuilds([main], {
    list_codex_accounts: () => ({ accounts: [account], unreadableCount: 0 }),
    refresh_codex_account: () => pending.promise,
    switch_build: args => { requests.push(args); },
  }));
  await click(open);
  await click(install);
  assert.match(find('[role="status"]').textContent, /Waiting for account/);
  await click('.build-confirm button');
  assert.ok(!find(install).disabled);
  await click(install);
  assert.equal(requests.length, 0);
  await act(() => pending.resolve(account));
  assert.deepEqual(requests, [{ id: main.build.id, downgrade: false }]);
  assert.equal(find(install).disabled, true);
});

test('a pending login blocks installation and links to the original sign-in form', async (t) => {
  const { click, find } = await mount(t, mockBuilds([main], {
    codex_oauth_login_start: () => ({ loginId: 'login', authUrl: 'https://example.org' }),
  }));
  await click('[aria-label="Add account"]');
  await click('[data-row="codex"] button:first-child');
  await click(open);
  assert.equal(find(install).disabled, true);
  assert.match(find('[role="status"]').textContent, /Codex sign-in/);
  await click('.build-confirm button');
  assert.ok(find('[data-auth="codex"]'));
  await click('.auth-panel button:last-child');
  await click(open);
  assert.equal(find(install).disabled, false);
});
