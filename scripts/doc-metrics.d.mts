export interface DocMetrics {
  tests: number;
  passed: number;
  failed: number;
  suites: number;
  failedSuites: number;
}

export const DOC_FILES: string[];

export function summarizeVitestReport(report: unknown): DocMetrics;

export function renderMetric(key: string, m: DocMetrics): string | null;

export function applyMetrics(
  text: string,
  m: DocMetrics
): { text: string; changed: boolean; markers: number; unknownKeys: string[] };
