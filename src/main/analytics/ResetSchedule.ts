import type { ResetScheduleType } from '@shared/types';

export interface ActiveWindowInfo {
  windowStartIso: string;
  nextResetIso: string | null;
  scheduleLabel: string;
  windowKey: string; // Unique key per reset window for notification deduplication
}

/**
 * Computes midnight of the current day and next day in a specific IANA timezone
 * (e.g., America/Los_Angeles for Google Gemini AI Studio RPD resets), accounting for DST.
 */
function getZonedMidnightWindow(now: Date, timeZone: string): { start: Date; nextReset: Date } {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  const parts = formatter.formatToParts(now);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? '0');

  const h = get('hour') === 24 ? 0 : get('hour');
  const min = get('minute');
  const sec = get('second');

  // Elapsed milliseconds since zoned midnight today
  const elapsedTodayMs = ((h * 60 + min) * 60 + sec) * 1000 + now.getMilliseconds();
  const start = new Date(now.getTime() - elapsedTodayMs);

  // Next reset is midnight of next day in that timezone (check 23h/24h/25h for DST safety)
  let nextReset = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  const checkParts = formatter.formatToParts(nextReset);
  const checkHour = Number(checkParts.find((p) => p.type === 'hour')?.value ?? '0') % 24;
  if (checkHour === 1) {
    // Spring-forward DST (23h day)
    nextReset = new Date(start.getTime() + 23 * 60 * 60 * 1000);
  } else if (checkHour === 23) {
    // Fall-back DST (25h day)
    nextReset = new Date(start.getTime() + 25 * 60 * 60 * 1000);
  }

  return { start, nextReset };
}

/**
 * @param oldestUsageInWindowIso N-04: for `rolling_24h`, the timestamp of the oldest usage record
 *   inside the last 24 hours. The next "reset" is when that record leaves the window
 *   (oldest + 24h). Pass null when there is no usage in the window.
 */
export function computeResetWindow(
  scheduleType: ResetScheduleType,
  resetHour: number,
  providerResetAtIso: string | null,
  now: Date = new Date(),
  oldestUsageInWindowIso: string | null = null
): ActiveWindowInfo {
  const safeHour = Math.max(0, Math.min(23, Math.floor(resetHour || 0)));

  if (scheduleType === 'provider_header' && providerResetAtIso) {
    const resetMs = Date.parse(providerResetAtIso);
    if (!Number.isNaN(resetMs)) {
      const startMs = Math.min(now.getTime(), resetMs - 24 * 60 * 60 * 1000);
      return {
        windowStartIso: new Date(startMs).toISOString(),
        nextResetIso: new Date(resetMs).toISOString(),
        scheduleLabel: 'Provider API Reset Window',
        windowKey: `hdr_${new Date(resetMs).toISOString().slice(0, 13)}`,
      };
    }
  }

  if (scheduleType === 'rolling_24h') {
    // BUG-10 / N-04: no placeholder. Usage frees up when the oldest record in the window expires.
    const dayMs = 24 * 60 * 60 * 1000;
    const start = new Date(now.getTime() - dayMs);
    const oldestMs = oldestUsageInWindowIso ? Date.parse(oldestUsageInWindowIso) : Number.NaN;
    const hasUsage =
      !Number.isNaN(oldestMs) && oldestMs >= start.getTime() && oldestMs <= now.getTime();
    return {
      windowStartIso: start.toISOString(),
      nextResetIso: hasUsage ? new Date(oldestMs + dayMs).toISOString() : null,
      scheduleLabel: hasUsage
        ? 'Rolling 24-Hour Window (oldest usage expires next)'
        : 'Rolling 24-Hour Window (no usage in the last 24h)',
      windowKey: `roll_${now.toISOString().slice(0, 10)}`,
    };
  }

  if (scheduleType === 'daily_pacific') {
    const { start, nextReset } = getZonedMidnightWindow(now, 'America/Los_Angeles');
    return {
      windowStartIso: start.toISOString(),
      nextResetIso: nextReset.toISOString(),
      scheduleLabel: 'Daily Midnight Pacific Time (PT)',
      windowKey: `pt_${start.toISOString().slice(0, 10)}`,
    };
  }

  if (scheduleType === 'daily_utc') {
    const start = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0)
    );
    const nextReset = new Date(start.getTime() + 24 * 60 * 60 * 1000);
    return {
      windowStartIso: start.toISOString(),
      nextResetIso: nextReset.toISOString(),
      scheduleLabel: 'Daily 00:00 UTC',
      windowKey: `utc_${start.toISOString().slice(0, 10)}`,
    };
  }

  if (scheduleType === 'custom_hour') {
    const start = new Date(now);
    start.setHours(safeHour, 0, 0, 0);
    if (start.getTime() > now.getTime()) {
      start.setDate(start.getDate() - 1);
    }
    const nextReset = new Date(start);
    nextReset.setDate(nextReset.getDate() + 1);
    const padH = String(safeHour).padStart(2, '0');
    return {
      windowStartIso: start.toISOString(),
      nextResetIso: nextReset.toISOString(),
      scheduleLabel: `Daily at ${padH}:00 Local`,
      windowKey: `custom_${start.getFullYear()}-${start.getMonth() + 1}-${start.getDate()}_h${safeHour}`,
    };
  }

  // Default fallback (daily_local or provider_header when no header available yet)
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const nextReset = new Date(start);
  nextReset.setDate(nextReset.getDate() + 1);
  return {
    windowStartIso: start.toISOString(),
    nextResetIso: nextReset.toISOString(),
    scheduleLabel:
      scheduleType === 'provider_header'
        ? 'Awaiting Provider Reset Header (Local Day Window)'
        : 'Daily Midnight Local Time',
    windowKey: `local_${start.getFullYear()}-${start.getMonth() + 1}-${start.getDate()}`,
  };
}

export function formatLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatShortDayLabel(date: Date): string {
  return date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}
