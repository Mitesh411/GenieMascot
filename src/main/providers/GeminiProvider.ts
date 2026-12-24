import {
  geminiGenerateResponseSchema,
  geminiModelsListStrictSchema,
  geminiStreamChunkSchema,
} from '@shared/schemas';
import type { UsageRecord } from '@shared/types';
import { estimateCostUsd } from '@shared/pricing';
import { DEFAULT_MODEL, filterChatModels } from '@shared/modelCatalog';
import {
  buildUnavailableSnapshot,
  chatFailure,
  chatFailureFromError,
  fetchWithRetry,
  handleJsonResponse,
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

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta';

export class GeminiProvider implements ProviderAdapter {
  public readonly providerId = 'gemini' as const;
  public readonly displayName = 'Google Gemini';

  constructor(
    private fetchImpl: typeof fetch = globalThis.fetch,
    private retryBaseDelayMs = 600
  ) {}

  public async testConnection(auth: DecryptedProviderAuth): Promise<ProviderTestResult> {
    if (!auth.apiKey) {
      return testFailure('No Google Gemini API key configured.');
    }

    try {
      // Pass API key via official x-goog-api-key header (never query string) so it cannot leak in URLs
      const { response, latencyMs } = await fetchWithRetry(`${GEMINI_BASE}/models`, {
        method: 'GET',
        headers: {
          'x-goog-api-key': auth.apiKey,
        },
        baseDelayMs: this.retryBaseDelayMs,
        fetchImpl: this.fetchImpl,
      });

      // Gemini answers an invalid key with HTTP 400: the key is rejected but not "expired".
      if (response.status === 400) {
        return testFailure('Google Gemini API key rejected. Verify your key in Google AI Studio.', {
          statusCode: 400,
          latencyMs,
        });
      }

      const res = await handleJsonResponse(response, geminiModelsListStrictSchema, {
        auth: 'Google Gemini API key rejected. Verify your key in Google AI Studio.',
        rateLimited: 'Google Gemini rate limit reached after backoff retries.',
        serviceUnavailable: (status) =>
          `Google Gemini service unavailable (HTTP ${status}). Showing cached usage.`,
        httpError: (status) => `Google Gemini API returned HTTP ${status}.`,
        malformedJson: 'Invalid API response from Google Gemini (malformed JSON).',
        invalidSchema: 'Invalid API response from Google Gemini (unexpected response schema).',
      });
      if (!res.ok) return testFailureFromResponse(res, latencyMs);

      return {
        ok: true,
        statusCode: res.status,
        latencyMs,
        modelsCount: res.data.models.length,
        modelIds: filterChatModels(
          'gemini',
          res.data.models.map((m) => ({
            id: m.name,
            supportedGenerationMethods: m.supportedGenerationMethods,
          }))
        ),
        error: null,
        authExpired: false,
      };
    } catch (err) {
      return testFailureFromError(err, 'Google Gemini');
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

    // If user configured Google Cloud OAuth Monitoring (Bearer token in adminKey + projectId),
    // query official Cloud Monitoring API for generativelanguage.googleapis.com request counts.
    if (auth.authMethod === 'google_oauth_monitoring' && auth.adminKey && auth.projectId) {
      try {
        const end = new Date();
        const start = new Date(end.getTime() - 24 * 60 * 60 * 1000);
        const url = new URL(
          `https://monitoring.googleapis.com/v3/projects/${encodeURIComponent(auth.projectId)}/timeSeries`
        );
        url.searchParams.set(
          'filter',
          'metric.type="serviceruntime.googleapis.com/api/request_count" AND resource.labels.service="generativelanguage.googleapis.com"'
        );
        url.searchParams.set('interval.startTime', start.toISOString());
        url.searchParams.set('interval.endTime', end.toISOString());

        const { response, latencyMs } = await fetchWithRetry(url.toString(), {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${auth.adminKey}`,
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
            error: 'Google OAuth token expired during usage refresh. Please reauthenticate.',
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
            error: `Google Cloud Monitoring service unavailable (HTTP ${response.status}).`,
            verifiedUsageRecords: [],
            quotaSnapshot: null,
          };
        }

        if (response.ok) {
          const data = (await response.json()) as {
            timeSeries?: Array<{
              points?: Array<{ value?: { int64Value?: string; doubleValue?: number } }>;
            }>;
          };
          let totalReqs = 0;
          for (const series of data.timeSeries ?? []) {
            for (const pt of series.points ?? []) {
              totalReqs += Number(pt.value?.int64Value ?? pt.value?.doubleValue ?? 0);
            }
          }
          const records: Array<Omit<UsageRecord, 'id'>> =
            totalReqs > 0
              ? [
                  {
                    providerId: 'gemini',
                    recordedAt: end.toISOString(),
                    requestsCount: totalReqs,
                    inputTokens: 0,
                    outputTokens: 0,
                    totalTokens: 0,
                    costUsd: 0,
                    provenance: 'verified_provider',
                    source: 'cloud_monitoring',
                    modelName: auth.model,
                    metadataJson: JSON.stringify({ projectId: auth.projectId }),
                  },
                ]
              : [];

          return {
            ok: true,
            latencyMs,
            modelsCount: conn.modelsCount,
        modelIds: conn.modelIds,
            authExpired: false,
            error: null,
            verifiedUsageRecords: records,
            quotaSnapshot: {
              providerId: 'gemini',
              capturedAt: end.toISOString(),
              dailyUsed: totalReqs,
              dailyLimit: null,
              dailyRemaining: null,
              weeklyUsed: null,
              weeklyLimit: null,
              weeklyRemaining: null,
              unit: 'requests',
              resetAt: null,
              provenance: 'verified_provider',
              provenanceDetail: 'Verified via Google Cloud Monitoring API.',
              rawHeadersJson: null,
            },
          };
        }
      } catch {
        // Fall back transparently to unavailable official quota endpoint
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
        'gemini',
        'unavailable',
        'Connected to Google Gemini API. Standard AI Studio API keys do not expose an account-wide daily quota endpoint; local Quick Chat usage is tracked automatically and you can optionally connect Google Cloud Monitoring.'
      ),
    };
  }

  public async sendChat(
    auth: DecryptedProviderAuth,
    messages: ChatTurn[],
    options: ChatRequestOptions = {}
  ): Promise<ProviderChatResult> {
    if (!auth.apiKey) {
      return chatFailure('Connect a Google Gemini API key to use Quick AI Chat.');
    }

    const modelName = auth.model || DEFAULT_MODEL.gemini;
    const stream = Boolean(options.onDelta);
    const endpoint = stream ? 'streamGenerateContent?alt=sse' : 'generateContent';
    try {
      const { response } = await fetchWithRetry(
        `${GEMINI_BASE}/models/${encodeURIComponent(modelName)}:${endpoint}`,
        {
          method: 'POST',
          headers: {
            'x-goog-api-key': auth.apiKey,
            'content-type': 'application/json',
          },
          body: JSON.stringify({
            system_instruction: {
              parts: [
                {
                  text: 'You are AI Genie, a friendly, concise, professional desktop AI companion.',
                },
              ],
            },
            contents: messages.map((m) => ({
              role: m.role === 'assistant' ? 'model' : 'user',
              parts: [{ text: m.content }],
            })),
          }),
          baseDelayMs: this.retryBaseDelayMs,
          fetchImpl: this.fetchImpl,
        }
      );

      let text = '';
      let inputTokens = 0;
      let outputTokens = 0;
      let totalTokens = 0;
      let streamed = false;

      if (stream && response.ok && isEventStream(response)) {
        // N-06: streamGenerateContent (alt=sse). Each chunk adds text; usageMetadata is cumulative.
        streamed = true;
        let sawChunk = false;
        for await (const evt of iterateSseEvents(response.body)) {
          const chunk = parseSseJson(evt.data, geminiStreamChunkSchema);
          if (!chunk) continue;
          sawChunk = true;
          if (chunk.error) {
            return chatFailure(`Google Gemini stream error: ${chunk.error.message ?? 'unknown error'}`);
          }
          const piece = chunk.candidates[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
          if (piece) {
            text += piece;
            options.onDelta?.(piece);
          }
          if (chunk.usageMetadata) {
            inputTokens = chunk.usageMetadata.promptTokenCount;
            outputTokens = chunk.usageMetadata.candidatesTokenCount;
            totalTokens = chunk.usageMetadata.totalTokenCount;
          }
        }
        if (!sawChunk) return chatFailure('Unexpected response format from Google Gemini API.');
        text = text.trim();
        if (!totalTokens) totalTokens = inputTokens + outputTokens;
      } else {
        const res = await handleJsonResponse(response, geminiGenerateResponseSchema, {
          auth: 'Google Gemini authentication failed. Verify your API key.',
          rateLimited: 'Google Gemini rate limit reached. Please wait a moment and try again.',
          serviceUnavailable: (status) =>
            `Google Gemini service unavailable (HTTP ${status}). Please try again shortly.`,
          httpError: (status) => `Google Gemini API error (HTTP ${status}).`,
          malformedJson: 'Invalid API response from Google Gemini (malformed JSON).',
          invalidSchema: 'Unexpected response format from Google Gemini API.',
        });
        if (!res.ok) {
          return chatFailure(res.error, res.authExpired ? { authExpired: true } : {});
        }
        text =
          res.data.candidates[0]?.content?.parts
            ?.map((p) => p.text ?? '')
            .join('\n')
            .trim() ?? '';
        inputTokens = res.data.usageMetadata?.promptTokenCount ?? 0;
        outputTokens = res.data.usageMetadata?.candidatesTokenCount ?? 0;
        totalTokens = res.data.usageMetadata?.totalTokenCount ?? inputTokens + outputTokens;
        if (text) options.onDelta?.(text);
      }

      return {
        ok: true,
        replyText: text || '(No text returned)',
        modelName,
        inputTokens,
        outputTokens,
        totalTokens,
        estimatedCostUsd:
          estimateCostUsd('gemini', modelName, inputTokens, outputTokens).costUsd ?? 0,
        streamed,
      };
    } catch (err) {
      return chatFailureFromError(err, 'Google Gemini chat request failed.', 'Google Gemini');
    }
  }
}
