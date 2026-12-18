import { app, dialog, ipcMain, Notification, powerMonitor, session } from 'electron';
import { autoUpdater } from 'electron-updater';
import fs from 'fs';
import path from 'path';
import type {
  AppSettings,
  DashboardTab,
  GenieAppearance,
  ManualUsageEntryInput,
  MascotEventPayload,
  ProviderCredentialsInput,
  ProviderId,
  UpdateChannel,
} from '@shared/types';
import { providerIdSchema, updateChannelSchema } from '@shared/schemas';
import { PRODUCTION_CSP_HEADER } from '@shared/csp';
import { DatabaseService } from '@main/database/DatabaseService';
import { CredentialVault } from '@main/security/CredentialVault';
import { logger } from '@main/security/Logger';
import { SettingsManager } from '@main/settings/SettingsManager';
import { AnalyticsEngine } from '@main/analytics/AnalyticsEngine';
import { NotificationManager } from '@main/notifications/NotificationManager';
import { ProviderManager } from '@main/providers/ProviderManager';
import { WindowManager } from '@main/windows/WindowManager';
import { MenuAndTrayManager } from '@main/windows/MenuAndTray';
import { PollingController } from '@main/scheduler/PollingController';
import { AutoUpdateManager } from '@main/updater/AutoUpdateManager';

