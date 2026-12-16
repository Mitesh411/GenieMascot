import fs from 'fs';
import os from 'os';
import path from 'path';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { DatabaseService } from '@main/database/DatabaseService';
import { CredentialVault } from '@main/security/CredentialVault';
import { SettingsManager } from '@main/settings/SettingsManager';
import { AnalyticsEngine } from '@main/analytics/AnalyticsEngine';
import { NotificationManager } from '@main/notifications/NotificationManager';
import { ProviderManager } from '@main/providers/ProviderManager';
import { ClaudeProvider } from '@main/providers/ClaudeProvider';
import { GeminiProvider } from '@main/providers/GeminiProvider';
import { CodexProvider } from '@main/providers/CodexProvider';
import { fetchWithRetry } from '@main/providers/BaseProvider';
import { computeResetWindow } from '@main/analytics/ResetSchedule';
import { PollingController } from '@main/scheduler/PollingController';
import {
  resolveSafeMascotPlacement,
  type DisplayWorkArea,
} from '@main/windows/ScreenBoundsHelper';
import { ClickClassifier } from '@renderer/mascot/clickClassifier';

describe('Sr. SDET Edge Case Verification Suite (TC-01 through TC-20)', () => {
  let db: DatabaseService;
  let vault: CredentialVault;
  let settings: SettingsManager;
  let analytics: AnalyticsEngine;
  let toasts: Array<{ title: string; body: string }>;
  let mascotAlerts: string[];
  let notifier: NotificationManager;

  beforeEach(async () => {
    db = new DatabaseService();
    await db.init(null);
    vault = new CredentialVault();
    settings = new SettingsManager(db);
    analytics = new AnalyticsEngine(db, vault);
    toasts = [];
    mascotAlerts = [];
    notifier = new NotificationManager(db, settings, {
      showNativeToast: (title, body) => toasts.push({ title, body }),
      notifyMascot: (evt) => mascotAlerts.push(evt.bubbleText ?? ''),
    });
  });

  afterEach(() => {
    db.close();
  });

  it('TC-01: Internet disconnected -> shows offline status and preserves cached usage', async () => {
    // Seed a valid cached quota snapshot first
    db.insertQuotaSnapshot({
      providerId: 'claude',
      capturedAt: new Date().toISOString(),
      dailyUsed: 42,
      dailyLimit: 100,
      dailyRemaining: 58,
      weeklyUsed: null,
      weeklyLimit: null,
      weeklyRemaining: null,
      unit: 'requests',
      resetAt: new Date(Date.now() + 3600_000).toISOString(),
      provenance: 'verified_provider',
      provenanceDetail: 'Cached from previous official Anthropic headers.',
    });

    const offlineFetch: typeof fetch = async () => {
      throw new TypeError('fetch failed: ENOTFOUND api.anthropic.com');
    };
    const pm = new ProviderManager(db, vault, analytics, notifier, {
      claude: new ClaudeProvider(offlineFetch, 1),
    });

    // Save credentials while offline
    const res = await pm.saveConnection({
      providerId: 'claude',
      authMethod: 'api_key',
      apiKey: 'sk-ant-api03-offline-test-key',
    });

    expect(res.success).toBe(false);
    expect(res.config.status).toBe('offline');
    expect(res.message.toLowerCase()).toContain('offline');

    const snapshot = analytics.buildDashboardSnapshot();
    expect(snapshot.networkOffline).toBe(true);
    expect(snapshot.providers.claude.status).toBe('offline');
    // Cached usage must still be intact and NOT overwritten with unavailable!
    expect(snapshot.providers.claude.daily.used).toBe(42);
    expect(snapshot.providers.claude.daily.remaining).toBe(58);
  });

  it('TC-02: Claude authentication expired -> marks expired and prompts user to reconnect', async () => {
    const expiredFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ error: { type: 'authentication_error' } }), {
        status: 401,
      });

    const pm = new ProviderManager(db, vault, analytics, notifier, {
      claude: new ClaudeProvider(expiredFetch, 1),
    });

    await pm.saveConnection({
      providerId: 'claude',
      authMethod: 'api_key',
      apiKey: 'sk-ant-api03-expired-key',
    });

    const snapshot = await pm.syncProvider('claude', true);
    expect(snapshot.providers.claude.status).toBe('expired');
    expect(snapshot.providers.claude.lastError?.toLowerCase()).toContain('reconnect');
    expect(
      snapshot.recentNotifications.some((n) => n.category === 'auth_expired')
    ).toBe(true);
  });

  it('TC-03: Gemini quota unavailable -> shows unavailable provenance and null usage', async () => {
    const okFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ models: [{ name: 'models/gemini-2.0-flash' }] }), {
        status: 200,
      });

    const pm = new ProviderManager(db, vault, analytics, notifier, {
      gemini: new GeminiProvider(okFetch, 1),
    });

    await pm.saveConnection({
      providerId: 'gemini',
      authMethod: 'api_key',
      apiKey: 'AIzaSyTestGeminiKey123456',
    });

    const snapshot = analytics.buildDashboardSnapshot();
    expect(snapshot.providers.gemini.status).toBe('connected');
    expect(snapshot.providers.gemini.daily.provenance).toBe('unavailable');
    expect(snapshot.providers.gemini.daily.used).toBeNull();
  });

  it('TC-04: Codex usage endpoint unavailable -> never invents usage numbers', async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('/v1/models')) {
        return new Response(JSON.stringify({ data: [{ id: 'gpt-4o-mini' }] }), { status: 200 });
      }
      // Usage endpoint returns 404 Not Found
      return new Response(JSON.stringify({ error: 'Not found' }), { status: 404 });
    };

    const codex = new CodexProvider(mockFetch, 1);
    const res = await codex.syncUsage({
      providerId: 'codex',
      authMethod: 'admin_api_key',
      apiKey: 'sk-test-codex',
      adminKey: 'sk-admin-codex',
      organizationId: null,
      projectId: null,
      model: 'gpt-4o-mini',
    });

    expect(res.ok).toBe(true);
    expect(res.verifiedUsageRecords).toHaveLength(0);
    expect(res.quotaSnapshot?.provenance).toBe('unavailable');
    expect(res.quotaSnapshot?.dailyUsed).toBeNull();
    expect(res.quotaSnapshot?.weeklyUsed).toBeNull();
  });

  it('TC-05: API rate limit reached -> backs off and retries intelligently', async () => {
    let calls = 0;
    const rateLimitedFetch: typeof fetch = async () => {
      calls += 1;
      if (calls < 3) {
        return new Response('Rate limited', {
          status: 429,
          headers: { 'retry-after': '0' },
        });
      }
      return new Response(JSON.stringify({ data: [{ id: 'gpt-4o-mini' }] }), { status: 200 });
    };

    const { response, attempts } = await fetchWithRetry('https://api.openai.com/v1/models', {
      maxRetries: 3,
      baseDelayMs: 5,
      fetchImpl: rateLimitedFetch,
    });

    expect(response.status).toBe(200);
    expect(attempts).toBe(3);
    expect(calls).toBe(3);
  });

  it('TC-06: Provider server down (HTTP 503) -> displays service unavailable & preserves cached usage', async () => {
    db.insertQuotaSnapshot({
      providerId: 'codex',
      capturedAt: new Date().toISOString(),
      dailyUsed: 12,
      dailyLimit: 50,
      dailyRemaining: 38,
      weeklyUsed: null,
      weeklyLimit: null,
      weeklyRemaining: null,
      unit: 'requests',
      resetAt: null,
      provenance: 'verified_provider',
      provenanceDetail: 'Previously cached',
    });

    const serverDownFetch: typeof fetch = async () =>
      new Response('Service Unavailable', { status: 503 });

    const pm = new ProviderManager(db, vault, analytics, notifier, {
      codex: new CodexProvider(serverDownFetch, 1),
    });

    const res = await pm.saveConnection({
      providerId: 'codex',
      authMethod: 'api_key',
      apiKey: 'sk-test-codex-503',
    });

    expect(res.success).toBe(false);
    expect(res.message.toLowerCase()).toContain('service unavailable');
    const snap = analytics.buildDashboardSnapshot();
    expect(snap.providers.codex.status).toBe('error');
    // Cached quota preserved during server outage
    expect(snap.providers.codex.daily.used).toBe(12);
  });

  it('TC-07: PC goes to sleep -> pauses polling and resumes safely on wake', () => {
    vi.useFakeTimers();
    try {
      let pollCount = 0;
      let clockRecalcs = 0;
      const controller = new PollingController({
        intervalMs: 10_000,
        resumeDelayMs: 3_000,
        onPoll: () => {
          pollCount += 1;
        },
        onClockJump: () => {
          clockRecalcs += 1;
        },
      });

      controller.start();
      vi.advanceTimersByTime(10_000);
      expect(pollCount).toBe(1);

      // PC enters sleep
      controller.handleSuspend();
      expect(controller.isSuspended()).toBe(true);
      expect(controller.isRunning()).toBe(false);

      vi.advanceTimersByTime(60_000);
      expect(pollCount).toBe(1); // Zero polls while sleeping!

      // PC wakes up -> waits resumeDelayMs before safely polling & restarting schedule
      controller.handleResume();
      expect(controller.isSuspended()).toBe(false);
      vi.advanceTimersByTime(2_900);
      expect(pollCount).toBe(1);

      vi.advanceTimersByTime(200);
      expect(pollCount).toBe(2);
      expect(clockRecalcs).toBe(1);
      expect(controller.isRunning()).toBe(true);

      controller.stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it('TC-08: System clock changes -> detects jump and recalculates reset display', () => {
    let fakeNow = Date.parse('2026-12-16T10:00:00.000Z');
    let jumps = 0;

    const controller = new PollingController({
      intervalMs: 60_000,
      onPoll: () => {},
      onClockJump: () => {
        jumps += 1;
      },
      nowFn: () => fakeNow,
    });

    // Normal 15s tick -> no jump
    fakeNow += 15_000;
    expect(controller.checkClockJump(15_000)).toBe(false);
    expect(jumps).toBe(0);

    // User jumps system clock forward by 2 hours
    fakeNow += 2 * 60 * 60 * 1000;
    expect(controller.checkClockJump(15_000)).toBe(true);
    expect(jumps).toBe(1);

    // Verify reset window recalculates for the new clock date
    const beforeWin = computeResetWindow('daily_utc', 0, null, new Date('2026-12-16T23:00:00Z'));
    const afterWin = computeResetWindow('daily_utc', 0, null, new Date('2026-12-17T01:00:00Z'));
    expect(beforeWin.nextResetIso).toBe('2026-12-17T00:00:00.000Z');
    expect(afterWin.nextResetIso).toBe('2026-12-18T00:00:00.000Z');
  });

  it('TC-09: Different provider reset times -> tracked independently per provider', () => {
    const now = new Date('2026-12-16T14:00:00.000Z');

    const claude = db.getProviderRow('claude');
    db.upsertProviderRow({ ...claude, resetScheduleType: 'daily_utc' });

    const gemini = db.getProviderRow('gemini');
    db.upsertProviderRow({ ...gemini, resetScheduleType: 'daily_pacific' });

    const codex = db.getProviderRow('codex');
    db.upsertProviderRow({ ...codex, resetScheduleType: 'rolling_24h' });

    const snap = analytics.buildDashboardSnapshot(now);
    expect(snap.providers.claude.daily.resetScheduleLabel).toContain('UTC');
    expect(snap.providers.gemini.daily.resetScheduleLabel).toContain('Pacific');
    expect(snap.providers.codex.daily.resetScheduleLabel).toContain('Rolling 24-Hour');
    expect(snap.providers.claude.daily.nextResetAt).not.toBe(
      snap.providers.gemini.daily.nextResetAt
    );
    expect(snap.providers.gemini.daily.nextResetAt).not.toBe(
      snap.providers.codex.daily.nextResetAt
    );
  });

  it('TC-10: Duplicate mouse clicks -> distinguishes single, double, and rapid duplicate clicks', () => {
    vi.useFakeTimers();
    try {
      const classifier = new ClickClassifier(240, 320);
      let singles = 0;
      let doubles = 0;

      // Single click followed by pause -> 1 single click
      classifier.handleClick(() => singles++, () => doubles++, 1000);
      vi.advanceTimersByTime(300);
      expect(singles).toBe(1);
      expect(doubles).toBe(0);

      // Double click (two rapid clicks within 100ms) -> 1 double click, NO extra single
      classifier.handleClick(() => singles++, () => doubles++, 2000);
      classifier.handleClick(() => singles++, () => doubles++, 2100);
      // Accidental 3rd trailing click 80ms later -> ignored during cooldown!
      classifier.handleClick(() => singles++, () => doubles++, 2180);
      vi.advanceTimersByTime(400);

      expect(singles).toBe(1);
      expect(doubles).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('TC-11: Genie dragged to screen edge -> stays strictly accessible inside workArea', () => {
    const singleMonitor: DisplayWorkArea[] = [
      { id: 1, workArea: { x: 0, y: 0, width: 1920, height: 1040 }, isPrimary: true },
    ];

    // Drag far past bottom-right corner
    const br = resolveSafeMascotPlacement({ x: 2500, y: 1500 }, 300, 340, singleMonitor);
    expect(br.x).toBe(1620); // 1920 - 300
    expect(br.y).toBe(700); // 1040 - 340

    // Drag far past top-left corner
    const tl = resolveSafeMascotPlacement({ x: -500, y: -300 }, 300, 340, singleMonitor);
    expect(tl.x).toBe(0);
    expect(tl.y).toBe(0);
  });

  it('TC-12: Multiple monitors -> remembers displayId and position across restarts', () => {
    const dualMonitors: DisplayWorkArea[] = [
      { id: 10, workArea: { x: 0, y: 0, width: 1920, height: 1040 }, isPrimary: true },
      { id: 20, workArea: { x: 1920, y: 0, width: 2560, height: 1400 }, isPrimary: false },
    ];

    // Place on secondary monitor
    const placed = resolveSafeMascotPlacement(
      { x: 3200, y: 600, displayId: 20 },
      300,
      340,
      dualMonitors
    );
    expect(placed.displayId).toBe(20);
    expect(placed.x).toBe(3200);
    expect(placed.y).toBe(600);

    // Save in SettingsManager and verify persistence roundtrip
    const saved = settings.update({ geniePosition: placed });
    expect(saved.geniePosition).toEqual({ x: 3200, y: 600, displayId: 20 });
  });

  it('TC-13: Screen resolution changes or monitor unplugged -> repositions mascot safely', () => {
    // Saved on 4K monitor or secondary monitor that shrinks to 1366x768
    const shrunkDisplay: DisplayWorkArea[] = [
      { id: 10, workArea: { x: 0, y: 0, width: 1366, height: 728 }, isPrimary: true },
    ];

    const repositioned = resolveSafeMascotPlacement(
      { x: 3200, y: 900, displayId: 20 }, // Monitor 20 disconnected & screen shrunk!
      300,
      340,
      shrunkDisplay
    );

    expect(repositioned.displayId).toBe(10);
    expect(repositioned.x).toBeLessThanOrEqual(1366 - 300);
    expect(repositioned.y).toBeLessThanOrEqual(728 - 340);
    expect(repositioned.x).toBeGreaterThanOrEqual(0);
    expect(repositioned.y).toBeGreaterThanOrEqual(0);
  });

  it('TC-14: App crashes -> recovers saved settings from atomic SQLite file on next boot', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'genie-crash-test-'));
    const dbPath = path.join(tmpDir, 'genie-data.sqlite');

    try {
      const db1 = new DatabaseService();
      await db1.init(dbPath);
      const sm1 = new SettingsManager(db1);
      sm1.update({
        genieAppearance: 'astral_amethyst',
        genieSize: 'large',
        language: 'ja',
        geniePosition: { x: 420, y: 210, displayId: 1 },
      });
      // Simulate sudden crash WITHOUT calling db1.close() (settings already atomically persisted)

      const db2 = new DatabaseService();
      await db2.init(dbPath);
      const sm2 = new SettingsManager(db2);
      const recovered = sm2.get();

      expect(recovered.genieAppearance).toBe('astral_amethyst');
      expect(recovered.genieSize).toBe('large');
      expect(recovered.language).toBe('ja');
      expect(recovered.geniePosition).toEqual({ x: 420, y: 210, displayId: 1 });
      db2.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('TC-15: Database corrupted -> quarantines corrupt file, recovers cleanly, and supports reset', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'genie-corrupt-test-'));
    const dbPath = path.join(tmpDir, 'genie-data.sqlite');

    try {
      // Write garbage bytes simulating disk corruption
      fs.writeFileSync(dbPath, Buffer.from('NOT_A_VALID_SQLITE_HEADER_CORRUPTED_BYTES_!!!'));

      const recoveredDb = new DatabaseService();
      await recoveredDb.init(dbPath);

      const status = recoveredDb.getRecoveryStatus();
      expect(status.recovered).toBe(true);
      expect(status.backupPath).not.toBeNull();
      expect(fs.existsSync(status.backupPath!)).toBe(true);

      // Verify freshly recovered database is fully operational
      expect(recoveredDb.getProviderRow('claude').status).toBe('disconnected');

      // Verify user-triggered resetDatabase() works cleanly
      recoveredDb.resetDatabase();
      expect(recoveredDb.getRecoveryStatus().recovered).toBe(false);
      recoveredDb.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('TC-16: Invalid API response -> validates with Zod and returns explicit error', async () => {
    const malformedJsonFetch: typeof fetch = async () =>
      new Response('<html>502 Bad Gateway Proxy Page</html>', { status: 200 });

    const schemaInvalidFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ unexpectedField: 123 }), { status: 200 });

    const claude1 = new ClaudeProvider(malformedJsonFetch, 1);
    const res1 = await claude1.testConnection({
      providerId: 'claude',
      authMethod: 'api_key',
      apiKey: 'sk-ant-test',
      adminKey: null,
      organizationId: null,
      projectId: null,
      model: 'claude-3-5-sonnet-latest',
    });
    expect(res1.ok).toBe(false);
    expect(res1.error?.toLowerCase()).toContain('invalid api response');

    const gemini1 = new GeminiProvider(schemaInvalidFetch, 1);
    const res2 = await gemini1.testConnection({
      providerId: 'gemini',
      authMethod: 'api_key',
      apiKey: 'AIzaTestKey',
      adminKey: null,
      organizationId: null,
      projectId: null,
      model: 'gemini-2.0-flash',
    });
    expect(res2.ok).toBe(false);
    expect(res2.error?.toLowerCase()).toContain('invalid api response');
  });

  it('TC-17: Token expired during refresh -> requires reauthentication', async () => {
    // Standard models endpoint succeeds, but OAuth / Admin token expires during usage refresh!
    const tokenExpiredRefreshFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('/v1/models')) {
        return new Response(JSON.stringify({ data: [{ id: 'claude-3-5-sonnet-latest' }] }), {
          status: 200,
        });
      }
      return new Response(JSON.stringify({ error: 'Token expired' }), { status: 401 });
    };

    const pm = new ProviderManager(db, vault, analytics, notifier, {
      claude: new ClaudeProvider(tokenExpiredRefreshFetch, 1),
    });

    const saveRes = await pm.saveConnection({
      providerId: 'claude',
      authMethod: 'admin_api_key',
      apiKey: 'sk-ant-api03-valid',
      adminKey: 'sk-ant-admin-expired-token',
    });

    expect(saveRes.success).toBe(false);
    expect(saveRes.config.status).toBe('expired');
    expect(saveRes.message.toLowerCase()).toContain('reauthenticate');
  });

  it('TC-18: User disconnects provider -> securely removes credentials, masks, org/project & cached snapshots', async () => {
    const okFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('/organization/usage/completions')) {
        return new Response(
          JSON.stringify({
            data: [
              {
                start_time: Math.floor(Date.now() / 1000) - 3600,
                end_time: Math.floor(Date.now() / 1000),
                results: [{ num_model_requests: 5, input_tokens: 100, output_tokens: 50 }],
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ data: [{ id: 'gpt-4o-mini' }] }), { status: 200 });
    };

    const pm = new ProviderManager(db, vault, analytics, notifier, {
      codex: new CodexProvider(okFetch, 1),
    });

    await pm.saveConnection({
      providerId: 'codex',
      authMethod: 'admin_api_key',
      apiKey: 'sk-secret-key-9999',
      adminKey: 'sk-admin-secret-8888',
      organizationId: 'org-test123',
    });

    expect(db.getProviderRow('codex').encryptedApiKey).not.toBeNull();
    expect(db.getLatestQuotaSnapshot('codex')).not.toBeNull();

    pm.disconnectProvider('codex');

    const rowAfter = db.getProviderRow('codex');
    expect(rowAfter.status).toBe('disconnected');
    expect(rowAfter.encryptedApiKey).toBeNull();
    expect(rowAfter.encryptedAdminKey).toBeNull();
    expect(rowAfter.maskedApiKey).toBeNull();
    expect(rowAfter.maskedAdminKey).toBeNull();
    expect(rowAfter.organizationId).toBeNull();
    expect(db.getLatestQuotaSnapshot('codex')).toBeNull();
  });

  it('TC-19: Weekly data missing -> shows incomplete analytics and never fabricates totals', () => {
    const now = new Date('2026-12-16T15:00:00.000Z');
    // Case A: 0 days of weekly data
    const emptySnap = analytics.buildDashboardSnapshot(now);
    expect(emptySnap.weeklyReport.daysWithData).toBe(0);
    expect(emptySnap.weeklyReport.isIncomplete).toBe(true);
    expect(emptySnap.weeklyReport.averageDailyRequests).toBeNull();
    expect(emptySnap.weeklyReport.averageDailyTokens).toBeNull();
    expect(emptySnap.weeklyReport.completenessNote.toLowerCase()).toContain('not fabricated');

    // Case B: Only 2 days recorded out of 7
    db.insertUsageRecord({
      providerId: 'gemini',
      recordedAt: '2026-12-15T10:00:00.000Z',
      requestsCount: 10,
      inputTokens: 1000,
      outputTokens: 500,
      totalTokens: 1500,
      costUsd: 0.01,
      provenance: 'local_estimated',
      source: 'quick_chat',
      modelName: 'gemini-2.0-flash',
      metadataJson: null,
    });
    db.insertUsageRecord({
      providerId: 'gemini',
      recordedAt: '2026-12-16T10:00:00.000Z',
      requestsCount: 20,
      inputTokens: 2000,
      outputTokens: 1000,
      totalTokens: 3000,
      costUsd: 0.02,
      provenance: 'local_estimated',
      source: 'quick_chat',
      modelName: 'gemini-2.0-flash',
      metadataJson: null,
    });

    const partialSnap = analytics.buildDashboardSnapshot(now);
    expect(partialSnap.weeklyReport.daysWithData).toBe(2);
    expect(partialSnap.weeklyReport.expectedDays).toBe(7);
    expect(partialSnap.weeklyReport.isIncomplete).toBe(true);
    expect(partialSnap.weeklyReport.averageDailyRequests).toBe(15); // 30 / 2 recorded days, not 30 / 7
    expect(partialSnap.weeklyReport.completenessNote).toContain('2 of 7 days');
  });

  it('TC-20: Windows startup disabled -> preserves disabled setting and supports normal manual launch', () => {
    expect(settings.get().launchAtStartup).toBe(false);
    const enabled = settings.update({ launchAtStartup: true });
    expect(enabled.launchAtStartup).toBe(true);

    const disabled = settings.update({ launchAtStartup: false });
    expect(disabled.launchAtStartup).toBe(false);
    // Settings persist cleanly with startup disabled so manual launch proceeds normally
    const reloaded = new SettingsManager(db);
    expect(reloaded.get().launchAtStartup).toBe(false);
  });
});
