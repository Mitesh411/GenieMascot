import React, { useEffect, useRef, useState } from 'react';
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
  Lock,
  Keyboard,
  EyeOff,
  Accessibility,
  Home,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  ContextAwarenessPreferences,
  ContextState,
  DashboardTheme,
  GenieAnimationState,
  GenieAppearance,
  GenieSize,
  HotkeyStatus,
  ProviderBudget,
  ProviderConnectionConfig,
  ProviderId,
  ReduceMotionPreference,
  SettingsSection,
  SupportedLanguage,
  UpdateChannel,
  UpdateState,
} from '@shared/types';
import { LANGUAGE_NATIVE_NAMES, SUPPORTED_LANGUAGES, type MessageKey } from '@shared/i18n';
import { RETENTION_CHOICES } from '@shared/defaults';
import { acceleratorFromKeyboardEvent, formatAccelerator } from '@shared/hotkey';
import { useI18n } from '@renderer/shared/i18n';
import { useSystemReducedMotion } from '@renderer/shared/accessibility';

interface Props {
  settings: AppSettings;
  updateState: UpdateState | null;
  isDark: boolean;
  vaultAvailable: boolean;
  configs: Record<ProviderId, ProviderConnectionConfig> | null;
  hotkeyStatus: HotkeyStatus | null;
  contextState: ContextState | null;
  /** N-16: scroll to and focus this section (nonce re-triggers for repeated menu clicks). */
  focusSection: { section: SettingsSection; nonce: number } | null;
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

const PROVIDER_IDS: ProviderId[] = ['claude', 'gemini', 'codex'];
const PRESET_THRESHOLDS = [50, 75, 90, 100];
const MAX_THRESHOLDS = 10;
const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];

/** Parses a budget input: blank means "no budget"; invalid or non-positive values are rejected. */
export function parseBudgetInput(raw: string, integer: boolean): { ok: true; value: number | null } | { ok: false } {
  const trimmed = raw.trim().replace(/[$,\s]/g, '');
  if (trimmed === '') return { ok: true, value: null };
  const n = Number(trimmed);
  if (!Number.isFinite(n) || n <= 0) return { ok: false };
  return { ok: true, value: integer ? Math.round(n) : Math.round(n * 100) / 100 };
}

/** N-16 (BUG-09): parses a custom alert threshold, 1–100 whole percent. */
export function parseThresholdInput(raw: string): number | null {
  const trimmed = raw.trim().replace(/%$/, '');
  if (!/^\d{1,3}$/.test(trimmed)) return null;
  const n = Number(trimmed);
  return n >= 1 && n <= 100 ? n : null;
}

const SectionCard: React.FC<{
  id: SettingsSection;
  title: string;
  icon: React.ReactNode;
  cardBg: string;
  actions?: React.ReactNode;
  highlighted: boolean;
  children: React.ReactNode;
}> = ({ id, title, icon, cardBg, actions, highlighted, children }) => (
  <section
    id={`settings-${id}`}
    aria-labelledby={`settings-${id}-title`}
    tabIndex={-1}
    className={`rounded-2xl border p-5 space-y-4 scroll-mt-4 transition-shadow ${cardBg} ${
      highlighted ? 'ring-2 ring-cyan-400' : ''
    }`}
  >
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2">
        <span aria-hidden="true">{icon}</span>
        <h2 id={`settings-${id}-title`} className="text-sm font-semibold">
          {title}
        </h2>
      </div>
      {actions}
    </div>
    {children}
  </section>
);

