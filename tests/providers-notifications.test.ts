import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { DatabaseService } from '@main/database/DatabaseService';
import { CredentialVault } from '@main/security/CredentialVault';
import { SettingsManager } from '@main/settings/SettingsManager';
import { AnalyticsEngine } from '@main/analytics/AnalyticsEngine';
import { NotificationManager } from '@main/notifications/NotificationManager';
import { parseProviderResetHeader } from '@main/providers/BaseProvider';
import { ClaudeProvider } from '@main/providers/ClaudeProvider';
import { GeminiProvider } from '@main/providers/GeminiProvider';
import { CodexProvider } from '@main/providers/CodexProvider';

describe('AI Providers & Smart Notification Engine', () => {
  let db: DatabaseService;
  let vault: CredentialVault;
  let settings: SettingsManager;
  let analytics: AnalyticsEngine;

  beforeEach(async () => {
    db = new DatabaseService();
    await db.init(null);
    vault = new CredentialVault();
    settings = new SettingsManager(db);
    analytics = new AnalyticsEngine(db, vault);
  });

  afterEach(() => {
    db.close();
  });

  it('parses ISO, Unix epoch, and OpenAI Go-duration reset headers accurately', () => {
    const nowMs = Date.parse('2026-12-16T10:00:00.000Z');
    expect(parseProviderResetHeader('2026-12-16T11:30:00Z', nowMs)).toBe(
      '2026-12-16T11:30:00.000Z'
    );
    expect(parseProviderResetHeader('1h30m', nowMs)).toBe('2026-12-16T11:30:00.000Z');
    expect(parseProviderResetHeader('45s', nowMs)).toBe('2026-12-16T10:00:45.000Z');
  });

  it('authenticates Gemini using x-goog-api-key header (never exposing key in URL)', async () => {
    let capturedUrl = '';
    let capturedHeader = '';
    const mockFetch: typeof fetch = async (input, init) => {
      capturedUrl = String(input);
      capturedHeader = (init?.headers as Record<string, string>)['x-goog-api-key'] ?? '';
      return new Response(JSON.stringify({ models: [{ name: 'models/gemini-2.0-flash' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };

    const gemini = new GeminiProvider(mockFetch);
    const res = await gemini.testConnection({
      providerId: 'gemini',
      authMethod: 'api_key',
      apiKey: 'AIzaTestKey123456',
      adminKey: null,
      organizationId: null,
      projectId: null,
      model: 'gemini-2.0-flash',
    });

    expect(res.ok).toBe(true);
    expect(res.modelsCount).toBe(1);
    expect(capturedUrl).not.toContain('AIzaTestKey123456');
    expect(capturedHeader).toBe('AIzaTestKey123456');
  });

  it('retrieves verified Anthropic Admin usage when admin API key is supplied', async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('/v1/models')) {
        return new Response(JSON.stringify({ data: [{ id: 'claude-3-5-sonnet-latest' }] }), {
          status: 200,
        });
      }
      return new Response(
        JSON.stringify({
          data: [
            {
              starting_at: '2026-12-16T00:00:00Z',
              ending_at: '2026-12-17T00:00:00Z',
              results: [
                { uncached_input_tokens: 1500, output_tokens: 500, model: 'claude-3-5-sonnet' },
              ],
            },
          ],
        }),
        { status: 200 }
      );
    };

    const claude = new ClaudeProvider(mockFetch);
    const res = await claude.syncUsage({
      providerId: 'claude',
      authMethod: 'admin_api_key',
      apiKey: 'sk-ant-api03-test',
      adminKey: 'sk-ant-admin-test',
      organizationId: null,
      projectId: null,
      model: 'claude-3-5-sonnet-latest',
    });

    expect(res.ok).toBe(true);
    expect(res.quotaSnapshot?.provenance).toBe('verified_provider');
    expect(res.quotaSnapshot?.dailyUsed).toBe(2000);
    expect(res.verifiedUsageRecords).toHaveLength(1);
  });

  it('extracts official OpenAI rate-limit headers during Codex Quick Chat', async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          model: 'gpt-4o-mini',
          choices: [{ message: { content: 'Hello from Codex!' } }],
          usage: { prompt_tokens: 12, completion_tokens: 8, total_tokens: 20 },
        }),
        {
          status: 200,
          headers: {
            'x-ratelimit-limit-requests': '500',
            'x-ratelimit-remaining-requests': '425',
            'x-ratelimit-reset-requests': '10m0s',
          },
        }
      );

    const codex = new CodexProvider(mockFetch);
    const res = await codex.sendChat(
      {
        providerId: 'codex',
        authMethod: 'api_key',
        apiKey: 'sk-test-openai',
        adminKey: null,
        organizationId: null,
        projectId: null,
        model: 'gpt-4o-mini',
      },
      [{ role: 'user', content: 'Hi' }]
    );

    expect(res.ok).toBe(true);
    expect(res.totalTokens).toBe(20);
    expect(res.rateLimitSnapshot?.provenance).toBe('verified_provider');
    expect(res.rateLimitSnapshot?.dailyUsed).toBe(75);
    expect(res.rateLimitSnapshot?.dailyRemaining).toBe(425);
  });

  it('triggers smart notifications at 75% threshold once per window and detects quota renewal', () => {
    const toasts: string[] = [];
    const mascotEvents: string[] = [];
    const notifier = new NotificationManager(db, settings, {
      showNativeToast: (_title, body) => toasts.push(body),
      notifyMascot: (evt) => mascotEvents.push(evt.bubbleText ?? ''),
    });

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
      recordedAt: '2026-12-16T09:00:00.000Z',
      requestsCount: 78,
      inputTokens: 1000,
      outputTokens: 500,
      totalTokens: 1500,
      costUsd: 0.01,
      provenance: 'local_estimated',
      source: 'quick_chat',
      modelName: 'claude-3-5-sonnet-latest',
      metadataJson: null,
    });

    const day1 = new Date('2026-12-16T10:00:00.000Z');
    const snap1 = analytics.buildDashboardSnapshot(day1);
    const first = notifier.evaluateSnapshot(snap1, day1);
    expect(first.some((n) => n.message.includes('Claude usage has reached 75%'))).toBe(true);

    // Second evaluation in same reset window should be deduplicated
    const second = notifier.evaluateSnapshot(snap1, day1);
    expect(second).toHaveLength(0);

    // Next UTC day -> quota renewal notification!
    const day2 = new Date('2026-12-17T01:00:00.000Z');
    const snap2 = analytics.buildDashboardSnapshot(day2);
    const renewed = notifier.evaluateSnapshot(snap2, day2);
    expect(renewed.some((n) => n.category === 'quota_renewed')).toBe(true);
    expect(toasts.length).toBeGreaterThanOrEqual(2);
    expect(mascotEvents.length).toBeGreaterThanOrEqual(2);
    void vi;
  });
});
