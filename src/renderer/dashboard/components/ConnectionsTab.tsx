import React, { useEffect, useRef, useState } from 'react';
import {
  Shield,
  ShieldAlert,
  ExternalLink,
  KeyRound,
  Unplug,
  CheckCircle2,
  Loader2,
  Info,
} from 'lucide-react';
import type {
  AuthMethod,
  ProviderConnectionConfig,
  ProviderCredentialsInput,
  ProviderId,
  ResetScheduleType,
  UsageUnit,
} from '@shared/types';
import { StatusPill } from './SharedBadges';
import { DEFAULT_MODELS, type ModelCatalog } from '@shared/modelCatalog';
import { describeModelPricing } from '@shared/pricing';

interface Props {
  configs: Record<ProviderId, ProviderConnectionConfig> | null;
  encryptionStatus: { available: boolean; mechanism: string };
  isDark: boolean;
  onRefresh: () => Promise<void>;
}

const PROVIDER_META: Record<
  ProviderId,
  {
    name: string;
    consoleUrl: string;
    consoleLabel: string;
    authNote: string;
    supportsAdmin: boolean;
    supportsCloudMonitoring?: boolean;
  }
> = {
  claude: {
    name: 'Anthropic Claude',
    consoleUrl: 'https://console.anthropic.com/settings/keys',
    consoleLabel: 'Anthropic Console',
    authNote:
      'Uses official Anthropic API headers (x-api-key). Standard API keys return real-time rate-limit headers on requests; add an official Anthropic Admin API Key (sk-ant-admin...) to retrieve verified organization usage reports.',
    supportsAdmin: true,
  },
  gemini: {
    name: 'Google Gemini',
    consoleUrl: 'https://aistudio.google.com/apikey',
    consoleLabel: 'Google AI Studio',
    authNote:
      'Uses official Gemini API header (x-goog-api-key). Standard AI Studio keys verify connectivity and record real Quick Chat token usage; optionally supply a Google Cloud OAuth access token + Project ID to query verified Cloud Monitoring request metrics.',
    supportsAdmin: false,
    supportsCloudMonitoring: true,
  },
  codex: {
    name: 'OpenAI Codex',
    consoleUrl: 'https://platform.openai.com/api-keys',
    consoleLabel: 'OpenAI Platform',
    authNote:
      'Uses official OpenAI Bearer authentication. Standard API keys capture official rate-limit headers & chat token usage; add an official OpenAI Admin Key (sk-admin-...) to fetch verified Organization Usage API history.',
    supportsAdmin: true,
  },
};

