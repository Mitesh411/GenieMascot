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

---

### 3. Analytics Engine, Quick AI Chat & Smart Notifications
- **Local SQLite3 Storage:** Powered by `sql.js` WebAssembly SQLite3 persisted atomically at `%APPDATA%\AI Genie Mascot\genie-data.sqlite`, with automatic `PRAGMA integrity_check`, corrupt-file quarantine/recovery, and one-click database reset.
- **Daily & Weekly Analytics:** Tracks daily consumption, remaining quota, percentage, 14-day history, 7-day weekly breakdown, provider comparison, highest usage day, week-over-week trend, and honest incomplete-week reporting (never fabricating missing days).
- **Per-Provider Reset Schedules:** Independently supports Provider Header Reset, Midnight Pacific Time (PT), Midnight UTC, Midnight Local, Rolling 24-Hour, and Custom Local Hour — all formatted in the user's local timezone with live countdowns.
- **Quick AI Chat:** Chat directly with Claude, Gemini, or OpenAI Codex inside the Dashboard; triggers live Genie animations (*Thinking* → *Magic Wand*) and automatically records exact token usage into SQLite.
- **Smart Alerts:** Deduplicated Windows 10/11 Toast notifications + Genie speech bubbles for 50% / 75% / 90% / 100% daily thresholds, weekly thresholds, quota renewals, auth expiration, connection/outage errors, and weekly reports.
- **Power & Network Resilience:** Automatically pauses background polling when Windows sleeps (`powerMonitor`), resumes safely on wake, detects system clock jumps, and preserves cached usage data when offline or when a provider returns HTTP 5xx.
- **Export & Customization:** Export CSV/JSON reports, Dark/Light themes, 6 language options, Windows Startup toggle, Always-on-Top, Transparency slider, Animation Speed & Live Animation Playground.

---

### 4. Security & Privacy Architecture
- **OS-Level Credential Protection:** API keys are encrypted locally using **Windows DPAPI** via Electron `safeStorage`, never stored in plaintext, and never sent back raw to the renderer (masked previews only).
- **Hardened Electron IPC:** `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, permission-request denial, external URL allowlist (`ALLOWED_EXTERNAL_HOSTS`), and Zod validation on inputs and external API responses.
- **Secret-Redacting Logs:** Rotating log files (`%APPDATA%\AI Genie Mascot\logs\genie.log`) automatically redact `sk-ant-*`, `sk-*`, `AIza*`, and `Bearer *` patterns.
- **Local-First Privacy:** All analytics, preferences, and chat history stay strictly on your local Windows machine.

---

## Architecture Overview

```text
Electron Main Process (Node.js)
├── WindowManager + ScreenBoundsHelper   (Frameless Transparent Mascot & Floating Dashboard)
├── MenuAndTrayManager                   (Windows System Tray + 14-Item Context Menu)
├── PollingController                    (Background Sync + OS Sleep/Resume + Clock-Jump Detection)
├── ProviderManager                      (Claude, Gemini, Codex Official Adapters + Retry/Backoff)
├── AnalyticsEngine + ResetSchedule      (Local-TZ Windows, Daily/Weekly Reports, Provenance)
├── NotificationManager                  (Windows Toasts + Genie Alert Reactions + Deduplication)
├── DatabaseService + SettingsManager    (sql.js SQLite3 + Atomic Save + Corruption Recovery)
└── CredentialVault + SecureLogger       (Windows DPAPI Encryption + Log Redaction)
        │
        ▼  Sandboxed contextBridge (window.genieAPI)
