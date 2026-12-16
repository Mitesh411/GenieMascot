import React from 'react';
import type { ConnectionStatus, DataProvenance } from '@shared/types';
import { CheckCircle2, AlertTriangle, HelpCircle, ShieldCheck, Calculator, Ban, WifiOff } from 'lucide-react';

export function formatNumber(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString();
}

export function formatLocalResetTime(iso: string | null): { formatted: string; countdown: string } {
  if (!iso) {
    return { formatted: 'Unavailable', countdown: '—' };
  }
  const target = new Date(iso);
  if (Number.isNaN(target.getTime())) {
    return { formatted: 'Unavailable', countdown: '—' };
  }

  const formatted = target.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const diffMs = target.getTime() - Date.now();
  if (diffMs <= 0) {
    return { formatted, countdown: 'Renewing now' };
  }
  const totalMins = Math.floor(diffMs / 60_000);
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  const countdown = hours > 0 ? `in ${hours}h ${mins}m` : `in ${mins}m`;
  return { formatted, countdown };
}

export const StatusPill: React.FC<{ status: ConnectionStatus; latencyMs?: number | null }> = ({
  status,
  latencyMs,
}) => {
  const styles: Record<ConnectionStatus, string> = {
    connected: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/35',
    disconnected: 'bg-slate-500/15 text-slate-400 border-slate-500/30',
    offline: 'bg-sky-500/15 text-sky-300 border-sky-500/35',
    error: 'bg-rose-500/15 text-rose-400 border-rose-500/35',
    expired: 'bg-amber-500/15 text-amber-400 border-amber-500/35',
    checking: 'bg-sky-500/15 text-sky-400 border-sky-500/35',
  };

  const labels: Record<ConnectionStatus, string> = {
    connected: latencyMs ? `Connected · ${latencyMs}ms` : 'Connected',
    disconnected: 'Not Connected',
    offline: 'Offline · Cached',
    error: 'Service Error',
    expired: 'Auth Expired',
    checking: 'Checking...',
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${styles[status]}`}
    >
      {status === 'connected' ? (
        <CheckCircle2 className="w-3 h-3" />
      ) : status === 'offline' ? (
        <WifiOff className="w-3 h-3" />
      ) : status === 'disconnected' ? (
        <HelpCircle className="w-3 h-3" />
      ) : (
        <AlertTriangle className="w-3 h-3" />
      )}
      {labels[status]}
    </span>
  );
};

export const ProvenanceBadge: React.FC<{ provenance: DataProvenance; note?: string }> = ({
  provenance,
  note,
}) => {
  if (provenance === 'verified_provider') {
    return (
      <span
        title={note}
        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
      >
        <ShieldCheck className="w-3 h-3" />
        Verified Provider API
      </span>
    );
  }
  if (provenance === 'local_estimated') {
    return (
      <span
        title={note}
        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30"
      >
        <Calculator className="w-3 h-3" />
        Local Tracked / Estimated
      </span>
    );
  }
  return (
    <span
      title={note}
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-slate-500/15 text-slate-400 border border-slate-500/30"
    >
      <Ban className="w-3 h-3" />
      Unavailable from Provider
    </span>
  );
};
