import type { ModelCatalog } from './modelCatalog';
import type { ProviderId } from './providerRegistry';

/** L-01: derived from the provider registry (`src/shared/providerRegistry.ts`), not hand-written. */
export type { ProviderId };

export type DataProvenance =
  | 'verified_provider'
  | 'local_estimated'
  | 'unavailable';

export type ConnectionStatus =
  | 'disconnected'
  | 'connected'
  | 'offline'
  | 'error'
  | 'expired'
  | 'checking';

export type ResetScheduleType =
  | 'provider_header'
  | 'rolling_24h'
  | 'daily_utc'
  | 'daily_pacific'
  | 'daily_local'
  | 'custom_hour';

export type UsageUnit = 'requests' | 'tokens' | 'usd';

export type GenieAppearance =
  | 'celestial_sapphire'
  | 'astral_amethyst'
  | 'aurora_emerald'
  | 'solaris_gold';

export type GenieSize = 'small' | 'medium' | 'large' | 'xl';

export type DashboardTheme = 'dark' | 'light' | 'high_contrast';

/** N-13: follow the Windows "Show animations" setting, or force reduced motion on / off. */
export type ReduceMotionPreference = 'system' | 'on' | 'off';

/** N-14: when the Genie steps out of the way. */
export interface ContextAwarenessPreferences {
  /** Hide during full-screen apps, games and presentations. */
  hideInFullscreen: boolean;
  /** Hide and stay quiet while Windows reports quiet time / Focus Assist. */
  respectFocusAssist: boolean;
  /** Manual "Do not disturb" switch (tray menu or Settings). */
  dndManual: boolean;
  dndScheduleEnabled: boolean;
  /** Local time, "HH:MM" (24h). The window may cross midnight. */
  dndStart: string;
  dndEnd: string;
  /** Days the schedule applies, 0 = Sunday … 6 = Saturday (day the window starts). */
  dndDays: number[];
}

export type QuickActionId = 'summarize' | 'explain' | 'translate' | 'fix_grammar';

export type SupportedLanguage = 'en' | 'es' | 'fr' | 'de' | 'ja' | 'hi';

export type GenieAnimationState =
  | 'welcome'
  | 'idle'
  | 'breathing'
  | 'sleeping'
  | 'waking'
  | 'wave'
  | 'heart'
  | 'laugh'
  | 'thinking'
  | 'celebrate'
  | 'magic_wand'
  | 'notify'
  | 'goodbye'
  | 'speaking';

export type DashboardTab =
  | 'overview'
  | 'analytics'
  | 'weekly'
  | 'daily'
  | 'connections'
  | 'chat'
  | 'settings';

export type AuthMethod =
  | 'api_key'
  | 'admin_api_key'
  | 'google_oauth_monitoring';

export interface ProviderConnectionConfig {
  providerId: ProviderId;
  authMethod: AuthMethod;
  status: ConnectionStatus;
  hasApiKey: boolean;
  hasAdminKey: boolean;
  maskedApiKey: string | null;
  maskedAdminKey: string | null;
  organizationId: string | null;
  projectId: string | null;
  model: string;
  customDailyLimit: number | null;
  customWeeklyLimit: number | null;
  quotaUnit: UsageUnit;
  resetScheduleType: ResetScheduleType;
  resetHour: number; // 0-23
  lastSyncAt: string | null;
  lastError: string | null;
  healthLatencyMs: number | null;
  availableModelsCount: number | null;
}

export interface ProviderCredentialsInput {
  providerId: ProviderId;
  authMethod: AuthMethod;
  apiKey?: string;
  adminKey?: string;
  organizationId?: string;
  projectId?: string;
  model?: string;
  customDailyLimit?: number | null;
  customWeeklyLimit?: number | null;
  quotaUnit?: UsageUnit;
  resetScheduleType?: ResetScheduleType;
  resetHour?: number;
}

export interface UsageRecord {
  id: number;
  providerId: ProviderId;
  recordedAt: string; // ISO UTC
  requestsCount: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  costUsd: number;
  provenance: Exclude<DataProvenance, 'unavailable'>;
  source: 'admin_api' | 'rate_limit_header' | 'quick_chat' | 'manual_entry' | 'cloud_monitoring';
  modelName: string | null;
  metadataJson: string | null;
}