export const ConnectionsTab: React.FC<Props> = ({
  configs,
  encryptionStatus,
  isDark,
  onRefresh,
}) => {
  const [selected, setSelected] = useState<ProviderId>('claude');
  const [authMethod, setAuthMethod] = useState<AuthMethod>('api_key');
  const [apiKey, setApiKey] = useState('');
  const [adminKey, setAdminKey] = useState('');
  const [orgId, setOrgId] = useState('');
  const [projectId, setProjectId] = useState('');
  const [model, setModel] = useState('');
  const [dailyLimit, setDailyLimit] = useState('');
  const [weeklyLimit, setWeeklyLimit] = useState('');
  const [quotaUnit, setQuotaUnit] = useState<UsageUnit>('requests');
  const [resetSchedule, setResetSchedule] = useState<ResetScheduleType>('provider_header');
  const [resetHour, setResetHour] = useState(0);

  const [catalog, setCatalog] = useState<ModelCatalog | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const activeConfig = configs?.[selected];
  const meta = PROVIDER_META[selected];

  // R-11: model picker is filled from each provider's official Models API (cached in the
  // main process), falling back to a current default list.
  useEffect(() => {
    let cancelled = false;
    void window.genieAPI.getModelCatalog().then((c) => {
      if (!cancelled) setCatalog(c);
    });
    return () => {
      cancelled = true;
    };
  }, [configs]);

  const providerCatalog = catalog?.[selected] ?? null;
  const modelOptions = providerCatalog?.models.length ? providerCatalog.models : DEFAULT_MODELS[selected];
  const effectiveModel = model.trim() || modelOptions[0];
  const modelNotInLiveList =
    providerCatalog?.source === 'live' && model.trim() !== '' && !providerCatalog.models.includes(model.trim());
  const pricingInfo = describeModelPricing(selected, effectiveModel);

  // BUG-03: only (re)load the form from the stored config when the user switches provider
  // or after an explicit Save / Disconnect. Background polling hands us a new `configs`
  // object every few minutes; that must never wipe what the user is typing.
  const [formResetToken, setFormResetToken] = useState(0);
  const appliedFormKeyRef = useRef<string | null>(null);
  const lastSelectedRef = useRef<ProviderId | null>(null);

  useEffect(() => {
    if (!activeConfig) return;
    const formKey = `${selected}:${formResetToken}`;
    if (appliedFormKeyRef.current === formKey) return;
    appliedFormKeyRef.current = formKey;

    setAuthMethod(activeConfig.authMethod);
    setApiKey('');
    setAdminKey('');
    setOrgId(activeConfig.organizationId ?? '');
    setProjectId(activeConfig.projectId ?? '');
    setModel(activeConfig.model);
    setDailyLimit(activeConfig.customDailyLimit != null ? String(activeConfig.customDailyLimit) : '');
    setWeeklyLimit(
      activeConfig.customWeeklyLimit != null ? String(activeConfig.customWeeklyLimit) : ''
    );
    setQuotaUnit(activeConfig.quotaUnit);
    setResetSchedule(activeConfig.resetScheduleType);
    setResetHour(activeConfig.resetHour);
    // Keep Save/Disconnect feedback visible; clear it only when switching provider.
    if (lastSelectedRef.current !== selected) {
      setFeedback(null);
    }
    lastSelectedRef.current = selected;
  }, [selected, formResetToken, activeConfig]);

  const reloadFormFromStoredConfig = () => setFormResetToken((n) => n + 1);

  const cardBg = isDark
    ? 'bg-slate-900/75 border-slate-700/60'
    : 'bg-white/90 border-slate-200 shadow-sm';
  const mutedText = isDark ? 'text-slate-400' : 'text-slate-500';
  const inputBg = isDark
    ? 'bg-slate-950 border-slate-700 text-slate-100 placeholder-slate-500'
    : 'bg-white border-slate-300 text-slate-900 placeholder-slate-400';

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const payload: ProviderCredentialsInput = {
        providerId: selected,
        authMethod,
        apiKey: apiKey.trim() || undefined,
        adminKey: adminKey.trim() || undefined,
        organizationId: orgId.trim() || undefined,
        projectId: projectId.trim() || undefined,
        model: effectiveModel,
        customDailyLimit: dailyLimit.trim() ? Number(dailyLimit) : null,
        customWeeklyLimit: weeklyLimit.trim() ? Number(weeklyLimit) : null,
        quotaUnit,
        resetScheduleType: resetSchedule,
        resetHour,
      };
      const res = await window.genieAPI.saveProviderConnection(payload);
      setFeedback({ ok: res.success, text: res.message });
      await onRefresh();
      reloadFormFromStoredConfig();
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to save provider settings.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleTest = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await window.genieAPI.testProviderConnection(selected);
      setFeedback({ ok: res.success, text: res.message });
      await onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      await window.genieAPI.disconnectProvider(selected);
      setFeedback({ ok: true, text: `Disconnected ${meta.name} and purged stored credentials.` });
      await onRefresh();
      reloadFormFromStoredConfig();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Security & Provenance Banner (SEC-03: reflects the real vault status) */}
      {encryptionStatus.available ? (
        <div
          className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 ${
            isDark
              ? 'bg-emerald-950/25 border-emerald-500/30'
              : 'bg-emerald-50 border-emerald-200'
          }`}
        >
          <div className="flex items-start gap-3">
            <Shield className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
            <div className="text-xs space-y-0.5">
              <div className="font-semibold text-emerald-400">
                Local OS-Level Credential Protection Active ({encryptionStatus.mechanism})
              </div>
              <p className={mutedText}>
                API keys are encrypted locally on Windows, never transmitted to third-party servers, never logged in plaintext, and never exposed back to the UI.
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div
          role="alert"
          className={`rounded-2xl border p-4 flex items-start gap-3 ${
            isDark ? 'bg-rose-950/30 border-rose-500/40' : 'bg-rose-50 border-rose-200'
          }`}
        >
          <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
          <div className="text-xs space-y-0.5">
            <div className="font-semibold text-rose-400">
              Credential protection unavailable — API keys cannot be saved
            </div>
            <p className={mutedText}>
              Windows DPAPI is not available for this user profile. AI Genie refuses to store keys with a weaker local key. Sign in to your normal Windows account and restart AI Genie. Local quota limits and reset schedules can still be saved.
            </p>
          </div>
        </div>
      )}

      {/* Provider Selector Tabs */}
      <div className="grid grid-cols-3 gap-3">
        {(['claude', 'gemini', 'codex'] as ProviderId[]).map((id) => {
          const cfg = configs?.[id];
          const isSel = selected === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setSelected(id)}
              className={`rounded-2xl border p-3.5 text-left transition ${
                isSel
                  ? 'border-cyan-400 bg-cyan-500/10 shadow-[0_0_20px_rgba(34,211,238,0.12)]'
                  : cardBg
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-sm">{PROVIDER_META[id].name}</span>
                {cfg && <StatusPill status={cfg.status} />}
              </div>
              <div className={`mt-1.5 text-[11px] truncate ${mutedText}`}>
                {cfg?.maskedApiKey
                  ? `Key: ${cfg.maskedApiKey}`
                  : cfg?.maskedAdminKey
                    ? `Admin: ${cfg.maskedAdminKey}`
                    : 'Click to configure official API'}
              </div>
            </button>
          );
        })}
      </div>

      {/* Connection Form */}
      <form onSubmit={handleSave} className={`rounded-2xl border p-5 space-y-4 ${cardBg}`}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-700/30 pb-3">
          <div>
            <h3 className="text-base font-semibold">{meta.name} Connection</h3>
            <p className={`text-xs mt-0.5 ${mutedText}`}>{meta.authNote}</p>
          </div>
          <button
            type="button"
            onClick={() => void window.genieAPI.openExternalUrl(meta.consoleUrl)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium text-cyan-400 border border-cyan-500/35 hover:bg-cyan-500/10 transition shrink-0"
          >
            <ExternalLink className="w-3.5 h-3.5" /> Open {meta.consoleLabel}
          </button>
        </div>

        {/* Auth Method */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className={`block text-xs font-medium mb-1.5 ${mutedText}`}>
              Official Authentication Mode
            </label>
            <select
              value={authMethod}
              onChange={(e) => setAuthMethod(e.target.value as AuthMethod)}
              className={`w-full rounded-xl border px-3 py-2 text-xs ${inputBg}`}
            >
              <option value="api_key">Standard Official API Key</option>
              {meta.supportsAdmin && (
                <option value="admin_api_key">API Key + Admin Key (Verified Org Usage API)</option>
              )}
              {meta.supportsCloudMonitoring && (
                <option value="google_oauth_monitoring">
                  Gemini API Key + Google Cloud OAuth Monitoring
                </option>
              )}
            </select>
          </div>

          <div>
            <label className={`block text-xs font-medium mb-1.5 ${mutedText}`}>
              Default Quick Chat Model
            </label>
            <input
              type="text"
              list={`models-${selected}`}
              value={model}
              onChange={(e) => setModel(e.target.value)}
              className={`w-full rounded-xl border px-3 py-2 text-xs ${inputBg}`}
              placeholder={modelOptions[0]}
            />
            <datalist id={`models-${selected}`}>
              {modelOptions.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
            <div className={`mt-1.5 text-[11px] space-y-0.5 ${mutedText}`}>
              <div>
                {providerCatalog?.source === 'live' && providerCatalog.fetchedAt
                  ? `${providerCatalog.models.length} models from ${meta.name}'s Models API (updated ${new Date(
                      providerCatalog.fetchedAt
                    ).toLocaleDateString()})`
                  : 'Suggested models. Connect and test to load the live list from the provider.'}
              </div>
              {modelNotInLiveList && (
                <div className="text-amber-400">
                  This model isn't in the list your key can access. Quick Chat may fail with it.
                </div>
              )}
              <div className={pricingInfo.known ? '' : 'text-amber-400'}>
                Pricing: {pricingInfo.label}
                {pricingInfo.known
                  ? ` (estimate, table as of ${pricingInfo.asOf})`
                  : ' (costs for this model are not estimated)'}
              </div>
            </div>
          </div>
        </div>

        {/* Credentials Inputs */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className={`block text-xs font-medium mb-1.5 ${mutedText}`}>
              API Key{' '}
              {activeConfig?.maskedApiKey && (
                <span className="text-emerald-400 font-normal">
                  (Saved: {activeConfig.maskedApiKey})
                </span>
              )}
            </label>
            <div className="relative">
              <KeyRound className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-500" />
              <input
                type="password"
                autoComplete="off"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={
                  activeConfig?.hasApiKey
                    ? 'Leave blank to keep existing encrypted key'
                    : 'Paste your official API key...'
                }
                className={`w-full rounded-xl border pl-8 pr-3 py-2 text-xs ${inputBg}`}
              />
            </div>
          </div>

          {(authMethod === 'admin_api_key' || authMethod === 'google_oauth_monitoring') && (
            <div>
              <label className={`block text-xs font-medium mb-1.5 ${mutedText}`}>
                {authMethod === 'google_oauth_monitoring'
                  ? 'Google Cloud OAuth Access Token'
                  : 'Official Admin API Key (Org Usage Reports)'}
                {activeConfig?.maskedAdminKey && (
                  <span className="text-emerald-400 font-normal ml-1">
                    (Saved: {activeConfig.maskedAdminKey})
                  </span>
                )}
              </label>
              <input
                type="password"
                autoComplete="off"
                value={adminKey}
                onChange={(e) => setAdminKey(e.target.value)}
                placeholder={
                  authMethod === 'google_oauth_monitoring'
                    ? 'ya29.... (monitoring.read scope)'
                    : 'sk-ant-admin-... or sk-admin-...'
                }
                className={`w-full rounded-xl border px-3 py-2 text-xs ${inputBg}`}
              />
            </div>
          )}

          {selected === 'codex' && (
            <div>
              <label className={`block text-xs font-medium mb-1.5 ${mutedText}`}>
                OpenAI Organization ID (Optional)
              </label>
              <input
                type="text"
                value={orgId}
                onChange={(e) => setOrgId(e.target.value)}
                placeholder="org-..."
                className={`w-full rounded-xl border px-3 py-2 text-xs ${inputBg}`}
              />
            </div>
          )}

          {selected === 'gemini' && authMethod === 'google_oauth_monitoring' && (
            <div>
              <label className={`block text-xs font-medium mb-1.5 ${mutedText}`}>
                Google Cloud Project ID
              </label>
              <input
                type="text"
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                placeholder="my-gcp-project-id"
                className={`w-full rounded-xl border px-3 py-2 text-xs ${inputBg}`}
              />
            </div>
          )}
        </div>

        {/* Quota Limits & Reset Schedule */}
        <div className="pt-2 border-t border-slate-700/30 space-y-3">
          <div className="flex items-center gap-1.5 text-xs font-semibold">
            <Info className="w-3.5 h-3.5 text-cyan-400" />
            Quota Budget &amp; Reset Schedule (Local Timezone Aware)
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className={`block text-[11px] mb-1 ${mutedText}`}>Quota Unit</label>
              <select
                value={quotaUnit}
                onChange={(e) => setQuotaUnit(e.target.value as UsageUnit)}
                className={`w-full rounded-xl border px-3 py-2 text-xs ${inputBg}`}
              >
                <option value="requests">Requests</option>
                <option value="tokens">Tokens</option>
                <option value="usd">USD Spend</option>
              </select>
            </div>
            <div>
              <label className={`block text-[11px] mb-1 ${mutedText}`}>
                Daily Budget Limit (Optional)
              </label>
              <input
                type="number"
                min={1}
                value={dailyLimit}
                onChange={(e) => setDailyLimit(e.target.value)}
                placeholder="e.g. 1500"
                className={`w-full rounded-xl border px-3 py-2 text-xs ${inputBg}`}
              />
            </div>
            <div>
              <label className={`block text-[11px] mb-1 ${mutedText}`}>
                Weekly Budget Limit (Optional)
              </label>
              <input
                type="number"
                min={1}
                value={weeklyLimit}
                onChange={(e) => setWeeklyLimit(e.target.value)}
                placeholder="e.g. 10000"
                className={`w-full rounded-xl border px-3 py-2 text-xs ${inputBg}`}
              />
            </div>
            <div>
              <label className={`block text-[11px] mb-1 ${mutedText}`}>Reset Schedule</label>
              <select
                value={resetSchedule}
                onChange={(e) => setResetSchedule(e.target.value as ResetScheduleType)}
                className={`w-full rounded-xl border px-3 py-2 text-xs ${inputBg}`}
              >
                <option value="provider_header">Provider API Header Reset</option>
                <option value="daily_pacific">Midnight Pacific Time (PT)</option>
                <option value="daily_utc">Midnight UTC</option>
                <option value="daily_local">Midnight Local Time</option>
                <option value="rolling_24h">Rolling 24-Hour Window</option>
                <option value="custom_hour">Custom Local Hour</option>
              </select>
            </div>
          </div>

          {resetSchedule === 'custom_hour' && (
            <div className="max-w-xs">
              <label className={`block text-[11px] mb-1 ${mutedText}`}>
                Custom Local Reset Hour (0–23)
              </label>
              <input
                type="number"
                min={0}
                max={23}
                value={resetHour}
                onChange={(e) => setResetHour(Math.max(0, Math.min(23, Number(e.target.value))))}
                className={`w-full rounded-xl border px-3 py-2 text-xs ${inputBg}`}
              />
            </div>
          )}
        </div>

        {/* Feedback banner */}
        {feedback && (
          <div
            className={`rounded-xl px-3.5 py-2.5 text-xs flex items-center gap-2 ${
              feedback.ok
                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
            }`}
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{feedback.text}</span>
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
          <button
            type="button"
            disabled={busy || (!activeConfig?.hasApiKey && !activeConfig?.hasAdminKey)}
            onClick={handleDisconnect}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-rose-400 border border-rose-500/30 hover:bg-rose-500/10 disabled:opacity-40 transition"
          >
            <Unplug className="w-3.5 h-3.5" /> Disconnect &amp; Logout
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy || (!activeConfig?.hasApiKey && !activeConfig?.hasAdminKey)}
              onClick={handleTest}
              className={`px-3.5 py-2 rounded-xl text-xs font-medium border disabled:opacity-40 transition ${
                isDark
                  ? 'border-slate-700 hover:bg-slate-800 text-slate-200'
                  : 'border-slate-300 hover:bg-slate-100 text-slate-700'
              }`}
            >
              Test Connection
            </button>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-gradient-to-r from-cyan-400 to-blue-500 hover:from-cyan-300 hover:to-blue-400 text-slate-950 shadow transition"
            >
              {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Save &amp; Connect
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
