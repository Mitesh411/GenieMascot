import {
  anthropicMessageResponseSchema,
  anthropicModelsResponseSchema,
  anthropicUsageReportSchema,
} from '@shared/schemas';
import type { QuotaSnapshot, UsageRecord } from '@shared/types';
import {
  buildUnavailableSnapshot,
  fetchWithRetry,
  isNetworkOfflineError,
  parseProviderResetHeader,
  type DecryptedProviderAuth,
  type ProviderAdapter,
  type ProviderChatResult,
  type ProviderSyncResult,
  type ProviderTestResult,
} from './BaseProvider';

const ANTHROPIC_BASE = 'https://api.anthropic.com';
const ANTHROPIC_VERSION = '2023-06-01';

export class ClaudeProvider implements ProviderAdapter {
  public readonly providerId = 'claude' as const;
  public readonly displayName = 'Anthropic Claude';

  constructor(
    private fetchImpl: typeof fetch = globalThis.fetch,
    private retryBaseDelayMs = 600
  ) {}

  private extractRateLimitHeaders(headers: Headers): Record<string, string | number | null> {
    const reqLimit = headers.get('anthropic-ratelimit-requests-limit');
    const reqRemaining = headers.get('anthropic-ratelimit-requests-remaining');
    const reqReset = headers.get('anthropic-ratelimit-requests-reset');
    const tokLimit = headers.get('anthropic-ratelimit-tokens-limit');
    const tokRemaining = headers.get('anthropic-ratelimit-tokens-remaining');
    const tokReset = headers.get('anthropic-ratelimit-tokens-reset');

    return {
      requestsLimit: reqLimit ? Number(reqLimit) : null,
      requestsRemaining: reqRemaining ? Number(reqRemaining) : null,
      requestsResetAt: parseProviderResetHeader(reqReset),
      tokensLimit: tokLimit ? Number(tokLimit) : null,
      tokensRemaining: tokRemaining ? Number(tokRemaining) : null,
      tokensResetAt: parseProviderResetHeader(tokReset),
    };
  }

  public async testConnection(auth: DecryptedProviderAuth): Promise<ProviderTestResult> {
    const key = auth.apiKey ?? auth.adminKey;
    if (!key) {
      return {
        ok: false,
        statusCode: null,
        latencyMs: 0,
        modelsCount: null,
        error: 'No Anthropic API key configured.',
        authExpired: false,
      };
    }

    try {
      const { response, latencyMs } = await fetchWithRetry(`${ANTHROPIC_BASE}/v1/models`, {
        method: 'GET',
        headers: {
          'x-api-key': key,
          'anthropic-version': ANTHROPIC_VERSION,
        },
        baseDelayMs: this.retryBaseDelayMs,
        fetchImpl: this.fetchImpl,
      });

      if (response.status === 401 || response.status === 403) {
        return {
          ok: false,
          statusCode: response.status,
          latencyMs,
          modelsCount: null,
          error: 'Anthropic authentication expired or invalid. Please reconnect your account.',
          authExpired: true,
        };
      }

      if (response.status === 429) {
        return {
          ok: false,
          statusCode: response.status,
          latencyMs,
          modelsCount: null,
          error: 'Anthropic API rate limit reached after backoff retries. Please retry shortly.',
          authExpired: false,
          rateLimited: true,
        };
      }

      if (response.status >= 500) {
        return {
          ok: false,
          statusCode: response.status,
          latencyMs,
          modelsCount: null,
          error: `Anthropic service unavailable (HTTP ${response.status}). Showing cached usage.`,
          authExpired: false,
          serviceUnavailable: true,
        };
      }

      if (!response.ok) {
        return {
          ok: false,
          statusCode: response.status,
          latencyMs,
          modelsCount: null,
          error: `Anthropic API returned HTTP ${response.status}.`,
          authExpired: false,
        };
      }

      let json: unknown;
      try {
        json = await response.json();
      } catch {
        return {
          ok: false,
          statusCode: response.status,
          latencyMs,
          modelsCount: null,
          error: 'Invalid API response from Anthropic (malformed JSON).',
          authExpired: false,
        };
      }
      const parsed = anthropicModelsResponseSchema.safeParse(json);
      if (!parsed.success) {
        return {
          ok: false,
          statusCode: response.status,
          latencyMs,
          modelsCount: null,
          error: 'Invalid API response from Anthropic (unexpected response schema).',
          authExpired: false,
        };
      }
      return {
        ok: true,
        statusCode: response.status,
        latencyMs,
        modelsCount: parsed.data.data.length,
        error: null,
        authExpired: false,
      };
    } catch (err) {
      const offline = isNetworkOfflineError(err);
      return {
        ok: false,
        statusCode: null,
        latencyMs: 0,
        modelsCount: null,
        error: offline
          ? 'Offline — unable to reach Anthropic API. Showing cached usage.'
          : err instanceof Error
            ? err.message
            : 'Unable to reach Anthropic API.',
        authExpired: false,
        isOffline: offline,
      };
    }
  }

