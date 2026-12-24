# End-to-End Code Review, Architecture & Security Audit Report

**Project:** AI Genie Mascot (`ai-genie-mascot` v1.0.0)  
**Repository Root:** `d:\delete\GenieMascot`  
**Audit Date:** 2026-12-16  
**Reviewer Role:** Senior Lead Developer, Software Architect & Security Reviewer  
**Audit Mode:** Read-Only Independent Verification (No application source code was modified during this audit)

> **Remediation status (updated 2026-12-24):** The findings below are the audit as written on 2026-12-16. Items fixed since then are struck through and marked ✅ **FIXED** with the roadmap item that closed them (see [`ROADMAP.md`](ROADMAP.md)). Fixed: `SEC-01`–`SEC-07`, `PERF-01`–`PERF-03`, `PERF-05`, `BUG-01`–`BUG-06`, `BUG-09`, `BUG-10`, `QUAL-03`–`QUAL-05`. Still open: `BUG-07` (Admin usage bucket order and `requestsCount`), `BUG-08` (mascot timers not all cleared on unmount), `PERF-04` (only the duplicate `sql-wasm.wasm` part is fixed; the extra `getProviderConfigs()` calls remain), `QUAL-01` (no ESLint/Prettier), `QUAL-02` (`noUnusedLocals` off), `QUAL-06`, `QUAL-07`, no coverage tooling, no tests for `openSafeExternal()` or CSV escaping, and `recharts` still on v2. On 2026-12-24 the suite was 170 tests across 14 suites (current count in [`TESTING.md`](TESTING.md)) plus a Playwright-Electron smoke test.

---

## A. Executive Summary

### Overall Project Health
**AI Genie Mascot** is a well-structured, cleanly modularized Windows desktop application built on Electron, React, TypeScript, and SQLite (`sql.js`). Core features—including the transparent floating Genie mascot, official Claude/Gemini/OpenAI Codex integrations with honest data provenance, timezone-aware daily/weekly analytics, smart notifications, and Windows NSIS/Portable packaging—are genuinely implemented and functional rather than UI prototypes.

However, independent source inspection and tooling checks uncovered **material production-readiness gaps** that must be addressed before wide public distribution, including a stale-reference bug after database reset (`BUG-01`), an inverted SQL ordering bug in chat history (`BUG-08`), a form-state wipe race during background polling (`BUG-05`), permissive production CSP headers (`SEC-02`), a predictable local-key fallback in `CredentialVault` (`SEC-03`), missing Google OAuth `ya29.*` log redaction (`SEC-05`), unsigned executables (`SEC-06`), 1 High production dependency advisory (`zod`), 31 total `npm audit` findings (including `electron@33.4.11`), and absence of ESLint/Prettier and UI/E2E tests.

| Pillar | Assessment | Key Observation |
|---|---|---|
| **Code Quality** | **Good (7.2 / 10)** | Strict TypeScript passes (`0` errors), clean module boundaries, but no ESLint/Prettier setup, `noUnusedLocals` disabled, and duplicated provider HTTP handling. |
| **Security** | **Moderate-High Risk (6.5 / 10)** | Strong Electron sandbox/contextIsolation and Windows DPAPI primary storage, weakened by `'unsafe-inline'` + `localhost:5173` in prod CSP, predictable fallback key derivation, missing `ya29.*` log redaction, unvalidated minor IPC inputs, unsigned binaries, and outdated `electron`/`zod`. |
| **Performance** | **Good with Caveats (7.3 / 10)** | Lightweight SVG/Canvas mascot (no heavy WebGL overhead), but synchronous full-DB SQLite writes on every mutation, continuously firing RAF when paused, and a 490 kB eager dashboard bundle. |
| **Testing** | **Moderate (6.8 / 10)** | 31/31 Vitest unit/integration tests pass (including 20 edge cases), but zero React UI tests, zero Electron E2E tests, and no code-coverage tooling configured. |
| **Production Readiness** | **Conditional Go (Fix P0/P1 First)** | Solid internal/beta build; requires fixing **3 P0/P1 defects**, tightening CSP/crypto/IPC hardening, updating vulnerable dependencies, and signing Windows binaries before public release. |

---

## B. Project Overview

### Technology Stack
- **Desktop Runtime:** Electron `33.3.1` (resolved `33.4.11`), Node.js main process bundled via `esbuild 0.24.2`
- **Frontend UI:** React `18.3.1`, TypeScript `5.7.2`, Vite `6.0.7`, Tailwind CSS `3.4.17`, Framer Motion `11.15.0`, Recharts `2.15.0`, Lucide React `0.469.0`
- **Local Storage:** SQLite3 via WebAssembly (`sql.js 1.12.0`), persisted atomically to `%APPDATA%\AI Genie Mascot\genie-data.sqlite`
- **Validation & Security:** `zod 3.24.1`, Electron `safeStorage` (Windows DPAPI)
- **Testing & Packaging:** Vitest `2.1.8`, `electron-builder 25.1.8` (Windows x64 NSIS Installer + Portable `.exe`)

### Architecture Overview
```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ Electron Main Process (src/main/index.ts)                                    │
│  ├── WindowManager + ScreenBoundsHelper  (MascotWindow & DashboardWindow)    │
│  ├── MenuAndTrayManager                  (Windows Tray + 14-item Menu)       │
│  ├── PollingController                   (Interval + powerMonitor + Clock)   │
│  ├── ProviderManager ──► ClaudeProvider / GeminiProvider / CodexProvider     │
│  ├── AnalyticsEngine + ResetSchedule     (Daily/Weekly + TZ Reset Windows)   │
│  ├── NotificationManager                 (Thresholds + Renewal + Windows UX) │
│  ├── SettingsManager + DatabaseService   (sql.js SQLite3 + Recovery)         │
│  └── CredentialVault + SecureLogger      (Windows DPAPI + Secret Redaction)  │
└──────────────────────────┬───────────────────────────────┬───────────────────┘
                           │ Sandboxed IPC (contextBridge) │
               ┌───────────▼───────────┐       ┌───────────▼───────────┐
               │ Mascot Renderer       │       │ Dashboard Renderer    │
               │ (mascot.html)         │       │ (dashboard.html)      │
               │ • GenieCharacter      │       │ • OverviewTab         │
               │ • MagicParticlesCanvas│       │ • AnalyticsTab        │
               │ • QuickActionRing     │       │ • ConnectionsTab      │
               │ • ClickClassifier     │       │ • QuickChatTab        │
               │ • soundEffects        │       │ • SettingsTab         │
               └───────────────────────┘       └───────────────────────┘
```

