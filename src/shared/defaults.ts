import type { AppSettings, ContextAwarenessPreferences, ProviderBudget, ProviderId } from './types';
import { DEFAULT_GLOBAL_HOTKEY } from './hotkey';

export const DEFAULT_PROVIDER_BUDGET: ProviderBudget = {
  monthlyUsd: null,
  monthlyTokens: null,
  blockQuickChatWhenExceeded: false,
};

export const DEFAULT_BUDGETS: Record<ProviderId, ProviderBudget> = {
  claude: { ...DEFAULT_PROVIDER_BUDGET },
  gemini: { ...DEFAULT_PROVIDER_BUDGET },
  codex: { ...DEFAULT_PROVIDER_BUDGET },
};

export const DEFAULT_CONTEXT_AWARENESS: ContextAwarenessPreferences = {
  hideInFullscreen: true,
  respectFocusAssist: true,
  dndManual: false,
  dndScheduleEnabled: false,
  dndStart: '22:00',
  dndEnd: '07:00',
  dndDays: [0, 1, 2, 3, 4, 5, 6],
};

/** N-10: retention choices offered in Settings (null = keep forever). */
export const RETENTION_CHOICES: Array<number | null> = [30, 90, 365, null];

/** Single source of default settings for the main process and both renderers. */
export const DEFAULT_SETTINGS: AppSettings = {
  genieSize: 'medium',
  geniePosition: null,
  genieAppearance: 'celestial_sapphire',
  animationSpeed: 1.0,
  animationsPaused: false,
  soundEffects: true,
  theme: 'dark',
  launchAtStartup: false,
  alwaysOnTop: true,
  transparency: 1.0,
  language: 'en',
  refreshIntervalMinutes: 15,
  notifications: {
    enabled: true,
    dailyThresholds: [50, 75, 90, 100],
    weeklyThresholds: [75, 90],
    budgetThresholds: [75, 90, 100],
    notifyQuotaRenewal: true,
    notifyConnectionIssues: true,
    notifyWeeklyReport: true,
    showGenieBubble: true,
    showWindowsToast: true,
  },
  mascotMinimized: false,
  updateChannel: 'stable',
  autoCheckUpdates: true,
  lastSeenVersion: null,
  onboardingCompleted: false,
  seenProvenanceExplainers: [],
  budgets: DEFAULT_BUDGETS,
  chatEncryptionEnabled: false,
  historyRetentionDays: null,
  globalHotkeyEnabled: true,
  globalHotkey: DEFAULT_GLOBAL_HOTKEY,
  quickActionProvider: 'auto',
  contextAwareness: DEFAULT_CONTEXT_AWARENESS,
  reduceMotion: 'system',
};
