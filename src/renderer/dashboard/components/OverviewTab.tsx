import React from 'react';
import { motion } from 'framer-motion';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  BarChart,
  Bar,
  Legend,
} from 'recharts';
import {
  Clock,
  Plug,
  RefreshCw,
  Bell,
  Activity,
  TrendingUp,
  Coins,
  CheckCheck,
  Gauge,
} from 'lucide-react';
import type { DashboardSnapshot, DashboardTab, ProviderId, UsageForecast } from '@shared/types';
import {
  formatLocalResetTime,
  formatNumber,
  ProvenanceBadge,
  StatusPill,
  formatLocalClockTime,
  formatUsd,
} from './SharedBadges';
import { WhyLink } from './ProvenanceLegend';
import { makeTranslator, type Translator } from '@shared/i18n';
import { useI18n } from '@renderer/shared/i18n';
import { PROVIDER_IDS, getProviderManifest } from '@shared/providerRegistry';
import { summarizeSeries } from '@renderer/shared/chartA11y';

const EN = makeTranslator('en');

/** N-02: one-line burn-rate forecast. Always a local estimate. */
export function describeForecast(f: UsageForecast | null, t: Translator = EN, locale?: string): string | null {
  if (!f) return null;
  const next = f.targets.find((target) => !target.alreadyReached);
  if (!next) {
    const top = f.targets[f.targets.length - 1];
    return top ? t('forecast.alreadyPast', { percent: top.percent }) : null;
  }
  if (next.etaIso) return t('forecast.eta', { percent: next.percent, time: formatLocalClockTime(next.etaIso, locale) });
  return t('forecast.notBeforeReset', { percent: next.percent });
}

interface Props {
  snapshot: DashboardSnapshot;
  isDark: boolean;
  syncing: boolean;
  onSyncProvider: (id: ProviderId) => void;
  onNavigate: (tab: DashboardTab) => void;
  onAckNotifications: () => void;
}

// Tailwind classes stay in the renderer so the CSS build can see them; tsc requires one entry per
// registered provider (L-01).
const PROVIDER_ACCENTS: Record<
  ProviderId,
  { ring: string; bar: string; iconBg: string }
> = {
  claude: {
    ring: 'from-amber-400/20 via-orange-500/10 to-transparent',
    bar: 'from-amber-400 to-orange-500',
    iconBg: 'bg-amber-500/20 text-amber-400 border-amber-400/30',
  },
  gemini: {
    ring: 'from-cyan-400/20 via-blue-500/10 to-transparent',
    bar: 'from-cyan-400 to-blue-500',
    iconBg: 'bg-cyan-500/20 text-cyan-400 border-cyan-400/30',
  },
  codex: {
    ring: 'from-purple-400/20 via-indigo-500/10 to-transparent',
    bar: 'from-purple-400 to-indigo-500',
    iconBg: 'bg-purple-500/20 text-purple-400 border-purple-400/30',
  },
};

