import { describe, it, expect } from 'vitest';
import {
  PROVIDER_IDS,
  PROVIDER_MANIFESTS,
  allProviderExternalHosts,
  getProviderManifest,
  isProviderId,
  mapProviders,
  providerSupportsAuthMethod,
  providersByQuickActionPriority,
  type ProviderManifest,
} from '@shared/providerRegistry';
import { validateProviderManifests } from '@shared/providerManifestSchema';
import { partialAppSettingsSchema, providerIdSchema } from '@shared/schemas';
import { DEFAULT_BUDGETS } from '@shared/defaults';
import { DEFAULT_MODELS } from '@shared/modelCatalog';
import { pickQuickActionProvider } from '@shared/quickActions';
import { DatabaseService } from '@main/database/DatabaseService';
import { CredentialVault } from '@main/security/CredentialVault';
import { SettingsManager } from '@main/settings/SettingsManager';
import { AnalyticsEngine } from '@main/analytics/AnalyticsEngine';
import { NotificationManager } from '@main/notifications/NotificationManager';
import { ProviderManager } from '@main/providers/ProviderManager';
import { ClaudeProvider } from '@main/providers/ClaudeProvider';
import { GeminiProvider } from '@main/providers/GeminiProvider';
import type { ProviderAdapter } from '@main/providers/BaseProvider';
import {
  ProviderRegistry,
  ProviderRegistryError,
  buildCredentialsSchema,
  type ProviderPlugin,
} from '@main/providers/ProviderRegistry';
import { BUILTIN_PROVIDER_PLUGINS, createDefaultProviderRegistry } from '@main/providers/plugins';

/** L-01: provider plugin architecture (manifests, registry, per-provider credential schemas). */

const manifest = (id: 'claude' | 'gemini' | 'codex'): ProviderManifest => getProviderManifest(id);
const clone = (m: ProviderManifest, patch: Partial<ProviderManifest>): ProviderManifest => ({
  ...structuredClone(m),
  ...patch,
});

describe('L-01 shared provider manifests', () => {
  it('every built-in manifest is valid and ids come from the registry in order', () => {
    expect(validateProviderManifests(PROVIDER_MANIFESTS)).toEqual([]);
    expect(PROVIDER_IDS).toEqual(['claude', 'gemini', 'codex']);
    expect(isProviderId('gemini')).toBe(true);
    expect(isProviderId('mistral')).toBe(false);
    expect(providerIdSchema.safeParse('codex').success).toBe(true);
    expect(providerIdSchema.safeParse('mistral').success).toBe(false);
  });

  it('describes only capabilities the official APIs offer', () => {
    expect(manifest('gemini').usage.rateLimitHeaders).toBe(false);
    expect(manifest('gemini').usage.adminUsageApi).toBe(false);
    expect(providerSupportsAuthMethod('gemini', 'admin_api_key')).toBe(false);
    expect(providerSupportsAuthMethod('gemini', 'google_oauth_monitoring')).toBe(true);
    expect(providerSupportsAuthMethod('claude', 'google_oauth_monitoring')).toBe(false);
    expect(manifest('codex').fields.organizationId).toBe(true);
    expect(manifest('claude').fields.organizationId).toBe(false);
    for (const m of PROVIDER_MANIFESTS) {
      expect(m.authModes[0].method).toBe('api_key');
      expect(m.authModes[0].verifiedUsage).toBe(false);
    }
  });

  it('rejects inconsistent or unsafe manifests', () => {
    const claude = manifest('claude');
    const problems = (m: ProviderManifest) => validateProviderManifests([m]).join('\n');

    expect(problems(clone(claude, { id: 'Bad Id' }))).toMatch(/id/);
    expect(problems(clone(claude, { consoleUrl: 'http://console.anthropic.com/keys' }))).toMatch(/consoleUrl/);
    expect(problems(clone(claude, { consoleUrl: 'https://evil.example.com/keys' }))).toMatch(/externalHosts/);
    expect(
      problems(clone(claude, { usage: { ...claude.usage, adminUsageApi: false } }))
    ).toMatch(/admin_api_key needs usage.adminUsageApi/);
    expect(
      problems(clone(claude, { authModes: [claude.authModes[1], claude.authModes[0]] }))
    ).toMatch(/first auth mode must be api_key/);
    expect(
      problems(
        clone(claude, {
          authModes: [{ method: 'api_key', usesAdminSecret: false, requiresProjectId: false, verifiedUsage: true }],
          usage: { ...claude.usage, adminUsageApi: false },
        })
      )
    ).toMatch(/never stores an admin secret or verifies account usage/);
    const gemini = manifest('gemini');
    expect(
      problems(clone(gemini, { resetSchedule: { default: 'provider_header', supported: gemini.resetSchedule.supported } }))
    ).toMatch(/provider_header as default needs usage.rateLimitHeaders/);
    expect(validateProviderManifests([claude, claude]).join('\n')).toMatch(/duplicate provider id/);
  });

  it('derives per-provider defaults, hosts and quick-action order from the registry', () => {
    expect(Object.keys(DEFAULT_BUDGETS)).toEqual([...PROVIDER_IDS]);
    expect(Object.keys(DEFAULT_MODELS).sort()).toEqual([...PROVIDER_IDS].sort());
    expect(mapProviders((id, m) => m.shortName)).toEqual({ claude: 'Claude', gemini: 'Gemini', codex: 'Codex' });
    expect(new Set(allProviderExternalHosts())).toEqual(
      new Set([
        'console.anthropic.com',
        'docs.anthropic.com',
        'aistudio.google.com',
        'ai.google.dev',
        'platform.openai.com',
        'openai.com',
      ])
    );
    // Same automatic order as before L-01: Claude, then Codex, then Gemini.
    expect(providersByQuickActionPriority()).toEqual(['claude', 'codex', 'gemini']);
    expect(pickQuickActionProvider('auto', ['gemini', 'codex'])).toBe('codex');
  });

  it('settings budgets accept registered providers only', () => {
    expect(partialAppSettingsSchema.safeParse({ budgets: { gemini: { monthlyUsd: 10 } } }).success).toBe(true);
    expect(partialAppSettingsSchema.safeParse({ budgets: { mistral: { monthlyUsd: 10 } } }).success).toBe(false);
    expect(partialAppSettingsSchema.safeParse({ quickActionProvider: 'codex' }).success).toBe(true);
    expect(partialAppSettingsSchema.safeParse({ quickActionProvider: 'mistral' }).success).toBe(false);
  });
});

