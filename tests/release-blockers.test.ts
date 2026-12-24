import path from 'path';
import { pathToFileURL } from 'url';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { DatabaseService } from '@main/database/DatabaseService';
import {
  CredentialVault,
  VAULT_UNAVAILABLE_MECHANISM,
  VaultUnavailableError,
  isTestEnvironment,
} from '@main/security/CredentialVault';
import { redactSecrets } from '@main/security/Logger';
import { SettingsManager } from '@main/settings/SettingsManager';
import { AnalyticsEngine } from '@main/analytics/AnalyticsEngine';
import { NotificationManager } from '@main/notifications/NotificationManager';
import { ProviderManager } from '@main/providers/ProviderManager';
import { ClaudeProvider } from '@main/providers/ClaudeProvider';
import { GeminiProvider } from '@main/providers/GeminiProvider';
import { CodexProvider } from '@main/providers/CodexProvider';
import { handleJsonResponse, parseFiniteNumber } from '@main/providers/BaseProvider';
import { isTrustedSenderUrl } from '@main/ipc/trustedSender';
import {
  anthropicModelsResponseSchema,
  dashboardTabSchema,
  exportFormatSchema,
  externalUrlSchema,
  mascotEventPayloadSchema,
  mascotMoveDeltaSchema,
} from '@shared/schemas';

/**
 * Regression tests for the ROADMAP.md Phase 1 release blockers:
 * R-01 (SEC-03), R-02 (BUG-02), R-04 (SEC-04/SEC-05) and R-05 (BUG-04/QUAL-03).
 * R-03 (BUG-03) is a React state fix in ConnectionsTab.tsx; the repo has no React test
 * tooling yet (see ROADMAP N-17), so it is verified manually.
 */

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });

describe('R-01 / SEC-03: CredentialVault fails closed outside tests', () => {
  it('only treats the test runner as a test environment', () => {
    expect(isTestEnvironment({ VITEST: 'true' })).toBe(true);
    expect(isTestEnvironment({ NODE_ENV: 'test' })).toBe(true);
    expect(isTestEnvironment({})).toBe(false);
    expect(isTestEnvironment({ NODE_ENV: 'production' })).toBe(false);
  });

  it('refuses to encrypt and reports unavailable when DPAPI is missing in production', () => {
    // No Electron safeStorage here, and a production-like env: must NOT use the derived key.
    const vault = new CredentialVault(undefined, { NODE_ENV: 'production' });
    expect(vault.getStatus()).toEqual({ available: false, mechanism: VAULT_UNAVAILABLE_MECHANISM });
    expect(vault.isAvailable()).toBe(false);
    expect(() => vault.encrypt('sk-ant-api03-secret-value-123456')).toThrow(VaultUnavailableError);
    expect(vault.decrypt('R0NNMQ==')).toBeNull();
  });

  it('still uses the deterministic fallback under the test runner', () => {
    const vault = new CredentialVault(undefined, { VITEST: 'true' });
    expect(vault.isAvailable()).toBe(true);
    const enc = vault.encrypt('sk-ant-api03-secret-value-123456');
    expect(vault.decrypt(enc)).toBe('sk-ant-api03-secret-value-123456');
  });

  it('ProviderManager refuses to store keys when the vault is unavailable, but still saves limits', async () => {
    const db = new DatabaseService();
    await db.init(null);
    const vault = new CredentialVault(undefined, { NODE_ENV: 'production' });
    const settings = new SettingsManager(db);
    const analytics = new AnalyticsEngine(db, vault);
    const notifier = new NotificationManager(db, settings, {
      showNativeToast: () => undefined,
      notifyMascot: () => undefined,
    });
    let fetchCalls = 0;
    const pm = new ProviderManager(db, vault, analytics, notifier, {
      claude: new ClaudeProvider(async () => {
        fetchCalls++;
        return json({ data: [] });
      }, 1),
    });

    const refused = await pm.saveConnection({
      providerId: 'claude',
      authMethod: 'api_key',
      apiKey: 'sk-ant-api03-should-never-be-stored-1234',
    });
    expect(refused.success).toBe(false);
    expect(refused.message).toMatch(/DPAPI/);
    expect(db.getProviderRow('claude').encryptedApiKey).toBeNull();
    expect(fetchCalls).toBe(0);

    const limitsOnly = await pm.saveConnection({
      providerId: 'claude',
      authMethod: 'api_key',
      customDailyLimit: 500,
    });
    expect(limitsOnly.success).toBe(true);
    expect(db.getProviderRow('claude').customDailyLimit).toBe(500);
    db.close();
  });
});

