# AI Genie Mascot — Professional Windows Desktop AI Companion

**AI Genie Mascot** is a Windows 10 & Windows 11 desktop application (`.exe` installer and standalone portable executable) featuring a floating, borderless, transparent 3D-style animated Genie companion integrated with **Anthropic Claude**, **Google Gemini**, and **OpenAI Codex**.

It monitors AI account health, daily/weekly usage, remaining quotas, and timezone-aware reset schedules while staying lightweight, playful, secure, and strictly honest about data provenance.

---

## Key Features

### 1. Floating 3D-Style Animated Genie Mascot
- **Transparent Borderless Window:** Always-on-top desktop companion with dynamic click-through transparency so your Windows desktop is never obstructed.
- **4 Visual Appearance Themes & 4 Sizes:** *Celestial Sapphire* (default), *Astral Amethyst*, *Aurora Emerald*, and *Solaris Gold* across Compact (`250px`), Standard (`300px`), Large (`350px`), and XL (`410px`) presets.
- **Lightweight Particle Engine:** Layered 3D-lit SVG character + HTML5 Canvas magical particles (stardust, glowing ❤️ hearts, celebration stars, sleeping `Zzz`, thinking constellation orbs) + optional Web Audio API synthesized chimes.
- **Multi-Monitor & Resolution Safe:** Remembers both position and `displayId` across restarts, clamps cleanly to screen edges, and automatically repositions when monitor resolution changes or displays disconnect.

#### Interactive Genie Behaviors
| User Interaction / Lifecycle Event | Genie Response |
|---|---|
| **Single click** | Smiles, waves, and opens the floating Usage Dashboard |
| **Double click** | Displays floating ❤️ emoji burst & heart animation (classified cleanly against single/rapid clicks) |
| **Right click** | Opens the 14-item Genie Context Menu |
| **Hover** | Eyes and head smoothly track the mouse cursor |
| **Drag** | Repositions Genie across monitors and persists coordinates |
| **Long press (~550ms)** | Reveals the radial Quick Action Menu around the Genie |
| **Idle for 30 seconds** | Transitions into serene breathing/floating levitation |
| **Idle for 5 minutes** | Enters peaceful sleeping animation (`Zzz` particles) |
| **Mouse enters (while idle/asleep)** | Wakes up with a sparkle stretch and smile |
| **App starts / closes** | Welcome materialize animation on launch; farewell wave animation before quitting |
| **Additional states** | Random blinking, micro-expressions, laughing, thinking, celebration, magic wand, notification alert |

---

### 2. Official AI Provider Integrations & Strict Provenance
AI Genie Mascot uses **official APIs only** — it never scrapes private web dashboards, bypasses authentication, or fabricates unavailable usage numbers.

| Provider | Official Auth Modes | Verified Data Retrieved | Default Reset Schedule |
|---|---|---|---|
| **Anthropic Claude** | Standard API Key (`x-api-key`) or Admin API Key (`sk-ant-admin...`) | Connectivity, model count, live `anthropic-ratelimit-*` headers on chat, and official Organization Usage Reports (with Admin key) | Provider API Reset Header |
| **Google Gemini** | Gemini API Key (`x-goog-api-key` header) + optional Google Cloud OAuth Monitoring | Connectivity, model count, exact `usageMetadata` tokens in Quick Chat, and optional Cloud Monitoring request counts | Midnight Pacific Time (PT, DST-aware) |
| **OpenAI Codex** | OpenAI API Key (`Authorization: Bearer`) or Admin API Key (`sk-admin-...`) | Connectivity, model count, live `x-ratelimit-*` headers on chat, and official Organization Usage API (with Admin key) | Provider API Reset Header |

Every metric and chart displays an explicit provenance badge:
- **Verified Provider API** — directly returned by official provider usage endpoints or response rate-limit headers.
- **Local Tracked / Estimated** — recorded locally from Quick AI Chat sessions, manual usage logs, or compared against user-configured local budgets.
- **Unavailable from Provider** — explicitly shown when the connected credential type does not expose account-wide usage.

Click any badge, or the **Why?** link next to every "Unavailable" state, to open the **data honesty legend**. The first time a badge type appears, a short explainer says what it means.

**Live model catalog:** the Quick Chat model picker is filled from each provider's official Models API (cached locally) and falls back to a current default list, so new installs never start on a retired model.

---

