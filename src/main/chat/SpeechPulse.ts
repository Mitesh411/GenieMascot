import type { MascotSpeechEvent } from '@shared/types';

/**
 * N-06: turns streamed text into a throttled "mouth level" for the mascot so the Genie appears to
 * speak in sync with tokens. At most one event per `intervalMs`; level 0–1 grows with the amount
 * of text that arrived in that window.
 */
export class SpeechPulse {
  private chars = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private active = false;
  private idleTicks = 0;

  constructor(
    private emit: (event: MascotSpeechEvent) => void,
    private intervalMs = 120,
    private charsForFullLevel = 24
  ) {}

  public push(text: string): void {
    this.chars += text.length;
    if (!this.active) {
      this.active = true;
      this.idleTicks = 0;
      this.tick();
      this.timer = setInterval(() => this.tick(), this.intervalMs);
    }
  }

  private tick(): void {
    if (this.chars === 0) {
      this.idleTicks += 1;
      // Close the mouth between bursts; keep "speaking" until end() is called.
      this.emit({ active: true, level: 0 });
      return;
    }
    this.idleTicks = 0;
    const level = Math.min(1, Math.max(0.2, this.chars / this.charsForFullLevel));
    this.chars = 0;
    this.emit({ active: true, level: Math.round(level * 100) / 100 });
  }

  public end(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.active) this.emit({ active: false, level: 0 });
    this.active = false;
    this.chars = 0;
  }
}