export interface QuotaSnapshot {
  id?: number;
  providerId: ProviderId;
  capturedAt: string;
  dailyUsed: number | null;
  dailyLimit: number | null;
  dailyRemaining: number | null;
  weeklyUsed: number | null;
  weeklyLimit: number | null;
  weeklyRemaining: number | null;
  unit: UsageUnit;
  resetAt: string | null; // ISO UTC
  provenance: DataProvenance;
  provenanceDetail: string;
  rawHeadersJson?: string | null;
}

export interface ProviderDashboardSummary {
  providerId: ProviderId;
  displayName: string;
  status: ConnectionStatus;
  healthLatencyMs: number | null;
  lastSyncAt: string | null;
  lastError: string | null;
  quotaUnit: UsageUnit;
  daily: {
    used: number | null;
    limit: number | null;
    remaining: number | null;
    percentage: number | null;
    provenance: DataProvenance;
    provenanceNote: string;
    nextResetAt: string | null;
    resetScheduleLabel: string;
  };
  weekly: {
    used: number | null;
    limit: number | null;
    remaining: number | null;
    percentage: number | null;
    provenance: DataProvenance;
    provenanceNote: string;
  };
  tokensToday: number;
  requestsToday: number;
  tokensThisWeek: number;
  requestsThisWeek: number;
  estimatedCostThisWeekUsd: number;
  /** Tokens this week whose model has no entry in the pricing table (cost not estimated). */
  unpricedTokensThisWeek: number;
  /** N-02: burn-rate forecast for the daily window. Always a local estimate. */
  forecast: UsageForecast | null;
  rateLimitSnapshot: {
    requestsLimit: number | null;
    requestsRemaining: number | null;
    requestsResetAt: string | null;
    tokensLimit: number | null;
    tokensRemaining: number | null;
    tokensResetAt: string | null;
  } | null;
}

export interface UsageForecast {
  provenance: 'local_estimated';
  /** Average consumption per hour since the current window started, in the provider's quota unit. */
  ratePerHour: number;
  unit: UsageUnit;
  windowStartIso: string;
  nextResetIso: string | null;
  targets: Array<{
    percent: number;
    /** Projected time the target is reached at the current pace; null if not before the reset. */
    etaIso: string | null;
    alreadyReached: boolean;
  }>;
  note: string;
}

export interface ProviderBudget {
  monthlyUsd: number | null;
  monthlyTokens: number | null;
  /** Cap: refuse Quick Chat requests in this app once a monthly budget is reached. */
  blockQuickChatWhenExceeded: boolean;
}

export interface MonthlyProviderRollup {
  providerId: ProviderId;
  name: string;
  requests: number;
  tokens: number;
  /** Estimated from the pricing table (local_estimated); excludes unpriced tokens. */
  estimatedCostUsd: number;
  unpricedTokens: number;
  budgetUsd: number | null;
  budgetTokens: number | null;
  usdPercentage: number | null;
  tokensPercentage: number | null;
  capReached: boolean;
  tokensProvenance: DataProvenance;
  costProvenance: DataProvenance;
}

export interface MonthlyRollup {
  monthKey: string; // YYYY-MM (local)
  monthLabel: string;
  monthStartIso: string;
  daysElapsed: number;
  daysInMonth: number;
  providers: Record<ProviderId, MonthlyProviderRollup>;
  totalTokens: number;
  totalRequests: number;
  totalEstimatedCostUsd: number;
  totalUnpricedTokens: number;
}

/** L-01: one request count (`<id>`) and one token count (`<id>Tokens`) per registered provider. */
export type DailyHistoryProviderFields = { [K in ProviderId]: number } & {
  [K in ProviderId as `${K}Tokens`]: number;
};

export type DailyHistoryPoint = DailyHistoryProviderFields & {
  date: string; // YYYY-MM-DD in local timezone
  label: string;
  total: number;
  totalTokens: number;
  verifiedCount: number;
  estimatedCount: number;
};

export interface WeeklyAnalyticsReport {
  weekStartIso: string;
  weekEndIso: string;
  totalRequests: number;
  totalTokens: number;
  totalCostUsd: number;
  previousWeekRequests: number;
  trendPercentage: number | null;
  highestUsageDay: {
    date: string;
    label: string;
    requests: number;
    tokens: number;
  } | null;
  averageDailyRequests: number | null;
  averageDailyTokens: number | null;
  daysWithData: number;
  expectedDays: number;
  isIncomplete: boolean;
  completenessNote: string;
  providerBreakdown: Array<{
    providerId: ProviderId;
    name: string;
    requests: number;
    tokens: number;
    costUsd: number;
    sharePercentage: number;
    provenance: DataProvenance;
  }>;
  dailyBreakdown: DailyHistoryPoint[];
}

