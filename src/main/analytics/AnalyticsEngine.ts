import type {
  DailyHistoryPoint,
  DashboardSnapshot,
  DataProvenance,
  MonthlyProviderRollup,
  MonthlyRollup,
  ProviderBudget,
  ProviderDashboardSummary,
  ProviderId,
  UsageForecast,
  UsageRecord,
  UsageUnit,
  WeeklyAnalyticsReport,
} from '@shared/types';
import { findModelPricing, PRICING_AS_OF, PRICING_TABLE_VERSION } from '@shared/pricing';
import { DEFAULT_BUDGETS } from '@shared/defaults';
import type { DatabaseService, StoredProviderRow } from '@main/database/DatabaseService';
import type { CredentialVault } from '@main/security/CredentialVault';
import {
  computeResetWindow,
  formatLocalDateKey,
  formatShortDayLabel,
} from './ResetSchedule';

const DISPLAY_NAMES: Record<ProviderId, string> = {
  claude: 'Anthropic Claude',
  gemini: 'Google Gemini',
  codex: 'OpenAI Codex',
};

const PROVIDER_IDS: ProviderId[] = ['claude', 'gemini', 'codex'];

const FORECAST_TARGETS = [90, 100];
const FORECAST_MIN_ELAPSED_MS = 15 * 60 * 1000;

/** N-01: tokens recorded without a cost because the model has no entry in the pricing table. */
export function isUnpricedRecord(r: UsageRecord): boolean {
  return r.totalTokens > 0 && r.costUsd === 0 && !findModelPricing(r.providerId, r.modelName);
}

/**
 * N-02: linear burn-rate forecast for the current daily window. Always `local_estimated`:
 * it assumes the pace since the window started continues unchanged.
 */
export function computeBurnRateForecast(params: {
  used: number | null;
  limit: number | null;
  unit: UsageUnit;
  windowStartIso: string;
  nextResetIso: string | null;
  now: Date;
  targets?: number[];
}): UsageForecast | null {
  const { used, limit, unit, windowStartIso, nextResetIso, now } = params;
  if (used === null || limit === null || limit <= 0 || used <= 0) return null;
  const elapsedMs = now.getTime() - Date.parse(windowStartIso);
  if (!Number.isFinite(elapsedMs) || elapsedMs < FORECAST_MIN_ELAPSED_MS) return null;

  const ratePerMs = used / elapsedMs;
  const resetMs = nextResetIso ? Date.parse(nextResetIso) : Number.NaN;
  const targets = (params.targets ?? FORECAST_TARGETS).map((percent) => {
    const targetValue = (limit * percent) / 100;
    if (used >= targetValue) return { percent, etaIso: null, alreadyReached: true };
    const etaMs = now.getTime() + (targetValue - used) / ratePerMs;
    const beforeReset = Number.isNaN(resetMs) || etaMs < resetMs;
    return {
      percent,
      etaIso: beforeReset ? new Date(etaMs).toISOString() : null,
      alreadyReached: false,
    };
  });

  return {
    provenance: 'local_estimated',
    ratePerHour: Math.round(ratePerMs * 3_600_000 * 100) / 100,
    unit,
    windowStartIso,
    nextResetIso,
    targets,
    note: 'Estimate: assumes your pace since this window started stays the same.',
  };
}

function localMonthStart(now: Date): Date {
  return new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
}

export class AnalyticsEngine {
  constructor(
    private db: DatabaseService,
    private vault: CredentialVault,
    /** N-03: supplies the user's monthly budgets (SettingsManager in the app). */
    private getBudgets: () => Record<ProviderId, ProviderBudget> = () => DEFAULT_BUDGETS
  ) {}

  public getBudget(providerId: ProviderId): ProviderBudget {
    return this.getBudgets()[providerId] ?? DEFAULT_BUDGETS[providerId];
  }

