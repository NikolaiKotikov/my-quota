import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

function git(...args) {
  return execFileSync('git', ['--no-optional-locks', ...args], { encoding: 'utf8' }).trimEnd();
}

export function sourceInfo() {
  return {
    branch: git('branch', '--show-current') || null,
    commit: git('rev-parse', '--verify', 'HEAD'),
    dirty: git('status', '--porcelain', '--untracked-files=normal') !== '',
  };
}

export function buildInfo(version, arch, testsSkipped) {
  return {
    ...sourceInfo(), version, arch, testsSkipped,
    id: randomUUID().replaceAll('-', ''),
    builtAt: new Date().toISOString(),
    // Bump when a change to accounts or preferences prevents switching back.
    dataFormat: 1,
  };
}
