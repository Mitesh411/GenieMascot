import type {
  DashboardSnapshot,
  MascotEventPayload,
  NotificationRecord,
  ProviderId,
} from '@shared/types';
import type { DatabaseService } from '@main/database/DatabaseService';
import type { SettingsManager } from '@main/settings/SettingsManager';
import { computeResetWindow } from '@main/analytics/ResetSchedule';
import { translate, type MessageKey, type TranslateVars } from '@shared/i18n';

export interface NotificationTransport {
  showNativeToast(title: string, body: string): void;
  notifyMascot(event: MascotEventPayload): void;
}

const PROVIDER_SHORT_NAME: Record<ProviderId, string> = {
  claude: 'Claude',
  gemini: 'Gemini',
  codex: 'Codex',
};

export class NotificationManager {
  private lastWindowKeys = new Map<ProviderId, string>();
  private lastWeeklyReportIsoWeek: string | null = null;

  constructor(
    private db: DatabaseService,
    private settings: SettingsManager,
    private transport: NotificationTransport
  ) {}

  /** N-12: notification text follows the UI language. */
  private tr(key: MessageKey, vars?: TranslateVars): string {
    return translate(this.settings.get().language ?? 'en', key, vars);
  }

  public evaluateSnapshot(snapshot: DashboardSnapshot, now: Date = new Date()): NotificationRecord[] {
    const prefs = this.settings.get().notifications;
    if (!prefs.enabled) return [];

    const emitted: NotificationRecord[] = [];
    const providerIds: ProviderId[] = ['claude', 'gemini', 'codex'];

    for (const id of providerIds) {
      const p = snapshot.providers[id];
      const row = this.db.getProviderRow(id);
      const name = PROVIDER_SHORT_NAME[id];

      // 1. Check quota window renewal transition
      const activeWin = computeResetWindow(
        row.resetScheduleType,
        row.resetHour,
        p.daily.nextResetAt,
        now
      );
      const prevKey = this.lastWindowKeys.get(id);
      if (prevKey && prevKey !== activeWin.windowKey && row.status === 'connected') {
        if (prefs.notifyQuotaRenewal) {
          const dedupeKey = `renew_${id}_${activeWin.windowKey}`;
          const rec = this.emitOnce(
            dedupeKey,
            {
              providerId: id,
              category: 'quota_renewed',
              threshold: null,
              title: this.tr('notify.renewed.title', { name }),
              message: this.tr('notify.renewed.body', { name }),
              sentAt: now.toISOString(),
            },
            'celebrate',
            'celebrate'
          );
          if (rec) emitted.push(rec);
        }
      }
      this.lastWindowKeys.set(id, activeWin.windowKey);

      // 2. Connection / Auth expiration / Service unavailable alerts
      if (prefs.notifyConnectionIssues) {
        if (p.status === 'expired') {
          const dedupeKey = `expired_${id}_${now.toISOString().slice(0, 13)}`;
          const rec = this.emitOnce(
            dedupeKey,
            {
              providerId: id,
              category: 'auth_expired',
              threshold: null,
              title: this.tr('notify.authExpired.title', { name }),
              message: this.tr('notify.authExpired.body', { name }),
              sentAt: now.toISOString(),
            },
            'notify',
            'notify'
          );
          if (rec) emitted.push(rec);
        } else if (p.status === 'error') {
          const dedupeKey = `err_${id}_${now.toISOString().slice(0, 13)}`;
          const rec = this.emitOnce(
            dedupeKey,
            {
              providerId: id,
              category: 'connection_error',
              threshold: null,
              title: this.tr('notify.connectionIssue.title', { name }),
              message: this.tr('notify.connectionIssue.body', {
                name,
                detail: p.lastError ? ` ${p.lastError}` : '',
              }),
              sentAt: now.toISOString(),
            },
            'notify',
            'notify'
          );
          if (rec) emitted.push(rec);
        }
      }

      // 3. Daily usage threshold alerts (50%, 75%, 90%, 100% or custom)
      if (p.daily.percentage !== null && p.daily.provenance !== 'unavailable') {
        const crossed = [...prefs.dailyThresholds]
          .sort((a, b) => b - a)
          .find((t) => (p.daily.percentage ?? 0) >= t);

        if (crossed !== undefined) {
          const dedupeKey = `daily_${id}_${crossed}_${activeWin.windowKey}`;
          const emoji = crossed >= 100 ? '🚨' : crossed >= 90 ? '⚠️' : '✨';
          const rec = this.emitOnce(
            dedupeKey,
            {
              providerId: id,
              category: 'daily_threshold',
              threshold: crossed,
              title: this.tr('notify.daily.title', { name }),
              message: this.tr('notify.daily.body', { emoji, name, percent: crossed }),
              sentAt: now.toISOString(),
            },
            'notify',
            'notify'
          );
          if (rec) emitted.push(rec);
        }
      }

      // 4. Weekly usage threshold alerts
      if (p.weekly.percentage !== null && p.weekly.provenance !== 'unavailable') {
        const weekKey = this.getIsoWeekKey(now);
        const crossedWeekly = [...prefs.weeklyThresholds]
          .sort((a, b) => b - a)
          .find((t) => (p.weekly.percentage ?? 0) >= t);

        if (crossedWeekly !== undefined) {
          const dedupeKey = `weekly_${id}_${crossedWeekly}_${weekKey}`;
          const rec = this.emitOnce(
            dedupeKey,
            {
              providerId: id,
              category: 'weekly_threshold',
              threshold: crossedWeekly,
              title: this.tr('notify.weekly.title', { name }),
              message: this.tr('notify.weekly.body', { name, percent: crossedWeekly }),
              sentAt: now.toISOString(),
            },
            'notify',
            'notify'
          );
          if (rec) emitted.push(rec);
        }
      }
    }

    // 5. N-03: monthly budget alerts (USD estimate and tokens), once per threshold per month
    const budgetThresholds = prefs.budgetThresholds ?? [];
    if (snapshot.monthly && budgetThresholds.length > 0) {
      for (const id of providerIds) {
        const m = snapshot.monthly.providers[id];
        const name = PROVIDER_SHORT_NAME[id];
        const checks: Array<{ kind: 'usd' | 'tokens'; pct: number | null; key: MessageKey }> = [
          { kind: 'usd', pct: m.usdPercentage, key: 'notify.budget.usd' },
          { kind: 'tokens', pct: m.tokensPercentage, key: 'notify.budget.tokens' },
        ];
        for (const check of checks) {
          if (check.pct === null) continue;
          const crossed = [...budgetThresholds]
            .sort((a, b) => b - a)
            .find((t) => (check.pct ?? 0) >= t);
          if (crossed === undefined) continue;
          const emoji = crossed >= 100 ? '🚨' : crossed >= 90 ? '⚠️' : '💰';
          const capNote =
            crossed >= 100 && snapshot.monthly.providers[id].capReached &&
            this.settings.get().budgets[id]?.blockQuickChatWhenExceeded
              ? this.tr('notify.budget.capNote')
              : '';
          const rec = this.emitOnce(
            `budget_${id}_${check.kind}_${crossed}_${snapshot.monthly.monthKey}`,
            {
              providerId: id,
              category: 'budget_threshold',
              threshold: crossed,
              title: this.tr('notify.budget.title', { name }),
              message: this.tr(check.key, { emoji, name, percent: crossed, capNote }),
              sentAt: now.toISOString(),
            },
            'notify',
            'notify'
          );
          if (rec) emitted.push(rec);
        }
      }
    }

    // 6. Weekly report ready notification (Mondays or when weekly data exists once per ISO week)
    if (
      prefs.notifyWeeklyReport &&
      snapshot.weeklyReport.totalRequests > 0 &&
      now.getDay() === 1
    ) {
      const weekKey = this.getIsoWeekKey(now);
      if (this.lastWeeklyReportIsoWeek !== weekKey) {
        this.lastWeeklyReportIsoWeek = weekKey;
        const rec = this.emitOnce(
          `weekly_report_${weekKey}`,
          {
            providerId: 'system',
            category: 'weekly_report',
            threshold: null,
            title: this.tr('notify.weeklyReport.title'),
            message: this.tr('notify.weeklyReport.body'),
            sentAt: now.toISOString(),
          },
          'celebrate',
          'celebrate'
        );
        if (rec) emitted.push(rec);
      }
    }

    return emitted;
  }

