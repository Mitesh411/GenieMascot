import fs from 'fs';
import os from 'os';
import path from 'path';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { DatabaseService } from '@main/database/DatabaseService';
import { CredentialVault } from '@main/security/CredentialVault';
import { SettingsManager } from '@main/settings/SettingsManager';
import { AnalyticsEngine, computeBurnRateForecast, isUnpricedRecord } from '@main/analytics/AnalyticsEngine';
import { NotificationManager } from '@main/notifications/NotificationManager';
import { ProviderManager } from '@main/providers/ProviderManager';
import { ClaudeProvider } from '@main/providers/ClaudeProvider';
import { computeResetWindow } from '@main/analytics/ResetSchedule';
import { escapeHtml, renderDigestHtml } from '@main/analytics/DigestExporter';
import {
  describeModelPricing,
  estimateCostUsd,
  findModelPricing,
  MODEL_PRICING,
  rateAt,
} from '@shared/pricing';
import { DEFAULT_MODEL, DEFAULT_MODELS, filterChatModels, LEGACY_DEFAULT_MODELS } from '@shared/modelCatalog';
import { buildWeeklyDigest } from '@shared/digest';
import { partialAppSettingsSchema } from '@shared/schemas';
import type { UsageRecord } from '@shared/types';
import { applyMetrics, renderMetric, summarizeVitestReport } from '../scripts/doc-metrics.mjs';

/**
 * Regression tests for ROADMAP.md items R-11, R-14, N-01, N-02, N-03, N-04 and N-05.
 * R-12 (onboarding wizard) and R-13 (provenance legend) are React UI; the repo has no React
 * test tooling yet (ROADMAP N-17), so only their settings plumbing is covered here.
 */

type NewRecord = Omit<UsageRecord, 'id'>;

const record = (overrides: Partial<NewRecord> = {}): NewRecord => ({
  providerId: 'claude',
  recordedAt: new Date().toISOString(),
  requestsCount: 1,
  inputTokens: 1000,
  outputTokens: 500,
  totalTokens: 1500,
  costUsd: 0.01,
  provenance: 'local_estimated',
  source: 'quick_chat',
  modelName: 'claude-sonnet-5-6',
  metadataJson: null,
  ...overrides,
});

describe('N-01: versioned model pricing table', () => {
  it('matches exact IDs, dated snapshots and Gemini "models/" names, preferring the longest prefix', () => {
    expect(findModelPricing('claude', 'claude-sonnet-5-6')?.id).toBe('claude-sonnet-5-6');
    expect(findModelPricing('claude', 'claude-sonnet-4-5-20250929')?.id).toBe('claude-sonnet-4-5');
    expect(findModelPricing('codex', 'gpt-5.4-mini')?.id).toBe('gpt-5.4-mini');
    expect(findModelPricing('codex', 'gpt-4o-mini-2024-07-18')?.id).toBe('gpt-4o-mini');
    expect(findModelPricing('gemini', 'models/gemini-2.5-pro')?.id).toBe('gemini-2.5-pro');
  });

  it('never guesses: unlisted or cross-provider models are "Unknown pricing"', () => {
    expect(findModelPricing('codex', 'gpt-5.4-ultra')).toBeNull();
    expect(findModelPricing('claude', 'gpt-4o')).toBeNull();
    expect(findModelPricing('claude', null)).toBeNull();
    const est = estimateCostUsd('codex', 'some-future-model', 1000, 1000);
    expect(est).toMatchObject({ known: false, costUsd: null, label: 'Unknown pricing' });
    expect(describeModelPricing('gemini', 'gemini-99-ultra')).toMatchObject({ known: false, label: 'Unknown pricing' });
  });

  it('computes cost per million tokens and applies long-context rates above the threshold', () => {
    // Claude Sonnet 5.6: $2 in / $10 out per 1M tokens
    expect(estimateCostUsd('claude', 'claude-sonnet-5-6', 1_000_000, 100_000).costUsd).toBeCloseTo(3, 6);
    // Haiku 5.5 long context (> 100K input): $0.5 in / $2.5 out
    const long = estimateCostUsd('claude', 'claude-haiku-5-5', 200_000, 0);
    expect(long.longContextApplied).toBe(true);
    expect(long.costUsd).toBeCloseTo(0.1, 6);
    const short = estimateCostUsd('claude', 'claude-haiku-5-5', 50_000, 0);
    expect(short.longContextApplied).toBe(false);
    expect(short.costUsd).toBeCloseTo(0.005, 6);
  });

  it('applies scheduled price changes from their effective date', () => {
    const entry = findModelPricing('gemini', 'gemini-3.8-flash')!;
    expect(rateAt(entry, new Date(2026, 11, 24))).toEqual({ inputPerMTok: 0.75, outputPerMTok: 3.75 });
    expect(rateAt(entry, new Date(2027, 0, 1))).toEqual({ inputPerMTok: 1.5, outputPerMTok: 7.5 });
  });

  it('keeps the table well-formed (unique IDs per provider, positive rates)', () => {
    const keys = MODEL_PRICING.map((e) => `${e.providerId}:${e.id}`);
    expect(new Set(keys).size).toBe(keys.length);
    for (const e of MODEL_PRICING) {
      expect(e.rate.inputPerMTok).toBeGreaterThan(0);
      expect(e.rate.outputPerMTok).toBeGreaterThan(0);
    }
  });

  it('every default model has a price, so new users never start on "Unknown pricing"', () => {
    for (const [providerId, models] of Object.entries(DEFAULT_MODELS)) {
      for (const m of models) {
        expect(findModelPricing(providerId as keyof typeof DEFAULT_MODELS, m), `${providerId}:${m}`).not.toBeNull();
      }
    }
  });

  it('flags records with tokens but no known price as unpriced', () => {
    expect(isUnpricedRecord({ id: 1, ...record({ modelName: 'mystery-model', costUsd: 0 }) })).toBe(true);
    expect(isUnpricedRecord({ id: 2, ...record({ modelName: 'claude-sonnet-5-6', costUsd: 0 }) })).toBe(false);
    expect(isUnpricedRecord({ id: 3, ...record({ modelName: 'mystery-model', costUsd: 0.2 }) })).toBe(false);
  });
});

