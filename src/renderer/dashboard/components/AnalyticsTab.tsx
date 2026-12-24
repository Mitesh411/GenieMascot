import React, { useRef, useState } from 'react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, Legend } from 'recharts';
import { Download, Calendar, TrendingUp, Award, PlusCircle, Clock, Sparkles, Wallet } from 'lucide-react';
import type { DashboardSnapshot, ManualUsageEntryInput, ProviderId } from '@shared/types';
import { formatLocalResetTime, formatNumber, formatUsd, ProvenanceBadge } from './SharedBadges';
import { useI18n } from '@renderer/shared/i18n';
import { PROVIDER_IDS, getProviderManifest } from '@shared/providerRegistry';
import { nextTabIndex } from '@renderer/shared/accessibility';
import { summarizeSeries } from '@renderer/shared/chartA11y';

interface Props {
  snapshot: DashboardSnapshot;
  mode: 'analytics' | 'weekly' | 'daily';
  isDark: boolean;
  onLogManual: (entry: ManualUsageEntryInput) => Promise<void>;
  onExport: (format: 'json' | 'csv') => Promise<void>;
  onOpenDigest: () => void;
}

type SubView = 'daily' | 'weekly' | 'monthly' | 'history';
const PROVIDERS = PROVIDER_IDS;

