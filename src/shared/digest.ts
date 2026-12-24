import type { DashboardSnapshot, DataProvenance, ProviderId } from './types';
import { PROVIDER_IDS } from './providerRegistry';

/**
 * N-05: weekly digest model. Built from the existing weekly report only — it adds no new
 * numbers, so every figure keeps the provenance of the report it came from.
 */
export interface DigestDay {
  date: string;
  label: string;
  requests: number;
  tokens: number;
}

export interface WeeklyDigest {
  generatedAt: string;
  timezone: string;
  weekStartIso: string;
  weekEndIso: string;
  totals: { requests: number; tokens: number; estimatedCostUsd: number };
  trendPercentage: number | null;
  previousWeekRequests: number;
  topProvider: {
    providerId: ProviderId;
    name: string;
    requests: number;
    tokens: number;
    sharePercentage: number;
    provenance: DataProvenance;
  } | null;
  /** Day with the most usage ("best" day for activity). */
  busiestDay: DigestDay | null;
  /** Day with the least usage among days that have data; null with fewer than 2 such days. */
  quietestDay: DigestDay | null;
  providers: Array<{
    providerId: ProviderId;
    name: string;
    requests: number;
    tokens: number;
    costUsd: number;
    sharePercentage: number;
    provenance: DataProvenance;
  }>;
  daysWithData: number;
  expectedDays: number;
  isIncomplete: boolean;
  completenessNote: string;
  unpricedTokens: number;
  pricingAsOf: string;
  headline: string;
}

function dayScore(d: DigestDay): [number, number] {
  return [d.requests, d.tokens];
}

function compareDays(a: DigestDay, b: DigestDay): number {
  const [ar, at] = dayScore(a);
  const [br, bt] = dayScore(b);
  return ar !== br ? ar - br : at - bt;
}

export function buildWeeklyDigest(snapshot: DashboardSnapshot): WeeklyDigest {
  const report = snapshot.weeklyReport;
  const days: DigestDay[] = report.dailyBreakdown
    .filter((d) => d.total > 0 || d.totalTokens > 0)
    .map((d) => ({ date: d.date, label: d.label, requests: d.total, tokens: d.totalTokens }));

  const sorted = [...days].sort(compareDays);
  const busiestDay = sorted.length > 0 ? sorted[sorted.length - 1] : null;
  const quietestDay = sorted.length >= 2 ? sorted[0] : null;

  const ranked = [...report.providerBreakdown]
    .filter((p) => p.requests > 0 || p.tokens > 0)
    .sort((a, b) => (b.requests !== a.requests ? b.requests - a.requests : b.tokens - a.tokens));
  const top = ranked[0] ?? null;

  const unpricedTokens = PROVIDER_IDS.reduce(
    (sum, id) => sum + (snapshot.providers[id]?.unpricedTokensThisWeek ?? 0),
    0
  );

  let headline: string;
  if (days.length === 0) {
    headline = 'No AI usage was recorded this week. Nothing to recap yet.';
  } else {
    const trend =
      report.trendPercentage === null
        ? ''
        : report.trendPercentage === 0
          ? ', the same as last week'
          : `, ${report.trendPercentage > 0 ? 'up' : 'down'} ${Math.abs(report.trendPercentage)}% on last week`;
    const lead = top ? ` ${top.name} led with ${top.sharePercentage}% of activity.` : '';
    headline = `You made ${report.totalRequests.toLocaleString()} tracked AI requests this week${trend}.${lead}`;
  }

  return {
    generatedAt: snapshot.generatedAt,
    timezone: snapshot.localTimezone,
    weekStartIso: report.weekStartIso,
    weekEndIso: report.weekEndIso,
    totals: {
      requests: report.totalRequests,
      tokens: report.totalTokens,
      estimatedCostUsd: report.totalCostUsd,
    },
    trendPercentage: report.trendPercentage,
    previousWeekRequests: report.previousWeekRequests,
    topProvider: top
      ? {
          providerId: top.providerId,
          name: top.name,
          requests: top.requests,
          tokens: top.tokens,
          sharePercentage: top.sharePercentage,
          provenance: top.provenance,
        }
      : null,
    busiestDay,
    quietestDay,
    providers: report.providerBreakdown.map((p) => ({ ...p })),
    daysWithData: report.daysWithData,
    expectedDays: report.expectedDays,
    isIncomplete: report.isIncomplete,
    completenessNote: report.completenessNote,
    unpricedTokens,
    pricingAsOf: snapshot.pricing?.asOf ?? '',
    headline,
  };
}

export const PROVENANCE_LABELS: Record<DataProvenance, string> = {
  verified_provider: 'Verified Provider API',
  local_estimated: 'Local Tracked / Estimated',
  unavailable: 'Unavailable from Provider',
};