describe('L-01 provider plugin registry (main process)', () => {
  const fakeAdapter = (providerId: string): ProviderAdapter =>
    ({
      providerId,
      displayName: 'Fake',
      testConnection: async () => ({ success: true }),
      syncUsage: async () => ({ success: true }),
      sendChat: async () => ({ success: true }),
    }) as unknown as ProviderAdapter;

  const pluginWith = (patch: Partial<ProviderPlugin>): ProviderPlugin => ({
    ...BUILTIN_PROVIDER_PLUGINS[0],
    ...patch,
  });

  it('the default registry has a validated plugin for every provider', () => {
    const registry = createDefaultProviderRegistry();
    expect(() => registry.assertComplete()).not.toThrow();
    expect(registry.list().map((p) => p.manifest.id)).toEqual([...PROVIDER_IDS]);
    for (const plugin of registry.list()) {
      expect(Object.keys(plugin.schemas.responses).length).toBeGreaterThan(0);
    }
    const adapters = registry.createAdapters();
    expect(adapters.claude).toBeInstanceOf(ClaudeProvider);
    expect(adapters.gemini).toBeInstanceOf(GeminiProvider);
  });

  it('refuses inconsistent plugins', () => {
    expect(() => new ProviderRegistry([pluginWith({ createAdapter: () => fakeAdapter('gemini') })])).toThrow(
      /reports providerId "gemini"/
    );
    expect(() => new ProviderRegistry([BUILTIN_PROVIDER_PLUGINS[0], BUILTIN_PROVIDER_PLUGINS[0]])).toThrow(
      /already registered/
    );
    expect(
      () => new ProviderRegistry([pluginWith({ manifest: clone(manifest('claude'), {}) })])
    ).toThrow(/must use the manifest from src\/shared\/providerRegistry.ts/);
    expect(
      () => new ProviderRegistry([pluginWith({ manifest: clone(manifest('claude'), { id: 'mistral' }) })])
    ).toThrow(/has no manifest/);
    expect(
      () =>
        new ProviderRegistry([
          pluginWith({ schemas: { ...BUILTIN_PROVIDER_PLUGINS[0].schemas, responses: {} } }),
        ])
    ).toThrow(/Zod schemas for its HTTP responses/);
    expect(() => new ProviderRegistry([BUILTIN_PROVIDER_PLUGINS[0]]).createAdapters()).toThrow(
      /No plugin registered for: gemini, codex/
    );
    expect(() => createDefaultProviderRegistry().createAdapters({ claude: fakeAdapter('codex') })).toThrow(
      ProviderRegistryError
    );
  });

  it('each provider narrows the credential payload to what it supports', () => {
    const claude = buildCredentialsSchema(manifest('claude'));
    const gemini = buildCredentialsSchema(manifest('gemini'));
    const codex = buildCredentialsSchema(manifest('codex'));

    expect(claude.safeParse({ providerId: 'claude', authMethod: 'admin_api_key', adminKey: 'sk-ant-admin-x' }).success).toBe(true);
    expect(claude.safeParse({ providerId: 'claude', authMethod: 'google_oauth_monitoring' }).success).toBe(false);
    expect(claude.safeParse({ providerId: 'claude', authMethod: 'api_key', organizationId: 'org-1' }).success).toBe(false);
    expect(claude.safeParse({ providerId: 'gemini', authMethod: 'api_key' }).success).toBe(false);

    expect(gemini.safeParse({ providerId: 'gemini', authMethod: 'api_key', adminKey: 'ya29.token' }).success).toBe(false);
    expect(gemini.safeParse({ providerId: 'gemini', authMethod: 'api_key', projectId: 'my-proj' }).success).toBe(false);
    expect(
      gemini.safeParse({ providerId: 'gemini', authMethod: 'google_oauth_monitoring', adminKey: 'ya29.t', projectId: 'my-proj' }).success
    ).toBe(true);
    expect(gemini.safeParse({ providerId: 'gemini', authMethod: 'admin_api_key' }).success).toBe(false);

    expect(codex.safeParse({ providerId: 'codex', authMethod: 'api_key', organizationId: 'org-1' }).success).toBe(true);
  });

  async function makeManager() {
    const db = new DatabaseService();
    await db.init(null);
    const vault = new CredentialVault();
    const settings = new SettingsManager(db);
    const analytics = new AnalyticsEngine(db, vault);
    const notifier = new NotificationManager(db, settings, {
      showNativeToast: () => undefined,
      notifyMascot: () => undefined,
    });
    const fetchImpl = async () => new Response('{}', { status: 500 });
    const pm = new ProviderManager(db, vault, analytics, notifier, {
      claude: new ClaudeProvider(fetchImpl as typeof fetch, 1),
      gemini: new GeminiProvider(fetchImpl as typeof fetch, 1),
    });
    return { db, pm, analytics };
  }

  it('ProviderManager rejects unsupported settings with a clear message and stores nothing', async () => {
    const { db, pm } = await makeManager();
    expect(pm.registry.has('codex')).toBe(true);

    const res = await pm.saveConnection({
      providerId: 'claude',
      authMethod: 'google_oauth_monitoring',
      apiKey: 'sk-ant-api03-never-stored-123456',
    });
    expect(res.success).toBe(false);
    expect(res.message).toMatch(/Invalid connection settings \(authMethod\)/);
    expect(db.getProviderRow('claude').encryptedApiKey).toBeNull();
    expect(db.getProviderRow('claude').authMethod).toBe('api_key');
  });

  it('seeds provider rows and history fields from the manifests', async () => {
    const { db, analytics } = await makeManager();
    const rows = db.getAllProviderRows();
    expect(Object.keys(rows)).toEqual([...PROVIDER_IDS]);
    for (const id of PROVIDER_IDS) {
      expect(rows[id].resetScheduleType).toBe(getProviderManifest(id).resetSchedule.default);
      expect(rows[id].quotaUnit).toBe(getProviderManifest(id).defaultQuotaUnit);
    }
    expect(rows.gemini.resetScheduleType).toBe('daily_pacific');

    const now = new Date('2026-12-20T12:00:00');
    const history = analytics.buildDailyHistory(
      [
        {
          id: 1,
          providerId: 'gemini',
          recordedAt: new Date('2026-12-20T09:00:00').toISOString(),
          requestsCount: 3,
          inputTokens: 10,
          outputTokens: 20,
          totalTokens: 30,
          costUsd: 0,
          provenance: 'local_estimated',
          source: 'quick_chat',
          modelName: null,
          metadataJson: null,
        },
      ],
      2,
      now
    );
    const today = history[history.length - 1];
    for (const id of PROVIDER_IDS) {
      expect(today).toHaveProperty(id);
      expect(today).toHaveProperty(`${id}Tokens`);
    }
    expect(today.gemini).toBe(3);
    expect(today.geminiTokens).toBe(30);
    expect(today.claude).toBe(0);
    expect(today.total).toBe(3);
  });
});
