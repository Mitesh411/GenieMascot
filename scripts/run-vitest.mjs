#!/usr/bin/env node
/**
 * Runs Vitest from the repository's canonical path.
 *
 * On Windows, a working directory with a lowercase drive letter (`d:\repo`, which VS Code
 * terminals often use) makes Vite load a second copy of Vitest's runner, and every suite
 * fails at `describe` with "Cannot read properties of undefined (reading 'config')".
 * Resolving the real path first keeps every module URL identical.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function canonicalRepoRoot() {
  return fs.realpathSync.native(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'));
}

export function vitestBinPath(repoRoot = canonicalRepoRoot()) {
  return fs.realpathSync.native(path.join(repoRoot, 'node_modules', 'vitest', 'vitest.mjs'));
}

export function runVitest(args, options = {}) {
  const repoRoot = canonicalRepoRoot();
  return spawnSync(process.execPath, [vitestBinPath(repoRoot), ...args], {
    cwd: repoRoot,
    stdio: options.stdio ?? 'inherit',
  });
}

const invokedDirectly =
  process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
if (invokedDirectly) {
  const res = runVitest(process.argv.slice(2));
  if (res.error) console.error(res.error.message);
  process.exitCode = res.status ?? 1;
}
