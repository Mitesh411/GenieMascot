import { spawnSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function run(command, args, extraEnv = {}) {
  const isWin = process.platform === 'win32';
  const result = spawnSync(command, args, {
    cwd: rootDir,
    stdio: 'inherit',
    shell: isWin,
    env: { ...process.env, ...extraEnv },
  });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

console.log('[package:win:signed] Packaging signed Windows installers (REQUIRE_CODE_SIGNING=true)...');
run('npx', ['electron-builder', '--win', '--x64', '--config', 'electron-builder.config.cjs'], {
  REQUIRE_CODE_SIGNING: 'true',
  CSC_IDENTITY_AUTO_DISCOVERY: 'true',
});

console.log('[package:win:signed] Verifying Authenticode signatures on release artifacts...');
run('node', ['scripts/verify-signature.mjs']);
