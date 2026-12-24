import React, { useRef } from 'react';
import { motion } from 'framer-motion';
import { Sparkles, ShieldCheck, X, CheckCircle2 } from 'lucide-react';
import type { UpdateChannel } from '@shared/types';
import { useI18n } from '@renderer/shared/i18n';
import { useDialogFocus } from '@renderer/shared/accessibility';

interface Props {
  version: string;
  channel: UpdateChannel;
  notes: string[];
  signedFeedVerified: boolean;
  isDark: boolean;
  onDismiss: () => void;
}

export const WhatsNewModal: React.FC<Props> = ({
  version,
  channel,
  notes,
  signedFeedVerified,
  isDark,
  onDismiss,
}) => {
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement | null>(null);
  useDialogFocus(ref, onDismiss);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4">
      <motion.div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="whats-new-title"
        tabIndex={-1}
        initial={{ opacity: 0, scale: 0.94, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 8 }}
        transition={{ duration: 0.18 }}
        className={`w-full max-w-lg rounded-3xl border shadow-2xl overflow-hidden ${
          isDark
            ? 'bg-slate-900 border-cyan-500/35 text-slate-100'
            : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        {/* Header presented by the Genie */}
        <div className="relative px-6 pt-6 pb-5 bg-gradient-to-br from-cyan-500/20 via-indigo-500/20 to-purple-600/20 border-b border-cyan-500/20">
          <button
            type="button"
            onClick={onDismiss}
            aria-label={t('whatsNew.close')}
            className="absolute top-4 right-4 p-1.5 rounded-xl text-slate-400 hover:bg-slate-800/50 hover:text-slate-100 transition"
          >
            <X className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-3.5">
            <div aria-hidden="true" className="w-12 h-12 rounded-2xl bg-gradient-to-br from-cyan-400 via-blue-500 to-purple-600 flex items-center justify-center shadow-lg shrink-0">
              <Sparkles className="w-6 h-6 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 id="whats-new-title" className="text-base font-bold leading-tight">
                  {t('whatsNew.title')}
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-cyan-500/20 text-cyan-300 border border-cyan-400/40">
                  v{version}
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-medium uppercase tracking-wide bg-indigo-500/20 text-indigo-300 border border-indigo-400/30">
                  {t(`settings.updates.${channel}`)}
                </span>
              </div>
              <p className={`text-xs mt-1 ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                {t('whatsNew.intro')}
              </p>
            </div>
          </div>
        </div>

        {/* Release Highlights */}
        <ul className="px-6 py-5 space-y-3 max-h-72 overflow-y-auto">
          {notes.map((line, idx) => (
            <li key={idx} className="flex items-start gap-2.5 text-xs leading-relaxed">
              <CheckCircle2 aria-hidden="true" className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
              <span className={isDark ? 'text-slate-200' : 'text-slate-700'}>{line}</span>
            </li>
          ))}
        </ul>

        {/* Footer */}
        <div
          className={`px-6 py-4 flex items-center justify-between gap-3 border-t ${
            isDark ? 'border-slate-800 bg-slate-950/40' : 'border-slate-100 bg-slate-50'
          }`}
        >
          <div className="flex items-center gap-1.5 text-[11px] text-emerald-400 font-medium">
            <ShieldCheck aria-hidden="true" className="w-3.5 h-3.5 shrink-0" />
            <span>{signedFeedVerified ? t('whatsNew.signed') : t('whatsNew.localBuild')}</span>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            className="px-4 py-2 rounded-xl text-xs font-semibold bg-gradient-to-r from-cyan-500 to-indigo-600 text-white hover:opacity-95 transition shadow-sm"
          >
            {t('whatsNew.gotIt')}
          </button>
        </div>
      </motion.div>
    </div>
  );
};
