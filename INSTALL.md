# Installation & Packaging Guide — AI Genie Mascot

## End-User Installation (Windows 10 & Windows 11)

Two official Windows distribution formats are generated in the `release/` folder:

### Option A: Windows Installer (Recommended)
1. Locate `release/AI-Genie-Mascot-1.0.0-Setup.exe`.
2. Double-click to launch the NSIS setup wizard.
3. Choose your installation directory (default: `%LOCALAPPDATA%\Programs\AI Genie Mascot`).
4. Desktop and Start Menu shortcuts are created automatically.
5. Launch **AI Genie Mascot** — the transparent floating Genie appears in the bottom-right corner of your desktop and sits in the Windows System Tray.

### Option B: Standalone Portable Executable
1. Locate `release/AI-Genie-Mascot-1.0.0-Portable.exe`.
2. Copy it to any folder and double-click to run — no installation or administrator privileges required.

---

## First Run

On first launch a five-step welcome walks you through meeting the Genie, connecting a provider, testing it, picking alert thresholds and learning the gestures. You can skip it and replay it any time from **Settings → Getting Started**. The **What's New** panel also appears on the first launch of each build.

## Connecting Your AI Providers

1. Single-click the floating Genie (or right-click → **AI Connections**) to open the Dashboard.
2. Select **Anthropic Claude**, **Google Gemini**, or **OpenAI Codex**.
3. Enter your official API key (and optional Admin API key or Google Cloud OAuth Monitoring token for verified organization usage).
4. Pick a model from the provider's live model list, and configure your optional local daily/weekly limits and provider reset schedule (e.g., Midnight Pacific Time for Gemini AI Studio, Provider API Header Reset for Claude/Codex). Monthly budgets in USD and tokens are set under **Settings → Budgets & Caps**; costs are local estimates from a versioned price table, never your provider bill.
5. Click **Save & Connect**. Credentials are encrypted locally using **Windows DPAPI** via Electron `safeStorage`. If DPAPI is unavailable, the app refuses to store keys instead of falling back to a weaker key.

## Everyday Use

- **Quick Chat bubble:** press `Ctrl+Alt+G` from any app (change it in **Settings → Global Hotkey & Quick Actions**). If another app already uses the shortcut, Settings tells you.
- **Clipboard quick actions:** long-press the Genie (or focus it and press **Space**), open **Clipboard**, and choose summarize, explain, translate or fix grammar. The clipboard is read only when you click an action.
- **Conversations:** in **Quick AI Chat** you can keep several conversations per provider, rename, search, delete and export them to Markdown.
- **Privacy:** **Settings → Chat Privacy & Retention** offers encryption of chat history with Windows DPAPI and a retention period of 30, 90 or 365 days, or forever.
- **Quiet times:** the Genie steps aside during full-screen apps, presentations and Windows quiet time. Use **Do Not Disturb** in the right-click menu or a weekly schedule in **Settings → Context Awareness & Do Not Disturb**. Focus Assist switched on manually in Windows may not be detected, so use Do Not Disturb when it matters.
- **Language & accessibility:** choose English, Español, Français, Deutsch, 日本語 or हिन्दी in Settings. The app works from the keyboard, follows the Windows "Animation effects" setting and has a high-contrast theme.

---

## Building From Source

```powershell
# Install dependencies
npm.cmd install

# Generate Windows .ico and tray PNG icons
npm.cmd run build:icons

# Typecheck & run automated tests (includes the translation check)
npm.cmd run typecheck
npm.cmd test
npm.cmd run i18n:check

# Build production renderer + Electron main/preload bundles
npm.cmd run build

# Optional: end-to-end smoke test of the built app (Playwright for Electron, throwaway profile)
npm.cmd run test:e2e

# Package Windows NSIS installer (.exe) and Portable executable (.exe)
npm.cmd run package:win
```
