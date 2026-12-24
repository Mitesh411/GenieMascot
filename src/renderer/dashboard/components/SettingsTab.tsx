import React, { useEffect, useState } from 'react';
import {
  Sparkles,
  Bell,
  Sliders,
  Trash2,
  Wand2,
  Heart,
  Smile,
  Moon,
  PartyPopper,
  Brain,
  Volume2,
  Download,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Wallet,
  GraduationCap,
} from 'lucide-react';
import type {
  AppSettings,
  GenieAnimationState,
  GenieAppearance,
  GenieSize,
  ProviderBudget,
  ProviderId,
  SupportedLanguage,
  UpdateChannel,
  UpdateState,
} from '@shared/types';

interface Props {
  settings: AppSettings;
  updateState: UpdateState | null;
  isDark: boolean;
  onUpdate: (partial: Partial<AppSettings>) => Promise<void>;
  onCheckForUpdates: () => Promise<void>;
  onDownloadUpdate: () => Promise<void>;
  onInstallUpdate: () => Promise<void>;
  onChangeUpdateChannel: (channel: UpdateChannel) => Promise<void>;
  onOpenWhatsNew: () => void;
  onReplayOnboarding: () => void;
  onTestNotification: () => Promise<void>;
  onClearHistory: () => Promise<void>;
  onResetDatabase: () => Promise<void>;
}

const BUDGET_PROVIDERS: Array<{ id: ProviderId; name: string }> = [
  { id: 'claude', name: 'Anthropic Claude' },
  { id: 'gemini', name: 'Google Gemini' },
  { id: 'codex', name: 'OpenAI Codex' },
];

/** Parses a budget input: blank means "no budget"; invalid or non-positive values are rejected. */
export function parseBudgetInput(raw: string, integer: boolean): { ok: true; value: number | null } | { ok: false } {
  const trimmed = raw.trim().replace(/[$,\s]/g, '');
  if (trimmed === '') return { ok: true, value: null };
  const n = Number(trimmed);
  if (!Number.isFinite(n) || n <= 0) return { ok: false };
  return { ok: true, value: integer ? Math.round(n) : Math.round(n * 100) / 100 };
}

/** N-03: monthly budget editor for one provider. Saves on demand, not on every keystroke. */
const BudgetRow: React.FC<{
  providerId: ProviderId;
  name: string;
  budget: ProviderBudget;
  isDark: boolean;
  inputBg: string;
  mutedText: string;
  onSave: (id: ProviderId, budget: ProviderBudget) => Promise<void>;
}> = ({ providerId, name, budget, isDark, inputBg, mutedText, onSave }) => {
  const [usd, setUsd] = useState(budget.monthlyUsd !== null ? String(budget.monthlyUsd) : '');
  const [tokens, setTokens] = useState(budget.monthlyTokens !== null ? String(budget.monthlyTokens) : '');
  const [block, setBlock] = useState(budget.blockQuickChatWhenExceeded);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setUsd(budget.monthlyUsd !== null ? String(budget.monthlyUsd) : '');
    setTokens(budget.monthlyTokens !== null ? String(budget.monthlyTokens) : '');
    setBlock(budget.blockQuickChatWhenExceeded);
  }, [budget.monthlyUsd, budget.monthlyTokens, budget.blockQuickChatWhenExceeded]);

  const handleSave = async () => {
    const u = parseBudgetInput(usd, false);
    const t = parseBudgetInput(tokens, true);
    if (!u.ok || !t.ok) {
      setError('Enter a positive number, or leave blank for no budget.');
      return;
    }
    setError(null);
    await onSave(providerId, { monthlyUsd: u.value, monthlyTokens: t.value, blockQuickChatWhenExceeded: block });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  return (
    <div className={`rounded-xl border p-3 space-y-2 ${isDark ? 'border-slate-700/60 bg-slate-950/50' : 'border-slate-200 bg-slate-50'}`}>
      <div className="text-xs font-semibold">{name}</div>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-[11px]">
          <span className={mutedText}>Monthly USD</span>
          <input
            type="text"
            inputMode="decimal"
            value={usd}
            placeholder="No budget"
            onChange={(e) => setUsd(e.target.value)}
            className={`mt-1 w-full rounded-lg border px-2 py-1 text-xs ${inputBg}`}
          />
        </label>
        <label className="text-[11px]">
          <span className={mutedText}>Monthly tokens</span>
          <input
            type="text"
            inputMode="numeric"
            value={tokens}
            placeholder="No budget"
            onChange={(e) => setTokens(e.target.value)}
            className={`mt-1 w-full rounded-lg border px-2 py-1 text-xs ${inputBg}`}
          />
        </label>
      </div>
      <label className="flex items-center gap-2 text-[11px] cursor-pointer">
        <input type="checkbox" checked={block} onChange={(e) => setBlock(e.target.checked)} className="accent-cyan-400" />
        <span>Pause Quick Chat for this provider when a budget is reached</span>
      </label>
      <div className="flex items-center justify-between">
        <span className={`text-[11px] ${error ? 'text-rose-400' : 'text-emerald-400'}`}>{error ?? (saved ? 'Saved' : '')}</span>
        <button
          type="button"
          onClick={() => void handleSave()}
          className="px-3 py-1 rounded-lg text-xs font-semibold bg-cyan-500 text-slate-950 hover:bg-cyan-400"
        >
          Save
        </button>
      </div>
    </div>
  );
};