  public sendTestNotification(): NotificationRecord {
    const now = new Date().toISOString();
    const record = this.db.insertNotification({
      providerId: 'system',
      category: 'weekly_report',
      threshold: null,
      title: this.tr('notify.test.title'),
      message: this.tr('notify.test.body'),
      sentAt: now,
    });
    this.deliver(record.title, record.message, 'celebrate', 'celebrate');
    return record;
  }

  private emitOnce(
    dedupeKey: string,
    payload: Omit<NotificationRecord, 'id' | 'acknowledged'>,
    animation: MascotEventPayload['animation'],
    sound: MascotEventPayload['sound']
  ): NotificationRecord | null {
    if (this.db.hasNotificationWithDedupeKey(dedupeKey)) {
      return null;
    }
    const record = this.db.insertNotification({ ...payload, dedupeKey });
    this.deliver(record.title, record.message, animation, sound);
    return record;
  }

  private deliver(
    title: string,
    body: string,
    animation: MascotEventPayload['animation'],
    sound: MascotEventPayload['sound']
  ): void {
    const prefs = this.settings.get().notifications;
    if (prefs.showWindowsToast) {
      this.transport.showNativeToast(title, body);
    }
    if (prefs.showGenieBubble) {
      this.transport.notifyMascot({
        animation,
        bubbleText: body,
        bubbleDurationMs: 6000,
        sound,
      });
    }
  }

  private getIsoWeekKey(date: Date): string {
    const tmp = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
    const dayNum = tmp.getUTCDay() || 7;
    tmp.setUTCDate(tmp.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil(((tmp.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
    return `${tmp.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
  }
}
