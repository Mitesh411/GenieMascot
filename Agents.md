# Agents.md — AI Genie Mascot Engineering & Agent Handbook

This document is the authoritative context guide for AI coding agents and human engineers working on **AI Genie Mascot** (`ai-genie-mascot`), a Windows 10/11 Electron + React + TypeScript desktop companion integrating **Anthropic Claude**, **Google Gemini**, and **OpenAI Codex**.

---

## 1. Project Snapshot

- **App Type:** Windows Desktop Application (`.exe` NSIS Installer + Standalone Portable `.exe`)
- **Runtime & UI:** Electron `45.x`, React `18`, TypeScript `5.7`, Vite `8`, Tailwind CSS `3`, Framer Motion `11`, Recharts `2`, Lucide React
- **Main/Preload Bundler:** `esbuild` via `scripts/build-electron.mjs` (CommonJS output in `dist-electron/`)
- **Database:** SQLite3 compiled to WebAssembly (`sql.js 1.12.0`) — zero native C++ rebuilds required; persisted atomically to `%APPDATA%\AI Genie Mascot\genie-data.sqlite`
- **Validation & Security:** `zod` `4.x`, Electron `safeStorage` (Windows DPAPI), sandboxed `contextBridge` preload
- **Testing:** Vitest `5` (`tests/*.test.ts` — 8 suites, 69 tests)
- **Packaging:** `electron-builder` (`release/AI-Genie-Mascot-1.0.0-Setup.exe`, `release/AI-Genie-Mascot-1.0.0-Portable.exe`, `release/win-unpacked/AI Genie Mascot.exe`)

---

## 2. Repository Map

