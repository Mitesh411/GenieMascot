import type { AppSettings, ProviderBudget, ProviderId } from './types';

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
};