export const AnalyticsTab: React.FC<Props> = ({ snapshot, mode, isDark, onLogManual, onExport, onOpenDigest }) => {
  const { t, locale } = useI18n();
  const fmt = (n: number | null | undefined) => formatNumber(n, locale);
  const [subView, setSubView] = useState<SubView>(mode === 'daily' ? 'daily' : 'weekly');
  const [manualOpen, setManualOpen] = useState(false);
  const [manualProvider, setManualProvider] = useState<ProviderId>('claude');
  const [manualRequests, setManualRequests] = useState('1');
  const [manualInputTokens, setManualInputTokens] = useState('1200');
  const [manualOutputTokens, setManualOutputTokens] = useState('600');
  const [savingManual, setSavingManual] = useState(false);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  React.useEffect(() => {
    if (mode === 'weekly') setSubView('weekly');
    else if (mode === 'daily') setSubView('daily');
  }, [mode]);

  const cardBg = isDark ? 'bg-slate-900/75 border-slate-700/60' : 'bg-white/90 border-slate-200 shadow-sm';
  const mutedText = isDark ? 'text-slate-400' : 'text-slate-500';
  const inputBg = isDark ? 'bg-slate-950 border-slate-700 text-slate-100' : 'bg-white border-slate-300 text-slate-900';
  const tooltipStyle = {
    backgroundColor: isDark ? '#0f172a' : '#ffffff',
    borderColor: isDark ? '#334155' : '#e2e8f0',
    borderRadius: 12,
    fontSize: 12,
  };
  const gridStroke = isDark ? 'rgba(148,163,184,0.12)' : 'rgba(15,23,42,0.08)';

  const weekly = snapshot.weeklyReport;
  const providerSeries = PROVIDERS.map((id) => ({ key: id, name: t(`provider.${id}`) }));
  const monthLabel = (() => {
    const m = /^(\d{4})-(\d{2})$/.exec(snapshot.monthly.monthKey ?? '');
    return m
      ? new Date(Number(m[1]), Number(m[2]) - 1, 1).toLocaleDateString(locale, { month: 'long', year: 'numeric' })
      : snapshot.monthly.monthLabel;
  })();
  const overBudget = Object.values(snapshot.monthly.providers).filter((p) => p.capReached).length;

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

  const subViews: Array<{ id: SubView; label: string }> = [
    { id: 'daily', label: t('analytics.tab.daily') },
    { id: 'weekly', label: t('analytics.tab.weekly') },
    { id: 'monthly', label: t('analytics.tab.monthly') },
    { id: 'history', label: t('analytics.tab.history') },
  ];

  const secondaryBtn = `inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition ${
    isDark ? 'border-slate-700 hover:bg-slate-800 text-slate-200' : 'border-slate-300 hover:bg-slate-100 text-slate-700'
  }`;

  return (
    <div className="space-y-5">
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label={t('analytics.viewsLabel')} className="flex items-center gap-1.5 rounded-xl p-1 bg-slate-800/40 border border-slate-700/50">
          {subViews.map((item, index) => (
            <button
              key={item.id}
              ref={(el) => {
                tabRefs.current[index] = el;
              }}
              type="button"
              role="tab"
              aria-selected={subView === item.id}
              tabIndex={subView === item.id ? 0 : -1}
              onClick={() => setSubView(item.id)}
              onKeyDown={(e) => {
                const next = nextTabIndex(e.key, index, subViews.length);
                if (next === null) return;
                e.preventDefault();
                setSubView(subViews[next].id);
                tabRefs.current[next]?.focus();
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                subView === item.id ? 'bg-cyan-500 text-slate-950 shadow' : 'text-slate-400 hover:text-slate-200'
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
            <Sparkles aria-hidden="true" className="w-3.5 h-3.5" />
            {t('analytics.recap')}
          </button>
          <button
            type="button"
            aria-expanded={manualOpen}
            aria-controls="manual-entry"
            onClick={() => setManualOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-indigo-500/20 text-indigo-300 border border-indigo-400/35 hover:bg-indigo-500/30 transition"
          >
            <PlusCircle aria-hidden="true" className="w-3.5 h-3.5" />
            {t('analytics.logLocal')}
          </button>
          <button type="button" onClick={() => void onExport('csv')} className={secondaryBtn}>
            <Download aria-hidden="true" className="w-3.5 h-3.5" /> {t('analytics.exportCsv')}
          </button>
          <button type="button" onClick={() => void onExport('json')} className={secondaryBtn} aria-label={t('analytics.exportJson')}>
            <Download aria-hidden="true" className="w-3.5 h-3.5" /> JSON
          </button>
        </div>
      </div>

      {/* Optional Manual Local Usage Entry Drawer (always labeled Local Tracked / Estimated) */}
      {manualOpen && (
        <form id="manual-entry" onSubmit={handleSaveManual} className={`rounded-2xl border p-4 space-y-3 ${cardBg}`}>
          <div>
            <h2 className="text-sm font-semibold">{t('analytics.manual.title')}</h2>
            <p className={`text-xs ${mutedText}`}>{t('analytics.manual.body')}</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label htmlFor="manual-provider" className={`block text-[11px] mb-1 ${mutedText}`}>
                {t('chat.provider')}
              </label>
              <select
                id="manual-provider"
                value={manualProvider}
                onChange={(e) => setManualProvider(e.target.value as ProviderId)}
                className={`w-full rounded-xl border px-3 py-1.5 text-xs ${inputBg}`}
              >
                {PROVIDERS.map((id) => (
                  <option key={id} value={id}>
                    {t(`provider.${id}.full`)}
                  </option>
                ))}
              </select>
            </div>
            {(
              [
                ['manual-requests', 'analytics.manual.requests', manualRequests, setManualRequests],
                ['manual-input', 'analytics.manual.input', manualInputTokens, setManualInputTokens],
                ['manual-output', 'analytics.manual.output', manualOutputTokens, setManualOutputTokens],
              ] as const
            ).map(([id, key, value, setter]) => (
              <div key={id}>
                <label htmlFor={id} className={`block text-[11px] mb-1 ${mutedText}`}>
                  {t(key)}
                </label>
                <input
                  id={id}
                  type="number"
                  min={0}
                  value={value}
                  onChange={(e) => setter(e.target.value)}
                  className={`w-full rounded-xl border px-3 py-1.5 text-xs ${inputBg}`}
                />
              </div>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setManualOpen(false)} className="px-3 py-1.5 rounded-xl text-xs text-slate-400 hover:text-slate-200">
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              disabled={savingManual}
              className="px-4 py-1.5 rounded-xl text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950"
            >
              {savingManual ? t('analytics.manual.saving') : t('analytics.manual.save')}
            </button>
          </div>
        </form>
      )}

      {/* DAILY USAGE VIEW */}
      {subView === 'daily' && (
        <div role="tabpanel" className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {PROVIDERS.map((id) => {
            const p = snapshot.providers[id];
            const reset = formatLocalResetTime(p.daily.nextResetAt, t, locale);
            const tile = `rounded-xl p-2.5 ${isDark ? 'bg-slate-950/60' : 'bg-slate-50'}`;
            return (
              <div key={id} className={`rounded-2xl border p-4 space-y-3 ${cardBg}`}>
                <div className="flex items-center justify-between">
                  <h2 className="font-semibold text-sm">{p.displayName}</h2>
                  <ProvenanceBadge provenance={p.daily.provenance} note={p.daily.provenanceNote} />
                </div>
                <dl className="grid grid-cols-2 gap-2 text-xs">
                  <div className={tile}>
                    <dt className={`text-[10px] ${mutedText}`}>{t('analytics.daily.consumed')}</dt>
                    <dd className="text-lg font-bold mt-0.5">{p.daily.used !== null ? fmt(p.daily.used) : '—'}</dd>
                  </div>
                  <div className={tile}>
                    <dt className={`text-[10px] ${mutedText}`}>{t('analytics.daily.remaining')}</dt>
                    <dd className="text-lg font-bold mt-0.5">{p.daily.remaining !== null ? fmt(p.daily.remaining) : '—'}</dd>
                  </div>
                  <div className={tile}>
                    <dt className={`text-[10px] ${mutedText}`}>{t('analytics.daily.limit')}</dt>
                    <dd className="font-semibold mt-0.5">
                      {p.daily.limit !== null ? `${fmt(p.daily.limit)} ${t(`unit.${p.quotaUnit}`)}` : t('analytics.daily.notSet')}
                    </dd>
                  </div>
                  <div className={tile}>
                    <dt className={`text-[10px] ${mutedText}`}>{t('analytics.daily.percent')}</dt>
                    <dd className="font-semibold mt-0.5">{p.daily.percentage !== null ? `${p.daily.percentage}%` : '—'}</dd>
                  </div>
                </dl>
                <div className={`text-[11px] flex items-center gap-1.5 ${mutedText}`}>
                  <Clock aria-hidden="true" className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                  <span>
                    {t('analytics.daily.renews', { time: reset.formatted, countdown: reset.countdown })} · {p.daily.resetScheduleLabel}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* WEEKLY REPORT VIEW */}
      {subView === 'weekly' && (
        <div role="tabpanel" className="space-y-4">
          {weekly.isIncomplete && (
            <div
              role="note"
              className={`rounded-2xl border px-4 py-3 text-xs flex items-center justify-between gap-2 ${
                isDark ? 'bg-amber-950/30 border-amber-500/35 text-amber-200' : 'bg-amber-50 border-amber-300 text-amber-900'
              }`}
            >
              <span>
                <strong>{t('analytics.weekly.incomplete')}</strong>{' '}
                {t('analytics.weekly.incompleteNote', { days: weekly.daysWithData, expected: weekly.expectedDays })}
              </span>
              <span className="shrink-0 font-semibold">
                {t('analytics.weekly.daysOf', { days: weekly.daysWithData, expected: weekly.expectedDays })}
              </span>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className={`rounded-2xl border p-4 ${cardBg}`}>
              <div className={`text-xs ${mutedText} flex items-center gap-1.5`}>
                <Calendar aria-hidden="true" className="w-3.5 h-3.5 text-cyan-400" /> {t('analytics.weekly.total')}
              </div>
              <div className="text-2xl font-bold mt-1.5">
                {fmt(weekly.totalRequests)} <span className="text-xs font-normal text-slate-400">{t('overview.kpi.reqs')}</span>
              </div>
              <div className={`text-[11px] mt-1 ${mutedText}`}>{t('analytics.weekly.totalTokens', { tokens: fmt(weekly.totalTokens) })}</div>
            </div>

            <div className={`rounded-2xl border p-4 ${cardBg}`}>
              <div className={`text-xs ${mutedText} flex items-center gap-1.5`}>
                <TrendingUp aria-hidden="true" className="w-3.5 h-3.5 text-emerald-400" /> {t('analytics.weekly.trend')}
              </div>
              <div className="text-2xl font-bold mt-1.5">
                {weekly.trendPercentage !== null
                  ? `${weekly.trendPercentage > 0 ? '+' : ''}${weekly.trendPercentage}%`
                  : t('analytics.weekly.baseline')}
              </div>
              <div className={`text-[11px] mt-1 ${mutedText}`}>
                {t('analytics.weekly.vsPrevious', { requests: fmt(weekly.previousWeekRequests) })}
              </div>
            </div>

            <div className={`rounded-2xl border p-4 ${cardBg}`}>
              <div className={`text-xs ${mutedText} flex items-center gap-1.5`}>
                <Award aria-hidden="true" className="w-3.5 h-3.5 text-amber-400" /> {t('analytics.weekly.highest')}
              </div>
              <div className="text-lg font-bold mt-1.5 truncate">
                {weekly.highestUsageDay ? weekly.highestUsageDay.label : t('analytics.weekly.noActivity')}
              </div>
              <div className={`text-[11px] mt-1 ${mutedText}`}>
                {weekly.highestUsageDay
                  ? t('analytics.weekly.highestDetail', {
                      requests: fmt(weekly.highestUsageDay.requests),
                      tokens: fmt(weekly.highestUsageDay.tokens),
                    })
                  : '—'}
              </div>
            </div>

            <div className={`rounded-2xl border p-4 ${cardBg}`}>
              <div className={`text-xs ${mutedText}`}>{t('analytics.weekly.average')}</div>
              <div className="text-2xl font-bold mt-1.5">
                {weekly.averageDailyRequests !== null ? (
                  <>
                    {weekly.averageDailyRequests.toLocaleString(locale)}{' '}
                    <span className="text-xs font-normal text-slate-400">{t('analytics.weekly.perDay')}</span>
                  </>
                ) : (
                  <span className="text-base font-semibold text-slate-400">{t('analytics.weekly.incompleteData')}</span>
                )}
              </div>
              <div className={`text-[11px] mt-1 ${mutedText}`}>
                {weekly.averageDailyTokens !== null
                  ? t('analytics.weekly.avgTokens', { tokens: fmt(weekly.averageDailyTokens), days: weekly.daysWithData })
                  : t('analytics.weekly.noDays')}
              </div>
            </div>
          </div>

          <div className={`rounded-2xl border p-4 ${cardBg}`}>
            <h2 className="text-sm font-semibold mb-3">{t('analytics.weekly.chartTitle')}</h2>
            <div className="h-64 w-full" role="img" aria-label={summarizeSeries(t('analytics.weekly.chartTitle'), weekly.dailyBreakdown, providerSeries, t, locale)}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={weekly.dailyBreakdown}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94a3b8' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} allowDecimals={false} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  {PROVIDERS.map((id, i) => (
                    <Bar
                      key={id}
                      dataKey={id}
                      name={t(`provider.${id}`)}
                      stackId="a"
                      fill={getProviderManifest(id).chartColor}
                      radius={i === PROVIDERS.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0]}
                    />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className={`rounded-2xl border p-4 ${cardBg}`}>
            <h2 className="text-sm font-semibold mb-3">{t('analytics.weekly.tableTitle')}</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <caption className="sr-only">{t('analytics.weekly.tableTitle')}</caption>
                <thead>
                  <tr className={`border-b border-slate-700/40 text-left ${mutedText}`}>
                    <th scope="col" className="py-2">{t('chat.provider')}</th>
                    <th scope="col" className="py-2">{t('overview.requests')}</th>
                    <th scope="col" className="py-2">{t('analytics.weekly.tokens')}</th>
                    <th scope="col" className="py-2" title={t('analytics.weekly.costHint')}>
                      {t('analytics.weekly.cost')}
                    </th>
                    <th scope="col" className="py-2">{t('analytics.weekly.share')}</th>
                    <th scope="col" className="py-2">{t('analytics.weekly.provenance')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-700/25">
                  {weekly.providerBreakdown.map((row) => (
                    <tr key={row.providerId}>
                      <th scope="row" className="py-2.5 font-semibold text-left">{row.name}</th>
                      <td className="py-2.5">{fmt(row.requests)}</td>
                      <td className="py-2.5">{fmt(row.tokens)}</td>
                      <td className="py-2.5">
                        {formatUsd(row.costUsd)}
                        {snapshot.providers[row.providerId].unpricedTokensThisWeek > 0 && (
                          <span
                            className="ml-1 text-[10px] text-amber-400"
                            title={t('analytics.weekly.unpricedHint', { tokens: fmt(snapshot.providers[row.providerId].unpricedTokensThisWeek) })}
                          >
                            {t('analytics.weekly.plusUnknown')}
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
            <p className={`text-[11px] mt-2 ${mutedText}`}>{t('analytics.weekly.costFootnote', { date: snapshot.pricing.asOf })}</p>
          </div>
        </div>
      )}

      {/* MONTHLY ROLL-UP & BUDGETS (N-03) */}
      {subView === 'monthly' && (
        <div role="tabpanel" className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div className={`rounded-2xl border p-4 ${cardBg}`}>
              <div className={`text-xs ${mutedText} flex items-center gap-1.5`}>
                <Calendar aria-hidden="true" className="w-3.5 h-3.5 text-cyan-400" /> {monthLabel}
              </div>
              <div className="text-2xl font-bold mt-1.5">
                {fmt(snapshot.monthly.totalRequests)} <span className="text-xs font-normal text-slate-400">{t('overview.kpi.reqs')}</span>
              </div>
              <div className={`text-[11px] mt-1 ${mutedText}`}>
                {t('analytics.monthly.dayOf', {
                  day: snapshot.monthly.daysElapsed,
                  days: snapshot.monthly.daysInMonth,
                  tokens: fmt(snapshot.monthly.totalTokens),
                })}
              </div>
            </div>
            <div className={`rounded-2xl border p-4 ${cardBg}`}>
              <div className={`text-xs ${mutedText} flex items-center gap-1.5`}>
                <Wallet aria-hidden="true" className="w-3.5 h-3.5 text-emerald-400" /> {t('analytics.monthly.spend')}
              </div>
              <div className="text-2xl font-bold mt-1.5">{formatUsd(snapshot.monthly.totalEstimatedCostUsd)}</div>
              <div className={`text-[11px] mt-1 ${mutedText}`}>
                {snapshot.monthly.totalUnpricedTokens > 0
                  ? t('analytics.monthly.excludes', { tokens: fmt(snapshot.monthly.totalUnpricedTokens) })
                  : t('analytics.monthly.pricingAsOf', { date: snapshot.pricing.asOf })}
              </div>
            </div>
            <div className={`rounded-2xl border p-4 ${cardBg}`}>
              <div className={`text-xs ${mutedText}`}>{t('analytics.monthly.budgets')}</div>
              <div className="text-sm font-semibold mt-1.5">
                {overBudget > 0 ? t('analytics.monthly.overBudget', { count: overBudget }) : t('analytics.monthly.withinBudget')}
              </div>
              <div className={`text-[11px] mt-1 ${mutedText}`}>{t('analytics.monthly.setIn')}</div>
            </div>
          </div>

          <div className={`rounded-2xl border p-4 ${cardBg}`}>
            <h2 className="text-sm font-semibold mb-3">{t('analytics.monthly.providerBudgets')}</h2>
            <div className="space-y-4">
              {PROVIDERS.map((id) => {
                const m = snapshot.monthly.providers[id];
                const bars: Array<{ key: string; label: string; pct: number | null; detail: string }> = [
                  {
                    key: 'spend',
                    label: t('analytics.monthly.spendLabel'),
                    pct: m.usdPercentage,
                    detail:
                      m.budgetUsd !== null
                        ? t('analytics.monthly.of', { value: formatUsd(m.estimatedCostUsd), budget: formatUsd(m.budgetUsd) })
                        : t('analytics.monthly.noBudget', { value: formatUsd(m.estimatedCostUsd) }),
                  },
                  {
                    key: 'tokens',
                    label: t('analytics.weekly.tokens'),
                    pct: m.tokensPercentage,
                    detail:
                      m.budgetTokens !== null
                        ? t('analytics.monthly.of', { value: fmt(m.tokens), budget: fmt(m.budgetTokens) })
                        : t('analytics.monthly.noBudget', { value: fmt(m.tokens) }),
                  },
                ];
                return (
                  <div key={id} className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-semibold">{m.name}</h3>
                        {m.capReached && (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-rose-500/15 text-rose-300 border border-rose-500/30">
                            {t('analytics.monthly.reached')}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <ProvenanceBadge provenance={m.tokensProvenance} note={t('analytics.monthly.tokenSource')} />
                        <ProvenanceBadge provenance={m.costProvenance} note={t('analytics.monthly.costSource')} />
                      </div>
                    </div>
                    {bars.map((b) => (
                      <div key={b.key} className="text-xs">
                        <div className={`flex justify-between mb-1 ${mutedText}`}>
                          <span>{b.label}</span>
                          <span>
                            {b.detail}
                            {b.pct !== null ? ` (${b.pct}%)` : ''}
                          </span>
                        </div>
                        <div
                          role="progressbar"
                          aria-label={`${m.name} ${b.label}`}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={b.pct === null ? undefined : Math.min(100, b.pct)}
                          aria-valuetext={b.detail}
                          className={`h-2 rounded-full overflow-hidden ${isDark ? 'bg-slate-800' : 'bg-slate-200'}`}
                        >
                          <div
                            className={`h-full rounded-full ${
                              b.pct === null ? 'bg-slate-500/40' : b.pct >= 100 ? 'bg-rose-500' : b.pct >= 75 ? 'bg-amber-400' : 'bg-emerald-400'
                            }`}
                            style={{ width: `${b.pct === null ? 0 : Math.min(100, b.pct)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                    {m.unpricedTokens > 0 && (
                      <p className="text-[11px] text-amber-400">{t('analytics.monthly.unpriced', { tokens: fmt(m.unpricedTokens) })}</p>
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
        <div role="tabpanel" className={`rounded-2xl border p-4 ${cardBg}`}>
          <h2 className="text-sm font-semibold mb-1">{t('analytics.history.title')}</h2>
          <p className={`text-xs mb-4 ${mutedText}`}>{t('analytics.history.subtitle', { tz: snapshot.localTimezone })}</p>
          <div className="h-72 w-full" role="img" aria-label={summarizeSeries(t('analytics.history.title'), snapshot.dailyHistory, providerSeries, t, locale)}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={snapshot.dailyHistory}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#94a3b8' }} />
                <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} allowDecimals={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                {PROVIDERS.map((id, i) => (
                  <Bar
                    key={id}
                    dataKey={id}
                    name={t(`provider.${id}`)}
                    stackId="h"
                    fill={getProviderManifest(id).chartColor}
                    radius={i === PROVIDERS.length - 1 ? [4, 4, 0, 0] : undefined}
                  />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </div>
  );
};