Renderers (React 18 + TypeScript + Tailwind + Framer Motion + Recharts)
├── Mascot Renderer (mascot.html)        (GenieCharacter, MagicParticlesCanvas, QuickActionRing)
└── Dashboard Renderer (dashboard.html)  (Overview, Daily/Weekly Analytics, Connections, Chat, Settings)
```

---

## Installation & Quick Start

### End-User Windows Installation (Windows 10 & Windows 11)
1. **Windows Installer (Recommended):** Run `release/AI-Genie-Mascot-1.0.0-Setup.exe` to install via the NSIS setup wizard (creates Desktop and Start Menu shortcuts).
2. **Standalone Portable Executable:** Run `release/AI-Genie-Mascot-1.0.0-Portable.exe` directly with no installation required.

See [`INSTALL.md`](INSTALL.md) for detailed setup and provider connection instructions.

### Developer Setup
Prerequisites: **Node.js 20+** on Windows 10/11.

```powershell
# 1. Install dependencies (use npm.cmd in Windows PowerShell if execution policy blocks npm.ps1)
npm.cmd install

# 2. Run in development mode (Vite HMR + esbuild watch + Electron)
npm.cmd run dev

# 3. Typecheck and run all automated tests (31 tests across 4 suites)
npm.cmd run typecheck
npm.cmd test

# 4. Build production bundles (icons + Vite renderers + Electron main/preload)
npm.cmd run build

# 5. Package Windows NSIS installer (.exe) and Portable executable (.exe)
$env:CSC_IDENTITY_AUTO_DISCOVERY='false'; npm.cmd run package:win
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
| [`INSTALL.md`](INSTALL.md) | End-user installation, provider onboarding, and source build guide |
| [`TESTING.md`](TESTING.md) | Automated Vitest suite overview and manual Windows desktop verification checklist |
| [`TESTCASE_STATUS_REPORT.md`](TESTCASE_STATUS_REPORT.md) | Sr. SDET verification report for 20 critical edge cases (`TC-01`–`TC-20`, 20/20 passing) |
| [`CODE_REVIEW_AUDIT_REPORT.md`](CODE_REVIEW_AUDIT_REPORT.md) | Independent Senior Architect code review, security audit, performance review & P0–P3 remediation roadmap |

---

## Project Structure

```text
├── build/                           # Generated multi-resolution Windows icon.ico
├── assets/                          # Tray & application PNG icons
├── release/                         # Packaged Windows NSIS Setup & Portable .exe outputs
├── scripts/
│   ├── build-electron.mjs           # esbuild bundler for Main & Preload processes
│   └── generate-icons.mjs           # Deterministic zero-dependency ICO/PNG generator
├── src/
│   ├── shared/                      # Types, Zod schemas, i18n dictionary, sql.js typings
│   ├── preload/                     # Sandboxed contextBridge IPC API (window.genieAPI)
│   ├── main/
│   │   ├── index.ts                 # Electron bootstrap, IPC handlers, powerMonitor, crash guards
│   │   ├── database/                # SQLite3 (sql.js) schema, atomic persistence & recovery
│   │   ├── security/                # Windows DPAPI CredentialVault & secret-redacting Logger
│   │   ├── settings/                # Persistent user preferences manager
│   │   ├── scheduler/               # PollingController (sleep/resume & clock-jump detection)
│   │   ├── providers/               # Claude, Gemini, Codex official adapters + ProviderManager
│   │   ├── analytics/               # Timezone ResetSchedule & Daily/Weekly AnalyticsEngine
│   │   ├── notifications/           # Smart threshold, renewal & error NotificationManager
│   │   └── windows/                 # ScreenBoundsHelper, WindowManager, System Tray & 14-item Menu
│   └── renderer/
│       ├── mascot/                  # GenieCharacter, MagicParticlesCanvas, QuickActionRing, ClickClassifier
│       ├── dashboard/               # DashboardApp + Overview, Analytics, Connections, QuickChat, Settings
│       ├── shared/                  # Web Audio soundEffects & window typings
│       └── styles/                  # Tailwind global styles
└── tests/
    ├── security.test.ts             # Encryption, masking & secret redaction tests
    ├── database-analytics.test.ts   # SQLite, provenance, weekly reports & reset schedule tests
    ├── providers-notifications.test.ts # Official API adapters, headers & alert deduplication tests
    └── edge-cases.test.ts           # Full 20-case Sr. SDET edge-case verification suite
```

---

## License

MIT
