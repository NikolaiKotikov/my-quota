import { invoke } from '@tauri-apps/api/core';
import { createContext, useEffect, useState } from 'react';

export interface Build {
  id: string;
  branch: string | null;
  commit: string;
  version: string;
  builtAt: string;
  dirty: boolean;
  testsSkipped: boolean;
  dataFormat: number;
  arch: string;
}

export interface BuildEntry {
  build: Build;
  issue: string | null;
  downgrade: boolean;
}

export interface Catalog {
  entries: BuildEntry[];
  previous: string | null;
  blocked: string | null;
}

export const BuildContext = createContext<{ build: Build; open: () => void } | null>(null);

export function useRunningBuild() {
  const [build, setBuild] = useState<Build | null>(null);
  useEffect(() => {
    void invoke<Build | null>('running_build').then(setBuild).catch(() => setBuild(null));
  }, []);
  return build;
}

export function branchName(build: Build) {
  return build.branch ?? 'Detached HEAD';
}

export function getCatalog() {
  return invoke<Catalog>('build_catalog');
}

export function switchBuild({ build, downgrade }: BuildEntry) {
  return invoke<void>('switch_build', { id: build.id, downgrade });
}

export function deleteBuild(id: string) {
  return invoke<void>('delete_build', { id });
}