### Major Application Modules
| Layer | Files | Responsibility |
|---|---|---|
| Shared Contracts | `src/shared/types.ts`, `schemas.ts`, `i18n.ts`, `sql-js.d.ts` | Shared DTOs, Zod validation schemas, i18n dictionary, `sql.js` types |
| Preload Bridge | `src/preload/index.ts` | Sandboxed `contextBridge.exposeInMainWorld('genieAPI', ...)` |
| Main / Lifecycle | `src/main/index.ts`, `scheduler/PollingController.ts` | Single-instance lock, IPC registration, crash guards, sleep/resume polling |
| Main / Windows | `src/main/windows/WindowManager.ts`, `ScreenBoundsHelper.ts`, `MenuAndTray.ts` | Transparent frameless mascot window, floating dashboard, multi-monitor bounds, tray/menu |
| Main / Security | `src/main/security/CredentialVault.ts`, `Logger.ts` | OS DPAPI encryption, fallback AES-GCM, rotating redacted logger |
| Main / Data | `src/main/database/DatabaseService.ts`, `settings/SettingsManager.ts` | SQLite schema, migrations, corruption quarantine/recovery, preferences |
| Main / Providers | `src/main/providers/BaseProvider.ts`, `ClaudeProvider.ts`, `GeminiProvider.ts`, `CodexProvider.ts`, `ProviderManager.ts` | Official HTTP APIs, retry/backoff, Zod validation, rate-limit headers, Quick Chat |
| Main / Analytics & Alerts | `src/main/analytics/AnalyticsEngine.ts`, `ResetSchedule.ts`, `notifications/NotificationManager.ts` | Local-TZ reset windows, daily/weekly metrics, provenance rules, smart alerts |
| Mascot UI | `src/renderer/mascot/*`, `src/renderer/shared/soundEffects.ts` | 3D-style SVG Genie, Canvas particles, cursor tracking, radial menu, Web Audio |
| Dashboard UI | `src/renderer/dashboard/*` | Provider cards, Recharts analytics, provider onboarding, Quick Chat, Settings |

---

## C. Roadmap Completion Verification

Mapped against the original 13 specification sections and completed project milestones (`README.md`, `TESTING.md`, `TESTCASE_STATUS_REPORT.md`):

| Roadmap Task | Implementation Status | Evidence | Issues Identified | Assessment |
|---|---|---|---|---|
| **1. Floating Transparent Windows Desktop Mascot (`.exe`)** | **Verified Complete** | `src/main/windows/WindowManager.ts:100-156`; `release/AI-Genie-Mascot-1.0.0-Setup.exe`, `release/AI-Genie-Mascot-1.0.0-Portable.exe` | Unsigned binaries (`SEC-06`); `signAndEditExecutable: false` skips `.exe` embedded resource icon editing | Core behavior complete; code-signing required for public release |
| **2. 3D-Style Genie Visual Design & Themes** | **Verified Complete** | `src/renderer/mascot/GenieCharacter.tsx:1-547`; `MagicParticlesCanvas.tsx:1-287` | Continuous RAF loop when paused (`PERF-02`); `ctx.shadowBlur` per particle | Visually polished and lightweight; minor idle CPU optimization recommended |
| **3. Mouse Interactions & Full Animation Suite** | **Verified Complete** | `src/renderer/mascot/MascotApp.tsx:210-335`, `clickClassifier.ts`, `QuickActionRing.tsx` | Missing unmount cleanup for several `setTimeout` refs (`BUG-06`); click-through behavior not E2E tested | All 12 table behaviors and 9 extra animations implemented cleanly |
| **4. AI Provider Integrations (Claude, Gemini, Codex) & Provenance** | **Partially Implemented** | `ClaudeProvider.ts`, `GeminiProvider.ts`, `CodexProvider.ts`, `ProviderManager.ts` | `sendChat` lacks unified offline/5xx/JSON error handling & immediate `expired` broadcast (`BUG-04`); Anthropic Admin `requestsCount` uses `results.length` (`BUG-09`); hardcoded model pricing (`QUAL-03`); no real OAuth interactive flow for Google/OpenAI (manual bearer/API key input only) | Official API key & Admin API integrations work honestly; interactive OAuth browser flow is not implemented (manual token paste used for Google Cloud Monitoring) |
| **5. Main Usage Dashboard & Charts** | **Partially Implemented** | `DashboardApp.tsx`, `OverviewTab.tsx`, `AnalyticsTab.tsx`, `ConnectionsTab.tsx`, `QuickChatTab.tsx` | `ConnectionsTab` wipes unsaved form edits on background poll (`BUG-05`); `QuickChatTab` displays oldest 60 messages due to `ORDER BY ASC LIMIT` (`BUG-08`); sidebar hardcodes `"DPAPI Vault Active"` (`SEC-03`) | Strong visual UX and charts; fix `BUG-05` and `BUG-08` before shipping |
| **6. Daily & Weekly Analytics Engine & Reset Schedules** | **Verified Complete** | `AnalyticsEngine.ts:1-448`, `ResetSchedule.ts:1-155`, `tests/database-analytics.test.ts` | `rolling_24h` uses placeholder `now + 1h` reset display (`BUG-10`); dead `y/m/d` vars in `ResetSchedule.ts:29-31` | Accurate provenance separation, DST-aware PT/UTC/Local schedules, honest incomplete-week handling |
| **7. Smart Notifications** | **Partially Implemented** | `NotificationManager.ts:1-248`, `SettingsTab.tsx:309-404` | Threshold UI only exposes 4 fixed buttons (`50/75/90/100`) instead of arbitrary custom input (`BUG-07`); no explicit notification emitted for `usage_unavailable` category despite type existing in `types.ts:207` | Core threshold, renewal, connection, and weekly-report alerts work with deduplication |
| **8. 14-Item Genie Context Menu & System Tray** | **Partially Implemented** | `MenuAndTray.ts:77-176` | Both "Animation Settings" and "Notification Settings" open generic `'settings'` tab without section focus (`BUG-02`); menu labels are not localized (`BUG-03`) | All 14 items exist and trigger actions; refine deep-linking to settings sections |
| **9. Application Settings & Persistence** | **Partially Implemented** | `SettingsManager.ts`, `SettingsTab.tsx`, `src/shared/i18n.ts` | **Language selection is only wired into `DashboardApp.tsx` shell**, leaving all 5 tabs, mascot bubbles, and context menu in English (`BUG-03`); no UI control for explicit Genie position reset/coordinates (`BUG-07`); `database:reset` leaves stale `SettingsManager` references (`BUG-01`) | Persistence works reliably; i18n wiring and `database:reset` reference bug need fixes |
| **10. Technical Architecture & Windows Integration** | **Verified Complete** | `src/main/index.ts`, `WindowManager.ts`, `ScreenBoundsHelper.ts`, `PollingController.ts` | `database:reset` stale `settingsManager` reference (`BUG-01`); `sql-wasm.wasm` packaged twice (`PERF-04`) | Modular Electron architecture with tray, startup, multi-monitor, and sleep/resume support |
| **11. Security & Privacy** | **Partially Implemented** | `CredentialVault.ts`, `Logger.ts`, `preload/index.ts`, `mascot.html`, `dashboard.html` | Prod CSP includes `'unsafe-inline'` & `localhost:5173` (`SEC-02`); predictable fallback AES key (`SEC-03`); unvalidated minor IPC channels (`SEC-04`); `ya29.*` tokens missed in log redactor (`SEC-05`); `zod`/`electron` CVEs (`SEC-01`) | Good foundation (`contextIsolation`, `sandbox`, DPAPI), but P0/P1 security items remain |
| **12. Performance & Caching** | **Partially Implemented** | `ProviderManager.ts:198-205`, `BaseProvider.ts:96-148`, `DatabaseService.ts` | Synchronous full-DB disk flush on every write (`PERF-01`); RAF runs while paused (`PERF-02`); 490 kB unsplit dashboard chunk (`PERF-03`); unbounded table growth (`PERF-05`) | Caching & exponential backoff work; DB write debouncing and RAF pause fix needed |
| **13. Testing, Docs & Packaging** | **Partially Implemented** | `tests/*.test.ts` (31/31 passing), `README.md`, `INSTALL.md`, `TESTING.md`, `TESTCASE_STATUS_REPORT.md`, `release/*.exe` | No ESLint/Prettier (`QUAL-01`); no code-coverage tool; no React UI or Electron E2E tests | Strong backend unit/edge-case tests and packaging; expand UI/E2E test automation |