const APPEARANCE_CARDS: Array<{
  id: GenieAppearance;
  name: string;
  swatch: string;
}> = [
  {
    id: 'celestial_sapphire',
    name: 'Celestial Sapphire',
    swatch: 'from-cyan-400 via-blue-600 to-purple-600',
  },
  {
    id: 'astral_amethyst',
    name: 'Astral Amethyst',
    swatch: 'from-fuchsia-400 via-purple-600 to-indigo-700',
  },
  {
    id: 'aurora_emerald',
    name: 'Aurora Emerald',
    swatch: 'from-emerald-400 via-teal-500 to-sky-600',
  },
  {
    id: 'solaris_gold',
    name: 'Solaris Gold',
    swatch: 'from-amber-300 via-amber-500 to-indigo-700',
  },
];

export const SettingsTab: React.FC<Props> = ({
  settings,
  updateState,
  isDark,
  onUpdate,
  onCheckForUpdates,
  onDownloadUpdate,
  onInstallUpdate,
  onChangeUpdateChannel,
  onOpenWhatsNew,
  onReplayOnboarding,
  onTestNotification,
  onClearHistory,
  onResetDatabase,
}) => {
  const cardBg = isDark
    ? 'bg-slate-900/75 border-slate-700/60'
    : 'bg-white/90 border-slate-200 shadow-sm';
  const mutedText = isDark ? 'text-slate-400' : 'text-slate-500';
  const inputBg = isDark
    ? 'bg-slate-950 border-slate-700 text-slate-100'
    : 'bg-white border-slate-300 text-slate-900';

  const triggerPreview = (anim: GenieAnimationState, text: string) => {
    void window.genieAPI.triggerMascotAnimation({
      animation: anim,
      bubbleText: text,
      bubbleDurationMs: 2800,
      sound: anim === 'heart' ? 'heart' : anim === 'celebrate' ? 'celebrate' : 'chime',
    });
  };

  const toggleDailyThreshold = (pct: number) => {
    const exists = settings.notifications.dailyThresholds.includes(pct);
    const next = exists
      ? settings.notifications.dailyThresholds.filter((t) => t !== pct)
      : [...settings.notifications.dailyThresholds, pct].sort((a, b) => a - b);
    void onUpdate({ notifications: { ...settings.notifications, dailyThresholds: next } });
  };

  const toggleWeeklyThreshold = (pct: number) => {
    const exists = settings.notifications.weeklyThresholds.includes(pct);
    const next = exists
      ? settings.notifications.weeklyThresholds.filter((t) => t !== pct)
      : [...settings.notifications.weeklyThresholds, pct].sort((a, b) => a - b);
    void onUpdate({ notifications: { ...settings.notifications, weeklyThresholds: next } });
  };

  const toggleBudgetThreshold = (pct: number) => {
    const exists = settings.notifications.budgetThresholds.includes(pct);
    const next = exists
      ? settings.notifications.budgetThresholds.filter((t) => t !== pct)
      : [...settings.notifications.budgetThresholds, pct].sort((a, b) => a - b);
    void onUpdate({ notifications: { ...settings.notifications, budgetThresholds: next } });
  };

  const saveBudget = async (id: ProviderId, budget: ProviderBudget) => {
    await onUpdate({ budgets: { ...settings.budgets, [id]: budget } });
  };

  return (
    <div className="space-y-5">
      {/* Genie Appearance & Animation */}
      <div className={`rounded-2xl border p-5 space-y-4 ${cardBg}`}>
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-cyan-400" />
          <h3 className="text-sm font-semibold">Genie Mascot Appearance &amp; Motion</h3>
        </div>

        {/* Appearance Theme Presets */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {APPEARANCE_CARDS.map((card) => {
            const active = settings.genieAppearance === card.id;
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => void onUpdate({ genieAppearance: card.id })}
                className={`rounded-xl border p-2.5 text-left transition ${
                  active
                    ? 'border-cyan-400 bg-cyan-500/10'
                    : isDark
                      ? 'border-slate-700/70 hover:border-slate-500'
                      : 'border-slate-200 hover:border-slate-400'
                }`}
              >
                <div className={`h-7 rounded-lg bg-gradient-to-r ${card.swatch} mb-2`} />
                <div className="text-xs font-semibold">{card.name}</div>
              </button>
            );
          })}
        </div>

        {/* Size, Speed, Transparency */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-1">
          <div>
            <label className={`block text-xs mb-1.5 ${mutedText}`}>Genie Size</label>
            <select
              value={settings.genieSize}
              onChange={(e) => void onUpdate({ genieSize: e.target.value as GenieSize })}
              className={`w-full rounded-xl border px-3 py-2 text-xs ${inputBg}`}
            >
              <option value="small">Compact (250px)</option>
              <option value="medium">Standard (300px)</option>
              <option value="large">Large (350px)</option>
              <option value="xl">Extra Large (410px)</option>
            </select>
          </div>

          <div>
            <label className={`block text-xs mb-1.5 ${mutedText}`}>
              Animation Speed ({settings.animationSpeed.toFixed(1)}x)
            </label>
            <input
              type="range"
              min={0.5}
              max={2.0}
              step={0.1}
              value={settings.animationSpeed}
              onChange={(e) => void onUpdate({ animationSpeed: Number(e.target.value) })}
              className="w-full accent-cyan-400"
            />
          </div>

          <div>
            <label className={`block text-xs mb-1.5 ${mutedText}`}>
              Window Transparency ({Math.round(settings.transparency * 100)}%)
            </label>
            <input
              type="range"
              min={0.5}
              max={1.0}
              step={0.05}
              value={settings.transparency}
              onChange={(e) => void onUpdate({ transparency: Number(e.target.value) })}
              className="w-full accent-cyan-400"
            />
          </div>
        </div>

        {/* Animation Playground */}
        <div className="pt-2 border-t border-slate-700/30">
          <div className={`text-xs font-medium mb-2 ${mutedText}`}>
            Test Genie Animations Live on Desktop
          </div>
          <div className="flex flex-wrap gap-2">
            {[
              { anim: 'wave' as const, label: 'Wave', icon: Smile, msg: '👋 Hello there!' },
              { anim: 'heart' as const, label: 'Heart ❤️', icon: Heart, msg: '❤️ Sending good vibes!' },
              { anim: 'laugh' as const, label: 'Laugh', icon: Smile, msg: '😄 Haha, delightful!' },
              { anim: 'thinking' as const, label: 'Thinking', icon: Brain, msg: '🔮 Pondering deeply...' },
              { anim: 'celebrate' as const, label: 'Celebrate', icon: PartyPopper, msg: '🎉 Woohoo! Milestone reached!' },
              { anim: 'magic_wand' as const, label: 'Magic Wand', icon: Wand2, msg: '🪄 Abracadabra!' },
              { anim: 'sleeping' as const, label: 'Sleep', icon: Moon, msg: '💤 Entering sleep mode...' },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.anim}
                  type="button"
                  onClick={() => triggerPreview(item.anim, item.msg)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition ${
                    isDark
                      ? 'border-slate-700 hover:bg-slate-800 text-slate-200'
                      : 'border-slate-300 hover:bg-slate-100 text-slate-800'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 text-cyan-400" />
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* System & Behavior Settings */}
      <div className={`rounded-2xl border p-5 space-y-4 ${cardBg}`}>
        <div className="flex items-center gap-2">
          <Sliders className="w-4 h-4 text-purple-400" />
          <h3 className="text-sm font-semibold">Application &amp; Windows Preferences</h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className={`block text-xs mb-1.5 ${mutedText}`}>Dashboard Theme</label>
            <select
              value={settings.theme}
              onChange={(e) => void onUpdate({ theme: e.target.value as 'dark' | 'light' })}
              className={`w-full rounded-xl border px-3 py-2 text-xs ${inputBg}`}
            >
              <option value="dark">Dark Celestial</option>
              <option value="light">Light Frost</option>
            </select>
          </div>

          <div>
            <label className={`block text-xs mb-1.5 ${mutedText}`}>Language</label>
            <select
              value={settings.language}
              onChange={(e) => void onUpdate({ language: e.target.value as SupportedLanguage })}
              className={`w-full rounded-xl border px-3 py-2 text-xs ${inputBg}`}
            >
              <option value="en">English</option>
              <option value="es">Español</option>
              <option value="fr">Français</option>
              <option value="de">Deutsch</option>
              <option value="ja">日本語</option>
              <option value="hi">हिन्दी</option>
            </select>
          </div>

          <div>
            <label className={`block text-xs mb-1.5 ${mutedText}`}>Data Refresh Interval</label>
            <select
              value={settings.refreshIntervalMinutes}
              onChange={(e) => void onUpdate({ refreshIntervalMinutes: Number(e.target.value) })}
              className={`w-full rounded-xl border px-3 py-2 text-xs ${inputBg}`}
            >
              <option value={1}>Every 1 minute</option>
              <option value={5}>Every 5 minutes</option>
              <option value={15}>Every 15 minutes (Recommended)</option>
              <option value={30}>Every 30 minutes</option>
              <option value={60}>Every 60 minutes</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
          {[
            {
              key: 'alwaysOnTop' as const,
              label: 'Always on Top',
              checked: settings.alwaysOnTop,
            },
            {
              key: 'launchAtStartup' as const,
              label: 'Launch at Windows Startup',
              checked: settings.launchAtStartup,
            },
            {
              key: 'soundEffects' as const,
              label: 'Sound Effects',
              checked: settings.soundEffects,
            },
            {
              key: 'animationsPaused' as const,
              label: 'Pause Animations',
              checked: settings.animationsPaused,
            },
          ].map((toggle) => (
            <label
              key={toggle.key}
              className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-xs cursor-pointer ${
                isDark ? 'border-slate-700/60 bg-slate-950/50' : 'border-slate-200 bg-slate-50'
              }`}
            >
              <span className="font-medium">{toggle.label}</span>
              <input
                type="checkbox"
                checked={toggle.checked}
                onChange={(e) => void onUpdate({ [toggle.key]: e.target.checked })}
                className="accent-cyan-400 w-4 h-4"
              />
            </label>
          ))}
        </div>
      </div>

      {/* Smart Notifications Settings */}
      <div className={`rounded-2xl border p-5 space-y-4 ${cardBg}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-amber-400" />
            <h3 className="text-sm font-semibold">Smart Genie Notifications</h3>
          </div>
          <button
            type="button"
            onClick={() => void onTestNotification()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-amber-500/20 text-amber-300 border border-amber-400/35 hover:bg-amber-500/30 transition"
          >
            <Volume2 className="w-3.5 h-3.5" /> Send Test Alert
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <div className={`text-xs mb-2 ${mutedText}`}>Daily Usage Alert Thresholds</div>
            <div className="flex flex-wrap gap-2">
              {[50, 75, 90, 100].map((pct) => {
                const active = settings.notifications.dailyThresholds.includes(pct);
                return (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => toggleDailyThreshold(pct)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition ${
                      active
                        ? 'bg-cyan-500 text-slate-950 border-cyan-400'
                        : 'border-slate-700 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {pct}%
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className={`text-xs mb-2 ${mutedText}`}>Weekly Usage Alert Thresholds</div>
            <div className="flex flex-wrap gap-2">
              {[50, 75, 90, 100].map((pct) => {
                const active = settings.notifications.weeklyThresholds.includes(pct);
                return (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => toggleWeeklyThreshold(pct)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition ${
                      active
                        ? 'bg-purple-500 text-white border-purple-400'
                        : 'border-slate-700 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {pct}%
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {(
            [
              ['enabled', 'Enable All Notifications'],
              ['notifyQuotaRenewal', 'Quota Renewal Alerts'],
              ['notifyConnectionIssues', 'Connection & Auth Alerts'],
              ['notifyWeeklyReport', 'Weekly Report Ready Alert'],
              ['showGenieBubble', 'Show Genie Speech Bubble'],
              ['showWindowsToast', 'Show Windows Toast'],
            ] as const
          ).map(([field, label]) => (
            <label
              key={field}
              className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs cursor-pointer ${
                isDark ? 'border-slate-700/60 bg-slate-950/50' : 'border-slate-200 bg-slate-50'
              }`}
            >
              <span>{label}</span>
              <input
                type="checkbox"
                checked={settings.notifications[field]}
                onChange={(e) =>
                  void onUpdate({
                    notifications: { ...settings.notifications, [field]: e.target.checked },
                  })
                }
                className="accent-cyan-400 w-4 h-4"
              />
            </label>
          ))}
        </div>
      </div>

      {/* Budgets & Caps (N-03) */}
      <div className={`rounded-2xl border p-5 space-y-4 ${cardBg}`}>
        <div className="flex items-center gap-2">
          <Wallet className="w-4 h-4 text-emerald-400" />
          <h3 className="text-sm font-semibold">Budgets &amp; Caps</h3>
        </div>
        <p className={`text-xs ${mutedText}`}>
          Monthly budgets per provider. Spend is estimated on this PC from the pricing table, so treat it as a guide,
          not your bill. The pause only stops Quick Chat in AI Genie; it does not change your provider account.
        </p>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
          {BUDGET_PROVIDERS.map((p) => (
            <BudgetRow
              key={p.id}
              providerId={p.id}
              name={p.name}
              budget={settings.budgets[p.id]}
              isDark={isDark}
              inputBg={inputBg}
              mutedText={mutedText}
              onSave={saveBudget}
            />
          ))}
        </div>
        <div>
          <div className={`text-xs mb-2 ${mutedText}`}>Budget Alert Thresholds</div>
          <div className="flex flex-wrap gap-2">
            {[50, 75, 90, 100].map((pct) => {
              const active = settings.notifications.budgetThresholds.includes(pct);
              return (
                <button
                  key={pct}
                  type="button"
                  onClick={() => toggleBudgetThreshold(pct)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition ${
                    active
                      ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                      : 'border-slate-700 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {pct}%
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Getting started (R-12) */}
      <div className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 ${cardBg}`}>
        <div className="flex items-center gap-2">
          <GraduationCap className="w-4 h-4 text-cyan-400" />
          <div>
            <h3 className="text-sm font-semibold">Getting Started</h3>
            <p className={`text-xs ${mutedText}`}>Replay the welcome tour: connect a provider, set alerts, learn the gestures.</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onReplayOnboarding}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-cyan-500/15 text-cyan-400 border border-cyan-500/35 hover:bg-cyan-500/25 transition"
        >
          <Sparkles className="w-3.5 h-3.5" /> Replay onboarding
        </button>
      </div>

      {/* Auto-Updates & Release Channel (R-08) */}
      <div className={`rounded-2xl border p-4 space-y-4 ${cardBg}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <h3 className="text-sm font-semibold">Updates &amp; Release Channel</h3>
            {updateState && (
              <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-cyan-500/15 text-cyan-400 border border-cyan-500/30">
                v{updateState.currentVersion}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenWhatsNew}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium text-indigo-400 border border-indigo-500/35 hover:bg-indigo-500/10 transition"
            >
              <Sparkles className="w-3.5 h-3.5" /> What&apos;s New
            </button>
            <button
              type="button"
              disabled={updateState?.status === 'checking' || updateState?.status === 'downloading'}
              onClick={() => void onCheckForUpdates()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-cyan-500/15 text-cyan-400 border border-cyan-500/35 hover:bg-cyan-500/25 disabled:opacity-50 transition"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${updateState?.status === 'checking' ? 'animate-spin' : ''}`}
              />
              {updateState?.status === 'checking' ? 'Checking...' : 'Check for Updates'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
          <div>
            <label className={`block text-xs font-medium mb-1.5 ${mutedText}`}>
              Signed Update Channel
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(['stable', 'beta'] as UpdateChannel[]).map((ch) => (
                <button
                  key={ch}
                  type="button"
                  onClick={() => void onChangeUpdateChannel(ch)}
                  className={`py-2 px-3 rounded-xl text-xs font-semibold border transition text-left ${
                    settings.updateChannel === ch
                      ? 'border-cyan-400 bg-cyan-500/15 text-cyan-400'
                      : isDark
                        ? 'border-slate-700 bg-slate-950/60 text-slate-300'
                        : 'border-slate-200 bg-slate-50 text-slate-700'
                  }`}
                >
                  <div className="capitalize">{ch}</div>
                  <div className="text-[10px] font-normal opacity-75">
                    {ch === 'stable' ? 'Verified GA builds' : 'Early previews'}
                  </div>
                </button>
              ))}
            </div>
          </div>

          <label
            className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-xs cursor-pointer ${
              isDark ? 'border-slate-700/60 bg-slate-950/50' : 'border-slate-200 bg-slate-50'
            }`}
          >
            <div>
              <div className="font-medium">Automatically check for updates</div>
              <div className={`text-[11px] ${mutedText}`}>
                Verifies Authenticode signatures before installing
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.autoCheckUpdates}
              onChange={(e) => void onUpdate({ autoCheckUpdates: e.target.checked })}
              className="accent-cyan-400 w-4 h-4"
            />
          </label>
        </div>

        {updateState && (
          <div
            className={`rounded-xl border px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2 ${
              isDark ? 'border-slate-700/60 bg-slate-950/50' : 'border-slate-200 bg-slate-50'
            }`}
          >
            <span className={mutedText}>
              {updateState.status === 'available' &&
                `Update v${updateState.availableVersion} is ready to download from the signed ${updateState.channel} feed.`}
              {updateState.status === 'downloading' &&
                `Downloading v${updateState.availableVersion}... ${updateState.downloadPercent ?? 0}%`}
              {updateState.status === 'downloaded' &&
                `Signed update v${updateState.availableVersion} downloaded and ready to install.`}
              {updateState.status === 'not_available' &&
                `You're up to date on the ${updateState.channel} channel.`}
              {updateState.status === 'unsupported' &&
                'Auto-updates activate automatically in installed Windows releases (disabled in dev/portable mode).'}
              {updateState.status === 'error' &&
                `Update check failed: ${updateState.error ?? 'Unknown error'}`}
              {(updateState.status === 'idle' || updateState.status === 'checking') &&
                `Signed ${updateState.channel} feed ready${
                  updateState.lastCheckedAt
                    ? ` · Last checked ${new Date(updateState.lastCheckedAt).toLocaleTimeString()}`
                    : ''
                }`}
            </span>
            {updateState.status === 'available' && (
              <button
                type="button"
                onClick={() => void onDownloadUpdate()}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-cyan-500 text-slate-950 font-semibold hover:bg-cyan-400 transition"
              >
                <Download className="w-3.5 h-3.5" /> Download Update
              </button>
            )}
            {updateState.status === 'downloaded' && (
              <button
                type="button"
                onClick={() => void onInstallUpdate()}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-500 text-slate-950 font-semibold hover:bg-emerald-400 transition"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Restart &amp; Install
              </button>
            )}
          </div>
        )}
      </div>

      {/* Data Management */}
      <div className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 ${cardBg}`}>
        <div className="text-xs">
          <div className="font-semibold">Local SQLite Usage History</div>
          <p className={mutedText}>
            All analytics and chat logs stay 100% local on your PC. You can clear recorded history at any time.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void onClearHistory()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium text-amber-400 border border-amber-500/30 hover:bg-amber-500/10 transition"
          >
            <Trash2 className="w-3.5 h-3.5" /> Clear Usage History
          </button>
          <button
            type="button"
            onClick={() => void onResetDatabase()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium text-rose-400 border border-rose-500/30 hover:bg-rose-500/10 transition"
          >
            <Trash2 className="w-3.5 h-3.5" /> Reset Database
          </button>
        </div>
      </div>
    </div>
  );
};
