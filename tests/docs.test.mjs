import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

function checkDocs(t, files) {
  const cwd = mkdtempSync(join(tmpdir(), 'quota-docs-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const [file, text] of Object.entries(files)) {
    const path = join(cwd, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
  const script = join(import.meta.dirname, '../scripts/check-docs.mjs');
  return spawnSync(process.execPath, [script], { cwd, encoding: 'utf8' });
}

test('checks local Markdown links and images offline, including repeated Russian headings', (t) => {
  const result = checkDocs(t, {
    'README.md': [
      '[guide][usage] and [code](src/)',
      '',
      '[usage]: docs/how%20to.md?plain=1#как-запустить',
      '',
      '[site](https://example.invalid) [mail](mailto:user@example.invalid) ![cdn](//example.invalid/a.png)',
      '`[example](missing.md)`',
      '~~~sh',
      '[example](missing.md)',
      '~~~',
    ].join('\n'),
    'docs/how to.md': [
      '# Как **запустить**',
      '## Как `запустить`',
      '[повтор](#как-запустить-1) [главная](../README.md) ![logo](/src/icon.svg)',
    ].join('\n'),
    'src/icon.svg': '<svg/>',
    'src/ignored.md': '[not project docs](missing.md)',
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /файлов — 2, локальных ссылок — 5/);
});

test('reports every broken path, image and heading with its source line, including table rows', (t) => {
  const result = checkDocs(t, {
    'AGENTS.md': 'See the guide\n[section](docs/agents/help.md#старый-раздел)',
    'docs/agents/help.md': [
      '# Новый раздел',
      '',
      '| Action | Guide |',
      '| --- | --- |',
      '| Help | [guide](../gone.md) |',
      '',
      '![icon](gone.svg)',
      '[typo](#ошибка)',
    ].join('\n'),
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /AGENTS\.md:2 .*#старый-раздел/);
  assert.match(result.stderr, /docs\/agents\/help\.md:5 .*gone\.md/);
  assert.match(result.stderr, /docs\/agents\/help\.md:7 .*gone\.svg/);
  assert.match(result.stderr, /docs\/agents\/help\.md:8 .*#ошибка/);
});

test('rejects directories as images, invalid paths and links outside the project', (t) => {
  const result = checkDocs(t, {
    '.notes.md': '[outside](../)\n[empty]()',
    'docs/.drafts/check.md': '![logo](../)\n[bad](bad%00.md)\n[encoding](%FF.md)',
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /\.notes\.md:1 .*за пределами проекта/);
  assert.match(result.stderr, /\.notes\.md:2 .*Пустая ссылка/);
  assert.match(result.stderr, /docs\/\.drafts\/check\.md:1 .*изображения/);
  assert.match(result.stderr, /docs\/\.drafts\/check\.md:2 .*путь/);
  assert.match(result.stderr, /docs\/\.drafts\/check\.md:3 .*кодировка/);
});
