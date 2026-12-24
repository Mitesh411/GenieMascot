import { contextBridge, ipcRenderer } from 'electron';
import type {
  AppSettings,
  DashboardSnapshot,
  DashboardTab,
  GenieIPCBridge,
  ManualUsageEntryInput,
  MascotEventPayload,
  ProviderCredentialsInput,
  ProviderId,
  UpdateChannel,
  UpdateState,
} from '@shared/types';

function subscribe<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_event: Electron.IpcRendererEvent, payload: T) => cb(payload);
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

const api: GenieIPCBridge = {
  // Settings
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (partial: Partial<AppSettings>) =>
    ipcRenderer.invoke('settings:update', partial),

  // Providers
  getProviderConfigs: () => ipcRenderer.invoke('providers:get-configs'),
  saveProviderConnection: (input: ProviderCredentialsInput) =>
    ipcRenderer.invoke('providers:save-connection', input),
  disconnectProvider: (providerId: ProviderId) =>
    ipcRenderer.invoke('providers:disconnect', providerId),
  testProviderConnection: (providerId: ProviderId) =>
    ipcRenderer.invoke('providers:test', providerId),
  syncAllProviders: () => ipcRenderer.invoke('providers:sync-all'),
  syncProvider: (providerId: ProviderId) => ipcRenderer.invoke('providers:sync-one', providerId),
  getModelCatalog: () => ipcRenderer.invoke('providers:get-model-catalog'),

  // Dashboard & Analytics
  getDashboardSnapshot: () => ipcRenderer.invoke('analytics:snapshot'),
  logManualUsage: (input: ManualUsageEntryInput) =>
    ipcRenderer.invoke('analytics:log-manual', input),
  exportReport: (format: 'json' | 'csv') => ipcRenderer.invoke('analytics:export', format),
  exportWeeklyDigest: (format: 'html' | 'pdf') => ipcRenderer.invoke('analytics:export-digest', format),
  clearUsageHistory: () => ipcRenderer.invoke('analytics:clear'),
  resetDatabase: () => ipcRenderer.invoke('database:reset'),

  // Notifications
  acknowledgeNotifications: () => ipcRenderer.invoke('notifications:ack'),
  sendTestNotification: () => ipcRenderer.invoke('notifications:test'),

  // Quick AI Chat
  getChatHistory: (providerId: ProviderId) => ipcRenderer.invoke('chat:history', providerId),
  sendChatMessage: (providerId: ProviderId, prompt: string) =>
    ipcRenderer.invoke('chat:send', { providerId, prompt }),
  clearChatHistory: (providerId: ProviderId) => ipcRenderer.invoke('chat:clear', providerId),

  // Window & Mascot Controls
  openDashboard: (tab?: DashboardTab) => ipcRenderer.invoke('window:open-dashboard', tab),
  closeDashboard: () => ipcRenderer.invoke('window:close-dashboard'),
  minimizeDashboard: () => ipcRenderer.invoke('window:minimize-dashboard'),
  openContextMenu: () => ipcRenderer.invoke('mascot:open-context-menu'),
  setMascotIgnoreMouse: (ignore: boolean) =>
    ipcRenderer.send('mascot:set-ignore-mouse', Boolean(ignore)),
  moveMascotBy: (deltaX: number, deltaY: number) =>
    ipcRenderer.send('mascot:move-by', { deltaX, deltaY }),
  finishMascotDrag: () => ipcRenderer.invoke('mascot:finish-drag'),
  triggerMascotAnimation: (payload: MascotEventPayload) =>
    ipcRenderer.invoke('mascot:trigger-animation', payload),
  requestAppQuit: () => ipcRenderer.invoke('app:request-quit'),
  openExternalUrl: (url: string) => ipcRenderer.invoke('app:open-external', url),

  // Auto-Updater & What's New
  getUpdateState: () => ipcRenderer.invoke('updater:get-state'),
  checkForUpdates: () => ipcRenderer.invoke('updater:check'),
  downloadUpdate: () => ipcRenderer.invoke('updater:download'),
  installUpdate: () => ipcRenderer.invoke('updater:install'),
  setUpdateChannel: (channel: UpdateChannel) => ipcRenderer.invoke('updater:set-channel', channel),
  dismissWhatsNew: () => ipcRenderer.invoke('updater:dismiss-whats-new'),

  // Event Subscriptions
  onSettingsUpdated: (cb) => subscribe<AppSettings>('event:settings-updated', cb),
  onDashboardUpdated: (cb) => subscribe<DashboardSnapshot>('event:dashboard-updated', cb),
  onDashboardTabChanged: (cb) => subscribe<DashboardTab>('event:dashboard-tab', cb),
  onMascotEvent: (cb) => subscribe<MascotEventPayload>('event:mascot', cb),
  onUpdateStateChanged: (cb) => subscribe<UpdateState>('event:update-state', cb),
};

contextBridge.exposeInMainWorld('genieAPI', api);