describe('R-02 / BUG-02: chat history returns the newest messages', () => {
  let db: DatabaseService;
  beforeEach(async () => {
    db = new DatabaseService();
    await db.init(null);
  });
  afterEach(() => db.close());

  it('returns the newest 60 of 75 messages in chronological order', () => {
    for (let i = 0; i < 75; i++) {
      db.insertChatMessage({
        providerId: 'claude',
        role: i % 2 === 0 ? 'user' : 'assistant',
        content: `message-${i}`,
        tokensUsed: 0,
        modelName: null,
        createdAt: new Date(Date.UTC(2026, 11, 20, 10, 0, i)).toISOString(),
      });
    }
    const page = db.getChatMessages('claude');
    expect(page).toHaveLength(60);
    expect(page[0].content).toBe('message-15');
    expect(page[59].content).toBe('message-74');

    const context = db.getChatMessages('claude', 16);
    expect(context.map((m) => m.content)).toEqual(
      Array.from({ length: 16 }, (_, k) => `message-${59 + k}`)
    );
  });

  it('keeps insertion order for messages saved in the same millisecond', () => {
    const at = new Date(Date.UTC(2026, 11, 20, 10, 0, 0)).toISOString();
    for (const content of ['first', 'second', 'third']) {
      db.insertChatMessage({
        providerId: 'gemini',
        role: 'user',
        content,
        tokensUsed: 0,
        modelName: null,
        createdAt: at,
      });
    }
    expect(db.getChatMessages('gemini', 2).map((m) => m.content)).toEqual(['second', 'third']);
  });
});

describe('R-04 / SEC-05: log redaction', () => {
  it('redacts Google OAuth ya29 tokens without a Bearer prefix', () => {
    const clean = redactSecrets('token rejected: ya29.a0AfH6SMBx-very_secret.token-value');
    expect(clean).not.toContain('very_secret');
    expect(clean).toContain('ya29.[REDACTED]');
  });

  it('redacts x-api-key and x-goog-api-key header values', () => {
    const clean = redactSecrets(
      'headers {"x-api-key":"plainkey123456","x-goog-api-key":"otherkey987654"} x-api-key=thirdkey55555'
    );
    expect(clean).not.toContain('plainkey123456');
    expect(clean).not.toContain('otherkey987654');
    expect(clean).not.toContain('thirdkey55555');
  });
});

describe('R-04 / SEC-04: IPC sender verification', () => {
  const rendererDir = path.resolve('/app/resources/app.asar/dist');
  const packaged = { isPackaged: true, rendererDir };
  const dev = { isPackaged: false, rendererDir, devServerUrl: 'http://localhost:5173' };
  const fileUrl = (p: string) => pathToFileURL(p).href;

  it('accepts only the bundled renderer pages in packaged builds', () => {
    expect(isTrustedSenderUrl(fileUrl(path.join(rendererDir, 'dashboard.html')), packaged)).toBe(true);
    expect(isTrustedSenderUrl(fileUrl(path.join(rendererDir, 'mascot.html')), packaged)).toBe(true);
    expect(isTrustedSenderUrl(fileUrl(path.join(rendererDir, 'evil.html')), packaged)).toBe(false);
    expect(isTrustedSenderUrl(fileUrl(path.join(rendererDir, 'sub', 'dashboard.html')), packaged)).toBe(false);
    expect(isTrustedSenderUrl(fileUrl(path.resolve('/tmp/dashboard.html')), packaged)).toBe(false);
    expect(isTrustedSenderUrl('file://evil-host/share/dashboard.html', packaged)).toBe(false);
    expect(isTrustedSenderUrl('http://localhost:5173/dashboard.html', packaged)).toBe(false);
    expect(isTrustedSenderUrl('https://example.com/dashboard.html', packaged)).toBe(false);
    expect(isTrustedSenderUrl('', packaged)).toBe(false);
    expect(isTrustedSenderUrl(null, packaged)).toBe(false);
    expect(isTrustedSenderUrl('not a url', packaged)).toBe(false);
  });

  it('accepts only the dev server origin in development', () => {
    expect(isTrustedSenderUrl('http://localhost:5173/dashboard.html', dev)).toBe(true);
    expect(isTrustedSenderUrl('http://localhost:5174/dashboard.html', dev)).toBe(false);
    expect(isTrustedSenderUrl('http://127.0.0.1.evil.com:5173/', dev)).toBe(false);
    expect(isTrustedSenderUrl('javascript:alert(1)', dev)).toBe(false);
  });
});

describe('R-04 / SEC-04: IPC payload schemas', () => {
  it('rejects unknown tabs, export formats and malformed mascot payloads', () => {
    expect(dashboardTabSchema.safeParse('connections').success).toBe(true);
    expect(dashboardTabSchema.safeParse('../../etc').success).toBe(false);
    expect(exportFormatSchema.safeParse('csv').success).toBe(true);
    expect(exportFormatSchema.safeParse('xml').success).toBe(false);
    expect(mascotEventPayloadSchema.safeParse({ animation: 'wave' }).success).toBe(true);
    expect(mascotEventPayloadSchema.safeParse({ animation: 'explode' }).success).toBe(false);
    expect(mascotEventPayloadSchema.safeParse({ animation: 'wave', extra: 1 }).success).toBe(false);
    expect(mascotEventPayloadSchema.safeParse({ bubbleText: 'x'.repeat(501) }).success).toBe(false);
    expect(mascotMoveDeltaSchema.safeParse({ deltaX: Number.NaN, deltaY: 0 }).success).toBe(false);
    expect(externalUrlSchema.safeParse(42).success).toBe(false);
  });
});