const Toggle: React.FC<{
  label: string;
  hint?: string;
  checked: boolean;
  disabled?: boolean;
  isDark: boolean;
  mutedText: string;
  onChange: (checked: boolean) => void;
}> = ({ label, hint, checked, disabled, isDark, mutedText, onChange }) => (
  <label
    className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-xs ${
      disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
    } ${isDark ? 'border-slate-700/60 bg-slate-950/50' : 'border-slate-200 bg-slate-50'}`}
  >
    <span>
      <span className="font-medium block">{label}</span>
      {hint && <span className={`text-[11px] ${mutedText}`}>{hint}</span>}
    </span>
    <input
      type="checkbox"
      checked={checked}
      disabled={disabled}
      onChange={(e) => onChange(e.target.checked)}
      className="accent-cyan-400 w-4 h-4 shrink-0"
    />
  </label>
);

/** N-16: preset chips plus a custom value; each active threshold can be removed. */
const ThresholdEditor: React.FC<{
  label: string;
  values: number[];
  accent: string;
  inputBg: string;
  mutedText: string;
  onChange: (next: number[]) => void;
}> = ({ label, values, accent, inputBg, mutedText, onChange }) => {
  const { t } = useI18n();
  const [custom, setCustom] = useState('');
  const [error, setError] = useState<string | null>(null);
  const groupId = `thr-${label.replace(/\W+/g, '-').toLowerCase()}`;
  const toggle = (pct: number) => {
    const next = values.includes(pct) ? values.filter((v) => v !== pct) : [...values, pct];
    onChange(next.sort((a, b) => a - b));
  };
  const add = () => {
    const n = parseThresholdInput(custom);
    if (n === null) {
      setError(t('settings.thresholds.invalid'));
      return;
    }
    if (!values.includes(n) && values.length >= MAX_THRESHOLDS) {
      setError(t('settings.thresholds.tooMany', { max: MAX_THRESHOLDS }));
      return;
    }
    setError(null);
    setCustom('');
    if (!values.includes(n)) onChange([...values, n].sort((a, b) => a - b));
  };
  const chips = Array.from(new Set([...PRESET_THRESHOLDS, ...values])).sort((a, b) => a - b);
  return (
    <div role="group" aria-labelledby={groupId}>
      <div id={groupId} className={`text-xs mb-2 ${mutedText}`}>
        {label}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {chips.map((pct) => {
          const active = values.includes(pct);
          return (
            <button
              key={pct}
              type="button"
              aria-pressed={active}
              onClick={() => toggle(pct)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition ${
                active ? accent : 'border-slate-700 text-slate-400 hover:text-slate-200'
              }`}
            >
              {pct}%
            </button>
          );
        })}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
          className="inline-flex items-center gap-1"
        >
          <label className="sr-only" htmlFor={`${groupId}-custom`}>
            {t('settings.thresholds.custom')}
          </label>
          <input
            id={`${groupId}-custom`}
            type="text"
            inputMode="numeric"
            value={custom}
            placeholder={t('settings.thresholds.customPlaceholder')}
            onChange={(e) => setCustom(e.target.value)}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? `${groupId}-err` : undefined}
            className={`w-20 rounded-lg border px-2 py-1 text-xs ${inputBg}`}
          />
          <button type="submit" className="px-2 py-1 rounded-lg text-xs font-semibold border border-slate-600 hover:bg-slate-500/10">
            {t('settings.thresholds.add')}
          </button>
        </form>
      </div>
      {error && (
        <p id={`${groupId}-err`} role="alert" className="text-[11px] text-rose-400 mt-1">
          {error}
        </p>
      )}
    </div>
  );
};

/** N-03: monthly budget editor for one provider. Saves on demand, not on every keystroke. */
const BudgetRow: React.FC<{
  providerId: ProviderId;
  budget: ProviderBudget;
  isDark: boolean;
  inputBg: string;
  mutedText: string;
  onSave: (id: ProviderId, budget: ProviderBudget) => Promise<void>;
}> = ({ providerId, budget, isDark, inputBg, mutedText, onSave }) => {
  const { t } = useI18n();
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
    const tk = parseBudgetInput(tokens, true);
    if (!u.ok || !tk.ok) {
      setError(t('settings.budgets.invalid'));
      return;
    }
    setError(null);
    await onSave(providerId, { monthlyUsd: u.value, monthlyTokens: tk.value, blockQuickChatWhenExceeded: block });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  return (
    <div className={`rounded-xl border p-3 space-y-2 ${isDark ? 'border-slate-700/60 bg-slate-950/50' : 'border-slate-200 bg-slate-50'}`}>
      <h3 className="text-xs font-semibold">{t(`provider.${providerId}.full` as MessageKey)}</h3>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-[11px]">
          <span className={mutedText}>{t('settings.budgets.usd')}</span>
          <input
            type="text"
            inputMode="decimal"
            value={usd}
            placeholder={t('settings.budgets.none')}
            onChange={(e) => setUsd(e.target.value)}
            className={`mt-1 w-full rounded-lg border px-2 py-1 text-xs ${inputBg}`}
          />
        </label>
        <label className="text-[11px]">
          <span className={mutedText}>{t('settings.budgets.tokens')}</span>
          <input
            type="text"
            inputMode="numeric"
            value={tokens}
            placeholder={t('settings.budgets.none')}
            onChange={(e) => setTokens(e.target.value)}
            className={`mt-1 w-full rounded-lg border px-2 py-1 text-xs ${inputBg}`}
          />
        </label>
      </div>
      <label className="flex items-center gap-2 text-[11px] cursor-pointer">
        <input type="checkbox" checked={block} onChange={(e) => setBlock(e.target.checked)} className="accent-cyan-400" />
        <span>{t('settings.budgets.pause')}</span>
      </label>
      <div className="flex items-center justify-between">
        <span role="status" className={`text-[11px] ${error ? 'text-rose-400' : 'text-emerald-400'}`}>
          {error ?? (saved ? t('settings.saved') : '')}
        </span>
        <button
          type="button"
          onClick={() => void handleSave()}
          className="px-3 py-1 rounded-lg text-xs font-semibold bg-cyan-500 text-slate-950 hover:bg-cyan-400"
        >
          {t('common.save')}
        </button>
      </div>
    </div>
  );
};

const APPEARANCE_CARDS: Array<{ id: GenieAppearance; swatch: string }> = [
  { id: 'celestial_sapphire', swatch: 'from-cyan-400 via-blue-600 to-purple-600' },
  { id: 'astral_amethyst', swatch: 'from-fuchsia-400 via-purple-600 to-indigo-700' },
  { id: 'aurora_emerald', swatch: 'from-emerald-400 via-teal-500 to-sky-600' },
  { id: 'solaris_gold', swatch: 'from-amber-300 via-amber-500 to-indigo-700' },
];