export interface DashboardSnapshot {
  generatedAt: string;
  localTimezone: string;
  providers: Record<ProviderId, ProviderDashboardSummary>;
  overall: {
    connectedCount: number;
    healthyCount: number;
    totalRequestsToday: number;
    totalTokensToday: number;
    totalRequestsThisWeek: number;
    totalTokensThisWeek: number;
    totalCostThisWeekUsd: number;
    overallHealth: 'healthy' | 'degraded' | 'offline' | 'unconfigured';
  };
  dailyHistory: DailyHistoryPoint[];
  weeklyReport: WeeklyAnalyticsReport;
  monthly: MonthlyRollup;
  pricing: { version: string; asOf: string };
  recentNotifications: NotificationRecord[];
  encryptionStatus: {
    available: boolean;
    mechanism: string;
  };
  networkOffline: boolean;
  databaseRecovery: {
    recovered: boolean;
    backupPath: string | null;
  };
}

export interface NotificationRecord {
  id: number;
  providerId: ProviderId | 'system';
  category:
    | 'daily_threshold'
    | 'weekly_threshold'
    | 'quota_renewed'
    | 'connection_error'
    | 'auth_expired'
    | 'usage_unavailable'
    | 'weekly_report'
    | 'budget_threshold';
  threshold: number | null;
  title: string;
  message: string;
  sentAt: string;
  acknowledged: boolean;
}

export interface NotificationPreferences {
  enabled: boolean;
  dailyThresholds: number[]; // e.g., [50, 75, 90, 100]
  weeklyThresholds: number[]; // e.g., [75, 90]
  budgetThresholds: number[]; // monthly budget alerts, e.g., [75, 90, 100]
  notifyQuotaRenewal: boolean;
  notifyConnectionIssues: boolean;
  notifyWeeklyReport: boolean;
  showGenieBubble: boolean;
  showWindowsToast: boolean;
}

export type UpdateChannel = 'stable' | 'beta';

export type UpdateStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'downloading'
  | 'downloaded'
  | 'not_available'
  | 'unsupported'
  | 'error';

export interface UpdateState {
  currentVersion: string;
  channel: UpdateChannel;
  status: UpdateStatus;
  availableVersion: string | null;
  releaseName: string | null;
  releaseDate: string | null;
  releaseNotes: string[];
  downloadPercent: number | null;
  lastCheckedAt: string | null;
  error: string | null;
  signedFeedVerified: boolean;
  whatsNewPending: boolean;
  whatsNewVersion: string;
  whatsNewNotes: string[];
}

export interface AppSettings {
  genieSize: GenieSize;
  geniePosition: { x: number; y: number; displayId?: number } | null;
  genieAppearance: GenieAppearance;
  animationSpeed: number; // 0.5 to 2.0
  animationsPaused: boolean;
  soundEffects: boolean;
  theme: DashboardTheme;
  launchAtStartup: boolean;
  alwaysOnTop: boolean;
  transparency: number; // 0.5 to 1.0
  language: SupportedLanguage;
  refreshIntervalMinutes: number; // 1, 5, 15, 30, 60
  notifications: NotificationPreferences;
  mascotMinimized: boolean;
  updateChannel: UpdateChannel;
  autoCheckUpdates: boolean;
  lastSeenVersion: string | null;
  /** R-12: first-run onboarding wizard finished or skipped. */
  onboardingCompleted: boolean;
  /** R-13: provenance types whose first-time explainer the user has dismissed. */
  seenProvenanceExplainers: DataProvenance[];
  /** N-03: monthly budgets & caps per provider. */
  budgets: Record<ProviderId, ProviderBudget>;
  /** N-10: chat text and titles sealed with the OS vault (DPAPI). Changed only via chat:set-encryption. */
  chatEncryptionEnabled: boolean;
  /** N-10: days of chat history to keep (null = forever). Usage records keep at least 62 days. */
  historyRetentionDays: number | null;
  /** N-08: global hotkey that opens the compact chat bubble. */
  globalHotkeyEnabled: boolean;
  globalHotkey: string;
  /** N-09: provider used by clipboard quick actions ('auto' = first connected). */
  quickActionProvider: ProviderId | 'auto';
  /** N-14 */
  contextAwareness: ContextAwarenessPreferences;
  /** N-13 */
  reduceMotion: ReduceMotionPreference;
}