  public buildDashboardSnapshot(now: Date = new Date()): DashboardSnapshot {
    const providerRows = this.db.getAllProviderRows();
    const since15DaysMs = now.getTime() - 15 * 24 * 60 * 60 * 1000;
    const monthStart = localMonthStart(now);
    // Load enough history for the 14-day charts AND the month-to-date roll-up.
    const sinceIso = new Date(Math.min(since15DaysMs, monthStart.getTime())).toISOString();
    const allRecords = this.db.getUsageRecordsSince(sinceIso);

    const providers = {} as Record<ProviderId, ProviderDashboardSummary>;
    for (const id of PROVIDER_IDS) {
      providers[id] = this.buildProviderSummary(
        providerRows[id],
        allRecords.filter((r) => r.providerId === id),
        now
      );
    }

    const dailyHistory = this.buildDailyHistory(allRecords, 14, now);
    const weeklyReport = this.buildWeeklyReport(allRecords, providers, now);

    const connectedCount = PROVIDER_IDS.filter(
      (id) => providerRows[id].status === 'connected'
    ).length;
    const offlineCount = PROVIDER_IDS.filter(
      (id) => providerRows[id].status === 'offline'
    ).length;
    const errorCount = PROVIDER_IDS.filter(
      (id) => providerRows[id].status === 'error' || providerRows[id].status === 'expired'
    ).length;

    let overallHealth: DashboardSnapshot['overall']['overallHealth'] = 'unconfigured';
    if (connectedCount === 0 && errorCount === 0 && offlineCount === 0) {
      overallHealth = 'unconfigured';
    } else if (offlineCount > 0 && connectedCount === 0) {
      overallHealth = 'offline';
    } else if (connectedCount > 0 && errorCount === 0 && offlineCount === 0) {
      overallHealth = 'healthy';
    } else if (connectedCount > 0 && (errorCount > 0 || offlineCount > 0)) {
      overallHealth = 'degraded';
    } else {
      overallHealth = 'offline';
    }

    const totalRequestsToday = PROVIDER_IDS.reduce(
      (sum, id) => sum + providers[id].requestsToday,
      0
    );
    const totalTokensToday = PROVIDER_IDS.reduce(
      (sum, id) => sum + providers[id].tokensToday,
      0
    );

    const localTimezone =
      Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local Timezone';

    return {
      generatedAt: now.toISOString(),
      localTimezone,
      providers,
      overall: {
        connectedCount,
        healthyCount: connectedCount,
        totalRequestsToday,
        totalTokensToday,
        totalRequestsThisWeek: weeklyReport.totalRequests,
        totalTokensThisWeek: weeklyReport.totalTokens,
        totalCostThisWeekUsd: weeklyReport.totalCostUsd,
        overallHealth,
      },
      dailyHistory,
      weeklyReport,
      monthly: this.buildMonthlyRollup(allRecords, providerRows, now),
      pricing: { version: PRICING_TABLE_VERSION, asOf: PRICING_AS_OF },
      recentNotifications: this.db.getRecentNotifications(25),
      encryptionStatus: this.vault.getStatus(),
      networkOffline: offlineCount > 0 && connectedCount === 0,
      databaseRecovery: this.db.getRecoveryStatus(),
    };
  }

