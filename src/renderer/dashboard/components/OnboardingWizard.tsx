import React, { useEffect, useState } from 'react';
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

/**
 * R-12: first-run onboarding. Meet the Genie → connect one provider → test it →
 * pick daily alert thresholds → learn the gestures. Skip or Finish both mark onboarding done.
 */

const PROVIDERS: Array<{ id: ProviderId; name: string; keyHint: string; keyUrl: string }> = [
  { id: 'claude', name: 'Anthropic Claude', keyHint: 'sk-ant-…', keyUrl: 'https://console.anthropic.com/settings/keys' },
  { id: 'gemini', name: 'Google Gemini', keyHint: 'AIza…', keyUrl: 'https://aistudio.google.com/app/apikey' },
  { id: 'codex', name: 'OpenAI Codex', keyHint: 'sk-…', keyUrl: 'https://platform.openai.com/api-keys' },
];

const THRESHOLD_OPTIONS = [50, 75, 90, 100];

const GESTURES: Array<{ gesture: string; effect: string }> = [
  { gesture: 'Click', effect: 'Genie waves and opens this dashboard' },
  { gesture: 'Double-click', effect: 'A burst of hearts (just for fun)' },
  { gesture: 'Right-click', effect: 'Opens the full menu (sync, sleep, settings, quit)' },
  { gesture: 'Drag', effect: 'Moves the Genie anywhere; it remembers the spot' },
  { gesture: 'Long-press', effect: 'Opens the quick action ring' },
  { gesture: 'Hover', effect: 'The Genie looks at your cursor' },
];

const STEPS = ['Meet the Genie', 'Connect', 'Test', 'Alerts', 'Gestures'] as const;