---

## D. Code Quality & Linting Findings

### Automated Checks Executed
| Check | Command | Outcome | Notes |
|---|---|---|---|
| TypeScript Typecheck | `npm.cmd run typecheck` (`tsc --noEmit`) | **PASS (0 errors)** | `noUnusedLocals` and `noUnusedParameters` are disabled in `tsconfig.json` |
| Linter (ESLint) | *Not Configured* | **Unable to Execute** | No ESLint config or `lint` script in `package.json` |
| Formatter (Prettier) | *Not Configured* | **Unable to Execute** | No Prettier config or `format` script in `package.json` |
| Unit/Integration Tests | `npm.cmd test` (`vitest run`) | **PASS (4 files, 31/31 tests)** | Completed in 3.43s |
| Dependency Audit (Prod) | `npm.cmd audit --omit=dev` | **FAIL (1 High)** | `zod <4.6.6` (`GHSA-mrhx-c7xc-m3w5`) |
| Dependency Audit (All) | `npm.cmd audit` | **FAIL (31 total: 3C / 14H / 14M)** | Includes `electron@33.4.11`, `electron-builder@25.1.8`, `vitest@2.1.8`, `esbuild@0.24.2`, `zod@3.24.1` |

### Code Quality Issues

| Issue ID | Severity | File & Line | Description | Technical Impact | Recommended Solution |
|---|---|---|---|---|---|
| **QUAL-01** | **Medium** | `package.json:9-21` | No ESLint, Prettier, or pre-commit formatting rules configured. | Style drift, React hook dependency bugs, and unused code go undetected in CI. | Add `eslint` (`@typescript-eslint`, `eslint-plugin-react-hooks`, `eslint-plugin-security`) and `prettier` with `npm run lint` script. |
| **QUAL-02** | **Medium** | `tsconfig.json:9-10`, `ResetSchedule.ts:29-31,53-55`, `tests/providers-notifications.test.ts:207` | `noUnusedLocals: false` and `noUnusedParameters: false` mask dead code (`void y; void m; void d;`, `void vi;`). | Dead variables and imports accumulate silently. | Enable `noUnusedLocals: true` and `noUnusedParameters: true` and remove dead code. |
| ~~**QUAL-03**~~ ✅ **FIXED** (R-05) | ~~**Medium**~~ | ~~`ClaudeProvider.ts:73-166`, `GeminiProvider.ts:51-144`, `CodexProvider.ts:79-172`~~ | ~~~240 lines of duplicated HTTP error-classification and JSON-parsing logic across the 3 provider adapters; `DEFAULT_LOCAL_SETTINGS` duplicated between `MascotApp.tsx:15-39` and `SettingsManager.ts:5-29`.~~ | ~~Fixes applied to one provider (e.g., `sendChat` vs `testConnection`) drift out of sync; settings defaults can diverge.~~ | ~~Extract shared `handleJsonResponse<T>()` helper in `BaseProvider.ts` and move `DEFAULT_SETTINGS` to `src/shared/defaults.ts`.~~ |
| ~~**QUAL-04**~~ ✅ **FIXED** (N-01) | ~~**Medium**~~ | ~~`ClaudeProvider.ts:441`, `GeminiProvider.ts:385`, `CodexProvider.ts:440`~~ | ~~Hardcoded per-token cost multipliers assume a single fixed model per provider (`Sonnet`, `2.0-flash`, `4o-mini`) regardless of `auth.model`.~~ | ~~Estimated USD spend is inaccurate when user switches to Haiku, Gemini Pro, or GPT-4.1/o4-mini.~~ | ~~Maintain a versioned model pricing lookup table keyed by model prefix, returning `0` / `"Unknown pricing"` for unlisted models.~~ |
| ~~**QUAL-05**~~ ✅ **FIXED** (R-05) | ~~**Low**~~ | ~~`ClaudeProvider.ts:40-44`, `CodexProvider.ts:49-53`~~ | ~~Rate-limit header parsing uses `reqLimit ? Number(reqLimit) : null` without `Number.isFinite()` guard.~~ | ~~A malformed non-numeric header yields `NaN`, and `typeof NaN === 'number'` passes downstream checks (`line 409`), corrupting `dailyUsed`/`dailyLimit` calculations.~~ | ~~Parse via helper `parseFiniteNumber(v): number~~ | ~~null` checking `Number.isFinite(n)`.~~ |
| **QUAL-06** | **Low** | `ClaudeProvider.ts:237-248`, `CodexProvider.ts:238-249` | Redundant `if (parsed.success)` nested immediately after early `if (!parsed.success) return ...`. | Unnecessary indentation and dead branch. | Flatten block after early return. |
| **QUAL-07** | **Low** | `ConnectionsTab.tsx:134-135, 402-422` | `Number(dailyLimit)` / `Number(weeklyLimit)` can submit `NaN` or `<= 0`, surfacing raw serialized Zod JSON errors in the feedback banner. | Confusing technical error text for non-technical end users. | Validate numeric bounds cleanly client-side and format Zod errors into human-readable messages on the backend. |

---

## E. Security Audit Findings

Findings are evaluated strictly on trust boundaries, reachable inputs, and concrete security impact.