  private buildProviderSummary(
    row: StoredProviderRow,
    records: UsageRecord[],
    now: Date
  ): ProviderDashboardSummary {
    const latestSnapshot = this.db.getLatestQuotaSnapshot(row.providerId);

    let parsedRateLimits: ProviderDashboardSummary['rateLimitSnapshot'] = null;
    if (latestSnapshot?.rawHeadersJson) {
      try {
        const raw = JSON.parse(latestSnapshot.rawHeadersJson) as Record<string, unknown>;
        parsedRateLimits = {
          requestsLimit: typeof raw.requestsLimit === 'number' ? raw.requestsLimit : null,
          requestsRemaining:
            typeof raw.requestsRemaining === 'number' ? raw.requestsRemaining : null,
          requestsResetAt: typeof raw.requestsResetAt === 'string' ? raw.requestsResetAt : null,
          tokensLimit: typeof raw.tokensLimit === 'number' ? raw.tokensLimit : null,
          tokensRemaining: typeof raw.tokensRemaining === 'number' ? raw.tokensRemaining : null,
          tokensResetAt: typeof raw.tokensResetAt === 'string' ? raw.tokensResetAt : null,
        };
      } catch {
        parsedRateLimits = null;
      }
    }

    const providerResetIso =
      latestSnapshot?.resetAt ?? parsedRateLimits?.requestsResetAt ?? null;
    // N-04: oldest usage inside the last 24h drives the rolling-window reset time.
    const dayAgoMs = now.getTime() - 24 * 60 * 60 * 1000;
    const oldestInRollingWindow = records
      .map((r) => Date.parse(r.recordedAt))
      .filter((ts) => ts >= dayAgoMs && ts <= now.getTime())
      .reduce<number | null>((min, ts) => (min === null || ts < min ? ts : min), null);
    const activeWindow = computeResetWindow(
      row.resetScheduleType,
      row.resetHour,
      providerResetIso,
      now,
      oldestInRollingWindow !== null ? new Date(oldestInRollingWindow).toISOString() : null
    );

    const windowStartMs = Date.parse(activeWindow.windowStartIso);
    const weekStartMs = now.getTime() - 7 * 24 * 60 * 60 * 1000;

    const todayRecords = records.filter((r) => Date.parse(r.recordedAt) >= windowStartMs);
    const weekRecords = records.filter((r) => Date.parse(r.recordedAt) >= weekStartMs);

    const requestsToday = todayRecords.reduce((s, r) => s + r.requestsCount, 0);
    const tokensToday = todayRecords.reduce((s, r) => s + r.totalTokens, 0);
    const costToday = todayRecords.reduce((s, r) => s + r.costUsd, 0);

    const requestsThisWeek = weekRecords.reduce((s, r) => s + r.requestsCount, 0);
    const tokensThisWeek = weekRecords.reduce((s, r) => s + r.totalTokens, 0);
    const costThisWeek = weekRecords.reduce((s, r) => s + r.costUsd, 0);

    const hasVerifiedToday = todayRecords.some((r) => r.provenance === 'verified_provider');
    const hasVerifiedWeek = weekRecords.some((r) => r.provenance === 'verified_provider');

    const unit = row.quotaUnit;
    const localDailyVal =
      unit === 'tokens' ? tokensToday : unit === 'usd' ? costToday : requestsToday;
    const localWeeklyVal =
      unit === 'tokens' ? tokensThisWeek : unit === 'usd' ? costThisWeek : requestsThisWeek;

    // Determine daily usage & provenance honestly — NEVER disguise local/estimated as verified
    let dailyUsed: number | null = null;
    let dailyLimit: number | null = row.customDailyLimit;
    let dailyRemaining: number | null = null;
    let dailyProvenance: DataProvenance = 'unavailable';
    let dailyNote =
      row.status === 'disconnected'
        ? 'Connect this provider to retrieve official usage or track local sessions.'
        : latestSnapshot?.provenanceDetail ??
          'Provider does not expose account-wide daily quota for this credential type.';

    if (
      latestSnapshot &&
      latestSnapshot.provenance === 'verified_provider' &&
      latestSnapshot.dailyUsed !== null &&
      latestSnapshot.unit === unit
    ) {
      dailyUsed = latestSnapshot.dailyUsed;
      dailyLimit = latestSnapshot.dailyLimit ?? row.customDailyLimit;
      dailyRemaining =
        latestSnapshot.dailyRemaining !== null
          ? latestSnapshot.dailyRemaining
          : dailyLimit !== null
            ? Math.max(0, dailyLimit - dailyUsed)
            : null;
      dailyProvenance =
        latestSnapshot.dailyLimit !== null || dailyLimit === null
          ? 'verified_provider'
          : 'local_estimated';
      dailyNote =
        latestSnapshot.dailyLimit !== null
          ? latestSnapshot.provenanceDetail
          : `${latestSnapshot.provenanceDetail} Compared against your configured local daily budget.`;
    } else if (todayRecords.length > 0) {
      dailyUsed = localDailyVal;
      dailyLimit = row.customDailyLimit;
      dailyRemaining = dailyLimit !== null ? Math.max(0, dailyLimit - dailyUsed) : null;
      dailyProvenance = hasVerifiedToday && dailyLimit === null ? 'verified_provider' : 'local_estimated';
      dailyNote = hasVerifiedToday
        ? 'Usage retrieved from official provider API.'
        : 'Estimated from local Quick AI Chat and manual usage logs (not full account-wide usage).';
    } else if (row.status === 'connected' && row.customDailyLimit !== null) {
      dailyUsed = 0;
      dailyLimit = row.customDailyLimit;
      dailyRemaining = row.customDailyLimit;
      dailyProvenance = 'local_estimated';
      dailyNote =
        'Local budget configured. Usage updates as official APIs report data or Quick AI Chat runs.';
    }

    const dailyPercentage =
      dailyUsed !== null && dailyLimit !== null && dailyLimit > 0
        ? Math.min(100, Math.round((dailyUsed / dailyLimit) * 1000) / 10)
        : null;

    // Weekly metrics & provenance
    let weeklyUsed: number | null = null;
    const weeklyLimit: number | null = row.customWeeklyLimit;
    let weeklyRemaining: number | null = null;
    let weeklyProvenance: DataProvenance = 'unavailable';
    let weeklyNote =
      row.status === 'disconnected'
        ? 'Connect provider to monitor weekly consumption.'
        : 'No verified weekly usage retrieved yet.';

    if (
      latestSnapshot &&
      latestSnapshot.provenance === 'verified_provider' &&
      latestSnapshot.weeklyUsed !== null &&
      latestSnapshot.unit === unit
    ) {
      weeklyUsed = latestSnapshot.weeklyUsed;
      weeklyRemaining = weeklyLimit !== null ? Math.max(0, weeklyLimit - weeklyUsed) : null;
      weeklyProvenance = weeklyLimit === null ? 'verified_provider' : 'local_estimated';
      weeklyNote = latestSnapshot.provenanceDetail;
    } else if (weekRecords.length > 0) {
      weeklyUsed = localWeeklyVal;
      weeklyRemaining = weeklyLimit !== null ? Math.max(0, weeklyLimit - weeklyUsed) : null;
      weeklyProvenance =
        hasVerifiedWeek && weeklyLimit === null ? 'verified_provider' : 'local_estimated';
      weeklyNote = hasVerifiedWeek
        ? 'Aggregated from verified provider API records over the last 7 days.'
        : 'Aggregated from locally tracked activity over the last 7 days.';
    } else if (row.status === 'connected' && weeklyLimit !== null) {
      weeklyUsed = 0;
      weeklyRemaining = weeklyLimit;
      weeklyProvenance = 'local_estimated';
      weeklyNote = 'Local weekly budget configured; awaiting usage events.';
    }

    const weeklyPercentage =
      weeklyUsed !== null && weeklyLimit !== null && weeklyLimit > 0
        ? Math.min(100, Math.round((weeklyUsed / weeklyLimit) * 1000) / 10)
        : null;

    return {
      providerId: row.providerId,
      displayName: DISPLAY_NAMES[row.providerId],
      status: row.status,
      healthLatencyMs: row.healthLatencyMs,
      lastSyncAt: row.lastSyncAt,
      lastError: row.lastError,
      quotaUnit: unit,
      daily: {
        used: dailyUsed,
        limit: dailyLimit,
        remaining: dailyRemaining,
        percentage: dailyPercentage,
        provenance: dailyProvenance,
        provenanceNote: dailyNote,
        nextResetAt: activeWindow.nextResetIso,
        resetScheduleLabel: activeWindow.scheduleLabel,
      },
      weekly: {
        used: weeklyUsed,
        limit: weeklyLimit,
        remaining: weeklyRemaining,
        percentage: weeklyPercentage,
        provenance: weeklyProvenance,
        provenanceNote: weeklyNote,
      },
      tokensToday,
      requestsToday,
      tokensThisWeek,
      requestsThisWeek,
      estimatedCostThisWeekUsd: Math.round(costThisWeek * 10000) / 10000,
      unpricedTokensThisWeek: weekRecords
        .filter(isUnpricedRecord)
        .reduce((sum, r) => sum + r.totalTokens, 0),
      forecast: computeBurnRateForecast({
        used: dailyUsed,
        limit: dailyLimit,
        unit,
        windowStartIso: activeWindow.windowStartIso,
        nextResetIso: activeWindow.nextResetIso,
        now,
      }),
      rateLimitSnapshot: parsedRateLimits,
    };
  }

