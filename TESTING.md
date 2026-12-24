# Testing Documentation — AI Genie Mascot

## 1. Automated Test Suite (Vitest)

Run the full automated test suite (currently <!-- doc-metrics:tests -->182 tests across 15 suites<!-- /doc-metrics:tests -->):

```powershell
npm.cmd test
npm.cmd run typecheck
npm.cmd run i18n:check   # every UI string in all six languages (also part of npm test and CI)
```

Component tests (`tests/components/*.test.tsx`) run in jsdom with React Testing Library and a mocked `window.genieAPI`; every other suite runs in Node.

### End-to-End Smoke Test (Playwright for Electron)

```powershell
npm.cmd run build
npm.cmd run test:e2e
```

`tests/e2e/smoke.spec.ts` launches the built app (`dist/`, `dist-electron/`) with `GENIE_E2E=1` and a throwaway user-data folder, so it never touches your real data or calls a provider. It checks that the mascot window is sandboxed and passes clicks through outside the Genie, that the tray menu is built, that a value survives a real Windows DPAPI encrypt/decrypt round trip, and that first-run onboarding and What's New can be dismissed into the dashboard. The `GENIE_E2E` hooks exist only in unpackaged builds. The E2E test runs locally; it is not part of CI yet.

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
| `tests/n06-n16-features.test.ts` | N-06–N-16 | `PRAGMA user_version` migrations (from a populated older schema, backup, newer-schema refusal); ChatStore conversations, search, Markdown export, DPAPI encryption at rest and retention (usage kept ≥ 62 days); SSE parsing (including a `\r\n` split across chunks) and streaming for all three providers; speech pulse; hotkey normalizing and in-use reporting; bubble placement; clipboard quick-action prompts; context awareness and DND schedule; particle frame budget; accessibility and chart-summary helpers; custom threshold parsing. |
| `tests/provider-registry.test.ts` | L-01 provider plugins | Built-in manifests valid and `ProviderId` derived from them; inconsistent manifests rejected (bad id, non-https or unlisted console host, admin mode without an Admin Usage API, `api_key` claiming verified usage, header reset without rate-limit headers, duplicates); registry refuses mismatched adapters, duplicate or foreign manifests and missing response schemas; per-provider credential schemas; `saveConnection` rejects unsupported settings and stores nothing; seeded rows, budgets, hosts, quick-action order and history fields derived from the registry. |
| `tests/i18n.test.ts` | N-12 / BUG-05 | Same keys and `{placeholders}` in all six languages, no empty values, languages really translated, and every static `t()` / `tr()` key exists in `en.ts`. |
| `tests/components/*.test.tsx` | N-17 (React Testing Library) | `ConnectionsTab` (save, keeps unsaved edits across background refreshes, Test/Disconnect only with a stored key, vault-unavailable alert, UI language), `QuickChatTab` (opens the latest conversation, streams a reply with its request id, search, rename/export/delete, asks to connect when no key is stored), `SettingsTab` (custom threshold validation, chat encryption through its own channel and when the vault is unavailable, retention, menu deep links, database-reset confirmation, hotkey status). |
| `tests/providers-notifications.test.ts` | Official Provider Adapters & Smart Notifications | Gemini `x-goog-api-key` header (never leaked in URL query string); Anthropic Admin Usage API verified records; OpenAI Codex rate-limit header extraction & Go duration reset parsing; 75% daily threshold alerting, per-window deduplication, and quota renewal notifications. |

---

## 2. Manual Windows Desktop Verification Checklist

### Mascot Window & Interactions
- [ ] Launch `AI Genie Mascot.exe`: Genie appears with transparent background, no titlebar/border, and plays Welcome animation.
- [ ] Hover cursor around Genie: Eyes & subtle head tilt smoothly follow cursor; desktop clicks outside the Genie pass through normally.
- [ ] Single click Genie: Genie smiles & waves and opens the floating Usage Dashboard.
- [ ] Double click Genie: Floating ❤️ emoji burst & heart animation triggers without erroneously re-toggling the dashboard.
- [ ] Drag Genie: Smoothly moves across the desktop and remembers position after restart.
- [ ] Long press (~550ms), or Tab to the Genie and press Space: Radial Quick Action Menu opens; arrow keys move between actions and Esc closes it.
- [ ] Copy some text, open the ring → **Clipboard** → Summarize: the bubble opens and streams the answer. Nothing is read from the clipboard before the click.
- [ ] Press `Ctrl+Alt+G` from another app: the Quick Chat bubble opens next to the Genie. Set a shortcut that another app already uses: Settings reports it as in use.
- [ ] Right click Genie: the Context Menu opens with all options functioning (including Quick Chat Bubble, Do Not Disturb and Reset Genie Position).
- [ ] Wait 30 seconds idle: Breathing/floating meditative animation starts.
- [ ] Wait 5 minutes idle (or trigger Sleep in Settings Playground): Sleep animation (`Zzz` + closed eyes) activates; moving mouse over Genie wakes it with a smile.
- [ ] Click Exit Application: Goodbye wave & sparkle animation plays before graceful exit.

### AI Providers, Analytics & Notifications
- [ ] Open AI Connections: Verify `Windows DPAPI` banner is displayed; connect Claude, Gemini, and/or Codex with valid official API keys.
- [ ] Verify invalid key returns a clean error status and triggers connection-issue notification (without logging key in `%APPDATA%\AI Genie Mascot\logs\genie.log`).
- [ ] Send a prompt in Quick AI Chat: the reply streams in word by word while the Genie's mouth moves; then Magic Wand plays; the response shows its token count; Overview & Analytics update immediately with `Local Tracked / Estimated` provenance.
- [ ] Create, rename, search, delete and export (Markdown) conversations; switching providers keeps each provider's conversations.
- [ ] Turn on chat encryption in Settings, restart: history still shows. Set retention to 30 days and confirm older chats are pruned.
- [ ] Click **Send Test Alert** in Settings: Native Windows Toast + Genie speech bubble appear.
- [ ] Export CSV and JSON weekly reports and confirm valid output files.
- [ ] Toggle Dark/Light/High-contrast theme, Always on Top, Launch at Windows Startup, Genie Size, Transparency, and Appearance presets.
- [ ] Switch the language to each of Español, Français, Deutsch, 日本語 and हिन्दी: dashboard, mascot bubbles, notifications, tray and context menu all change.
- [ ] Enter a custom alert threshold (e.g. 80%); use **Reset Genie Position**; right-click → **Animation Settings** / **Notification Settings** opens the matching Settings section.
- [ ] Start a full-screen video or a presentation: the Genie steps aside and alerts are held. Turn on **Do Not Disturb** and a schedule and confirm the same.
- [ ] Turn off Windows "Animation effects": particles stop and motion is reduced. Navigate every tab with the keyboard only and with a screen reader (Narrator).
