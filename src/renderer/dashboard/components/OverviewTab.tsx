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

/** N-02: one-line burn-rate forecast. Always a local estimate. */
export function describeForecast(f: UsageForecast | null): string | null {
  if (!f) return null;
  const next = f.targets.find((t) => !t.alreadyReached);
  if (!next) {
    const top = f.targets[f.targets.length - 1];
    return top ? `Already past ${top.percent}% for this window.` : null;
  }
  if (next.etaIso) return `At today's pace you'll reach ${next.percent}% at ~${formatLocalClockTime(next.etaIso)}.`;
  return `At today's pace you won't reach ${next.percent}% before the next reset.`;
}

interface Props {
  snapshot: DashboardSnapshot;
  isDark: boolean;
  syncing: boolean;
  onSyncProvider: (id: ProviderId) => void;
  onNavigate: (tab: DashboardTab) => void;
  onAckNotifications: () => void;
}

const PROVIDER_ACCENTS: Record<
  ProviderId,
  { ring: string; bar: string; iconBg: string; short: string; subtitle: string }
> = {
  claude: {
    ring: 'from-amber-400/20 via-orange-500/10 to-transparent',
    bar: 'from-amber-400 to-orange-500',
    iconBg: 'bg-amber-500/20 text-amber-400 border-amber-400/30',
    short: 'CL',
    subtitle: 'Anthropic API & Admin Usage',
  },
  gemini: {
    ring: 'from-cyan-400/20 via-blue-500/10 to-transparent',
    bar: 'from-cyan-400 to-blue-500',
    iconBg: 'bg-cyan-500/20 text-cyan-400 border-cyan-400/30',
    short: 'GM',
    subtitle: 'Google AI Studio & Cloud Monitoring',
  },
  codex: {
    ring: 'from-purple-400/20 via-indigo-500/10 to-transparent',
    bar: 'from-purple-400 to-indigo-500',
    iconBg: 'bg-purple-500/20 text-purple-400 border-purple-400/30',
    short: 'CX',
    subtitle: 'OpenAI / Codex API & Org Usage',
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
  const cardBg = isDark
    ? 'bg-slate-900/75 border-slate-700/60'
    : 'bg-white/90 border-slate-200 shadow-sm';
  const mutedText = isDark ? 'text-slate-400' : 'text-slate-500';
  const providerList: ProviderId[] = ['claude', 'gemini', 'codex'];

  const comparisonData = snapshot.weeklyReport.providerBreakdown.map((p) => ({
    name: p.providerId.charAt(0).toUpperCase() + p.providerId.slice(1),
    Requests: p.requests,
    TokensK: Math.round((p.tokens / 1000) * 10) / 10,
  }));

  return (
    <div className="space-y-5">
      {/* Overall Summary KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className={`rounded-2xl border p-4 ${cardBg}`}>
          <div className="flex items-center justify-between">
            <span className={`text-xs font-medium ${mutedText}`}>Connected Providers</span>
            <Plug className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold">{snapshot.overall.connectedCount} / 3</span>
            <span className={`text-xs ${mutedText}`}>active</span>
          </div>
          <p className={`mt-1 text-[11px] ${mutedText}`}>
            Timezone: {snapshot.localTimezone}
          </p>
        </div>

        <div className={`rounded-2xl border p-4 ${cardBg}`}>
          <div className="flex items-center justify-between">
            <span className={`text-xs font-medium ${mutedText}`}>Today&apos;s Tracked Activity</span>
            <Activity className="w-4 h-4 text-blue-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold">
              {formatNumber(snapshot.overall.totalRequestsToday)}
            </span>
            <span className={`text-xs ${mutedText}`}>reqs</span>
          </div>
          <p className={`mt-1 text-[11px] ${mutedText}`}>
            {formatNumber(snapshot.overall.totalTokensToday)} tokens today
          </p>
        </div>

        <div className={`rounded-2xl border p-4 ${cardBg}`}>
          <div className="flex items-center justify-between">
            <span className={`text-xs font-medium ${mutedText}`}>7-Day Weekly Volume</span>
            <TrendingUp className="w-4 h-4 text-purple-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold">
              {formatNumber(snapshot.overall.totalRequestsThisWeek)}
            </span>
            <span className={`text-xs ${mutedText}`}>reqs</span>
          </div>
          <p className={`mt-1 text-[11px] ${mutedText}`}>
            {formatNumber(snapshot.overall.totalTokensThisWeek)} tokens this week
          </p>
        </div>

        <div className={`rounded-2xl border p-4 ${cardBg}`}>
          <div className="flex items-center justify-between">
            <span className={`text-xs font-medium ${mutedText}`}>Est. Weekly Spend</span>
            <Coins className="w-4 h-4 text-amber-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold">
              {formatUsd(snapshot.overall.totalCostThisWeekUsd)}
            </span>
          </div>
          <p className={`mt-1 text-[11px] ${mutedText}`}>
            Local estimate from recorded tokens (pricing as of {snapshot.pricing.asOf})
          </p>
        </div>
      </div>

      {/* Three Provider Cards: Claude, Gemini, Codex */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {providerList.map((id) => {
          const p = snapshot.providers[id];
          const accent = PROVIDER_ACCENTS[id];
          const resetInfo = formatLocalResetTime(p.daily.nextResetAt);
          const dailyPct = p.daily.percentage ?? 0;

          return (
            <motion.div
              key={id}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className={`relative overflow-hidden rounded-2xl border p-4 flex flex-col justify-between ${cardBg}`}
            >
              <div
                className={`pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b ${accent.ring}`}
              />
              <div className="relative space-y-3">
                {/* Header */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div
                      className={`w-10 h-10 rounded-xl border flex items-center justify-center font-bold text-sm ${accent.iconBg}`}
                    >
                      {accent.short}
                    </div>
                    <div>
                      <h3 className="font-semibold text-sm leading-tight">{p.displayName}</h3>
                      <p className={`text-[11px] ${mutedText}`}>{accent.subtitle}</p>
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
                    Unit: {p.quotaUnit}
                  </span>
                </div>

                {/* Daily Usage Progress */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className={mutedText}>Daily Usage</span>
                    <span className="font-semibold">
                      {p.daily.used !== null ? (
                        formatNumber(p.daily.used)
                      ) : (
                        <span className="inline-flex items-center gap-1.5">
                          Usage unavailable <WhyLink provenance="unavailable" />
                        </span>
                      )}
                      {p.daily.limit !== null ? ` / ${formatNumber(p.daily.limit)}` : ''}
                    </span>
                  </div>
                  <div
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
                      Remaining:{' '}
                      <strong className={isDark ? 'text-slate-200' : 'text-slate-800'}>
                        {p.daily.remaining !== null ? formatNumber(p.daily.remaining) : '—'}
                      </strong>
                    </span>
                    <span className={mutedText}>
                      {p.daily.percentage !== null ? `${p.daily.percentage}%` : 'No limit set'}
                    </span>
                  </div>
                </div>

                {describeForecast(p.forecast) && (
                  <div
                    className="flex items-start gap-1.5 text-[11px] text-amber-300"
                    title={p.forecast?.note}
                  >
                    <Gauge className="w-3.5 h-3.5 shrink-0 mt-px" />
                    <span>
                      {describeForecast(p.forecast)}{' '}
                      <span className={mutedText}>(estimate)</span>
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
                    <div className={`text-[10px] ${mutedText}`}>Weekly Usage</div>
                    <div className="font-semibold mt-0.5">
                      {p.weekly.used !== null ? formatNumber(p.weekly.used) : '—'}
                      {p.weekly.limit !== null ? ` / ${formatNumber(p.weekly.limit)}` : ''}
                    </div>
                  </div>
                  <div>
                    <div className={`text-[10px] flex items-center gap-1 ${mutedText}`}>
                      <Clock className="w-3 h-3" /> Next Reset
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
                      Connect
                    </button>
                  ) : p.status === 'expired' ? (
                    <button
                      type="button"
                      onClick={() => onNavigate('connections')}
                      className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 transition"
                    >
                      Reconnect
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={syncing}
                      onClick={() => onSyncProvider(id)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium border transition ${
                        isDark
                          ? 'border-slate-700 hover:bg-slate-800 text-slate-200'
                          : 'border-slate-300 hover:bg-slate-100 text-slate-700'
                      }`}
                    >
                      <RefreshCw className={`w-3 h-3 ${syncing ? 'animate-spin' : ''}`} />
                      Sync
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
              <h3 className="text-sm font-semibold">7-Day Daily Usage Breakdown</h3>
              <p className={`text-xs ${mutedText}`}>
                Recorded requests per day across Claude, Gemini, and Codex
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('weekly')}
              className="text-xs font-medium text-cyan-400 hover:text-cyan-300"
            >
              Open Full Report →
            </button>
          </div>
          <div className="h-56 w-full">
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
                <Tooltip
                  contentStyle={{
                    backgroundColor: isDark ? '#0f172a' : '#ffffff',
                    borderColor: isDark ? '#334155' : '#e2e8f0',
                    borderRadius: 12,
                    fontSize: 12,
                  }}
                />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Area type="monotone" dataKey="claude" name="Claude" stroke="#f59e0b" fill="url(#cClaude)" strokeWidth={2} />
                <Area type="monotone" dataKey="gemini" name="Gemini" stroke="#22d3ee" fill="url(#cGemini)" strokeWidth={2} />
                <Area type="monotone" dataKey="codex" name="Codex" stroke="#a855f7" fill="url(#cCodex)" strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className={`rounded-2xl border p-4 ${cardBg}`}>
          <div className="mb-3">
            <h3 className="text-sm font-semibold">Provider Comparison (7d)</h3>
            <p className={`text-xs ${mutedText}`}>Requests &amp; Tokens (in K)</p>
          </div>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={comparisonData}>
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke={isDark ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.08)'}
                />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#94a3b8' }} />
                <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: isDark ? '#0f172a' : '#ffffff',
                    borderColor: isDark ? '#334155' : '#e2e8f0',
                    borderRadius: 12,
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="Requests" fill="#38bdf8" radius={[6, 6, 0, 0]} />
                <Bar dataKey="TokensK" name="Tokens (K)" fill="#a855f7" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Recent Smart Notifications */}
      <div className={`rounded-2xl border p-4 ${cardBg}`}>
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-amber-400" />
            <h3 className="text-sm font-semibold">Recent Genie Smart Alerts</h3>
          </div>
          {snapshot.recentNotifications.some((n) => !n.acknowledged) && (
            <button
              type="button"
              onClick={onAckNotifications}
              className="inline-flex items-center gap-1 text-xs font-medium text-cyan-400 hover:text-cyan-300"
            >
              <CheckCheck className="w-3.5 h-3.5" /> Mark all read
            </button>
          )}
        </div>
        {snapshot.recentNotifications.length === 0 ? (
          <p className={`text-xs ${mutedText}`}>
            No alerts yet. Genie will notify you automatically at 50%, 75%, 90%, 100% quota thresholds, renewals, or connection issues.
          </p>
        ) : (
          <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
            {snapshot.recentNotifications.slice(0, 6).map((n) => (
              <div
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
                  {new Date(n.sentAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
