import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import {
  LayoutDashboard,
  BarChart3,
  CalendarRange,
  CalendarClock,
  Plug,
  MessageSquare,
  Settings,
  RefreshCw,
  Sun,
  Moon,
  Contrast,
  Minus,
  X,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Download,
  RotateCcw,
  EyeOff,
} from 'lucide-react';
import type {
  AppSettings,
  ContextState,
  DashboardSnapshot,
  DashboardTheme,
  DataProvenance,
  DashboardTab,
  HotkeyStatus,
  ManualUsageEntryInput,
  ProviderConnectionConfig,
  ProviderId,
  SettingsSection,
  UpdateChannel,
  UpdateState,
} from '@shared/types';
import type { MessageKey } from '@shared/i18n';
import { I18nProvider, useI18n } from '@renderer/shared/i18n';
import { applyThemeClasses, nextTabIndex, useReducedMotion } from '@renderer/shared/accessibility';
import { OverviewTab } from './components/OverviewTab';
import {
  collectVisibleProvenances,
  FirstTimeProvenanceCallout,
  ProvenanceExplainContext,
  ProvenanceLegendModal,
} from './components/ProvenanceLegend';

// N-15 (PERF-03): tabs and modals load on first use instead of in the initial bundle.
const AnalyticsTab = lazy(() => import('./components/AnalyticsTab').then((m) => ({ default: m.AnalyticsTab })));
const ConnectionsTab = lazy(() =>
  import('./components/ConnectionsTab').then((m) => ({ default: m.ConnectionsTab }))
);
const QuickChatTab = lazy(() => import('./components/QuickChatTab').then((m) => ({ default: m.QuickChatTab })));
const SettingsTab = lazy(() => import('./components/SettingsTab').then((m) => ({ default: m.SettingsTab })));
const WhatsNewModal = lazy(() => import('./components/WhatsNewModal').then((m) => ({ default: m.WhatsNewModal })));
const DigestModal = lazy(() => import('./components/DigestModal').then((m) => ({ default: m.DigestModal })));
const OnboardingWizard = lazy(() =>
  import('./components/OnboardingWizard').then((m) => ({ default: m.OnboardingWizard }))
);

const NEXT_THEME: Record<DashboardTheme, DashboardTheme> = {
  dark: 'light',
  light: 'high_contrast',
  high_contrast: 'dark',
};

export const DashboardApp: React.FC = () => {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  return (
    <I18nProvider lang={settings?.language ?? 'en'}>
      <DashboardShell settings={settings} setSettings={setSettings} />
    </I18nProvider>
  );
};

