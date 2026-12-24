import {
  openaiChatResponseSchema,
  openaiModelsResponseSchema,
  openaiStreamChunkSchema,
  openaiUsageCompletionsSchema,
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

const OPENAI_BASE = 'https://api.openai.com/v1';

export class CodexProvider implements ProviderAdapter {
  public readonly providerId = 'codex' as const;
  public readonly displayName = 'OpenAI Codex';

  constructor(
    private fetchImpl: typeof fetch = globalThis.fetch,
    private retryBaseDelayMs = 600
  ) {}

  private buildHeaders(apiKey: string, orgId?: string | null): Record<string, string> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${apiKey}`,
    };
    if (orgId) {
      headers['OpenAI-Organization'] = orgId;
    }
    return headers;
  }

  private extractRateLimitHeaders(headers: Headers): Record<string, string | number | null> {
    const reqLimit = headers.get('x-ratelimit-limit-requests');
    const reqRem = headers.get('x-ratelimit-remaining-requests');
    const reqReset = headers.get('x-ratelimit-reset-requests');
    const tokLimit = headers.get('x-ratelimit-limit-tokens');
    const tokRem = headers.get('x-ratelimit-remaining-tokens');
    const tokReset = headers.get('x-ratelimit-reset-tokens');

    return {
      requestsLimit: parseFiniteNumber(reqLimit),
      requestsRemaining: parseFiniteNumber(reqRem),
      requestsResetAt: parseProviderResetHeader(reqReset),
      tokensLimit: parseFiniteNumber(tokLimit),
      tokensRemaining: parseFiniteNumber(tokRem),
      tokensResetAt: parseProviderResetHeader(tokReset),
    };
  }

  public async testConnection(auth: DecryptedProviderAuth): Promise<ProviderTestResult> {
    const key = auth.apiKey ?? auth.adminKey;
    if (!key) {
      return testFailure('No OpenAI / Codex API key configured.');
    }

    try {
      const { response, latencyMs } = await fetchWithRetry(`${OPENAI_BASE}/models`, {
        method: 'GET',
        headers: this.buildHeaders(key, auth.organizationId),
        baseDelayMs: this.retryBaseDelayMs,
        fetchImpl: this.fetchImpl,
      });

      const res = await handleJsonResponse(response, openaiModelsResponseSchema, {
        auth: 'OpenAI authentication expired or invalid. Please reconnect your account.',
        rateLimited: 'OpenAI API rate limit reached after backoff retries. Please retry shortly.',
        serviceUnavailable: (status) =>
          `OpenAI service unavailable (HTTP ${status}). Showing cached usage.`,
        httpError: (status) => `OpenAI API returned HTTP ${status}.`,
        malformedJson: 'Invalid API response from OpenAI (malformed JSON).',
        invalidSchema: 'Invalid API response from OpenAI (unexpected response schema).',
      });
      if (!res.ok) return testFailureFromResponse(res, latencyMs);

      return {
        ok: true,
        statusCode: res.status,
        latencyMs,
        modelsCount: res.data.data.length,
        modelIds: filterChatModels('codex', res.data.data.map((m) => ({ id: m.id }))),
        error: null,
        authExpired: false,
      };
    } catch (err) {
      return testFailureFromError(err, 'OpenAI');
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
        quotaSnapshot: null,
      };
    }

    // If user configured an official OpenAI Admin Key (sk-admin-...), fetch verified Organization Usage API.
    const adminKey = auth.adminKey || (auth.apiKey?.startsWith('sk-admin-') ? auth.apiKey : null);
    if (adminKey) {
      try {
        const nowSec = Math.floor(Date.now() / 1000);
        const startSec = nowSec - 7 * 24 * 60 * 60;
        const url = new URL(`${OPENAI_BASE}/organization/usage/completions`);
        url.searchParams.set('start_time', String(startSec));
        url.searchParams.set('end_time', String(nowSec));
        url.searchParams.set('bucket_width', '1d');

        const { response, latencyMs } = await fetchWithRetry(url.toString(), {
          method: 'GET',
          headers: this.buildHeaders(adminKey, auth.organizationId),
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
            error: 'OpenAI Admin token expired during usage refresh. Please reauthenticate.',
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
            error: `OpenAI usage service unavailable (HTTP ${response.status}).`,
            verifiedUsageRecords: [],
            quotaSnapshot: null,
          };
        }

        if (response.ok) {
          const json = await response.json();
          const parsed = openaiUsageCompletionsSchema.safeParse(json);
          if (!parsed.success) {
            return {
              ok: false,
              latencyMs,
              modelsCount: conn.modelsCount,
        modelIds: conn.modelIds,
              authExpired: false,
              error: 'Invalid API response from OpenAI Organization Usage endpoint.',
              verifiedUsageRecords: [],
              quotaSnapshot: null,
            };
          }
          if (parsed.success) {
            const records: Array<Omit<UsageRecord, 'id'>> = [];
            let weeklyRequests = 0;
            let latestDayRequests = 0;

            for (const bucket of parsed.data.data) {
              let reqs = 0;
              let inputTokens = 0;
              let outputTokens = 0;
              let costUsd = 0;
              for (const item of bucket.results) {
                reqs += item.num_model_requests ?? 0;
                inputTokens += item.input_tokens ?? 0;
                outputTokens += item.output_tokens ?? 0;
                // N-01: estimate per model group; unknown models contribute no cost.
                costUsd +=
                  estimateCostUsd(
                    'codex',
                    item.model,
                    item.input_tokens ?? 0,
                    item.output_tokens ?? 0,
                    new Date(bucket.start_time * 1000)
                  ).costUsd ?? 0;
              }
              weeklyRequests += reqs;
              latestDayRequests = reqs;
              if (reqs > 0 || inputTokens + outputTokens > 0) {
                records.push({
                  providerId: 'codex',
                  recordedAt: new Date(bucket.start_time * 1000).toISOString(),
                  requestsCount: reqs,
                  inputTokens,
                  outputTokens,
                  totalTokens: inputTokens + outputTokens,
                  costUsd: Math.round(costUsd * 1_000_000) / 1_000_000,
                  provenance: 'verified_provider',
                  source: 'admin_api',
                  modelName: bucket.results[0]?.model ?? null,
                  metadataJson: JSON.stringify({ endTime: bucket.end_time }),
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
                providerId: 'codex',
                capturedAt: new Date().toISOString(),
                dailyUsed: latestDayRequests,
                dailyLimit: null,
                dailyRemaining: null,
                weeklyUsed: weeklyRequests,
                weeklyLimit: null,
                weeklyRemaining: null,
                unit: 'requests',
                resetAt: null,
                provenance: 'verified_provider',
                provenanceDetail: 'Verified via OpenAI Organization Usage API.',
                rawHeadersJson: null,
              },
            };
          }
        }
      } catch {
        // Fall through cleanly
      }
    }

    return {
      ok: true,
      latencyMs: conn.latencyMs,
      modelsCount: conn.modelsCount,
        modelIds: conn.modelIds,
      authExpired: false,
      error: null,
      verifiedUsageRecords: [],
      quotaSnapshot: buildUnavailableSnapshot(
        'codex',
        'unavailable',
        'Connected to OpenAI API. Standard API keys return rate-limit headers on chat/completion requests; add an OpenAI Admin API key for official organization usage history.'
      ),
    };
  }

  public async sendChat(
    auth: DecryptedProviderAuth,
    messages: ChatTurn[],
    options: ChatRequestOptions = {}
  ): Promise<ProviderChatResult> {
    if (!auth.apiKey) {
      return chatFailure('Connect an OpenAI API key to use Quick AI Chat with Codex.');
    }

    const modelName = auth.model || DEFAULT_MODEL.codex;
    const stream = Boolean(options.onDelta);
    try {
      const { response } = await fetchWithRetry(`${OPENAI_BASE}/chat/completions`, {
        method: 'POST',
        headers: {
          ...this.buildHeaders(auth.apiKey, auth.organizationId),
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          model: modelName,
          messages: [
            {
              role: 'system',
              content:
                'You are AI Genie, a friendly, concise, professional desktop AI coding and productivity companion.',
            },
            ...messages.map((m) => ({ role: m.role, content: m.content })),
          ],
          ...(stream ? { stream: true, stream_options: { include_usage: true } } : {}),
        }),
        baseDelayMs: this.retryBaseDelayMs,
        fetchImpl: this.fetchImpl,
      });

      const rateLimits = this.extractRateLimitHeaders(response.headers);
      let text = '';
      let model: string | undefined;
      let inputTokens = 0;
      let outputTokens = 0;
      let totalTokens = 0;
      let streamed = false;

      if (stream && response.ok && isEventStream(response)) {
        // N-06: Chat Completions streaming; the final chunk carries usage (include_usage).
        streamed = true;
        let sawChunk = false;
        for await (const evt of iterateSseEvents(response.body)) {
          if (evt.data === '[DONE]') break;
          const chunk = parseSseJson(evt.data, openaiStreamChunkSchema);
          if (!chunk) continue;
          sawChunk = true;
          if (chunk.error) {
            return chatFailure(`OpenAI stream error: ${chunk.error.message ?? 'unknown error'}`);
          }
          model = chunk.model ?? model;
          for (const choice of chunk.choices) {
            const piece = choice.delta?.content;
            if (piece) {
              text += piece;
              options.onDelta?.(piece);
            }
          }
          if (chunk.usage) {
            inputTokens = chunk.usage.prompt_tokens;
            outputTokens = chunk.usage.completion_tokens;
            totalTokens = chunk.usage.total_tokens;
          }
        }
        if (!sawChunk) return chatFailure('Unexpected response format from OpenAI API.');
        text = text.trim();
        if (!totalTokens) totalTokens = inputTokens + outputTokens;
      } else {
        const res = await handleJsonResponse(response, openaiChatResponseSchema, {
          auth: 'OpenAI authentication failed. Check your API key.',
          rateLimited: 'OpenAI API rate limit reached. Please wait a moment and try again.',
          serviceUnavailable: (status) =>
            `OpenAI service unavailable (HTTP ${status}). Please try again shortly.`,
          httpError: (status) => `OpenAI API error (HTTP ${status}).`,
          malformedJson: 'Invalid API response from OpenAI (malformed JSON).',
          invalidSchema: 'Unexpected response format from OpenAI API.',
        });
        if (!res.ok) {
          return chatFailure(res.error, res.authExpired ? { authExpired: true } : {});
        }
        text = res.data.choices[0]?.message?.content?.trim() ?? '';
        model = res.data.model;
        inputTokens = res.data.usage?.prompt_tokens ?? 0;
        outputTokens = res.data.usage?.completion_tokens ?? 0;
        totalTokens = res.data.usage?.total_tokens ?? inputTokens + outputTokens;
        if (text) options.onDelta?.(text);
      }

      const reqLimit =
        typeof rateLimits.requestsLimit === 'number' ? rateLimits.requestsLimit : null;
      const reqRem =
        typeof rateLimits.requestsRemaining === 'number' ? rateLimits.requestsRemaining : null;
      const reqReset =
        typeof rateLimits.requestsResetAt === 'string' ? rateLimits.requestsResetAt : null;

      const rateLimitSnapshot: Omit<QuotaSnapshot, 'id'> | undefined =
        reqLimit !== null && reqRem !== null
          ? {
              providerId: 'codex',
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
              provenanceDetail: 'Verified from official OpenAI rate-limit response headers.',
              rawHeadersJson: JSON.stringify(rateLimits),
            }
          : undefined;

      return {
        ok: true,
        replyText: text || '(No text returned)',
        modelName: model ?? modelName,
        inputTokens,
        outputTokens,
        totalTokens,
        estimatedCostUsd:
          estimateCostUsd('codex', model ?? modelName, inputTokens, outputTokens).costUsd ?? 0,
        rateLimitSnapshot,
        streamed,
      };
    } catch (err) {
      return chatFailureFromError(err, 'OpenAI chat request failed.', 'OpenAI');
    }
  }
}
