import type { HotkeyStatus } from '@shared/types';
import { normalizeAccelerator } from '@shared/hotkey';
import { logger } from '@main/security/Logger';

/** Minimal slice of Electron's globalShortcut, injectable for tests. */
export interface GlobalShortcutLike {
  register(accelerator: string, callback: () => void): boolean;
  unregister(accelerator: string): void;
}

/**
 * N-08: owns the single global hotkey that toggles the compact chat bubble. Registration can fail
 * when another app already holds the combination; the status says so instead of failing silently.
 */
export class GlobalHotkeyManager {
  private registered: string | null = null;
  private status: HotkeyStatus;

  constructor(
    private shortcuts: GlobalShortcutLike,
    private onTrigger: () => void,
    private onStatus: (status: HotkeyStatus) => void = () => undefined
  ) {
    this.status = { accelerator: '', enabled: false, registered: false, error: null };
  }

  public getStatus(): HotkeyStatus {
    return { ...this.status };
  }

  public apply(enabled: boolean, rawAccelerator: string): HotkeyStatus {
    const accelerator = normalizeAccelerator(rawAccelerator);
    if (this.registered && (this.registered !== accelerator || !enabled)) {
      this.shortcuts.unregister(this.registered);
      this.registered = null;
    }

    if (!enabled) {
      this.status = { accelerator: accelerator ?? rawAccelerator, enabled: false, registered: false, error: null };
    } else if (!accelerator) {
      this.status = {
        accelerator: rawAccelerator,
        enabled: true,
        registered: false,
        error: 'invalid',
      };
    } else if (this.registered === accelerator) {
      this.status = { accelerator, enabled: true, registered: true, error: null };
    } else {
      let ok = false;
      try {
        ok = this.shortcuts.register(accelerator, () => this.onTrigger());
      } catch (err) {
        logger.warn('Hotkey', `Registering ${accelerator} threw`, err);
      }
      if (ok) this.registered = accelerator;
      else logger.warn('Hotkey', `${accelerator} is in use by another application`);
      this.status = { accelerator, enabled: true, registered: ok, error: ok ? null : 'in_use' };
    }
    this.onStatus(this.getStatus());
    return this.getStatus();
  }

  public dispose(): void {
    if (this.registered) this.shortcuts.unregister(this.registered);
    this.registered = null;
  }
}
