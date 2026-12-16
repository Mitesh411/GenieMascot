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

## Connecting Your AI Providers

1. Single-click the floating Genie (or right-click → **AI Connections**) to open the Dashboard.
2. Select **Anthropic Claude**, **Google Gemini**, or **OpenAI Codex**.
3. Enter your official API key (and optional Admin API key or Google Cloud OAuth Monitoring token for verified organization usage).
4. Configure your optional local daily/weekly budget and provider reset schedule (e.g., Midnight Pacific Time for Gemini AI Studio, Provider API Header Reset for Claude/Codex).
5. Click **Save & Connect**. Credentials are encrypted locally using **Windows DPAPI** via Electron `safeStorage`.

---

## Building From Source

```powershell
# Install dependencies
npm.cmd install

# Generate Windows .ico and tray PNG icons
npm.cmd run build:icons

# Typecheck & run automated tests
npm.cmd run typecheck
npm.cmd test

# Build production renderer + Electron main/preload bundles
npm.cmd run build

# Package Windows NSIS installer (.exe) and Portable executable (.exe)
npm.cmd run package:win
```
