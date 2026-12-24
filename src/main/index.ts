import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Notification,
  powerMonitor,
  session,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
} from 'electron';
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
import {
  chatPromptSchema,
  digestExportFormatSchema,
  exportFormatSchema,
  externalUrlSchema,
  ignoreMouseSchema,
  manualUsageEntrySchema,
  mascotEventPayloadSchema,
  mascotMoveDeltaSchema,
  optionalDashboardTabSchema,
  partialAppSettingsSchema,
  providerCredentialsInputSchema,
  providerIdSchema,
  updateChannelSchema,
} from '@shared/schemas';
import {
  isTrustedSenderUrl,
  UntrustedSenderError,
  type TrustedSenderOptions,
} from '@main/ipc/trustedSender';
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
import { renderDigestHtml } from '@main/analytics/DigestExporter';
import { buildWeeklyDigest } from '@shared/digest';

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

/**
 * SEC-04: every IPC handler first verifies that the call comes from the main frame of one of
 * the app's own renderer pages (file://…/dist/*.html when packaged, the Vite dev server in dev).
 */
function trustedSenderOptions(): TrustedSenderOptions {
  return {
    isPackaged: app.isPackaged,
    rendererDir: path.join(__dirname, '..', '..', 'dist'),
    devServerUrl: process.env.VITE_DEV_SERVER_URL,
  };
}

function isTrustedIpcEvent(event: IpcMainEvent | IpcMainInvokeEvent): boolean {
  const frame = event.senderFrame;
  if (!frame) return false;
  // Only the top-level frame of our own pages may call privileged APIs (no sub-frames).
  if (frame.parent) return false;
  return isTrustedSenderUrl(frame.url, trustedSenderOptions());
}

function assertTrustedSender(event: IpcMainEvent | IpcMainInvokeEvent, channel: string): void {
  if (!isTrustedIpcEvent(event)) {
    logger.warn('IPC', `Rejected "${channel}" from untrusted sender`, {
      url: event.senderFrame?.url ?? null,
    });
    throw new UntrustedSenderError(channel);
  }
}

function secureHandle(
  channel: string,
  handler: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown
): void {
  ipcMain.handle(channel, (event, ...args: unknown[]) => {
    assertTrustedSender(event, channel);
    return handler(event, ...args);
  });
}

function secureOn(
  channel: string,
  listener: (event: IpcMainEvent, ...args: unknown[]) => void
): void {
  ipcMain.on(channel, (event, ...args: unknown[]) => {
    if (!isTrustedIpcEvent(event)) {
      logger.warn('IPC', `Dropped "${channel}" from untrusted sender`);
      return;
    }
    listener(event, ...args);
  });
}

