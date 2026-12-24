import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  BellRing,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Hand,
  KeyRound,
  Loader2,
  PlugZap,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type { AppSettings, ProviderId } from '@shared/types';
import type { MessageKey } from '@shared/i18n';
import { useI18n } from '@renderer/shared/i18n';
import { useDialogFocus } from '@renderer/shared/accessibility';

/**
 * R-12: first-run onboarding. Meet the Genie → connect one provider → test it →
 * pick daily alert thresholds → learn the gestures. Skip or Finish both mark onboarding done.
 */

const PROVIDERS: Array<{ id: ProviderId; keyHint: string; keyUrl: string }> = [
  { id: 'claude', keyHint: 'sk-ant-…', keyUrl: 'https://console.anthropic.com/settings/keys' },
  { id: 'gemini', keyHint: 'AIza…', keyUrl: 'https://aistudio.google.com/app/apikey' },
  { id: 'codex', keyHint: 'sk-…', keyUrl: 'https://platform.openai.com/api-keys' },
];

const THRESHOLD_OPTIONS = [50, 75, 90, 100];

const GESTURES = ['click', 'doubleClick', 'rightClick', 'drag', 'longPress', 'hover', 'hotkey', 'keyboard'] as const;

const STEPS = ['meet', 'connect', 'test', 'alerts', 'gestures'] as const;