  public async syncUsage(auth: DecryptedProviderAuth): Promise<ProviderSyncResult> {
    const conn = await this.testConnection(auth);
    if (!conn.ok) {
      return {
        ok: false,
        latencyMs: conn.latencyMs,
        modelsCount: conn.modelsCount,
        authExpired: conn.authExpired,
        isOffline: conn.isOffline,
        serviceUnavailable: conn.serviceUnavailable,
        rateLimited: conn.rateLimited,
        error: conn.error,
        verifiedUsageRecords: [],
        // Preserve cached quota snapshot when offline, rate-limited, or server down
        quotaSnapshot: null,
      };
    }

    // If user configured an official Anthropic Admin API key (sk-ant-admin...),
    // query the official Organization Usage Report API for verified account usage.
    const adminKey = auth.adminKey || (auth.apiKey?.startsWith('sk-ant-admin') ? auth.apiKey : null);
    if (adminKey) {
      try {
        const now = new Date();
        const start = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        const url = new URL(`${ANTHROPIC_BASE}/v1/organizations/usage_report/messages`);
        url.searchParams.set('starting_at', start.toISOString());
        url.searchParams.set('ending_at', now.toISOString());
        url.searchParams.set('bucket_width', '1d');

        const { response, latencyMs } = await fetchWithRetry(url.toString(), {
          method: 'GET',
          headers: {
            'x-api-key': adminKey,
            'anthropic-version': ANTHROPIC_VERSION,
          },
          baseDelayMs: this.retryBaseDelayMs,
          fetchImpl: this.fetchImpl,
        });

        if (response.status === 401 || response.status === 403) {
          return {
            ok: false,
            latencyMs,
            modelsCount: conn.modelsCount,
            authExpired: true,
            error: 'Anthropic Admin token expired during usage refresh. Please reauthenticate.',
            verifiedUsageRecords: [],
            quotaSnapshot: null,
          };
        }

        if (response.status >= 500) {
          return {
            ok: false,
            latencyMs,
            modelsCount: conn.modelsCount,
            authExpired: false,
            serviceUnavailable: true,
            error: `Anthropic usage service unavailable (HTTP ${response.status}).`,
            verifiedUsageRecords: [],
            quotaSnapshot: null,
          };
        }

        if (response.ok) {
          const rawJson = await response.json();
          const parsed = anthropicUsageReportSchema.safeParse(rawJson);
          if (!parsed.success) {
            return {
              ok: false,
              latencyMs,
              modelsCount: conn.modelsCount,
              authExpired: false,
              error: 'Invalid API response from Anthropic Usage Report endpoint.',
              verifiedUsageRecords: [],
              quotaSnapshot: null,
            };
          }
          if (parsed.success) {
            const records: Array<Omit<UsageRecord, 'id'>> = [];
            let weeklyTokens = 0;
            let latestDayTokens = 0;

            for (const bucket of parsed.data.data) {
              let inputTokens = 0;
              let outputTokens = 0;
              for (const item of bucket.results) {
                inputTokens +=
                  (item.uncached_input_tokens ?? 0) + (item.cache_read_input_tokens ?? 0);
                outputTokens += item.output_tokens ?? 0;
              }
              const total = inputTokens + outputTokens;
              weeklyTokens += total;
              latestDayTokens = total;
              if (total > 0) {
                records.push({
                  providerId: 'claude',
                  recordedAt: bucket.starting_at,
                  requestsCount: Math.max(1, bucket.results.length),
                  inputTokens,
                  outputTokens,
                  totalTokens: total,
                  costUsd: 0,
                  provenance: 'verified_provider',
                  source: 'admin_api',
                  modelName: bucket.results[0]?.model ?? null,
                  metadataJson: JSON.stringify({ endingAt: bucket.ending_at }),
                });
              }
            }

            return {
              ok: true,
              latencyMs,
              modelsCount: conn.modelsCount,
              authExpired: false,
              error: null,
              verifiedUsageRecords: records,
              quotaSnapshot: {
                providerId: 'claude',
                capturedAt: new Date().toISOString(),
                dailyUsed: latestDayTokens,
                dailyLimit: null,
                dailyRemaining: null,
                weeklyUsed: weeklyTokens,
                weeklyLimit: null,
                weeklyRemaining: null,
                unit: 'tokens',
                resetAt: null,
                provenance: 'verified_provider',
                provenanceDetail: 'Verified via Anthropic Admin Organization Usage API.',
                rawHeadersJson: null,
              },
            };
          }
        }
      } catch {
        // Fall through cleanly with explicit explanation
      }
    }

    // Standard Anthropic API key: connection verified, but Anthropic does not expose
    // historical account-wide usage without an Admin API key.
    return {
      ok: true,
      latencyMs: conn.latencyMs,
      modelsCount: conn.modelsCount,
      authExpired: false,
      error: null,
      verifiedUsageRecords: [],
      quotaSnapshot: buildUnavailableSnapshot(
        'claude',
        'unavailable',
        'Connected to Anthropic API. Standard API keys only return live rate-limit headers on message requests; add an Anthropic Admin API key for official organization usage history.'
      ),
    };
  }

