import React, { useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
} from 'recharts';
import {
  Download,
  Calendar,
  TrendingUp,
  Award,
  PlusCircle,
  Clock,
  Sparkles,
  Wallet,
} from 'lucide-react';
import type { DashboardSnapshot, ManualUsageEntryInput, ProviderId } from '@shared/types';
import { formatLocalResetTime, formatNumber, formatUsd, ProvenanceBadge } from './SharedBadges';

interface Props {
  snapshot: DashboardSnapshot;
  mode: 'analytics' | 'weekly' | 'daily';
  isDark: boolean;
  onLogManual: (entry: ManualUsageEntryInput) => Promise<void>;
  onExport: (format: 'json' | 'csv') => Promise<void>;
  onOpenDigest: () => void;
}

export const AnalyticsTab: React.FC<Props> = ({
  snapshot,
  mode,
  isDark,
  onLogManual,
  onExport,
  onOpenDigest,
}) => {
  const [subView, setSubView] = useState<'daily' | 'weekly' | 'monthly' | 'history'>(
    mode === 'weekly' ? 'weekly' : mode === 'daily' ? 'daily' : 'weekly'
  );
  const [manualOpen, setManualOpen] = useState(false);
  const [manualProvider, setManualProvider] = useState<ProviderId>('claude');
  const [manualRequests, setManualRequests] = useState('1');
  const [manualInputTokens, setManualInputTokens] = useState('1200');
  const [manualOutputTokens, setManualOutputTokens] = useState('600');
  const [savingManual, setSavingManual] = useState(false);

  React.useEffect(() => {
    if (mode === 'weekly') setSubView('weekly');
    else if (mode === 'daily') setSubView('daily');
  }, [mode]);

  const cardBg = isDark
    ? 'bg-slate-900/75 border-slate-700/60'
    : 'bg-white/90 border-slate-200 shadow-sm';
  const mutedText = isDark ? 'text-slate-400' : 'text-slate-500';
  const inputBg = isDark
    ? 'bg-slate-950 border-slate-700 text-slate-100'
    : 'bg-white border-slate-300 text-slate-900';

  const weekly = snapshot.weeklyReport;

  const handleSaveManual = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingManual(true);
    try {
      await onLogManual({
        providerId: manualProvider,
        requestsCount: Math.max(0, Number(manualRequests) || 0),
        inputTokens: Math.max(0, Number(manualInputTokens) || 0),
        outputTokens: Math.max(0, Number(manualOutputTokens) || 0),
      });
      setManualOpen(false);
    } finally {
      setSavingManual(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 rounded-xl p-1 bg-slate-800/40 border border-slate-700/50">
          {(
            [
              { id: 'daily', label: 'Daily Usage' },
              { id: 'weekly', label: 'Weekly Report' },
              { id: 'monthly', label: 'Monthly & Budgets' },
              { id: 'history', label: '14-Day History' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSubView(item.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                subView === item.id
                  ? 'bg-cyan-500 text-slate-950 shadow'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenDigest}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-purple-500/20 text-purple-300 border border-purple-400/35 hover:bg-purple-500/30 transition"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Genie Recap
          </button>
          <button
            type="button"
            onClick={() => setManualOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-indigo-500/20 text-indigo-300 border border-indigo-400/35 hover:bg-indigo-500/30 transition"
          >
            <PlusCircle className="w-3.5 h-3.5" />
            Log Local Usage
          </button>
          <button
            type="button"
            onClick={() => void onExport('csv')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition ${
              isDark
                ? 'border-slate-700 hover:bg-slate-800 text-slate-200'
                : 'border-slate-300 hover:bg-slate-100 text-slate-700'
            }`}
          >
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>
          <button
            type="button"
            onClick={() => void onExport('json')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition ${
              isDark
                ? 'border-slate-700 hover:bg-slate-800 text-slate-200'
                : 'border-slate-300 hover:bg-slate-100 text-slate-700'
            }`}
          >
            <Download className="w-3.5 h-3.5" /> JSON
          </button>
        </div>
      </div>

      {/* Optional Manual Local Usage Entry Drawer (always labeled Local Tracked / Estimated) */}
      {manualOpen && (
        <form
          onSubmit={handleSaveManual}
          className={`rounded-2xl border p-4 space-y-3 ${cardBg}`}
        >
          <div className="flex items-center justify-between">
            <div>
              <h4 className="text-sm font-semibold">Record Local Usage Entry</h4>
              <p className={`text-xs ${mutedText}`}>
                Recorded entries are strictly tagged as <strong>Local Tracked / Estimated</strong> — never presented as verified provider API usage.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className={`block text-[11px] mb-1 ${mutedText}`}>Provider</label>
              <select
                value={manualProvider}
                onChange={(e) => setManualProvider(e.target.value as ProviderId)}
                className={`w-full rounded-xl border px-3 py-1.5 text-xs ${inputBg}`}
              >
                <option value="claude">Anthropic Claude</option>
                <option value="gemini">Google Gemini</option>
                <option value="codex">OpenAI Codex</option>
              </select>
            </div>
            <div>
              <label className={`block text-[11px] mb-1 ${mutedText}`}>Requests</label>
              <input
                type="number"
                min={0}
                value={manualRequests}
                onChange={(e) => setManualRequests(e.target.value)}
                className={`w-full rounded-xl border px-3 py-1.5 text-xs ${inputBg}`}
              />
            </div>
            <div>
              <label className={`block text-[11px] mb-1 ${mutedText}`}>Input Tokens</label>
              <input
                type="number"
                min={0}
                value={manualInputTokens}
                onChange={(e) => setManualInputTokens(e.target.value)}
                className={`w-full rounded-xl border px-3 py-1.5 text-xs ${inputBg}`}
              />
            </div>
            <div>
              <label className={`block text-[11px] mb-1 ${mutedText}`}>Output Tokens</label>
              <input
                type="number"
                min={0}
                value={manualOutputTokens}
                onChange={(e) => setManualOutputTokens(e.target.value)}
                className={`w-full rounded-xl border px-3 py-1.5 text-xs ${inputBg}`}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setManualOpen(false)}
              className="px-3 py-1.5 rounded-xl text-xs text-slate-400 hover:text-slate-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingManual}
              className="px-4 py-1.5 rounded-xl text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950"
            >
              {savingManual ? 'Saving...' : 'Save Local Entry'}
            </button>
          </div>
        </form>
      )}

      {/* DAILY USAGE VIEW */}
      {subView === 'daily' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {(['claude', 'gemini', 'codex'] as ProviderId[]).map((id) => {
              const p = snapshot.providers[id];
              const reset = formatLocalResetTime(p.daily.nextResetAt);
              return (
                <div key={id} className={`rounded-2xl border p-4 space-y-3 ${cardBg}`}>
                  <div className="flex items-center justify-between">
                    <h3 className="font-semibold text-sm">{p.displayName}</h3>
                    <ProvenanceBadge
                      provenance={p.daily.provenance}
                      note={p.daily.provenanceNote}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className={`rounded-xl p-2.5 ${isDark ? 'bg-slate-950/60' : 'bg-slate-50'}`}>
                      <div className={`text-[10px] ${mutedText}`}>Consumed Today</div>
                      <div className="text-lg font-bold mt-0.5">
                        {p.daily.used !== null ? formatNumber(p.daily.used) : '—'}
                      </div>
                    </div>
                    <div className={`rounded-xl p-2.5 ${isDark ? 'bg-slate-950/60' : 'bg-slate-50'}`}>
                      <div className={`text-[10px] ${mutedText}`}>Remaining Quota</div>
                      <div className="text-lg font-bold mt-0.5">
                        {p.daily.remaining !== null ? formatNumber(p.daily.remaining) : '—'}
                      </div>
                    </div>
                    <div className={`rounded-xl p-2.5 ${isDark ? 'bg-slate-950/60' : 'bg-slate-50'}`}>
                      <div className={`text-[10px] ${mutedText}`}>Daily Limit</div>
                      <div className="font-semibold mt-0.5">
                        {p.daily.limit !== null ? `${formatNumber(p.daily.limit)} ${p.quotaUnit}` : 'Not set'}
                      </div>
                    </div>
                    <div className={`rounded-xl p-2.5 ${isDark ? 'bg-slate-950/60' : 'bg-slate-50'}`}>
                      <div className={`text-[10px] ${mutedText}`}>Usage %</div>
                      <div className="font-semibold mt-0.5">
                        {p.daily.percentage !== null ? `${p.daily.percentage}%` : '—'}
                      </div>
                    </div>
                  </div>
                  <div className={`text-[11px] flex items-center gap-1.5 ${mutedText}`}>
                    <Clock className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                    <span>
                      Renews <strong>{reset.formatted}</strong> ({reset.countdown}) ·{' '}
                      {p.daily.resetScheduleLabel}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* WEEKLY REPORT VIEW */}
      {subView === 'weekly' && (
        <div className="space-y-4">
          {weekly.isIncomplete && (
            <div
              className={`rounded-2xl border px-4 py-3 text-xs flex items-center justify-between gap-2 ${
                isDark
                  ? 'bg-amber-950/30 border-amber-500/35 text-amber-200'
                  : 'bg-amber-50 border-amber-300 text-amber-900'
              }`}
            >
              <span>
                <strong>Incomplete Weekly Analytics:</strong> {weekly.completenessNote}
              </span>
              <span className="shrink-0 font-semibold">
                {weekly.daysWithData}/{weekly.expectedDays} days
              </span>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className={`rounded-2xl border p-4 ${cardBg}`}>
              <div className={`text-xs ${mutedText} flex items-center gap-1.5`}>
                <Calendar className="w-3.5 h-3.5 text-cyan-400" /> Current Week Total
              </div>
              <div className="text-2xl font-bold mt-1.5">
                {formatNumber(weekly.totalRequests)} <span className="text-xs font-normal text-slate-400">reqs</span>
              </div>
              <div className={`text-[11px] mt-1 ${mutedText}`}>
                {formatNumber(weekly.totalTokens)} total tokens
              </div>
            </div>

            <div className={`rounded-2xl border p-4 ${cardBg}`}>
              <div className={`text-xs ${mutedText} flex items-center gap-1.5`}>
                <TrendingUp className="w-3.5 h-3.5 text-emerald-400" /> Weekly Trend
              </div>
              <div className="text-2xl font-bold mt-1.5">
                {weekly.trendPercentage !== null
                  ? `${weekly.trendPercentage > 0 ? '+' : ''}${weekly.trendPercentage}%`
                  : 'Baseline'}
              </div>
              <div className={`text-[11px] mt-1 ${mutedText}`}>
                vs previous 7 days ({formatNumber(weekly.previousWeekRequests)} reqs)
              </div>
            </div>

            <div className={`rounded-2xl border p-4 ${cardBg}`}>
              <div className={`text-xs ${mutedText} flex items-center gap-1.5`}>
                <Award className="w-3.5 h-3.5 text-amber-400" /> Highest Usage Day
              </div>
              <div className="text-lg font-bold mt-1.5 truncate">
                {weekly.highestUsageDay ? weekly.highestUsageDay.label : 'No activity yet'}
              </div>
              <div className={`text-[11px] mt-1 ${mutedText}`}>
                {weekly.highestUsageDay
                  ? `${formatNumber(weekly.highestUsageDay.requests)} reqs · ${formatNumber(weekly.highestUsageDay.tokens)} tok`
                  : '—'}
              </div>
            </div>

            <div className={`rounded-2xl border p-4 ${cardBg}`}>
              <div className={`text-xs ${mutedText}`}>Average Daily Consumption</div>
              <div className="text-2xl font-bold mt-1.5">
                {weekly.averageDailyRequests !== null ? (
                  <>
                    {weekly.averageDailyRequests}{' '}
                    <span className="text-xs font-normal text-slate-400">reqs/day</span>
                  </>
                ) : (
                  <span className="text-base font-semibold text-slate-400">Incomplete data</span>
                )}
              </div>
              <div className={`text-[11px] mt-1 ${mutedText}`}>
                {weekly.averageDailyTokens !== null
                  ? `${formatNumber(weekly.averageDailyTokens)} tokens/day (${weekly.daysWithData}d avg)`
                  : 'No recorded days this week'}
              </div>
            </div>
          </div>

          {/* Weekly Stacked Bar Chart */}
          <div className={`rounded-2xl border p-4 ${cardBg}`}>
            <h3 className="text-sm font-semibold mb-3">Weekly Provider Breakdown by Day</h3>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={weekly.dailyBreakdown}>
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
                  <Bar dataKey="claude" name="Claude" stackId="a" fill="#f59e0b" radius={[0, 0, 0, 0]} />
                  <Bar dataKey="gemini" name="Gemini" stackId="a" fill="#22d3ee" radius={[0, 0, 0, 0]} />
                  <Bar dataKey="codex" name="Codex" stackId="a" fill="#a855f7" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Provider Share Table */}
          <div className={`rounded-2xl border p-4 ${cardBg}`}>
            <h3 className="text-sm font-semibold mb-3">Provider-Wise Weekly Summary</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className={`border-b border-slate-700/40 text-left ${mutedText}`}>
                    <th className="py-2">Provider</th>
                    <th className="py-2">Requests</th>
                    <th className="py-2">Tokens</th>
                    <th className="py-2" title="Local estimate from the built-in pricing table, not your provider bill">
                      Est. Cost*
                    </th>
                    <th className="py-2">Share</th>
                    <th className="py-2">Provenance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-700/25">
                  {weekly.providerBreakdown.map((row) => (
                    <tr key={row.providerId}>
                      <td className="py-2.5 font-semibold">{row.name}</td>
                      <td className="py-2.5">{formatNumber(row.requests)}</td>
                      <td className="py-2.5">{formatNumber(row.tokens)}</td>
                      <td className="py-2.5">
                        {formatUsd(row.costUsd)}
                        {snapshot.providers[row.providerId].unpricedTokensThisWeek > 0 && (
                          <span
                            className="ml-1 text-[10px] text-amber-400"
                            title={`${formatNumber(snapshot.providers[row.providerId].unpricedTokensThisWeek)} tokens used models with unknown pricing and are not included`}
                          >
                            + unknown
                          </span>
                        )}
                      </td>
                      <td className="py-2.5">{row.sharePercentage}%</td>
                      <td className="py-2.5">
                        <ProvenanceBadge provenance={row.provenance} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className={`text-[11px] mt-2 ${mutedText}`}>
              * Estimated cost uses AI Genie's pricing table (as of {snapshot.pricing.asOf}). It is a local estimate, not
              your provider bill. Models with unknown pricing are not counted.
            </p>
          </div>
        </div>
      )}

      {/* MONTHLY ROLL-UP & BUDGETS (N-03) */}
      {subView === 'monthly' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div className={`rounded-2xl border p-4 ${cardBg}`}>
              <div className={`text-xs ${mutedText} flex items-center gap-1.5`}>
                <Calendar className="w-3.5 h-3.5 text-cyan-400" /> {snapshot.monthly.monthLabel}
              </div>
              <div className="text-2xl font-bold mt-1.5">
                {formatNumber(snapshot.monthly.totalRequests)}{' '}
                <span className="text-xs font-normal text-slate-400">reqs</span>
              </div>
              <div className={`text-[11px] mt-1 ${mutedText}`}>
                Day {snapshot.monthly.daysElapsed} of {snapshot.monthly.daysInMonth} ·{' '}
                {formatNumber(snapshot.monthly.totalTokens)} tokens
              </div>
            </div>
            <div className={`rounded-2xl border p-4 ${cardBg}`}>
              <div className={`text-xs ${mutedText} flex items-center gap-1.5`}>
                <Wallet className="w-3.5 h-3.5 text-emerald-400" /> Estimated spend this month
              </div>
              <div className="text-2xl font-bold mt-1.5">{formatUsd(snapshot.monthly.totalEstimatedCostUsd)}</div>
              <div className={`text-[11px] mt-1 ${mutedText}`}>
                {snapshot.monthly.totalUnpricedTokens > 0
                  ? `Excludes ${formatNumber(snapshot.monthly.totalUnpricedTokens)} tokens with unknown pricing`
                  : `Pricing table as of ${snapshot.pricing.asOf}`}
              </div>
            </div>
            <div className={`rounded-2xl border p-4 ${cardBg}`}>
              <div className={`text-xs ${mutedText}`}>Budgets</div>
              <div className="text-sm font-semibold mt-1.5">
                {Object.values(snapshot.monthly.providers).filter((p) => p.capReached).length > 0
                  ? `${Object.values(snapshot.monthly.providers).filter((p) => p.capReached).length} provider(s) over budget`
                  : 'All within budget'}
              </div>
              <div className={`text-[11px] mt-1 ${mutedText}`}>Set budgets and caps in Settings → Budgets &amp; Caps</div>
            </div>
          </div>

          <div className={`rounded-2xl border p-4 ${cardBg}`}>
            <h3 className="text-sm font-semibold mb-3">Provider budgets this month</h3>
            <div className="space-y-4">
              {(['claude', 'gemini', 'codex'] as ProviderId[]).map((id) => {
                const m = snapshot.monthly.providers[id];
                const bars: Array<{ label: string; pct: number | null; detail: string }> = [
                  {
                    label: 'Spend',
                    pct: m.usdPercentage,
                    detail:
                      m.budgetUsd !== null
                        ? `${formatUsd(m.estimatedCostUsd)} of ${formatUsd(m.budgetUsd)}`
                        : `${formatUsd(m.estimatedCostUsd)} · no budget set`,
                  },
                  {
                    label: 'Tokens',
                    pct: m.tokensPercentage,
                    detail:
                      m.budgetTokens !== null
                        ? `${formatNumber(m.tokens)} of ${formatNumber(m.budgetTokens)}`
                        : `${formatNumber(m.tokens)} · no budget set`,
                  },
                ];
                return (
                  <div key={id} className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold">{m.name}</span>
                        {m.capReached && (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-rose-500/15 text-rose-300 border border-rose-500/30">
                            Budget reached
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <ProvenanceBadge provenance={m.tokensProvenance} note="Source of the token counts" />
                        <ProvenanceBadge provenance={m.costProvenance} note="Cost is always a local estimate" />
                      </div>
                    </div>
                    {bars.map((b) => (
                      <div key={b.label} className="text-xs">
                        <div className={`flex justify-between mb-1 ${mutedText}`}>
                          <span>{b.label}</span>
                          <span>
                            {b.detail}
                            {b.pct !== null ? ` (${b.pct}%)` : ''}
                          </span>
                        </div>
                        <div className={`h-2 rounded-full overflow-hidden ${isDark ? 'bg-slate-800' : 'bg-slate-200'}`}>
                          <div
                            className={`h-full rounded-full ${
                              b.pct === null
                                ? 'bg-slate-500/40'
                                : b.pct >= 100
                                  ? 'bg-rose-500'
                                  : b.pct >= 75
                                    ? 'bg-amber-400'
                                    : 'bg-emerald-400'
                            }`}
                            style={{ width: `${b.pct === null ? 0 : Math.min(100, b.pct)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                    {m.unpricedTokens > 0 && (
                      <p className="text-[11px] text-amber-400">
                        {formatNumber(m.unpricedTokens)} tokens used models with unknown pricing and are not in the
                        spend estimate.
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* 14-DAY HISTORICAL USAGE */}
      {subView === 'history' && (
        <div className={`rounded-2xl border p-4 ${cardBg}`}>
          <h3 className="text-sm font-semibold mb-1">14-Day Historical Usage</h3>
          <p className={`text-xs mb-4 ${mutedText}`}>
            Daily usage stored locally in SQLite (local timezone: {snapshot.localTimezone})
          </p>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={snapshot.dailyHistory}>
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke={isDark ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.08)'}
                />
                <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#94a3b8' }} />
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
                <Bar dataKey="claude" name="Claude" stackId="h" fill="#f59e0b" />
                <Bar dataKey="gemini" name="Gemini" stackId="h" fill="#22d3ee" />
                <Bar dataKey="codex" name="Codex" stackId="h" fill="#a855f7" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </div>
  );
};
