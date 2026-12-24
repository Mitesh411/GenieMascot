import type { AppSettings, ProviderBudget, ProviderId } from '@shared/types';
import { DEFAULT_SETTINGS } from '@shared/defaults';
import { partialAppSettingsSchema } from '@shared/schemas';
import type { DatabaseService } from '@main/database/DatabaseService';

export { DEFAULT_SETTINGS };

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
    const budgets = {} as Record<ProviderId, ProviderBudget>;
    for (const id of ['claude', 'gemini', 'codex'] as ProviderId[]) {
      budgets[id] = { ...base.budgets[id], ...(partial.budgets?.[id] ?? {}) };
    }
    return {
      ...base,
      ...partial,
      notifications: {
        ...base.notifications,
        ...(partial.notifications ?? {}),
      },
      budgets,
      contextAwareness: {
        ...base.contextAwareness,
        ...(partial.contextAwareness ?? {}),
      },
      seenProvenanceExplainers: Array.from(
        new Set(partial.seenProvenanceExplainers ?? base.seenProvenanceExplainers)
      ),
    };
  }

  public get(): AppSettings {
    return {
      ...this.current,
      notifications: { ...this.current.notifications },
      budgets: {
        claude: { ...this.current.budgets.claude },
        gemini: { ...this.current.budgets.gemini },
        codex: { ...this.current.budgets.codex },
      },
      seenProvenanceExplainers: [...this.current.seenProvenanceExplainers],
      contextAwareness: {
        ...this.current.contextAwareness,
        dndDays: [...this.current.contextAwareness.dndDays],
      },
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
    merged.notifications.budgetThresholds = Array.from(
      new Set(merged.notifications.budgetThresholds)
    ).sort((a, b) => a - b);
    merged.contextAwareness.dndDays = Array.from(new Set(merged.contextAwareness.dndDays)).sort((a, b) => a - b);

    this.current = merged;
    this.db.setSetting(SETTINGS_KEY, this.current);
    return this.get();
  }
}
