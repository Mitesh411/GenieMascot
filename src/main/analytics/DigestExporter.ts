import type { WeeklyDigest } from '@shared/digest';
import { PROVENANCE_LABELS } from '@shared/digest';

/**
 * N-05: renders the weekly digest as a self-contained HTML document (no scripts, no external
 * resources) for "Export HTML", and as the source page for "Export PDF" (printToPDF).
 * Every interpolated value is HTML-escaped.
 */

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtInt(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

function fmtDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function fmtUsd(n: number): string {
  return `$${n.toFixed(n < 1 ? 4 : 2)}`;
}

export function renderDigestHtml(digest: WeeklyDigest): string {
  const e = escapeHtml;
  const trend =
    digest.trendPercentage === null
      ? 'No previous week to compare'
      : `${digest.trendPercentage > 0 ? '+' : ''}${digest.trendPercentage}% vs previous 7 days`;

  const card = (title: string, value: string, sub: string) => `
      <div class="card"><div class="card-title">${e(title)}</div>
      <div class="card-value">${e(value)}</div><div class="card-sub">${e(sub)}</div></div>`;

  const providerRows = digest.providers
    .map(
      (p) => `
        <tr><td>${e(p.name)}</td><td>${e(fmtInt(p.requests))}</td><td>${e(fmtInt(p.tokens))}</td>
        <td>${e(fmtUsd(p.costUsd))}</td><td>${e(p.sharePercentage)}%</td>
        <td><span class="badge ${e(p.provenance)}">${e(PROVENANCE_LABELS[p.provenance])}</span></td></tr>`
    )
    .join('');

  const notes: string[] = [];
  if (digest.isIncomplete) notes.push(digest.completenessNote);
  notes.push(
    `Costs are estimates from AI Genie's pricing table (as of ${digest.pricingAsOf || 'unknown date'}), not your provider bill.`
  );
  if (digest.unpricedTokens > 0) {
    notes.push(
      `${fmtInt(digest.unpricedTokens)} tokens used models with unknown pricing and are not included in cost estimates.`
    );
  }
  notes.push(
    'Figures cover usage AI Genie could see: official usage APIs where connected, plus Quick Chat and manual entries.'
  );

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:" />
<title>AI Genie Weekly Digest — ${e(fmtDate(digest.weekStartIso))} to ${e(fmtDate(digest.weekEndIso))}</title>
<style>
  body { font-family: "Segoe UI", system-ui, sans-serif; margin: 0; padding: 32px; color: #0f172a; background: #f8fafc; }
  h1 { font-size: 22px; margin: 0 0 4px; }
  .muted { color: #64748b; font-size: 12px; }
  .headline { font-size: 15px; margin: 16px 0 20px; padding: 14px 16px; border-radius: 12px; background: #e0f2fe; border: 1px solid #7dd3fc; }
  .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin-bottom: 20px; }
  .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 12px 14px; }
  .card-title { font-size: 11px; color: #64748b; text-transform: uppercase; letter-spacing: .04em; }
  .card-value { font-size: 18px; font-weight: 700; margin-top: 4px; }
  .card-sub { font-size: 12px; color: #475569; margin-top: 2px; }
  table { width: 100%; border-collapse: collapse; background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; font-size: 12px; }
  th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid #f1f5f9; }
  th { background: #f1f5f9; font-weight: 600; }
  .badge { font-size: 10px; padding: 2px 6px; border-radius: 6px; border: 1px solid #cbd5e1; }
  .badge.verified_provider { background: #dcfce7; border-color: #86efac; }
  .badge.local_estimated { background: #fef3c7; border-color: #fcd34d; }
  .badge.unavailable { background: #f1f5f9; }
  ul { font-size: 12px; color: #475569; padding-left: 18px; }
</style>
</head>
<body>
  <h1>AI Genie Weekly Digest</h1>
  <div class="muted">${e(fmtDate(digest.weekStartIso))} – ${e(fmtDate(digest.weekEndIso))} · ${e(digest.timezone)} · generated ${e(fmtDate(digest.generatedAt))}</div>
  <div class="headline">${e(digest.headline)}</div>
  <div class="grid">
    ${card('Total requests', fmtInt(digest.totals.requests), `${fmtInt(digest.totals.tokens)} tokens`)}
    ${card('Trend', digest.trendPercentage === null ? '—' : `${digest.trendPercentage > 0 ? '+' : ''}${digest.trendPercentage}%`, trend)}
    ${card('Estimated spend', fmtUsd(digest.totals.estimatedCostUsd), 'Local estimate')}
    ${card('Top provider', digest.topProvider ? digest.topProvider.name : 'No activity', digest.topProvider ? `${digest.topProvider.sharePercentage}% of activity` : '—')}
    ${card('Busiest day', digest.busiestDay ? digest.busiestDay.label : 'No activity', digest.busiestDay ? `${fmtInt(digest.busiestDay.requests)} requests · ${fmtInt(digest.busiestDay.tokens)} tokens` : '—')}
    ${card('Quietest day', digest.quietestDay ? digest.quietestDay.label : '—', digest.quietestDay ? `${fmtInt(digest.quietestDay.requests)} requests · ${fmtInt(digest.quietestDay.tokens)} tokens` : 'Needs at least 2 days with data')}
  </div>
  <table>
    <thead><tr><th>Provider</th><th>Requests</th><th>Tokens</th><th>Est. cost</th><th>Share</th><th>Data source</th></tr></thead>
    <tbody>${providerRows}</tbody>
  </table>
  <ul>${notes.map((n) => `<li>${e(n)}</li>`).join('')}</ul>
</body>
</html>`;
}