describe('R-05 / QUAL-03: shared handleJsonResponse', () => {
  const messages = {
    auth: 'auth',
    rateLimited: 'rate',
    serviceUnavailable: (s: number) => `down ${s}`,
    httpError: (s: number) => `http ${s}`,
    malformedJson: 'malformed',
    invalidSchema: 'schema',
  };

  it('classifies every failure kind and parses valid bodies', async () => {
    const cases: Array<[Response, string]> = [
      [json({}, 401), 'auth'],
      [json({}, 403), 'auth'],
      [json({}, 429), 'rate_limited'],
      [json({}, 503), 'service_unavailable'],
      [json({}, 404), 'http_error'],
      [new Response('{not json', { status: 200 }), 'malformed_json'],
      [json({ unexpected: true }), 'invalid_schema'],
    ];
    for (const [response, kind] of cases) {
      const res = await handleJsonResponse(response, anthropicModelsResponseSchema, messages);
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.kind).toBe(kind);
    }
    const okRes = await handleJsonResponse(
      json({ data: [{ id: 'm1' }] }),
      anthropicModelsResponseSchema,
      messages
    );
    expect(okRes.ok && okRes.data.data[0].id).toBe('m1');
  });

  it('parseFiniteNumber ignores malformed numeric headers', () => {
    expect(parseFiniteNumber('100')).toBe(100);
    expect(parseFiniteNumber('abc')).toBeNull();
    expect(parseFiniteNumber('')).toBeNull();
    expect(parseFiniteNumber(null)).toBeNull();
  });

  it('every provider sendChat flags 401 as authExpired and handles malformed JSON', async () => {
    const auth = (providerId: 'claude' | 'gemini' | 'codex') => ({
      providerId,
      authMethod: 'api_key' as const,
      apiKey: 'test-key-123456789',
      adminKey: null,
      organizationId: null,
      projectId: null,
      model: 'test-model',
    });
    const msgs = [{ role: 'user' as const, content: 'hi' }];
    const unauthorized: typeof fetch = async () => json({ error: 'nope' }, 401);
    const malformed: typeof fetch = async () => new Response('<html>', { status: 200 });

    for (const [id, make] of [
      ['claude', (f: typeof fetch) => new ClaudeProvider(f, 1)],
      ['gemini', (f: typeof fetch) => new GeminiProvider(f, 1)],
      ['codex', (f: typeof fetch) => new CodexProvider(f, 1)],
    ] as const) {
      const denied = await make(unauthorized).sendChat(auth(id), msgs);
      expect(denied.ok).toBe(false);
      expect(denied.authExpired).toBe(true);

      const bad = await make(malformed).sendChat(auth(id), msgs);
      expect(bad.ok).toBe(false);
      expect(bad.authExpired).toBeFalsy();
      expect(bad.error?.toLowerCase()).toContain('malformed json');
    }
  });
});

describe('R-05 / BUG-04: Quick Chat auth rejection is broadcast immediately', () => {
  it('marks the provider expired, returns a fresh snapshot and fires the auth_expired alert', async () => {
    const db = new DatabaseService();
    await db.init(null);
    const vault = new CredentialVault();
    const settings = new SettingsManager(db);
    const analytics = new AnalyticsEngine(db, vault);
    const toasts: string[] = [];
    const notifier = new NotificationManager(db, settings, {
      showNativeToast: (title) => toasts.push(title),
      notifyMascot: () => undefined,
    });

    let rejectChat = false;
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith('/v1/messages') && rejectChat) return json({ error: 'revoked' }, 401);
      return json({ data: [{ id: 'claude-test' }] });
    };
    const pm = new ProviderManager(db, vault, analytics, notifier, {
      claude: new ClaudeProvider(fetchImpl, 1),
    });

    const saved = await pm.saveConnection({
      providerId: 'claude',
      authMethod: 'api_key',
      apiKey: 'sk-ant-api03-valid-then-revoked-1234',
    });
    expect(saved.success).toBe(true);

    rejectChat = true;
    const res = await pm.sendQuickChat('claude', 'Hello Genie');
    expect(res.success).toBe(false);
    expect(res.snapshot).toBeDefined();
    expect(res.snapshot?.providers.claude.status).toBe('expired');
    expect(db.getProviderRow('claude').status).toBe('expired');
    expect(
      res.snapshot?.recentNotifications.some(
        (n) => n.category === 'auth_expired' && n.providerId === 'claude'
      )
    ).toBe(true);
    db.close();
  });
});
