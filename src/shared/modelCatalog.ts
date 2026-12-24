import type { ProviderId } from './types';

/**
 * R-11: live model catalog helpers shared by the main process (filtering the official
 * Models API responses) and the renderer (model picker).
 *
 * DEFAULT_MODELS is only the fallback shown before a provider has been connected (or when the
 * Models API cannot be reached). IDs are taken from the providers' official model and pricing
 * pages as of 2026-12-24; once connected, the picker uses the account's live list instead.
 */
export const DEFAULT_MODELS: Record<ProviderId, string[]> = {
  claude: ['claude-sonnet-5-6', 'claude-opus-5-6', 'claude-haiku-5-5', 'claude-fable-5-2'],
  gemini: ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-pro-preview', 'gemini-4-neon'],
  codex: ['gpt-6.1-terra', 'gpt-6.2-sol', 'gpt-6-luna', 'gpt-5.3-codex', 'gpt-6.3-astra'],
};

export const DEFAULT_MODEL: Record<ProviderId, string> = {
  claude: DEFAULT_MODELS.claude[0],
  gemini: DEFAULT_MODELS.gemini[0],
  codex: DEFAULT_MODELS.codex[0],
};

/** Previous hard-coded defaults that are retired or outdated; unconfigured rows are migrated. */
export const LEGACY_DEFAULT_MODELS: Record<ProviderId, string[]> = {
  claude: ['claude-3-5-sonnet-latest'],
  gemini: ['gemini-2.0-flash'],
  codex: ['gpt-4o-mini'],
};

const MAX_MODELS = 60;

const OPENAI_CHAT_PREFIXES = ['gpt-', 'chatgpt-', 'o1', 'o3', 'o4', 'codex-'];
const OPENAI_EXCLUDE = [
  'audio',
  'realtime',
  'tts',
  'transcribe',
  'whisper',
  'image',
  'dall-e',
  'embedding',
  'moderation',
  'search',
  'instruct',
  'babbage',
  'davinci',
];
const GEMINI_EXCLUDE = ['embedding', 'image', 'tts', 'live', 'aqa', 'robotics', 'veo', 'imagen'];

export interface RawModelEntry {
  id: string;
  /** Gemini only: methods the model supports (e.g. "generateContent"). */
  supportedGenerationMethods?: string[];
}

/** Keeps only chat-capable text models, strips Gemini's "models/" prefix, de-dupes and sorts. */
export function filterChatModels(providerId: ProviderId, entries: RawModelEntry[]): string[] {
  const out = new Set<string>();
  for (const entry of entries) {
    const raw = entry.id?.trim();
    if (!raw) continue;
    const id = raw.replace(/^models\//, '');
    const lower = id.toLowerCase();

    if (providerId === 'claude') {
      if (!lower.startsWith('claude-')) continue;
    } else if (providerId === 'codex') {
      if (!OPENAI_CHAT_PREFIXES.some((p) => lower.startsWith(p))) continue;
      if (OPENAI_EXCLUDE.some((x) => lower.includes(x))) continue;
    } else {
      if (!lower.startsWith('gemini-')) continue;
      if (GEMINI_EXCLUDE.some((x) => lower.includes(x))) continue;
      if (
        entry.supportedGenerationMethods &&
        !entry.supportedGenerationMethods.includes('generateContent')
      ) {
        continue;
      }
    }
    if (id.length <= 120) out.add(id);
  }
  return Array.from(out)
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
    .slice(0, MAX_MODELS);
}

export interface ProviderModelCatalog {
  models: string[];
  source: 'live' | 'default';
  fetchedAt: string | null;
}

export type ModelCatalog = Record<ProviderId, ProviderModelCatalog>;
