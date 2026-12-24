import { spawn, type ChildProcessWithoutNullStreams } from 'child_process';
import type { ContextAwarenessPreferences } from '@shared/types';
import { logger } from '@main/security/Logger';

/**
 * N-14: context-aware Genie.
 *
 * Windows exposes the shell's "user notification state" through SHQueryUserNotificationState
 * (shell32). It is the same signal Windows itself uses to hold back toasts:
 *   1 QUNS_NOT_PRESENT            screen saver / locked / fast user switching
 *   2 QUNS_BUSY                   a full-screen app (not D3D) is in the foreground
 *   3 QUNS_RUNNING_D3D_FULL_SCREEN a full-screen Direct3D app (games)
 *   4 QUNS_PRESENTATION_MODE      presentation settings turned on
 *   5 QUNS_ACCEPTS_NOTIFICATIONS  normal
 *   6 QUNS_QUIET_TIME             first-hour quiet time after sign-in / new install
 *   7 QUNS_APP                    a Windows Store app is running full-screen
 *
 * Limitation, stated honestly in the UI: Focus Assist ("Do not disturb") has no documented public
 * API. Its rules often surface through this same state (busy / presentation / quiet time), but a
 * manually-switched Focus Assist is not always visible here. The manual "Do not disturb" switch and
 * schedule in Settings are always reliable.
 */

export type NotificationStateKind =
  | 'normal'
  | 'not_present'
  | 'fullscreen'
  | 'presentation'
  | 'quiet_time'
  | 'unknown';

export function parseNotificationState(code: number | null | undefined): NotificationStateKind {
  switch (code) {
    case 1:
      return 'not_present';
    case 2:
    case 3:
    case 7:
      return 'fullscreen';
    case 4:
      return 'presentation';
    case 5:
      return 'normal';
    case 6:
      return 'quiet_time';
    default:
      return 'unknown';
  }
}

