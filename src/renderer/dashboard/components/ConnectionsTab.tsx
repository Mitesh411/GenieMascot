import React, { useEffect, useRef, useState } from 'react';
import { Shield, ShieldAlert, ExternalLink, KeyRound, Unplug, CheckCircle2, AlertTriangle, Loader2, Info } from 'lucide-react';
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
import { useI18n } from '@renderer/shared/i18n';

interface Props {
  configs: Record<ProviderId, ProviderConnectionConfig> | null;
  encryptionStatus: { available: boolean; mechanism: string };
  isDark: boolean;
  onRefresh: () => Promise<void>;
}

const PROVIDER_META: Record<
  ProviderId,
  { consoleUrl: string; supportsAdmin: boolean; supportsCloudMonitoring?: boolean }
> = {
  claude: { consoleUrl: 'https://console.anthropic.com/settings/keys', supportsAdmin: true },
  gemini: { consoleUrl: 'https://aistudio.google.com/apikey', supportsAdmin: false, supportsCloudMonitoring: true },
  codex: { consoleUrl: 'https://platform.openai.com/api-keys', supportsAdmin: true },
};

const PROVIDERS: ProviderId[] = ['claude', 'gemini', 'codex'];
const RESET_SCHEDULES: ResetScheduleType[] = [
  'provider_header',
  'daily_pacific',
  'daily_utc',
  'daily_local',
  'rolling_24h',
  'custom_hour',
];

