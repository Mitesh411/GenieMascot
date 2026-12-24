import { z } from 'zod';
import { ALL_RESET_SCHEDULES, type ProviderManifest } from './providerRegistry';

/**
 * L-01: Zod validation for provider manifests. Kept out of `providerRegistry.ts` so renderer
 * bundles do not pull in Zod. Used by the main-process ProviderRegistry when a plugin registers,
 * and by tests.
 */

const authMethodEnum = z.enum(['api_key', 'admin_api_key', 'google_oauth_monitoring']);
const resetScheduleEnum = z.enum(ALL_RESET_SCHEDULES);
const hostnameSchema = z
  .string()
  .regex(/^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/, 'must be a lowercase hostname');

export const providerManifestSchema = z
  .object({
    id: z.string().regex(/^[a-z][a-z0-9-]{1,31}$/, 'must be 2–32 lowercase letters, digits or dashes'),
    displayName: z.string().trim().min(1).max(60),
    shortName: z.string().trim().min(1).max(24),
    monogram: z.string().regex(/^[A-Z0-9]{2}$/, 'must be two capital letters or digits'),
    vendor: z.string().trim().min(1).max(60),
    consoleUrl: z.url({ protocol: /^https$/ }),
    keyHint: z.string().max(40),
    authModes: z
      .array(
        z.object({
          method: authMethodEnum,
          usesAdminSecret: z.boolean(),
          requiresProjectId: z.boolean(),
          verifiedUsage: z.boolean(),
        })
      )
      .min(1),
    usage: z.object({
      rateLimitHeaders: z.boolean(),
      adminUsageApi: z.boolean(),
      cloudMonitoring: z.boolean(),
      streaming: z.boolean(),
      liveModelCatalog: z.boolean(),
    }),
    fields: z.object({ organizationId: z.boolean() }),
    resetSchedule: z.object({
      default: resetScheduleEnum,
      supported: z.array(resetScheduleEnum).min(1),
    }),
    defaultQuotaUnit: z.enum(['requests', 'tokens', 'usd']),
    externalHosts: z.array(hostnameSchema).min(1),
    chartColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    quickActionPriority: z.number().int().min(0).max(1000),
  })
  .superRefine((m, ctx) => {
    const issue = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: 'custom', path, message });

    if (m.authModes[0]?.method !== 'api_key') {
      issue(['authModes', 0], 'the first auth mode must be api_key (the default for a new connection)');
    }
    const methods = m.authModes.map((a) => a.method);
    if (new Set(methods).size !== methods.length) issue(['authModes'], 'auth modes must be unique');

    m.authModes.forEach((mode, i) => {
      if (mode.method === 'admin_api_key' && !m.usage.adminUsageApi) {
        issue(['authModes', i], 'admin_api_key needs usage.adminUsageApi');
      }
      if (mode.method === 'google_oauth_monitoring' && !m.usage.cloudMonitoring) {
        issue(['authModes', i], 'google_oauth_monitoring needs usage.cloudMonitoring');
      }
      if (mode.method === 'api_key' && (mode.usesAdminSecret || mode.verifiedUsage)) {
        issue(['authModes', i], 'api_key alone never stores an admin secret or verifies account usage');
      }
      if (mode.verifiedUsage && !mode.usesAdminSecret) {
        issue(['authModes', i], 'verified account usage needs an admin secret');
      }
    });
    if (m.usage.adminUsageApi && !methods.includes('admin_api_key')) {
      issue(['usage', 'adminUsageApi'], 'declared but no admin_api_key auth mode offers it');
    }
    if (m.usage.cloudMonitoring && !methods.includes('google_oauth_monitoring')) {
      issue(['usage', 'cloudMonitoring'], 'declared but no google_oauth_monitoring auth mode offers it');
    }

    if (!m.resetSchedule.supported.includes(m.resetSchedule.default)) {
      issue(['resetSchedule', 'default'], 'the default schedule must be in resetSchedule.supported');
    }
    if (m.resetSchedule.default === 'provider_header' && !m.usage.rateLimitHeaders) {
      issue(['resetSchedule', 'default'], 'provider_header as default needs usage.rateLimitHeaders');
    }

    try {
      const host = new URL(m.consoleUrl).hostname;
      if (!m.externalHosts.includes(host)) issue(['consoleUrl'], `host ${host} must be listed in externalHosts`);
    } catch {
      // the url() check above already reports it
    }
  });

/** Returns a list of problems (empty when every manifest is valid and ids are unique). */
export function validateProviderManifests(manifests: readonly ProviderManifest[]): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const manifest of manifests) {
    const parsed = providerManifestSchema.safeParse(manifest);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        problems.push(`${manifest.id}: ${issue.path.join('.') || '(manifest)'} ${issue.message}`);
      }
    }
    if (seen.has(manifest.id)) problems.push(`${manifest.id}: duplicate provider id`);
    seen.add(manifest.id);
  }
  return problems;
}