```text
├── mascot.html                          # Transparent floating mascot renderer entry
├── dashboard.html                       # Floating Usage Dashboard renderer entry
├── package.json                         # Scripts, dependencies, electron-builder config
├── vite.config.ts                       # Dual-entry Vite renderer build (mascot + dashboard)
├── vitest.config.ts                     # Node-environment Vitest config + path aliases
├── tsconfig.json                        # Strict TypeScript config (@shared, @main, @renderer)
├── scripts/
│   ├── build-electron.mjs               # Bundles src/main/index.ts & src/preload/index.ts
│   └── generate-icons.mjs               # Pure-Node generator for build/icon.ico & assets/*.png
├── src/
│   ├── shared/
│   │   ├── types.ts                     # All shared DTOs & GenieIPCBridge contract
│   │   ├── schemas.ts                   # Zod schemas for IPC inputs & external API responses
│   │   ├── i18n.ts                      # Multi-language dictionary (en, es, fr, de, ja, hi)
│   │   └── sql-js.d.ts                  # Type declarations for sql.js
│   ├── preload/
│   │   └── index.ts                     # Sandboxed contextBridge exposing window.genieAPI
│   ├── main/
│   │   ├── index.ts                     # Composition root, IPC handlers (secureHandle/secureOn), powerMonitor, crash guards
│   │   ├── ipc/trustedSender.ts         # Pure IPC sender allowlist (own renderer pages / dev server only)
│   │   ├── database/DatabaseService.ts  # SQLite schema, CRUD, integrity check & corruption recovery
│   │   ├── security/CredentialVault.ts  # Windows DPAPI encryption (fails closed if unavailable) & secret masking
│   │   ├── security/Logger.ts           # Rotating file logger with automatic secret redaction
│   │   ├── settings/SettingsManager.ts  # Persistent AppSettings backed by app_settings table
│   │   ├── scheduler/PollingController.ts # Interval polling, OS sleep/resume & clock-jump detection
│   │   ├── providers/
│   │   │   ├── BaseProvider.ts          # Adapter interface, fetchWithRetry, header & offline parsing
│   │   │   ├── ClaudeProvider.ts        # Anthropic Messages, Models, Rate-Limit Headers, Admin Usage API
│   │   │   ├── GeminiProvider.ts        # Google Gemini Models/Generate + optional Cloud Monitoring API
│   │   │   ├── CodexProvider.ts         # OpenAI Models/Chat, Rate-Limit Headers, Org Usage API
│   │   │   └── ProviderManager.ts       # Credential lifecycle, 30s cache guard, sync & Quick Chat
│   │   ├── analytics/
│   │   │   ├── ResetSchedule.ts         # Timezone-aware reset windows (PT, UTC, Local, Rolling, Header)
│   │   │   └── AnalyticsEngine.ts       # Daily/weekly analytics, provenance rules, incomplete-week logic
│   │   ├── notifications/NotificationManager.ts # Thresholds (50/75/90/100%), renewals, auth alerts
│   │   └── windows/
│   │       ├── ScreenBoundsHelper.ts    # Pure multi-monitor workArea clamping & displayId placement
│   │       ├── WindowManager.ts         # MascotWindow, DashboardWindow, display listeners, URL allowlist
│   │       └── MenuAndTray.ts           # Windows System Tray & 14-item right-click Context Menu
│   └── renderer/
│       ├── mascot/
│       │   ├── MascotApp.tsx            # Interaction state machine (click, drag, long-press, idle, sleep)
│       │   ├── GenieCharacter.tsx       # 3D-styled layered SVG character + 4 themes + 13 anim states
│       │   ├── MagicParticlesCanvas.tsx # Canvas particle engine (stardust, hearts, stars, Zzz, orbs)
│       │   ├── QuickActionRing.tsx      # Long-press radial quick menu
│       │   └── clickClassifier.ts       # Single vs double vs rapid-duplicate click disambiguator
│       ├── dashboard/
│       │   ├── DashboardApp.tsx         # Frameless dashboard shell, banners, sidebar, live clock tick
│       │   └── components/              # OverviewTab, AnalyticsTab, ConnectionsTab, QuickChatTab, SettingsTab, SharedBadges
│       ├── shared/
│       │   ├── soundEffects.ts          # Web Audio API synthesized chimes (zero external audio files)
│       │   └── windowTypes.ts           # Global Window.genieAPI typing
│       └── styles/globals.css           # Tailwind entry + frameless drag regions + scrollbars
└── tests/
    ├── security.test.ts                 # Vault encryption, masking, log redaction
    ├── database-analytics.test.ts       # SQLite persistence, provenance, weekly math, reset schedules
    ├── providers-notifications.test.ts  # Provider adapters, headers, notification deduplication
    ├── edge-cases.test.ts               # 20 Sr. SDET edge cases (TC-01 through TC-20)
    ├── audit-fixes.test.ts              # Regression tests for BUG-01, PERF-01, SEC-02, PERF-04
    └── release-blockers.test.ts         # Regression tests for R-01–R-05 (SEC-03/04/05, BUG-02/04, QUAL-03)
```

---

## 3. Non-Negotiable Architecture & Security Invariants

Any agent modifying this codebase **must preserve** these invariants:

1. **Strict Data Provenance Honesty:**
   - Never scrape private provider web dashboards, bypass authentication, or invent/fabricate unavailable usage metrics.
   - Always label metrics accurately as `verified_provider` (official Usage API or provider rate-limit headers), `local_estimated` (Quick Chat, manual entries, or local budget comparison), or `unavailable`.
   - Never display `local_estimated` numbers as verified provider account usage.
   - When weekly data covers `< 7` days, preserve `isIncomplete: true` and compute averages only over `daysWithData` (`null` when `0`).
2. **Offline & Outage Cache Preservation:**
   - When a provider sync fails due to offline/network failure, HTTP 429, or HTTP 5xx, return `quotaSnapshot: null` so `ProviderManager` preserves the last valid cached `quota_snapshots` row instead of overwriting it with `unavailable`.
