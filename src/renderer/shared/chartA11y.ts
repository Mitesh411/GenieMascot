import type { Translator } from '@shared/i18n';

/**
 * N-13: text alternatives for charts. Screen readers get a one-sentence summary through
 * role="img" + aria-label; the visual chart stays as it is.
 */

export type SeriesPoint = { label: string } & object;

export function summarizeSeries(
  title: string,
  points: SeriesPoint[],
  series: Array<{ key: string; name: string }>,
  t: Translator,
  locale?: string
): string {
  if (points.length === 0) return t('a11y.chart.empty', { title });
  const parts = points.map((p) => {
    const values = series
      .map((s) => {
        const v = (p as Record<string, unknown>)[s.key];
        return typeof v === 'number' ? `${s.name} ${v.toLocaleString(locale)}` : null;
      })
      .filter(Boolean)
      .join(', ');
    return `${p.label}: ${values || t('a11y.chart.noData')}`;
  });
  return t('a11y.chart.summary', { title, details: parts.join('; ') });
}
