import { describe, it, expect, afterEach, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { DatabaseService } from '@main/database/DatabaseService';
import { SettingsManager, DEFAULT_SETTINGS } from '@main/settings/SettingsManager';
import { DEV_CSP, PRODUCTION_CSP, PRODUCTION_CSP_HEADER } from '@shared/csp';

/**
 * Regression tests for CODE_REVIEW_AUDIT_REPORT.md items BUG-01, PERF-01 and SEC-02.
 */

const usageRecord = (i: number) => ({
  providerId: 'claude' as const,
  recordedAt: new Date(Date.UTC(2026, 11, 16, 8, 0, i)).toISOString(),
  requestsCount: 1,
  inputTokens: 10,
  outputTokens: 10,
  totalTokens: 20,
  costUsd: 0,
  provenance: 'local_estimated' as const,
  source: 'quick_chat' as const,
  modelName: null,
  metadataJson: null,
});

describe('BUG-01: database:reset keeps a single live SettingsManager instance', () => {
  it('reload() resets to defaults in place and later updates are visible to holders of the same reference', async () => {
    const db = new DatabaseService();
    await db.init(null);
    const settings = new SettingsManager(db);
    // Simulates WindowManager / NotificationManager holding the original reference
    const heldByWindowManager = settings;

    settings.update({ genieSize: 'large', theme: 'light' });
    expect(heldByWindowManager.get().genieSize).toBe('large');

    db.resetDatabase();
    const reloaded = settings.reload();

    expect(reloaded.genieSize).toBe(DEFAULT_SETTINGS.genieSize);
    expect(heldByWindowManager.get().theme).toBe(DEFAULT_SETTINGS.theme);

    settings.update({
      genieSize: 'small',
      notifications: { ...DEFAULT_SETTINGS.notifications, dailyThresholds: [80] },
    });
    expect(heldByWindowManager.get().genieSize).toBe('small');
    expect(heldByWindowManager.get().notifications.dailyThresholds).toEqual([80]);
    db.close();
  });

  it('main process no longer reassigns settingsManager on database:reset', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '..', 'src', 'main', 'index.ts'), 'utf8');
    const resetHandler = src.slice(src.indexOf("'database:reset'"), src.indexOf('// Notifications'));
    expect(resetHandler).toContain('settingsManager.reload()');
    expect(resetHandler).not.toMatch(/settingsManager\s*=\s*new SettingsManager/);
  });
});

describe('PERF-01: debounced asynchronous SQLite persistence', () => {
  let tmpDir: string | null = null;

  afterEach(() => {
    vi.restoreAllMocks();
    if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
    tmpDir = null;
  });

  it('coalesces many rapid writes into one async flush and never writes synchronously per row', async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'genie-perf-test-'));
    const dbPath = path.join(tmpDir, 'genie-data.sqlite');
    const db = new DatabaseService();
    await db.init(dbPath);

    const syncWrite = vi.spyOn(fs, 'writeFileSync');
    const asyncWrite = vi.spyOn(fs.promises, 'writeFile');

    for (let i = 0; i < 50; i++) db.insertUsageRecord(usageRecord(i));

    expect(syncWrite).not.toHaveBeenCalled();
    expect(db.hasPendingWrites()).toBe(true);

    await new Promise((r) => setTimeout(r, DatabaseService.PERSIST_DEBOUNCE_MS + 400));

    expect(asyncWrite).toHaveBeenCalledTimes(1);
    expect(db.hasPendingWrites()).toBe(false);

    // Data written by the async flush is readable from disk by a fresh instance
    const db2 = new DatabaseService();
    await db2.init(dbPath);
    expect(db2.getUsageRecordsSince('2026-01-01T00:00:00.000Z')).toHaveLength(50);
    db2.close();
    db.close();
  });

  it('close() synchronously flushes pending debounced writes (shutdown / crash safety)', async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'genie-perf-test-'));
    const dbPath = path.join(tmpDir, 'genie-data.sqlite');
    const db = new DatabaseService();
    await db.init(dbPath);

    db.insertUsageRecord(usageRecord(1));
    db.insertUsageRecord(usageRecord(2));
    expect(db.hasPendingWrites()).toBe(true);
    db.close();

    const db2 = new DatabaseService();
    await db2.init(dbPath);
    expect(db2.getUsageRecordsSince('2026-01-01T00:00:00.000Z')).toHaveLength(2);
    db2.close();
  });
});

describe('SEC-02: strict production Content-Security-Policy', () => {
  const root = path.resolve(__dirname, '..');

  it('production CSP has no unsafe-inline scripts and no localhost origins', () => {
    for (const policy of [PRODUCTION_CSP, PRODUCTION_CSP_HEADER]) {
      const scriptSrc = policy.split(';').find((d) => d.trim().startsWith('script-src')) ?? '';
      expect(scriptSrc).not.toContain('unsafe-inline');
      expect(policy).not.toContain('localhost');
      expect(policy).toContain("object-src 'none'");
    }
    expect(PRODUCTION_CSP_HEADER).toContain("frame-ancestors 'none'");
    // Dev policy is only for the Vite dev server
    expect(DEV_CSP).toContain('ws://localhost:5173');
  });

  it.each(['mascot.html', 'dashboard.html', 'bubble.html'])('%s ships the strict production CSP', (file) => {
    const html = fs.readFileSync(path.join(root, file), 'utf8');
    const match = html.match(/http-equiv="Content-Security-Policy"\s+content="([^"]*)"/);
    expect(match?.[1]).toBe(PRODUCTION_CSP);
  });
});

describe('R-10 / PERF-04: package hygiene (single sql-wasm.wasm, no production sourcemaps)', () => {
  const root = path.resolve(__dirname, '..');

  it('ships sql-wasm.wasm only once via extraResources and excludes wasm & sourcemaps from app.asar', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    const files: string[] = pkg.build.files;
    const extraResources: Array<{ from: string; to: string }> = pkg.build.extraResources;

    expect(files).not.toContain('node_modules/sql.js/dist/sql-wasm.wasm');
    expect(files).toContain('!node_modules/sql.js/dist/*.wasm');
    expect(files).toContain('!**/*.map');

    expect(extraResources).toContainEqual({
      from: 'node_modules/sql.js/dist/sql-wasm.wasm',
      to: 'sql-wasm.wasm',
    });
  });

  it('disables production sourcemaps in esbuild and Vite configs', () => {
    const buildElectron = fs.readFileSync(path.join(root, 'scripts', 'build-electron.mjs'), 'utf8');
    expect(buildElectron).toContain('sourcemap: isWatch');
    expect(buildElectron).not.toMatch(/sourcemap:\s*true/);

    const viteConfig = fs.readFileSync(path.join(root, 'vite.config.ts'), 'utf8');
    expect(viteConfig).toMatch(/sourcemap:\s*false/);
  });
});