| Finding ID | Severity | Affected Files & Lines | Vulnerability / Risk Description | Potential Impact | Recommended Remediation |
|---|---|---|---|---|---|
| ~~**SEC-01**~~ ✅ **FIXED** | ~~**High**~~ | ~~`package.json:29, 38-45`, `package-lock.json`~~ | ~~**Vulnerable Dependencies (`zod`, `electron`, build toolchain):** Production runtime ships `zod@3.24.1` (`GHSA-mrhx-c7xc-m3w5`, High: memory exhaustion on constrained collections) and `electron@33.4.11` (High: Chromium/Electron advisories). Dev/build toolchain has 3 Critical advisories in `tar <=8.0.1` (`electron-builder`) and `tinypool <=2.1.1` (`vitest`).~~ | ~~Crafted large API responses could exhaust memory in `zod`; outdated Electron/Chromium increases renderer attack surface; build-machine supply-chain exposure in `tar`/`tinypool`.~~ | ~~Upgrade `zod` (to patched 3.x/4.x release), upgrade `electron` to latest supported stable LTS, and upgrade `electron-builder` (`26.x`) and `vitest` (`>=3.x/5.x`) in CI/dev.~~ |
| ~~**SEC-02**~~ ✅ **FIXED** | ~~**High**~~ | ~~`mascot.html:5-8`, `dashboard.html:5-8`, `src/main/index.ts`~~ | ~~**Weak Production Content-Security-Policy (`'unsafe-inline'` in `script-src` & `localhost:5173` in `connect-src`):** Packaged production HTML retains `script-src 'self' 'unsafe-inline'` and allows `connect-src` to `http://localhost:5173` / `ws://localhost:5173`.~~ | ~~Weakens Electron's defense against XSS if any DOM injection occurs; any unrelated local process listening on `127.0.0.1:5173` could communicate with the packaged renderer.~~ | ~~Enforce strict CSP via `session.defaultSession.webRequest.onHeadersReceived` removing `'unsafe-inline'` from `script-src` and stripping `localhost:5173` whenever `app.isPackaged` is `true`.~~ |
| ~~**SEC-03**~~ ✅ **FIXED** (R-01) | ~~**High**~~ | ~~`src/main/security/CredentialVault.ts:15-19, 56`, `src/renderer/dashboard/DashboardApp.tsx:257-260`~~ | ~~**Predictable Fallback Encryption Key & Misleading UI Indicator:** If `safeStorage.isEncryptionAvailable()` returns `false`, `CredentialVault` silently derives an AES-256-GCM key solely from `os.hostname()`, `os.userInfo().username`, and a hardcoded salt (`'ai-genie-mascot-salt-2026'`). Meanwhile, `DashboardApp.tsx:259` unconditionally renders `"DPAPI Vault Active"`.~~ | ~~Any local process or backup thief who knows the PC hostname and Windows username can trivially derive the key and decrypt all stored API keys from `genie-data.sqlite`, while the UI falsely reassures the user that DPAPI is active.~~ | ~~Allow deterministic fallback **only** in explicit test mode (`VITEST=true`); in production fail closed (refuse saving keys or prompt user) if `safeStorage` is unavailable; render `snapshot.encryptionStatus.mechanism` dynamically in `DashboardApp.tsx`.~~ |
| ~~**SEC-04**~~ ✅ **FIXED** (R-04) | ~~**Medium**~~ | ~~`src/main/index.ts:212-238, 313-361`~~ | ~~**Incomplete IPC Validation & Missing Sender Verification:** `window:open-dashboard`, `analytics:export`, `mascot:trigger-animation`, and `app:open-external` lack Zod validation; none of the IPC handlers verify `event.senderFrame?.url` originates from the app's own renderer (`file://` or dev server). Also `analytics:export` CSV writer does not sanitize formula prefixes if string columns are added later.~~ | ~~A compromised sub-frame or unexpected navigation could invoke privileged IPC handlers (`database:reset`, `providers:disconnect`, `analytics:export`).~~ | ~~Add a centralized `assertTrustedSender(event)` check on all `ipcMain.handle`/`on` registrations and Zod-validate every IPC argument (`tab`, `format`, `MascotEventPayload`, `url`).~~ |
| ~~**SEC-05**~~ ✅ **FIXED** (R-04) | ~~**Medium**~~ | ~~`src/main/security/Logger.ts:4-12`~~ | ~~**Incomplete Secret Redaction Pattern (`ya29.*` Google OAuth Tokens):** `SECRET_PATTERNS` redacts `sk-ant-*`, `sk-*`, `AIza*`, and `Bearer *`, but omits Google OAuth2 access tokens (`ya29.[A-Za-z0-9._-]+`), which are explicitly accepted in `ConnectionsTab.tsx:340`.~~ | ~~If a Google OAuth token appears in an error message or exception stack without a `Bearer ` prefix, it can be written in plaintext to `%APPDATA%\AI Genie Mascot\logs\genie.log`.~~ | ~~Add `{ regex: /ya29\.[0-9A-Za-z\-_.]+/g, replacement: 'ya29.[REDACTED]' }` and `{ regex: /x-(?:api|goog-api)-key["'\s:=]+[^\s"',}]+/gi, replacement: 'x-api-key=[REDACTED]' }` to `SECRET_PATTERNS`.~~ |
| ~~**SEC-06**~~ ✅ **FIXED** | ~~**Medium**~~ | ~~`package.json:73-76`, `release/*.exe`~~ | ~~**Unsigned Windows Executables & Disabled `signAndEditExecutable`:** Packaged `.exe` installer and portable binary are unsigned and skip executable resource signing/editing.~~ | ~~Windows Defender SmartScreen blocks/warns end users on download; users cannot cryptographically verify binary publisher integrity.~~ | ~~Sign release artifacts via Authenticode (e.g., Azure Trusted Signing / EV cert) in CI and re-enable `signAndEditExecutable: true` on a signing host.~~ |
| ~~**SEC-07**~~ ✅ **FIXED** (N-10) | ~~**Low**~~ | ~~`src/main/database/DatabaseService.ts:150-213`~~ | ~~**Unencrypted Chat History & Usage Logs at Rest:** While API credentials are encrypted via DPAPI, `chat_messages` (which may contain sensitive user prompts/code) and `usage_records` are stored in plaintext SQLite on disk.~~ | ~~Another local process running under the same user account or unencrypted disk backups can read conversation history directly.~~ | ~~Consider optional encryption of `chat_messages.content` via `CredentialVault` (Windows DPAPI) or SQLCipher if handling confidential enterprise prompts.~~ |
| **SEC-08** | **Informational** | `src/main/windows/WindowManager.ts:19-26, 74-83` | **Good External URL Allowlist & Zero SQL Injection:** All SQL queries use parameterized bindings (`?`), `nodeIntegration: false`, `contextIsolation: true`, `sandbox: true`, permission requests are denied (`index.ts:370`), and `openSafeExternal` restricts `shell.openExternal` to `https:` + 6 official provider hostnames. | Strong baseline defense against SQLi, RCE via renderer, and arbitrary protocol handler execution (`file://`, `ms-msdt://`, etc.). | Maintain allowlist and add unit tests covering `openSafeExternal` rejection of `javascript:`, `file:`, and non-whitelisted HTTPS hosts. |

---

## F. Performance & Scalability Findings

| Issue ID | Severity | File & Line | Bottleneck / Risk | Impact | Recommended Optimization |
|---|---|---|---|---|---|
| ~~**PERF-01**~~ ✅ **FIXED** | ~~**High**~~ | ~~`src/main/database/DatabaseService.ts:297-309`~~ | ~~**Synchronous Full-Database Export & Disk Flush on Every Write:** `persist()` calls `this.db.export()` + `fs.writeFileSync` + `fs.renameSync` synchronously on every single row insert/update.~~ | ~~Syncing 3 providers triggers 6+ synchronous full-file rewrites on the Electron main thread; as DB grows (chat + history), this causes UI stutter and excessive SSD writes.~~ | ~~Debounce `persist()` (e.g., 500ms coalescing timer) with `fs.promises.writeFile` async writes, retaining synchronous flush only in `close()` / `before-quit` / `uncaughtException`.~~ |
| ~~**PERF-02**~~ ✅ **FIXED** (N-15) | ~~**Medium**~~ | ~~`src/renderer/mascot/MagicParticlesCanvas.tsx:154-274`, `WindowManager.ts:154`~~ | ~~**Active 60fps `requestAnimationFrame` When Paused + Expensive `shadowBlur`:** `tick()` re-schedules RAF 60 times/sec even when `pausedRef.current === true`; `ctx.shadowBlur` causes costly CPU blur passes per particle; `backgroundThrottling: false` prevents OS throttling when hidden behind full-screen apps.~~ | ~~Unnecessary idle CPU/GPU wakeups and laptop battery drain.~~ | ~~Cancel RAF when `paused` is true (depend on `paused` in effect); pre-render glowing particle sprites to offscreen canvas instead of per-frame `shadowBlur`; cap ambient loop to 30fps when idle.~~ |
| ~~**PERF-03**~~ ✅ **FIXED** (N-15) | ~~**Medium**~~ | ~~`vite.config.ts:15-24`, `DashboardApp.tsx:28-32`~~ | ~~**Large Eager Dashboard Bundle (`490.22 kB` + `264.23 kB` shared chunk):** Recharts, Framer Motion, and all 5 tabs load eagerly even when the user opens Quick Chat or Connections.~~ | ~~Slower cold startup of the Dashboard window and higher renderer RAM footprint.~~ | ~~Lazy-load `AnalyticsTab`, `OverviewTab`, `QuickChatTab`, `SettingsTab` via `React.lazy` + configure `rollupOptions.output.manualChunks` for `recharts` and `framer-motion`.~~ |
| **PERF-04** | **Low** | `package.json:60, 65`, `DashboardApp.tsx:67-70`, `AnalyticsEngine.ts:39-44`, `NotificationManager.ts:41` | **Minor Packaging & Query Redundancies:** `sql-wasm.wasm` is bundled twice (inside `app.asar` via `files` and unpacked via `extraResources`, ~650 KB duplicate); `DashboardApp` issues an extra `getProviderConfigs()` IPC call on every `dashboard-updated` event; `AnalyticsEngine`/`NotificationManager` re-query `provider_configs` per provider. | Slightly larger installer (~650 KB) and avoidable IPC/SQLite churn. | Remove `node_modules/sql.js/dist/sql-wasm.wasm` from `files` (keep `extraResources`), embed `providerConfigs` or update selectively, and pass pre-fetched rows into `NotificationManager`. |
| ~~**PERF-05**~~ ✅ **FIXED** (N-10) | ~~**Low**~~ | ~~`DatabaseService.ts:150-207`~~ | ~~**Unbounded Table Growth:** Only `quota_snapshots` has retention pruning (`LIMIT 100`). `usage_records`, `notification_history`, and `chat_messages` grow indefinitely.~~ | ~~Because `sql.js` holds the entire SQLite DB in RAM, years of chat logs and usage records will increase memory footprint linearly.~~ | ~~Add configurable retention pruning (e.g., retain 90–365 days of `usage_records`, latest 200 `notification_history`, and archive/prune old `chat_messages`).~~ |

