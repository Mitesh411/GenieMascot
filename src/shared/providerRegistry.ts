import type { AuthMethod, ResetScheduleType, UsageUnit } from './types';

/**
 * L-01: provider plugin registry (shared, renderer-safe part).
 *
 * Every provider the app knows about is described by one manifest in PROVIDER_MANIFESTS.
 * `ProviderId` is derived from this list, so adding a manifest is what makes a new id exist:
 * every `Record<ProviderId, …>` in the codebase (pricing, default models, budgets, chart
 * accents) then fails `tsc` until the new provider is filled in, which doubles as the
 * checklist for shipping it.
 *
 * This file has no runtime dependencies (no Zod), so the renderer bundles stay small; manifests
 * are validated by `providerManifestSchema.ts` in the main process (at startup) and in tests.
 *
 * The manifest holds only static, declarative facts. The adapter that talks to the provider,
 * its credential rules and its HTTP response schemas live in the main process
 * (`src/main/providers/ProviderRegistry.ts` + `plugins.ts`), so no network code or Zod
 * response schema is pulled into the renderer bundles.
 *
 * Capabilities must describe what the official API really offers. Never mark a capability
 * that would let the app show account usage the provider does not expose (Agents.md §3.1).
 */

export interface ProviderAuthModeSpec {
  method: AuthMethod;
  /** The mode stores a second secret (Admin API key or OAuth token) in the admin-key slot. */
  usesAdminSecret: boolean;
  /** The mode needs a cloud project id (Google Cloud Monitoring). */
  requiresProjectId: boolean;
  /** The mode can return `verified_provider` account usage (not just a working key). */
  verifiedUsage: boolean;
}

export interface ProviderUsageCapabilities {
  /** Responses carry official rate-limit headers (remaining requests/tokens, reset time). */
  rateLimitHeaders: boolean;
  /** An official Admin/Org Usage API can be queried with an admin secret. */
  adminUsageApi: boolean;
  /** Usage can be read from Google Cloud Monitoring with an OAuth token. */
  cloudMonitoring: boolean;
  /** Chat replies can be streamed (N-06). */
  streaming: boolean;
  /** The official Models API lists the account's models (R-11). */
  liveModelCatalog: boolean;
}

export interface ProviderManifest {
  /** Stable id stored in SQLite and sent over IPC. Lowercase letters, digits and dashes. */
  id: string;
  displayName: string;
  shortName: string;
  /** Two-letter badge shown on provider cards. */
  monogram: string;
  vendor: string;
  /** Official page where the user creates an API key. Its host must be in `externalHosts`. */
  consoleUrl: string;
  /** Prefix hint for the key input, e.g. "sk-ant-…". */
  keyHint: string;
  /** First entry is the default for a new connection. */
  authModes: readonly ProviderAuthModeSpec[];
  usage: ProviderUsageCapabilities;
  fields: {
    /** The connection form offers an organization id (sent with requests). */
    organizationId: boolean;
  };
  resetSchedule: {
    default: ResetScheduleType;
    supported: readonly ResetScheduleType[];
  };
  defaultQuotaUnit: UsageUnit;
  /** Hosts `shell.openExternal` may open for this provider (https only). */
  externalHosts: readonly string[];
  /** Chart series colour (hex). */
  chartColor: string;
  /** Lower runs first when a quick action picks a provider automatically. */
  quickActionPriority: number;
}

export const ALL_RESET_SCHEDULES = [
  'provider_header',
  'daily_pacific',
  'daily_utc',
  'daily_local',
  'rolling_24h',
  'custom_hour',
] as const satisfies readonly ResetScheduleType[];

const API_KEY_MODE: ProviderAuthModeSpec = {
  method: 'api_key',
  usesAdminSecret: false,
  requiresProjectId: false,
  verifiedUsage: false,
};

const ADMIN_KEY_MODE: ProviderAuthModeSpec = {
  method: 'admin_api_key',
  usesAdminSecret: true,
  requiresProjectId: false,
  verifiedUsage: true,
};

const GOOGLE_MONITORING_MODE: ProviderAuthModeSpec = {
  method: 'google_oauth_monitoring',
  usesAdminSecret: true,
  requiresProjectId: true,
  verifiedUsage: true,
};

