import {
  anthropicMessageResponseSchema,
  anthropicModelsResponseSchema,
  anthropicStreamEventSchema,
  anthropicUsageReportSchema,
  geminiGenerateResponseSchema,
  geminiModelsListStrictSchema,
  geminiStreamChunkSchema,
  openaiChatResponseSchema,
  openaiModelsResponseSchema,
  openaiStreamChunkSchema,
  openaiUsageCompletionsSchema,
} from '@shared/schemas';
import { getProviderManifest } from '@shared/providerRegistry';
import { ClaudeProvider } from './ClaudeProvider';
import { GeminiProvider } from './GeminiProvider';
import { CodexProvider } from './CodexProvider';
import { ProviderRegistry, buildCredentialsSchema, type ProviderPlugin } from './ProviderRegistry';

/**
 * L-01: the built-in provider plugins. To add a provider, add its manifest to
 * `src/shared/providerRegistry.ts`, write its adapter (see Agents.md "Adding a Provider"),
 * and add one entry here.
 */
const claudeManifest = getProviderManifest('claude');
const geminiManifest = getProviderManifest('gemini');
const codexManifest = getProviderManifest('codex');

export const BUILTIN_PROVIDER_PLUGINS: readonly ProviderPlugin[] = [
  {
    manifest: claudeManifest,
    createAdapter: () => new ClaudeProvider(),
    schemas: {
      credentials: buildCredentialsSchema(claudeManifest),
      responses: {
        models: anthropicModelsResponseSchema,
        message: anthropicMessageResponseSchema,
        streamEvent: anthropicStreamEventSchema,
        adminUsageReport: anthropicUsageReportSchema,
      },
    },
  },
  {
    manifest: geminiManifest,
    createAdapter: () => new GeminiProvider(),
    schemas: {
      credentials: buildCredentialsSchema(geminiManifest),
      responses: {
        models: geminiModelsListStrictSchema,
        generate: geminiGenerateResponseSchema,
        streamChunk: geminiStreamChunkSchema,
      },
    },
  },
  {
    manifest: codexManifest,
    createAdapter: () => new CodexProvider(),
    schemas: {
      credentials: buildCredentialsSchema(codexManifest),
      responses: {
        models: openaiModelsResponseSchema,
        chat: openaiChatResponseSchema,
        streamChunk: openaiStreamChunkSchema,
        orgUsageCompletions: openaiUsageCompletionsSchema,
      },
    },
  },
];

/** A fresh registry holding every built-in plugin (validated on creation). */
export function createDefaultProviderRegistry(): ProviderRegistry {
  return new ProviderRegistry(BUILTIN_PROVIDER_PLUGINS);
}