---

## G. Bug & Functional Defect Report

| Bug ID | Severity | File & Line | Reproducible Scenario | Expected Behavior | Actual Behavior & Impact |
|---|---|---|---|---|---|
| ~~**BUG-01**~~ ✅ **FIXED** | ~~**High**~~ | ~~`src/main/index.ts:246-253`~~ | ~~1. Open Settings → click **Reset Database**.<br>2. Change Genie size, theme, or notification thresholds afterwards.~~ | ~~`WindowManager` and `NotificationManager` immediately reflect reset defaults and subsequent setting updates.~~ | ~~`ipcMain.handle('database:reset')` executes `settingsManager = new SettingsManager(db)`, replacing the module binding while `WindowManager` (`line 381`) and `NotificationManager` (`line 387`) still hold references to the **old stale `SettingsManager` instance** until app restart.~~ |
| ~~**BUG-02**~~ ✅ **FIXED** (R-02) | ~~**Medium**~~ | ~~`src/main/database/DatabaseService.ts:696-700`, `ProviderManager.ts:299`~~ | ~~1. Exchange > 60 messages in Quick AI Chat with any provider.<br>2. Send message #61.~~ | ~~UI shows the latest 60 messages and sends the most recent 10 turns as model context.~~ | ~~`SELECT * FROM chat_messages WHERE provider_id = ? ORDER BY created_at ASC LIMIT ?` returns the **oldest** 60 rows (and oldest 16 rows for AI context). New messages silently disappear from the chat history and LLM context once limit is exceeded!~~ |
| ~~**BUG-03**~~ ✅ **FIXED** (R-03) | ~~**Medium**~~ | ~~`src/renderer/dashboard/components/ConnectionsTab.tsx:95-111`, `DashboardApp.tsx:67-70`~~ | ~~1. Open **AI Connections** and begin typing an API key or quota limit.<br>2. Background polling timer fires `event:dashboard-updated`.~~ | ~~In-progress user input remains untouched in the form.~~ | ~~`DashboardApp` re-fetches `configs` (new object reference), triggering `ConnectionsTab`'s `useEffect([selected, activeConfig])`, which **wipes `apiKey`, `adminKey`, edits, and `feedback` mid-typing**.~~ |
| ~~**BUG-04**~~ ✅ **FIXED** (R-05) | ~~**Medium**~~ | ~~`src/main/providers/ClaudeProvider.ts:344-397`, `GeminiProvider.ts:306-365`, `CodexProvider.ts:344-400`, `ProviderManager.ts:315-325`~~ | ~~1. Connect a provider with a key that later expires.<br>2. Send a prompt in Quick AI Chat.~~ | ~~Provider status transitions to `'expired'`, Dashboard updates immediately, and an `auth_expired` notification fires.~~ | ~~`ProviderManager.sendQuickChat` updates DB status to `'expired'` (`line 318`) but returns without building/broadcasting `snapshot` or calling `notifications.evaluateSnapshot()`. Also `sendChat` does not pass `retryBaseDelayMs` or wrap `response.json()` parse errors consistently.~~ |
| ~~**BUG-05**~~ ✅ **FIXED** (N-12) | ~~**Medium**~~ | ~~`src/shared/i18n.ts:63-174`, `src/renderer/dashboard/components/*.tsx`, `MenuAndTray.ts`~~ | ~~1. Change Language in Settings from English to Spanish, Japanese, or Hindi.~~ | ~~Entire Dashboard, Settings, Mascot bubbles, and Context Menu localize to the selected language.~~ | ~~Only the top bar and sidebar labels in `DashboardApp.tsx` change; all 5 tab bodies, Mascot speech bubbles, and Context Menu items remain hardcoded in English, and `de`/`ja`/`hi`/`fr` omit ~12 keys in `i18n.ts`.~~ |
| ~~**BUG-06**~~ ✅ **FIXED** (N-16) | ~~**Low**~~ | ~~`src/main/windows/MenuAndTray.ts:138-144`~~ | ~~Right-click Genie → click **Animation Settings** vs **Notification Settings**.~~ | ~~Navigates directly to the Animation or Notification settings section.~~ | ~~Both menu items send `'settings'` with no section anchor/scroll target.~~ |
| **BUG-07** | **Low** | `src/main/providers/ClaudeProvider.ts:263, 268`, `CodexProvider.ts:264` | Sync an Anthropic or OpenAI Admin API key where the API returns multi-day buckets in reverse chronological order or grouped by model. | `dailyUsed` reflects the most recent bucket and `requestsCount` reflects true request counts (or `0`/unknown if unavailable). | `latestDayTokens = total` blindly takes the last array element (wrong if buckets are sorted descending), and `ClaudeProvider` sets `requestsCount: Math.max(1, bucket.results.length)` (conflating model-group count with HTTP request count). |
| **BUG-08** | **Low** | `src/renderer/mascot/MascotApp.tsx:53-56, 146-151, 173-207` | Reload or unmount `MascotApp` while timers are pending. | All timers (`animResetTimerRef`, `bubbleTimerRef`, `longPressTimerRef`, `clickClassifierRef`, blink/expression timeouts) are cleared cleanly. | Several timeout handles are not cleared in cleanup functions, risking stale state updates on unmount/reload. |
| ~~**BUG-09**~~ ✅ **FIXED** (N-16) | ~~**Low**~~ | ~~`src/renderer/dashboard/components/SettingsTab.tsx:326-371`~~ | ~~User wants to set a custom weekly threshold (e.g., `80%`) or reset Genie position to default via Settings UI.~~ | ~~Settings provides custom threshold input and a "Reset Genie Position" button.~~ | ~~Only fixed `[50, 75, 90, 100]` toggle buttons exist and no position reset button is present in `SettingsTab.tsx`.~~ |
| ~~**BUG-10**~~ ✅ **FIXED** (R-11) | ~~**Low**~~ | ~~`src/main/analytics/ResetSchedule.ts:80-88`~~ | ~~User selects `rolling_24h` reset schedule.~~ | ~~Next reset reflects expiration of the oldest active usage record (`oldestRecord + 24h`) or displays `"Continuous 24h Rolling"`.~~ | ~~Returns `new Date(now.getTime() + 60 * 60 * 1000)` (always displays `"in 60m"` regardless of actual usage timestamps).~~ |

