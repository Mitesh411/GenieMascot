import React from 'react';
import type { ConnectionStatus, DataProvenance } from '@shared/types';
import { CheckCircle2, AlertTriangle, HelpCircle, ShieldCheck, Calculator, Ban, WifiOff } from 'lucide-react';
import { useProvenanceExplainer, WhyLink } from './ProvenanceLegend';
import { makeTranslator, type MessageKey, type Translator } from '@shared/i18n';
import { useI18n } from '@renderer/shared/i18n';

/** Compact number; `locale` is the UI language's BCP-47 tag (N-12). */
export function formatNumber(n: number | null | undefined, locale?: string): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString(locale);
}

const EN = makeTranslator('en');

export function formatLocalResetTime(
  iso: string | null,
  t: Translator = EN,
  locale?: string
): { formatted: string; countdown: string } {
  if (!iso) {
    return { formatted: t('time.unavailable'), countdown: '—' };
  }
  const target = new Date(iso);
  if (Number.isNaN(target.getTime())) {
    return { formatted: t('time.unavailable'), countdown: '—' };
  }

  const formatted = target.toLocaleString(locale, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const diffMs = target.getTime() - Date.now();
  if (diffMs <= 0) {
    return { formatted, countdown: t('time.renewingNow') };
  }
  const totalMins = Math.floor(diffMs / 60_000);
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  const countdown = hours > 0 ? t('time.inHoursMinutes', { hours, minutes: mins }) : t('time.inMinutes', { minutes: mins });
  return { formatted, countdown };
}

export const StatusPill: React.FC<{ status: ConnectionStatus; latencyMs?: number | null }> = ({
  status,
  latencyMs,
}) => {
  const { t } = useI18n();
  const styles: Record<ConnectionStatus, string> = {
    connected: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/35',
    disconnected: 'bg-slate-500/15 text-slate-400 border-slate-500/30',
    offline: 'bg-sky-500/15 text-sky-300 border-sky-500/35',
    error: 'bg-rose-500/15 text-rose-400 border-rose-500/35',
    expired: 'bg-amber-500/15 text-amber-400 border-amber-500/35',
    checking: 'bg-sky-500/15 text-sky-400 border-sky-500/35',
  };

  const label =
    status === 'connected' && latencyMs
      ? t('status.connectedLatency', { ms: latencyMs })
      : t(`status.${status}` as MessageKey);

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${styles[status]}`}
    >
      {status === 'connected' ? (
        <CheckCircle2 aria-hidden="true" className="w-3 h-3" />
      ) : status === 'offline' ? (
        <WifiOff aria-hidden="true" className="w-3 h-3" />
      ) : status === 'disconnected' ? (
        <HelpCircle aria-hidden="true" className="w-3 h-3" />
      ) : (
        <AlertTriangle aria-hidden="true" className="w-3 h-3" />
      )}
      {label}
    </span>
  );
};

const PROVENANCE_BADGE_STYLES: Record<
  DataProvenance,
  { className: string; Icon: React.ComponentType<{ className?: string }> }
> = {
  verified_provider: {
    className: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    Icon: ShieldCheck,
  },
  local_estimated: {
    className: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    Icon: Calculator,
  },
  unavailable: {
    className: 'bg-slate-500/15 text-slate-400 border-slate-500/30',
    Icon: Ban,
  },
};

/**
 * Provenance badge. R-13: inside the dashboard it opens the data honesty legend on click,
 * and every "Unavailable" badge carries a "Why?" link.
 */
export const ProvenanceBadge: React.FC<{ provenance: DataProvenance; note?: string }> = ({
  provenance,
  note,
}) => {
  const explain = useProvenanceExplainer();
  const { t } = useI18n();
  const { className, Icon } = PROVENANCE_BADGE_STYLES[provenance];
  const label = t(`provenance.${provenance}.title` as MessageKey);
  const classes = `inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold border ${className}`;
  const badge = explain ? (
    <button
      type="button"
      title={note ? t('provenance.noteClick', { note }) : t('provenance.whatMeans')}
      onClick={() => explain(provenance)}
      className={`${classes} hover:brightness-125 cursor-help`}
    >
      <Icon aria-hidden="true" className="w-3 h-3" />
      {label}
    </button>
  ) : (
    <span title={note} className={classes}>
      <Icon aria-hidden="true" className="w-3 h-3" />
      {label}
    </span>
  );
  if (provenance !== 'unavailable') return badge;
  return (
    <span className="inline-flex items-center gap-1.5">
      {badge}
      <WhyLink provenance="unavailable" />
    </span>
  );
};

export function formatUsd(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  return `$${n.toFixed(n !== 0 && Math.abs(n) < 1 ? 4 : 2)}`;
}

export function formatLocalClockTime(iso: string, locale?: string): string {
  return new Date(iso).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
}