function minutesOf(hhmm: string): number | null {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/**
 * True when `now` (local time) falls inside the DND schedule. Windows that cross midnight belong
 * to the day they start on: Fri 22:00–07:00 covers Saturday 03:00 when Friday is selected.
 * Equal start and end means "all day".
 */
export function isWithinDndSchedule(prefs: ContextAwarenessPreferences, now: Date): boolean {
  if (!prefs.dndScheduleEnabled || prefs.dndDays.length === 0) return false;
  const start = minutesOf(prefs.dndStart);
  const end = minutesOf(prefs.dndEnd);
  if (start === null || end === null) return false;
  const day = now.getDay();
  const mins = now.getHours() * 60 + now.getMinutes();

  if (start === end) return prefs.dndDays.includes(day);
  if (start < end) return prefs.dndDays.includes(day) && mins >= start && mins < end;
  // Overnight window
  if (mins >= start) return prefs.dndDays.includes(day);
  if (mins < end) return prefs.dndDays.includes((day + 6) % 7);
  return false;
}

export type GenieHideReason = 'dnd_manual' | 'dnd_schedule' | 'fullscreen' | 'presentation' | 'focus_assist';

export interface GenieVisibilityDecision {
  /** Hide the mascot window (the user's own "Minimize Genie" setting is untouched). */
  hidden: boolean;
  /** Suppress toasts and speech bubbles (notifications are still recorded). */
  quiet: boolean;
  reason: GenieHideReason | null;
}

export function decideGenieVisibility(
  prefs: ContextAwarenessPreferences,
  state: NotificationStateKind,
  now: Date
): GenieVisibilityDecision {
  if (prefs.dndManual) return { hidden: true, quiet: true, reason: 'dnd_manual' };
  if (isWithinDndSchedule(prefs, now)) return { hidden: true, quiet: true, reason: 'dnd_schedule' };
  if (prefs.hideInFullscreen && state === 'fullscreen') {
    return { hidden: true, quiet: true, reason: 'fullscreen' };
  }
  if (prefs.hideInFullscreen && state === 'presentation') {
    return { hidden: true, quiet: true, reason: 'presentation' };
  }
  if (prefs.respectFocusAssist && state === 'quiet_time') {
    return { hidden: true, quiet: true, reason: 'focus_assist' };
  }
  return { hidden: false, quiet: false, reason: null };
}

/**
 * PowerShell helper that prints the notification state every few seconds. It P/Invokes
 * shell32!SHQueryUserNotificationState, a read-only query, and exits on its own when the parent
 * process is gone. No network, no files, no elevated rights.
 */
export function buildMonitorScript(parentPid: number, intervalMs: number): string {
  const pid = Math.trunc(parentPid);
  const interval = Math.max(1000, Math.trunc(intervalMs));
  return [
    "$ErrorActionPreference = 'Stop'",
    'Add-Type -Namespace GenieMascot -Name Shell -MemberDefinition \'[DllImport("shell32.dll")] public static extern int SHQueryUserNotificationState(out int state);\'',
    `$parentPid = ${pid}`,
    'while ($true) {',
    '  if (-not (Get-Process -Id $parentPid -ErrorAction SilentlyContinue)) { exit 0 }',
    '  $s = 0',
    '  $hr = [GenieMascot.Shell]::SHQueryUserNotificationState([ref]$s)',
    '  if ($hr -eq 0) { [Console]::Out.WriteLine($s) } else { [Console]::Out.WriteLine(-1) }',
    '  [Console]::Out.Flush()',
    `  Start-Sleep -Milliseconds ${interval}`,
    '}',
  ].join('\n');
}

export interface NotificationStateMonitorOptions {
  intervalMs?: number;
  platform?: NodeJS.Platform;
  spawnImpl?: typeof spawn;
  onState: (state: NotificationStateKind) => void;
}

/** Long-running, Windows-only monitor with restart backoff. Elsewhere it reports 'unknown' once. */
export class NotificationStateMonitor {
  private child: ChildProcessWithoutNullStreams | null = null;
  private stopped = true;
  private restartTimer: NodeJS.Timeout | null = null;
  private failures = 0;
  private last: NotificationStateKind = 'unknown';
  private buffer = '';

  constructor(private options: NotificationStateMonitorOptions) {}

  public get available(): boolean {
    return (this.options.platform ?? process.platform) === 'win32';
  }

  public get current(): NotificationStateKind {
    return this.last;
  }

  public start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    if (!this.available) {
      this.options.onState('unknown');
      return;
    }
    this.launch();
  }

  public stop(): void {
    this.stopped = true;
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.restartTimer = null;
    if (this.child) {
      this.child.removeAllListeners();
      this.child.kill();
      this.child = null;
    }
  }

  private launch(): void {
    const script = buildMonitorScript(process.pid, this.options.intervalMs ?? 3000);
    const encoded = Buffer.from(script, 'utf16le').toString('base64');
    const spawnFn = this.options.spawnImpl ?? spawn;
    try {
      const child = spawnFn(
        'powershell.exe',
        ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
        { windowsHide: true, stdio: 'pipe' }
      ) as ChildProcessWithoutNullStreams;
      this.child = child;
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk: string) => this.handleOutput(chunk));
      child.stderr.on('data', () => {
        /* ignored: failures surface as exit */
      });
      child.on('error', (err) => {
        logger.warn('Context', 'Notification-state monitor failed to start', err);
        this.scheduleRestart();
      });
      child.on('exit', (code) => {
        this.child = null;
        if (!this.stopped) {
          logger.warn('Context', `Notification-state monitor exited (code ${String(code)}); restarting`);
          this.scheduleRestart();
        }
      });
    } catch (err) {
      logger.warn('Context', 'Notification-state monitor could not be spawned', err);
      this.scheduleRestart();
    }
  }

  private handleOutput(chunk: string): void {
    this.buffer += chunk;
    const lines = this.buffer.split(/\r?\n/);
    this.buffer = lines.pop() ?? '';
    for (const line of lines) {
      const code = Number.parseInt(line.trim(), 10);
      if (!Number.isFinite(code)) continue;
      this.failures = 0;
      const state = parseNotificationState(code);
      if (state !== this.last) {
        this.last = state;
        this.options.onState(state);
      }
    }
  }

  private scheduleRestart(): void {
    if (this.stopped || this.restartTimer) return;
    this.failures += 1;
    if (this.failures > 6) {
      logger.warn('Context', 'Notification-state monitor disabled after repeated failures');
      this.last = 'unknown';
      this.options.onState('unknown');
      return;
    }
    const delay = Math.min(60_000, 2000 * 2 ** (this.failures - 1));
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      if (!this.stopped) this.launch();
    }, delay);
  }
}