---

## H. Testing & Coverage Assessment

### Executed Verification Summary
- **`npm.cmd run typecheck`**: Executed — **PASS** (`0` errors).
- **`npm.cmd test` (`vitest run`)**: Executed — **PASS** (`4` test files, `31 / 31` tests passed in `3.43s`):
  - `tests/security.test.ts` (`3` tests): Vault encrypt/decrypt, masking, secret redaction (`sk-ant-*`, `AIza*`, `Bearer`).
  - `tests/database-analytics.test.ts` (`3` tests): Provenance classification, weekly analytics, reset schedule calculations.
  - `tests/providers-notifications.test.ts` (`5` tests): Reset header parsing, Gemini header auth, Anthropic Admin API, Codex rate-limit headers, threshold deduplication & renewal.
  - `tests/edge-cases.test.ts` (`20` tests): Automated coverage for `TC-01` through `TC-20` (offline cache preservation, auth expiry, unavailable quota, backoff retries, HTTP 503, sleep/resume polling, clock jump, multi-monitor bounds, resolution shrink, crash persistence, DB corruption quarantine, invalid JSON/schema, token expiry during refresh, disconnect purge, incomplete weekly analytics, startup toggle).
- **Code Coverage Measurement**: **Unable to Verify** — `@vitest/coverage-v8` / `@vitest/coverage-istanbul` is not installed in `devDependencies`, so line/branch coverage percentages could not be generated without modifying dependencies.