export interface ChatMessage {
  id: number;
  providerId: ProviderId;
  role: 'user' | 'assistant';
  content: string;
  tokensUsed: number;
  modelName: string | null;
  createdAt: string;
  /** N-07: conversation this message belongs to (null only for legacy rows). */
  conversationId?: number | null;
}

export type ConversationOrigin = 'chat' | 'quick_action' | 'bubble';

/** N-07: one chat thread. Titles are decrypted in the main process before they reach a renderer. */
export interface ConversationSummary {
  id: number;
  providerId: ProviderId;
  title: string;
  origin: ConversationOrigin;
  createdAt: string;
  updatedAt: string;
  messageCount: number;
}

export interface ConversationSearchHit {
  conversationId: number;
  providerId: ProviderId;
  title: string;
  snippet: string;
  matchedAt: string;
}

export interface MascotEventPayload {
  animation?: GenieAnimationState;
  bubbleText?: string;
  bubbleDurationMs?: number;
  sound?: 'chime' | 'heart' | 'notify' | 'celebrate' | 'sleep' | 'wake' | 'goodbye';
}

export interface ManualUsageEntryInput {
  providerId: ProviderId;
  requestsCount: number;
  inputTokens: number;
  outputTokens: number;
  costUsd?: number;
  modelName?: string;
}

/** N-16: Settings sections that menus and banners can deep-link to. */
export type SettingsSection =
  | 'appearance'
  | 'notifications'
  | 'budgets'
  | 'privacy'
  | 'hotkey'
  | 'context'
  | 'accessibility'
  | 'updates'
  | 'data';

export interface ChatSendOptions {
  conversationId?: number | null;
  /** Correlates `onChatDelta` events with this request. */
  requestId?: string;
}

export interface ChatSendResult {
  success: boolean;
  reply?: ChatMessage;
  error?: string;
  usageRecorded?: { inputTokens: number; outputTokens: number };
  conversationId?: number;
  streamed?: boolean;
}

/** N-06: a piece of streamed reply text. */
export interface ChatDeltaEvent {
  requestId: string;
  delta: string;
}

/** N-06: the final result of a request that streamed deltas (lets the bubble finish without awaiting). */
export interface ChatCompleteEvent {
  requestId: string;
  result: ChatSendResult;
}

/** N-06: drives the mascot's mouth while a reply streams in. level 0–1. */
export interface MascotSpeechEvent {
  active: boolean;
  level: number;
}

/** N-08 */
export interface HotkeyStatus {
  accelerator: string;
  enabled: boolean;
  registered: boolean;
  error: 'invalid' | 'in_use' | null;
}

/** N-14 */
export interface ContextState {
  hidden: boolean;
  reason: 'dnd_manual' | 'dnd_schedule' | 'fullscreen' | 'presentation' | 'focus_assist' | null;
  /** False off Windows or when the notification-state monitor could not run. */
  detectionAvailable: boolean;
}

/** N-08 / N-09: what the chat bubble should show when it opens. */
export interface BubbleOpenPayload {
  conversationId: number | null;
  providerId: ProviderId | null;
  /** Set when a quick action is streaming into the bubble. */
  quickAction: { action: QuickActionId; requestId: string; preview: string } | null;
}

export interface QuickActionResult {
  success: boolean;
  error?: string;
  conversationId?: number;
}

/** N-10 */
export interface ChatEncryptionResult {
  success: boolean;
  enabled: boolean;
  converted: number;
  unreadable: number;
  error?: string;
}