3. **Zero Plaintext Credentials & Secret Hygiene:**
   - Never hardcode API keys or send raw decrypted keys across IPC to the renderer. Only send `maskedApiKey` / `maskedAdminKey`.
   - Pass Gemini keys via the `x-goog-api-key` header (never query strings).
   - Route all logs through `src/main/security/Logger.ts` so keys/tokens (`sk-*`, `AIza*`, `ya29.*`, `Bearer *`, `x-api-key` / `x-goog-api-key`) are automatically redacted.
   - `CredentialVault` must fail closed: the deterministic AES fallback key is allowed **only** under the test runner (`isTestEnvironment()`); in production, if DPAPI is unavailable, refuse to save keys (`VaultUnavailableError`) and show the real `encryptionStatus.mechanism` in the UI.
   - On `disconnectProvider`, purge encrypted keys, masks, org/project IDs, and cached snapshots.
4. **Electron Process Isolation:**
   - Keep `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true` on all `BrowserWindow` instances.
   - Validate all IPC inputs and all external provider HTTP responses with `zod` (`src/shared/schemas.ts`).
   - Register IPC handlers only through `secureHandle()` / `secureOn()` in `src/main/index.ts`, which reject calls not coming from the main frame of the app's own renderer pages (`src/main/ipc/trustedSender.ts`). Never call `ipcMain.handle` / `ipcMain.on` directly.
   - Restrict `shell.openExternal` via `ALLOWED_EXTERNAL_HOSTS` in `WindowManager.ts`.
5. **SQLite WASM Packaging:**
   - `sql.js` loads `sql-wasm.wasm` from `process.resourcesPath/sql-wasm.wasm` in packaged builds and `node_modules/sql.js/dist/sql-wasm.wasm` in dev/tests (`DatabaseService.resolveWasmPath()`).
   - Keep `extraResources` mapping for `sql-wasm.wasm` and `assets/` intact in `package.json`.
6. **Multi-Monitor & Power Resilience:**
   - Keep pure clamping logic in `ScreenBoundsHelper.ts` (never rely on a single combined bounding box across mismatched monitors).
   - Keep `PollingController.ts` hooked to Electron `powerMonitor` (`suspend` / `resume`) and clock-jump detection.

---

## 4. Development, Build & Packaging Commands (Windows)

> **Windows PowerShell 5.1 Note:** If script execution policy blocks `npm.ps1`, invoke `npm.cmd` and `npx.cmd`. Use `;` (not `&&`) in PowerShell 5.1.

```powershell
# Install dependencies
npm.cmd install

# Note for npm 12+ if install scripts were blocked for electron/esbuild:
# node node_modules/esbuild/install.js; node node_modules/electron/install.js

# Run development environment (Vite + esbuild watch + Electron)
npm.cmd run dev

# Type-check & run all 69 automated tests
npm.cmd run typecheck
npm.cmd test

# Build icons, Vite renderer bundles, and Electron main/preload bundles
npm.cmd run build

# Package Windows NSIS installer (.exe) and Portable executable (.exe)
$env:CSC_IDENTITY_AUTO_DISCOVERY='false'; npm.cmd run package:win
```

### Packaging Notes
- `package.json` enables `build.win.signAndEditExecutable: true` and `verifyUpdateCodeSignature: true`. `electron-builder.config.cjs` (via `scripts/signing-config.cjs`) configures **Azure Trusted Signing** or **EV/PFX `signtool`** from environment variables (and fails closed when `REQUIRE_CODE_SIGNING=true` / `npm.cmd run package:win:signed`). For local unsigned builds without a certificate, `resedit` still embeds the `.exe` icon and metadata while `signExecutable: false` skips signing. See `docs/CODE_SIGNING.md` and `.github/workflows/release-win-signed.yml`.
- Never commit `dist/`, `dist-electron/`, `release/`, or `*.sqlite` files.

---

## 5. Standard Workflows for Agents

### Adding or Modifying an IPC Channel
Update all four layers in lockstep:
1. `src/shared/types.ts` — add method/event signature to `GenieIPCBridge`.
2. `src/shared/schemas.ts` — add Zod schema for payload validation.
3. `src/main/index.ts` — register via `secureHandle` / `secureOn` (sender check) and parse every argument with its Zod schema; type raw arguments as `unknown`.
4. `src/preload/index.ts` — expose the typed method on `api`.