// Windows AppUserModelId for proper Windows 10/11 Toast Notifications
if (process.platform === 'win32') {
  app.setAppUserModelId('com.aigenie.desktopmascot');
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

let db: DatabaseService;
let vault: CredentialVault;
let settingsManager: SettingsManager;
let analyticsEngine: AnalyticsEngine;
let notificationManager: NotificationManager;
let providerManager: ProviderManager;
let windowManager: WindowManager;
let menuAndTray: MenuAndTrayManager;
let autoUpdateManager: AutoUpdateManager;
let pollingController: PollingController | null = null;
let quitInProgress = false;

// Crash safety: persist DB & log sanitized diagnostics on unexpected errors
process.on('uncaughtException', (err) => {
  logger.error('CrashGuard', 'Uncaught exception in main process', err);
  try {
    db?.persist();
  } catch {
    // best-effort persistence
  }
});

process.on('unhandledRejection', (reason) => {
  logger.error('CrashGuard', 'Unhandled promise rejection in main process', reason);
});

function applyStartupSetting(enabled: boolean): void {
  try {
    if (process.platform === 'win32' || process.platform === 'darwin') {
      app.setLoginItemSettings({
        openAtLogin: enabled,
        path: app.getPath('exe'),
      });
    }
  } catch (err) {
    logger.warn('Startup', 'Failed to update OS login item settings', err);
  }
}

function restartPollingScheduler(): void {
  const intervalMs = Math.max(1, settingsManager.get().refreshIntervalMinutes) * 60 * 1000;
  if (pollingController) {
    pollingController.updateInterval(intervalMs);
    return;
  }

  pollingController = new PollingController({
    intervalMs,
    resumeDelayMs: 3000,
    onPoll: async () => {
      try {
        const snapshot = await providerManager.syncAllConnected(false);
        windowManager.broadcastDashboard(snapshot);
      } catch (err) {
        logger.warn('Poller', 'Background provider sync failed', err);
      }
    },
    onClockJump: () => {
      logger.info('Clock', 'System clock change detected; recalculating reset displays');
      try {
        const snapshot = analyticsEngine.buildDashboardSnapshot();
        windowManager.broadcastDashboard(snapshot);
      } catch (err) {
        logger.warn('Clock', 'Failed to broadcast recalculated snapshot', err);
      }
    },
  });

  powerMonitor.on('suspend', () => {
    logger.info('Power', 'System entering sleep; pausing background polling');
    pollingController?.handleSuspend();
    db?.persist(); // flush any debounced writes before sleep
  });

  powerMonitor.on('resume', () => {
    logger.info('Power', 'System resumed from sleep; scheduling safe polling resume');
    pollingController?.handleResume();
  });

  pollingController.start();
}

async function performGracefulQuit(): Promise<void> {
  if (quitInProgress) return;
  quitInProgress = true;
  logger.info('App', 'Initiating graceful shutdown with goodbye animation');

  pollingController?.stop();
  autoUpdateManager?.stopPeriodicChecks();

  // Play Genie goodbye animation before closing
  if (windowManager?.mascotWindow && !windowManager.mascotWindow.isDestroyed() && windowManager.mascotWindow.isVisible()) {
    windowManager.sendMascotEvent({
      animation: 'goodbye',
      bubbleText: '✨ Farewell! Summon me anytime!',
      bubbleDurationMs: 1400,
      sound: 'goodbye',
    });
    await new Promise((resolve) => setTimeout(resolve, 1100));
  }

  windowManager?.setQuitting(true);
  db?.close();
  app.quit();
}

function updateAndBroadcastSettings(partial: Partial<AppSettings>): AppSettings {
  const updated = settingsManager.update(partial);
  windowManager.applySettingsToWindows(updated);
  menuAndTray.refreshTrayMenu();

  if (partial.launchAtStartup !== undefined) {
    applyStartupSetting(updated.launchAtStartup);
  }
  if (partial.refreshIntervalMinutes !== undefined) {
    restartPollingScheduler();
  }
  if (partial.updateChannel !== undefined && autoUpdateManager) {
    autoUpdateManager.setChannel(updated.updateChannel);
  }
  if (partial.autoCheckUpdates !== undefined && autoUpdateManager) {
    if (updated.autoCheckUpdates) {
      autoUpdateManager.startPeriodicChecks();
    } else {
      autoUpdateManager.stopPeriodicChecks();
    }
  }
  return updated;
}

function registerIpcHandlers(): void {
  // Settings
  ipcMain.handle('settings:get', () => settingsManager.get());
  ipcMain.handle('settings:update', (_e, partial: Partial<AppSettings>) =>
    updateAndBroadcastSettings(partial)
  );

  // Providers
  ipcMain.handle('providers:get-configs', () => providerManager.getAllConfigs());
  ipcMain.handle('providers:save-connection', async (_e, input: ProviderCredentialsInput) => {
    const res = await providerManager.saveConnection(input);
    const snapshot = analyticsEngine.buildDashboardSnapshot();
    windowManager.broadcastDashboard(snapshot);
    if (res.success) {
      windowManager.sendMascotEvent({
        animation: 'celebrate',
        bubbleText: `✨ ${res.message}`,
        bubbleDurationMs: 4000,
        sound: 'celebrate',
      });
    }
    return res;
  });

  ipcMain.handle('providers:disconnect', (_e, rawId: ProviderId) => {
    const id = providerIdSchema.parse(rawId);
    providerManager.disconnectProvider(id);
    const snapshot = analyticsEngine.buildDashboardSnapshot();
    windowManager.broadcastDashboard(snapshot);
    return { success: true };
  });

  ipcMain.handle('providers:test', async (_e, rawId: ProviderId) => {
    const id = providerIdSchema.parse(rawId);
    const res = await providerManager.testConnection(id);
    const snapshot = analyticsEngine.buildDashboardSnapshot();
    windowManager.broadcastDashboard(snapshot);
    return res;
  });

  ipcMain.handle('providers:sync-all', async () => {
    windowManager.sendMascotEvent({ animation: 'thinking' });
    const snapshot = await providerManager.syncAllConnected(true);
    windowManager.broadcastDashboard(snapshot);
    windowManager.sendMascotEvent({
      animation: 'magic_wand',
      bubbleText: '✨ AI usage data refreshed!',
      bubbleDurationMs: 2800,
      sound: 'chime',
    });
    return snapshot;
  });

  ipcMain.handle('providers:sync-one', async (_e, rawId: ProviderId) => {
    const id = providerIdSchema.parse(rawId);
    const snapshot = await providerManager.syncProvider(id, true);
    windowManager.broadcastDashboard(snapshot);
    return snapshot;
  });

  // Analytics & Dashboard
  ipcMain.handle('analytics:snapshot', () => analyticsEngine.buildDashboardSnapshot());
  ipcMain.handle('analytics:log-manual', (_e, input: ManualUsageEntryInput) => {
    const snapshot = providerManager.logManualUsage(input);
    windowManager.broadcastDashboard(snapshot);
    return snapshot;
  });

  ipcMain.handle('analytics:export', async (_e, format: 'json' | 'csv') => {
    const snapshot = analyticsEngine.buildDashboardSnapshot();
    const ext = format === 'csv' ? 'csv' : 'json';
    const res = await dialog.showSaveDialog({
      title: 'Export AI Genie Usage Report',
      defaultPath: `ai-genie-usage-report-${new Date().toISOString().slice(0, 10)}.${ext}`,
      filters: [
        ext === 'csv'
          ? { name: 'CSV Spreadsheet', extensions: ['csv'] }
          : { name: 'JSON Report', extensions: ['json'] },
      ],
    });
    if (res.canceled || !res.filePath) {
      return { success: false };
    }

    if (ext === 'json') {
      fs.writeFileSync(res.filePath, JSON.stringify(snapshot, null, 2), 'utf8');
    } else {
      const header = 'Date,Claude_Requests,Gemini_Requests,Codex_Requests,Total_Requests,Total_Tokens\n';
      const rows = snapshot.dailyHistory
        .map(
          (d) =>
            `${d.date},${d.claude},${d.gemini},${d.codex},${d.total},${d.totalTokens}`
        )
        .join('\n');
      fs.writeFileSync(res.filePath, header + rows, 'utf8');
    }
    return { success: true, filePath: res.filePath };
  });

  ipcMain.handle('analytics:clear', () => {
    db.clearAllUsageData();
    const snapshot = analyticsEngine.buildDashboardSnapshot();
    windowManager.broadcastDashboard(snapshot);
    return { success: true };
  });

  ipcMain.handle('database:reset', () => {
    db.resetDatabase();
    // Reload in place so WindowManager, NotificationManager & MenuAndTray (which hold
    // this same instance) immediately see reset defaults and all subsequent updates.
    const defaults = settingsManager.reload();
    const snapshot = analyticsEngine.buildDashboardSnapshot();
    windowManager.broadcastDashboard(snapshot);
    windowManager.applySettingsToWindows(defaults);
    menuAndTray.refreshTrayMenu();
    applyStartupSetting(defaults.launchAtStartup);
    restartPollingScheduler();
    return { success: true };
  });

  // Notifications
  ipcMain.handle('notifications:ack', () => {
    db.acknowledgeAllNotifications();
    windowManager.broadcastDashboard(analyticsEngine.buildDashboardSnapshot());
  });

  ipcMain.handle('notifications:test', () => {
    notificationManager.sendTestNotification();
    windowManager.broadcastDashboard(analyticsEngine.buildDashboardSnapshot());
  });

  // Quick AI Chat
  ipcMain.handle('chat:history', (_e, rawId: ProviderId) => {
    const id = providerIdSchema.parse(rawId);
    return db.getChatMessages(id);
  });

  ipcMain.handle(
    'chat:send',
    async (_e, payload: { providerId: ProviderId; prompt: string }) => {
      windowManager.sendMascotEvent({
        animation: 'thinking',
        bubbleText: '🔮 Consulting the AI realms...',
        bubbleDurationMs: 8000,
      });

      const res = await providerManager.sendQuickChat(payload.providerId, payload.prompt);
      if (res.snapshot) {
        windowManager.broadcastDashboard(res.snapshot);
      }

      if (res.success) {
        windowManager.sendMascotEvent({
          animation: 'magic_wand',
          bubbleText: '✨ Answer conjured!',
          bubbleDurationMs: 2600,
          sound: 'chime',
        });
      } else {
        windowManager.sendMascotEvent({
          animation: 'notify',
          bubbleText: `⚡ ${res.error ?? 'Could not complete request.'}`,
          bubbleDurationMs: 4200,
          sound: 'notify',
        });
      }

      return {
        success: res.success,
        reply: res.reply,
        error: res.error,
        usageRecorded: res.usageRecorded,
      };
    }
  );

  ipcMain.handle('chat:clear', (_e, rawId: ProviderId) => {
    const id = providerIdSchema.parse(rawId);
    db.clearChatMessages(id);
  });

  // Window & Mascot Controls
  ipcMain.handle('window:open-dashboard', (_e, tab?: DashboardTab) => {
    windowManager.createOrShowDashboard(tab);
  });

  ipcMain.handle('window:close-dashboard', () => {
    windowManager.dashboardWindow?.hide();
  });

  ipcMain.handle('window:minimize-dashboard', () => {
    windowManager.dashboardWindow?.minimize();
  });

  ipcMain.handle('mascot:open-context-menu', () => {
    menuAndTray.showGenieContextMenu();
  });

  ipcMain.on('mascot:set-ignore-mouse', (_e, ignore: boolean) => {
    if (windowManager.mascotWindow && !windowManager.mascotWindow.isDestroyed()) {
      windowManager.mascotWindow.setIgnoreMouseEvents(ignore, { forward: true });
    }
  });

  ipcMain.on('mascot:move-by', (_e, delta: { deltaX: number; deltaY: number }) => {
    if (
      typeof delta?.deltaX === 'number' &&
      typeof delta?.deltaY === 'number' &&
      Number.isFinite(delta.deltaX) &&
      Number.isFinite(delta.deltaY)
    ) {
      windowManager.moveMascotBy(delta.deltaX, delta.deltaY);
    }
  });

  ipcMain.handle('mascot:finish-drag', () => {
    const pos = windowManager.getMascotPosition();
    updateAndBroadcastSettings({ geniePosition: pos });
    return pos;
  });

  ipcMain.handle('mascot:trigger-animation', (_e, payload: MascotEventPayload) => {
    windowManager.sendMascotEvent(payload);
  });

  ipcMain.handle('app:request-quit', async () => {
    await performGracefulQuit();
  });

  ipcMain.handle('app:open-external', (_e, url: string) => {
    windowManager.openSafeExternal(url);
  });

  // Auto-Updater & What's New
  ipcMain.handle('updater:get-state', () => autoUpdateManager.getState());
  ipcMain.handle('updater:check', () => autoUpdateManager.checkForUpdates());
  ipcMain.handle('updater:download', () => autoUpdateManager.downloadUpdate());
  ipcMain.handle('updater:install', () => autoUpdateManager.installUpdate());
  ipcMain.handle('updater:set-channel', (_e, rawChannel: UpdateChannel) => {
    const channel = updateChannelSchema.parse(rawChannel);
    const state = autoUpdateManager.setChannel(channel);
    windowManager.applySettingsToWindows(settingsManager.get());
    return state;
  });
  ipcMain.handle('updater:dismiss-whats-new', () => {
    const state = autoUpdateManager.dismissWhatsNew();
    windowManager.applySettingsToWindows(settingsManager.get());
    return state;
  });
}

async function bootstrap(): Promise<void> {
  const userDataDir = app.getPath('userData');
  logger.init(path.join(userDataDir, 'logs'));
  logger.info('App', 'Starting AI Genie Mascot v1.0.0');

  // Enforce strict security permissions
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => {
    callback(false);
  });

  // SEC-02: Enforce strict production CSP as a response header in packaged builds
  // (no 'unsafe-inline' scripts, no localhost dev-server origins).
  if (app.isPackaged) {
    session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
      const responseHeaders = { ...(details.responseHeaders ?? {}) };
      for (const key of Object.keys(responseHeaders)) {
        if (key.toLowerCase() === 'content-security-policy') {
          delete responseHeaders[key];
        }
      }
      responseHeaders['Content-Security-Policy'] = [PRODUCTION_CSP_HEADER];
      callback({ responseHeaders });
    });
  }

  db = new DatabaseService();
  await db.init(path.join(userDataDir, 'genie-data.sqlite'));

  vault = new CredentialVault();
  settingsManager = new SettingsManager(db);
  analyticsEngine = new AnalyticsEngine(db, vault);
  windowManager = new WindowManager(settingsManager);

  const iconPath = app.isPackaged
    ? path.join(process.resourcesPath ?? '', 'assets', 'tray-icon.png')
    : path.join(process.cwd(), 'assets', 'tray-icon.png');

  notificationManager = new NotificationManager(db, settingsManager, {
    showNativeToast: (title, body) => {
      if (Notification.isSupported()) {
        const toast = new Notification({
          title,
          body,
          icon: fs.existsSync(iconPath) ? iconPath : undefined,
        });
        toast.on('click', () => windowManager.createOrShowDashboard('overview'));
        toast.show();
      }
    },
    notifyMascot: (event) => {
      windowManager.sendMascotEvent(event);
    },
  });

  providerManager = new ProviderManager(
    db,
    vault,
    analyticsEngine,
    notificationManager
  );

  menuAndTray = new MenuAndTrayManager(settingsManager, windowManager, {
    onOpenDashboard: (tab) => windowManager.createOrShowDashboard(tab),
    onChangeAppearance: (appearance: GenieAppearance) => {
      updateAndBroadcastSettings({ genieAppearance: appearance });
      windowManager.sendMascotEvent({
        animation: 'magic_wand',
        bubbleText: '✨ New magical aura activated!',
        bubbleDurationMs: 2600,
        sound: 'chime',
      });
    },
    onToggleStartup: (enabled) => updateAndBroadcastSettings({ launchAtStartup: enabled }),
    onToggleAlwaysOnTop: (enabled) => updateAndBroadcastSettings({ alwaysOnTop: enabled }),
    onTogglePauseAnimations: (paused) => updateAndBroadcastSettings({ animationsPaused: paused }),
    onToggleMinimizeMascot: () => {
      const curr = settingsManager.get();
      updateAndBroadcastSettings({ mascotMinimized: !curr.mascotMinimized });
    },
    onRequestQuit: () => {
      void performGracefulQuit();
    },
  });

  registerIpcHandlers();

  autoUpdateManager = new AutoUpdateManager(db, settingsManager, {
    currentVersion: app.getVersion(),
    isPackaged: app.isPackaged,
    isPortable: Boolean(process.env.PORTABLE_EXECUTABLE_DIR),
    updater: autoUpdater,
    onStateChange: (state) => windowManager.broadcastUpdateState(state),
    onMascotEvent: (event) => windowManager.sendMascotEvent(event),
    onBeforeInstall: () => {
      pollingController?.stop();
      autoUpdateManager?.stopPeriodicChecks();
      windowManager?.setQuitting(true);
      db?.persist();
    },
  });

  windowManager.createMascotWindow();
  menuAndTray.createTray();
  restartPollingScheduler();
  autoUpdateManager.startPeriodicChecks();

  // If this is the first launch after upgrading, let the Genie present "What's new"
  if (autoUpdateManager.getState().whatsNewPending) {
    setTimeout(() => {
      windowManager.sendMascotEvent({
        animation: 'celebrate',
        bubbleText: `✨ Welcome to v${app.getVersion()}! Open Dashboard to see what's new!`,
        bubbleDurationMs: 6000,
        sound: 'celebrate',
      });
    }, 2200);
  }

  // Sync connected providers & check for signed updates shortly after startup
  setTimeout(async () => {
    try {
      const snapshot = await providerManager.syncAllConnected(false);
      windowManager.broadcastDashboard(snapshot);
    } catch (err) {
      logger.warn('Startup', 'Initial provider sync skipped/failed', err);
    }
    if (settingsManager.get().autoCheckUpdates) {
      void autoUpdateManager.checkForUpdates();
    }
  }, 3000);
}

app.on('second-instance', () => {
  if (windowManager) {
    windowManager.createOrShowDashboard('overview');
  }
});

app.whenReady().then(() => {
  void bootstrap();
});

app.on('before-quit', (event) => {
  if (!quitInProgress) {
    event.preventDefault();
    void performGracefulQuit();
  }
});

app.on('will-quit', () => {
  // Final safety net: synchronously flush any debounced SQLite writes.
  try {
    db?.persist();
  } catch {
    // best-effort persistence
  }
});

app.on('window-all-closed', () => {
  // Stay resident in Windows System Tray
});
