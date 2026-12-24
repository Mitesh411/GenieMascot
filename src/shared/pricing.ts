import type { ProviderId } from './types';

/**
 * N-01 / QUAL-04: versioned per-model pricing table.
 *
 * Prices are USD per 1M tokens at the standard (non-batch) tier, copied from the providers'
 * official pricing pages on PRICING_AS_OF. Every cost derived from this table is an ESTIMATE
 * (provenance `local_estimated`): providers bill on their own meters, discounts, caching and
 * batch rates are not modelled, and prices change. Models that are not in the table return
 * `known: false` and are shown as "Unknown pricing" — we never guess a price.
 *
 * Matching: an entry matches a model ID that equals its `id`, or that is `id` followed by a
 * dated snapshot suffix (`-YYYYMMDD` / `-YYYY-MM-DD`) or `-latest`. This keeps `claude-opus-4`
 * from matching `claude-opus-4-5` while still matching `claude-opus-4-20250514`.
 *
 * Sources:
 *  - https://platform.claude.com/docs/en/about-claude/pricing
 *  - https://developers.openai.com/api/docs/pricing
 *  - https://aistudio.google.com/docs/pricing (was ai.google.dev/gemini-api/docs/pricing)
 */

export const PRICING_TABLE_VERSION = '2026-12-24.1';
export const PRICING_AS_OF = '2026-12-24';

export interface TokenRate {
  inputPerMTok: number;
  outputPerMTok: number;
}

export interface ModelPricingEntry {
  providerId: ProviderId;
  id: string;
  rate: TokenRate;
  /** Higher rate applied to the WHOLE request when input tokens exceed `aboveInputTokens`. */
  longContext?: TokenRate & { aboveInputTokens: number };
  /** Scheduled price changes: the latest entry whose `from` (local date YYYY-MM-DD) has passed wins. */
  schedule?: Array<TokenRate & { from: string }>;
}

const claude = (id: string, input: number, output: number, extra: Partial<ModelPricingEntry> = {}): ModelPricingEntry => ({
  providerId: 'claude',
  id,
  rate: { inputPerMTok: input, outputPerMTok: output },
  ...extra,
});
const openai = (id: string, input: number, output: number, longIn?: number, longOut?: number): ModelPricingEntry => ({
  providerId: 'codex',
  id,
  rate: { inputPerMTok: input, outputPerMTok: output },
  ...(longIn !== undefined && longOut !== undefined
    ? { longContext: { inputPerMTok: longIn, outputPerMTok: longOut, aboveInputTokens: 272_000 } }
    : {}),
});
const gemini = (id: string, input: number, output: number, extra: Partial<ModelPricingEntry> = {}): ModelPricingEntry => ({
  providerId: 'gemini',
  id,
  rate: { inputPerMTok: input, outputPerMTok: output },
  ...extra,
});

export const MODEL_PRICING: ModelPricingEntry[] = [
  // --- Anthropic Claude ---
  claude('claude-fable-5-2', 8, 40),
  claude('claude-fable-5-1', 10, 50),
  claude('claude-fable-5', 10, 50),
  claude('claude-opus-5-6', 4, 20),
  claude('claude-opus-5-5', 4, 20),
  claude('claude-opus-5', 5, 25),
  claude('claude-opus-4-8', 5, 25),
  claude('claude-opus-4-7', 5, 25),
  claude('claude-opus-4-6', 5, 25),
  claude('claude-opus-4-5', 5, 25),
  claude('claude-opus-4-1', 15, 75),
  claude('claude-opus-4', 15, 75),
  claude('claude-sonnet-5-6', 2, 10),
  claude('claude-sonnet-5-5', 2, 10),
  claude('claude-sonnet-5', 2, 10),
  claude('claude-sonnet-4-6', 3, 15),
  claude('claude-sonnet-4-5', 3, 15),
  claude('claude-sonnet-4', 3, 15),
  claude('claude-haiku-5-5', 0.1, 0.5, {
    longContext: { inputPerMTok: 0.5, outputPerMTok: 2.5, aboveInputTokens: 100_000 },
  }),
  claude('claude-haiku-4-5', 1, 5),

  // --- OpenAI (Codex provider) ---
  openai('gpt-6.3-astra', 8, 40, 16, 60),
  openai('gpt-6.2-astra', 8, 40, 16, 60),
  openai('gpt-6-astra', 10, 50, 20, 75),
  openai('gpt-6.2-sol', 2, 10, 4, 15),
  openai('gpt-6.1-sol', 2, 10, 4, 15),
  openai('gpt-6-sol', 2, 10, 4, 15),
  openai('gpt-6.1-terra', 1, 5, 2, 7.5),
  openai('gpt-6-luna', 0.1, 0.5, 0.2, 0.75),
  openai('gpt-5.6-sol', 5, 30, 10, 45),
  openai('gpt-5.6-terra', 2, 12, 4, 18),
  openai('gpt-5.6-luna', 0.2, 1.2, 0.4, 1.8),
  openai('gpt-5.5', 5, 30, 10, 45),
  openai('gpt-5.5-pro', 30, 180, 60, 270),
  openai('gpt-5.4', 2.5, 15, 5, 22.5),
  openai('gpt-5.4-pro', 30, 180, 60, 270),
  openai('gpt-5.4-mini', 0.75, 4.5),
  openai('gpt-5.4-nano', 0.2, 1.25),
  openai('gpt-5.3-codex', 1.75, 14),
  openai('gpt-5.2', 1.75, 14),
  openai('gpt-5.2-pro', 21, 168),
  openai('gpt-5.1', 1.25, 10),
  openai('gpt-4.1', 2, 8),
  openai('gpt-4.1-mini', 0.4, 1.6),
  openai('gpt-4o', 2.5, 10),
  openai('gpt-4o-mini', 0.15, 0.6),

  // --- Google Gemini (paid tier, standard) ---
  gemini('gemini-4-carbon', 4, 20),
  gemini('gemini-4-neon', 3, 15),
  gemini('gemini-4-hydrogen', 1.5, 7.5),
  gemini('gemini-helium', 1.5, 7.5),
  gemini('gemini-3.8-flash', 0.75, 3.75, {
    schedule: [{ from: '2027-01-01', inputPerMTok: 1.5, outputPerMTok: 7.5 }],
  }),
  gemini('gemini-3.6-flash', 0.75, 3.75, {
    schedule: [{ from: '2027-01-01', inputPerMTok: 1.5, outputPerMTok: 7.5 }],
  }),
  gemini('gemini-3.5-flash-lite', 0.3, 2.5),
  gemini('gemini-3.1-pro-preview', 2, 12, {
    longContext: { inputPerMTok: 4, outputPerMTok: 18, aboveInputTokens: 200_000 },
  }),
  gemini('gemini-3.1-flash-lite', 0.25, 1.5),
  gemini('gemini-3-flash-preview', 0.5, 3),
  gemini('gemini-2.5-pro', 1.25, 10, {
    longContext: { inputPerMTok: 2.5, outputPerMTok: 15, aboveInputTokens: 200_000 },
  }),
  gemini('gemini-2.5-flash-lite', 0.1, 0.4),
];

