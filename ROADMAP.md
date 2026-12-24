# AI Genie Mascot — Product Roadmap (2027)

**Product:** AI Genie Mascot (`ai-genie-mascot` v1.0.0)
**Author role:** Senior Product Manager, AI
**Date:** 2026-12-16
**Status:** Draft for stakeholder review
**Inputs:** Full repository review (`src/`, `tests/`, `package.json`), [`CODE_REVIEW_AUDIT_REPORT.md`](CODE_REVIEW_AUDIT_REPORT.md), [`TESTCASE_STATUS_REPORT.md`](TESTCASE_STATUS_REPORT.md), [`Agents.md`](Agents.md)

---

## 1. Executive Summary

AI Genie Mascot is a Windows desktop companion that pairs a playful animated mascot with a usage and quota monitor for Claude, Gemini and OpenAI. Its strongest asset is trust: it uses official APIs only, labels every number with where it came from (verified by the provider, estimated locally, or unavailable), and keeps all data on the user's machine.

Most of the v1.0 feature set is built and tested. It is not ready for public release yet: the audit verdict is **"Ready for internal beta, not for public GA."** Four blockers were open in the code on 2026-12-16. All four are now fixed (SEC-06 on 2026-12-18; BUG-02, SEC-03 and BUG-03 on 2026-12-24, regression tests in `tests/release-blockers.test.ts`):

| Blocker | Evidence in code |
|---|---|
| ~~`BUG-02` Quick Chat shows the **oldest** 60 messages and sends stale context to the model~~ ✅ **FIXED** | ~~`DatabaseService.ts:806` still uses `ORDER BY created_at ASC LIMIT ?`~~ (newest N rows via `ORDER BY created_at DESC, id DESC LIMIT ?`, returned oldest-first) |
| ~~`SEC-03` Fallback encryption key can be derived from hostname + username; the UI always shows "DPAPI Vault Active"~~ ✅ **FIXED** | ~~`CredentialVault.ts:18`, `DashboardApp.tsx:259`~~ (fallback key only under the test runner; production fails closed; badge shows the real `encryptionStatus.mechanism`) |
| ~~`BUG-03` Background polling wipes what the user is typing on the Connections form~~ ✅ **FIXED** | ~~`ConnectionsTab.tsx` effect on `activeConfig`~~ (form reloads only on provider switch, Save or Disconnect) |
| ~~`SEC-06` Executables are unsigned, so SmartScreen warns on install~~ ✅ **FIXED** | ~~`package.json` → `signAndEditExecutable: false`~~ (`signAndEditExecutable: true`, Azure Trusted Signing & EV/PFX pipeline in `.github/workflows/release-win-signed.yml`) |