### 3. Analytics Engine, Quick AI Chat & Smart Notifications
- **Local SQLite3 Storage:** Powered by `sql.js` WebAssembly SQLite3 persisted atomically at `%APPDATA%\AI Genie Mascot\genie-data.sqlite`, using debounced async writes (`500ms` coalescing) with synchronous flushes on settings updates, sleep, shutdown, and crash, plus automatic `PRAGMA integrity_check`, corrupt-file quarantine/recovery, and safe one-click database reset.
- **Daily & Weekly Analytics:** Tracks daily consumption, remaining quota, percentage, 14-day history, 7-day weekly breakdown, provider comparison, highest usage day, week-over-week trend, and honest incomplete-week reporting (never fabricating missing days).
- **Per-Provider Reset Schedules:** Independently supports Provider Header Reset, Midnight Pacific Time (PT), Midnight UTC, Midnight Local, Rolling 24-Hour (resets when the oldest usage in the window turns 24 hours old), and Custom Local Hour — all formatted in the user's local timezone with live countdowns.
- **Estimated Spend (versioned pricing table):** Token usage is priced from `src/shared/pricing.ts` (official list prices, dated and versioned). Models not in the table show **"Unknown pricing"** and are left out of the estimate rather than guessed. Spend is always labeled a local estimate, never your provider bill.
- **Burn-Rate Forecast:** Provider cards show lines like *"At today's pace you'll reach 90% at ~3:40 PM"*, labeled as an estimate, with no ETA when the target would land after the next reset.
- **Budgets & Caps:** Monthly budgets per provider in USD and tokens, 50/75/90/100% budget alerts, a **Monthly & Budgets** roll-up view, and an optional switch that pauses Quick Chat in the app when a budget is reached.
- **Weekly Digest:** The Genie presents an animated weekly recap (totals, trend, top provider, busiest and quietest day) that you can export as self-contained HTML or PDF.
- **First-Run Onboarding:** A five-step welcome (meet the Genie, connect a provider, test it, pick alert thresholds, learn the gestures). Replay it any time from Settings.
- **Quick AI Chat:** Chat directly with Claude, Gemini, or OpenAI Codex inside the Dashboard; triggers live Genie animations (*Thinking* → *Magic Wand*), automatically records exact token usage into SQLite, keeps the newest 60 messages on screen (and the latest turns as model context), and flags a rejected key immediately with an auth-expiry alert.
- **Smart Alerts:** Deduplicated Windows 10/11 Toast notifications + Genie speech bubbles for 50% / 75% / 90% / 100% daily thresholds, weekly thresholds, quota renewals, auth expiration, connection/outage errors, and weekly reports.
- **Power & Network Resilience:** Automatically pauses background polling when Windows sleeps (`powerMonitor`), resumes safely on wake, detects system clock jumps, and preserves cached usage data when offline or when a provider returns HTTP 5xx.
- **Export & Customization:** Export CSV/JSON reports, Dark/Light themes, 6 language options, Windows Startup toggle, Always-on-Top, Transparency slider, Animation Speed & Live Animation Playground.

---