export const OverviewTab: React.FC<Props> = ({
  snapshot,
  isDark,
  syncing,
  onSyncProvider,
  onNavigate,
  onAckNotifications,
}) => {
  const { t, locale } = useI18n();
  const fmt = (n: number | null | undefined) => formatNumber(n, locale);
  const cardBg = isDark
    ? 'bg-slate-900/75 border-slate-700/60'
    : 'bg-white/90 border-slate-200 shadow-sm';
  const mutedText = isDark ? 'text-slate-400' : 'text-slate-500';
  const providerList = PROVIDER_IDS;

  const comparisonData = snapshot.weeklyReport.providerBreakdown.map((p) => ({
    name: t(`provider.${p.providerId}`),
    label: t(`provider.${p.providerId}`),
    Requests: p.requests,
    TokensK: Math.round((p.tokens / 1000) * 10) / 10,
  }));
  const providerSeries = providerList.map((id) => ({ key: id, name: t(`provider.${id}`) }));
  const trendSummary = summarizeSeries(t('overview.trend.title'), snapshot.weeklyReport.dailyBreakdown, providerSeries, t, locale);
  const comparisonSummary = summarizeSeries(
    t('overview.comparison.title'),
    comparisonData,
    [
      { key: 'Requests', name: t('overview.requests') },
      { key: 'TokensK', name: t('overview.tokensK') },
    ],
    t,
    locale
  );
  const tooltipStyle = {
    backgroundColor: isDark ? '#0f172a' : '#ffffff',
    borderColor: isDark ? '#334155' : '#e2e8f0',
    borderRadius: 12,
    fontSize: 12,
  };

  return (
    <div className="space-y-5">
      {/* Overall Summary KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className={`rounded-2xl border p-4 ${cardBg}`}>
          <div className="flex items-center justify-between">
            <span className={`text-xs font-medium ${mutedText}`}>{t('overview.kpi.connected')}</span>
            <Plug aria-hidden="true" className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold">{snapshot.overall.connectedCount} / 3</span>
            <span className={`text-xs ${mutedText}`}>{t('overview.kpi.active')}</span>
          </div>
          <p className={`mt-1 text-[11px] ${mutedText}`}>
            {t('overview.kpi.timezone', { tz: snapshot.localTimezone })}
          </p>
        </div>

        <div className={`rounded-2xl border p-4 ${cardBg}`}>
          <div className="flex items-center justify-between">
            <span className={`text-xs font-medium ${mutedText}`}>{t('overview.kpi.today')}</span>
            <Activity aria-hidden="true" className="w-4 h-4 text-blue-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold">{fmt(snapshot.overall.totalRequestsToday)}</span>
            <span className={`text-xs ${mutedText}`}>{t('overview.kpi.reqs')}</span>
          </div>
          <p className={`mt-1 text-[11px] ${mutedText}`}>
            {t('overview.kpi.tokensToday', { tokens: fmt(snapshot.overall.totalTokensToday) })}
          </p>
        </div>

        <div className={`rounded-2xl border p-4 ${cardBg}`}>
          <div className="flex items-center justify-between">
            <span className={`text-xs font-medium ${mutedText}`}>{t('overview.kpi.week')}</span>
            <TrendingUp aria-hidden="true" className="w-4 h-4 text-purple-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold">{fmt(snapshot.overall.totalRequestsThisWeek)}</span>
            <span className={`text-xs ${mutedText}`}>{t('overview.kpi.reqs')}</span>
          </div>
          <p className={`mt-1 text-[11px] ${mutedText}`}>
            {t('overview.kpi.tokensWeek', { tokens: fmt(snapshot.overall.totalTokensThisWeek) })}
          </p>
        </div>

        <div className={`rounded-2xl border p-4 ${cardBg}`}>
          <div className="flex items-center justify-between">
            <span className={`text-xs font-medium ${mutedText}`}>{t('overview.kpi.spend')}</span>
            <Coins aria-hidden="true" className="w-4 h-4 text-amber-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold">
              {formatUsd(snapshot.overall.totalCostThisWeekUsd)}
            </span>
          </div>
          <p className={`mt-1 text-[11px] ${mutedText}`}>
            {t('overview.kpi.spendNote', { date: snapshot.pricing.asOf })}
          </p>
        </div>
      </div>

      {/* Three Provider Cards: Claude, Gemini, Codex */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {providerList.map((id) => {
          const p = snapshot.providers[id];
          const accent = PROVIDER_ACCENTS[id];
          const resetInfo = formatLocalResetTime(p.daily.nextResetAt, t, locale);
          const forecastText = describeForecast(p.forecast, t, locale);
          const dailyPct = p.daily.percentage ?? 0;

          return (
            <motion.div
              key={id}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className={`relative overflow-hidden rounded-2xl border p-4 flex flex-col justify-between ${cardBg}`}
            >
              <div
                aria-hidden="true"
                className={`pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b ${accent.ring}`}
              />
              <div className="relative space-y-3">
                {/* Header */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div
                      aria-hidden="true"
                      className={`w-10 h-10 rounded-xl border flex items-center justify-center font-bold text-sm ${accent.iconBg}`}
                    >
                      {getProviderManifest(id).monogram}
                    </div>
                    <div>
                      <h3 className="font-semibold text-sm leading-tight">{p.displayName}</h3>
                      <p className={`text-[11px] ${mutedText}`}>{t(`overview.subtitle.${id}`)}</p>
                    </div>
                  </div>
                  <StatusPill status={p.status} latencyMs={p.healthLatencyMs} />
                </div>

                {/* Provenance badge */}
                <div className="flex items-center justify-between gap-2">
                  <ProvenanceBadge
                    provenance={p.daily.provenance}
                    note={p.daily.provenanceNote}
                  />
                  <span className={`text-[10px] uppercase tracking-wider ${mutedText}`}>
                    {t('overview.unit', { unit: t(`unit.${p.quotaUnit}`) })}
                  </span>
                </div>

                {/* Daily Usage Progress */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className={mutedText}>{t('overview.daily')}</span>
                    <span className="font-semibold">
                      {p.daily.used !== null ? (
                        fmt(p.daily.used)
                      ) : (
                        <span className="inline-flex items-center gap-1.5">
                          {t('overview.usageUnavailable')} <WhyLink provenance="unavailable" />
                        </span>
                      )}
                      {p.daily.limit !== null ? ` / ${fmt(p.daily.limit)}` : ''}
                    </span>
                  </div>
                  <div
                    role="progressbar"
                    aria-label={t('overview.dailyProgress', { provider: p.displayName })}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={p.daily.percentage !== null ? Math.min(100, dailyPct) : undefined}
                    aria-valuetext={p.daily.percentage !== null ? `${p.daily.percentage}%` : t('overview.noLimit')}
                    className={`h-2 w-full rounded-full overflow-hidden ${
                      isDark ? 'bg-slate-800' : 'bg-slate-200'
                    }`}
                  >
                    <div
                      className={`h-full rounded-full bg-gradient-to-r ${accent.bar} transition-all duration-500`}
                      style={{
                        width: `${p.daily.percentage !== null ? Math.min(100, dailyPct) : 0}%`,
                      }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px]">
                    <span className={mutedText}>
                      {t('overview.remaining')}{' '}
                      <strong className={isDark ? 'text-slate-200' : 'text-slate-800'}>
                        {p.daily.remaining !== null ? fmt(p.daily.remaining) : '—'}
                      </strong>
                    </span>
                    <span className={mutedText}>
                      {p.daily.percentage !== null ? `${p.daily.percentage}%` : t('overview.noLimit')}
                    </span>
                  </div>
                </div>

                {forecastText && (
                  <div
                    className="flex items-start gap-1.5 text-[11px] text-amber-300"
                    title={p.forecast?.note}
                  >
                    <Gauge aria-hidden="true" className="w-3.5 h-3.5 shrink-0 mt-px" />
                    <span>
                      {forecastText} <span className={mutedText}>{t('overview.estimate')}</span>
                    </span>
                  </div>
                )}

                {/* Weekly Summary & Reset Info */}
                <div
                  className={`grid grid-cols-2 gap-2 rounded-xl p-2.5 text-xs ${
                    isDark ? 'bg-slate-950/60' : 'bg-slate-50'
                  }`}
                >
                  <div>
                    <div className={`text-[10px] ${mutedText}`}>{t('overview.weekly')}</div>
                    <div className="font-semibold mt-0.5">
                      {p.weekly.used !== null ? fmt(p.weekly.used) : '—'}
                      {p.weekly.limit !== null ? ` / ${fmt(p.weekly.limit)}` : ''}
                    </div>
                  </div>
                  <div>
                    <div className={`text-[10px] flex items-center gap-1 ${mutedText}`}>
                      <Clock aria-hidden="true" className="w-3 h-3" /> {t('overview.nextReset')}
                    </div>
                    <div className="font-semibold mt-0.5 truncate" title={resetInfo.formatted}>
                      {resetInfo.countdown}
                    </div>
                  </div>
                </div>

                <p className={`text-[11px] leading-snug ${mutedText}`}>
                  {p.lastError ? (
                    <span className="text-rose-400">{p.lastError}</span>
                  ) : (
                    p.daily.provenanceNote
                  )}
                </p>
              </div>

              {/* Card Footer Actions */}
              <div className="relative mt-3 pt-3 border-t border-slate-700/30 flex items-center justify-between gap-2">
                <span className={`text-[10px] truncate ${mutedText}`}>
                  {p.daily.resetScheduleLabel}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  {p.status === 'disconnected' ? (
                    <button
                      type="button"
                      onClick={() => onNavigate('connections')}
                      className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 transition"
                    >
                      {t('overview.connect')}
                    </button>
                  ) : p.status === 'expired' ? (
                    <button
                      type="button"
                      onClick={() => onNavigate('connections')}
                      className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 transition"
                    >
                      {t('overview.reconnect')}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={syncing}
                      aria-label={t('overview.syncProvider', { provider: p.displayName })}
                      onClick={() => onSyncProvider(id)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium border transition ${
                        isDark
                          ? 'border-slate-700 hover:bg-slate-800 text-slate-200'
                          : 'border-slate-300 hover:bg-slate-100 text-slate-700'
                      }`}
                    >
                      <RefreshCw aria-hidden="true" className={`w-3 h-3 ${syncing ? 'animate-spin' : ''}`} />
                      {t('overview.sync')}
                    </button>
                  )}
                </div>
              </div>
            </motion.div>
          );
        })}
      </div>

      {/* Charts Row: Weekly Trend & Provider Comparison */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className={`lg:col-span-2 rounded-2xl border p-4 ${cardBg}`}>
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="text-sm font-semibold">{t('overview.trend.title')}</h3>
              <p className={`text-xs ${mutedText}`}>{t('overview.trend.subtitle')}</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('weekly')}
              className="text-xs font-medium text-cyan-400 hover:text-cyan-300"
            >
              {t('overview.trend.open')}
            </button>
          </div>
          <div className="h-56 w-full" role="img" aria-label={trendSummary}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={snapshot.weeklyReport.dailyBreakdown}>
                <defs>
                  <linearGradient id="cClaude" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.5} />
                    <stop offset="95%" stopColor="#f59e0b" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="cGemini" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#22d3ee" stopOpacity={0.5} />
                    <stop offset="95%" stopColor="#22d3ee" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="cCodex" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#a855f7" stopOpacity={0.5} />
                    <stop offset="95%" stopColor="#a855f7" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke={isDark ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.08)'}
                />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94a3b8' }} />
                <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} allowDecimals={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Area type="monotone" dataKey="claude" name={t('provider.claude')} stroke="#f59e0b" fill="url(#cClaude)" strokeWidth={2} />
                <Area type="monotone" dataKey="gemini" name={t('provider.gemini')} stroke="#22d3ee" fill="url(#cGemini)" strokeWidth={2} />
                <Area type="monotone" dataKey="codex" name={t('provider.codex')} stroke="#a855f7" fill="url(#cCodex)" strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className={`rounded-2xl border p-4 ${cardBg}`}>
          <div className="mb-3">
            <h3 className="text-sm font-semibold">{t('overview.comparison.title')}</h3>
            <p className={`text-xs ${mutedText}`}>{t('overview.comparison.subtitle')}</p>
          </div>
          <div className="h-56 w-full" role="img" aria-label={comparisonSummary}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={comparisonData}>
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke={isDark ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.08)'}
                />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#94a3b8' }} />
                <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} allowDecimals={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar dataKey="Requests" name={t('overview.requests')} fill="#38bdf8" radius={[6, 6, 0, 0]} />
                <Bar dataKey="TokensK" name={t('overview.tokensK')} fill="#a855f7" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Recent Smart Notifications */}
      <div className={`rounded-2xl border p-4 ${cardBg}`}>
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Bell aria-hidden="true" className="w-4 h-4 text-amber-400" />
            <h3 className="text-sm font-semibold">{t('overview.alerts.title')}</h3>
          </div>
          {snapshot.recentNotifications.some((n) => !n.acknowledged) && (
            <button
              type="button"
              onClick={onAckNotifications}
              className="inline-flex items-center gap-1 text-xs font-medium text-cyan-400 hover:text-cyan-300"
            >
              <CheckCheck aria-hidden="true" className="w-3.5 h-3.5" /> {t('overview.alerts.markRead')}
            </button>
          )}
        </div>
        {snapshot.recentNotifications.length === 0 ? (
          <p className={`text-xs ${mutedText}`}>
            {t('overview.alerts.empty')}
          </p>
        ) : (
          <ul className="space-y-2 max-h-40 overflow-y-auto pr-1">
            {snapshot.recentNotifications.slice(0, 6).map((n) => (
              <li
                key={n.id}
                className={`flex items-center justify-between gap-3 rounded-xl px-3 py-2 text-xs ${
                  isDark ? 'bg-slate-950/60' : 'bg-slate-50'
                } ${!n.acknowledged ? 'border border-cyan-500/35' : ''}`}
              >
                <div className="min-w-0">
                  <div className="font-semibold truncate">{n.message}</div>
                  <div className={`text-[10px] ${mutedText}`}>{n.title}</div>
                </div>
                <span className={`text-[10px] shrink-0 ${mutedText}`}>
                  {!n.acknowledged && <span className="sr-only">{t('overview.alerts.unread')} </span>}
                  {new Date(n.sentAt).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};