const DashboardShell: React.FC<{
  settings: AppSettings | null;
  setSettings: (s: AppSettings) => void;
}> = ({ settings, setSettings }) => {
  const { t, locale } = useI18n();
  const [activeTab, setActiveTab] = useState<DashboardTab>('overview');
  const [focusSection, setFocusSection] = useState<{ section: SettingsSection; nonce: number } | null>(null);
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(null);
  const [configs, setConfigs] = useState<Record<ProviderId, ProviderConnectionConfig> | null>(null);
  const [updateState, setUpdateState] = useState<UpdateState | null>(null);
  const [contextState, setContextState] = useState<ContextState | null>(null);
  const [hotkeyStatus, setHotkeyStatus] = useState<HotkeyStatus | null>(null);
  const [showWhatsNewManual, setShowWhatsNewManual] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [legendFocus, setLegendFocus] = useState<DataProvenance | null | undefined>(undefined);
  const [showDigest, setShowDigest] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [dismissedDigestIds, setDismissedDigestIds] = useState<number[]>([]);
  const onboardingDecidedRef = useRef(false);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [, setClockTick] = useState(0);

  // Recalculate countdowns & detect local system clock changes automatically
  useEffect(() => {
    const timer = setInterval(() => {
      setClockTick((n) => n + 1);
    }, 30_000);
    return () => clearInterval(timer);
  }, []);

  const loadAll = useCallback(async () => {
    const [s, snap, cfgs, upd, ctx, hk] = await Promise.all([
      window.genieAPI.getSettings(),
      window.genieAPI.getDashboardSnapshot(),
      window.genieAPI.getProviderConfigs(),
      window.genieAPI.getUpdateState(),
      window.genieAPI.getContextState(),
      window.genieAPI.getHotkeyStatus(),
    ]);
    setSettings(s);
    // R-12: decide once, at first load, so the wizard doesn't vanish mid-flow when a
    // provider gets saved and settings refresh.
    if (!onboardingDecidedRef.current) {
      onboardingDecidedRef.current = true;
      setShowOnboarding(!s.onboardingCompleted);
    }
    setSnapshot(snap);
    setConfigs(cfgs);
    setUpdateState(upd);
    setContextState(ctx);
    setHotkeyStatus(hk);
  }, [setSettings]);

  useEffect(() => {
    void loadAll();

    const unsubs = [
      window.genieAPI.onSettingsUpdated((updated) => setSettings(updated)),
      window.genieAPI.onDashboardUpdated((updated) => {
        setSnapshot(updated);
        void window.genieAPI.getProviderConfigs().then(setConfigs);
      }),
      window.genieAPI.onDashboardTabChanged((tab) => setActiveTab(tab)),
      // N-16: menu entries deep-link to a Settings section.
      window.genieAPI.onDashboardSection((section) => {
        setActiveTab('settings');
        setFocusSection({ section, nonce: Date.now() });
      }),
      window.genieAPI.onUpdateStateChanged((upd) => setUpdateState(upd)),
      window.genieAPI.onContextStateChanged((ctx) => setContextState(ctx)),
      window.genieAPI.onHotkeyStatus((hk) => setHotkeyStatus(hk)),
    ];
    return () => unsubs.forEach((u) => u());
  }, [loadAll, setSettings]);

  const theme: DashboardTheme = settings?.theme ?? 'dark';
  const isDark = theme !== 'light';
  const reducedMotion = useReducedMotion(settings?.reduceMotion);

  useEffect(() => {
    applyThemeClasses(theme, reducedMotion);
  }, [theme, reducedMotion]);

  const handleSyncAll = async () => {
    setSyncing(true);
    try {
      const updated = await window.genieAPI.syncAllProviders();
      setSnapshot(updated);
      setConfigs(await window.genieAPI.getProviderConfigs());
    } finally {
      setSyncing(false);
    }
  };

  const handleSyncOne = async (id: ProviderId) => {
    setSyncing(true);
    try {
      const updated = await window.genieAPI.syncProvider(id);
      setSnapshot(updated);
      setConfigs(await window.genieAPI.getProviderConfigs());
    } finally {
      setSyncing(false);
    }
  };

  const handleUpdateSettings = async (partial: Partial<AppSettings>) => {
    const updated = await window.genieAPI.updateSettings(partial);
    setSettings(updated);
  };

  const explainProvenance = useCallback((p?: DataProvenance) => setLegendFocus(p ?? null), []);

  // R-13: provenance types on screen that the user hasn't had explained yet
  const unseenProvenances = useMemo(() => {
    if (!snapshot || !settings) return [];
    const seen = new Set(settings.seenProvenanceExplainers);
    return collectVisibleProvenances(snapshot).filter((p) => !seen.has(p));
  }, [snapshot, settings]);

  // N-05: a weekly recap notification the user hasn't opened yet
  const pendingDigestNotice = useMemo(
    () =>
      snapshot?.recentNotifications.find(
        (n) => n.category === 'weekly_report' && !n.acknowledged && !dismissedDigestIds.includes(n.id)
      ) ?? null,
    [snapshot, dismissedDigestIds]
  );

  const openDigest = useCallback(() => {
    setShowDigest(true);
    void window.genieAPI.triggerMascotAnimation({
      animation: 'celebrate',
      bubbleText: t('shell.digestBubble'),
      bubbleDurationMs: 4000,
      sound: 'celebrate',
    });
  }, [t]);

  const handleLogManual = async (entry: ManualUsageEntryInput) => {
    const updated = await window.genieAPI.logManualUsage(entry);
    setSnapshot(updated);
  };

  const navItems: Array<{ id: DashboardTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', label: t('nav.overview'), icon: LayoutDashboard },
    { id: 'daily', label: t('nav.daily'), icon: CalendarClock },
    { id: 'weekly', label: t('nav.weekly'), icon: CalendarRange },
    { id: 'analytics', label: t('nav.analytics'), icon: BarChart3 },
    { id: 'connections', label: t('nav.connections'), icon: Plug },
    { id: 'chat', label: t('nav.chat'), icon: MessageSquare },
    { id: 'settings', label: t('nav.settings'), icon: Settings },
  ];

  // N-13: arrow keys move between tabs (roving tabindex).
  const onTabKeyDown = (e: React.KeyboardEvent, index: number) => {
    const next = nextTabIndex(e.key, index, navItems.length);
    if (next === null) return;
    e.preventDefault();
    setActiveTab(navItems[next].id);
    tabRefs.current[next]?.focus();
  };

  const health = snapshot?.overall.overallHealth;
  const healthColor =
    health === 'healthy'
      ? 'text-emerald-400 bg-emerald-500/15 border-emerald-500/30'
      : health === 'degraded'
        ? 'text-amber-400 bg-amber-500/15 border-amber-500/30'
        : health === 'offline'
          ? 'text-rose-400 bg-rose-500/15 border-rose-500/30'
          : 'text-slate-400 bg-slate-500/15 border-slate-500/30';

  const themeIcon = theme === 'dark' ? <Sun className="w-4 h-4" /> : theme === 'light' ? <Contrast className="w-4 h-4" /> : <Moon className="w-4 h-4" />;
  const nextThemeLabel = t(`shell.theme.switchTo.${NEXT_THEME[theme]}` as MessageKey);

  const loading = (
    <div role="status" className="h-40 flex items-center justify-center text-sm text-slate-400">
      {t('shell.loading')}
    </div>
  );

  return (
    <MotionConfig reducedMotion={reducedMotion ? 'always' : 'never'}>
    <ProvenanceExplainContext.Provider value={explainProvenance}>
    <div
      className={`h-screen w-screen flex flex-col overflow-hidden ${
        isDark
          ? 'bg-gradient-to-br from-[#070b1a] via-[#0b132b] to-[#111633] text-slate-100'
          : 'bg-gradient-to-br from-slate-50 via-sky-50/40 to-indigo-50/40 text-slate-900'
      }`}
    >
      <a
        href="#dashboard-main"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:px-3 focus:py-1.5 focus:rounded-lg focus:bg-cyan-500 focus:text-slate-950"
      >
        {t('shell.skipToContent')}
      </a>
      {/* Frameless Custom Titlebar */}
      <header
        className={`drag-region h-12 px-4 flex items-center justify-between border-b shrink-0 ${
          isDark ? 'border-slate-800/80 bg-slate-950/60' : 'border-slate-200 bg-white/80'
        } backdrop-blur-md`}
      >
        <div className="flex items-center gap-2.5">
          <div aria-hidden="true" className="w-7 h-7 rounded-xl bg-gradient-to-br from-cyan-400 via-blue-500 to-purple-600 flex items-center justify-center shadow-glow">
            <Sparkles className="w-4 h-4 text-white" />
          </div>
          <div>
            <h1 className="text-xs font-bold leading-none">{t('app.name')}</h1>
            <div className="text-[10px] text-slate-400 mt-0.5">{t('app.tagline')}</div>
          </div>
        </div>

        <div className="no-drag flex items-center gap-2">
          {snapshot && health && (
            <span
              className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border ${healthColor}`}
            >
              <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-current" />
              {t('shell.apiHealth')}: {t(`shell.health.${health}` as MessageKey)}
            </span>
          )}

          <button
            type="button"
            disabled={syncing}
            onClick={handleSyncAll}
            aria-busy={syncing}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-cyan-500/15 text-cyan-400 border border-cyan-500/35 hover:bg-cyan-500/25 transition"
          >
            <RefreshCw aria-hidden="true" className={`w-3.5 h-3.5 ${syncing && !reducedMotion ? 'animate-spin' : ''}`} />
            {syncing ? t('shell.syncing') : t('shell.syncNow')}
          </button>

          <button
            type="button"
            onClick={() => void handleUpdateSettings({ theme: NEXT_THEME[theme] })}
            title={nextThemeLabel}
            aria-label={nextThemeLabel}
            className={`p-1.5 rounded-lg transition ${
              isDark ? 'hover:bg-slate-800 text-amber-300' : 'hover:bg-slate-200 text-indigo-600'
            }`}
          >
            {themeIcon}
          </button>

          <button
            type="button"
            onClick={() => void window.genieAPI.minimizeDashboard()}
            title={t('shell.minimize')}
            aria-label={t('shell.minimize')}
            className={`p-1.5 rounded-lg transition ${
              isDark ? 'hover:bg-slate-800 text-slate-400' : 'hover:bg-slate-200 text-slate-600'
            }`}
          >
            <Minus className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => void window.genieAPI.closeDashboard()}
            title={t('shell.hide')}
            aria-label={t('shell.hide')}
            className="p-1.5 rounded-lg text-slate-400 hover:bg-rose-500/20 hover:text-rose-400 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Body: Sidebar + Main Content */}
      <div className="flex-1 flex min-h-0">
        {/* Sidebar */}
        <aside
          className={`w-52 shrink-0 border-r p-3 flex flex-col justify-between ${
            isDark ? 'border-slate-800/80 bg-slate-950/35' : 'border-slate-200 bg-white/60'
          }`}
        >
          <nav aria-label={t('shell.navLabel')}>
            <div role="tablist" aria-orientation="vertical" className="space-y-1">
              {navItems.map((item, index) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    ref={(el) => {
                      tabRefs.current[index] = el;
                    }}
                    type="button"
                    role="tab"
                    id={`tab-${item.id}`}
                    aria-selected={active}
                    aria-controls="dashboard-main"
                    tabIndex={active ? 0 : -1}
                    onClick={() => setActiveTab(item.id)}
                    onKeyDown={(e) => onTabKeyDown(e, index)}
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium transition ${
                      active
                        ? 'bg-gradient-to-r from-cyan-500/20 to-indigo-500/20 text-cyan-400 border border-cyan-500/35 shadow-sm'
                        : isDark
                          ? 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/50'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                    }`}
                  >
                    <Icon aria-hidden="true" className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </nav>

          {/* Footer Meta */}
          <div
            className={`rounded-xl p-2.5 text-[10px] space-y-1 border ${
              isDark
                ? 'bg-slate-900/60 border-slate-800 text-slate-400'
                : 'bg-slate-100 border-slate-200 text-slate-500'
            }`}
          >
            {/* SEC-03: reflect the real vault mechanism instead of a hardcoded label */}
            {!snapshot ? (
              <div className="flex items-center gap-1.5 font-semibold">
                <ShieldCheck aria-hidden="true" className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{t('shell.vaultChecking')}</span>
              </div>
            ) : snapshot.encryptionStatus.available ? (
              <div
                className="flex items-center gap-1.5 text-emerald-400 font-semibold"
                title={snapshot.encryptionStatus.mechanism}
              >
                <ShieldCheck aria-hidden="true" className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{snapshot.encryptionStatus.mechanism}</span>
              </div>
            ) : (
              <div
                className="flex items-center gap-1.5 text-rose-400 font-semibold"
                title={t('shell.vaultUnavailableHint')}
              >
                <ShieldAlert aria-hidden="true" className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{t('shell.vaultUnavailable')}</span>
              </div>
            )}
            <div>
              {t('shell.lastUpdated')}:{' '}
              {snapshot
                ? new Date(snapshot.generatedAt).toLocaleTimeString(locale, {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  })
                : '—'}
            </div>
          </div>
        </aside>

        {/* Scrollable Content Pane */}
        <main
          id="dashboard-main"
          role="tabpanel"
          aria-labelledby={`tab-${activeTab}`}
          tabIndex={-1}
          className="flex-1 overflow-y-auto p-5 space-y-4"
        >
          <div aria-live="polite" className="space-y-4">
          {contextState?.hidden && (
            <div className="rounded-2xl border border-indigo-500/35 bg-indigo-950/35 px-4 py-2.5 text-xs text-indigo-100 flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2">
                <EyeOff aria-hidden="true" className="w-3.5 h-3.5" />
                {t(`shell.contextHidden.${contextState.reason ?? 'dnd_manual'}` as MessageKey)}
              </span>
              {contextState.reason === 'dnd_manual' && settings && (
                <button
                  type="button"
                  onClick={() =>
                    void handleUpdateSettings({
                      contextAwareness: { ...settings.contextAwareness, dndManual: false },
                    })
                  }
                  className="px-3 py-1 rounded-lg bg-indigo-500 text-white font-semibold hover:bg-indigo-400 transition"
                >
                  {t('shell.contextHidden.turnOff')}
                </button>
              )}
            </div>
          )}
          {snapshot?.networkOffline && (
            <div className="rounded-2xl border border-sky-500/35 bg-sky-950/35 px-4 py-2.5 text-xs text-sky-200 flex items-center justify-between gap-2">
              <span>
                <strong>{t('shell.offline.title')}</strong> {t('shell.offline.body')}
              </span>
            </div>
          )}
          {snapshot?.databaseRecovery?.recovered && (
            <div className="rounded-2xl border border-amber-500/40 bg-amber-950/35 px-4 py-2.5 text-xs text-amber-200 flex items-center justify-between gap-2">
              <span>
                <strong>{t('shell.recovered.title')}</strong> {t('shell.recovered.body')}
              </span>
            </div>
          )}
          {updateState && (updateState.status === 'available' || updateState.status === 'downloading' || updateState.status === 'downloaded') && (
            <div className="rounded-2xl border border-cyan-500/40 bg-cyan-950/35 px-4 py-2.5 text-xs text-cyan-100 flex flex-wrap items-center justify-between gap-2">
              <span>
                <strong>
                  {updateState.status === 'downloaded'
                    ? t('shell.update.ready', { version: updateState.availableVersion ?? '' })
                    : updateState.status === 'downloading'
                      ? t('shell.update.downloading', {
                          version: updateState.availableVersion ?? '',
                          percent: updateState.downloadPercent ?? 0,
                        })
                      : t('shell.update.available', {
                          version: updateState.availableVersion ?? '',
                          channel: updateState.channel,
                        })}
                </strong>{' '}
                {updateState.releaseNotes[0] ?? t('shell.update.defaultNotes')}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                {updateState.status === 'available' && (
                  <button
                    type="button"
                    onClick={() => void window.genieAPI.downloadUpdate().then(setUpdateState)}
                    className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-cyan-500 text-slate-950 font-semibold hover:bg-cyan-400 transition"
                  >
                    <Download aria-hidden="true" className="w-3.5 h-3.5" /> {t('shell.update.download')}
                  </button>
                )}
                {updateState.status === 'downloaded' && (
                  <button
                    type="button"
                    onClick={() => void window.genieAPI.installUpdate()}
                    className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-emerald-500 text-slate-950 font-semibold hover:bg-emerald-400 transition"
                  >
                    <RotateCcw aria-hidden="true" className="w-3.5 h-3.5" /> {t('shell.update.install')}
                  </button>
                )}
              </div>
            </div>
          )}
          {pendingDigestNotice && (
            <div className="rounded-2xl border border-purple-500/40 bg-purple-950/35 px-4 py-2.5 text-xs text-purple-100 flex flex-wrap items-center justify-between gap-2">
              <span>
                <strong>{t('shell.digest.title')}</strong> {t('shell.digest.body')}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    openDigest();
                    setDismissedDigestIds((ids) => [...ids, pendingDigestNotice.id]);
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-purple-500 text-white font-semibold hover:bg-purple-400 transition"
                >
                  <Sparkles aria-hidden="true" className="w-3.5 h-3.5" /> {t('shell.digest.show')}
                </button>
              </div>
            </div>
          )}
          </div>
          {snapshot && settings && !showOnboarding && unseenProvenances.length > 0 && (
            <FirstTimeProvenanceCallout
              unseen={unseenProvenances}
              isDark={isDark}
              onOpenLegend={() => setLegendFocus(unseenProvenances[0])}
              onDismiss={(seen) =>
                void handleUpdateSettings({
                  seenProvenanceExplainers: Array.from(new Set([...settings.seenProvenanceExplainers, ...seen])),
                })
              }
            />
          )}
          {!snapshot || !settings ? (
            <div role="status" className="h-full flex items-center justify-center text-sm text-slate-400">
              {t('shell.summoning')}
            </div>
          ) : (
            <Suspense fallback={loading}>
            <AnimatePresence mode="wait">
              <motion.div
                key={activeTab}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16 }}
              >
                {activeTab === 'overview' && (
                  <OverviewTab
                    snapshot={snapshot}
                    isDark={isDark}
                    syncing={syncing}
                    onSyncProvider={handleSyncOne}
                    onNavigate={setActiveTab}
                    onAckNotifications={() => void window.genieAPI.acknowledgeNotifications()}
                  />
                )}
                {(activeTab === 'analytics' ||
                  activeTab === 'weekly' ||
                  activeTab === 'daily') && (
                  <AnalyticsTab
                    snapshot={snapshot}
                    mode={activeTab}
                    isDark={isDark}
                    onLogManual={handleLogManual}
                    onOpenDigest={openDigest}
                    onExport={async (fmt) => {
                      await window.genieAPI.exportReport(fmt);
                    }}
                  />
                )}
                {activeTab === 'connections' && (
                  <ConnectionsTab
                    configs={configs}
                    encryptionStatus={snapshot.encryptionStatus}
                    isDark={isDark}
                    onRefresh={loadAll}
                  />
                )}
                {activeTab === 'chat' && (
                  <QuickChatTab configs={configs} isDark={isDark} onNavigate={setActiveTab} />
                )}
                {activeTab === 'settings' && (
                  <SettingsTab
                    settings={settings}
                    updateState={updateState}
                    isDark={isDark}
                    vaultAvailable={snapshot.encryptionStatus.available}
                    configs={configs}
                    hotkeyStatus={hotkeyStatus}
                    contextState={contextState}
                    focusSection={focusSection}
                    onUpdate={handleUpdateSettings}
                    onCheckForUpdates={async () => {
                      const upd = await window.genieAPI.checkForUpdates();
                      setUpdateState(upd);
                    }}
                    onDownloadUpdate={async () => {
                      const upd = await window.genieAPI.downloadUpdate();
                      setUpdateState(upd);
                    }}
                    onInstallUpdate={async () => {
                      await window.genieAPI.installUpdate();
                    }}
                    onChangeUpdateChannel={async (channel: UpdateChannel) => {
                      const upd = await window.genieAPI.setUpdateChannel(channel);
                      setUpdateState(upd);
                    }}
                    onOpenWhatsNew={() => setShowWhatsNewManual(true)}
                    onReplayOnboarding={() => setShowOnboarding(true)}
                    onTestNotification={() => window.genieAPI.sendTestNotification()}
                    onClearHistory={async () => {
                      await window.genieAPI.clearUsageHistory();
                      await loadAll();
                    }}
                    onResetDatabase={async () => {
                      await window.genieAPI.resetDatabase();
                      await loadAll();
                    }}
                  />
                )}
              </motion.div>
            </AnimatePresence>
            </Suspense>
          )}
        </main>
      </div>

      <Suspense fallback={null}>
      {/* Genie "What's New" Release Notes Panel */}
      <AnimatePresence>
        {updateState && (updateState.whatsNewPending || showWhatsNewManual) && (
          <WhatsNewModal
            version={updateState.whatsNewVersion}
            channel={updateState.channel}
            notes={updateState.whatsNewNotes}
            signedFeedVerified={updateState.signedFeedVerified}
            isDark={isDark}
            onDismiss={() => {
              setShowWhatsNewManual(false);
              if (updateState.whatsNewPending) {
                void window.genieAPI.dismissWhatsNew().then(setUpdateState);
              }
            }}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {legendFocus !== undefined && (
          <ProvenanceLegendModal focus={legendFocus} isDark={isDark} onClose={() => setLegendFocus(undefined)} />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showDigest && snapshot && (
          <DigestModal snapshot={snapshot} isDark={isDark} onClose={() => setShowDigest(false)} />
        )}
      </AnimatePresence>

      {showOnboarding && settings && snapshot && (
        <OnboardingWizard
          settings={settings}
          isDark={isDark}
          vaultAvailable={snapshot.encryptionStatus.available}
          onUpdateSettings={async (partial) => {
            await handleUpdateSettings(partial);
          }}
          onProviderSaved={loadAll}
          onDone={() => setShowOnboarding(false)}
        />
      )}
      </Suspense>
    </div>
    </ProvenanceExplainContext.Provider>
    </MotionConfig>
  );
};
