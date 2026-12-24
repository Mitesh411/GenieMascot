import React, { createContext, useContext } from 'react';
import { motion } from 'framer-motion';
import { Ban, Calculator, HelpCircle, ShieldCheck, X } from 'lucide-react';
import type { DataProvenance } from '@shared/types';

/**
 * R-13: data honesty legend. Explains what each provenance badge means and why some numbers
 * are missing. Opened from any badge or "Why?" link via ProvenanceExplainContext, and shown
 * once per badge type as a first-time explainer.
 */

export const PROVENANCE_EXPLAINERS: Record<
  DataProvenance,
  { title: string; short: string; body: string[]; icon: React.ComponentType<{ className?: string }>; tone: string }
> = {
  verified_provider: {
    title: 'Verified Provider API',
    short: 'Numbers reported by the provider itself.',
    body: [
      "These figures come straight from the provider's official usage API or from the rate-limit headers it sends back with each request.",
      'They cover your whole account or organization, not only what you did in AI Genie.',
    ],
    icon: ShieldCheck,
    tone: 'text-emerald-400',
  },
  local_estimated: {
    title: 'Local Tracked / Estimated',
    short: 'Counted on this PC, or calculated by AI Genie.',
    body: [
      'AI Genie counted this itself: Quick Chat messages, usage you logged by hand, or a comparison with a budget you set.',
      'Costs, forecasts and budget percentages are always estimates from our pricing table, not your provider bill.',
      'Usage from other apps or devices using the same key is not included.',
    ],
    icon: Calculator,
    tone: 'text-amber-400',
  },
  unavailable: {
    title: 'Unavailable from Provider',
    short: "The provider doesn't share this number for your type of key.",
    body: [
      'Some providers only report account-wide usage to admin or organization keys. A standard API key can confirm the connection but cannot read your usage history.',
      'AI Genie never guesses or scrapes these numbers. To see verified usage, add an admin key (Claude, OpenAI) or connect Google Cloud Monitoring (Gemini) in AI Connections.',
      'Until then, Quick Chat usage on this PC is still tracked and shown as an estimate.',
    ],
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
  if (!explain) return null;
  return (
    <button
      type="button"
      onClick={() => explain(provenance)}
      className={`inline-flex items-center gap-0.5 text-[11px] font-medium text-cyan-400 hover:text-cyan-300 underline-offset-2 hover:underline ${className}`}
    >
      <HelpCircle className="w-3 h-3" /> Why?
    </button>
  );
};

export const ProvenanceLegendModal: React.FC<{
  focus: DataProvenance | null;
  isDark: boolean;
  onClose: () => void;
}> = ({ focus, isDark, onClose }) => (
  <div
    className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4"
    role="dialog"
    aria-modal="true"
    aria-label="What the data labels mean"
    onClick={onClose}
  >
    <motion.div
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
          <h2 className="text-base font-bold">Where do these numbers come from?</h2>
          <p className={`text-xs mt-1 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            Every figure in AI Genie carries one of these labels, so you always know how much to trust it.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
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
                <Icon className="w-4 h-4" /> {info.title}
              </div>
              <ul className={`mt-1.5 space-y-1 text-xs leading-relaxed ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                {info.body.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </motion.div>
  </div>
);

/** First-time explainer: shown for badge types the user hasn't seen explained yet. */
export const FirstTimeProvenanceCallout: React.FC<{
  unseen: DataProvenance[];
  isDark: boolean;
  onDismiss: (seen: DataProvenance[]) => void;
  onOpenLegend: () => void;
}> = ({ unseen, isDark, onDismiss, onOpenLegend }) => {
  if (unseen.length === 0) return null;
  return (
    <div
      role="note"
      className={`rounded-2xl border px-4 py-3 text-xs ${
        isDark ? 'border-indigo-500/40 bg-indigo-950/35 text-indigo-100' : 'border-indigo-200 bg-indigo-50 text-indigo-900'
      }`}
    >
      <div className="font-semibold mb-1.5">New here? What these labels mean:</div>
      <ul className="space-y-1">
        {unseen.map((p) => {
          const info = PROVENANCE_EXPLAINERS[p];
          const Icon = info.icon;
          return (
            <li key={p} className="flex items-start gap-2">
              <Icon className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${info.tone}`} />
              <span>
                <strong>{info.title}:</strong> {info.short}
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
          Got it
        </button>
        <button type="button" onClick={onOpenLegend} className="font-medium text-cyan-400 hover:text-cyan-300">
          Learn more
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
