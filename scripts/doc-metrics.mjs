#!/usr/bin/env node
/**
 * R-14: generate documentation metrics (test counts, suites) from the real Vitest run,
 * so README / Agents.md / TESTING.md can never drift from CI again.
 *
 * Docs mark generated values with HTML comments, outside code fences:
 *   <!-- doc-metrics:tests -->69 tests across 8 suites<!-- /doc-metrics:tests -->
 *
 * Usage:
 *   node scripts/doc-metrics.mjs                  # run Vitest, update docs
 *   node scripts/doc-metrics.mjs --check          # run Vitest, fail if any doc is stale
 *   node scripts/doc-metrics.mjs --from out.json  # use an existing Vitest JSON report
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runVitest } from './run-vitest.mjs';

export const DOC_FILES = ['README.md', 'Agents.md', 'TESTING.md', 'TESTCASE_STATUS_REPORT.md'];

const MARKER_RE = /<!-- doc-metrics:([a-z0-9-]+) -->([\s\S]*?)<!-- \/doc-metrics:\1 -->/g;

/** Reduces a Vitest JSON report to the numbers the docs quote. One test file = one suite. */
export function summarizeVitestReport(report) {
  if (!report || !Array.isArray(report.testResults)) {
    throw new Error('Not a Vitest JSON report (missing testResults).');
  }
  return {
    tests: Number(report.numTotalTests) || 0,
    passed: Number(report.numPassedTests) || 0,
    failed: Number(report.numFailedTests) || 0,
    suites: report.testResults.length,
    failedSuites: report.testResults.filter((r) => r.status !== 'passed').length,
  };
}

/** Text for one marker key; null for an unknown key. */
export function renderMetric(key, m) {
  switch (key) {
    case 'tests':
      return `${m.tests} tests across ${m.suites} suites`;
    case 'test-count':
      return String(m.tests);
    case 'suite-count':
      return String(m.suites);
    case 'pass-rate':
      return `${m.passed} / ${m.tests}`;
    default:
      return null;
  }
}

/** Replaces every marker region in `text`. Returns the new text and which keys were unknown. */
export function applyMetrics(text, m) {
  const unknownKeys = [];
  let count = 0;
  const out = text.replace(MARKER_RE, (whole, key) => {
    const value = renderMetric(key, m);
    if (value === null) {
      unknownKeys.push(key);
      return whole;
    }
    count += 1;
    return `<!-- doc-metrics:${key} -->${value}<!-- /doc-metrics:${key} -->`;
  });
  return { text: out, changed: out !== text, markers: count, unknownKeys };
}

function runVitestReport() {
  const outFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'doc-metrics-')), 'vitest.json');
  const res = runVitest(['run', '--reporter=json', `--outputFile=${outFile}`], {
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  if (!fs.existsSync(outFile)) {
    throw new Error(`Vitest produced no report (exit code ${res.status}).`);
  }
  return JSON.parse(fs.readFileSync(outFile, 'utf8'));
}

function main(argv) {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const check = argv.includes('--check');
  const fromIdx = argv.indexOf('--from');
  const report =
    fromIdx >= 0 ? JSON.parse(fs.readFileSync(path.resolve(argv[fromIdx + 1]), 'utf8')) : runVitestReport();
  const metrics = summarizeVitestReport(report);

  if (metrics.failed > 0 || metrics.failedSuites > 0 || metrics.tests === 0) {
    console.error(
      `doc-metrics: refusing to publish metrics from a failing run ` +
        `(${metrics.passed}/${metrics.tests} passed, ${metrics.failedSuites} failing suites).`
    );
    return 1;
  }

  let stale = 0;
  for (const rel of DOC_FILES) {
    const file = path.join(repoRoot, rel);
    if (!fs.existsSync(file)) continue;
    const original = fs.readFileSync(file, 'utf8');
    const { text, changed, unknownKeys } = applyMetrics(original, metrics);
    if (unknownKeys.length) {
      console.error(`doc-metrics: ${rel} has unknown marker(s): ${unknownKeys.join(', ')}`);
      return 1;
    }
    if (!changed) continue;
    stale += 1;
    if (check) console.error(`doc-metrics: ${rel} is out of date.`);
    else fs.writeFileSync(file, text);
  }

  const summary = `${metrics.tests} tests across ${metrics.suites} suites`;
  if (check && stale > 0) {
    console.error(`doc-metrics: ${stale} file(s) stale. Run "npm run docs:metrics" and commit the result.`);
    return 1;
  }
  console.log(check ? `doc-metrics: docs match CI (${summary}).` : `doc-metrics: updated ${stale} file(s) (${summary}).`);
  return 0;
}

const invokedDirectly =
  process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
if (invokedDirectly) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (err) {
    console.error(`doc-metrics: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  }
}