export const PROVIDER_MANIFESTS = [
  {
    id: 'claude',
    displayName: 'Anthropic Claude',
    shortName: 'Claude',
    monogram: 'CL',
    vendor: 'Anthropic',
    consoleUrl: 'https://console.anthropic.com/settings/keys',
    keyHint: 'sk-ant-…',
    authModes: [API_KEY_MODE, ADMIN_KEY_MODE],
    usage: {
      rateLimitHeaders: true,
      adminUsageApi: true,
      cloudMonitoring: false,
      streaming: true,
      liveModelCatalog: true,
    },
    fields: { organizationId: false },
    resetSchedule: { default: 'provider_header', supported: ALL_RESET_SCHEDULES },
    defaultQuotaUnit: 'requests',
    externalHosts: ['console.anthropic.com', 'docs.anthropic.com'],
    chartColor: '#f59e0b',
    quickActionPriority: 1,
  },
  {
    id: 'gemini',
    displayName: 'Google Gemini',
    shortName: 'Gemini',
    monogram: 'GM',
    vendor: 'Google',
    consoleUrl: 'https://aistudio.google.com/app/apikey',
    keyHint: 'AIza…',
    authModes: [API_KEY_MODE, GOOGLE_MONITORING_MODE],
    usage: {
      rateLimitHeaders: false,
      adminUsageApi: false,
      cloudMonitoring: true,
      streaming: true,
      liveModelCatalog: true,
    },
    fields: { organizationId: false },
    // Gemini AI Studio requests-per-day reset at midnight Pacific Time.
    resetSchedule: { default: 'daily_pacific', supported: ALL_RESET_SCHEDULES },
    defaultQuotaUnit: 'requests',
    externalHosts: ['aistudio.google.com', 'ai.google.dev'],
    chartColor: '#22d3ee',
    quickActionPriority: 3,
  },
  {
    id: 'codex',
    displayName: 'OpenAI Codex',
    shortName: 'Codex',
    monogram: 'CX',
    vendor: 'OpenAI',
    consoleUrl: 'https://platform.openai.com/api-keys',
    keyHint: 'sk-…',
    authModes: [API_KEY_MODE, ADMIN_KEY_MODE],
    usage: {
      rateLimitHeaders: true,
      adminUsageApi: true,
      cloudMonitoring: false,
      streaming: true,
      liveModelCatalog: true,
    },
    fields: { organizationId: true },
    resetSchedule: { default: 'provider_header', supported: ALL_RESET_SCHEDULES },
    defaultQuotaUnit: 'requests',
    externalHosts: ['platform.openai.com', 'openai.com'],
    chartColor: '#a855f7',
    quickActionPriority: 2,
  },
] as const satisfies readonly ProviderManifest[];

/** Every provider id the app knows about, derived from the registry. */
export type ProviderId = (typeof PROVIDER_MANIFESTS)[number]['id'];

/** Registry order: the order providers are listed in the UI and in reports. */
export const PROVIDER_IDS: readonly ProviderId[] = PROVIDER_MANIFESTS.map((m) => m.id);

const MANIFEST_BY_ID = new Map<string, ProviderManifest>(
  PROVIDER_MANIFESTS.map((m) => [m.id, m as ProviderManifest])
);

export function isProviderId(value: unknown): value is ProviderId {
  return typeof value === 'string' && MANIFEST_BY_ID.has(value);
}

export function getProviderManifest(id: ProviderId): ProviderManifest {
  const manifest = MANIFEST_BY_ID.get(id);
  if (!manifest) throw new Error(`Unknown provider: ${String(id)}`);
  return manifest;
}

/** Build a `Record<ProviderId, T>` with one entry per registered provider, in registry order. */
export function mapProviders<T>(fn: (id: ProviderId, manifest: ProviderManifest) => T): Record<ProviderId, T> {
  const out = {} as Record<ProviderId, T>;
  for (const id of PROVIDER_IDS) out[id] = fn(id, getProviderManifest(id));
  return out;
}

export function providerSupportsAuthMethod(id: ProviderId, method: AuthMethod): boolean {
  return getProviderManifest(id).authModes.some((m) => m.method === method);
}

export function getAuthModeSpec(id: ProviderId, method: AuthMethod): ProviderAuthModeSpec | null {
  return getProviderManifest(id).authModes.find((m) => m.method === method) ?? null;
}

/** Providers in quick-action order (lowest `quickActionPriority` first). */
export function providersByQuickActionPriority(): ProviderId[] {
  return [...PROVIDER_IDS].sort(
    (a, b) => getProviderManifest(a).quickActionPriority - getProviderManifest(b).quickActionPriority
  );
}

/** Every host any provider may open externally (feeds WindowManager's allowlist). */
export function allProviderExternalHosts(): string[] {
  return [...new Set(PROVIDER_MANIFESTS.flatMap((m) => [...m.externalHosts]))];
}