export const OnboardingWizard: React.FC<{
  settings: AppSettings;
  isDark: boolean;
  vaultAvailable: boolean;
  onUpdateSettings: (partial: Partial<AppSettings>) => Promise<void>;
  onProviderSaved: () => Promise<void>;
  onDone: () => void;
}> = ({ settings, isDark, vaultAvailable, onUpdateSettings, onProviderSaved, onDone }) => {
  const { t } = useI18n();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const [step, setStep] = useState(0);
  const [providerId, setProviderId] = useState<ProviderId>('claude');
  const [apiKey, setApiKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveResult, setSaveResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [savedProvider, setSavedProvider] = useState<ProviderId | null>(null);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [thresholds, setThresholds] = useState<number[]>(settings.notifications.dailyThresholds);

  const muted = isDark ? 'text-slate-400' : 'text-slate-500';
  const field = isDark
    ? 'bg-slate-950/70 border-slate-700 text-slate-100'
    : 'bg-white border-slate-300 text-slate-900';

  const finish = async () => {
    await onUpdateSettings({ onboardingCompleted: true });
    onDone();
  };
  useDialogFocus(dialogRef, () => void finish());

  useEffect(() => {
    void window.genieAPI.triggerMascotAnimation({
      animation: 'wave',
      bubbleText: t('onboarding.bubble.hello'),
      bubbleDurationMs: 5000,
      sound: 'chime',
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSave = async () => {
    setSaving(true);
    setSaveResult(null);
    try {
      const res = await window.genieAPI.saveProviderConnection({
        providerId,
        authMethod: 'api_key',
        apiKey: apiKey.trim(),
      });
      setSaveResult({ ok: res.success, message: res.message });
      if (res.success) {
        setSavedProvider(providerId);
        setApiKey('');
        setTestResult(null);
        await onProviderSaved();
      }
    } catch (err) {
      setSaveResult({ ok: false, message: err instanceof Error ? err.message : t('onboarding.saveFailed') });
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    if (!savedProvider) return;
    setTesting(true);
    setTestResult(null);
    try {
      const res = await window.genieAPI.testProviderConnection(savedProvider);
      const latency = res.latencyMs !== null ? ` (${res.latencyMs} ms)` : '';
      setTestResult({ ok: res.success, message: `${res.message}${latency}` });
      if (res.success) {
        void window.genieAPI.triggerMascotAnimation({
          animation: 'celebrate',
          bubbleText: t('onboarding.bubble.connected'),
          bubbleDurationMs: 4000,
          sound: 'celebrate',
        });
      }
    } catch (err) {
      setTestResult({ ok: false, message: err instanceof Error ? err.message : t('onboarding.testFailed') });
    } finally {
      setTesting(false);
    }
  };

  const handleThresholdsNext = async () => {
    await onUpdateSettings({
      notifications: { ...settings.notifications, dailyThresholds: [...thresholds].sort((a, b) => a - b) },
    });
    setStep(4);
  };

  const providerName = t(`provider.${savedProvider ?? providerId}.full`);

  const body = (() => {
    switch (step) {
      case 0:
        return (
          <div className="space-y-3 text-sm">
            <p>{t('onboarding.meet.intro')}</p>
            <ul className={`space-y-1.5 text-xs list-disc pl-4 ${muted}`}>
              <li>{t('onboarding.meet.point1')}</li>
              <li>{t('onboarding.meet.point2')}</li>
              <li>{t('onboarding.meet.point3')}</li>
            </ul>
            <p className={`text-xs ${muted}`}>{t('onboarding.meet.time')}</p>
          </div>
        );
      case 1:
        return (
          <div className="space-y-3 text-sm">
            <p>{t('onboarding.connect.intro')}</p>
            {!vaultAvailable && (
              <p role="alert" className="text-xs text-rose-400">
                {t('onboarding.connect.vaultUnavailable')}
              </p>
            )}
            <div role="radiogroup" aria-label={t('chat.provider')} className="grid grid-cols-3 gap-2">
              {PROVIDERS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={providerId === p.id}
                  onClick={() => setProviderId(p.id)}
                  className={`px-2 py-2 rounded-xl text-xs font-medium border transition ${
                    providerId === p.id
                      ? 'border-cyan-400 bg-cyan-500/15 text-cyan-300'
                      : isDark
                        ? 'border-slate-700 hover:bg-slate-800'
                        : 'border-slate-300 hover:bg-slate-100'
                  }`}
                >
                  {t(`provider.${p.id}.full`)}
                </button>
              ))}
            </div>
            <label className="block text-xs">
              <span className={muted}>{t('connections.apiKey')}</span>
              <input
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={PROVIDERS.find((p) => p.id === providerId)?.keyHint}
                className={`mt-1 w-full px-3 py-2 rounded-xl border text-xs ${field}`}
              />
            </label>
            <button
              type="button"
              onClick={() => void window.genieAPI.openExternalUrl(PROVIDERS.find((p) => p.id === providerId)!.keyUrl)}
              className="text-[11px] text-cyan-400 hover:underline"
            >
              {t('onboarding.connect.whereKey')}
            </button>
            <div className="flex items-center gap-3">
              <button
                type="button"
                disabled={saving || apiKey.trim().length < 8 || !vaultAvailable}
                onClick={() => void handleSave()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
              >
                {saving ? <Loader2 aria-hidden="true" className="w-3.5 h-3.5 animate-spin" /> : <KeyRound aria-hidden="true" className="w-3.5 h-3.5" />}
                {t('onboarding.connect.save')}
              </button>
              {saveResult && (
                <span role={saveResult.ok ? 'status' : 'alert'} className={`text-xs ${saveResult.ok ? 'text-emerald-400' : 'text-rose-400'}`}>{saveResult.message}</span>
              )}
            </div>
          </div>
        );
      case 2:
        return (
          <div className="space-y-3 text-sm">
            {savedProvider ? (
              <>
                <p>{t('onboarding.test.intro', { provider: providerName })}</p>
                <button
                  type="button"
                  disabled={testing}
                  onClick={() => void handleTest()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
                >
                  {testing ? <Loader2 aria-hidden="true" className="w-3.5 h-3.5 animate-spin" /> : <PlugZap aria-hidden="true" className="w-3.5 h-3.5" />}
                  {t('connections.test')}
                </button>
                {testResult && (
                  <div role={testResult.ok ? 'status' : 'alert'} className={`flex items-start gap-1.5 text-xs ${testResult.ok ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {testResult.ok ? <CheckCircle2 aria-hidden="true" className="w-4 h-4 shrink-0" /> : <XCircle aria-hidden="true" className="w-4 h-4 shrink-0" />}
                    <span>
                      {testResult.message}
                      {!testResult.ok && ` ${t('onboarding.test.failedHint')}`}
                    </span>
                  </div>
                )}
              </>
            ) : (
              <p className={`text-xs ${muted}`}>{t('onboarding.test.nothing')}</p>
            )}
          </div>
        );
      case 3:
        return (
          <div className="space-y-3 text-sm">
            <p id="onboarding-alerts">{t('onboarding.alerts.intro')}</p>
            <div role="group" aria-labelledby="onboarding-alerts" className="flex flex-wrap gap-2">
              {THRESHOLD_OPTIONS.map((pct) => {
                const on = thresholds.includes(pct);
                return (
                  <button
                    key={pct}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setThresholds((prev) => (on ? prev.filter((x) => x !== pct) : [...prev, pct]))}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition ${
                      on
                        ? 'border-cyan-400 bg-cyan-500/15 text-cyan-300'
                        : isDark
                          ? 'border-slate-700 text-slate-400 hover:bg-slate-800'
                          : 'border-slate-300 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {pct}%
                  </button>
                );
              })}
            </div>
            <p className={`text-xs ${muted}`}>
              {t('onboarding.alerts.note')}
            </p>
          </div>
        );
      default:
        return (
          <div className="space-y-3 text-sm">
            <p>{t('onboarding.gestures.intro')}</p>
            <dl className={`rounded-2xl border divide-y ${isDark ? 'border-slate-700 divide-slate-800' : 'border-slate-200 divide-slate-200'}`}>
              {GESTURES.map((g) => (
                <div key={g} className="flex items-start gap-3 px-3 py-2 text-xs">
                  <dt className="w-24 shrink-0 font-semibold text-cyan-400">{t(`onboarding.gesture.${g}` as MessageKey)}</dt>
                  <dd className={muted}>{t(`onboarding.gesture.${g}.effect` as MessageKey)}</dd>
                </div>
              ))}
            </dl>
          </div>
        );
    }
  })();

  const StepIcon = [Sparkles, KeyRound, PlugZap, BellRing, Hand][step];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4">
      <motion.div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="onboarding-title"
        tabIndex={-1}
        initial={{ opacity: 0, scale: 0.94, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.2 }}
        className={`w-full max-w-lg rounded-3xl border shadow-2xl overflow-hidden ${
          isDark ? 'bg-slate-900 border-cyan-500/30 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
        }`}
      >
        <div className="px-6 pt-5 pb-4 bg-gradient-to-br from-cyan-500/15 via-indigo-500/15 to-purple-600/15 border-b border-cyan-500/15">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div aria-hidden="true" className="w-9 h-9 rounded-2xl bg-gradient-to-br from-cyan-400 via-blue-500 to-purple-600 flex items-center justify-center">
                <StepIcon className="w-4 h-4 text-white" />
              </div>
              <div>
                <div className={`text-[10px] uppercase tracking-wide ${muted}`}>
                  {t('onboarding.stepOf', { step: step + 1, total: STEPS.length })}
                </div>
                <h2 id="onboarding-title" className="text-base font-bold">{t(`onboarding.step.${STEPS[step]}`)}</h2>
              </div>
            </div>
            <button type="button" onClick={() => void finish()} className={`text-xs ${muted} hover:text-cyan-400`}>
              {t('onboarding.skip')}
            </button>
          </div>
          <div className="mt-3 flex gap-1.5" aria-hidden="true">
            {STEPS.map((s, i) => (
              <span key={s} className={`h-1 flex-1 rounded-full ${i <= step ? 'bg-cyan-400' : isDark ? 'bg-slate-700' : 'bg-slate-200'}`} />
            ))}
          </div>
        </div>

        <motion.div
          key={step}
          initial={{ opacity: 0, x: 12 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.16 }}
          className="px-6 py-5 min-h-[220px]"
        >
          {body}
        </motion.div>

        <div className={`px-6 py-4 border-t flex items-center justify-between ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
          <button
            type="button"
            disabled={step === 0}
            onClick={() => setStep((s) => Math.max(0, s - 1))}
            className={`inline-flex items-center gap-1 text-xs ${muted} hover:text-cyan-400 disabled:opacity-30`}
          >
            <ChevronLeft aria-hidden="true" className="w-3.5 h-3.5" /> {t('common.back')}
          </button>
          {step < 3 && (
            <button
              type="button"
              onClick={() => setStep((s) => s + 1)}
              className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-cyan-500 text-slate-950 hover:bg-cyan-400"
            >
              {step === 1 && !savedProvider ? t('onboarding.skipForNow') : t('common.next')} <ChevronRight aria-hidden="true" className="w-3.5 h-3.5" />
            </button>
          )}
          {step === 3 && (
            <button
              type="button"
              onClick={() => void handleThresholdsNext()}
              className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-cyan-500 text-slate-950 hover:bg-cyan-400"
            >
              {t('onboarding.saveNext')} <ChevronRight aria-hidden="true" className="w-3.5 h-3.5" />
            </button>
          )}
          {step === 4 && (
            <button
              type="button"
              onClick={() => void finish()}
              className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-emerald-500 text-slate-950 hover:bg-emerald-400"
            >
              <CheckCircle2 aria-hidden="true" className="w-3.5 h-3.5" /> {t('onboarding.finish')}
            </button>
          )}
        </div>
      </motion.div>
    </div>
  );
};
