# Testing Documentation — AI Genie Mascot

## 1. Automated Test Suite (Vitest)

Run the full automated test suite (currently <!-- doc-metrics:tests -->170 tests across 14 suites<!-- /doc-metrics:tests -->):

```powershell
npm.cmd test
npm.cmd run typecheck
```

The count above is generated from a real Vitest run by `npm.cmd run docs:metrics`; CI runs `npm.cmd run docs:metrics:check` and fails if any document is stale. Always run tests through `npm.cmd test` (it starts Vitest from the canonical repo path; a direct `npx vitest` from a lowercase-drive shell such as `d:\...` fails every suite at `describe`).

### Automated Coverage Summary
| Test File | Scope | Key Assertions |
|---|---|---|
| `tests/security.test.ts` | Credential Vault & Secret Redaction | Roundtrip encryption/decryption without plaintext leakage; UI secret masking; redaction of `sk-ant-*`, `AIza*`, and `Bearer` tokens from logs. |
| `tests/database-analytics.test.ts` | SQLite3 Persistence, Analytics Engine & Reset Schedules | Distinct provenance handling (`verified_provider` vs `local_estimated` vs `unavailable`); daily consumption & remaining quota math; 7-day weekly totals, highest usage day, daily averages, week-over-week trends; non-midnight reset windows (`daily_pacific`, `daily_utc`, `rolling_24h`, `provider_header`). |
| `tests/edge-cases.test.ts` | Sr. SDET Edge Cases `TC-01`–`TC-20` | Offline cache preservation, auth expiry, unavailable provenance, multi-monitor clamping, sleep/resume, click disambiguation and more (see `TESTCASE_STATUS_REPORT.md`). |
| `tests/audit-fixes.test.ts` | Audit regressions | `BUG-01` settings reload, `PERF-01` debounced persistence, `SEC-02` CSP, `PERF-04` package hygiene. |
| `tests/code-signing.test.ts` | Code signing (R-07) | Azure Trusted Signing / EV-PFX config resolution and signature verification. |
| `tests/auto-updater.test.ts` | Auto-update (R-08) | Stable/Beta channels, update lifecycle, What's New. |
| `tests/release-blockers.test.ts` | Release blockers R-01–R-05 | Vault fails closed, newest-N chat history, IPC sender allowlist & payload schemas, log redaction, Quick Chat auth expiry. |
| `tests/roadmap-features.test.ts` | R-11, R-14, N-01–N-05 | Pricing table matching, long-context & scheduled rates, "Unknown pricing"; chat-model filtering, live catalog cache & legacy-default migration; rolling-24h reset from oldest usage; burn-rate forecast; monthly roll-up, budget alerts & Quick Chat cap; weekly digest & escaped HTML export; onboarding/explainer settings; doc-metrics generator. |
| `tests/providers-notifications.test.ts` | Official Provider Adapters & Smart Notifications | Gemini `x-goog-api-key` header (never leaked in URL query string); Anthropic Admin Usage API verified records; OpenAI Codex rate-limit header extraction & Go duration reset parsing; 75% daily threshold alerting, per-window deduplication, and quota renewal notifications. |

---

## 2. Manual Windows Desktop Verification Checklist

### Mascot Window & Interactions
- [ ] Launch `AI Genie Mascot.exe`: Genie appears with transparent background, no titlebar/border, and plays Welcome animation.
- [ ] Hover cursor around Genie: Eyes & subtle head tilt smoothly follow cursor; desktop clicks outside the Genie pass through normally.
- [ ] Single click Genie: Genie smiles & waves and opens the floating Usage Dashboard.
- [ ] Double click Genie: Floating ❤️ emoji burst & heart animation triggers without erroneously re-toggling the dashboard.
- [ ] Drag Genie: Smoothly moves across the desktop and remembers position after restart.
- [ ] Long press (~550ms): Radial Quick Action Menu opens smoothly around the Genie.
- [ ] Right click Genie: the Context Menu opens with all options functioning (including Quick Chat Bubble, Do Not Disturb and Reset Genie Position).
- [ ] Wait 30 seconds idle: Breathing/floating meditative animation starts.
- [ ] Wait 5 minutes idle (or trigger Sleep in Settings Playground): Sleep animation (`Zzz` + closed eyes) activates; moving mouse over Genie wakes it with a smile.
- [ ] Click Exit Application: Goodbye wave & sparkle animation plays before graceful exit.

### AI Providers, Analytics & Notifications
- [ ] Open AI Connections: Verify `Windows DPAPI` banner is displayed; connect Claude, Gemini, and/or Codex with valid official API keys.
- [ ] Verify invalid key returns a clean error status and triggers connection-issue notification (without logging key in `%APPDATA%\AI Genie Mascot\logs\genie.log`).
- [ ] Send a prompt in Quick AI Chat: Genie plays Thinking -> Magic Wand animations; response displays token count; Overview & Analytics update immediately with `Local Tracked / Estimated` provenance.
- [ ] Click **Send Test Alert** in Settings: Native Windows Toast + Genie speech bubble appear.
- [ ] Export CSV and JSON weekly reports and confirm valid output files.
- [ ] Toggle Dark/Light theme, Always on Top, Launch at Windows Startup, Genie Size, Transparency, and Appearance presets.
