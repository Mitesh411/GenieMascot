# Testing Documentation — AI Genie Mascot

## 1. Automated Test Suite (Vitest)

Run the full automated test suite:

```powershell
npm.cmd test
npm.cmd run typecheck
```

### Automated Coverage Summary
| Test File | Scope | Key Assertions |
|---|---|---|
| `tests/security.test.ts` | Credential Vault & Secret Redaction | Roundtrip encryption/decryption without plaintext leakage; UI secret masking; redaction of `sk-ant-*`, `AIza*`, and `Bearer` tokens from logs. |
| `tests/database-analytics.test.ts` | SQLite3 Persistence, Analytics Engine & Reset Schedules | Distinct provenance handling (`verified_provider` vs `local_estimated` vs `unavailable`); daily consumption & remaining quota math; 7-day weekly totals, highest usage day, daily averages, week-over-week trends; non-midnight reset windows (`daily_pacific`, `daily_utc`, `rolling_24h`, `provider_header`). |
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
- [ ] Right click Genie: 14-item Context Menu opens with all options functioning.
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