  /** N-03: month-to-date roll-up per provider, compared with the user's monthly budgets. */
  public buildMonthlyRollup(
    records: UsageRecord[],
    providerRows: Record<ProviderId, StoredProviderRow>,
    now: Date = new Date()
  ): MonthlyRollup {
    const monthStart = localMonthStart(now);
    const monthStartMs = monthStart.getTime();
    const budgets = this.getBudgets();
    const round4 = (n: number) => Math.round(n * 10000) / 10000;
    const pct = (value: number, budget: number | null) =>
      budget !== null && budget > 0 ? Math.round((value / budget) * 1000) / 10 : null;

    const providers = {} as Record<ProviderId, MonthlyProviderRollup>;
    for (const id of PROVIDER_IDS) {
      const recs = records.filter(
        (r) => r.providerId === id && Date.parse(r.recordedAt) >= monthStartMs
      );
      const tokens = recs.reduce((s2, r) => s2 + r.totalTokens, 0);
      const requests = recs.reduce((s2, r) => s2 + r.requestsCount, 0);
      const cost = round4(recs.reduce((s2, r) => s2 + r.costUsd, 0));
      const unpricedTokens = recs.filter(isUnpricedRecord).reduce((s2, r) => s2 + r.totalTokens, 0);
      const budget = budgets[id] ?? DEFAULT_BUDGETS[id];
      const disconnectedNoData = recs.length === 0 && providerRows[id].status === 'disconnected';
      const tokensProvenance: DataProvenance = disconnectedNoData
        ? 'unavailable'
        : recs.length > 0 && recs.every((r) => r.provenance === 'verified_provider')
          ? 'verified_provider'
          : 'local_estimated';
      providers[id] = {
        providerId: id,
        name: DISPLAY_NAMES[id],
        requests,
        tokens,
        estimatedCostUsd: cost,
        unpricedTokens,
        budgetUsd: budget.monthlyUsd,
        budgetTokens: budget.monthlyTokens,
        usdPercentage: pct(cost, budget.monthlyUsd),
        tokensPercentage: pct(tokens, budget.monthlyTokens),
        capReached:
          (budget.monthlyUsd !== null && cost >= budget.monthlyUsd) ||
          (budget.monthlyTokens !== null && tokens >= budget.monthlyTokens),
        tokensProvenance,
        // Cost always comes from our pricing table, never from the provider's bill.
        costProvenance: disconnectedNoData ? 'unavailable' : 'local_estimated',
      };
    }

    const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    return {
      monthKey: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`,
      monthLabel: monthStart.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
      monthStartIso: monthStart.toISOString(),
      daysElapsed: now.getDate(),
      daysInMonth,
      providers,
      totalTokens: PROVIDER_IDS.reduce((s2, id) => s2 + providers[id].tokens, 0),
      totalRequests: PROVIDER_IDS.reduce((s2, id) => s2 + providers[id].requests, 0),
      totalEstimatedCostUsd: round4(
        PROVIDER_IDS.reduce((s2, id) => s2 + providers[id].estimatedCostUsd, 0)
      ),
      totalUnpricedTokens: PROVIDER_IDS.reduce((s2, id) => s2 + providers[id].unpricedTokens, 0),
    };
  }

  public buildDailyHistory(
    records: UsageRecord[],
    days: number,
    now: Date = new Date()
  ): DailyHistoryPoint[] {
    const map = new Map<string, DailyHistoryPoint>();
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(now);
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - i);
      const key = formatLocalDateKey(d);
      map.set(key, {
        date: key,
        label: formatShortDayLabel(d),
        claude: 0,
        gemini: 0,
        codex: 0,
        total: 0,
        claudeTokens: 0,
        geminiTokens: 0,
        codexTokens: 0,
        totalTokens: 0,
        verifiedCount: 0,
        estimatedCount: 0,
      });
    }

    for (const rec of records) {
      const recDate = new Date(rec.recordedAt);
      const key = formatLocalDateKey(recDate);
      const point = map.get(key);
      if (!point) continue;

      if (rec.providerId === 'claude') {
        point.claude += rec.requestsCount;
        point.claudeTokens += rec.totalTokens;
      } else if (rec.providerId === 'gemini') {
        point.gemini += rec.requestsCount;
        point.geminiTokens += rec.totalTokens;
      } else {
        point.codex += rec.requestsCount;
        point.codexTokens += rec.totalTokens;
      }
      point.total += rec.requestsCount;
      point.totalTokens += rec.totalTokens;
      if (rec.provenance === 'verified_provider') {
        point.verifiedCount += 1;
      } else {
        point.estimatedCount += 1;
      }
    }

    return Array.from(map.values());
  }

  public buildWeeklyReport(
    records: UsageRecord[],
    providerSummaries: Record<ProviderId, ProviderDashboardSummary>,
    now: Date = new Date()
  ): WeeklyAnalyticsReport {
    const endOfToday = new Date(now);
    const start7Days = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const start14Days = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000);

    const currentWeekRecords = records.filter(
      (r) => Date.parse(r.recordedAt) >= start7Days.getTime()
    );
    const prevWeekRecords = records.filter((r) => {
      const ts = Date.parse(r.recordedAt);
      return ts >= start14Days.getTime() && ts < start7Days.getTime();
    });

    const dailyBreakdown = this.buildDailyHistory(currentWeekRecords, 7, now);

    const totalRequests = currentWeekRecords.reduce((s, r) => s + r.requestsCount, 0);
    const totalTokens = currentWeekRecords.reduce((s, r) => s + r.totalTokens, 0);
    const totalCostUsd =
      Math.round(currentWeekRecords.reduce((s, r) => s + r.costUsd, 0) * 10000) / 10000;

    const previousWeekRequests = prevWeekRecords.reduce((s, r) => s + r.requestsCount, 0);
    const trendPercentage =
      previousWeekRequests > 0
        ? Math.round(((totalRequests - previousWeekRequests) / previousWeekRequests) * 1000) / 10
        : null;

    let highestUsageDay: WeeklyAnalyticsReport['highestUsageDay'] = null;
    for (const day of dailyBreakdown) {
      if (
        (day.total > 0 || day.totalTokens > 0) &&
        (!highestUsageDay ||
          day.total > highestUsageDay.requests ||
          (day.total === highestUsageDay.requests && day.totalTokens > highestUsageDay.tokens))
      ) {
        highestUsageDay = {
          date: day.date,
          label: day.label,
          requests: day.total,
          tokens: day.totalTokens,
        };
      }
    }

    const providerBreakdown = PROVIDER_IDS.map((id) => {
      const pRecs = currentWeekRecords.filter((r) => r.providerId === id);
      const reqs = pRecs.reduce((s, r) => s + r.requestsCount, 0);
      const toks = pRecs.reduce((s, r) => s + r.totalTokens, 0);
      const cost = Math.round(pRecs.reduce((s, r) => s + r.costUsd, 0) * 10000) / 10000;
      const share =
        totalRequests > 0
          ? Math.round((reqs / totalRequests) * 1000) / 10
          : totalTokens > 0
            ? Math.round((toks / totalTokens) * 1000) / 10
            : 0;
      return {
        providerId: id,
        name: DISPLAY_NAMES[id],
        requests: reqs,
        tokens: toks,
        costUsd: cost,
        sharePercentage: share,
        provenance: providerSummaries[id].weekly.provenance,
      };
    });

    const daysWithData = dailyBreakdown.filter((d) => d.total > 0 || d.totalTokens > 0).length;
    const expectedDays = 7;
    const isIncomplete = daysWithData < expectedDays;
    const completenessNote =
      daysWithData === 0
        ? 'No weekly usage data recorded yet. Totals are not fabricated.'
        : isIncomplete
          ? `Incomplete weekly analytics (${daysWithData} of ${expectedDays} days have recorded data). Averages reflect recorded days only.`
          : 'Complete 7-day analytics coverage.';

    return {
      weekStartIso: start7Days.toISOString(),
      weekEndIso: endOfToday.toISOString(),
      totalRequests,
      totalTokens,
      totalCostUsd,
      previousWeekRequests,
      trendPercentage,
      highestUsageDay,
      averageDailyRequests:
        daysWithData > 0 ? Math.round((totalRequests / daysWithData) * 10) / 10 : null,
      averageDailyTokens: daysWithData > 0 ? Math.round(totalTokens / daysWithData) : null,
      daysWithData,
      expectedDays,
      isIncomplete,
      completenessNote,
      providerBreakdown,
      dailyBreakdown,
    };
  }
}
