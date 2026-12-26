import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    'skip-tests': { type: 'boolean' },
    // The existing Orca reinstall command passes both of these flags.
    'skip-checksums': { type: 'boolean' },
    bundles: { type: 'string', default: 'deb' },
  },
});

if (process.platform !== 'linux' || values.bundles !== 'deb') {
  throw new Error('Quota builds only a Debian package on Linux.');
}

const read = (file) => readFileSync(file, 'utf8');
const { version } = JSON.parse(read('package.json'));
const tauriVersion = JSON.parse(read('src-tauri/tauri.conf.json')).version;
const cargoVersion = read('src-tauri/Cargo.toml').match(/^version\s*=\s*"([^"]+)"/m)?.[1];
if (!version || version !== tauriVersion || version !== cargoVersion) {
  throw new Error('Versions in package.json, tauri.conf.json and Cargo.toml must match.');
}

const arch = execFileSync('dpkg', ['--print-architecture'], { encoding: 'utf8' }).trim();
const file = `src-tauri/target/release/bundle/deb/quota-desktop_${version}_${arch}.deb`;
const previousBuild = statSync(file, { throwIfNoEntry: false })?.mtimeMs;

if (!values['skip-tests']) {
  execFileSync('npm', ['test'], { stdio: 'inherit' });
  execFileSync('cargo', ['test', '--locked', '--manifest-path', 'src-tauri/Cargo.toml'], { stdio: 'inherit' });
}
// Tauri runs the TypeScript check and Vite build through beforeBuildCommand.
execFileSync('npm', ['run', 'tauri', 'build'], { stdio: 'inherit' });
if (statSync(file).mtimeMs === previousBuild) throw new Error(`Build did not update ${file}.`);

// Ubuntu already ships a system package and binary named quota.
const root = mkdtempSync(join(tmpdir(), 'quota-deb-'));
try {
  execFileSync('dpkg-deb', ['--raw-extract', file, root]);
  const control = read(join(root, 'DEBIAN/control')).split('\n');
  const binaries = readdirSync(join(root, 'usr/bin'));
  if (!control.includes('Package: quota-desktop') || !control.includes(`Version: ${version}`) ||
      !control.includes(`Architecture: ${arch}`) || binaries.length !== 1 || binaries[0] !== 'quota-desktop') {
    throw new Error(`Unexpected package metadata or executable in ${file}.`);
  }
  const launcher = read(join(root, 'usr/share/applications/quota-desktop.desktop'));
  if (!/^Name=Quota$/m.test(launcher) || !/^Exec=quota-desktop$/m.test(launcher)) {
    throw new Error('The Quota menu entry must launch quota-desktop.');
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}

console.log(`Verified ${file}`);
