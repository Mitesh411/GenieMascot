export interface PollingControllerOptions {
  intervalMs: number;
  resumeDelayMs?: number;
  onPoll: () => Promise<void> | void;
  onClockJump?: (driftMs: number) => void;
  nowFn?: () => number;
}

/**
 * Manages intelligent background polling with safe PC sleep/resume pause-and-resume
 * semantics and system clock change detection.
 */
export class PollingController {
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private resumeTimer: ReturnType<typeof setTimeout> | null = null;
  private clockTimer: ReturnType<typeof setInterval> | null = null;
  private suspended = false;
  private intervalMs: number;
  private resumeDelayMs: number;
  private lastTickAt: number;
  private nowFn: () => number;

  constructor(private options: PollingControllerOptions) {
    this.intervalMs = Math.max(1000, options.intervalMs);
    this.resumeDelayMs = options.resumeDelayMs ?? 3000;
    this.nowFn = options.nowFn ?? (() => Date.now());
    this.lastTickAt = this.nowFn();
  }

  public isSuspended(): boolean {
    return this.suspended;
  }

  public isRunning(): boolean {
    return this.pollTimer !== null;
  }

  public start(): void {
    this.stop();
    if (!this.suspended) {
      this.pollTimer = setInterval(() => {
        if (!this.suspended) {
          void this.options.onPoll();
        }
      }, this.intervalMs);
    }

    this.lastTickAt = this.nowFn();
    this.clockTimer = setInterval(() => {
      this.checkClockJump(15_000);
    }, 15_000);
  }

  public updateInterval(intervalMs: number): void {
    this.intervalMs = Math.max(1000, intervalMs);
    if (this.pollTimer || this.clockTimer) {
      this.start();
    }
  }

  /**
   * Called on OS powerMonitor 'suspend' (PC goes to sleep).
   * Pauses polling cleanly so timers don't misfire against offline interfaces.
   */
  public handleSuspend(): void {
    this.suspended = true;
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.resumeTimer) {
      clearTimeout(this.resumeTimer);
      this.resumeTimer = null;
    }
  }

  /**
   * Called on OS powerMonitor 'resume' (PC wakes from sleep).
   * Waits resumeDelayMs for Wi-Fi/NIC to reconnect, then safely resumes polling and recalculates clocks.
   */
  public handleResume(): void {
    if (!this.suspended) return;
    this.suspended = false;
    this.lastTickAt = this.nowFn();

    if (this.resumeTimer) clearTimeout(this.resumeTimer);
    this.resumeTimer = setTimeout(() => {
      this.resumeTimer = null;
      if (this.suspended) return;
      this.options.onClockJump?.(0);
      void this.options.onPoll();
      this.start();
    }, this.resumeDelayMs);
  }

  /**
   * Detects system clock jumps (manual time change, DST shift, NTP jump)
   * when elapsed wall-clock delta diverges from expected interval by > 60s.
   */
  public checkClockJump(expectedDeltaMs: number): boolean {
    const now = this.nowFn();
    const drift = Math.abs(now - this.lastTickAt - expectedDeltaMs);
    this.lastTickAt = now;
    if (!this.suspended && drift > 60_000) {
      this.options.onClockJump?.(drift);
      return true;
    }
    return false;
  }

  public stop(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.resumeTimer) {
      clearTimeout(this.resumeTimer);
      this.resumeTimer = null;
    }
    if (this.clockTimer) {
      clearInterval(this.clockTimer);
      this.clockTimer = null;
    }
  }
}
