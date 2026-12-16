import {
  geminiGenerateResponseSchema,
  geminiModelsResponseSchema,
} from '@shared/schemas';
import type { UsageRecord } from '@shared/types';
import {
  buildUnavailableSnapshot,
  fetchWithRetry,
  isNetworkOfflineError,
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
      return {
        ok: false,
        statusCode: null,
        latencyMs: 0,
        modelsCount: null,
        error: 'No Google Gemini API key configured.',
        authExpired: false,
      };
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

      if (response.status === 401 || response.status === 403 || response.status === 400) {
        return {
          ok: false,
          statusCode: response.status,
          latencyMs,
          modelsCount: null,
          error: 'Google Gemini API key rejected. Verify your key in Google AI Studio.',
          authExpired: response.status === 401 || response.status === 403,
        };
      }

      if (response.status === 429) {
        return {
          ok: false,
          statusCode: response.status,
          latencyMs,
          modelsCount: null,
          error: 'Google Gemini rate limit reached after backoff retries.',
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
          error: `Google Gemini service unavailable (HTTP ${response.status}). Showing cached usage.`,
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
          error: `Google Gemini API returned HTTP ${response.status}.`,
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
          error: 'Invalid API response from Google Gemini (malformed JSON).',
          authExpired: false,
        };
      }
      const parsed = geminiModelsResponseSchema.safeParse(json);
      if (!parsed.success || !Array.isArray((json as Record<string, unknown>)?.models)) {
        return {
          ok: false,
          statusCode: response.status,
          latencyMs,
          modelsCount: null,
          error: 'Invalid API response from Google Gemini (unexpected response schema).',
          authExpired: false,
        };
      }
      return {
        ok: true,
        statusCode: response.status,
        latencyMs,
        modelsCount: parsed.data.models.length,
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
          ? 'Offline — unable to reach Google Gemini API. Showing cached usage.'
          : err instanceof Error
            ? err.message
            : 'Unable to reach Google Gemini API.',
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
    messages: Array<{ role: 'user' | 'assistant'; content: string }>
  ): Promise<ProviderChatResult> {
    if (!auth.apiKey) {
      return {
        ok: false,
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
        estimatedCostUsd: 0,
        error: 'Connect a Google Gemini API key to use Quick AI Chat.',
      };
    }

    const modelName = auth.model || 'gemini-2.0-flash';
    try {
      const { response } = await fetchWithRetry(
        `${GEMINI_BASE}/models/${encodeURIComponent(modelName)}:generateContent`,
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
          fetchImpl: this.fetchImpl,
        }
      );

      if (response.status === 401 || response.status === 403) {
        return {
          ok: false,
          inputTokens: 0,
          outputTokens: 0,
          totalTokens: 0,
          estimatedCostUsd: 0,
          error: 'Google Gemini authentication failed. Verify your API key.',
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
          error: `Google Gemini API error (HTTP ${response.status}).`,
        };
      }

      const json = await response.json();
      const parsed = geminiGenerateResponseSchema.safeParse(json);
      if (!parsed.success) {
        return {
          ok: false,
          inputTokens: 0,
          outputTokens: 0,
          totalTokens: 0,
          estimatedCostUsd: 0,
          error: 'Unexpected response format from Google Gemini API.',
        };
      }

      const text =
        parsed.data.candidates[0]?.content?.parts
          ?.map((p) => p.text ?? '')
          .join('\n')
          .trim() ?? '';

      const inputTokens = parsed.data.usageMetadata?.promptTokenCount ?? 0;
      const outputTokens = parsed.data.usageMetadata?.candidatesTokenCount ?? 0;
      const totalTokens =
        parsed.data.usageMetadata?.totalTokenCount ?? inputTokens + outputTokens;

      return {
        ok: true,
        replyText: text || '(No text returned)',
        modelName,
        inputTokens,
        outputTokens,
        totalTokens,
        estimatedCostUsd: (inputTokens * 0.1 + outputTokens * 0.4) / 1_000_000,
      };
    } catch (err) {
      return {
        ok: false,
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
        estimatedCostUsd: 0,
        error: err instanceof Error ? err.message : 'Google Gemini chat request failed.',
      };
    }
  }
}
