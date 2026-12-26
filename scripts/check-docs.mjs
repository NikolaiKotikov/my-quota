import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import GithubSlugger from 'github-slugger';
import MarkdownIt from 'markdown-it';

const markdown = new MarkdownIt();
const documents = new Map();

function markdownFiles(directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const file = join(directory, entry.name);
    if (entry.isFile() && file.endsWith('.md')) files.push(file);
    if (entry.isDirectory() && (directory !== '.' || file === 'docs')) {
      files.push(...markdownFiles(file));
    }
  }
  return files;
}

function readDocument(file) {
  if (documents.has(file)) return documents.get(file);
  const slugger = new GithubSlugger();
  const anchors = new Set();
  const links = [];
  const tokens = markdown.parse(readFileSync(file, 'utf8'), {});
  let line = 1;
  for (const [index, token] of tokens.entries()) {
    // Table cells inherit their row's source location.
    if (token.map) line = token.map[0] + 1;
    if (token.type !== 'inline') continue;
    if (tokens[index - 1]?.type === 'heading_open') {
      const title = token.children.map(child => child.content).join('');
      anchors.add(slugger.slug(title));
    }
    for (const child of token.children) {
      if (child.type === 'softbreak' || child.type === 'hardbreak') line++;
      if (child.type === 'link_open') links.push({ line, href: child.attrGet('href') });
      if (child.type === 'image') links.push({ line, href: child.attrGet('src'), image: true });
    }
  }
  const document = { anchors, links };
  documents.set(file, document);
  return document;
}

function checkTarget(source, { href, image }) {
  if (!href) return 'Пустая ссылка';
  const [location, fragment = ''] = href.split('#', 2);
  let path, anchor;
  try {
    path = decodeURIComponent(location.split('?')[0]);
    anchor = decodeURIComponent(fragment);
  } catch {
    return 'Некорректная кодировка ссылки';
  }

  if (path.includes('\0')) return 'Некорректный путь';
  const base = path.startsWith('/') ? '.' : dirname(source);
  const target = path ? join(base, path) : source;
  if (target === '..' || target.startsWith('..' + sep)) return 'Путь за пределами проекта';
  const entry = statSync(target, { throwIfNoEntry: false });
  if (!entry) return 'Путь не найден';
  if (image && !entry.isFile()) return 'Ожидается файл изображения';
  if (anchor && entry.isFile() && target.endsWith('.md') && !readDocument(target).anchors.has(anchor)) {
    return 'Заголовок не найден';
  }
}

const files = markdownFiles('.').sort();
let checked = 0;
for (const file of files) {
  for (const link of readDocument(file).links) {
    if (/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(link.href)) continue;
    checked++;
    const error = checkTarget(file, link);
    if (error) {
      console.error(`${file}:${link.line} — ${error} «${markdown.normalizeLinkText(link.href)}»`);
      process.exitCode = 1;
    }
  }
}
console.log(`Проверено Markdown-файлов — ${files.length}, локальных ссылок — ${checked}.`);
