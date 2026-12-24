import React, { useMemo, useState } from 'react';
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
import { formatNumber, formatUsd, ProvenanceBadge } from './SharedBadges';

/**
 * N-05: the Genie presents an animated weekly recap (top provider, trend, busiest and
 * quietest day) that can be exported as HTML or PDF.
 */
export const DigestModal: React.FC<{
  snapshot: DashboardSnapshot;
  isDark: boolean;
  onClose: () => void;
}> = ({ snapshot, isDark, onClose }) => {
  const digest = useMemo(() => buildWeeklyDigest(snapshot), [snapshot]);
  const [exporting, setExporting] = useState<'html' | 'pdf' | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const muted = isDark ? 'text-slate-400' : 'text-slate-500';
  const tile = isDark ? 'bg-slate-950/60 border-slate-700/60' : 'bg-slate-50 border-slate-200';

  const handleExport = async (format: 'html' | 'pdf') => {
    setExporting(format);
    setFeedback(null);
    try {
      const res = await window.genieAPI.exportWeeklyDigest(format);
      if (res.success) setFeedback(`Saved to ${res.filePath}`);
      else if (res.error) setFeedback(res.error);
    } finally {
      setExporting(null);
    }
  };

  const trendUp = (digest.trendPercentage ?? 0) > 0;
  const tiles: Array<{ icon: React.ComponentType<{ className?: string }>; title: string; value: string; sub: string }> = [
    {
      icon: Sparkles,
      title: 'Total requests',
      value: formatNumber(digest.totals.requests),
      sub: `${formatNumber(digest.totals.tokens)} tokens`,
    },
    {
      icon: trendUp ? TrendingUp : TrendingDown,
      title: 'Trend',
      value:
        digest.trendPercentage === null
          ? '—'
          : `${digest.trendPercentage > 0 ? '+' : ''}${digest.trendPercentage}%`,
      sub:
        digest.trendPercentage === null
          ? 'No previous week to compare'
          : `vs ${formatNumber(digest.previousWeekRequests)} requests last week`,
    },
    {
      icon: Award,
      title: 'Top provider',
      value: digest.topProvider ? digest.topProvider.name : 'No activity',
      sub: digest.topProvider ? `${digest.topProvider.sharePercentage}% of activity` : '—',
    },
    {
      icon: CalendarDays,
      title: 'Busiest day',
      value: digest.busiestDay ? digest.busiestDay.label : 'No activity',
      sub: digest.busiestDay
        ? `${formatNumber(digest.busiestDay.requests)} reqs · ${formatNumber(digest.busiestDay.tokens)} tok`
        : '—',
    },
    {
      icon: Moon,
      title: 'Quietest day',
      value: digest.quietestDay ? digest.quietestDay.label : '—',
      sub: digest.quietestDay
        ? `${formatNumber(digest.quietestDay.requests)} reqs · ${formatNumber(digest.quietestDay.tokens)} tok`
        : 'Needs 2+ days with data',
    },
    {
      icon: Coins,
      title: 'Estimated spend',
      value: formatUsd(digest.totals.estimatedCostUsd),
      sub:
        digest.unpricedTokens > 0
          ? `Excludes ${formatNumber(digest.unpricedTokens)} tokens with unknown pricing`
          : 'Local estimate, not your bill',
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Weekly digest"
    >
      <motion.div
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
            aria-label="Close weekly digest"
            className="absolute top-4 right-4 p-1.5 rounded-xl text-slate-400 hover:bg-slate-800/50 hover:text-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
          <motion.div
            initial={{ rotate: -12, scale: 0.6 }}
            animate={{ rotate: 0, scale: 1 }}
            transition={{ type: 'spring', stiffness: 260, damping: 14 }}
            className="w-11 h-11 rounded-2xl bg-gradient-to-br from-cyan-400 via-blue-500 to-purple-600 flex items-center justify-center shadow-lg mb-2"
          >
            <Sparkles className="w-5 h-5 text-white" />
          </motion.div>
          <h2 className="text-base font-bold">Genie Presents: Your Weekly Recap</h2>
          <p className={`text-xs mt-0.5 ${muted}`}>
            {new Date(digest.weekStartIso).toLocaleDateString()} – {new Date(digest.weekEndIso).toLocaleDateString()} ·{' '}
            {digest.timezone}
          </p>
          <motion.p
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.15 }}
            className="text-sm mt-3"
          >
            {digest.headline}
          </motion.p>
        </div>

        <div className="px-6 py-5 space-y-4 max-h-[60vh] overflow-y-auto">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {tiles.map((t, i) => {
              const Icon = t.icon;
              return (
                <motion.div
                  key={t.title}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.2 + i * 0.08 }}
                  className={`rounded-2xl border p-3 ${tile}`}
                >
                  <div className={`flex items-center gap-1.5 text-[10px] uppercase tracking-wide ${muted}`}>
                    <Icon className="w-3.5 h-3.5 text-cyan-400" /> {t.title}
                  </div>
                  <div className="text-sm font-bold mt-1 truncate" title={t.value}>
                    {t.value}
                  </div>
                  <div className={`text-[11px] mt-0.5 ${muted}`}>{t.sub}</div>
                </motion.div>
              );
            })}
          </div>

          <div className={`rounded-2xl border overflow-hidden ${tile}`}>
            <table className="w-full text-xs">
              <thead className={muted}>
                <tr className="text-left">
                  <th className="px-3 py-2 font-medium">Provider</th>
                  <th className="px-3 py-2 font-medium">Requests</th>
                  <th className="px-3 py-2 font-medium">Tokens</th>
                  <th className="px-3 py-2 font-medium">Share</th>
                  <th className="px-3 py-2 font-medium">Source</th>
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
            <p className="text-[11px] text-amber-400">{digest.completenessNote}</p>
          )}
          {feedback && <p className={`text-[11px] ${muted}`}>{feedback}</p>}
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
              <Download className="w-3.5 h-3.5" />
              {exporting === fmt ? 'Exporting…' : `Export ${fmt.toUpperCase()}`}
            </button>
          ))}
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-cyan-500 text-slate-950 hover:bg-cyan-400"
          >
            Done
          </button>
        </div>
      </motion.div>
    </div>
  );
};
