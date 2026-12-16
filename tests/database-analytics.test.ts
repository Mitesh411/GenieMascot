import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { DatabaseService } from '@main/database/DatabaseService';
import { CredentialVault } from '@main/security/CredentialVault';
import { AnalyticsEngine } from '@main/analytics/AnalyticsEngine';
import { computeResetWindow } from '@main/analytics/ResetSchedule';

describe('Database & Analytics Engine', () => {
  let db: DatabaseService;
  let vault: CredentialVault;
  let analytics: AnalyticsEngine;

  beforeEach(async () => {
    db = new DatabaseService();
    await db.init(null); // in-memory SQLite for unit tests
    vault = new CredentialVault();
    analytics = new AnalyticsEngine(db, vault);
  });

  afterEach(() => {
    db.close();
  });

  it('distinguishes verified provider usage vs local estimated vs unavailable', () => {
    const now = new Date('2026-12-16T10:00:00.000Z');

    // Gemini stays disconnected -> unavailable
    // Claude gets local quick-chat record + custom budget -> local_estimated
    const claudeRow = db.getProviderRow('claude');
    db.upsertProviderRow({
      ...claudeRow,
      status: 'connected',
      customDailyLimit: 100,
      quotaUnit: 'requests',
      resetScheduleType: 'daily_utc',
    });
    db.insertUsageRecord({
      providerId: 'claude',
      recordedAt: '2026-12-16T08:00:00.000Z',
      requestsCount: 25,
      inputTokens: 5000,
      outputTokens: 2000,
      totalTokens: 7000,
      costUsd: 0.045,
      provenance: 'local_estimated',
      source: 'quick_chat',
      modelName: 'claude-3-5-sonnet-latest',
      metadataJson: null,
    });

    // Codex gets verified quota snapshot from provider headers -> verified_provider
    const codexRow = db.getProviderRow('codex');
    db.upsertProviderRow({
      ...codexRow,
      status: 'connected',
      quotaUnit: 'requests',
      resetScheduleType: 'provider_header',
    });
    db.insertQuotaSnapshot({
      providerId: 'codex',
      capturedAt: now.toISOString(),
      dailyUsed: 40,
      dailyLimit: 200,
      dailyRemaining: 160,
      weeklyUsed: null,
      weeklyLimit: null,
      weeklyRemaining: null,
      unit: 'requests',
      resetAt: '2026-12-17T00:00:00.000Z',
      provenance: 'verified_provider',
      provenanceDetail: 'Verified from OpenAI rate-limit headers.',
    });

    const snap = analytics.buildDashboardSnapshot(now);

    expect(snap.providers.gemini.daily.provenance).toBe('unavailable');
    expect(snap.providers.gemini.daily.used).toBeNull();

    expect(snap.providers.claude.daily.provenance).toBe('local_estimated');
    expect(snap.providers.claude.daily.used).toBe(25);
    expect(snap.providers.claude.daily.remaining).toBe(75);
    expect(snap.providers.claude.daily.percentage).toBe(25);

    expect(snap.providers.codex.daily.provenance).toBe('verified_provider');
    expect(snap.providers.codex.daily.used).toBe(40);
    expect(snap.providers.codex.daily.remaining).toBe(160);
    expect(snap.providers.codex.daily.percentage).toBe(20);
  });

  it('computes accurate weekly analytics, highest usage day, and daily average', () => {
    const now = new Date('2026-12-16T15:00:00.000Z');
    db.insertUsageRecord({
      providerId: 'claude',
      recordedAt: '2026-12-14T12:00:00.000Z',
      requestsCount: 30,
      inputTokens: 10000,
      outputTokens: 4000,
      totalTokens: 14000,
      costUsd: 0.1,
      provenance: 'local_estimated',
      source: 'manual_entry',
      modelName: 'claude-3-5-sonnet-latest',
      metadataJson: null,
    });
    db.insertUsageRecord({
      providerId: 'gemini',
      recordedAt: '2026-12-15T12:00:00.000Z',
      requestsCount: 40,
      inputTokens: 8000,
      outputTokens: 2000,
      totalTokens: 10000,
      costUsd: 0.02,
      provenance: 'local_estimated',
      source: 'quick_chat',
      modelName: 'gemini-2.0-flash',
      metadataJson: null,
    });
    // Previous week baseline (10 days ago)
    db.insertUsageRecord({
      providerId: 'claude',
      recordedAt: '2026-12-06T12:00:00.000Z',
      requestsCount: 35,
      inputTokens: 5000,
      outputTokens: 2000,
      totalTokens: 7000,
      costUsd: 0.05,
      provenance: 'local_estimated',
      source: 'manual_entry',
      modelName: 'claude-3-5-sonnet-latest',
      metadataJson: null,
    });

    const snap = analytics.buildDashboardSnapshot(now);
    const weekly = snap.weeklyReport;

    expect(weekly.totalRequests).toBe(70);
    expect(weekly.totalTokens).toBe(24000);
    expect(weekly.daysWithData).toBe(2);
    expect(weekly.isIncomplete).toBe(true);
    expect(weekly.averageDailyRequests).toBe(35);
    expect(weekly.previousWeekRequests).toBe(35);
    expect(weekly.trendPercentage).toBe(100);
    expect(weekly.highestUsageDay?.requests).toBe(40);
  });

  it('supports distinct provider reset schedules without assuming local midnight', () => {
    const now = new Date('2026-12-16T06:30:00.000Z'); // 22:30 PT on Dec 15

    const utcWin = computeResetWindow('daily_utc', 0, null, now);
    expect(utcWin.windowStartIso).toBe('2026-12-16T00:00:00.000Z');
    expect(utcWin.nextResetIso).toBe('2026-12-17T00:00:00.000Z');

    const ptWin = computeResetWindow('daily_pacific', 0, null, now);
    expect(ptWin.scheduleLabel).toContain('Pacific');
    expect(Date.parse(ptWin.nextResetIso!)).toBeGreaterThan(now.getTime());

    const rolling = computeResetWindow('rolling_24h', 0, null, now);
    expect(Date.parse(rolling.windowStartIso)).toBe(now.getTime() - 24 * 60 * 60 * 1000);

    const headerWin = computeResetWindow(
      'provider_header',
      0,
      '2026-12-16T07:00:00.000Z',
      now
    );
    expect(headerWin.nextResetIso).toBe('2026-12-16T07:00:00.000Z');
  });
});