~~The review also turned up a gap the audit did not list: **the default model lists are out of date.** `ConnectionsTab.tsx:44` offers `claude-3-5-sonnet-latest`, `claude-3-7-sonnet-latest` and `claude-3-5-haiku-latest`, and Gemini defaults start at `gemini-2.0-flash`. New users will choose retired or old models on first run, and their first chat can fail.~~ ✅ **FIXED** (R-11, 2026-12-24: the model picker is filled from each provider's Models API, with current defaults in `src/shared/modelCatalog.ts`; never-configured installs are moved off the retired defaults.)

**Strategy in one line:** earn trust with a GA you can ship (Q1 2027), make the Genie something people use every day (Q2), then grow from a usage monitor into the hub for your AI accounts (H2).

---

## 2. Product Vision & Principles

> *"The friendliest way to know where you stand with every AI you use — honest numbers, zero hassle, always on your desktop."*

These principles come from the invariants in `Agents.md` §3. Every roadmap item has to respect them:

1. **Honest data first.** Never invent or scrape metrics. A new feature that shows a number must label it `verified_provider`, `local_estimated` or `unavailable`. Forecasts are always `local_estimated`.
2. **Local first, private by default.** No cloud backend and no telemetry unless the user opts in. Secrets never reach the renderer.
3. **Delightful, never in the way.** The mascot must not block work, drain the battery, or interrupt during full-screen apps or presentations.
4. **Secure by construction.** Keep the sandboxed renderer, validate every IPC message, and ship signed builds.

---

## 3. Current State Assessment

### Strengths to build on
- **Clean architecture.** Shared contracts, main process, preload bridge and two renderers are clearly separated. Dependencies are injectable (`fetchImpl`, `SafeStorageBackend`, `NotificationTransport`), which makes new features cheap to test.
- **Resilience.** Sleep/resume, clock-jump detection, offline cache preservation, DB corruption recovery and multi-monitor clamping are all covered by tests TC-01 to TC-20.
- **Differentiated UX.** The animated character has 13 states, a particle engine and a radial quick menu, and runs with no WebGL cost.
- **Recent hardening.** `SEC-01`, `SEC-02`, `BUG-01` and `PERF-01` are fixed, with regression tests in `tests/audit-fixes.test.ts`.

### Gaps limiting adoption
| Area | Gap | User impact |
|---|---|---|
| Trust & security | ~~`SEC-03`, `SEC-04`, `SEC-05` open~~ (~~`SEC-03`~~ ✅, ~~`SEC-04`~~ ✅, ~~`SEC-05`~~ ✅, ~~`SEC-06`~~ ✅ Fixed) | ~~Weak protection for keys on some machines~~ |
| Core correctness | ~~`BUG-02`, `BUG-03`, `BUG-04` open~~ (~~`BUG-02`~~ ✅, ~~`BUG-03`~~ ✅, ~~`BUG-04`~~ ✅ Fixed) | ~~Chat loses recent turns; forms reset mid-typing~~ |
| Freshness | ~~Hardcoded, outdated model lists; cost always `0` (`estimatedCostUsd: 0` in providers)~~ ✅ Fixed (R-11 live model catalog, N-01 pricing table) | ~~First chat may fail; no idea of spend~~ |
| Reach | ~~Only 25% of the UI is localized (`BUG-05`); no accessibility work~~ ✅ Fixed (N-12 full i18n in 6 languages with a CI key check, N-13 accessibility) | ~~Non-English users and users with assistive needs are poorly served~~ |
| Delivery | No CI (`.github/` is missing), ~~no auto-update~~ ✅ (R-08), no lint, no coverage, ~~no UI/E2E tests~~ ✅ (N-17: React Testing Library suites + Playwright-Electron smoke test) | Slow, risky releases; users stay on old builds |
| Engagement | ~~One chat thread per provider, no streaming, no global hotkey~~ ✅ Fixed (N-06 streaming, N-07 conversations, N-08 hotkey bubble, N-09 clipboard actions) | ~~Low reason to use the Genie daily beyond checking usage~~ |
| Docs hygiene | ~~README/Agents.md report 38 tests in 5 suites; the audit reports 31~~ ✅ Fixed (R-14: counts generated from the Vitest run by `npm run docs:metrics`, checked in CI) | ~~Confuses contributors; numbers should come from CI~~ |

---

## 4. Roadmap at a Glance

| Phase | Window | Theme | Release | Exit criteria |
|---|---|---|---|---|
| **Now** | Jan – Mar 2027 | *Ship a trustworthy GA* | **v1.0 GA**, then v1.0.x | All P0/P1 closed, signed builds, CI green, auto-update live |
| **Next** | Apr – Jun 2027 | *Daily-use companion* | **v1.1 – v1.2** | Weekly active retention ≥ 40%; chat used weekly by ≥ 30% of actives |
| **Later** | Jul – Dec 2027 | *Hub for your AI accounts* | **v1.3 – v2.0** | ≥ 5 providers, profiles, power-user and team features, macOS beta |

Effort key: **S** ≤ 3 dev-days · **M** 1–2 weeks · **L** 3–6 weeks · **XL** > 6 weeks.

---

## 5. Phase 1 — NOW: Ship a Trustworthy GA (Q1 2027)

**Goal:** turn the internal beta into a public v1.0 that users can install without warnings and that keeps itself up to date.

### Epic 1.1 — Close the release blockers (P0/P1)
| ID | Item | Value | Scope | Effort |
|---|---|---|---|---|
| ~~R-01~~ ✅ **FIXED** | ~~Fail closed when DPAPI is unavailable: use the deterministic AES fallback only under `VITEST`; otherwise block saving keys and explain why. Bind the vault badge to `snapshot.encryptionStatus.mechanism` (`SEC-03`)~~ | ~~Removes the main way stored keys can be stolen; the UI tells the truth~~ | ~~`CredentialVault.ts`, `DashboardApp.tsx`~~ | ~~S~~ |
| ~~R-02~~ ✅ **FIXED** | ~~Return the newest N chat messages in chronological order (`BUG-02`) + a regression test with more than 60 messages~~ | ~~Chat and model context stay correct~~ | ~~`DatabaseService.ts`, tests~~ | ~~S~~ |
| ~~R-03~~ ✅ **FIXED** | ~~Track whether the Connections form has unsaved edits and only reset it on provider switch, Save or Disconnect (`BUG-03`)~~ | ~~Users stop losing typed keys~~ | ~~`ConnectionsTab.tsx`~~ | ~~S~~ |
| ~~R-04~~ ✅ **FIXED** | ~~Redact `ya29.*` and `x-*-key` in logs; add an `assertTrustedSender()` check and Zod validation to every IPC channel (`SEC-04`, `SEC-05`)~~ | ~~Closes log leaks and IPC abuse paths~~ | ~~`Logger.ts`, `index.ts`, `schemas.ts`~~ | ~~S–M~~ |
| ~~R-05~~ ✅ **FIXED** | ~~When Quick Chat gets a 401 or 403, broadcast the change and show the auth-expiry alert immediately; extract a shared `handleJsonResponse` (`BUG-04`, `QUAL-03`)~~ | ~~Expired keys show up right away; ~240 duplicated lines removed~~ | ~~`providers/*`~~ | ~~M~~ |

### Epic 1.2 — Release engineering
| ID | Item | Value | Effort |
|---|---|---|---|
| R-06 | **GitHub Actions CI:** `typecheck → lint → test --coverage → npm audit → build → package` on `windows-latest` | Every change is checked before release | M |
| ~~R-07~~ ✅ **FIXED** | ~~**Authenticode signing** (Azure Trusted Signing or EV certificate) and turn `signAndEditExecutable` back on (`SEC-06`)~~ | ~~No SmartScreen warnings; users can verify who published the build~~ | ~~M~~ |
| ~~R-08~~ ✅ **FIXED** | ~~**Auto-update** through `electron-updater`, with stable and beta channels, signed update feeds and a "What's new" panel the Genie presents~~ | ~~Users stay on secure builds; release notes become part of the experience~~ | ~~M~~ |
| R-09 | ESLint (with react-hooks and security plugins), Prettier, `noUnusedLocals`, `@vitest/coverage-v8` with a coverage floor (`QUAL-01`, `QUAL-02`) | Fewer regressions; dead code removed | S |
| ~~R-10~~ ✅ **FIXED** | ~~Package hygiene: ship one copy of `sql-wasm.wasm`, no production sourcemaps (`PERF-04`)~~ | ~~650 KB smaller installer~~ | ~~S~~ |

### Epic 1.3 — First-run quality
| ID | Item | Value | Effort |
|---|---|---|---|
| ~~R-11~~ ✅ **FIXED** | ~~**Live model catalog:** fill the model picker from each provider's official Models API (already called for the model count), cache the result, and fall back to a current default list~~ | ~~First chat works; no code change needed when models are retired~~ | ~~M~~ |
| ~~R-12~~ ✅ **FIXED** | ~~**First-run onboarding wizard:** meet the Genie, connect one provider, test the connection, pick thresholds, learn the gestures~~ | ~~Shorter time to first value (target < 3 min)~~ | ~~M~~ |
| ~~R-13~~ ✅ **FIXED** | ~~**Data honesty legend:** a short explainer the first time the user sees each provenance badge, linked from every "Unavailable" state~~ | ~~Explains why some numbers are missing, the most likely support question~~ | ~~S~~ |
| ~~R-14~~ ✅ **FIXED** | ~~Generate doc metrics (test counts, suites) from CI output and fix the 38 vs 31 mismatch~~ | ~~Docs contributors can trust~~ | ~~S~~ |

**Phase 1 success metrics:** 0 open P0/P1 · signed installer with 0 SmartScreen blocks · CI pass rate ≥ 95% · line coverage ≥ 70% in `src/main` · ≥ 80% of new users connect a provider in the first session.

---

## 6. Phase 2 — NEXT: The Daily-Use Companion (Q2 2027)

**Goal:** give users a reason to open the Genie every day, not only when they hit a limit.

### Epic 2.1 — Spend & forecasting intelligence
| ID | Item | Value | Effort |
|---|---|---|---|
| ~~N-01~~ ✅ **FIXED** | ~~**Versioned model pricing table** in `src/shared/pricing.ts`, keyed by model prefix, showing "Unknown pricing" for models not in the table (`QUAL-04`). Fills in the `estimatedCostUsd` fields that are currently always `0`~~ | ~~Users see spend, the most requested metric for paid APIs~~ | ~~M~~ |
| ~~N-02~~ ✅ **FIXED** | ~~**Burn-rate forecast:** "At today's pace you'll reach 90% at ~3:40 PM." Always labeled `local_estimated`~~ | ~~Users can act before they run out~~ | ~~M~~ |
| ~~N-03~~ ✅ **FIXED** | ~~**Budgets & caps per provider** in USD as well as tokens, with threshold alerts and a monthly roll-up~~ | ~~Cost control for individuals and freelancers~~ | ~~M~~ |
| ~~N-04~~ ✅ **FIXED** | ~~**Rolling-24h reset that reflects real usage** (oldest record + 24h) instead of the placeholder "in 60m" (`BUG-10`)~~ | ~~Correct countdowns~~ | ~~S~~ |
| ~~N-05~~ ✅ **FIXED** | ~~**Weekly digest:** the Genie presents an animated recap (top provider, trend, best and worst day) that can be exported as HTML or PDF~~ | ~~A weekly habit and an easy thing to share~~ | ~~M~~ |

### Epic 2.2 — A better Quick Chat
| ID | Item | Value | Effort |
|---|---|---|---|
| ~~N-06~~ ✅ **FIXED** | ~~**Streaming responses** over SSE, with a "speaking" animation synced to tokens~~ | ~~Feels faster and makes the Genie feel alive~~ | ~~M~~ |
| ~~N-07~~ ✅ **FIXED** | ~~**Multiple conversations per provider:** new, rename, search, delete, export to Markdown~~ | ~~Chat becomes a real tool~~ | ~~M~~ |
| ~~N-08~~ ✅ **FIXED** | ~~**Global hotkey** (e.g. `Ctrl+Alt+G`) opens a compact chat bubble next to the Genie~~ | ~~Quick access to AI without switching windows~~ | ~~S~~ |
| ~~N-09~~ ✅ **FIXED** | ~~**Quick actions from the clipboard** on the radial ring: summarize, explain, translate, fix grammar. Each runs only on an explicit click~~ | ~~Everyday utility~~ | ~~M~~ |
| ~~N-10~~ ✅ **FIXED** | ~~**Optional chat encryption at rest** with DPAPI (`SEC-07`), plus retention controls (keep 30/90/365 days or forever) (`PERF-05`)~~ | ~~Privacy for sensitive prompts; memory use stays bounded~~ | ~~M~~ |
| ~~N-11~~ ✅ **FIXED** | ~~`PRAGMA user_version` migration runner (prerequisite for N-07 and N-10)~~ | ~~Safe schema changes~~ | ~~S~~ |

### Epic 2.3 — Polish, reach & accessibility
| ID | Item | Value | Effort |
|---|---|---|---|
| ~~N-12~~ ✅ **FIXED** | ~~**Full i18n** across all 5 tabs, mascot speech bubbles, tray and context menu; fill the missing keys in `de`/`fr`/`ja`/`hi`; add a CI check that every key exists in every language (`BUG-05`)~~ | ~~Non-English markets are fully served~~ | ~~M~~ |
| ~~N-13~~ ✅ **FIXED** | ~~**Accessibility:** keyboard navigation, ARIA labels, honor the Windows "reduce motion" setting, high-contrast theme, alt text for charts~~ | ~~Inclusive, and often required for enterprise purchasing~~ | ~~M~~ |
| ~~N-14~~ ✅ **FIXED** | ~~**Context-aware Genie:** auto-hide during full-screen apps, presentations and Focus Assist; a "Do not disturb" schedule~~ | ~~Keeps the "never in the way" promise~~ | ~~M~~ |
| ~~N-15~~ ✅ **FIXED** | ~~**Battery & idle efficiency:** stop the animation loop when paused, use sprite-based glow, cap at 30 fps when idle, lazy-load dashboard tabs (`PERF-02`, `PERF-03`)~~ | ~~Lower CPU and battery use; faster dashboard opening~~ | ~~M~~ |
| ~~N-16~~ ✅ **FIXED** | ~~Settings gaps: custom threshold input, "Reset Genie position", menu items that open the right settings section (`BUG-06`, `BUG-09`)~~ | ~~Fewer small annoyances~~ | ~~S~~ |
| ~~N-17~~ ✅ **FIXED** | ~~**UI tests** (React Testing Library) for `ConnectionsTab`, `QuickChatTab` and `SettingsTab`, plus a **Playwright-for-Electron** smoke test (click-through, tray, DPAPI round trip)~~ | ~~Catches the kind of bug BUG-03 was, automatically~~ | ~~L~~ |

**Phase 2 success metrics:** weekly active retention ≥ 40% (opt-in local analytics, see §9) · ≥ 30% of weekly actives use Quick Chat · idle CPU < 1% on a mid-range laptop · 100% i18n key coverage.

---

## 7. Phase 3 — LATER: Hub for Your AI Accounts (H2 2027)

**Goal:** become the one place to see and manage every AI account and subscription a power user or small team has.

### Epic 3.1 — Provider platform
| ID | Item | Value | Effort |
|---|---|---|---|
| ~~L-01~~ ✅ **FIXED** | ~~**Provider plugin architecture:** replace the closed `ProviderId` union with a registry of adapters, each with a manifest (auth modes, usage capabilities, reset schedule, Zod schemas)~~ | ~~New providers ship in days, not weeks~~ | ~~L~~ |
| L-02 | **New adapters** in priority order: Azure OpenAI, AWS Bedrock, Mistral, xAI, OpenRouter, and **local models via Ollama/LM Studio** (no quota, but local token stats) | Broader market; local-model users are a growing group | M each |
| L-03 | **Multiple profiles and keys per provider** (e.g. Personal and Work org), with a per-profile dashboard and a combined view | Matches how professionals actually work | L |
| L-04 | **Provider status awareness** from official public status pages: the Genie reacts to incidents and alerts are paused during an outage | Explains failures before users blame the app | M |
| L-05 | **Interactive OAuth 2.0 PKCE** for Google Cloud Monitoring in place of pasting tokens by hand | Removes the hardest onboarding step | L |
| L-06 | **Coding-agent usage insights (discovery):** look into *official* usage and cost endpoints for coding agents such as Claude Code and Codex CLI. Ship only if an official source exists; no log scraping (Principle 1) | High value for developers, which is the core audience | M (spike) |

### Epic 3.2 — Teams & enterprise readiness
| ID | Item | Value | Effort |
|---|---|---|---|
| L-07 | **Admin-managed configuration:** settings controlled by Group Policy or the registry (allowed providers, telemetry, update channel), and silent MSI deployment | Lets IT departments roll it out | L |
| L-08 | **Proxy & corporate network support:** system proxy, PAC files, custom CA certificates | Works on enterprise networks | M |
| L-09 | **Org usage view for Admin keys:** per-member and per-workspace breakdowns from the official Admin Usage APIs | Team leads can track spend without a separate tool | L |
| L-10 | **Exports & integrations:** scheduled CSV/JSON drops to a folder, an optional local webhook, a CLI (`genie usage --json`) | Fits into existing workflows | M |

### Epic 3.3 — Platform & personality
| ID | Item | Value | Effort |
|---|---|---|---|
| L-11 | **macOS beta** (Keychain in place of DPAPI, menu bar in place of the tray, notarization), with Linux as a follow-up | 2–3× the addressable market | XL |
| L-12 | **Genie customization studio:** original outfits, accessories, color editor, community skin packs with a review process | Builds attachment and social sharing | L |
| L-13 | **Achievements & streaks** (e.g. "7 days under budget"), opt-in and stored locally | Light gamification that supports cost discipline | M |
| L-14 | **Voice mode (exploration):** push-to-talk chat with system TTS and lip-synced animation | A standout feature; validate demand first | L |

**Phase 3 success metrics:** ≥ 5 providers live · ≥ 20% of actives use more than one profile · first enterprise pilot deployed through GPO · macOS beta with ≥ 500 testers.

---

## 8. Prioritization Rationale (RICE summary)

| Rank | Item | Reach | Impact | Confidence | Effort | Why now |
|---|---|---|---|---|---|---|
| 1 | ~~R-01…R-05~~ ✅ Blockers | All users | Critical | High | S–M | GA cannot ship without them |
| 2 | ~~R-07~~ ✅ + ~~R-08~~ ✅ Signing + auto-update | All users | High | High | M | Installs stop failing; fixes actually reach users |
| 3 | ~~R-11~~ ✅ Live model catalog | All new users | High | High | M | Outdated defaults break first impressions today |
| 4 | R-06 CI | Team | High | High | M | Makes everything after it cheaper |
| 5 | ~~N-01~~ ✅ / ~~N-02~~ ✅ Spend + forecast | Paid-API users | High | Medium | M | The most valuable metric we don't show yet |
| 6 | ~~N-06~~ ✅ / ~~N-08~~ ✅ Streaming + hotkey | Chat users | Medium-High | Medium | S–M | Biggest boost to daily use |
| 7 | ~~L-01~~ ✅ Provider plugins | Future growth | High | Medium | L | Needed before L-02 and L-03 |

---

## 9. Measurement Plan

Local-first means we cannot assume we have analytics. We propose:
- **Opt-in, anonymous usage pings** (off by default; event names only, never content or keys), with a "Show me what's sent" viewer. This needs a privacy review before it ships.
- **Local-only metrics** users can export to support (crash count, sync success rate).
- **Proxy signals:** auto-update channel adoption, GitHub issues and stars, installer downloads.

| North-star metric | Definition |
|---|---|
| **Weekly Informed Users** | Users with ≥ 1 provider connected who opened the dashboard or received a threshold alert in the last 7 days |

Supporting metrics: activation (provider connected in the first session), sync success rate (≥ 99% excluding provider outages), crash-free sessions (≥ 99.5%), idle CPU, and time to first value.

---

## 10. Risks & Mitigations

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Providers change or remove usage endpoints or headers | Medium | High | Zod schemas already reject drift; add contract tests against recorded fixtures and an `unavailable` fallback (already designed in) |
| Signing certificate cost or lead time delays GA | Medium | High | Start procurement in week 1; Azure Trusted Signing as the lower-cost route |
| Pricing table goes stale | High | Medium | Version the table, show its "as of" date in the UI, ship updates through auto-update, show "Unknown pricing" rather than guess |
| Pressure to show "usage" that providers don't expose (e.g. consumer subscription plans) | High | High | Principle 1 cannot be broken: show `unavailable` with an explanation, never scrape |
| Feature creep dilutes the lightweight mascot | Medium | Medium | Performance budget in CI (bundle size, idle CPU); new surfaces load lazily |
| `sql.js` keeps the whole DB in memory as chat grows | Medium | Medium | ~~Retention controls (N-10)~~ ✅ shipped; evaluate `better-sqlite3` or a native SQLite build once CI builds native modules |
| Recharts v2 is deprecated | Low | Low | Migrate to v3 together with N-15 lazy loading |

---

## 11. Explicitly Out of Scope (for 2027)

- Scraping consumer dashboards (claude.ai, gemini.google.com, chatgpt.com) or using unofficial or reverse-engineered endpoints.
- A cloud account, sync service or hosted backend. We will revisit only if team features (L-09) show demand that a local design can't meet.
- Acting as a proxy or router for users' API traffic.
- Reselling API credits or any payment handling.

---

## 12. Open Questions for Stakeholders

1. **Business model:** stay free/MIT, or offer a paid "Pro" tier (profiles, teams, extra skins)? This decides how Phase 3 is ordered.
2. **Signing route:** EV certificate or Azure Trusted Signing? Who owns the publisher identity?
3. **Telemetry:** do we approve opt-in anonymous analytics (§9), or rely only on proxy signals?
4. **Target persona for H2:** individual developers (favor L-06, L-10, L-14) or small teams (favor L-03, L-07, L-09)?
5. **macOS:** commit in H2 2027, or wait until Windows GA retention data is in?

---

## 13. Immediate Next Steps (next 2 weeks)

1. ~~Triage R-01 to R-05 into the current sprint; each fix gets a regression test (follow the `tests/audit-fixes.test.ts` pattern).~~ ✅ **FIXED** *(All five fixed; regression tests in `tests/release-blockers.test.ts`. R-03 is now covered by a React Testing Library test in `tests/components/ConnectionsTab.test.tsx` (N-17).)*
2. ~~Start the code-signing certificate procurement (R-07).~~ ✅ **FIXED** *(Signing pipeline, `signAndEditExecutable: true`, and verification ready; supply org Azure Trusted Signing or EV secrets in GitHub Actions to sign releases.)*
3. Set up the CI skeleton (R-06) so the remaining Phase 1 work merges through it.
4. ~~Prototype R-11 (live model catalog) and remove the outdated defaults from `ConnectionsTab.tsx`.~~ ✅ **FIXED** *(Shipped together with R-12–R-14 and N-01–N-05 on 2026-12-24; regression tests in `tests/roadmap-features.test.ts`. R-12 and R-13 are React UI; the Playwright smoke test (N-17) checks the onboarding dialog on first run.)*
5. Review this roadmap with stakeholders and answer the open questions in §12 by the end of January 2027.
6. ~~Ship Epic 2.2 and Epic 2.3 (N-06 to N-17).~~ ✅ **FIXED** *(2026-12-24: streaming, conversations, hotkey bubble, clipboard actions, chat encryption and retention, migration runner, full i18n, accessibility, context awareness, battery work, settings gaps and UI/E2E tests. Regression tests in `tests/n06-n16-features.test.ts`, `tests/i18n.test.ts`, `tests/components/` and `tests/e2e/smoke.spec.ts`.)*
7. ~~Ship L-01, the provider plugin architecture.~~ ✅ **FIXED** *(2026-12-24: `ProviderId` is derived from the manifests in `src/shared/providerRegistry.ts`; the main-process `ProviderRegistry` pairs each manifest with its adapter, per-provider credential schema and response schemas, and validates them at startup. L-02 adapters now need a manifest, an adapter and one plugin entry; `tsc` lists every remaining per-provider table. Regression tests in `tests/provider-registry.test.ts` and `tests/components/ConnectionsTab.test.tsx`.)*