export const ConnectionsTab: React.FC<Props> = ({ configs, encryptionStatus, isDark, onRefresh }) => {
  const { t, locale } = useI18n();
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
  const providerName = t(`provider.${selected}.full`);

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
    setWeeklyLimit(activeConfig.customWeeklyLimit != null ? String(activeConfig.customWeeklyLimit) : '');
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

  const cardBg = isDark ? 'bg-slate-900/75 border-slate-700/60' : 'bg-white/90 border-slate-200 shadow-sm';
  const mutedText = isDark ? 'text-slate-400' : 'text-slate-500';
  const inputBg = isDark
    ? 'bg-slate-950 border-slate-700 text-slate-100 placeholder-slate-500'
    : 'bg-white border-slate-300 text-slate-900 placeholder-slate-400';
  const field = `w-full rounded-xl border px-3 py-2 text-xs ${inputBg}`;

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
      setFeedback({ ok: false, text: err instanceof Error ? err.message : t('connections.saveFailed') });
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
      setFeedback({ ok: true, text: t('connections.disconnected', { provider: providerName }) });
      await onRefresh();
      reloadFormFromStoredConfig();
    } finally {
      setBusy(false);
    }
  };

  const hasCredentials = Boolean(activeConfig?.hasApiKey || activeConfig?.hasAdminKey);

  return (
    <div className="space-y-5">
      {/* Security & Provenance Banner (SEC-03: reflects the real vault status) */}
      {encryptionStatus.available ? (
        <div
          className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 ${
            isDark ? 'bg-emerald-950/25 border-emerald-500/30' : 'bg-emerald-50 border-emerald-200'
          }`}
        >
          <div className="flex items-start gap-3">
            <Shield aria-hidden="true" className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
            <div className="text-xs space-y-0.5">
              <div className="font-semibold text-emerald-400">
                {t('connections.vaultActive', { mechanism: encryptionStatus.mechanism })}
              </div>
              <p className={mutedText}>{t('connections.vaultActiveBody')}</p>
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
          <ShieldAlert aria-hidden="true" className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
          <div className="text-xs space-y-0.5">
            <div className="font-semibold text-rose-400">{t('connections.vaultUnavailable')}</div>
            <p className={mutedText}>{t('connections.vaultUnavailableBody')}</p>
          </div>
        </div>
      )}

      {/* Provider Selector */}
      <div role="radiogroup" aria-label={t('chat.provider')} className="grid grid-cols-3 gap-3">
        {PROVIDERS.map((id) => {
          const cfg = configs?.[id];
          const isSel = selected === id;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={isSel}
              onClick={() => setSelected(id)}
              className={`rounded-2xl border p-3.5 text-left transition ${
                isSel ? 'border-cyan-400 bg-cyan-500/10 shadow-[0_0_20px_rgba(34,211,238,0.12)]' : cardBg
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-sm">{t(`provider.${id}.full`)}</span>
                {cfg && <StatusPill status={cfg.status} />}
              </div>
              <div className={`mt-1.5 text-[11px] truncate ${mutedText}`}>
                {cfg?.maskedApiKey
                  ? t('connections.keyMasked', { key: cfg.maskedApiKey })
                  : cfg?.maskedAdminKey
                    ? t('connections.adminMasked', { key: cfg.maskedAdminKey })
                    : t('connections.clickToConfigure')}
              </div>
            </button>
          );
        })}
      </div>

      {/* Connection Form */}
      <form onSubmit={handleSave} aria-labelledby="connection-form-title" className={`rounded-2xl border p-5 space-y-4 ${cardBg}`}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-700/30 pb-3">
          <div>
            <h2 id="connection-form-title" className="text-base font-semibold">
              {t('connections.formTitle', { provider: providerName })}
            </h2>
            <p className={`text-xs mt-0.5 ${mutedText}`}>{t(`connections.authNote.${selected}`)}</p>
          </div>
          <button
            type="button"
            onClick={() => void window.genieAPI.openExternalUrl(meta.consoleUrl)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium text-cyan-400 border border-cyan-500/35 hover:bg-cyan-500/10 transition shrink-0"
          >
            <ExternalLink aria-hidden="true" className="w-3.5 h-3.5" />{' '}
            {t('connections.openConsole', { console: t(`connections.console.${selected}`) })}
          </button>
        </div>

        {/* Auth Method */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="auth-method" className={`block text-xs font-medium mb-1.5 ${mutedText}`}>
              {t('connections.authMode')}
            </label>
            <select id="auth-method" value={authMethod} onChange={(e) => setAuthMethod(e.target.value as AuthMethod)} className={field}>
              <option value="api_key">{t('connections.auth.api_key')}</option>
              {meta.supportsAdmin && <option value="admin_api_key">{t('connections.auth.admin_api_key')}</option>}
              {meta.supportsCloudMonitoring && (
                <option value="google_oauth_monitoring">{t('connections.auth.google_oauth_monitoring')}</option>
              )}
            </select>
          </div>

          <div>
            <label htmlFor="chat-model" className={`block text-xs font-medium mb-1.5 ${mutedText}`}>
              {t('connections.model')}
            </label>
            <input
              id="chat-model"
              type="text"
              list={`models-${selected}`}
              value={model}
              onChange={(e) => setModel(e.target.value)}
              className={field}
              placeholder={modelOptions[0]}
              aria-describedby="chat-model-help"
            />
            <datalist id={`models-${selected}`}>
              {modelOptions.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
            <div id="chat-model-help" className={`mt-1.5 text-[11px] space-y-0.5 ${mutedText}`}>
              <div>
                {providerCatalog?.source === 'live' && providerCatalog.fetchedAt
                  ? t('connections.modelsLive', {
                      count: providerCatalog.models.length,
                      provider: providerName,
                      date: new Date(providerCatalog.fetchedAt).toLocaleDateString(locale),
                    })
                  : t('connections.modelsSuggested')}
              </div>
              {modelNotInLiveList && <div className="text-amber-400">{t('connections.modelNotInList')}</div>}
              <div className={pricingInfo.known ? '' : 'text-amber-400'}>
                {pricingInfo.known
                  ? t('connections.pricingKnown', { label: pricingInfo.label, date: pricingInfo.asOf })
                  : t('connections.pricingUnknown', { label: pricingInfo.label })}
              </div>
            </div>
          </div>
        </div>

        {/* Credentials Inputs */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="api-key" className={`block text-xs font-medium mb-1.5 ${mutedText}`}>
              {t('connections.apiKey')}{' '}
              {activeConfig?.maskedApiKey && (
                <span className="text-emerald-400 font-normal">{t('connections.saved', { key: activeConfig.maskedApiKey })}</span>
              )}
            </label>
            <div className="relative">
              <KeyRound aria-hidden="true" className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-500" />
              <input
                id="api-key"
                type="password"
                autoComplete="off"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={activeConfig?.hasApiKey ? t('connections.keepKey') : t('connections.pasteKey')}
                className={`w-full rounded-xl border pl-8 pr-3 py-2 text-xs ${inputBg}`}
              />
            </div>
          </div>

          {(authMethod === 'admin_api_key' || authMethod === 'google_oauth_monitoring') && (
            <div>
              <label htmlFor="admin-key" className={`block text-xs font-medium mb-1.5 ${mutedText}`}>
                {authMethod === 'google_oauth_monitoring' ? t('connections.oauthToken') : t('connections.adminKey')}
                {activeConfig?.maskedAdminKey && (
                  <span className="text-emerald-400 font-normal ml-1">{t('connections.saved', { key: activeConfig.maskedAdminKey })}</span>
                )}
              </label>
              <input
                id="admin-key"
                type="password"
                autoComplete="off"
                value={adminKey}
                onChange={(e) => setAdminKey(e.target.value)}
                placeholder={authMethod === 'google_oauth_monitoring' ? t('connections.oauthPlaceholder') : 'sk-ant-admin-... / sk-admin-...'}
                className={field}
              />
            </div>
          )}

          {selected === 'codex' && (
            <div>
              <label htmlFor="org-id" className={`block text-xs font-medium mb-1.5 ${mutedText}`}>
                {t('connections.orgId')}
              </label>
              <input id="org-id" type="text" value={orgId} onChange={(e) => setOrgId(e.target.value)} placeholder="org-..." className={field} />
            </div>
          )}

          {selected === 'gemini' && authMethod === 'google_oauth_monitoring' && (
            <div>
              <label htmlFor="project-id" className={`block text-xs font-medium mb-1.5 ${mutedText}`}>
                {t('connections.projectId')}
              </label>
              <input
                id="project-id"
                type="text"
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                placeholder="my-gcp-project-id"
                className={field}
              />
            </div>
          )}
        </div>

        {/* Quota Limits & Reset Schedule */}
        <fieldset className="pt-2 border-t border-slate-700/30 space-y-3">
          <legend className="flex items-center gap-1.5 text-xs font-semibold pt-2">
            <Info aria-hidden="true" className="w-3.5 h-3.5 text-cyan-400" />
            {t('connections.quotaTitle')}
          </legend>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label htmlFor="quota-unit" className={`block text-[11px] mb-1 ${mutedText}`}>
                {t('connections.quotaUnit')}
              </label>
              <select id="quota-unit" value={quotaUnit} onChange={(e) => setQuotaUnit(e.target.value as UsageUnit)} className={field}>
                <option value="requests">{t('connections.unit.requests')}</option>
                <option value="tokens">{t('connections.unit.tokens')}</option>
                <option value="usd">{t('connections.unit.usd')}</option>
              </select>
            </div>
            <div>
              <label htmlFor="daily-limit" className={`block text-[11px] mb-1 ${mutedText}`}>
                {t('connections.dailyLimit')}
              </label>
              <input
                id="daily-limit"
                type="number"
                min={1}
                value={dailyLimit}
                onChange={(e) => setDailyLimit(e.target.value)}
                placeholder={t('connections.example', { value: 1500 })}
                className={field}
              />
            </div>
            <div>
              <label htmlFor="weekly-limit" className={`block text-[11px] mb-1 ${mutedText}`}>
                {t('connections.weeklyLimit')}
              </label>
              <input
                id="weekly-limit"
                type="number"
                min={1}
                value={weeklyLimit}
                onChange={(e) => setWeeklyLimit(e.target.value)}
                placeholder={t('connections.example', { value: 10000 })}
                className={field}
              />
            </div>
            <div>
              <label htmlFor="reset-schedule" className={`block text-[11px] mb-1 ${mutedText}`}>
                {t('connections.resetSchedule')}
              </label>
              <select
                id="reset-schedule"
                value={resetSchedule}
                onChange={(e) => setResetSchedule(e.target.value as ResetScheduleType)}
                className={field}
              >
                {RESET_SCHEDULES.map((r) => (
                  <option key={r} value={r}>
                    {t(`connections.reset.${r}`)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {resetSchedule === 'custom_hour' && (
            <div className="max-w-xs">
              <label htmlFor="reset-hour" className={`block text-[11px] mb-1 ${mutedText}`}>
                {t('connections.resetHour')}
              </label>
              <input
                id="reset-hour"
                type="number"
                min={0}
                max={23}
                value={resetHour}
                onChange={(e) => setResetHour(Math.max(0, Math.min(23, Number(e.target.value))))}
                className={field}
              />
            </div>
          )}
        </fieldset>

        {/* Feedback banner (main-process messages are shown as returned) */}
        {feedback && (
          <div
            role={feedback.ok ? 'status' : 'alert'}
            className={`rounded-xl px-3.5 py-2.5 text-xs flex items-center gap-2 ${
              feedback.ok
                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
            }`}
          >
            {feedback.ok ? (
              <CheckCircle2 aria-hidden="true" className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle aria-hidden="true" className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
          <button
            type="button"
            disabled={busy || !hasCredentials}
            onClick={handleDisconnect}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-rose-400 border border-rose-500/30 hover:bg-rose-500/10 disabled:opacity-40 transition"
          >
            <Unplug aria-hidden="true" className="w-3.5 h-3.5" /> {t('connections.disconnect')}
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy || !hasCredentials}
              onClick={handleTest}
              className={`px-3.5 py-2 rounded-xl text-xs font-medium border disabled:opacity-40 transition ${
                isDark ? 'border-slate-700 hover:bg-slate-800 text-slate-200' : 'border-slate-300 hover:bg-slate-100 text-slate-700'
              }`}
            >
              {t('connections.test')}
            </button>
            <button
              type="submit"
              disabled={busy}
              aria-busy={busy}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-gradient-to-r from-cyan-400 to-blue-500 hover:from-cyan-300 hover:to-blue-400 text-slate-950 shadow transition"
            >
              {busy && <Loader2 aria-hidden="true" className="w-3.5 h-3.5 animate-spin" />}
              {t('connections.save')}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