describe('R-11: live model catalog', () => {
  it('filters provider model lists down to chat models', () => {
    expect(
      filterChatModels('codex', [
        { id: 'gpt-6.1-terra' },
        { id: 'gpt-4o-mini' },
        { id: 'text-embedding-3-large' },
        { id: 'whisper-1' },
        { id: 'dall-e-3' },
        { id: 'gpt-4o-mini' },
      ])
    ).toEqual(['gpt-6.1-terra', 'gpt-4o-mini']);

    expect(
      filterChatModels('gemini', [
        { id: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'] },
        { id: 'models/gemini-embedding-001', supportedGenerationMethods: ['embedContent'] },
        { id: 'models/gemini-tts-only', supportedGenerationMethods: ['other'] },
      ])
    ).toEqual(['gemini-3.8-flash']);

    expect(filterChatModels('claude', [{ id: 'claude-opus-5-6' }, { id: 'not-claude' }])).toEqual(['claude-opus-5-6']);
  });

  describe('ProviderManager catalog cache', () => {
    let db: DatabaseService;
    let pm: ProviderManager;

    beforeEach(async () => {
      db = new DatabaseService();
      await db.init(null);
      const vault = new CredentialVault();
      const settings = new SettingsManager(db);
      const analytics = new AnalyticsEngine(db, vault, () => settings.get().budgets);
      const notifier = new NotificationManager(db, settings, { showNativeToast: () => {}, notifyMascot: () => {} });
      const fetchImpl: typeof fetch = async () =>
        new Response(
          JSON.stringify({ data: [{ id: 'claude-opus-5-6' }, { id: 'claude-sonnet-5-6' }, { id: 'claude-haiku-5-5' }] }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      pm = new ProviderManager(db, vault, analytics, notifier, { claude: new ClaudeProvider(fetchImpl, 1) });
    });

    afterEach(() => db.close());

    it('falls back to the current default list before any provider answers', () => {
      const catalog = pm.getModelCatalog();
      expect(catalog.claude).toEqual({ models: DEFAULT_MODELS.claude, source: 'default', fetchedAt: null });
      expect(catalog.gemini.source).toBe('default');
    });

    it('caches the live list after a successful test and clears it on disconnect', async () => {
      await pm.saveConnection({ providerId: 'claude', authMethod: 'api_key', apiKey: 'sk-ant-api03-catalog-test' });
      await pm.testConnection('claude');
      const live = pm.getModelCatalog().claude;
      expect(live.source).toBe('live');
      expect(live.models).toEqual(['claude-sonnet-5-6', 'claude-opus-5-6', 'claude-haiku-5-5']);
      expect(live.fetchedAt).not.toBeNull();

      await pm.disconnectProvider('claude');
      expect(pm.getModelCatalog().claude.source).toBe('default');
    });
  });

  it('moves never-configured providers off retired default models, but keeps user choices', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'genie-catalog-'));
    const dbPath = path.join(tmpDir, 'genie-data.sqlite');
    try {
      const db = new DatabaseService();
      await db.init(dbPath);
      db.upsertProviderRow({ ...db.getProviderRow('claude'), model: LEGACY_DEFAULT_MODELS.claude[0] });
      db.upsertProviderRow({
        ...db.getProviderRow('codex'),
        model: LEGACY_DEFAULT_MODELS.codex[0],
        encryptedApiKey: 'encrypted-placeholder',
      });
      db.close();

      const db2 = new DatabaseService();
      await db2.init(dbPath);
      expect(db2.getProviderRow('claude').model).toBe(DEFAULT_MODEL.claude);
      expect(db2.getProviderRow('codex').model).toBe(LEGACY_DEFAULT_MODELS.codex[0]);
      db2.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('N-04: rolling 24-hour reset from real usage', () => {
  const now = new Date('2026-12-24T12:00:00.000Z');

  it('resets when the oldest usage in the window turns 24 hours old', () => {
    const win = computeResetWindow('rolling_24h', 0, null, now, '2026-12-24T03:30:00.000Z');
    expect(win.nextResetIso).toBe('2026-12-25T03:30:00.000Z');
    expect(win.scheduleLabel).toContain('Rolling 24-Hour');
  });

  it('reports no reset (instead of a fake "in 60m") when there is no usage in the window', () => {
    const empty = computeResetWindow('rolling_24h', 0, null, now, null);
    expect(empty.nextResetIso).toBeNull();
    expect(empty.scheduleLabel).toContain('no usage');
    // Usage older than 24h is outside the window and doesn't count
    expect(computeResetWindow('rolling_24h', 0, null, now, '2026-12-22T00:00:00.000Z').nextResetIso).toBeNull();
  });
});

describe('N-02: burn-rate forecast', () => {
  const base = {
    unit: 'requests' as const,
    windowStartIso: '2026-12-24T00:00:00.000Z',
    nextResetIso: '2026-12-25T00:00:00.000Z',
    now: new Date('2026-12-24T10:00:00.000Z'),
  };

  it('projects linear ETAs for 90% and 100%, always labeled local_estimated', () => {
    // 40 of 100 in 10h = 4/h -> 90 at +12.5h, 100 at +15h
    const f = computeBurnRateForecast({ ...base, used: 40, limit: 100 })!;
    expect(f.provenance).toBe('local_estimated');
    expect(f.ratePerHour).toBe(4);
    expect(f.targets[0]).toEqual({ percent: 90, etaIso: '2026-12-24T22:30:00.000Z', alreadyReached: false });
    // 100% would land after the reset -> no ETA rather than a misleading time
    expect(f.targets[1]).toEqual({ percent: 100, etaIso: null, alreadyReached: false });
  });

  it('marks targets already passed', () => {
    const f = computeBurnRateForecast({ ...base, used: 95, limit: 100 })!;
    expect(f.targets[0].alreadyReached).toBe(true);
    expect(f.targets[1].alreadyReached).toBe(false);
  });

  it('returns null when it cannot forecast honestly', () => {
    expect(computeBurnRateForecast({ ...base, used: null, limit: 100 })).toBeNull();
    expect(computeBurnRateForecast({ ...base, used: 10, limit: null })).toBeNull();
    expect(computeBurnRateForecast({ ...base, used: 0, limit: 100 })).toBeNull();
    // Less than 15 minutes into the window: too little data
    expect(
      computeBurnRateForecast({ ...base, used: 5, limit: 100, now: new Date('2026-12-24T00:10:00.000Z') })
    ).toBeNull();
  });
});

describe('N-03: budgets, caps and monthly roll-up', () => {
  let db: DatabaseService;
  let settings: SettingsManager;
  let analytics: AnalyticsEngine;
  let notifier: NotificationManager;
  let toasts: string[];

  beforeEach(async () => {
    db = new DatabaseService();
    await db.init(null);
    settings = new SettingsManager(db);
    analytics = new AnalyticsEngine(db, new CredentialVault(), () => settings.get().budgets);
    toasts = [];
    notifier = new NotificationManager(db, settings, {
      showNativeToast: (title, body) => toasts.push(`${title}: ${body}`),
      notifyMascot: () => {},
    });
  });

  afterEach(() => db.close());

  it('merges partial budget updates per provider and validates them', () => {
    settings.update({ budgets: { claude: { monthlyUsd: 25 } } } as never);
    expect(settings.get().budgets.claude).toEqual({
      monthlyUsd: 25,
      monthlyTokens: null,
      blockQuickChatWhenExceeded: false,
    });
    expect(settings.get().budgets.gemini.monthlyUsd).toBeNull();
    expect(partialAppSettingsSchema.safeParse({ budgets: { claude: { monthlyUsd: -5 } } }).success).toBe(false);
    expect(partialAppSettingsSchema.safeParse({ seenProvenanceExplainers: ['made_up'] }).success).toBe(false);
  });

  it('rolls up this month only, keeps cost local_estimated, and reports unpriced tokens', () => {
    const now = new Date();
    const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 15, 12).toISOString();
    db.insertUsageRecord(record({ costUsd: 1.5, totalTokens: 3000 }));
    db.insertUsageRecord(record({ costUsd: 0, totalTokens: 700, modelName: 'unknown-model' }));
    db.insertUsageRecord(record({ costUsd: 99, totalTokens: 99_999, recordedAt: lastMonth }));
    settings.update({ budgets: { claude: { monthlyUsd: 2, monthlyTokens: 10_000 } } } as never);

    const m = analytics.buildDashboardSnapshot(now).monthly.providers.claude;
    expect(m.estimatedCostUsd).toBe(1.5);
    expect(m.tokens).toBe(3700);
    expect(m.unpricedTokens).toBe(700);
    expect(m.usdPercentage).toBe(75);
    expect(m.tokensPercentage).toBe(37);
    expect(m.capReached).toBe(false);
    expect(m.costProvenance).toBe('local_estimated');
    expect(m.tokensProvenance).toBe('local_estimated');
    expect(analytics.buildDashboardSnapshot(now).monthly.providers.gemini.costProvenance).toBe('unavailable');
  });

  it('fires each budget alert once per threshold per month', () => {
    settings.update({ budgets: { claude: { monthlyUsd: 1 } } } as never);
    db.insertUsageRecord(record({ costUsd: 0.8 }));
    const first = notifier.evaluateSnapshot(analytics.buildDashboardSnapshot());
    const budgetAlerts = first.filter((n) => n.category === 'budget_threshold');
    expect(budgetAlerts).toHaveLength(1);
    expect(budgetAlerts[0].threshold).toBe(75);
    expect(budgetAlerts[0].message).toContain('estimated monthly spend budget');

    const again = notifier.evaluateSnapshot(analytics.buildDashboardSnapshot());
    expect(again.filter((n) => n.category === 'budget_threshold')).toHaveLength(0);
  });

  it('pauses only Quick Chat when the cap is on and the budget is reached', async () => {
    let calls = 0;
    const fetchImpl: typeof fetch = async () => {
      calls += 1;
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    };
    const pm = new ProviderManager(db, new CredentialVault(), analytics, notifier, {
      claude: new ClaudeProvider(fetchImpl, 1),
    });
    db.insertUsageRecord(record({ costUsd: 5 }));

    settings.update({ budgets: { claude: { monthlyUsd: 5, blockQuickChatWhenExceeded: false } } } as never);
    expect(pm.getQuickChatCapMessage('claude')).toBeNull();

    settings.update({ budgets: { claude: { monthlyUsd: 5, blockQuickChatWhenExceeded: true } } } as never);
    const before = calls;
    const res = await pm.sendQuickChat('claude', 'hello');
    expect(res.success).toBe(false);
    expect(res.error).toContain('Monthly budget reached');
    expect(calls).toBe(before); // no request reached the provider
  });
});

describe('N-05: weekly digest', () => {
  let db: DatabaseService;
  let analytics: AnalyticsEngine;

  beforeEach(async () => {
    db = new DatabaseService();
    await db.init(null);
    analytics = new AnalyticsEngine(db, new CredentialVault());
  });

  afterEach(() => db.close());

  it('summarises top provider, busiest and quietest day from the weekly report only', () => {
    const now = new Date();
    const daysAgo = (n: number) => new Date(now.getTime() - n * 24 * 60 * 60 * 1000).toISOString();
    db.insertUsageRecord(record({ requestsCount: 9, recordedAt: daysAgo(1) }));
    db.insertUsageRecord(record({ providerId: 'codex', requestsCount: 2, recordedAt: daysAgo(2), modelName: 'gpt-6.1-terra' }));

    const snapshot = analytics.buildDashboardSnapshot(now);
    const digest = buildWeeklyDigest(snapshot);
    expect(digest.totals.requests).toBe(snapshot.weeklyReport.totalRequests);
    expect(digest.topProvider?.providerId).toBe('claude');
    expect(digest.busiestDay?.requests).toBe(9);
    expect(digest.quietestDay?.requests).toBe(2);
    expect(digest.headline.length).toBeGreaterThan(0);
  });

  it('has no quietest day with fewer than two active days, and handles an empty week', () => {
    const empty = buildWeeklyDigest(analytics.buildDashboardSnapshot());
    expect(empty.topProvider).toBeNull();
    expect(empty.busiestDay).toBeNull();
    expect(empty.quietestDay).toBeNull();
  });

  it('exports self-contained HTML with escaped text and a script-free CSP', () => {
    expect(escapeHtml('<img src=x onerror=alert(1)> & "q"')).toBe(
      '&lt;img src=x onerror=alert(1)&gt; &amp; &quot;q&quot;'
    );
    db.insertUsageRecord(record());
    const digest = buildWeeklyDigest(analytics.buildDashboardSnapshot());
    digest.providers[0] = { ...digest.providers[0], name: '<script>alert(1)</script>' };
    const html = renderDigestHtml(digest);
    expect(html).toContain("default-src 'none'");
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toMatch(/estimate/i);
  });
});

describe('R-12 / R-13: onboarding & provenance explainer settings', () => {
  it('defaults to not onboarded with no explainers seen, and de-duplicates seen badges', async () => {
    const db = new DatabaseService();
    await db.init(null);
    const settings = new SettingsManager(db);
    expect(settings.get().onboardingCompleted).toBe(false);
    expect(settings.get().seenProvenanceExplainers).toEqual([]);
    settings.update({ seenProvenanceExplainers: ['unavailable', 'unavailable', 'local_estimated'] });
    expect([...settings.get().seenProvenanceExplainers].sort()).toEqual(['local_estimated', 'unavailable']);
    settings.update({ onboardingCompleted: true });
    expect(settings.get().onboardingCompleted).toBe(true);
    db.close();
  });
});

describe('R-14: documentation metrics come from the Vitest report', () => {
  const report = {
    numTotalTests: 12,
    numPassedTests: 12,
    numFailedTests: 0,
    testResults: [{ status: 'passed' }, { status: 'passed' }, { status: 'passed' }],
  };

  it('summarises a Vitest JSON report', () => {
    expect(summarizeVitestReport(report)).toEqual({ tests: 12, passed: 12, failed: 0, suites: 3, failedSuites: 0 });
    expect(() => summarizeVitestReport({})).toThrow(/Vitest JSON report/);
  });

  it('rewrites only marker regions and reports unknown markers', () => {
    const m = summarizeVitestReport(report);
    const doc =
      'Run <!-- doc-metrics:tests -->38 tests in 5 suites<!-- /doc-metrics:tests --> now.\n' +
      'Pass: <!-- doc-metrics:pass-rate -->31 / 31<!-- /doc-metrics:pass-rate -->\n' +
      'Other text 31 tests stays.';
    const out = applyMetrics(doc, m);
    expect(out.changed).toBe(true);
    expect(out.markers).toBe(2);
    expect(out.text).toContain('<!-- doc-metrics:tests -->12 tests across 3 suites<!-- /doc-metrics:tests -->');
    expect(out.text).toContain('12 / 12');
    expect(out.text).toContain('Other text 31 tests stays.');
    expect(applyMetrics(out.text, m).changed).toBe(false);
    expect(applyMetrics('<!-- doc-metrics:bogus -->x<!-- /doc-metrics:bogus -->', m).unknownKeys).toEqual(['bogus']);
    expect(renderMetric('suite-count', m)).toBe('3');
  });
});
