import React, { useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Award,
  CalendarDays,
  Coins,
  Download,
  Moon,
  Sparkles,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import type { DashboardSnapshot } from '@shared/types';
import { buildWeeklyDigest } from '@shared/digest';
import { formatNumber as formatNumberBase, formatUsd, ProvenanceBadge } from './SharedBadges';
import { useI18n } from '@renderer/shared/i18n';
import { useDialogFocus } from '@renderer/shared/accessibility';

/**
 * N-05: the Genie presents an animated weekly recap (top provider, trend, busiest and
 * quietest day) that can be exported as HTML or PDF.
 */
export const DigestModal: React.FC<{
  snapshot: DashboardSnapshot;
  isDark: boolean;
  onClose: () => void;
}> = ({ snapshot, isDark, onClose }) => {
  const { t, locale } = useI18n();
  const formatNumber = (n: number | null | undefined) => formatNumberBase(n, locale);
  const ref = useRef<HTMLDivElement | null>(null);
  useDialogFocus(ref, onClose);
  const digest = useMemo(() => buildWeeklyDigest(snapshot), [snapshot]);
  // N-12: the headline is composed here so it follows the UI language.
  const headline = (() => {
    if (digest.totals.requests === 0 && !digest.busiestDay) return t('digest.headline.none');
    const trend =
      digest.trendPercentage === null
        ? ''
        : digest.trendPercentage === 0
          ? t('digest.headline.same')
          : digest.trendPercentage > 0
            ? t('digest.headline.up', { percent: Math.abs(digest.trendPercentage) })
            : t('digest.headline.down', { percent: Math.abs(digest.trendPercentage) });
    const lead = digest.topProvider
      ? t('digest.headline.lead', { provider: digest.topProvider.name, percent: digest.topProvider.sharePercentage })
      : '';
    return t('digest.headline.main', { requests: formatNumber(digest.totals.requests), trend, lead });
  })();
  const [exporting, setExporting] = useState<'html' | 'pdf' | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const muted = isDark ? 'text-slate-400' : 'text-slate-500';
  const tile = isDark ? 'bg-slate-950/60 border-slate-700/60' : 'bg-slate-50 border-slate-200';

  const handleExport = async (format: 'html' | 'pdf') => {
    setExporting(format);
    setFeedback(null);
    try {
      const res = await window.genieAPI.exportWeeklyDigest(format);
      if (res.success) setFeedback(t('chat.exported', { path: res.filePath ?? '' }));
      else if (res.error) setFeedback(res.error);
    } finally {
      setExporting(null);
    }
  };

  const trendUp = (digest.trendPercentage ?? 0) > 0;
  const tiles: Array<{ icon: React.ComponentType<{ className?: string }>; title: string; value: string; sub: string }> = [
    {
      icon: Sparkles,
      title: t('digest.tile.total'),
      value: formatNumber(digest.totals.requests),
      sub: t('digest.tile.tokens', { tokens: formatNumber(digest.totals.tokens) }),
    },
    {
      icon: trendUp ? TrendingUp : TrendingDown,
      title: t('digest.tile.trend'),
      value:
        digest.trendPercentage === null
          ? '—'
          : `${digest.trendPercentage > 0 ? '+' : ''}${digest.trendPercentage}%`,
      sub:
        digest.trendPercentage === null
          ? t('digest.tile.noPrevious')
          : t('digest.tile.vsLast', { requests: formatNumber(digest.previousWeekRequests) }),
    },
    {
      icon: Award,
      title: t('digest.tile.top'),
      value: digest.topProvider ? digest.topProvider.name : t('digest.tile.noActivity'),
      sub: digest.topProvider ? t('digest.tile.share', { percent: digest.topProvider.sharePercentage }) : '—',
    },
    {
      icon: CalendarDays,
      title: t('digest.tile.busiest'),
      value: digest.busiestDay ? digest.busiestDay.label : t('digest.tile.noActivity'),
      sub: digest.busiestDay
        ? t('analytics.weekly.highestDetail', { requests: formatNumber(digest.busiestDay.requests), tokens: formatNumber(digest.busiestDay.tokens) })
        : '—',
    },
    {
      icon: Moon,
      title: t('digest.tile.quietest'),
      value: digest.quietestDay ? digest.quietestDay.label : '—',
      sub: digest.quietestDay
        ? t('analytics.weekly.highestDetail', { requests: formatNumber(digest.quietestDay.requests), tokens: formatNumber(digest.quietestDay.tokens) })
        : t('digest.tile.needsDays'),
    },
    {
      icon: Coins,
      title: t('digest.tile.spend'),
      value: formatUsd(digest.totals.estimatedCostUsd),
      sub:
        digest.unpricedTokens > 0
          ? t('analytics.monthly.excludes', { tokens: formatNumber(digest.unpricedTokens) })
          : t('digest.tile.notBill'),
    },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4">
      <motion.div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="digest-title"
        tabIndex={-1}
        initial={{ opacity: 0, scale: 0.92, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96 }}
        transition={{ duration: 0.22 }}
        className={`w-full max-w-2xl rounded-3xl border shadow-2xl overflow-hidden ${
          isDark ? 'bg-slate-900 border-cyan-500/35 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        <div className="relative px-6 pt-6 pb-4 bg-gradient-to-br from-cyan-500/20 via-indigo-500/20 to-purple-600/20 border-b border-cyan-500/20">
          <button
            type="button"
            onClick={onClose}
            aria-label={t('digest.close')}
            className="absolute top-4 right-4 p-1.5 rounded-xl text-slate-400 hover:bg-slate-800/50 hover:text-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
          <motion.div
            initial={{ rotate: -12, scale: 0.6 }}
            animate={{ rotate: 0, scale: 1 }}
            transition={{ type: 'spring', stiffness: 260, damping: 14 }}
            aria-hidden="true"
            className="w-11 h-11 rounded-2xl bg-gradient-to-br from-cyan-400 via-blue-500 to-purple-600 flex items-center justify-center shadow-lg mb-2"
          >
            <Sparkles className="w-5 h-5 text-white" />
          </motion.div>
          <h2 id="digest-title" className="text-base font-bold">{t('digest.title')}</h2>
          <p className={`text-xs mt-0.5 ${muted}`}>
            {new Date(digest.weekStartIso).toLocaleDateString(locale)} – {new Date(digest.weekEndIso).toLocaleDateString(locale)} ·{' '}
            {digest.timezone}
          </p>
          <motion.p
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.15 }}
            className="text-sm mt-3"
          >
            {headline}
          </motion.p>
        </div>

        <div className="px-6 py-5 space-y-4 max-h-[60vh] overflow-y-auto">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {tiles.map((tileInfo, i) => {
              const Icon = tileInfo.icon;
              return (
                <motion.div
                  key={tileInfo.title}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.2 + i * 0.08 }}
                  className={`rounded-2xl border p-3 ${tile}`}
                >
                  <div className={`flex items-center gap-1.5 text-[10px] uppercase tracking-wide ${muted}`}>
                    <Icon aria-hidden="true" className="w-3.5 h-3.5 text-cyan-400" /> {tileInfo.title}
                  </div>
                  <div className="text-sm font-bold mt-1 truncate" title={tileInfo.value}>
                    {tileInfo.value}
                  </div>
                  <div className={`text-[11px] mt-0.5 ${muted}`}>{tileInfo.sub}</div>
                </motion.div>
              );
            })}
          </div>

          <div className={`rounded-2xl border overflow-hidden ${tile}`}>
            <table className="w-full text-xs">
              <thead className={muted}>
                <tr className="text-left">
                  <th scope="col" className="px-3 py-2 font-medium">{t('chat.provider')}</th>
                  <th scope="col" className="px-3 py-2 font-medium">{t('overview.requests')}</th>
                  <th scope="col" className="px-3 py-2 font-medium">{t('analytics.weekly.tokens')}</th>
                  <th scope="col" className="px-3 py-2 font-medium">{t('analytics.weekly.share')}</th>
                  <th scope="col" className="px-3 py-2 font-medium">{t('digest.source')}</th>
                </tr>
              </thead>
              <tbody>
                {digest.providers.map((p) => (
                  <tr key={p.providerId} className="border-t border-slate-700/25">
                    <td className="px-3 py-2 font-semibold">{p.name}</td>
                    <td className="px-3 py-2">{formatNumber(p.requests)}</td>
                    <td className="px-3 py-2">{formatNumber(p.tokens)}</td>
                    <td className="px-3 py-2">{p.sharePercentage}%</td>
                    <td className="px-3 py-2">
                      <ProvenanceBadge provenance={p.provenance} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {digest.isIncomplete && (
            <p className="text-[11px] text-amber-400">
              {t('analytics.weekly.incompleteNote', { days: digest.daysWithData, expected: digest.expectedDays })}
            </p>
          )}
          {feedback && (
            <p role="status" className={`text-[11px] ${muted}`}>
              {feedback}
            </p>
          )}
        </div>

        <div className={`px-6 py-4 border-t flex items-center justify-end gap-2 ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
          {(['html', 'pdf'] as const).map((fmt) => (
            <button
              key={fmt}
              type="button"
              disabled={exporting !== null}
              onClick={() => void handleExport(fmt)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition disabled:opacity-50 ${
                isDark ? 'border-slate-700 hover:bg-slate-800' : 'border-slate-300 hover:bg-slate-100'
              }`}
            >
              <Download aria-hidden="true" className="w-3.5 h-3.5" />
              {exporting === fmt ? t('digest.exporting') : t('digest.export', { format: fmt.toUpperCase() })}
            </button>
          ))}
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-cyan-500 text-slate-950 hover:bg-cyan-400"
          >
            {t('common.done')}
          </button>
        </div>
      </motion.div>
    </div>
  );
};
