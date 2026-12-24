import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  globalShortcut,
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
  ChatEncryptionResult,
  ChatSendResult,
  ContextState,
  ConversationOrigin,
  DashboardTab,
  GenieAppearance,
  ManualUsageEntryInput,
  MascotEventPayload,
  ProviderCredentialsInput,
  ProviderId,
  QuickActionResult,
  SettingsSection,
  UpdateChannel,
} from '@shared/types';
import {
  booleanArgSchema,
  chatSendPayloadSchema,
  conversationIdArgSchema,
  conversationRenameSchema,
  conversationSearchSchema,
  quickActionIdSchema,
  settingsSectionSchema,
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
import { translate, type MessageKey, type TranslateVars } from '@shared/i18n';
import {
  buildQuickActionPrompt,
  checkClipboardText,
  pickQuickActionProvider,
  quickActionTitle,
  QUICK_ACTION_MAX_CHARS,
} from '@shared/quickActions';
import { ChatStore } from '@main/chat/ChatStore';
import { SpeechPulse } from '@main/chat/SpeechPulse';
import { MigrationError, NewerSchemaError } from '@main/database/migrations';
import { VaultUnavailableError } from '@main/security/CredentialVault';
import { GlobalHotkeyManager } from '@main/hotkey/GlobalHotkeyManager';
import {
  decideGenieVisibility,
  NotificationStateMonitor,
} from '@main/context/ContextAwareness';

const PROVIDER_LABELS: Record<ProviderId, string> = {
  claude: 'Anthropic Claude',
  gemini: 'Google Gemini',
  codex: 'OpenAI Codex',
};
const RETENTION_INTERVAL_MS = 6 * 60 * 60 * 1000;
const CONTEXT_RECHECK_MS = 30 * 1000;

// Windows AppUserModelId for proper Windows 10/11 Toast Notifications
if (process.platform === 'win32') {
  app.setAppUserModelId('com.aigenie.desktopmascot');
}

// N-17: end-to-end test mode (Playwright). Development builds only: a packaged app ignores it.
// The test gets its own throwaway profile, so it never touches the user's data or keys.
const E2E_MODE = !app.isPackaged && process.env.GENIE_E2E === '1';
if (E2E_MODE && process.env.GENIE_E2E_USER_DATA) {
  app.setPath('userData', path.resolve(process.env.GENIE_E2E_USER_DATA));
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
let chatStore: ChatStore;
let hotkeyManager: GlobalHotkeyManager | null = null;
let notificationStateMonitor: NotificationStateMonitor | null = null;
let contextTimer: NodeJS.Timeout | null = null;
let retentionTimer: NodeJS.Timeout | null = null;
let contextState: ContextState = { hidden: false, reason: null, detectionAvailable: false };
/** N-14: while true, toasts and Genie speech bubbles are suppressed (still recorded in history). */
let contextQuiet = false;
let bubbleState: import('@shared/types').BubbleOpenPayload | null = null;
let requestCounter = 0;

/** N-12: main-process text follows the UI language. */
function tr(key: MessageKey, vars?: TranslateVars): string {
  return translate(settingsManager?.get().language ?? 'en', key, vars);
}

/** Genie speech bubbles respect "Do not disturb" / full-screen quiet. */
function sendMascotUnlessQuiet(payload: MascotEventPayload): void {
  if (contextQuiet) return;
  windowManager.sendMascotEvent(payload);
}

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
  stopBackgroundServices();

  // Play Genie goodbye animation before closing
  if (windowManager?.mascotWindow && !windowManager.mascotWindow.isDestroyed() && windowManager.mascotWindow.isVisible()) {
    windowManager.sendMascotEvent({
      animation: 'goodbye',
      bubbleText: tr('mascot.farewell'),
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
  if (partial.globalHotkey !== undefined || partial.globalHotkeyEnabled !== undefined) {
    hotkeyManager?.apply(updated.globalHotkeyEnabled, updated.globalHotkey);
  }
  if (partial.contextAwareness !== undefined) {
    configureContextAwareness();
  }
  if (partial.historyRetentionDays !== undefined) {
    applyRetention();
  }
  return updated;
}

// ------------------------------------------------------------------ N-10 retention

function applyRetention(): void {
  try {
    const result = chatStore.prune(settingsManager.get().historyRetentionDays);
    const total = result.chatMessages + result.usageRecords + result.notifications + result.conversations;
    if (total > 0) {
      logger.info('Retention', 'Pruned history', result);
      if (result.usageRecords > 0) windowManager.broadcastDashboard(analyticsEngine.buildDashboardSnapshot());
    }
  } catch (err) {
    logger.warn('Retention', 'History pruning failed', err);
  }
}

// ------------------------------------------------------------------ N-14 context awareness

function evaluateContext(): void {
  const prefs = settingsManager.get().contextAwareness;
  const state = notificationStateMonitor?.current ?? 'unknown';
  const decision = decideGenieVisibility(prefs, state, new Date());
  contextQuiet = decision.quiet;
  windowManager.setContextHidden(decision.hidden);
  const next: ContextState = {
    hidden: decision.hidden,
    reason: decision.reason,
    detectionAvailable: Boolean(notificationStateMonitor?.available) && state !== 'unknown',
  };
  if (
    next.hidden !== contextState.hidden ||
    next.reason !== contextState.reason ||
    next.detectionAvailable !== contextState.detectionAvailable
  ) {
    contextState = next;
    windowManager.broadcastAll('event:context-state', contextState);
    menuAndTray?.refreshTrayMenu();
  }
}

function configureContextAwareness(): void {
  const prefs = settingsManager.get().contextAwareness;
  const needsMonitor = prefs.hideInFullscreen || prefs.respectFocusAssist;
  if (needsMonitor && !notificationStateMonitor) {
    notificationStateMonitor = new NotificationStateMonitor({ onState: () => evaluateContext() });
    notificationStateMonitor.start();
  } else if (!needsMonitor && notificationStateMonitor) {
    notificationStateMonitor.stop();
    notificationStateMonitor = null;
  }
  if (!contextTimer) contextTimer = setInterval(evaluateContext, CONTEXT_RECHECK_MS);
  evaluateContext();
}

function stopBackgroundServices(): void {
  notificationStateMonitor?.stop();
  notificationStateMonitor = null;
  if (contextTimer) clearInterval(contextTimer);
  contextTimer = null;
  if (retentionTimer) clearInterval(retentionTimer);
  retentionTimer = null;
  hotkeyManager?.dispose();
}

// ------------------------------------------------------------------ N-06 streaming chat

interface ChatRunOptions {
  providerId: ProviderId;
  prompt: string;
  conversationId?: number | null;
  requestId?: string;
  origin: ConversationOrigin;
  title?: string;
  /** Where deltas and the completion event go (the requesting window). */
  deliver: (channel: string, payload: unknown) => void;
}

async function runChat(opts: ChatRunOptions): Promise<ChatSendResult> {
  sendMascotUnlessQuiet({ animation: 'thinking', bubbleText: tr('mascot.thinking'), bubbleDurationMs: 8000 });

  const speech = new SpeechPulse((evt) => {
    if (!settingsManager.get().animationsPaused) windowManager.sendToMascot('event:mascot-speech', evt);
  });
  const requestId = opts.requestId;
  const onDelta = requestId
    ? (delta: string) => {
        opts.deliver('event:chat-delta', { requestId, delta });
        speech.push(delta);
      }
    : undefined;

  let res;
  try {
    res = await providerManager.sendQuickChat(opts.providerId, opts.prompt, {
      conversationId: opts.conversationId,
      onDelta,
      origin: opts.origin,
      title: opts.title,
    });
  } finally {
    speech.end();
  }

  if (res.snapshot) windowManager.broadcastDashboard(res.snapshot);
  if (res.success) {
    sendMascotUnlessQuiet({
      animation: 'magic_wand',
      bubbleText: tr('mascot.answerReady'),
      bubbleDurationMs: 2600,
      sound: 'chime',
    });
  } else {
    sendMascotUnlessQuiet({
      animation: 'notify',
      bubbleText: tr('mascot.error', { message: res.error ?? 'Could not complete request.' }),
      bubbleDurationMs: 4200,
      sound: 'notify',
    });
  }

  const result: ChatSendResult = {
    success: res.success,
    reply: res.reply,
    error: res.error,
    usageRecorded: res.usageRecorded,
    conversationId: res.conversationId,
    streamed: res.streamed,
  };
  if (requestId) opts.deliver('event:chat-complete', { requestId, result });
  return result;
}

function connectedProviders(): ProviderId[] {
  const configs = providerManager.getAllConfigs();
  return (Object.keys(configs) as ProviderId[]).filter(
    (id) => configs[id].hasApiKey && configs[id].status !== 'disconnected'
  );
}

function openChatBubble(): void {
  bubbleState = { conversationId: null, providerId: null, quickAction: null };
  windowManager.showBubble(bubbleState);
}

function toggleChatBubble(): void {
  if (windowManager.isBubbleVisible()) {
    windowManager.hideBubble();
  } else {
    openChatBubble();
  }
}

async function runQuickAction(rawAction: unknown): Promise<QuickActionResult> {
  const action = quickActionIdSchema.parse(rawAction);
  // Read the clipboard only now, after the user's explicit click.
  const check = checkClipboardText(await Promise.resolve(clipboard.readText()));
  if (!check.ok) {
    const error =
      check.reason === 'empty'
        ? tr('quickAction.clipboardEmpty')
        : tr('quickAction.clipboardTooLong', { length: check.length, max: QUICK_ACTION_MAX_CHARS });
    sendMascotUnlessQuiet({ animation: 'notify', bubbleText: `⚡ ${error}`, bubbleDurationMs: 4200, sound: 'notify' });
    return { success: false, error };
  }
  const settings = settingsManager.get();
  const providerId = pickQuickActionProvider(settings.quickActionProvider, connectedProviders());
  if (!providerId) {
    const error = tr('quickAction.noProvider');
    sendMascotUnlessQuiet({ animation: 'notify', bubbleText: `⚡ ${error}`, bubbleDurationMs: 4200, sound: 'notify' });
    return { success: false, error };
  }

  const title = quickActionTitle(action, check.text);
  const conversation = chatStore.createConversation(providerId, title, 'quick_action');
  const requestId = `qa-${Date.now().toString(36)}-${(++requestCounter).toString(36)}`;
  bubbleState = {
    conversationId: conversation.id,
    providerId,
    quickAction: { action, requestId, preview: check.text.slice(0, 160) },
  };
  const bubble = windowManager.showBubble(bubbleState);
  if (bubble.webContents.isLoading()) {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 4000);
      bubble.webContents.once('did-finish-load', () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }

  const result = await runChat({
    providerId,
    prompt: buildQuickActionPrompt(action, check.text, settings.language),
    conversationId: conversation.id,
    requestId,
    origin: 'quick_action',
    title,
    deliver: (channel, payload) => windowManager.sendToBubble(channel, payload),
  });
  if (bubbleState?.quickAction?.requestId === requestId) {
    bubbleState = { ...bubbleState, quickAction: null };
  }
  return { success: result.success, error: result.error, conversationId: conversation.id };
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
  secureHandle('settings:update', (_e, rawPartial: unknown) => {
    const parsed = partialAppSettingsSchema.parse(rawPartial) as Partial<AppSettings>;
    // N-10: encryption must go through chat:set-encryption, which converts existing rows.
    delete parsed.chatEncryptionEnabled;
    return updateAndBroadcastSettings(parsed);
  });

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

  // Quick AI Chat (N-06 streaming, N-07 conversations)
  secureHandle('chat:history', (_e, rawId: unknown) => {
    const id = providerIdSchema.parse(rawId);
    const latest = chatStore.listConversations(id)[0];
    return latest ? chatStore.getMessages(latest.id) : [];
  });

  secureHandle('chat:send', async (event, rawPayload: unknown) => {
    const payload = chatSendPayloadSchema.parse(rawPayload);
    const sender = event.sender;
    return runChat({
      providerId: payload.providerId,
      prompt: payload.prompt,
      conversationId: payload.conversationId ?? null,
      requestId: payload.requestId,
      origin: sender === windowManager.bubbleWindow?.webContents ? 'bubble' : 'chat',
      deliver: (channel, data) => {
        if (!sender.isDestroyed()) sender.send(channel, data);
      },
    });
  });

  secureHandle('chat:clear', (_e, rawId: unknown) => {
    const id = providerIdSchema.parse(rawId);
    db.clearChatMessages(id);
  });

  secureHandle('chat:list-conversations', (_e, rawId: unknown) =>
    chatStore.listConversations(providerIdSchema.parse(rawId))
  );
  secureHandle('chat:create-conversation', (_e, rawId: unknown) =>
    chatStore.createConversation(providerIdSchema.parse(rawId))
  );
  secureHandle('chat:messages', (_e, rawConv: unknown) =>
    chatStore.getMessages(conversationIdArgSchema.parse(rawConv), 200)
  );
  secureHandle('chat:rename', (_e, rawPayload: unknown) => {
    const { conversationId, title } = conversationRenameSchema.parse(rawPayload);
    return chatStore.renameConversation(conversationId, title);
  });
  secureHandle('chat:delete', (_e, rawConv: unknown) => ({
    success: chatStore.deleteConversation(conversationIdArgSchema.parse(rawConv)),
  }));
  secureHandle('chat:search', (_e, rawPayload: unknown) => {
    const { query, providerId } = conversationSearchSchema.parse(rawPayload);
    return chatStore.search(query, providerId);
  });
  secureHandle('chat:export-markdown', async (_e, rawConv: unknown) => {
    const conversationId = conversationIdArgSchema.parse(rawConv);
    const conv = chatStore.getConversation(conversationId);
    if (!conv) return { success: false, error: 'Conversation not found.' };
    const markdown = chatStore.exportMarkdown(conversationId, PROVIDER_LABELS[conv.providerId]);
    if (markdown === null) return { success: false, error: 'Conversation not found.' };
    const safeName = conv.title.replace(/[^\p{L}\p{N} _-]+/gu, '').trim().slice(0, 60) || 'conversation';
    const parent = windowManager.dashboardWindow ?? windowManager.bubbleWindow ?? undefined;
    const options = {
      title: 'Export conversation',
      defaultPath: `${safeName}.md`,
      filters: [{ name: 'Markdown', extensions: ['md'] }],
    };
    const result = parent ? await dialog.showSaveDialog(parent, options) : await dialog.showSaveDialog(options);
    if (result.canceled || !result.filePath) return { success: false };
    fs.writeFileSync(result.filePath, markdown, 'utf8');
    return { success: true, filePath: result.filePath };
  });

  // N-10: encryption at rest
  secureHandle('chat:set-encryption', (_e, rawEnabled: unknown): ChatEncryptionResult => {
    const enabled = booleanArgSchema.parse(rawEnabled);
    try {
      const { converted, unreadable } = chatStore.setEncryption(enabled);
      updateAndBroadcastSettings({ chatEncryptionEnabled: enabled });
      logger.info('Privacy', `Chat encryption ${enabled ? 'enabled' : 'disabled'}`, { converted, unreadable });
      return { success: true, enabled, converted, unreadable };
    } catch (err) {
      const error =
        err instanceof VaultUnavailableError
          ? 'Windows data protection (DPAPI) is unavailable, so chats cannot be encrypted on this device.'
          : 'Could not change chat encryption.';
      logger.warn('Privacy', 'Chat encryption change failed', err);
      return { success: false, enabled: settingsManager.get().chatEncryptionEnabled, converted: 0, unreadable: 0, error };
    }
  });

  // N-08 / N-09: hotkey, bubble and clipboard quick actions
  secureHandle('hotkey:get-status', () => hotkeyManager?.getStatus() ?? null);
  secureHandle('bubble:open', () => openChatBubble());
  secureHandle('bubble:close', () => windowManager.hideBubble());
  secureHandle('bubble:get-state', () => bubbleState);
  secureHandle('quick-action:run', (_e, rawAction: unknown) => runQuickAction(rawAction));

  // N-14 / N-16
  secureHandle('context:get-state', () => contextState);
  secureHandle('mascot:reset-position', () => {
    updateAndBroadcastSettings({ geniePosition: windowManager.computeDefaultMascotPosition() });
    sendMascotUnlessQuiet({ animation: 'wave', bubbleText: tr('mascot.positionReset'), bubbleDurationMs: 2400 });
  });

  // Window & Mascot Controls
  secureHandle('window:open-dashboard', (_e, rawTab: unknown, rawSection: unknown) => {
    const tab = optionalDashboardTabSchema.parse(rawTab ?? undefined) as DashboardTab | undefined;
    const section =
      rawSection === undefined || rawSection === null
        ? undefined
        : (settingsSectionSchema.parse(rawSection) as SettingsSection);
    windowManager.createOrShowDashboard(tab, section);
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
      windowManager.mascotIgnoringMouse = ignore;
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
  try {
    await db.init(path.join(userDataDir, 'genie-data.sqlite'));
  } catch (err) {
    // N-11: never quarantine or overwrite a database we failed to migrate; tell the user and stop.
    if (err instanceof NewerSchemaError || err instanceof MigrationError) {
      logger.error('Database', 'Schema migration failed', err);
      const detail =
        err instanceof NewerSchemaError
          ? 'This data file was created by a newer version of AI Genie Mascot. Install the latest version to open it.'
          : `Updating the local database failed (${err.message}). Your data was left unchanged and a backup sits next to it.`;
      dialog.showErrorBox('AI Genie Mascot cannot start', detail);
      quitInProgress = true;
      app.exit(1);
      return;
    }
    throw err;
  }

  vault = new CredentialVault();
  settingsManager = new SettingsManager(db);
  analyticsEngine = new AnalyticsEngine(db, vault, () => settingsManager.get().budgets);
  windowManager = new WindowManager(settingsManager);

  const iconPath = app.isPackaged
    ? path.join(process.resourcesPath ?? '', 'assets', 'tray-icon.png')
    : path.join(process.cwd(), 'assets', 'tray-icon.png');

  notificationManager = new NotificationManager(db, settingsManager, {
    showNativeToast: (title, body) => {
      if (contextQuiet) return; // N-14: recorded in history, not shown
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
      sendMascotUnlessQuiet(event);
    },
  });

  chatStore = new ChatStore(db, vault, () => settingsManager.get().chatEncryptionEnabled);
  providerManager = new ProviderManager(
    db,
    vault,
    analyticsEngine,
    notificationManager,
    undefined,
    chatStore
  );

  menuAndTray = new MenuAndTrayManager(settingsManager, windowManager, {
    onOpenDashboard: (tab, section) => windowManager.createOrShowDashboard(tab, section),
    onOpenChatBubble: () => openChatBubble(),
    onToggleDoNotDisturb: (enabled) => {
      const current = settingsManager.get().contextAwareness;
      updateAndBroadcastSettings({ contextAwareness: { ...current, dndManual: enabled } });
    },
    onResetPosition: () => {
      updateAndBroadcastSettings({ geniePosition: windowManager.computeDefaultMascotPosition() });
    },
    onChangeAppearance: (appearance: GenieAppearance) => {
      updateAndBroadcastSettings({ genieAppearance: appearance });
      sendMascotUnlessQuiet({
        animation: 'magic_wand',
        bubbleText: tr('mascot.newAura'),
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

  // N-14 before the mascot shows, so it starts hidden when DND is on.
  configureContextAwareness();
  windowManager.createMascotWindow();
  menuAndTray.createTray();

  // N-08: global hotkey toggles the compact chat bubble.
  hotkeyManager = new GlobalHotkeyManager(globalShortcut, () => toggleChatBubble(), (status) =>
    windowManager.broadcastAll('event:hotkey-status', status)
  );
  const s0 = settingsManager.get();
  hotkeyManager.apply(s0.globalHotkeyEnabled, s0.globalHotkey);

  // N-10: retention at startup, then every 6 hours.
  applyRetention();
  retentionTimer = setInterval(applyRetention, RETENTION_INTERVAL_MS);

  // R-12: first run — open the Dashboard so the onboarding wizard greets the user.
  if (!settingsManager.get().onboardingCompleted) {
    setTimeout(() => windowManager.createOrShowDashboard('overview'), 1500);
  }
  restartPollingScheduler();
  autoUpdateManager.startPeriodicChecks();

  // If this is the first launch after upgrading, let the Genie present "What's new"
  if (autoUpdateManager.getState().whatsNewPending) {
    setTimeout(() => {
      sendMascotUnlessQuiet({
        animation: 'celebrate',
        bubbleText: tr('mascot.whatsNew', { version: app.getVersion() }),
        bubbleDurationMs: 6000,
        sound: 'celebrate',
      });
    }, 2200);
  }

  if (E2E_MODE) exposeE2EHooks();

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

/**
 * N-17: read-only probes for the Playwright smoke test (tests/e2e). Only installed in E2E_MODE,
 * which a packaged build never enters. The vault probe encrypts a throwaway string, never a key.
 */
function exposeE2EHooks(): void {
  (globalThis as Record<string, unknown>).__genieE2E = {
    trayMenuLabels: () => menuAndTray.getTrayMenuLabels(),
    mascotIgnoringMouse: () => windowManager.mascotIgnoringMouse,
    vaultRoundTrip: (probe: string) => {
      const status = vault.getStatus();
      if (!status.available) return { available: false, mechanism: status.mechanism };
      const sealed = vault.encrypt(probe);
      return {
        available: true,
        mechanism: status.mechanism,
        sealedDiffers: sealed !== probe && !sealed.includes(probe),
        roundTrip: vault.decrypt(sealed) === probe,
      };
    },
  };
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
  globalShortcut.unregisterAll();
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
