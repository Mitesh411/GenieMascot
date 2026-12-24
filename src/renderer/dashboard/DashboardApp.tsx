import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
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
  Minus,
  X,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Download,
  RotateCcw,
} from 'lucide-react';
import type {
  AppSettings,
  DashboardSnapshot,
  DataProvenance,
  DashboardTab,
  ManualUsageEntryInput,
  ProviderConnectionConfig,
  ProviderId,
  UpdateChannel,
  UpdateState,
} from '@shared/types';
import { t } from '@shared/i18n';
import { OverviewTab } from './components/OverviewTab';
import { AnalyticsTab } from './components/AnalyticsTab';
import { ConnectionsTab } from './components/ConnectionsTab';
import { QuickChatTab } from './components/QuickChatTab';
import { SettingsTab } from './components/SettingsTab';
import { WhatsNewModal } from './components/WhatsNewModal';
import {
  collectVisibleProvenances,
  FirstTimeProvenanceCallout,
  ProvenanceExplainContext,
  ProvenanceLegendModal,
} from './components/ProvenanceLegend';
import { DigestModal } from './components/DigestModal';
import { OnboardingWizard } from './components/OnboardingWizard';

export const DashboardApp: React.FC = () => {
  const [activeTab, setActiveTab] = useState<DashboardTab>('overview');
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(null);
  const [configs, setConfigs] = useState<Record<ProviderId, ProviderConnectionConfig> | null>(null);
  const [updateState, setUpdateState] = useState<UpdateState | null>(null);
  const [showWhatsNewManual, setShowWhatsNewManual] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [legendFocus, setLegendFocus] = useState<DataProvenance | null | undefined>(undefined);
  const [showDigest, setShowDigest] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [dismissedDigestIds, setDismissedDigestIds] = useState<number[]>([]);
  const onboardingDecidedRef = useRef(false);
  const [, setClockTick] = useState(0);

  // Recalculate countdowns & detect local system clock changes automatically
  useEffect(() => {
    const timer = setInterval(() => {
      setClockTick((n) => n + 1);
    }, 30_000);
    return () => clearInterval(timer);
  }, []);

  const loadAll = useCallback(async () => {
    const [s, snap, cfgs, upd] = await Promise.all([
      window.genieAPI.getSettings(),
      window.genieAPI.getDashboardSnapshot(),
      window.genieAPI.getProviderConfigs(),
      window.genieAPI.getUpdateState(),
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
  }, []);

  useEffect(() => {
    void loadAll();

    const unsubSettings = window.genieAPI.onSettingsUpdated((updated) => {
      setSettings(updated);
    });
    const unsubDash = window.genieAPI.onDashboardUpdated((updated) => {
      setSnapshot(updated);
      void window.genieAPI.getProviderConfigs().then(setConfigs);
    });
    const unsubTab = window.genieAPI.onDashboardTabChanged((tab) => {
      setActiveTab(tab);
    });
    const unsubUpdate = window.genieAPI.onUpdateStateChanged((upd) => {
      setUpdateState(upd);
    });

    return () => {
      unsubSettings();
      unsubDash();
      unsubTab();
      unsubUpdate();
    };
  }, [loadAll]);

  const isDark = (settings?.theme ?? 'dark') === 'dark';
  const strings = t(settings?.language ?? 'en');

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
  }, [isDark]);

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
      bubbleText: 'Ta-da! Here is your weekly recap.',
      bubbleDurationMs: 4000,
      sound: 'celebrate',
    });
  }, []);

  const handleLogManual = async (entry: ManualUsageEntryInput) => {
    const updated = await window.genieAPI.logManualUsage(entry);
    setSnapshot(updated);
  };

  const navItems: Array<{ id: DashboardTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', label: strings.navOverview, icon: LayoutDashboard },
    { id: 'daily', label: strings.navDaily, icon: CalendarClock },
    { id: 'weekly', label: strings.navWeekly, icon: CalendarRange },
    { id: 'analytics', label: strings.navAnalytics, icon: BarChart3 },
    { id: 'connections', label: strings.navConnections, icon: Plug },
    { id: 'chat', label: strings.navChat, icon: MessageSquare },
    { id: 'settings', label: strings.navSettings, icon: Settings },
  ];

  const healthColor =
    snapshot?.overall.overallHealth === 'healthy'
      ? 'text-emerald-400 bg-emerald-500/15 border-emerald-500/30'
      : snapshot?.overall.overallHealth === 'degraded'
        ? 'text-amber-400 bg-amber-500/15 border-amber-500/30'
        : snapshot?.overall.overallHealth === 'offline'
          ? 'text-rose-400 bg-rose-500/15 border-rose-500/30'
          : 'text-slate-400 bg-slate-500/15 border-slate-500/30';

  return (
    <ProvenanceExplainContext.Provider value={explainProvenance}>
    <div
      className={`h-screen w-screen flex flex-col overflow-hidden ${
        isDark
          ? 'bg-gradient-to-br from-[#070b1a] via-[#0b132b] to-[#111633] text-slate-100'
          : 'bg-gradient-to-br from-slate-50 via-sky-50/40 to-indigo-50/40 text-slate-900'
      }`}
    >
      {/* Frameless Custom Titlebar */}
      <header
        className={`drag-region h-12 px-4 flex items-center justify-between border-b shrink-0 ${
          isDark ? 'border-slate-800/80 bg-slate-950/60' : 'border-slate-200 bg-white/80'
        } backdrop-blur-md`}
      >
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-xl bg-gradient-to-br from-cyan-400 via-blue-500 to-purple-600 flex items-center justify-center shadow-glow">
            <Sparkles className="w-4 h-4 text-white" />
          </div>
          <div>
            <div className="text-xs font-bold leading-none">{strings.appName}</div>
            <div className="text-[10px] text-slate-400 mt-0.5">{strings.tagline}</div>
          </div>
        </div>

        <div className="no-drag flex items-center gap-2">
          {snapshot && (
            <span
              className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border ${healthColor}`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-current" />
              {strings.apiHealth}: {snapshot.overall.overallHealth}
            </span>
          )}

          <button
            type="button"
            disabled={syncing}
            onClick={handleSyncAll}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-cyan-500/15 text-cyan-400 border border-cyan-500/35 hover:bg-cyan-500/25 transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            {syncing ? strings.syncing : strings.syncNow}
          </button>

          <button
            type="button"
            onClick={() => void handleUpdateSettings({ theme: isDark ? 'light' : 'dark' })}
            title="Toggle Dark / Light Theme"
            className={`p-1.5 rounded-lg transition ${
              isDark ? 'hover:bg-slate-800 text-amber-300' : 'hover:bg-slate-200 text-indigo-600'
            }`}
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={() => void window.genieAPI.minimizeDashboard()}
            title="Minimize"
            className={`p-1.5 rounded-lg transition ${
              isDark ? 'hover:bg-slate-800 text-slate-400' : 'hover:bg-slate-200 text-slate-600'
            }`}
          >
            <Minus className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => void window.genieAPI.closeDashboard()}
            title="Hide Dashboard (Genie stays active)"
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
          <nav className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium transition ${
                    active
                      ? 'bg-gradient-to-r from-cyan-500/20 to-indigo-500/20 text-cyan-400 border border-cyan-500/35 shadow-sm'
                      : isDark
                        ? 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/50'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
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
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Checking key vault…</span>
              </div>
            ) : snapshot.encryptionStatus.available ? (
              <div
                className="flex items-center gap-1.5 text-emerald-400 font-semibold"
                title={snapshot.encryptionStatus.mechanism}
              >
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{snapshot.encryptionStatus.mechanism}</span>
              </div>
            ) : (
              <div
                className="flex items-center gap-1.5 text-rose-400 font-semibold"
                title="OS credential protection is unavailable. API keys cannot be saved."
              >
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Key vault unavailable</span>
              </div>
            )}
            <div>
              {strings.lastUpdated}:{' '}
              {snapshot
                ? new Date(snapshot.generatedAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  })
                : '—'}
            </div>
          </div>
        </aside>

        {/* Scrollable Content Pane */}
        <main className="flex-1 overflow-y-auto p-5 space-y-4">
          {snapshot?.networkOffline && (
            <div className="rounded-2xl border border-sky-500/35 bg-sky-950/35 px-4 py-2.5 text-xs text-sky-200 flex items-center justify-between gap-2">
              <span>
                <strong>Offline Mode:</strong> Internet connection unavailable. Displaying cached usage data until connectivity returns.
              </span>
            </div>
          )}
          {snapshot?.databaseRecovery?.recovered && (
            <div className="rounded-2xl border border-amber-500/40 bg-amber-950/35 px-4 py-2.5 text-xs text-amber-200 flex items-center justify-between gap-2">
              <span>
                <strong>Database Recovered:</strong> Previous database file was corrupted and backed up safely. A fresh SQLite database has been initialized.
              </span>
            </div>
          )}
          {updateState && (updateState.status === 'available' || updateState.status === 'downloading' || updateState.status === 'downloaded') && (
            <div className="rounded-2xl border border-cyan-500/40 bg-cyan-950/35 px-4 py-2.5 text-xs text-cyan-100 flex flex-wrap items-center justify-between gap-2">
              <span>
                <strong>
                  {updateState.status === 'downloaded'
                    ? `Update v${updateState.availableVersion} Ready:`
                    : updateState.status === 'downloading'
                      ? `Downloading v${updateState.availableVersion} (${updateState.downloadPercent ?? 0}%)...`
                      : `Signed Update v${updateState.availableVersion} Available (${updateState.channel}):`}
                </strong>{' '}
                {updateState.releaseNotes[0] ?? 'Includes the latest security and feature improvements.'}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                {updateState.status === 'available' && (
                  <button
                    type="button"
                    onClick={() => void window.genieAPI.downloadUpdate().then(setUpdateState)}
                    className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-cyan-500 text-slate-950 font-semibold hover:bg-cyan-400 transition"
                  >
                    <Download className="w-3.5 h-3.5" /> Download
                  </button>
                )}
                {updateState.status === 'downloaded' && (
                  <button
                    type="button"
                    onClick={() => void window.genieAPI.installUpdate()}
                    className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-emerald-500 text-slate-950 font-semibold hover:bg-emerald-400 transition"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Restart &amp; Install
                  </button>
                )}
              </div>
            </div>
          )}
          {pendingDigestNotice && (
            <div className="rounded-2xl border border-purple-500/40 bg-purple-950/35 px-4 py-2.5 text-xs text-purple-100 flex flex-wrap items-center justify-between gap-2">
              <span>
                <strong>Your weekly recap is ready.</strong> The Genie has a summary of last week's AI usage.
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
                  <Sparkles className="w-3.5 h-3.5" /> Show recap
                </button>
              </div>
            </div>
          )}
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
            <div className="h-full flex items-center justify-center text-sm text-slate-400">
              Summoning Genie Dashboard...
            </div>
          ) : (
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
          )}
        </main>
      </div>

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
    </div>
    </ProvenanceExplainContext.Provider>
  );
};
