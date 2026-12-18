import type { AppSettings } from '@shared/types';
import { partialAppSettingsSchema } from '@shared/schemas';
import type { DatabaseService } from '@main/database/DatabaseService';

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
};

const SETTINGS_KEY = 'user_app_settings_v1';

export class SettingsManager {
  private current: AppSettings;

  constructor(private db: DatabaseService) {
    this.current = this.loadFromDb();
  }

  private loadFromDb(): AppSettings {
    const saved = this.db.getSetting<Partial<AppSettings>>(SETTINGS_KEY);
    return this.mergeSettings(DEFAULT_SETTINGS, saved ?? {});
  }

  /**
   * Re-reads persisted settings in place (e.g. after `database:reset`), keeping this
   * instance's identity so WindowManager / NotificationManager / MenuAndTray never
   * hold a stale reference.
   */
  public reload(): AppSettings {
    this.current = this.loadFromDb();
    return this.get();
  }

  private mergeSettings(base: AppSettings, partial: Partial<AppSettings>): AppSettings {
    return {
      ...base,
      ...partial,
      notifications: {
        ...base.notifications,
        ...(partial.notifications ?? {}),
      },
    };
  }

  public get(): AppSettings {
    return {
      ...this.current,
      notifications: { ...this.current.notifications },
    };
  }

  public update(partial: Partial<AppSettings>): AppSettings {
    const parsed = partialAppSettingsSchema.parse(partial);
    const merged = this.mergeSettings(this.current, parsed as Partial<AppSettings>);
    // Deduplicate & sort thresholds cleanly
    merged.notifications.dailyThresholds = Array.from(
      new Set(merged.notifications.dailyThresholds)
    ).sort((a, b) => a - b);
    merged.notifications.weeklyThresholds = Array.from(
      new Set(merged.notifications.weeklyThresholds)
    ).sort((a, b) => a - b);

    this.current = merged;
    this.db.setSetting(SETTINGS_KEY, this.current);
    return this.get();
  }
}