### Missing Critical Test Scenarios
1. **Partly addressed (R-04):** the sender allowlist and every IPC payload schema are unit-tested, but the handlers in `index.ts` still are not. *Original finding:* **IPC & Main Process Integration Tests:** No automated test exercises `src/main/index.ts` IPC handlers (would have caught `BUG-01` in `database:reset` and missing IPC input validation in `SEC-04`).
2. ✅ **Added (R-02).** ~~**Chat History Boundary & Pagination Tests:** No test inserts > 60 chat messages (would have caught `BUG-02`'s `ORDER BY ASC LIMIT 60` bug).~~
3. ✅ **Added (R-05).** ~~**Quick Chat Error & Auth-Expiry Tests:** `ProviderManager.sendQuickChat()` failure/401/malformed-JSON paths are untested (`BUG-04`).~~
4. **Partly added (N-17):** `tests/components/` now covers `ConnectionsTab` (including the `BUG-03` case), `QuickChatTab` and `SettingsTab`; `OverviewTab`, `AnalyticsTab` and `MascotApp` still have none. *Original finding:* **React UI Component Tests (`@testing-library/react`):** Zero component tests for `ConnectionsTab` (would have caught `BUG-03` form wipe), `OverviewTab`, `AnalyticsTab`, `QuickChatTab`, `SettingsTab`, or `MascotApp`.
5. ✅ **Added (N-17, `tests/e2e/smoke.spec.ts`).** ~~**Electron E2E Tests (Playwright for Electron):** No automated verification of transparent window hit-testing (`setIgnoreMouseEvents`), real Windows DPAPI `safeStorage` roundtrip inside Electron, or System Tray interactions.~~
6. **Security Unit Tests:** No tests for `openSafeExternal()` URL allowlist rejection or CSV export escaping. ~~`ya29.*` Google OAuth redaction~~ ✅ tested since R-04.

---

## I. Architecture & Maintainability Review

### Architectural Strengths
- **Clean Layered Separation:** Clear boundaries between `src/shared` (contracts), `src/main` (OS, DB, crypto, HTTP, analytics), `src/preload` (narrow typed bridge), and `src/renderer` (two isolated React bundles).
- **Dependency Injection Ready:** `DatabaseService` supports in-memory SQLite (`init(null)`), providers accept injectable `fetchImpl`, `CredentialVault` accepts injectable `SafeStorageBackend`, and `NotificationManager` accepts injectable `NotificationTransport` — enabling fast, deterministic unit testing.
- **Pure Testable Domain Helpers:** `ScreenBoundsHelper.ts`, `PollingController.ts`, `ResetSchedule.ts`, and `ClickClassifier.ts` cleanly isolate pure logic from Electron runtime APIs.

### Architectural Weaknesses & Recommendations
1. **Still open, and larger now (N-06–N-17 added chat, hotkey, context and E2E wiring).** *Original finding:* **Monolithic Composition Root (`src/main/index.ts` — 485 lines):** Mixes lifecycle bootstrap, crash handlers, polling setup, CSV/JSON file export formatting, and 24 IPC handler registrations in one file with mutable module-level singletons (`let settingsManager`, which directly caused `BUG-01`).
   - *Recommendation:* Split into `src/main/ipc/registerIpc.ts`, `src/main/export/ReportExporter.ts`, and an immutable `AppContainer` dependency container; add `settingsManager.reload()` instead of reassigning references.
2. ✅ **Addressed (R-05, `handleJsonResponse()` / `chatFailure()` in `BaseProvider.ts`).** ~~**Duplicated Provider Adapter Boilerplate:** All three adapters duplicate HTTP status mapping, JSON parsing, and cost calculation.
   - *Recommendation:* Introduce an abstract `HttpProviderBase` helper in `BaseProvider.ts` for shared response validation and error normalization.~~
3. ✅ **Addressed** (`src/shared/defaults.ts`, `modelCatalog.ts`, `pricing.ts`). ~~**Missing Shared Domain Constants Module:** `DEFAULT_SETTINGS`, model catalogs, and model pricing live separately in `SettingsManager.ts`, `MascotApp.tsx`, `ConnectionsTab.tsx`, and provider files.
   - *Recommendation:* Centralize into `src/shared/constants.ts`.~~
4. ✅ **Addressed (N-11, `src/main/database/migrations.ts`).** ~~**No Schema Versioning / Forward Migration Strategy in `DatabaseService.ts`:** `runMigrations()` relies solely on `CREATE TABLE IF NOT EXISTS`. Future column additions will require `PRAGMA user_version` incremental migrations.
   - *Recommendation:* Introduce a `PRAGMA user_version` migration runner before v1.1.0.~~

---

## J. Dependency & Configuration Review

| Package / Config | Current | Status / Finding | Recommendation |
|---|---|---|---|
| ~~`zod` (prod)~~ ✅ **FIXED** | ~~`^3.24.1`~~ → `^4.6.7` | ~~**High CVE** (`GHSA-mrhx-c7xc-m3w5`)~~ | ~~Upgrade to patched release (`4.6.7+` or backported fix if available) and validate schema compatibility.~~ |
| ~~`electron` (dev/runtime)~~ ✅ **FIXED** | ~~`^33.3.1` (`33.4.11`)~~ → `^45.7.0` | ~~**High CVEs** (older Chromium branch)~~ | ~~Upgrade to latest supported Electron stable release and re-test transparent frameless windows + DPAPI.~~ |
| ~~`electron-builder` (dev)~~ ✅ **FIXED** | ~~`^25.1.8`~~ → `^26.18.0` (`tar` `^8.1.9`) | ~~**Critical transitive CVEs** (`tar <=8.0.1`)~~ | ~~Upgrade to `electron-builder@^26.18.0` for patched build toolchain.~~ |
| ~~`vitest` (dev)~~ ✅ **FIXED** | ~~`^2.1.8`~~ → `^5.1.2` | ~~**Critical transitive CVEs** (`tinypool <=2.1.1`)~~ | ~~Upgrade to latest patched `vitest` + add `@vitest/coverage-v8`.~~ |
| `recharts` (prod) | `^2.15.0` | Deprecated v2 branch (`npm warn` during install); large bundle | Plan migration to Recharts v3 or lazy-load chart components. |
| ~~`esbuild` (dev)~~ ✅ **FIXED** | ~~`^0.24.2`~~ → `^0.28.2` | ~~**Moderate CVE** (dev server)~~ | ~~Upgrade to `esbuild@^0.25+` / `0.28.2`.~~ |
| ~~`package.json` `build.win`~~ ✅ **FIXED** | ~~`signAndEditExecutable: false`~~ → `true` | ~~Unsigned binaries; `.exe` icon resource skipped~~ | ~~Enable Authenticode signing + `signAndEditExecutable: true` in CI.~~ |
| ~~`package.json` `build.files`~~ ✅ **FIXED** | ~~Includes `sql-wasm.wasm` + `extraResources`~~ → `sql-wasm.wasm` only in `extraResources` (`!node_modules/sql.js/dist/*.wasm`, `!**/*.map`) | ~~Duplicate ~650 KB WASM copy in ASAR & resources~~ | ~~Remove `node_modules/sql.js/dist/sql-wasm.wasm` from `files`.~~ |
| `tsconfig.json` | `noUnusedLocals: false` | Suppresses dead-code detection | Set `noUnusedLocals: true` and `noUnusedParameters: true`. |
| ~~`scripts/build-electron.mjs`~~ ✅ **FIXED** | ~~`sourcemap: true`~~ → `sourcemap: isWatch` | ~~Production `.js.map` files bundled inside `dist-electron`~~ | ~~Set `sourcemap: isWatch` (or exclude `*.map` in `package.json` `build.files`) for cleaner production packages.~~ |

---

## K. Production Readiness Checklist

| Category | Item | Status | Notes |
|---|---|---|---|
| **Security** | `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` | **PASS** | Enforced on both Mascot & Dashboard windows |
| **Security** | Strict production CSP (no `'unsafe-inline'` script, no `localhost`) | **PASS** | ~~Fix `SEC-02`~~ ✅ Fixed |
| **Security** | OS credential storage without weak silent fallback | **PASS** | ~~Fix `SEC-03`~~ ✅ Fixed (R-01) |
| **Security** | Zero High/Critical runtime dependency CVEs | **PASS** | ~~Fix `SEC-01` (`zod`, `electron`)~~ ✅ Fixed |
| **Security** | Complete secret redaction in logs (incl. `ya29.*`) | **PASS** | ~~Fix `SEC-05`~~ ✅ Fixed (R-04) |
| **Security** | IPC sender & payload validation on all channels | **PASS** | ~~Fix `SEC-04`~~ ✅ Fixed (R-04: `secureHandle`/`secureOn` + Zod) |
| **Security** | Signed Windows `.exe` installer & portable executable | **PASS** | ~~Fix `SEC-06`~~ ✅ Fixed (Azure Trusted Signing / EV CI pipeline + `signAndEditExecutable: true`) |
| **Reliability** | Atomic DB writes & corruption quarantine/recovery | **PASS** | Verified in `TC-14`, `TC-15` |
| **Reliability** | Safe `database:reset` without stale references | **PASS** | ~~Fix `BUG-01`~~ ✅ Fixed |
| **Reliability** | PC sleep/resume polling & multi-monitor resolution handling | **PASS** | Verified in `TC-07`, `TC-11`–`TC-13` |
| **Functionality** | Quick Chat displays latest messages (>60 turns) | **PASS** | ~~Fix `BUG-02`~~ ✅ Fixed (R-02) |
| **Functionality** | Connections form preserves edits during background sync | **PASS** | ~~Fix `BUG-03`~~ ✅ Fixed (R-03), covered by an RTL test |
| **Functionality** | Complete multi-language UI translation | **PASS** | ~~Fix `BUG-05`~~ ✅ Fixed (N-12); main-process data strings (provenance notes, provider errors, reset labels) are still English |
| **Performance** | Debounced async SQLite persistence & paused RAF stop | **PASS** | ~~Fix `PERF-01`~~ ✅ Fixed; ~~Fix `PERF-02`~~ ✅ Fixed (N-15) |
| **Testing** | Unit & edge-case suite green | **PASS** | 170 / 170 passing on 2026-12-24 (`npm.cmd test`; current count in `TESTING.md`); 31/31 on the audit date |
| **Testing** | Linting, code coverage reporting, UI & E2E tests | **PARTIAL** | ~~RTL & Playwright E2E~~ ✅ Added (N-17); ESLint and coverage still missing |
| **Deployment** | Automated CI/CD build, test, audit, sign, and release pipeline | **PARTIAL** | `.github/workflows/release-win-signed.yml` runs typecheck, tests, the i18n check, the doc-metrics check, signing and verification; no `npm audit` or lint step yet |

---

## L. Prioritized Remediation Roadmap

### P0 – Critical (Must Fix Immediately)
1. ~~**Fix `database:reset` Stale `SettingsManager` Reference (`BUG-01`)** — *Complexity: Low* | *Modules:* `src/main/settings/SettingsManager.ts`, `src/main/index.ts`. Add `settingsManager.reload()` instead of reassigning `settingsManager = new SettingsManager(db)`.~~ ✅ **FIXED**
2. ~~**Eliminate Predictable Fallback Key in Production (`SEC-03`)** — *Complexity: Low* | *Modules:* `src/main/security/CredentialVault.ts`, `src/renderer/dashboard/DashboardApp.tsx`. Restrict deterministic AES fallback to test mode only; bind UI vault badge dynamically to `snapshot.encryptionStatus.mechanism`.~~ ✅ **FIXED** (R-01)
3. ~~**Harden Production Content-Security-Policy (`SEC-02`)** — *Complexity: Low* | *Modules:* `mascot.html`, `dashboard.html`, `src/main/index.ts`. Remove `'unsafe-inline'` from `script-src` and strip `http://localhost:5173` / `ws://localhost:5173` in packaged builds via `webRequest.onHeadersReceived`.~~ ✅ **FIXED**

### P1 – High (Must Fix Before Production Release)
4. ~~**Fix Inverted SQL Query in `getChatMessages` (`BUG-02`)** — *Complexity: Low* | *Modules:* `src/main/database/DatabaseService.ts`. Query `ORDER BY created_at DESC LIMIT ?` wrapped in an outer `ORDER BY created_at ASC` (or reverse in JS) so the latest 60 messages and latest 10 context turns are always returned.~~ ✅ **FIXED** (R-02)
5. ~~**Fix `ConnectionsTab` Form Wipe on Background Sync (`BUG-03`)** — *Complexity: Low* | *Modules:* `src/renderer/dashboard/components/ConnectionsTab.tsx`. Initialize form state only when `selected` changes or after explicit Save/Disconnect (track dirty state).~~ ✅ **FIXED** (R-03)
6. ~~**Upgrade Vulnerable Runtime & Build Dependencies (`SEC-01`)** — *Complexity: Medium* | *Modules:* `package.json`, `package-lock.json`, `src/shared/schemas.ts`. Upgrade `zod`, `electron`, `electron-builder`, `vitest`, and `esbuild`; re-verify all tests and Windows packaging.~~ ✅ **FIXED**
7. ~~**Add `ya29.*` Secret Redaction & IPC Sender/Payload Validation (`SEC-04`, `SEC-05`)** — *Complexity: Low* | *Modules:* `src/main/security/Logger.ts`, `src/main/index.ts`.~~ ✅ **FIXED** (R-04)
8. ~~**Debounce Async SQLite Persistence (`PERF-01`)** — *Complexity: Medium* | *Modules:* `src/main/database/DatabaseService.ts`. Coalesce rapid writes into a 500ms async flush with synchronous flush on shutdown/crash.~~ ✅ **FIXED**
9. ~~**Enable Authenticode Code Signing for Windows Releases (`SEC-06`)** — *Complexity: Medium* | *Modules:* `package.json`, CI pipeline. Sign NSIS Setup & Portable `.exe` and re-enable `signAndEditExecutable: true`.~~ ✅ **FIXED**

### P2 – Medium (Next Development Cycle)
10. ~~**Unify `sendChat` Error Handling & Auth-Expiry Broadcast (`BUG-04`, `QUAL-03`)** — *Complexity: Medium* | *Modules:* `src/main/providers/*`. Extract shared HTTP validation helper, update Dashboard & notifications immediately when `sendChat` hits 401/403, and replace hardcoded model pricing (`QUAL-04`).~~ ✅ **FIXED** (R-05, N-01)
11. ~~**Complete Full i18n Localization Across All Components (`BUG-05`)** — *Complexity: Medium* | *Modules:* `src/shared/i18n.ts`, `src/renderer/dashboard/components/*`, `MascotApp.tsx`, `MenuAndTray.ts`.~~ ✅ **FIXED** (N-12)
12. **Add ESLint, Prettier, `noUnusedLocals`, and Coverage Tooling (`QUAL-01`, `QUAL-02`)** — *Complexity: Low* | *Modules:* `package.json`, `tsconfig.json`, ESLint/Prettier config.
13. ~~**Optimize Canvas Idle CPU & Dashboard Bundle Splitting (`PERF-02`, `PERF-03`)** — *Complexity: Medium* | *Modules:* `MagicParticlesCanvas.tsx`, `DashboardApp.tsx`, `vite.config.ts`. Stop RAF when paused, remove per-particle `shadowBlur`, lazy-load Recharts tabs.~~ ✅ **FIXED** (N-15)
14. ~~**Add React Component Tests & Electron Playwright E2E Suite** — *Complexity: High* | *Modules:* `tests/`, CI workflow.~~ ✅ **FIXED** (N-17; the E2E suite runs locally, not yet in CI)
15. ~~**Add `PRAGMA user_version` SQLite Migrations & Data Retention Pruning (`PERF-05`)** — *Complexity: Medium* | *Modules:* `DatabaseService.ts`.~~ ✅ **FIXED** (N-10, N-11)

### P3 – Low (Long-Term Improvements)
16. **Fix Minor Functional & Polish Issues (`BUG-06`–`BUG-10`, `QUAL-05`–`QUAL-07`, `PERF-04`)** — *Partly fixed:* `BUG-06`, `BUG-09` (N-16), `BUG-10` (R-11), `QUAL-05` (R-05) and the duplicate `sql-wasm.wasm` are done; `BUG-07`, `BUG-08`, `QUAL-06`, `QUAL-07` and the `getProviderConfigs()` churn remain. *Original item:* — *Complexity: Low* | *Modules:* `MenuAndTray.ts`, `SettingsTab.tsx`, `ClaudeProvider.ts`, `CodexProvider.ts`, `MascotApp.tsx`, `ResetSchedule.ts`, `package.json`. Deep-link Animation/Notification settings sections, add Genie position reset button & custom threshold input, fix descending Admin bucket sort & `NaN` header parsing, clean up unmount timers, and remove duplicate `sql-wasm.wasm` from `build.files`.
17. **Interactive OAuth 2.0 PKCE Flow for Google Cloud Monitoring & Optional Chat Encryption at Rest (`SEC-07`)** — *Partly fixed:* chat encryption at rest shipped (N-10); the OAuth PKCE flow is still open. *Original item:* — *Complexity: High* | *Modules:* `src/main/providers/`, `src/main/security/`.

---

## M. Final Assessment

- **Overall Codebase Health Rating:** **7.4 / 10**
- **Roadmap Implementation Accuracy:** **~82% Fully Complete / 18% Partially Implemented** (All 13 major roadmap areas have working implementations; partial marks stem from incomplete i18n propagation, manual token entry vs interactive OAuth, and targeted defects identified above.)
- **Findings Count by Severity:**
  - **Critical:** `0` confirmed runtime source vulnerabilities *(3 Critical transitive advisories in dev/build toolchain `tar` & `tinypool` reported under `SEC-01`)*
  - **High:** `5` (`SEC-01`, `SEC-02`, `SEC-03`, `PERF-01`, `BUG-01`)
  - **Medium:** `12` (`SEC-04`, `SEC-05`, `SEC-06`, `PERF-02`, `PERF-03`, `BUG-02`, `BUG-03`, `BUG-04`, `BUG-05`, `QUAL-01`, `QUAL-02`, `QUAL-03`, `QUAL-04` — 13 items total; grouped cleanly in sections D–G)
  - **Low:** `11` (`SEC-07`, `PERF-04`, `PERF-05`, `BUG-06`–`BUG-10`, `QUAL-05`–`QUAL-07`)
  - **Informational:** `1` (`SEC-08`)
- **Critical Blockers Before Public Production Release:**
  1. ~~`BUG-01` (`database:reset` stale `SettingsManager` reference)~~ ✅ **FIXED**
  2. ~~`BUG-02` (Quick Chat `ORDER BY ASC LIMIT 60` dropping recent messages)~~ ✅ **FIXED** (R-02)
  3. ~~`BUG-03` (`ConnectionsTab` form reset during background polling)~~ ✅ **FIXED** (R-03)
  4. ~~`SEC-01`~~ / ~~`SEC-02`~~ / ~~`SEC-03`~~ / ~~`SEC-06`~~ (~~`zod`/`electron` updates~~ ✅, ~~strict production CSP~~ ✅, ~~DPAPI fail-closed behavior~~ ✅, and ~~Windows Authenticode signing~~ ✅)
  - **Update 2026-12-24:** all listed blockers are closed. This document does not re-rate the verdict below; that needs a fresh audit.
- **Production Readiness Verdict:** **NOT READY FOR PUBLIC GA — READY FOR INTERNAL BETA** (Upgradeable to **Production Ready** quickly: all P0 and P1 source fixes are low-to-medium complexity and localized to ~10 files).
- **Recommended Next Steps:**
  1. ~~Execute **P0 & P1** fixes (`BUG-01`, `BUG-02`, `BUG-03`, `SEC-01`–`SEC-05`, `PERF-01`) and add regression tests for each.~~ ✅ **Done** (regression tests in `tests/audit-fixes.test.ts` and `tests/release-blockers.test.ts`)
  2. Introduce ESLint + Prettier + GitHub Actions CI (`typecheck` → `lint` → `test --coverage` → `npm audit` → signed `electron-builder`). *Partly done:* the CI workflow runs typecheck, tests, the i18n and doc-metrics checks and signed packaging; lint, coverage and `npm audit` are still missing.
  3. Re-run this audit checklist to verify closure of all P0/P1 findings prior to publishing v1.0.0 GA.
