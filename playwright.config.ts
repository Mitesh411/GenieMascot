import { defineConfig } from '@playwright/test';

/**
 * N-17: Playwright-Electron smoke test. Run `npm run build` first, then `npm run test:e2e`.
 * It launches the built app (dist-electron/main/index.js) with a throwaway profile and makes
 * no network calls to AI providers.
 */
export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: '**/*.spec.ts',
  timeout: 60_000,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
});