export interface GenieIPCBridge {
  // Settings
  getSettings: () => Promise<AppSettings>;
  updateSettings: (partial: Partial<AppSettings>) => Promise<AppSettings>;
  // Providers
  getProviderConfigs: () => Promise<Record<ProviderId, ProviderConnectionConfig>>;
  saveProviderConnection: (
    input: ProviderCredentialsInput
  ) => Promise<{ success: boolean; config: ProviderConnectionConfig; message: string }>;
  disconnectProvider: (providerId: ProviderId) => Promise<{ success: boolean }>;
  testProviderConnection: (
    providerId: ProviderId
  ) => Promise<{ success: boolean; latencyMs: number | null; message: string }>;
  syncAllProviders: () => Promise<DashboardSnapshot>;
  syncProvider: (providerId: ProviderId) => Promise<DashboardSnapshot>;
  getModelCatalog: () => Promise<ModelCatalog>;
  // Dashboard & Analytics
  getDashboardSnapshot: () => Promise<DashboardSnapshot>;
  logManualUsage: (input: ManualUsageEntryInput) => Promise<DashboardSnapshot>;
  exportReport: (format: 'json' | 'csv') => Promise<{ success: boolean; filePath?: string }>;
  exportWeeklyDigest: (format: 'html' | 'pdf') => Promise<{ success: boolean; filePath?: string; error?: string }>;
  clearUsageHistory: () => Promise<{ success: boolean }>;
  resetDatabase: () => Promise<{ success: boolean }>;
  // Notifications
  acknowledgeNotifications: () => Promise<void>;
  sendTestNotification: () => Promise<void>;
  // Quick AI Chat
  getChatHistory: (providerId: ProviderId) => Promise<ChatMessage[]>;
  sendChatMessage: (
    providerId: ProviderId,
    prompt: string,
    options?: ChatSendOptions
  ) => Promise<ChatSendResult>;
  clearChatHistory: (providerId: ProviderId) => Promise<void>;
  // N-07: conversations
  listConversations: (providerId: ProviderId) => Promise<ConversationSummary[]>;
  createConversation: (providerId: ProviderId) => Promise<ConversationSummary>;
  getConversationMessages: (conversationId: number) => Promise<ChatMessage[]>;
  renameConversation: (conversationId: number, title: string) => Promise<ConversationSummary | null>;
  deleteConversation: (conversationId: number) => Promise<{ success: boolean }>;
  searchConversations: (query: string, providerId?: ProviderId) => Promise<ConversationSearchHit[]>;
  exportConversationMarkdown: (
    conversationId: number
  ) => Promise<{ success: boolean; filePath?: string; error?: string }>;
  // N-10: encryption at rest
  setChatEncryption: (enabled: boolean) => Promise<ChatEncryptionResult>;
  // N-08 / N-09: hotkey, bubble and clipboard quick actions
  getHotkeyStatus: () => Promise<HotkeyStatus>;
  openChatBubble: () => Promise<void>;
  getBubbleState: () => Promise<BubbleOpenPayload | null>;
  closeChatBubble: () => Promise<void>;
  runQuickAction: (action: QuickActionId) => Promise<QuickActionResult>;
  // N-14
  getContextState: () => Promise<ContextState>;
  // N-16
  resetMascotPosition: () => Promise<void>;
  // Window & Mascot Controls
  openDashboard: (tab?: DashboardTab, section?: SettingsSection) => Promise<void>;
  closeDashboard: () => Promise<void>;
  minimizeDashboard: () => Promise<void>;
  openContextMenu: () => Promise<void>;
  setMascotIgnoreMouse: (ignore: boolean) => void;
  moveMascotBy: (deltaX: number, deltaY: number) => void;
  finishMascotDrag: () => Promise<{ x: number; y: number; displayId?: number }>;
  triggerMascotAnimation: (payload: MascotEventPayload) => Promise<void>;
  requestAppQuit: () => Promise<void>;
  openExternalUrl: (url: string) => Promise<void>;
  // Auto-Updater & What's New
  getUpdateState: () => Promise<UpdateState>;
  checkForUpdates: () => Promise<UpdateState>;
  downloadUpdate: () => Promise<UpdateState>;
  installUpdate: () => Promise<{ success: boolean }>;
  setUpdateChannel: (channel: UpdateChannel) => Promise<UpdateState>;
  dismissWhatsNew: () => Promise<UpdateState>;
  // Event listeners
  onSettingsUpdated: (cb: (settings: AppSettings) => void) => () => void;
  onDashboardUpdated: (cb: (snapshot: DashboardSnapshot) => void) => () => void;
  onDashboardTabChanged: (cb: (tab: DashboardTab) => void) => () => void;
  onMascotEvent: (cb: (event: MascotEventPayload) => void) => () => void;
  onUpdateStateChanged: (cb: (state: UpdateState) => void) => () => void;
  onChatDelta: (cb: (event: ChatDeltaEvent) => void) => () => void;
  onChatComplete: (cb: (event: ChatCompleteEvent) => void) => () => void;
  onMascotSpeech: (cb: (event: MascotSpeechEvent) => void) => () => void;
  onDashboardSection: (cb: (section: SettingsSection) => void) => () => void;
  onBubbleOpen: (cb: (payload: BubbleOpenPayload) => void) => () => void;
  onHotkeyStatus: (cb: (status: HotkeyStatus) => void) => () => void;
  onContextStateChanged: (cb: (state: ContextState) => void) => () => void;
}
