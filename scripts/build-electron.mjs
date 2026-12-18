import esbuild from 'esbuild';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const isWatch = process.argv.includes('--watch');

const sharedConfig = {
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  sourcemap: isWatch,
  external: ['electron'],
  alias: {
    '@shared': path.join(rootDir, 'src/shared'),
    '@main': path.join(rootDir, 'src/main'),
  },
};

const mainOptions = {
  ...sharedConfig,
  entryPoints: [path.join(rootDir, 'src/main/index.ts')],
  outfile: path.join(rootDir, 'dist-electron/main/index.js'),
};

const preloadOptions = {
  ...sharedConfig,
  entryPoints: [path.join(rootDir, 'src/preload/index.ts')],
  outfile: path.join(rootDir, 'dist-electron/preload/index.js'),
};

async function run() {
  if (isWatch) {
    const [mainCtx, preloadCtx] = await Promise.all([
      esbuild.context(mainOptions),
      esbuild.context(preloadOptions),
    ]);
    await Promise.all([mainCtx.watch(), preloadCtx.watch()]);
    console.log('[build-electron] Watching main and preload...');
  } else {
    // Clean stale output (including any .js.map files from prior --watch runs)
    fs.rmSync(path.join(rootDir, 'dist-electron'), { recursive: true, force: true });
    await Promise.all([
      esbuild.build(mainOptions),
      esbuild.build(preloadOptions),
    ]);
    console.log('[build-electron] Built main and preload successfully.');
  }
}

run().catch((err) => {
  console.error('[build-electron] Build failed:', err);
  process.exit(1);
});