/** N-08: press-a-shortcut field for the global hotkey. */
const HotkeyField: React.FC<{
  value: string;
  inputBg: string;
  onSave: (accelerator: string) => void;
}> = ({ value, inputBg, onSave }) => {
  const { t } = useI18n();
  const [recording, setRecording] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        aria-label={t('settings.hotkey.recordLabel', { current: formatAccelerator(value) })}
        onClick={() => {
          setRecording(true);
          setHint(t('settings.hotkey.pressNow'));
        }}
        onBlur={() => {
          setRecording(false);
          setHint(null);
        }}
        onKeyDown={(e) => {
          if (!recording) return;
          e.preventDefault();
          e.stopPropagation();
          if (e.key === 'Escape') {
            setRecording(false);
            setHint(null);
            return;
          }
          const acc = acceleratorFromKeyboardEvent(e);
          if (acc) {
            setRecording(false);
            setHint(null);
            onSave(acc);
          } else if (!['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) {
            setHint(t('settings.hotkey.needsModifier'));
          }
        }}
        className={`min-w-[160px] rounded-xl border px-3 py-2 text-xs font-mono text-left ${inputBg} ${recording ? 'border-cyan-400' : ''}`}
      >
        {recording ? t('settings.hotkey.recording') : formatAccelerator(value)}
      </button>
      {hint && (
        <span role="status" className="text-[11px] text-slate-400">
          {hint}
        </span>
      )}
    </div>
  );
};

