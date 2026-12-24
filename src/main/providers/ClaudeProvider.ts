import {
  anthropicMessageResponseSchema,
  anthropicModelsResponseSchema,
  anthropicStreamEventSchema,
  anthropicUsageReportSchema,
} from '@shared/schemas';
import type { QuotaSnapshot, UsageRecord } from '@shared/types';
import { estimateCostUsd } from '@shared/pricing';
import { DEFAULT_MODEL, filterChatModels } from '@shared/modelCatalog';
import {
  buildUnavailableSnapshot,
  chatFailure,
  chatFailureFromError,
  fetchWithRetry,
  handleJsonResponse,
  parseFiniteNumber,
  parseProviderResetHeader,
  testFailure,
  testFailureFromError,
  testFailureFromResponse,
  isEventStream,
  iterateSseEvents,
  parseSseJson,
  type ChatRequestOptions,
  type ChatTurn,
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
      requestsLimit: parseFiniteNumber(reqLimit),
      requestsRemaining: parseFiniteNumber(reqRemaining),
      requestsResetAt: parseProviderResetHeader(reqReset),
      tokensLimit: parseFiniteNumber(tokLimit),
      tokensRemaining: parseFiniteNumber(tokRemaining),
      tokensResetAt: parseProviderResetHeader(tokReset),
    };
  }

  public async testConnection(auth: DecryptedProviderAuth): Promise<ProviderTestResult> {
    const key = auth.apiKey ?? auth.adminKey;
    if (!key) {
      return testFailure('No Anthropic API key configured.');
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

      const res = await handleJsonResponse(response, anthropicModelsResponseSchema, {
        auth: 'Anthropic authentication expired or invalid. Please reconnect your account.',
        rateLimited: 'Anthropic API rate limit reached after backoff retries. Please retry shortly.',
        serviceUnavailable: (status) =>
          `Anthropic service unavailable (HTTP ${status}). Showing cached usage.`,
        httpError: (status) => `Anthropic API returned HTTP ${status}.`,
        malformedJson: 'Invalid API response from Anthropic (malformed JSON).',
        invalidSchema: 'Invalid API response from Anthropic (unexpected response schema).',
      });
      if (!res.ok) return testFailureFromResponse(res, latencyMs);

      return {
        ok: true,
        statusCode: res.status,
        latencyMs,
        modelsCount: res.data.data.length,
        modelIds: filterChatModels('claude', res.data.data.map((m) => ({ id: m.id }))),
        error: null,
        authExpired: false,
      };
    } catch (err) {
      return testFailureFromError(err, 'Anthropic');
    }
  }

  public async syncUsage(auth: DecryptedProviderAuth): Promise<ProviderSyncResult> {
    const conn = await this.testConnection(auth);
    if (!conn.ok) {
      return {
        ok: false,
        latencyMs: conn.latencyMs,
        modelsCount: conn.modelsCount,
        modelIds: conn.modelIds,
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
        modelIds: conn.modelIds,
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
        modelIds: conn.modelIds,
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
        modelIds: conn.modelIds,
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
              let costUsd = 0;
              for (const item of bucket.results) {
                const itemIn =
                  (item.uncached_input_tokens ?? 0) + (item.cache_read_input_tokens ?? 0);
                const itemOut = item.output_tokens ?? 0;
                inputTokens += itemIn;
                outputTokens += itemOut;
                // N-01: estimate per model group; unknown models contribute no cost.
                costUsd +=
                  estimateCostUsd('claude', item.model, itemIn, itemOut, new Date(bucket.starting_at))
                    .costUsd ?? 0;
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
                  costUsd: Math.round(costUsd * 1_000_000) / 1_000_000,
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
        modelIds: conn.modelIds,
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
        modelIds: conn.modelIds,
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
    messages: ChatTurn[],
    options: ChatRequestOptions = {}
  ): Promise<ProviderChatResult> {
    if (!auth.apiKey) {
      return chatFailure('Connect a standard Anthropic API key to use Quick AI Chat with Claude.');
    }
    const stream = Boolean(options.onDelta);

    try {
      const { response } = await fetchWithRetry(`${ANTHROPIC_BASE}/v1/messages`, {
        method: 'POST',
        headers: {
          'x-api-key': auth.apiKey,
          'anthropic-version': ANTHROPIC_VERSION,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          model: auth.model || DEFAULT_MODEL.claude,
          max_tokens: 1024,
          system:
            'You are AI Genie, a friendly, concise, professional desktop AI companion helping the user stay productive.',
          messages: messages.map((m) => ({ role: m.role, content: m.content })),
          ...(stream ? { stream: true } : {}),
        }),
        baseDelayMs: this.retryBaseDelayMs,
        fetchImpl: this.fetchImpl,
      });

      const rateLimits = this.extractRateLimitHeaders(response.headers);
      let text = '';
      let model: string | undefined;
      let inputTokens = 0;
      let outputTokens = 0;
      let streamed = false;

      if (stream && response.ok && isEventStream(response)) {
        // N-06: Messages API streaming (message_start → content_block_delta* → message_delta → message_stop)
        streamed = true;
        let sawEvent = false;
        for await (const evt of iterateSseEvents(response.body)) {
          const e = parseSseJson(evt.data, anthropicStreamEventSchema);
          if (!e) continue;
          sawEvent = true;
          if (e.type === 'error') {
            return chatFailure(`Anthropic stream error: ${e.error?.message ?? 'unknown error'}`);
          }
          if (e.type === 'message_start') {
            model = e.message?.model ?? model;
            inputTokens = e.message?.usage?.input_tokens ?? inputTokens;
            outputTokens = e.message?.usage?.output_tokens ?? outputTokens;
          } else if (e.type === 'content_block_delta' && e.delta?.type === 'text_delta' && e.delta.text) {
            text += e.delta.text;
            options.onDelta?.(e.delta.text);
          } else if (e.type === 'message_delta') {
            outputTokens = e.usage?.output_tokens ?? outputTokens;
            inputTokens = e.usage?.input_tokens ?? inputTokens;
          }
        }
        if (!sawEvent) return chatFailure('Unexpected response format from Anthropic API.');
      } else {
        const res = await handleJsonResponse(response, anthropicMessageResponseSchema, {
          auth: 'Anthropic authentication rejected. Verify your API key.',
          rateLimited: 'Anthropic API rate limit reached. Please wait a moment and try again.',
          serviceUnavailable: (status) =>
            `Anthropic service unavailable (HTTP ${status}). Please try again shortly.`,
          httpError: (status) => `Anthropic API error (HTTP ${status}).`,
          malformedJson: 'Invalid API response from Anthropic (malformed JSON).',
          invalidSchema: 'Unexpected response format from Anthropic API.',
        });
        if (!res.ok) {
          return chatFailure(res.error, res.authExpired ? { authExpired: true } : {});
        }
        text = res.data.content
          .filter((c) => c.type === 'text' && c.text)
          .map((c) => c.text)
          .join('\n');
        model = res.data.model;
        inputTokens = res.data.usage?.input_tokens ?? 0;
        outputTokens = res.data.usage?.output_tokens ?? 0;
        if (text) options.onDelta?.(text);
      }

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
        modelName: model ?? auth.model,
        inputTokens,
        outputTokens,
        totalTokens,
        estimatedCostUsd:
          estimateCostUsd('claude', model ?? auth.model, inputTokens, outputTokens).costUsd ?? 0,
        rateLimitSnapshot,
        streamed,
      };
    } catch (err) {
      return chatFailureFromError(err, 'Anthropic chat request failed.', 'Anthropic');
    }
  }
}