function registerIpcHandlers(): void {
  // Settings
  secureHandle('settings:get', () => settingsManager.get());
  secureHandle('settings:update', (_e, rawPartial: unknown) =>
    updateAndBroadcastSettings(partialAppSettingsSchema.parse(rawPartial) as Partial<AppSettings>)
  );

  // Providers
  secureHandle('providers:get-configs', () => providerManager.getAllConfigs());
  secureHandle('providers:save-connection', async (_e, rawInput: unknown) => {
    const input = providerCredentialsInputSchema.parse(rawInput) as ProviderCredentialsInput;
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

  secureHandle('providers:disconnect', (_e, rawId: unknown) => {
    const id = providerIdSchema.parse(rawId);
    providerManager.disconnectProvider(id);
    const snapshot = analyticsEngine.buildDashboardSnapshot();
    windowManager.broadcastDashboard(snapshot);
    return { success: true };
  });

  secureHandle('providers:test', async (_e, rawId: unknown) => {
    const id = providerIdSchema.parse(rawId);
    const res = await providerManager.testConnection(id);
    const snapshot = analyticsEngine.buildDashboardSnapshot();
    windowManager.broadcastDashboard(snapshot);
    return res;
  });

  secureHandle('providers:sync-all', async () => {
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

  secureHandle('providers:sync-one', async (_e, rawId: unknown) => {
    const id = providerIdSchema.parse(rawId);
    const snapshot = await providerManager.syncProvider(id, true);
    windowManager.broadcastDashboard(snapshot);
    return snapshot;
  });

  // R-11: live model catalog (official Models API list, or current defaults before connecting)
  secureHandle('providers:get-model-catalog', () => providerManager.getModelCatalog());

  // Analytics & Dashboard
  secureHandle('analytics:snapshot', () => analyticsEngine.buildDashboardSnapshot());

  // N-05: weekly digest export (self-contained HTML, or PDF rendered in an isolated hidden window)
  secureHandle('analytics:export-digest', async (_e, rawFormat: unknown) => {
    const format = digestExportFormatSchema.parse(rawFormat);
    const digest = buildWeeklyDigest(analyticsEngine.buildDashboardSnapshot());
    const html = renderDigestHtml(digest);
    const res = await dialog.showSaveDialog({
      title: 'Export AI Genie Weekly Digest',
      defaultPath: `ai-genie-weekly-digest-${new Date().toISOString().slice(0, 10)}.${format}`,
      filters: [
        format === 'pdf'
          ? { name: 'PDF Document', extensions: ['pdf'] }
          : { name: 'HTML Page', extensions: ['html'] },
      ],
    });
    if (res.canceled || !res.filePath) return { success: false };
    try {
      if (format === 'html') {
        fs.writeFileSync(res.filePath, html, 'utf8');
      } else {
        fs.writeFileSync(res.filePath, await renderHtmlToPdf(html));
      }
      return { success: true, filePath: res.filePath };
    } catch (err) {
      logger.error('Digest', 'Weekly digest export failed', err);
      return { success: false, error: 'Could not export the weekly digest.' };
    }
  });
  secureHandle('analytics:log-manual', (_e, rawInput: unknown) => {
    const input = manualUsageEntrySchema.parse(rawInput) as ManualUsageEntryInput;
    const snapshot = providerManager.logManualUsage(input);
    windowManager.broadcastDashboard(snapshot);
    return snapshot;
  });

  secureHandle('analytics:export', async (_e, rawFormat: unknown) => {
    const format = exportFormatSchema.parse(rawFormat);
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

  secureHandle('analytics:clear', () => {
    db.clearAllUsageData();
    const snapshot = analyticsEngine.buildDashboardSnapshot();
    windowManager.broadcastDashboard(snapshot);
    return { success: true };
  });

  secureHandle('database:reset', () => {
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
  secureHandle('notifications:ack', () => {
    db.acknowledgeAllNotifications();
    windowManager.broadcastDashboard(analyticsEngine.buildDashboardSnapshot());
  });

  secureHandle('notifications:test', () => {
    notificationManager.sendTestNotification();
    windowManager.broadcastDashboard(analyticsEngine.buildDashboardSnapshot());
  });

  // Quick AI Chat
  secureHandle('chat:history', (_e, rawId: unknown) => {
    const id = providerIdSchema.parse(rawId);
    return db.getChatMessages(id);
  });

  secureHandle(
    'chat:send',
    async (_e, rawPayload: unknown) => {
      const payload = chatPromptSchema.parse(rawPayload);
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

  secureHandle('chat:clear', (_e, rawId: unknown) => {
    const id = providerIdSchema.parse(rawId);
    db.clearChatMessages(id);
  });

  // Window & Mascot Controls
  secureHandle('window:open-dashboard', (_e, rawTab: unknown) => {
    const tab = optionalDashboardTabSchema.parse(rawTab ?? undefined) as DashboardTab | undefined;
    windowManager.createOrShowDashboard(tab);
  });

  secureHandle('window:close-dashboard', () => {
    windowManager.dashboardWindow?.hide();
  });

  secureHandle('window:minimize-dashboard', () => {
    windowManager.dashboardWindow?.minimize();
  });

  secureHandle('mascot:open-context-menu', () => {
    menuAndTray.showGenieContextMenu();
  });

  secureOn('mascot:set-ignore-mouse', (_e, rawIgnore: unknown) => {
    const parsed = ignoreMouseSchema.safeParse(rawIgnore);
    if (!parsed.success) return;
    const ignore = parsed.data;
    if (windowManager.mascotWindow && !windowManager.mascotWindow.isDestroyed()) {
      windowManager.mascotWindow.setIgnoreMouseEvents(ignore, { forward: true });
    }
  });

  secureOn('mascot:move-by', (_e, rawDelta: unknown) => {
    const parsed = mascotMoveDeltaSchema.safeParse(rawDelta);
    if (parsed.success) {
      windowManager.moveMascotBy(parsed.data.deltaX, parsed.data.deltaY);
    }
  });

  secureHandle('mascot:finish-drag', () => {
    const pos = windowManager.getMascotPosition();
    updateAndBroadcastSettings({ geniePosition: pos });
    return pos;
  });

  secureHandle('mascot:trigger-animation', (_e, rawPayload: unknown) => {
    const payload = mascotEventPayloadSchema.parse(rawPayload) as MascotEventPayload;
    windowManager.sendMascotEvent(payload);
  });

  secureHandle('app:request-quit', async () => {
    await performGracefulQuit();
  });

  secureHandle('app:open-external', (_e, rawUrl: unknown) => {
    const url = externalUrlSchema.parse(rawUrl);
    windowManager.openSafeExternal(url);
  });

  // Auto-Updater & What's New
  secureHandle('updater:get-state', () => autoUpdateManager.getState());
  secureHandle('updater:check', () => autoUpdateManager.checkForUpdates());
  secureHandle('updater:download', () => autoUpdateManager.downloadUpdate());
  secureHandle('updater:install', () => autoUpdateManager.installUpdate());
  secureHandle('updater:set-channel', (_e, rawChannel: unknown) => {
    const channel = updateChannelSchema.parse(rawChannel);
    const state = autoUpdateManager.setChannel(channel);
    windowManager.applySettingsToWindows(settingsManager.get());
    return state;
  });
  secureHandle('updater:dismiss-whats-new', () => {
    const state = autoUpdateManager.dismissWhatsNew();
    windowManager.applySettingsToWindows(settingsManager.get());
    return state;
  });
}

/**
 * Renders trusted, script-free HTML to PDF in a hidden, sandboxed window with JavaScript
 * disabled and an in-memory session, so the export page can never reach app IPC or storage.
 */
async function renderHtmlToPdf(html: string): Promise<Buffer> {
  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      javascript: false,
      partition: 'digest-export',
    },
  });
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  try {
    await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    return await win.webContents.printToPDF({ printBackground: true, pageSize: 'A4' });
  } finally {
    win.destroy();
  }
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
  analyticsEngine = new AnalyticsEngine(db, vault, () => settingsManager.get().budgets);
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

  // R-12: existing installs that already connected a provider skip the first-run wizard.
  if (!settingsManager.get().onboardingCompleted) {
    const rows = db.getAllProviderRows();
    const alreadyConfigured = Object.values(rows).some(
      (r) => Boolean(r.encryptedApiKey) || Boolean(r.encryptedAdminKey)
    );
    if (alreadyConfigured) settingsManager.update({ onboardingCompleted: true });
  }

  windowManager.createMascotWindow();
  menuAndTray.createTray();

  // R-12: first run — open the Dashboard so the onboarding wizard greets the user.
  if (!settingsManager.get().onboardingCompleted) {
    setTimeout(() => windowManager.createOrShowDashboard('overview'), 1500);
  }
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