export const OnboardingWizard: React.FC<{
  settings: AppSettings;
  isDark: boolean;
  vaultAvailable: boolean;
  onUpdateSettings: (partial: Partial<AppSettings>) => Promise<void>;
  onProviderSaved: () => Promise<void>;
  onDone: () => void;
}> = ({ settings, isDark, vaultAvailable, onUpdateSettings, onProviderSaved, onDone }) => {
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

  useEffect(() => {
    void window.genieAPI.triggerMascotAnimation({
      animation: 'wave',
      bubbleText: "Hi! I'm your AI Genie. Let's set things up!",
      bubbleDurationMs: 5000,
      sound: 'chime',
    });
  }, []);

  const finish = async () => {
    await onUpdateSettings({ onboardingCompleted: true });
    onDone();
  };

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
      setSaveResult({ ok: false, message: err instanceof Error ? err.message : 'Could not save the key.' });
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
          bubbleText: 'Connected! I can see your provider now.',
          bubbleDurationMs: 4000,
          sound: 'celebrate',
        });
      }
    } catch (err) {
      setTestResult({ ok: false, message: err instanceof Error ? err.message : 'Connection test failed.' });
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

  const providerName = PROVIDERS.find((p) => p.id === (savedProvider ?? providerId))?.name ?? '';

  const body = (() => {
    switch (step) {
      case 0:
        return (
          <div className="space-y-3 text-sm">
            <p>
              Meet your <strong>AI Genie</strong>: a small companion that floats on your desktop and keeps an eye on
              your Claude, Gemini and OpenAI usage.
            </p>
            <ul className={`space-y-1.5 text-xs ${muted}`}>
              <li>• See today's and this week's usage at a glance, with honest labels on where each number comes from.</li>
              <li>• Get alerts before you hit a limit, and a cheer when your quota renews.</li>
              <li>• Your API keys stay encrypted on this PC and are never shown in full again.</li>
            </ul>
            <p className={`text-xs ${muted}`}>This takes about a minute. You can skip it and set things up later.</p>
          </div>
        );
      case 1:
        return (
          <div className="space-y-3 text-sm">
            <p>Connect one provider to start. You can add the others later in AI Connections.</p>
            {!vaultAvailable && (
              <p className="text-xs text-rose-400">
                Windows credential protection is unavailable, so API keys can't be saved safely right now. You can
                skip this step and connect later.
              </p>
            )}
            <div className="grid grid-cols-3 gap-2">
              {PROVIDERS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setProviderId(p.id)}
                  className={`px-2 py-2 rounded-xl text-xs font-medium border transition ${
                    providerId === p.id
                      ? 'border-cyan-400 bg-cyan-500/15 text-cyan-300'
                      : isDark
                        ? 'border-slate-700 hover:bg-slate-800'
                        : 'border-slate-300 hover:bg-slate-100'
                  }`}
                >
                  {p.name}
                </button>
              ))}
            </div>
            <label className="block text-xs">
              <span className={muted}>API key</span>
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
              Where do I get a key?
            </button>
            <div className="flex items-center gap-3">
              <button
                type="button"
                disabled={saving || apiKey.trim().length < 8 || !vaultAvailable}
                onClick={() => void handleSave()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
              >
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <KeyRound className="w-3.5 h-3.5" />}
                Save key securely
              </button>
              {saveResult && (
                <span className={`text-xs ${saveResult.ok ? 'text-emerald-400' : 'text-rose-400'}`}>{saveResult.message}</span>
              )}
            </div>
          </div>
        );
      case 2:
        return (
          <div className="space-y-3 text-sm">
            {savedProvider ? (
              <>
                <p>
                  Let's make sure <strong>{providerName}</strong> answers. This sends one lightweight request to the
                  provider's official API.
                </p>
                <button
                  type="button"
                  disabled={testing}
                  onClick={() => void handleTest()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
                >
                  {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <PlugZap className="w-3.5 h-3.5" />}
                  Test connection
                </button>
                {testResult && (
                  <div className={`flex items-start gap-1.5 text-xs ${testResult.ok ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {testResult.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <XCircle className="w-4 h-4 shrink-0" />}
                    <span>
                      {testResult.message}
                      {!testResult.ok && ' Go back to check the key, or continue and fix it later in AI Connections.'}
                    </span>
                  </div>
                )}
              </>
            ) : (
              <p className={`text-xs ${muted}`}>
                No provider connected yet, so there's nothing to test. Go back to add a key, or continue and connect
                later in AI Connections.
              </p>
            )}
          </div>
        );
      case 3:
        return (
          <div className="space-y-3 text-sm">
            <p>When should the Genie warn you about your daily usage?</p>
            <div className="flex flex-wrap gap-2">
              {THRESHOLD_OPTIONS.map((t) => {
                const on = thresholds.includes(t);
                return (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setThresholds((prev) => (on ? prev.filter((x) => x !== t) : [...prev, t]))}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition ${
                      on
                        ? 'border-cyan-400 bg-cyan-500/15 text-cyan-300'
                        : isDark
                          ? 'border-slate-700 text-slate-400 hover:bg-slate-800'
                          : 'border-slate-300 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {t}%
                  </button>
                );
              })}
            </div>
            <p className={`text-xs ${muted}`}>
              Alerts only fire when a limit is known: from the provider, or one you set yourself in AI Connections.
            </p>
          </div>
        );
      default:
        return (
          <div className="space-y-3 text-sm">
            <p>Here's how to talk to your Genie:</p>
            <div className={`rounded-2xl border divide-y ${isDark ? 'border-slate-700 divide-slate-800' : 'border-slate-200 divide-slate-200'}`}>
              {GESTURES.map((g) => (
                <div key={g.gesture} className="flex items-start gap-3 px-3 py-2 text-xs">
                  <span className="w-24 shrink-0 font-semibold text-cyan-400">{g.gesture}</span>
                  <span className={muted}>{g.effect}</span>
                </div>
              ))}
            </div>
          </div>
        );
    }
  })();

  const StepIcon = [Sparkles, KeyRound, PlugZap, BellRing, Hand][step];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Welcome to AI Genie"
    >
      <motion.div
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
              <div className="w-9 h-9 rounded-2xl bg-gradient-to-br from-cyan-400 via-blue-500 to-purple-600 flex items-center justify-center">
                <StepIcon className="w-4 h-4 text-white" />
              </div>
              <div>
                <div className={`text-[10px] uppercase tracking-wide ${muted}`}>
                  Step {step + 1} of {STEPS.length}
                </div>
                <h2 className="text-base font-bold">{STEPS[step]}</h2>
              </div>
            </div>
            <button type="button" onClick={() => void finish()} className={`text-xs ${muted} hover:text-cyan-400`}>
              Skip setup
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
            <ChevronLeft className="w-3.5 h-3.5" /> Back
          </button>
          {step < 3 && (
            <button
              type="button"
              onClick={() => setStep((s) => s + 1)}
              className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-cyan-500 text-slate-950 hover:bg-cyan-400"
            >
              {step === 1 && !savedProvider ? 'Skip for now' : 'Next'} <ChevronRight className="w-3.5 h-3.5" />
            </button>
          )}
          {step === 3 && (
            <button
              type="button"
              onClick={() => void handleThresholdsNext()}
              className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-cyan-500 text-slate-950 hover:bg-cyan-400"
            >
              Save &amp; next <ChevronRight className="w-3.5 h-3.5" />
            </button>
          )}
          {step === 4 && (
            <button
              type="button"
              onClick={() => void finish()}
              className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-emerald-500 text-slate-950 hover:bg-emerald-400"
            >
              <CheckCircle2 className="w-3.5 h-3.5" /> Finish
            </button>
          )}
        </div>
      </motion.div>
    </div>
  );
};
