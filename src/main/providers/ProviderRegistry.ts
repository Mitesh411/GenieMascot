import type { ZodType } from 'zod';
import { providerCredentialsInputSchema } from '@shared/schemas';
import {
  PROVIDER_IDS,
  getProviderManifest,
  isProviderId,
  type ProviderId,
  type ProviderManifest,
} from '@shared/providerRegistry';
import { validateProviderManifests } from '@shared/providerManifestSchema';
import type { ProviderCredentialsInput } from '@shared/types';
import type { ProviderAdapter } from './BaseProvider';

/**
 * L-01: provider plugin registry (main process).
 *
 * A plugin = the shared manifest + a factory for its adapter + its Zod schemas:
 *  - `credentials`: the IPC credential payload, narrowed to what this provider accepts
 *    (auth modes, admin secret, organization / project ids, reset schedules);
 *  - `responses`: the strict schemas its adapter uses for every official HTTP response.
 *
 * ProviderManager builds its adapters from the registry instead of a hard-coded list, so a new
 * provider is: a manifest in `src/shared/providerRegistry.ts`, an adapter class, and one
 * `ProviderPlugin` entry in `plugins.ts`. Registration fails loudly (at startup and in tests)
 * when a plugin is inconsistent with its manifest.
 */
export interface ProviderPlugin {
  manifest: ProviderManifest;
  createAdapter(): ProviderAdapter;
  schemas: {
    credentials: ZodType<ProviderCredentialsInput>;
    responses: Readonly<Record<string, ZodType>>;
  };
}

export class ProviderRegistryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProviderRegistryError';
  }
}

/**
 * The shared credential schema, narrowed by one manifest. Rejects auth modes, secrets and
 * fields the provider does not support instead of silently storing them.
 */
export function buildCredentialsSchema(manifest: ProviderManifest): ZodType<ProviderCredentialsInput> {
  const methods = manifest.authModes.map((m) => m.method);
  return providerCredentialsInputSchema.superRefine((input, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });

    if (input.providerId !== manifest.id) {
      issue('providerId', `expected ${manifest.id}`);
      return;
    }
    const mode = manifest.authModes.find((m) => m.method === input.authMethod);
    if (!mode) {
      issue('authMethod', `${manifest.displayName} supports ${methods.join(', ')} only`);
      return;
    }
    if (input.adminKey && !mode.usesAdminSecret) {
      issue('adminKey', `${input.authMethod} does not use an admin key or token`);
    }
    if (input.projectId && !mode.requiresProjectId) {
      issue('projectId', `${manifest.displayName} does not use a project id with ${input.authMethod}`);
    }
    if (input.organizationId && !manifest.fields.organizationId) {
      issue('organizationId', `${manifest.displayName} does not use an organization id`);
    }
    if (input.resetScheduleType && !manifest.resetSchedule.supported.includes(input.resetScheduleType)) {
      issue('resetScheduleType', `${manifest.displayName} does not support ${input.resetScheduleType}`);
    }
  }) as ZodType<ProviderCredentialsInput>;
}

export class ProviderRegistry {
  private readonly plugins = new Map<ProviderId, ProviderPlugin>();

  constructor(plugins: readonly ProviderPlugin[] = []) {
    for (const plugin of plugins) this.register(plugin);
  }

  /** Validates the plugin against its manifest and the shared registry, then adds it. */
  register(plugin: ProviderPlugin): void {
    const { manifest } = plugin;
    const problems = validateProviderManifests([manifest]);
    if (problems.length > 0) {
      throw new ProviderRegistryError(`Invalid provider manifest: ${problems.join('; ')}`);
    }
    if (!isProviderId(manifest.id)) {
      throw new ProviderRegistryError(
        `Provider "${manifest.id}" has no manifest in src/shared/providerRegistry.ts`
      );
    }
    if (getProviderManifest(manifest.id) !== manifest) {
      throw new ProviderRegistryError(
        `Provider "${manifest.id}" must use the manifest from src/shared/providerRegistry.ts`
      );
    }
    if (this.plugins.has(manifest.id)) {
      throw new ProviderRegistryError(`Provider "${manifest.id}" is already registered`);
    }
    if (Object.keys(plugin.schemas.responses).length === 0) {
      throw new ProviderRegistryError(
        `Provider "${manifest.id}" must declare the Zod schemas for its HTTP responses`
      );
    }
    const probe = plugin.createAdapter();
    this.assertAdapterMatches(manifest, probe);
    this.plugins.set(manifest.id, plugin);
  }

  private assertAdapterMatches(manifest: ProviderManifest, adapter: ProviderAdapter): void {
    if (adapter.providerId !== manifest.id) {
      throw new ProviderRegistryError(
        `Adapter for "${manifest.id}" reports providerId "${adapter.providerId}"`
      );
    }
    for (const method of ['testConnection', 'syncUsage', 'sendChat'] as const) {
      if (typeof adapter[method] !== 'function') {
        throw new ProviderRegistryError(`Adapter for "${manifest.id}" is missing ${method}()`);
      }
    }
  }

  has(id: ProviderId): boolean {
    return this.plugins.has(id);
  }

  get(id: ProviderId): ProviderPlugin {
    const plugin = this.plugins.get(id);
    if (!plugin) throw new ProviderRegistryError(`Provider "${id}" is not registered`);
    return plugin;
  }

  /** Registered plugins in registry order. */
  list(): ProviderPlugin[] {
    return PROVIDER_IDS.filter((id) => this.plugins.has(id)).map((id) => this.plugins.get(id)!);
  }

  /** Throws unless every id in the shared registry has a plugin. */
  assertComplete(): void {
    const missing = PROVIDER_IDS.filter((id) => !this.plugins.has(id));
    if (missing.length > 0) {
      throw new ProviderRegistryError(`No plugin registered for: ${missing.join(', ')}`);
    }
  }

  /**
   * One adapter per provider. `overrides` (tests) replace an adapter; each override must still
   * report the right providerId.
   */
  createAdapters(overrides: Partial<Record<ProviderId, ProviderAdapter>> = {}): Record<ProviderId, ProviderAdapter> {
    this.assertComplete();
    const adapters = {} as Record<ProviderId, ProviderAdapter>;
    for (const id of PROVIDER_IDS) {
      const plugin = this.get(id);
      const adapter = overrides[id] ?? plugin.createAdapter();
      this.assertAdapterMatches(plugin.manifest, adapter);
      adapters[id] = adapter;
    }
    return adapters;
  }

  /** Validates a credential payload with the provider's own schema. */
  parseCredentials(
    input: ProviderCredentialsInput
  ): { success: true; data: ProviderCredentialsInput } | { success: false; message: string } {
    if (!isProviderId(input.providerId) || !this.plugins.has(input.providerId)) {
      return { success: false, message: `Unknown provider: ${String(input.providerId)}` };
    }
    const parsed = this.get(input.providerId).schemas.credentials.safeParse(input);
    if (parsed.success) return { success: true, data: parsed.data };
    const first = parsed.error.issues[0];
    const where = first?.path.join('.') ?? '';
    return { success: false, message: `Invalid connection settings${where ? ` (${where})` : ''}: ${first?.message ?? 'rejected'}` };
  }
}