### 4. Security, Privacy & Code Signing Architecture
- **OS-Level Credential Protection:** API keys are encrypted locally using **Windows DPAPI** via Electron `safeStorage`, never stored in plaintext, and never sent back raw to the renderer (masked previews only). If DPAPI is unavailable, the app **fails closed**: it refuses to store keys rather than using a weaker local key, and the Dashboard shows the real vault status instead of a fixed "DPAPI" label.
- **Hardened Electron Isolation & Strict Production CSP:** `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, permission-request denial, external URL allowlist (`ALLOWED_EXTERNAL_HOSTS`), IPC sender verification (only the app's own renderer pages may call privileged channels), Zod `4.x` validation on every IPC input and external API response, and a strict production Content-Security-Policy (no `'unsafe-inline'` in `script-src`, no `localhost` dev origins, `frame-ancestors 'none'`) enforced via `webRequest.onHeadersReceived` in packaged builds.
- **Windows Authenticode Code Signing:** `signAndEditExecutable: true` and `verifyUpdateCodeSignature: true` enabled by default, with dynamic support for **Azure Trusted Signing** and **EV/PFX `signtool`** certificates, fail-closed CI release signing, and automated PowerShell `Get-AuthenticodeSignature` verification.
- **Secret-Redacting Logs:** Rotating log files (`%APPDATA%\AI Genie Mascot\logs\genie.log`) automatically redact `sk-ant-*`, `sk-*`, `AIza*`, Google OAuth `ya29.*`, `Bearer *`, and `x-api-key` / `x-goog-api-key` header values.
- **Local-First Privacy:** All analytics, preferences, and chat history stay strictly on your local Windows machine.

---

### 5. Signed Auto-Updates & Genie "What's New" Experience
- **Stable & Beta Update Channels:** Built on `electron-updater` with user-selectable **Stable** (`latest`) and **Beta** (`beta`) channels, periodic background checks, and user-controlled Download / Restart & Install actions.
- **Signed Update Feeds:** Verifies Authenticode signatures before applying updates and ships clean, single-copy `sql-wasm.wasm` packages with zero production sourcemaps.
- **Genie "What's New" Panel:** On the first launch after upgrading (and anytime via Settings → *What's New*), the Genie celebrates and presents normalized release highlights inside the Dashboard.

---

## Architecture Overview

```text
Electron 45 Main Process (Node.js)
├── WindowManager + ScreenBoundsHelper   (Frameless Transparent Mascot & Floating Dashboard)
├── MenuAndTrayManager                   (Windows System Tray + 14-Item Context Menu)
├── PollingController                    (Background Sync + OS Sleep/Resume + Clock-Jump Detection)
├── AutoUpdateManager                    (electron-updater Stable/Beta Channels + What's New)
├── ProviderManager                      (Claude, Gemini, Codex Official Adapters + Retry/Backoff)
├── AnalyticsEngine + ResetSchedule      (Local-TZ Windows, Daily/Weekly Reports, Provenance)
├── NotificationManager                  (Windows Toasts + Genie Alert Reactions + Deduplication)
├── DatabaseService + SettingsManager    (sql.js SQLite3 + Debounced Async Flush + Recovery)
└── CredentialVault + SecureLogger       (Windows DPAPI Encryption + Log Redaction)
        │
        ▼  Sandboxed contextBridge (window.genieAPI) + Strict Production CSP
Renderers (React 18 + TypeScript 5.7 + Vite 8 + Tailwind + Framer Motion + Recharts)
├── Mascot Renderer (mascot.html)        (GenieCharacter, MagicParticlesCanvas, QuickActionRing)
└── Dashboard Renderer (dashboard.html)  (Overview, Analytics, Connections, Chat, Settings, What's New)
```

---

## Installation & Quick Start

### End-User Windows Installation (Windows 10 & Windows 11)
1. **Windows Installer (Recommended):** Run `release/AI-Genie-Mascot-1.0.0-Setup.exe` to install via the NSIS setup wizard (creates Desktop and Start Menu shortcuts).
2. **Standalone Portable Executable:** Run `release/AI-Genie-Mascot-1.0.0-Portable.exe` directly with no installation required.

See [`INSTALL.md`](INSTALL.md) for detailed setup and provider connection instructions.

### Developer Setup
Prerequisites: **Node.js 22+** on Windows 10/11.

```powershell
# 1. Install dependencies (use npm.cmd in Windows PowerShell if execution policy blocks npm.ps1)
npm.cmd install

# 2. Run in development mode (Vite 8 HMR + esbuild watch + Electron 45)
npm.cmd run dev

# 3. Typecheck and run all automated tests
npm.cmd run typecheck
npm.cmd test

# 3b. After adding or removing tests, regenerate the documented test counts (CI checks them)
npm.cmd run docs:metrics

# 4. Build production bundles (icons + Vite renderers + Electron main/preload, zero prod sourcemaps)
npm.cmd run build

# 5. Package local unsigned Windows NSIS installer (.exe) and Portable executable (.exe)
#    (keeps signAndEditExecutable=true via resedit for icon/PE metadata; skips signing only)
npm.cmd run package:win

# 6. Package & verify signed Windows release (Azure Trusted Signing or EV/PFX — fails closed if unconfigured)
npm.cmd run package:win:signed
npm.cmd run verify:signature
```

Generated Windows packages in `release/`:
- `release/AI-Genie-Mascot-1.0.0-Setup.exe` — Windows NSIS Installer (x64)
- `release/AI-Genie-Mascot-1.0.0-Portable.exe` — Standalone Portable Executable (x64)
- `release/win-unpacked/AI Genie Mascot.exe` — Unpacked executable directory

---

## Testing, QA & Audit Documentation

| Document | Purpose |
|---|---|
| [`Agents.md`](Agents.md) | Engineering handbook, invariants, workflows, and backlog for developers & AI coding agents |
| [`ROADMAP.md`](ROADMAP.md) | 2027 product roadmap (Now / Next / Later), release blockers, and progress tracking |
| [`docs/CODE_SIGNING.md`](docs/CODE_SIGNING.md) | Windows Authenticode code signing setup (Azure Trusted Signing & EV/PFX) and verification guide |
| [`INSTALL.md`](INSTALL.md) | End-user installation, provider onboarding, and source build guide |
| [`TESTING.md`](TESTING.md) | Automated Vitest suite overview (<!-- doc-metrics:tests -->95 tests across 9 suites<!-- /doc-metrics:tests -->, generated from CI) and manual Windows desktop verification checklist |
| [`TESTCASE_STATUS_REPORT.md`](TESTCASE_STATUS_REPORT.md) | Sr. SDET verification report for 20 critical edge cases (`TC-01`–`TC-20`, 20/20 passing) |
| [`CODE_REVIEW_AUDIT_REPORT.md`](CODE_REVIEW_AUDIT_REPORT.md) | Independent Senior Architect code review, security audit, performance review & P0–P3 remediation status |

---

## Project Structure

```text
├── .github/workflows/
│   └── release-win-signed.yml       # Windows CI signing, verification & GitHub Release publishing
├── docs/
│   └── CODE_SIGNING.md              # Azure Trusted Signing & EV/PFX Authenticode guide
├── build/                           # Generated multi-resolution Windows icon.ico
├── assets/                          # Tray & application PNG icons
├── release/                         # Packaged Windows NSIS Setup, Portable .exe & update manifests
├── electron-builder.config.cjs      # Dynamic signing & packaging entry (wraps package.json build)
├── scripts/
│   ├── build-electron.mjs           # esbuild bundler for Main & Preload (watch-only sourcemaps)
│   ├── generate-icons.mjs           # Deterministic zero-dependency ICO/PNG generator
│   ├── signing-config.cjs           # Azure Trusted Signing & EV/PFX signtool config resolver
│   ├── run-signed-package.mjs       # Fail-closed signed package + signature verification runner
│   ├── verify-signature.mjs         # PowerShell Get-AuthenticodeSignature release verifier
│   ├── run-vitest.mjs               # `npm test` entry: runs Vitest from the canonical repo path
│   └── doc-metrics.mjs              # Writes test counts from the Vitest report into the docs (--check in CI)
├── src/
│   ├── shared/                      # Types, Zod 4 schemas, strict CSP, release notes, i18n, defaults,
│   │                                #   pricing table, model catalog, weekly digest builder, sql.js typings
│   ├── preload/                     # Sandboxed contextBridge IPC API (window.genieAPI)
│   ├── main/
│   │   ├── index.ts                 # Electron bootstrap, sender-checked IPC handlers, CSP header, powerMonitor, crash guards
│   │   ├── ipc/                     # trustedSender: IPC sender allowlist (own renderer pages only)
│   │   ├── database/                # SQLite3 (sql.js) schema, debounced async persistence & recovery
│   │   ├── security/                # Windows DPAPI CredentialVault (fails closed) & secret-redacting Logger
│   │   ├── settings/                # Persistent user preferences manager with in-place reload()
│   │   ├── scheduler/               # PollingController (sleep/resume & clock-jump detection)
│   │   ├── updater/                 # AutoUpdateManager (Stable/Beta channels, signed feeds, What's New)
│   │   ├── providers/               # Claude, Gemini, Codex official adapters (shared handleJsonResponse) + ProviderManager
│   │   ├── analytics/               # Timezone ResetSchedule, Daily/Weekly/Monthly AnalyticsEngine (forecast, budgets), DigestExporter
│   │   ├── notifications/           # Smart threshold, budget, renewal & error NotificationManager
│   │   └── windows/                 # ScreenBoundsHelper, WindowManager, System Tray & 14-item Menu
│   └── renderer/
│       ├── mascot/                  # GenieCharacter, MagicParticlesCanvas, QuickActionRing, ClickClassifier
│       ├── dashboard/               # DashboardApp, Overview, Analytics, Connections, QuickChat, Settings,
│       │                            #   OnboardingWizard, ProvenanceLegend, DigestModal, WhatsNewModal
│       ├── shared/                  # Web Audio soundEffects & window typings
│       └── styles/                  # Tailwind global styles
└── tests/
    ├── security.test.ts             # Encryption, masking & secret redaction tests
    ├── database-analytics.test.ts   # SQLite, provenance, weekly reports & reset schedule tests
    ├── providers-notifications.test.ts # Official API adapters, headers & alert deduplication tests
    ├── edge-cases.test.ts           # Full 20-case Sr. SDET edge-case verification suite
    ├── audit-fixes.test.ts          # Regression tests for BUG-01, PERF-01, SEC-02 & R-10/PERF-04
    ├── code-signing.test.ts         # R-07/SEC-06 Azure Trusted Signing, EV/PFX & verifier tests
    ├── auto-updater.test.ts         # R-08 Stable/Beta channels, lifecycle & What's New tests
    ├── release-blockers.test.ts     # R-01–R-05: vault fail-closed, newest chat history, IPC sender & payload checks, log redaction, Quick Chat auth expiry
    └── roadmap-features.test.ts     # R-11/R-14, N-01–N-05: pricing, model catalog, rolling reset, forecast, budgets, digest, doc metrics
```

---

## License

MIT