export const SettingsTab: React.FC<Props> = ({
  settings,
  updateState,
  isDark,
  vaultAvailable,
  configs,
  hotkeyStatus,
  contextState,
  focusSection,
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
  const { t, locale } = useI18n();
  const systemReduced = useSystemReducedMotion();
  const [highlight, setHighlight] = useState<SettingsSection | null>(null);
  const [privacyBusy, setPrivacyBusy] = useState(false);
  const [privacyMessage, setPrivacyMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const highlightTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // N-16: deep-link from the tray / context menu to a section.
  useEffect(() => {
    if (!focusSection) return;
    const el = document.getElementById(`settings-${focusSection.section}`);
    if (!el) return;
    el.scrollIntoView({ block: 'start' });
    el.focus({ preventScroll: true });
    setHighlight(focusSection.section);
    if (highlightTimer.current) clearTimeout(highlightTimer.current);
    highlightTimer.current = setTimeout(() => setHighlight(null), 1800);
  }, [focusSection]);

  const cardBg = isDark ? 'bg-slate-900/75 border-slate-700/60' : 'bg-white/90 border-slate-200 shadow-sm';
  const mutedText = isDark ? 'text-slate-400' : 'text-slate-500';
  const inputBg = isDark ? 'bg-slate-950 border-slate-700 text-slate-100' : 'bg-white border-slate-300 text-slate-900';
  const toggleProps = { isDark, mutedText };

  const triggerPreview = (anim: GenieAnimationState, text: string) => {
    void window.genieAPI.triggerMascotAnimation({
      animation: anim,
      bubbleText: text,
      bubbleDurationMs: 2800,
      sound: anim === 'heart' ? 'heart' : anim === 'celebrate' ? 'celebrate' : 'chime',
    });
  };

  const setNotifications = (patch: Partial<AppSettings['notifications']>) =>
    void onUpdate({ notifications: { ...settings.notifications, ...patch } });
  const setContext = (patch: Partial<ContextAwarenessPreferences>) =>
    void onUpdate({ contextAwareness: { ...settings.contextAwareness, ...patch } });

  const saveBudget = async (id: ProviderId, budget: ProviderBudget) => {
    await onUpdate({ budgets: { ...settings.budgets, [id]: budget } });
  };

  const changeEncryption = async (enabled: boolean) => {
    setPrivacyBusy(true);
    setPrivacyMessage(null);
    try {
      const res = await window.genieAPI.setChatEncryption(enabled);
      if (!res.success) {
        setPrivacyMessage({ ok: false, text: res.error ?? t('settings.privacy.failed') });
      } else {
        const base = enabled
          ? t('settings.privacy.encrypted', { count: res.converted })
          : t('settings.privacy.decrypted', { count: res.converted });
        const extra = res.unreadable > 0 ? ` ${t('settings.privacy.unreadable', { count: res.unreadable })}` : '';
        setPrivacyMessage({ ok: true, text: base + extra });
      }
    } finally {
      setPrivacyBusy(false);
    }
  };

  const hotkeyMessage = (() => {
    if (!settings.globalHotkeyEnabled) return t('settings.hotkey.statusOff');
    if (!hotkeyStatus) return '';
    if (hotkeyStatus.registered) return t('settings.hotkey.statusActive', { hotkey: formatAccelerator(hotkeyStatus.accelerator) });
    if (hotkeyStatus.error === 'in_use') return t('settings.hotkey.statusInUse', { hotkey: formatAccelerator(hotkeyStatus.accelerator) });
    return t('settings.hotkey.statusInvalid');
  })();

  const connectedIds = PROVIDER_IDS.filter((id) => configs?.[id]?.hasApiKey);
  const ctx = settings.contextAwareness;
  const weekdayName = (d: number) =>
    new Date(2024, 0, 7 + d).toLocaleDateString(locale, { weekday: 'short' }); // 2024-01-07 is a Sunday

  const previews: Array<{ anim: GenieAnimationState; key: string; icon: React.ComponentType<{ className?: string }> }> = [
    { anim: 'wave', key: 'wave', icon: Smile },
    { anim: 'heart', key: 'heart', icon: Heart },
    { anim: 'laugh', key: 'laugh', icon: Smile },
    { anim: 'thinking', key: 'thinking', icon: Brain },
    { anim: 'celebrate', key: 'celebrate', icon: PartyPopper },
    { anim: 'magic_wand', key: 'magic_wand', icon: Wand2 },
    { anim: 'sleeping', key: 'sleeping', icon: Moon },
  ];

  return (
    <div className="space-y-5">
      {/* Genie Appearance & Animation */}
      <SectionCard
        id="appearance"
        title={t('settings.appearance.title')}
        icon={<Sparkles className="w-4 h-4 text-cyan-400" />}
        cardBg={cardBg}
        highlighted={highlight === 'appearance'}
        actions={
          <button
            type="button"
            onClick={() => void window.genieAPI.resetMascotPosition()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-cyan-500/15 text-cyan-400 border border-cyan-500/35 hover:bg-cyan-500/25 transition"
          >
            <Home aria-hidden="true" className="w-3.5 h-3.5" /> {t('settings.appearance.resetPosition')}
          </button>
        }
      >
        <div role="radiogroup" aria-label={t('settings.appearance.theme')} className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {APPEARANCE_CARDS.map((card) => {
            const active = settings.genieAppearance === card.id;
            return (
              <button
                key={card.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => void onUpdate({ genieAppearance: card.id })}
                className={`rounded-xl border p-2.5 text-left transition ${
                  active
                    ? 'border-cyan-400 bg-cyan-500/10'
                    : isDark
                      ? 'border-slate-700/70 hover:border-slate-500'
                      : 'border-slate-200 hover:border-slate-400'
                }`}
              >
                <div aria-hidden="true" className={`h-7 rounded-lg bg-gradient-to-r ${card.swatch} mb-2`} />
                <div className="text-xs font-semibold">{t(`settings.appearance.${card.id}` as MessageKey)}</div>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-1">
          <div>
            <label htmlFor="genie-size" className={`block text-xs mb-1.5 ${mutedText}`}>
              {t('settings.appearance.size')}
            </label>
            <select
              id="genie-size"
              value={settings.genieSize}
              onChange={(e) => void onUpdate({ genieSize: e.target.value as GenieSize })}
              className={`w-full rounded-xl border px-3 py-2 text-xs ${inputBg}`}
            >
              {(['small', 'medium', 'large', 'xl'] as GenieSize[]).map((size) => (
                <option key={size} value={size}>
                  {t(`settings.appearance.size.${size}` as MessageKey)}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="anim-speed" className={`block text-xs mb-1.5 ${mutedText}`}>
              {t('settings.appearance.speed', { value: settings.animationSpeed.toFixed(1) })}
            </label>
            <input
              id="anim-speed"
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
            <label htmlFor="transparency" className={`block text-xs mb-1.5 ${mutedText}`}>
              {t('settings.appearance.transparency', { value: Math.round(settings.transparency * 100) })}
            </label>
            <input
              id="transparency"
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

        <div className="pt-2 border-t border-slate-700/30">
          <div className={`text-xs font-medium mb-2 ${mutedText}`}>{t('settings.appearance.playground')}</div>
          <div className="flex flex-wrap gap-2">
            {previews.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.anim}
                  type="button"
                  onClick={() => triggerPreview(item.anim, t(`settings.preview.${item.key}.msg` as MessageKey))}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition ${
                    isDark ? 'border-slate-700 hover:bg-slate-800 text-slate-200' : 'border-slate-300 hover:bg-slate-100 text-slate-800'
                  }`}
                >
                  <Icon aria-hidden="true" className="w-3.5 h-3.5 text-cyan-400" />
                  {t(`settings.preview.${item.key}` as MessageKey)}
                </button>
              );
            })}
          </div>
        </div>
      </SectionCard>

      {/* System & Behavior Settings */}
      <section className={`rounded-2xl border p-5 space-y-4 ${cardBg}`} aria-labelledby="settings-app-title">
        <div className="flex items-center gap-2">
          <Sliders aria-hidden="true" className="w-4 h-4 text-purple-400" />
          <h2 id="settings-app-title" className="text-sm font-semibold">
            {t('settings.app.title')}
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label htmlFor="dash-theme" className={`block text-xs mb-1.5 ${mutedText}`}>
              {t('settings.app.theme')}
            </label>
            <select
              id="dash-theme"
              value={settings.theme}
              onChange={(e) => void onUpdate({ theme: e.target.value as DashboardTheme })}
              className={`w-full rounded-xl border px-3 py-2 text-xs ${inputBg}`}
            >
              <option value="dark">{t('settings.app.theme.dark')}</option>
              <option value="light">{t('settings.app.theme.light')}</option>
              <option value="high_contrast">{t('settings.app.theme.high_contrast')}</option>
            </select>
          </div>

          <div>
            <label htmlFor="ui-language" className={`block text-xs mb-1.5 ${mutedText}`}>
              {t('settings.app.language')}
            </label>
            <select
              id="ui-language"
              value={settings.language}
              onChange={(e) => void onUpdate({ language: e.target.value as SupportedLanguage })}
              className={`w-full rounded-xl border px-3 py-2 text-xs ${inputBg}`}
            >
              {SUPPORTED_LANGUAGES.map((lang) => (
                <option key={lang} value={lang} lang={lang}>
                  {LANGUAGE_NATIVE_NAMES[lang]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="refresh-interval" className={`block text-xs mb-1.5 ${mutedText}`}>
              {t('settings.app.refresh')}
            </label>
            <select
              id="refresh-interval"
              value={settings.refreshIntervalMinutes}
              onChange={(e) => void onUpdate({ refreshIntervalMinutes: Number(e.target.value) })}
              className={`w-full rounded-xl border px-3 py-2 text-xs ${inputBg}`}
            >
              {[1, 5, 15, 30, 60].map((m) => (
                <option key={m} value={m}>
                  {m === 15 ? t('settings.app.refresh.recommended', { minutes: m }) : t('settings.app.refresh.every', { minutes: m })}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
          <Toggle {...toggleProps} label={t('menu.alwaysOnTop')} checked={settings.alwaysOnTop} onChange={(v) => void onUpdate({ alwaysOnTop: v })} />
          <Toggle {...toggleProps} label={t('menu.launchAtStartup')} checked={settings.launchAtStartup} onChange={(v) => void onUpdate({ launchAtStartup: v })} />
          <Toggle {...toggleProps} label={t('settings.app.sound')} checked={settings.soundEffects} onChange={(v) => void onUpdate({ soundEffects: v })} />
          <Toggle {...toggleProps} label={t('menu.pauseAnimations')} checked={settings.animationsPaused} onChange={(v) => void onUpdate({ animationsPaused: v })} />
        </div>
      </section>

      {/* Accessibility (N-13) */}
      <SectionCard
        id="accessibility"
        title={t('settings.a11y.title')}
        icon={<Accessibility className="w-4 h-4 text-sky-400" />}
        cardBg={cardBg}
        highlighted={highlight === 'accessibility'}
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="reduce-motion" className={`block text-xs mb-1.5 ${mutedText}`}>
              {t('settings.a11y.motion')}
            </label>
            <select
              id="reduce-motion"
              value={settings.reduceMotion}
              onChange={(e) => void onUpdate({ reduceMotion: e.target.value as ReduceMotionPreference })}
              className={`w-full rounded-xl border px-3 py-2 text-xs ${inputBg}`}
            >
              <option value="system">
                {t('settings.a11y.motion.system', {
                  state: systemReduced ? t('settings.a11y.motion.reduced') : t('settings.a11y.motion.full'),
                })}
              </option>
              <option value="on">{t('settings.a11y.motion.on')}</option>
              <option value="off">{t('settings.a11y.motion.off')}</option>
            </select>
          </div>
          <p className={`text-xs self-end ${mutedText}`}>{t('settings.a11y.hint')}</p>
        </div>
      </SectionCard>

      {/* Smart Notifications Settings */}
      <SectionCard
        id="notifications"
        title={t('settings.notifications.title')}
        icon={<Bell className="w-4 h-4 text-amber-400" />}
        cardBg={cardBg}
        highlighted={highlight === 'notifications'}
        actions={
          <button
            type="button"
            onClick={() => void onTestNotification()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-amber-500/20 text-amber-300 border border-amber-400/35 hover:bg-amber-500/30 transition"
          >
            <Volume2 aria-hidden="true" className="w-3.5 h-3.5" /> {t('settings.notifications.test')}
          </button>
        }
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <ThresholdEditor
            label={t('settings.notifications.daily')}
            values={settings.notifications.dailyThresholds}
            accent="bg-cyan-500 text-slate-950 border-cyan-400"
            inputBg={inputBg}
            mutedText={mutedText}
            onChange={(next) => setNotifications({ dailyThresholds: next })}
          />
          <ThresholdEditor
            label={t('settings.notifications.weekly')}
            values={settings.notifications.weeklyThresholds}
            accent="bg-purple-500 text-white border-purple-400"
            inputBg={inputBg}
            mutedText={mutedText}
            onChange={(next) => setNotifications({ weeklyThresholds: next })}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {(
            ['enabled', 'notifyQuotaRenewal', 'notifyConnectionIssues', 'notifyWeeklyReport', 'showGenieBubble', 'showWindowsToast'] as const
          ).map((field) => (
            <Toggle
              key={field}
              {...toggleProps}
              label={t(`settings.notifications.${field}` as MessageKey)}
              checked={settings.notifications[field]}
              onChange={(v) => setNotifications({ [field]: v })}
            />
          ))}
        </div>
      </SectionCard>

      {/* Context awareness (N-14) */}
      <SectionCard
        id="context"
        title={t('settings.context.title')}
        icon={<EyeOff className="w-4 h-4 text-indigo-400" />}
        cardBg={cardBg}
        highlighted={highlight === 'context'}
      >
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <Toggle {...toggleProps} label={t('settings.context.dndManual')} hint={t('settings.context.dndManualHint')} checked={ctx.dndManual} onChange={(v) => setContext({ dndManual: v })} />
          <Toggle {...toggleProps} label={t('settings.context.fullscreen')} hint={t('settings.context.fullscreenHint')} checked={ctx.hideInFullscreen} onChange={(v) => setContext({ hideInFullscreen: v })} />
          <Toggle {...toggleProps} label={t('settings.context.focusAssist')} hint={t('settings.context.focusAssistHint')} checked={ctx.respectFocusAssist} onChange={(v) => setContext({ respectFocusAssist: v })} />
        </div>
        <div className={`rounded-xl border p-3 space-y-3 ${isDark ? 'border-slate-700/60 bg-slate-950/50' : 'border-slate-200 bg-slate-50'}`}>
          <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
            <input type="checkbox" checked={ctx.dndScheduleEnabled} onChange={(e) => setContext({ dndScheduleEnabled: e.target.checked })} className="accent-cyan-400 w-4 h-4" />
            {t('settings.context.schedule')}
          </label>
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label className="inline-flex items-center gap-1.5">
              {t('settings.context.from')}
              <input type="time" value={ctx.dndStart} disabled={!ctx.dndScheduleEnabled} onChange={(e) => e.target.value && setContext({ dndStart: e.target.value })} className={`rounded-lg border px-2 py-1 ${inputBg}`} />
            </label>
            <label className="inline-flex items-center gap-1.5">
              {t('settings.context.to')}
              <input type="time" value={ctx.dndEnd} disabled={!ctx.dndScheduleEnabled} onChange={(e) => e.target.value && setContext({ dndEnd: e.target.value })} className={`rounded-lg border px-2 py-1 ${inputBg}`} />
            </label>
            <div role="group" aria-label={t('settings.context.days')} className="flex flex-wrap gap-1">
              {WEEKDAYS.map((d) => {
                const on = ctx.dndDays.includes(d);
                return (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={on}
                    disabled={!ctx.dndScheduleEnabled}
                    onClick={() => setContext({ dndDays: on ? ctx.dndDays.filter((x) => x !== d) : [...ctx.dndDays, d] })}
                    className={`px-2 py-1 rounded-lg border text-[11px] font-semibold disabled:opacity-50 ${on ? 'bg-indigo-500 text-white border-indigo-400' : 'border-slate-600 text-slate-400'}`}
                  >
                    {weekdayName(d)}
                  </button>
                );
              })}
            </div>
          </div>
          <p className={`text-[11px] ${mutedText}`}>{t('settings.context.scheduleHint')}</p>
        </div>
        <p className={`text-[11px] ${mutedText}`}>
          {contextState?.detectionAvailable ? t('settings.context.detectionOn') : t('settings.context.detectionOff')}{' '}
          {t('settings.context.focusAssistLimit')}
        </p>
      </SectionCard>

      {/* Global hotkey & quick actions (N-08 / N-09) */}
      <SectionCard
        id="hotkey"
        title={t('settings.hotkey.title')}
        icon={<Keyboard className="w-4 h-4 text-cyan-400" />}
        cardBg={cardBg}
        highlighted={highlight === 'hotkey'}
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2">
            <Toggle {...toggleProps} label={t('settings.hotkey.enable')} checked={settings.globalHotkeyEnabled} onChange={(v) => void onUpdate({ globalHotkeyEnabled: v })} />
            <div className="flex flex-wrap items-center gap-2">
              <span className={`text-xs ${mutedText}`}>{t('settings.hotkey.shortcut')}</span>
              <HotkeyField value={settings.globalHotkey} inputBg={inputBg} onSave={(acc) => void onUpdate({ globalHotkey: acc })} />
            </div>
            <p role="status" className={`text-[11px] ${hotkeyStatus?.error && settings.globalHotkeyEnabled ? 'text-amber-400' : mutedText}`}>
              {hotkeyMessage}
            </p>
          </div>
          <div className="space-y-2">
            <label htmlFor="qa-provider" className={`block text-xs ${mutedText}`}>
              {t('settings.quickActions.provider')}
            </label>
            <select
              id="qa-provider"
              value={settings.quickActionProvider}
              onChange={(e) => void onUpdate({ quickActionProvider: e.target.value as ProviderId | 'auto' })}
              className={`w-full rounded-xl border px-3 py-2 text-xs ${inputBg}`}
            >
              <option value="auto">{t('settings.quickActions.auto')}</option>
              {PROVIDER_IDS.map((id) => (
                <option key={id} value={id}>
                  {t(`provider.${id}.full` as MessageKey)}
                  {connectedIds.includes(id) ? '' : ` (${t('bubble.notConnected')})`}
                </option>
              ))}
            </select>
            <p className={`text-[11px] ${mutedText}`}>{t('settings.quickActions.hint')}</p>
          </div>
        </div>
      </SectionCard>

      {/* Privacy: encryption at rest + retention (N-10) */}
      <SectionCard
        id="privacy"
        title={t('settings.privacy.title')}
        icon={<Lock className="w-4 h-4 text-emerald-400" />}
        cardBg={cardBg}
        highlighted={highlight === 'privacy'}
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2">
            <Toggle
              {...toggleProps}
              label={t('settings.privacy.encrypt')}
              hint={vaultAvailable ? t('settings.privacy.encryptHint') : t('settings.privacy.vaultUnavailable')}
              checked={settings.chatEncryptionEnabled}
              disabled={privacyBusy || (!vaultAvailable && !settings.chatEncryptionEnabled)}
              onChange={(v) => void changeEncryption(v)}
            />
            {privacyMessage && (
              <p role={privacyMessage.ok ? 'status' : 'alert'} className={`text-[11px] ${privacyMessage.ok ? 'text-emerald-400' : 'text-rose-400'}`}>
                {privacyMessage.text}
              </p>
            )}
          </div>
          <div className="space-y-2">
            <label htmlFor="retention" className={`block text-xs ${mutedText}`}>
              {t('settings.privacy.retention')}
            </label>
            <select
              id="retention"
              value={settings.historyRetentionDays === null ? 'forever' : String(settings.historyRetentionDays)}
              onChange={(e) =>
                void onUpdate({ historyRetentionDays: e.target.value === 'forever' ? null : Number(e.target.value) })
              }
              className={`w-full rounded-xl border px-3 py-2 text-xs ${inputBg}`}
            >
              {RETENTION_CHOICES.map((days) => (
                <option key={String(days)} value={days === null ? 'forever' : String(days)}>
                  {days === null ? t('settings.privacy.forever') : t('settings.privacy.days', { days })}
                </option>
              ))}
            </select>
            <p className={`text-[11px] ${mutedText}`}>{t('settings.privacy.retentionHint')}</p>
          </div>
        </div>
      </SectionCard>

      {/* Budgets & Caps (N-03) */}
      <SectionCard
        id="budgets"
        title={t('settings.budgets.title')}
        icon={<Wallet className="w-4 h-4 text-emerald-400" />}
        cardBg={cardBg}
        highlighted={highlight === 'budgets'}
      >
        <p className={`text-xs ${mutedText}`}>{t('settings.budgets.hint')}</p>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
          {PROVIDER_IDS.map((id) => (
            <BudgetRow key={id} providerId={id} budget={settings.budgets[id]} isDark={isDark} inputBg={inputBg} mutedText={mutedText} onSave={saveBudget} />
          ))}
        </div>
        <ThresholdEditor
          label={t('settings.budgets.thresholds')}
          values={settings.notifications.budgetThresholds}
          accent="bg-emerald-500 text-slate-950 border-emerald-400"
          inputBg={inputBg}
          mutedText={mutedText}
          onChange={(next) => setNotifications({ budgetThresholds: next })}
        />
      </SectionCard>

      {/* Getting started (R-12) */}
      <section className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 ${cardBg}`} aria-labelledby="settings-onboarding-title">
        <div className="flex items-center gap-2">
          <GraduationCap aria-hidden="true" className="w-4 h-4 text-cyan-400" />
          <div>
            <h2 id="settings-onboarding-title" className="text-sm font-semibold">
              {t('settings.onboarding.title')}
            </h2>
            <p className={`text-xs ${mutedText}`}>{t('settings.onboarding.body')}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onReplayOnboarding}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-cyan-500/15 text-cyan-400 border border-cyan-500/35 hover:bg-cyan-500/25 transition"
        >
          <Sparkles aria-hidden="true" className="w-3.5 h-3.5" /> {t('settings.onboarding.replay')}
        </button>
      </section>

      {/* Auto-Updates & Release Channel (R-08) */}
      <SectionCard
        id="updates"
        title={t('settings.updates.title')}
        icon={<ShieldCheck className="w-4 h-4 text-emerald-400" />}
        cardBg={cardBg}
        highlighted={highlight === 'updates'}
        actions={
          <div className="flex items-center gap-2">
            {updateState && (
              <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-cyan-500/15 text-cyan-400 border border-cyan-500/30">
                v{updateState.currentVersion}
              </span>
            )}
            <button
              type="button"
              onClick={onOpenWhatsNew}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium text-indigo-400 border border-indigo-500/35 hover:bg-indigo-500/10 transition"
            >
              <Sparkles aria-hidden="true" className="w-3.5 h-3.5" /> {t('settings.updates.whatsNew')}
            </button>
            <button
              type="button"
              disabled={updateState?.status === 'checking' || updateState?.status === 'downloading'}
              onClick={() => void onCheckForUpdates()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-cyan-500/15 text-cyan-400 border border-cyan-500/35 hover:bg-cyan-500/25 disabled:opacity-50 transition"
            >
              <RefreshCw aria-hidden="true" className={`w-3.5 h-3.5 ${updateState?.status === 'checking' ? 'animate-spin' : ''}`} />
              {updateState?.status === 'checking' ? t('settings.updates.checking') : t('settings.updates.check')}
            </button>
          </div>
        }
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
          <div>
            <div id="update-channel-label" className={`block text-xs font-medium mb-1.5 ${mutedText}`}>
              {t('settings.updates.channel')}
            </div>
            <div role="radiogroup" aria-labelledby="update-channel-label" className="grid grid-cols-2 gap-2">
              {(['stable', 'beta'] as UpdateChannel[]).map((ch) => (
                <button
                  key={ch}
                  type="button"
                  role="radio"
                  aria-checked={settings.updateChannel === ch}
                  onClick={() => void onChangeUpdateChannel(ch)}
                  className={`py-2 px-3 rounded-xl text-xs font-semibold border transition text-left ${
                    settings.updateChannel === ch
                      ? 'border-cyan-400 bg-cyan-500/15 text-cyan-400'
                      : isDark
                        ? 'border-slate-700 bg-slate-950/60 text-slate-300'
                        : 'border-slate-200 bg-slate-50 text-slate-700'
                  }`}
                >
                  <div>{t(`settings.updates.${ch}` as MessageKey)}</div>
                  <div className="text-[10px] font-normal opacity-75">{t(`settings.updates.${ch}.hint` as MessageKey)}</div>
                </button>
              ))}
            </div>
          </div>

          <Toggle
            {...toggleProps}
            label={t('settings.updates.auto')}
            hint={t('settings.updates.autoHint')}
            checked={settings.autoCheckUpdates}
            onChange={(v) => void onUpdate({ autoCheckUpdates: v })}
          />
        </div>

        {updateState && (
          <div
            role="status"
            className={`rounded-xl border px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2 ${
              isDark ? 'border-slate-700/60 bg-slate-950/50' : 'border-slate-200 bg-slate-50'
            }`}
          >
            <span className={mutedText}>
              {updateState.status === 'available' &&
                t('settings.updates.status.available', { version: updateState.availableVersion ?? '', channel: updateState.channel })}
              {updateState.status === 'downloading' &&
                t('settings.updates.status.downloading', { version: updateState.availableVersion ?? '', percent: updateState.downloadPercent ?? 0 })}
              {updateState.status === 'downloaded' &&
                t('settings.updates.status.downloaded', { version: updateState.availableVersion ?? '' })}
              {updateState.status === 'not_available' && t('settings.updates.status.upToDate', { channel: updateState.channel })}
              {updateState.status === 'unsupported' && t('settings.updates.status.unsupported')}
              {updateState.status === 'error' && t('settings.updates.status.error', { error: updateState.error ?? t('common.unknown') })}
              {(updateState.status === 'idle' || updateState.status === 'checking') &&
                (updateState.lastCheckedAt
                  ? t('settings.updates.status.readyChecked', {
                      channel: updateState.channel,
                      time: new Date(updateState.lastCheckedAt).toLocaleTimeString(locale),
                    })
                  : t('settings.updates.status.ready', { channel: updateState.channel }))}
            </span>
            {updateState.status === 'available' && (
              <button
                type="button"
                onClick={() => void onDownloadUpdate()}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-cyan-500 text-slate-950 font-semibold hover:bg-cyan-400 transition"
              >
                <Download aria-hidden="true" className="w-3.5 h-3.5" /> {t('settings.updates.download')}
              </button>
            )}
            {updateState.status === 'downloaded' && (
              <button
                type="button"
                onClick={() => void onInstallUpdate()}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-500 text-slate-950 font-semibold hover:bg-emerald-400 transition"
              >
                <RotateCcw aria-hidden="true" className="w-3.5 h-3.5" /> {t('shell.update.install')}
              </button>
            )}
          </div>
        )}
      </SectionCard>

      {/* Data Management */}
      <section
        id="settings-data"
        tabIndex={-1}
        aria-labelledby="settings-data-title"
        className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 ${cardBg} ${highlight === 'data' ? 'ring-2 ring-cyan-400' : ''}`}
      >
        <div className="text-xs">
          <h2 id="settings-data-title" className="font-semibold">
            {t('settings.data.title')}
          </h2>
          <p className={mutedText}>{t('settings.data.body')}</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void onClearHistory()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium text-amber-400 border border-amber-500/30 hover:bg-amber-500/10 transition"
          >
            <Trash2 aria-hidden="true" className="w-3.5 h-3.5" /> {t('settings.data.clear')}
          </button>
          {confirmReset ? (
            <span className="inline-flex items-center gap-1 text-xs">
              <span>{t('settings.data.confirmReset')}</span>
              <button
                type="button"
                onClick={() => {
                  setConfirmReset(false);
                  void onResetDatabase();
                }}
                className="px-2.5 py-1.5 rounded-lg bg-rose-500 text-white font-semibold hover:bg-rose-400"
              >
                {t('settings.data.reset')}
              </button>
              <button type="button" aria-label={t('common.cancel')} onClick={() => setConfirmReset(false)} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-500/15">
                <X className="w-3.5 h-3.5" />
              </button>
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium text-rose-400 border border-rose-500/30 hover:bg-rose-500/10 transition"
            >
              <Trash2 aria-hidden="true" className="w-3.5 h-3.5" /> {t('settings.data.reset')}
            </button>
          )}
        </div>
      </section>
    </div>
  );
};
