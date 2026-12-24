import React, { createContext, useContext, useRef } from 'react';
import { motion } from 'framer-motion';
import { Ban, Calculator, HelpCircle, ShieldCheck, X } from 'lucide-react';
import type { DataProvenance } from '@shared/types';
import type { MessageKey } from '@shared/i18n';
import { useI18n } from '@renderer/shared/i18n';
import { useDialogFocus } from '@renderer/shared/accessibility';

/**
 * R-13: data honesty legend. Explains what each provenance badge means and why some numbers
 * are missing. Opened from any badge or "Why?" link via ProvenanceExplainContext, and shown
 * once per badge type as a first-time explainer.
 */

export const PROVENANCE_EXPLAINERS: Record<
  DataProvenance,
  { bodyKeys: MessageKey[]; icon: React.ComponentType<{ className?: string }>; tone: string }
> = {
  verified_provider: {
    bodyKeys: ['provenance.verified_provider.body1', 'provenance.verified_provider.body2'],
    icon: ShieldCheck,
    tone: 'text-emerald-400',
  },
  local_estimated: {
    bodyKeys: ['provenance.local_estimated.body1', 'provenance.local_estimated.body2', 'provenance.local_estimated.body3'],
    icon: Calculator,
    tone: 'text-amber-400',
  },
  unavailable: {
    bodyKeys: ['provenance.unavailable.body1', 'provenance.unavailable.body2', 'provenance.unavailable.body3'],
    icon: Ban,
    tone: 'text-slate-400',
  },
};

const ORDER: DataProvenance[] = ['verified_provider', 'local_estimated', 'unavailable'];

export const ProvenanceExplainContext = createContext<((p?: DataProvenance) => void) | null>(null);

export function useProvenanceExplainer(): ((p?: DataProvenance) => void) | null {
  return useContext(ProvenanceExplainContext);
}

/** Small inline "Why?" link used next to every unavailable state. */
export const WhyLink: React.FC<{ provenance?: DataProvenance; className?: string }> = ({
  provenance = 'unavailable',
  className = '',
}) => {
  const explain = useProvenanceExplainer();
  const { t } = useI18n();
  if (!explain) return null;
  return (
    <button
      type="button"
      aria-label={t('provenance.whyLabel')}
      onClick={() => explain(provenance)}
      className={`inline-flex items-center gap-0.5 text-[11px] font-medium text-cyan-400 hover:text-cyan-300 underline-offset-2 hover:underline ${className}`}
    >
      <HelpCircle aria-hidden="true" className="w-3 h-3" /> {t('provenance.why')}
    </button>
  );
};

export const ProvenanceLegendModal: React.FC<{
  focus: DataProvenance | null;
  isDark: boolean;
  onClose: () => void;
}> = ({ focus, isDark, onClose }) => {
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement | null>(null);
  useDialogFocus(ref, onClose);
  return (
  <div
    className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4"
    onClick={onClose}
  >
    <motion.div
      ref={ref}
      role="dialog"
      aria-modal="true"
      aria-labelledby="provenance-legend-title"
      tabIndex={-1}
      initial={{ opacity: 0, scale: 0.95, y: 10 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.97 }}
      transition={{ duration: 0.16 }}
      onClick={(e) => e.stopPropagation()}
      className={`w-full max-w-lg rounded-3xl border shadow-2xl overflow-hidden ${
        isDark ? 'bg-slate-900 border-slate-700 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
      }`}
    >
      <div className="flex items-start justify-between px-6 pt-5 pb-3">
        <div>
          <h2 id="provenance-legend-title" className="text-base font-bold">{t('provenance.legendTitle')}</h2>
          <p className={`text-xs mt-1 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>{t('provenance.legendBody')}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('common.close')}
          className="p-1.5 rounded-xl text-slate-400 hover:bg-slate-800/40 hover:text-slate-100"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="px-6 pb-6 space-y-3 max-h-[60vh] overflow-y-auto">
        {ORDER.map((p) => {
          const info = PROVENANCE_EXPLAINERS[p];
          const Icon = info.icon;
          const focused = focus === p;
          return (
            <div
              key={p}
              className={`rounded-2xl border p-3.5 ${
                focused
                  ? 'border-cyan-400/60 bg-cyan-500/10'
                  : isDark
                    ? 'border-slate-700/70 bg-slate-950/40'
                    : 'border-slate-200 bg-slate-50'
              }`}
            >
              <div className={`flex items-center gap-2 text-sm font-semibold ${info.tone}`}>
                <Icon aria-hidden="true" className="w-4 h-4" /> {t(`provenance.${p}.title` as MessageKey)}
              </div>
              <ul className={`mt-1.5 space-y-1 text-xs leading-relaxed ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                {info.bodyKeys.map((key) => (
                  <li key={key}>{t(key)}</li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </motion.div>
  </div>
  );
};

/** First-time explainer: shown for badge types the user hasn't seen explained yet. */
export const FirstTimeProvenanceCallout: React.FC<{
  unseen: DataProvenance[];
  isDark: boolean;
  onDismiss: (seen: DataProvenance[]) => void;
  onOpenLegend: () => void;
}> = ({ unseen, isDark, onDismiss, onOpenLegend }) => {
  const { t } = useI18n();
  if (unseen.length === 0) return null;
  return (
    <div
      role="note"
      className={`rounded-2xl border px-4 py-3 text-xs ${
        isDark ? 'border-indigo-500/40 bg-indigo-950/35 text-indigo-100' : 'border-indigo-200 bg-indigo-50 text-indigo-900'
      }`}
    >
      <div className="font-semibold mb-1.5">{t('provenance.newHere')}</div>
      <ul className="space-y-1">
        {unseen.map((p) => {
          const info = PROVENANCE_EXPLAINERS[p];
          const Icon = info.icon;
          return (
            <li key={p} className="flex items-start gap-2">
              <Icon aria-hidden="true" className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${info.tone}`} />
              <span>
                <strong>{t(`provenance.${p}.title` as MessageKey)}:</strong> {t(`provenance.${p}.short` as MessageKey)}
              </span>
            </li>
          );
        })}
      </ul>
      <div className="mt-2.5 flex items-center gap-3">
        <button
          type="button"
          onClick={() => onDismiss(unseen)}
          className="px-3 py-1 rounded-lg bg-indigo-500 text-white font-semibold hover:bg-indigo-400"
        >
          {t('provenance.gotIt')}
        </button>
        <button type="button" onClick={onOpenLegend} className="font-medium text-cyan-400 hover:text-cyan-300">
          {t('provenance.learnMore')}
        </button>
      </div>
    </div>
  );
};

/** Provenance types visible in the current snapshot (used to decide which explainers to show). */
export function collectVisibleProvenances(snapshot: {
  providers: Record<string, { daily: { provenance: DataProvenance }; weekly: { provenance: DataProvenance } }>;
}): DataProvenance[] {
  const set = new Set<DataProvenance>();
  for (const p of Object.values(snapshot.providers)) {
    set.add(p.daily.provenance);
    set.add(p.weekly.provenance);
  }
  return ORDER.filter((p) => set.has(p));
}
