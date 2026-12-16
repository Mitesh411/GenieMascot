/**
 * Deterministic click classifier that cleanly distinguishes single clicks,
 * double clicks, and rapid duplicate clicks (e.g. triple/quad clicks) so
 * single-click actions never double-fire on a double click.
 */
export class ClickClassifier {
  private pendingTimer: ReturnType<typeof setTimeout> | null = null;
  private lastDoubleAt = 0;

  constructor(
    private doubleClickWindowMs = 240,
    private cooldownAfterDoubleMs = 320
  ) {}

  public handleClick(onSingle: () => void, onDouble: () => void, nowMs = Date.now()): void {
    // Ignore trailing rapid clicks immediately following a double click
    if (nowMs - this.lastDoubleAt < this.cooldownAfterDoubleMs) {
      return;
    }

    if (this.pendingTimer !== null) {
      clearTimeout(this.pendingTimer);
      this.pendingTimer = null;
      this.lastDoubleAt = nowMs;
      onDouble();
      return;
    }

    this.pendingTimer = setTimeout(() => {
      this.pendingTimer = null;
      onSingle();
    }, this.doubleClickWindowMs);
  }

  public cancel(): void {
    if (this.pendingTimer !== null) {
      clearTimeout(this.pendingTimer);
      this.pendingTimer = null;
    }
  }
}
