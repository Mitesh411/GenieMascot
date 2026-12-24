import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import fs from 'fs';
import os from 'os';
import path from 'path';

/**
 * N-17: end-to-end smoke test of the built Electron app.
 * - launches with a fresh, temporary profile (GENIE_E2E_USER_DATA) in E2E mode
 * - mascot click-through: transparent area ignores the mouse, the Genie catches it
 * - tray icon and its menu exist
 * - Windows DPAPI round trip through the real CredentialVault
 * - first run opens the dashboard with the onboarding dialog
 */
type E2EHooks = {
  trayMenuLabels: () => string[];
  mascotIgnoringMouse: () => boolean;
  vaultRoundTrip: (probe: string) => { available: boolean; mechanism: string; sealedDiffers?: boolean; roundTrip?: boolean };
};

const root = path.resolve(__dirname, '../..');
let app: ElectronApplication;
let userData: string;

/** Reads a probe the main process installs in E2E mode (see exposeE2EHooks in src/main/index.ts). */
const mascotIgnoringMouse = () =>
  app.evaluate(() => (globalThis as unknown as { __genieE2E: E2EHooks }).__genieE2E.mascotIgnoringMouse());

async function waitForPage(file: string): Promise<Page> {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const found = app.windows().find((w) => w.url().includes(file));
    if (found) return found;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Window ${file} did not open`);
}

test.beforeAll(async () => {
  const main = path.join(root, 'dist-electron', 'main', 'index.js');
  test.skip(!fs.existsSync(main), 'Run `npm run build` before `npm run test:e2e`.');
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'genie-e2e-'));
  app = await electron.launch({
    // Launch the app folder (like `electron .`) so app.getVersion() reads package.json.
    args: [root],
    cwd: root,
    env: { ...process.env, GENIE_E2E: '1', GENIE_E2E_USER_DATA: userData, NODE_ENV: 'production' },
  });
  await expect.poll(() => app.evaluate(() => Boolean((globalThis as Record<string, unknown>).__genieE2E)), {
    timeout: 20_000,
  }).toBe(true);
});

test.afterAll(async () => {
  await app?.close().catch(() => undefined);
  if (userData) fs.rmSync(userData, { recursive: true, force: true });
});

test('uses the throwaway profile, not the real one', async () => {
  const actual = await app.evaluate(({ app: a }) => a.getPath('userData'));
  expect(path.resolve(actual)).toBe(path.resolve(userData));
  await expect.poll(() => fs.existsSync(path.join(userData, 'genie-data.sqlite')), { timeout: 15_000 }).toBe(true);
});

test('mascot window is sandboxed and click-through outside the Genie', async () => {
  const mascot = await waitForPage('mascot.html');
  await mascot.waitForLoadState('domcontentloaded');
  // Renderer isolation: no Node in the page, only the preload bridge
  expect(await mascot.evaluate(() => typeof (globalThis as Record<string, unknown>).require)).toBe('undefined');
  expect(await mascot.evaluate(() => typeof (window as unknown as { genieAPI?: unknown }).genieAPI)).toBe('object');

  const genie = mascot.getByRole('button', { name: /AI Genie desktop mascot/ });
  await genie.hover();
  await expect.poll(mascotIgnoringMouse).toBe(false);
  await mascot.mouse.move(1, 1);
  await expect.poll(mascotIgnoringMouse).toBe(true);
});

test('tray icon exists with its menu', async () => {
  const labels = await app.evaluate(() =>
    (globalThis as unknown as { __genieE2E: E2EHooks }).__genieE2E.trayMenuLabels()
  );
  expect(labels).toContain('Open Dashboard');
  expect(labels).toContain('Exit Application');
  expect(labels.some((l) => l.startsWith('Quick Chat Bubble'))).toBe(true);
});

test('Windows DPAPI round trip through the credential vault', async () => {
  test.skip(process.platform !== 'win32', 'DPAPI is Windows-only');
  const res = await app.evaluate(
    (_electron, probe) => (globalThis as unknown as { __genieE2E: E2EHooks }).__genieE2E.vaultRoundTrip(probe),
    `probe-${Date.now()}`
  );
  expect(res.available).toBe(true);
  expect(res.mechanism).toMatch(/DPAPI|safeStorage/i);
  expect(res.sealedDiffers).toBe(true);
  expect(res.roundTrip).toBe(true);
});

test('first run opens the dashboard with the onboarding dialog', async () => {
  const dashboard = await waitForPage('dashboard.html');
  await expect(dashboard.getByRole('dialog', { name: /Meet the Genie/ })).toBeVisible({ timeout: 15_000 });
  await dashboard.getByRole('button', { name: 'Skip setup' }).click();
  await expect(dashboard.getByRole('dialog', { name: /Meet the Genie/ })).toHaveCount(0);
  // R-08 also presents "What's new" on the first launch of a build.
  const whatsNew = dashboard.getByRole('dialog', { name: /What's New/ });
  await expect(whatsNew).toContainText('v1.0.0');
  await whatsNew.getByRole('button', { name: 'Got it!' }).click();
  await expect(dashboard.getByRole('dialog')).toHaveCount(0);
  await expect(dashboard.getByRole('tablist')).toBeVisible();
});