  public async sendChat(
    auth: DecryptedProviderAuth,
    messages: Array<{ role: 'user' | 'assistant'; content: string }>
  ): Promise<ProviderChatResult> {
    if (!auth.apiKey) {
      return {
        ok: false,
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
        estimatedCostUsd: 0,
        error: 'Connect a standard Anthropic API key to use Quick AI Chat with Claude.',
      };
    }

    try {
      const { response } = await fetchWithRetry(`${ANTHROPIC_BASE}/v1/messages`, {
        method: 'POST',
        headers: {
          'x-api-key': auth.apiKey,
          'anthropic-version': ANTHROPIC_VERSION,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          model: auth.model || 'claude-3-5-sonnet-latest',
          max_tokens: 1024,
          system:
            'You are AI Genie, a friendly, concise, professional desktop AI companion helping the user stay productive.',
          messages: messages.map((m) => ({ role: m.role, content: m.content })),
        }),
        fetchImpl: this.fetchImpl,
      });

      const rateLimits = this.extractRateLimitHeaders(response.headers);

      if (response.status === 401 || response.status === 403) {
        return {
          ok: false,
          inputTokens: 0,
          outputTokens: 0,
          totalTokens: 0,
          estimatedCostUsd: 0,
          error: 'Anthropic authentication rejected. Verify your API key.',
          authExpired: true,
        };
      }

      if (!response.ok) {
        return {
          ok: false,
          inputTokens: 0,
          outputTokens: 0,
          totalTokens: 0,
          estimatedCostUsd: 0,
          error: `Anthropic API error (HTTP ${response.status}).`,
        };
      }

      const json = await response.json();
      const parsed = anthropicMessageResponseSchema.safeParse(json);
      if (!parsed.success) {
        return {
          ok: false,
          inputTokens: 0,
          outputTokens: 0,
          totalTokens: 0,
          estimatedCostUsd: 0,
          error: 'Unexpected response format from Anthropic API.',
        };
      }

      const text = parsed.data.content
        .filter((c) => c.type === 'text' && c.text)
        .map((c) => c.text)
        .join('\n');

      const inputTokens = parsed.data.usage?.input_tokens ?? 0;
      const outputTokens = parsed.data.usage?.output_tokens ?? 0;
      const totalTokens = inputTokens + outputTokens;

      const reqLimit =
        typeof rateLimits.requestsLimit === 'number' ? rateLimits.requestsLimit : null;
      const reqRem =
        typeof rateLimits.requestsRemaining === 'number' ? rateLimits.requestsRemaining : null;
      const reqReset =
        typeof rateLimits.requestsResetAt === 'string' ? rateLimits.requestsResetAt : null;

      const rateLimitSnapshot: Omit<QuotaSnapshot, 'id'> | undefined =
        reqLimit !== null && reqRem !== null
          ? {
              providerId: 'claude',
              capturedAt: new Date().toISOString(),
              dailyUsed: Math.max(0, reqLimit - reqRem),
              dailyLimit: reqLimit,
              dailyRemaining: reqRem,
              weeklyUsed: null,
              weeklyLimit: null,
              weeklyRemaining: null,
              unit: 'requests',
              resetAt: reqReset,
              provenance: 'verified_provider',
              provenanceDetail: 'Verified from official Anthropic rate-limit response headers.',
              rawHeadersJson: JSON.stringify(rateLimits),
            }
          : undefined;

      return {
        ok: true,
        replyText: text || '(No text returned)',
        modelName: parsed.data.model ?? auth.model,
        inputTokens,
        outputTokens,
        totalTokens,
        estimatedCostUsd: (inputTokens * 3 + outputTokens * 15) / 1_000_000,
        rateLimitSnapshot,
      };
    } catch (err) {
      return {
        ok: false,
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
        estimatedCostUsd: 0,
        error: err instanceof Error ? err.message : 'Anthropic chat request failed.',
      };
    }
  }
}