### Adding a Provider Feature
1. Implement in `src/main/providers/<Provider>Provider.ts` (use `fetchWithRetry`, strict Zod response schemas, and the shared `handleJsonResponse()` / `chatFailure()` / `testFailure*()` helpers in `BaseProvider.ts` instead of hand-written status and JSON handling).
2. Wire orchestration in `ProviderManager.ts` and analytics in `AnalyticsEngine.ts`.
3. Add unit tests with mocked `fetchImpl` in `tests/providers-notifications.test.ts` or `tests/edge-cases.test.ts`.
4. Always run `npm.cmd run typecheck` and `npm.cmd test` before finishing.

---

## 6. Known Open Audit Backlog (Reference)

See [`CODE_REVIEW_AUDIT_REPORT.md`](CODE_REVIEW_AUDIT_REPORT.md) for full details and line numbers. High-priority open items queued for the next engineering sprint:
- ~~**P0 (`SEC-03`):** Restrict deterministic AES fallback in `CredentialVault.ts` to test environments only; render `snapshot.encryptionStatus.mechanism` dynamically in `DashboardApp.tsx`.~~ ✅ **FIXED** (R-01)
- ~~**P1 (`BUG-02`):** Fix `DatabaseService.getChatMessages()` SQL (`ORDER BY created_at DESC LIMIT ?` then reverse) so chats > 60 messages show the newest turns.~~ ✅ **FIXED** (R-02)
- ~~**P1 (`BUG-03`):** Prevent `ConnectionsTab.tsx` from resetting unsaved form edits when background polling refreshes `configs`.~~ ✅ **FIXED** (R-03)
- ~~**P1 (`SEC-04` / `SEC-05`):** Add `ya29.*` Google OAuth redaction in `Logger.ts`; add `event.senderFrame` verification + Zod validation on remaining IPC channels.~~ ✅ **FIXED** (R-04)
- **Fixed (R-01–R-05, 2026-12-24):** `SEC-03` (vault fails closed outside tests; `ProviderManager.saveConnection` refuses keys with a clear message; badge/banner bound to `encryptionStatus`), `BUG-02` (newest-N chat query, `id` tie-break), `BUG-03` (Connections form reloads only on provider switch / Save / Disconnect), `SEC-04` (`secureHandle`/`secureOn` + Zod on every channel), `SEC-05` (`ya29.*`, `x-api-key`, `x-goog-api-key` redaction), `BUG-04` (Quick Chat 401/403 marks provider expired and returns a fresh snapshot so the `auth_expired` alert fires immediately), `QUAL-03` (shared `handleJsonResponse` in `BaseProvider.ts`), `QUAL-05` (`parseFiniteNumber` for rate-limit headers). Regression tests in `tests/release-blockers.test.ts`.
- **Fixed:** `BUG-01` (`SettingsManager.reload()` on reset), `SEC-01` (zod 4 / Electron 45 / electron-builder 26 / Vitest 5, `tar` override), `SEC-02` (strict CSP in `src/shared/csp.ts`, dev-only relaxation via `vite.config.ts`), `PERF-01` (debounced async `schedulePersist()`; `persist()` is the synchronous flush). Regression tests in `tests/audit-fixes.test.ts`.

---

## 7. Key Reference Documents

- [`README.md`](README.md) — End-user & developer overview
- [`INSTALL.md`](INSTALL.md) — End-user Windows setup & source build instructions
- [`TESTING.md`](TESTING.md) — Automated suite summary & manual Windows verification checklist
- [`TESTCASE_STATUS_REPORT.md`](TESTCASE_STATUS_REPORT.md) — Sr. SDET verification report for all 20 critical edge cases (`TC-01`–`TC-20`)
- [`CODE_REVIEW_AUDIT_REPORT.md`](CODE_REVIEW_AUDIT_REPORT.md) — Full architecture, security, quality, performance & readiness audit