const SNAPSHOT_SUFFIX = /^-(?:\d{8}|\d{4}-\d{2}-\d{2}|latest|preview-\d{2}-\d{4})$/;

function normalizeModelId(model: string): string {
  // Gemini model names may come back as "models/gemini-…"
  return model.trim().toLowerCase().replace(/^models\//, '');
}

export function findModelPricing(
  providerId: ProviderId,
  model: string | null | undefined
): ModelPricingEntry | null {
  if (!model) return null;
  const id = normalizeModelId(model);
  let best: ModelPricingEntry | null = null;
  for (const entry of MODEL_PRICING) {
    if (entry.providerId !== providerId) continue;
    const matches =
      id === entry.id || (id.startsWith(entry.id) && SNAPSHOT_SUFFIX.test(id.slice(entry.id.length)));
    if (matches && (!best || entry.id.length > best.id.length)) {
      best = entry;
    }
  }
  return best;
}

function localDateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Standard-tier rate for an entry at a point in time (applies scheduled price changes). */
export function rateAt(entry: ModelPricingEntry, at: Date = new Date()): TokenRate {
  let rate = entry.rate;
  const today = localDateKey(at);
  for (const step of [...(entry.schedule ?? [])].sort((a, b) => a.from.localeCompare(b.from))) {
    if (today >= step.from) rate = { inputPerMTok: step.inputPerMTok, outputPerMTok: step.outputPerMTok };
  }
  return rate;
}

export interface CostEstimate {
  known: boolean;
  costUsd: number | null;
  modelId: string | null;
  rate: TokenRate | null;
  longContextApplied: boolean;
  label: string;
}

export function estimateCostUsd(
  providerId: ProviderId,
  model: string | null | undefined,
  inputTokens: number,
  outputTokens: number,
  at: Date = new Date()
): CostEstimate {
  const entry = findModelPricing(providerId, model);
  if (!entry) {
    return {
      known: false,
      costUsd: null,
      modelId: null,
      rate: null,
      longContextApplied: false,
      label: 'Unknown pricing',
    };
  }
  const safeIn = Math.max(0, inputTokens || 0);
  const safeOut = Math.max(0, outputTokens || 0);
  const longApplied = Boolean(entry.longContext && safeIn > entry.longContext.aboveInputTokens);
  const rate: TokenRate = longApplied && entry.longContext ? entry.longContext : rateAt(entry, at);
  const cost = (safeIn * rate.inputPerMTok + safeOut * rate.outputPerMTok) / 1_000_000;
  return {
    known: true,
    costUsd: Math.round(cost * 1_000_000) / 1_000_000,
    modelId: entry.id,
    rate,
    longContextApplied: longApplied,
    label: formatRateLabel(rate),
  };
}

export function formatRateLabel(rate: TokenRate): string {
  const fmt = (n: number) => `$${n < 1 ? n.toFixed(2) : Number.isInteger(n) ? n.toFixed(0) : n.toFixed(2)}`;
  return `${fmt(rate.inputPerMTok)} in / ${fmt(rate.outputPerMTok)} out per 1M tokens`;
}

/** Display helper for the model picker: price of the selected model, or "Unknown pricing". */
export function describeModelPricing(
  providerId: ProviderId,
  model: string | null | undefined,
  at: Date = new Date()
): { known: boolean; label: string; asOf: string } {
  const entry = findModelPricing(providerId, model);
  if (!entry) return { known: false, label: 'Unknown pricing', asOf: PRICING_AS_OF };
  const base = formatRateLabel(rateAt(entry, at));
  const long = entry.longContext
    ? ` (higher rate above ${Math.round(entry.longContext.aboveInputTokens / 1000)}K input tokens)`
    : '';
  const upcoming = (entry.schedule ?? []).find((s) => s.from > localDateKey(at));
  const change = upcoming ? ` · changes to ${formatRateLabel(upcoming)} on ${upcoming.from}` : '';
  return { known: true, label: `${base}${long}${change}`, asOf: PRICING_AS_OF };
}
