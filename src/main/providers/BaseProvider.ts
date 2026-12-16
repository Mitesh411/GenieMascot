import type {
  AuthMethod,
  DataProvenance,
  ProviderId,
  QuotaSnapshot,
  UsageRecord,
} from '@shared/types';
import { logger } from '@main/security/Logger';

export interface DecryptedProviderAuth {
  providerId: ProviderId;
  authMethod: AuthMethod;
  apiKey: string | null;
  adminKey: string | null;
  organizationId: string | null;
  projectId: string | null;
  model: string;
}

export interface ProviderTestResult {
  ok: boolean;
  statusCode: number | null;
  latencyMs: number;
  modelsCount: number | null;
  error: string | null;
  authExpired: boolean;
  isOffline?: boolean;
  serviceUnavailable?: boolean;
  rateLimited?: boolean;
}

export interface ProviderSyncResult {
  ok: boolean;
  latencyMs: number;
  modelsCount: number | null;
  authExpired: boolean;
  isOffline?: boolean;
  serviceUnavailable?: boolean;
  rateLimited?: boolean;
  error: string | null;
  verifiedUsageRecords: Array<Omit<UsageRecord, 'id'>>;
  quotaSnapshot: Omit<QuotaSnapshot, 'id'> | null;
}

export interface ProviderChatResult {
  ok: boolean;
  replyText?: string;
  modelName?: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  rateLimitSnapshot?: Omit<QuotaSnapshot, 'id'>;
  error?: string;
  authExpired?: boolean;
}

export interface ProviderAdapter {
  readonly providerId: ProviderId;
  readonly displayName: string;
  testConnection(auth: DecryptedProviderAuth): Promise<ProviderTestResult>;
  syncUsage(auth: DecryptedProviderAuth): Promise<ProviderSyncResult>;
  sendChat(
    auth: DecryptedProviderAuth,
    messages: Array<{ role: 'user' | 'assistant'; content: string }>
  ): Promise<ProviderChatResult>;
}

export interface RetryFetchOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  maxRetries?: number;
  baseDelayMs?: number;
  fetchImpl?: typeof fetch;
}

export function isNetworkOfflineError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const msg = `${err.name} ${err.message}`.toLowerCase();
  return (
    msg.includes('fetch failed') ||
    msg.includes('network') ||
    msg.includes('enotfound') ||
    msg.includes('econnrefused') ||
    msg.includes('econnreset') ||
    msg.includes('etimedout') ||
    msg.includes('enetunreach') ||
    msg.includes('ehostunreach') ||
    msg.includes('offline') ||
    msg.includes('abort')
  );
}

export async function fetchWithRetry(
  url: string,
  options: RetryFetchOptions = {}
): Promise<{ response: Response; latencyMs: number; attempts: number }> {
  const {
    method = 'GET',
    headers = {},
    body,
    timeoutMs = 15000,
    maxRetries = 3,
    baseDelayMs = 600,
    fetchImpl = globalThis.fetch,
  } = options;

  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const start = Date.now();

    try {
      const response = await fetchImpl(url, {
        method,
        headers,
        body,
        signal: controller.signal,
      });
      clearTimeout(timer);
      const latencyMs = Date.now() - start;

      // Retry only on transient server or rate-limit responses
      if ((response.status === 429 || response.status >= 500) && attempt < maxRetries) {
        const retryAfterHeader = response.headers.get('retry-after');
        const retryAfterMs = retryAfterHeader ? parseRetryAfterMs(retryAfterHeader) : null;
        const backoff = retryAfterMs ?? baseDelayMs * Math.pow(2, attempt) + Math.random() * 50;
        logger.warn('HTTP', `Transient status ${response.status}, retrying in ${Math.round(backoff)}ms`);
        await sleep(Math.min(backoff, 10_000));
        continue;
      }

      return { response, latencyMs, attempts: attempt + 1 };
    } catch (err) {
      clearTimeout(timer);
      lastError = err;
      if (attempt < maxRetries) {
        const backoff = baseDelayMs * Math.pow(2, attempt) + Math.random() * 50;
        await sleep(Math.min(backoff, 10_000));
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Network request failed');
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRetryAfterMs(headerVal: string): number | null {
  const asSeconds = Number(headerVal);
  if (!Number.isNaN(asSeconds) && asSeconds >= 0) {
    return asSeconds * 1000;
  }
  const asDate = Date.parse(headerVal);
  if (!Number.isNaN(asDate)) {
    return Math.max(0, asDate - Date.now());
  }
  return null;
}

/**
 * Parses reset headers from providers:
 * - ISO-8601 strings (Anthropic: "2026-12-16T12:00:00Z")
 * - Go duration strings (OpenAI: "1s", "6m0s", "2h30m15s", "450ms")
 * - Unix epoch seconds
 */
export function parseProviderResetHeader(
  raw: string | null | undefined,
  nowMs: number = Date.now()
): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // ISO timestamp
  if (trimmed.includes('T') && trimmed.includes('-')) {
    const parsed = Date.parse(trimmed);
    if (!Number.isNaN(parsed)) {
      return new Date(parsed).toISOString();
    }
  }

  // Pure numeric Unix seconds
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const num = Number(trimmed);
    if (num > 1_000_000_000) {
      return new Date(num * 1000).toISOString();
    }
    return new Date(nowMs + num * 1000).toISOString();
  }

  // Duration format like "1h2m3.5s" or "450ms"
  const regex = /(\d+(?:\.\d+)?)(ms|h|m|s)/gi;
  let totalMs = 0;
  let matched = false;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(trimmed)) !== null) {
    matched = true;
    const value = Number(match[1]);
    const unit = match[2].toLowerCase();
    if (unit === 'ms') totalMs += value;
    else if (unit === 's') totalMs += value * 1000;
    else if (unit === 'm') totalMs += value * 60_000;
    else if (unit === 'h') totalMs += value * 3_600_000;
  }
  if (matched) {
    return new Date(nowMs + totalMs).toISOString();
  }

  return null;
}

export function buildUnavailableSnapshot(
  providerId: ProviderId,
  provenance: DataProvenance,
  detail: string
): Omit<QuotaSnapshot, 'id'> {
  return {
    providerId,
    capturedAt: new Date().toISOString(),
    dailyUsed: null,
    dailyLimit: null,
    dailyRemaining: null,
    weeklyUsed: null,
    weeklyLimit: null,
    weeklyRemaining: null,
    unit: 'requests',
    resetAt: null,
    provenance,
    provenanceDetail: detail,
    rawHeadersJson: null,
  };
}
