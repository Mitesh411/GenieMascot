import type { MascotEventPayload, UpdateChannel, UpdateState } from '@shared/types';
import { getBuiltInReleaseNotes, normalizeReleaseNotes, type RawReleaseNoteEntry } from '@shared/releaseNotes';
import type { DatabaseService } from '@main/database/DatabaseService';
import type { SettingsManager } from '@main/settings/SettingsManager';
import { logger } from '@main/security/Logger';

const PENDING_NOTES_KEY = 'updater_pending_release_notes_v1';
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 hours

export interface UpdaterUpdateInfo {
  version: string;
  releaseName?: string | null;
  releaseDate?: string | null;
  releaseNotes?: string | Array<RawReleaseNoteEntry> | null;
}

export interface UpdaterProgressInfo {
  percent: number;
}

/**
 * Minimal subset of `electron-updater`'s AppUpdater used by AutoUpdateManager.
 * Injectable so unit tests can exercise every state transition deterministically.
 */
export interface AutoUpdaterLike {
  channel?: string | null;
  allowPrerelease: boolean;
  allowDowngrade: boolean;
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  on(event: 'checking-for-update', listener: () => void): unknown;
  on(event: 'update-available', listener: (info: UpdaterUpdateInfo) => void): unknown;
  on(event: 'update-not-available', listener: (info: UpdaterUpdateInfo) => void): unknown;
  on(event: 'download-progress', listener: (progress: UpdaterProgressInfo) => void): unknown;
  on(event: 'update-downloaded', listener: (info: UpdaterUpdateInfo) => void): unknown;
  on(event: 'error', listener: (error: Error) => void): unknown;
  checkForUpdates(): Promise<unknown>;
  downloadUpdate(): Promise<unknown>;
  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void;
}

export interface AutoUpdateManagerOptions {
  currentVersion: string;
  isPackaged: boolean;
  isPortable?: boolean;
  updater?: AutoUpdaterLike | null;
  onStateChange?: (state: UpdateState) => void;
  onMascotEvent?: (event: MascotEventPayload) => void;
  onBeforeInstall?: () => void;
}

interface StoredPendingNotes {
  version: string;
  notes: string[];
}

export class AutoUpdateManager {
  private state: UpdateState;
  private updater: AutoUpdaterLike | null;
  private checkTimer: ReturnType<typeof setInterval> | null = null;
  private readonly supported: boolean;

  constructor(
    private db: DatabaseService,
    private settings: SettingsManager,
    private options: AutoUpdateManagerOptions
  ) {
    this.supported = options.isPackaged && !options.isPortable && Boolean(options.updater);
    this.updater = this.supported ? (options.updater ?? null) : null;

    const currentSettings = this.settings.get();
    const savedNotes = this.db.getSetting<StoredPendingNotes>(PENDING_NOTES_KEY);
    const whatsNewNotes =
      savedNotes && savedNotes.version === options.currentVersion && savedNotes.notes.length > 0
        ? savedNotes.notes
        : getBuiltInReleaseNotes(options.currentVersion);

    // Show "What's new" when the user upgraded from an earlier version (or first launch on this build)
    const whatsNewPending = currentSettings.lastSeenVersion !== options.currentVersion;

    this.state = {
      currentVersion: options.currentVersion,
      channel: currentSettings.updateChannel,
      status: this.supported ? 'idle' : 'unsupported',
      availableVersion: null,
      releaseName: null,
      releaseDate: null,
      releaseNotes: [],
      downloadPercent: null,
      lastCheckedAt: null,
      error: null,
      signedFeedVerified: true,
      whatsNewPending,
      whatsNewVersion: options.currentVersion,
      whatsNewNotes,
    };

    if (this.updater) {
      this.configureUpdater(currentSettings.updateChannel);
      this.attachEvents(this.updater);
    }
  }

  private configureUpdater(channel: UpdateChannel): void {
    if (!this.updater) return;
    this.updater.channel = channel === 'beta' ? 'beta' : 'latest';
    this.updater.allowPrerelease = channel === 'beta';
    this.updater.allowDowngrade = channel === 'beta';
    this.updater.autoDownload = false;
    this.updater.autoInstallOnAppQuit = true;
  }

  private attachEvents(updater: AutoUpdaterLike): void {
    updater.on('checking-for-update', () => {
      this.patchState({
        status: 'checking',
        error: null,
        downloadPercent: null,
      });
    });

    updater.on('update-available', (info) => {
      const notes = normalizeReleaseNotes(info.releaseNotes);
      this.patchState({
        status: 'available',
        availableVersion: info.version,
        releaseName: info.releaseName ?? `AI Genie Mascot v${info.version}`,
        releaseDate: info.releaseDate ?? null,
        releaseNotes: notes.length > 0 ? notes : getBuiltInReleaseNotes(info.version),
        downloadPercent: null,
        lastCheckedAt: new Date().toISOString(),
        error: null,
      });
      this.options.onMascotEvent?.({
        animation: 'magic_wand',
        bubbleText: `✨ Update v${info.version} is available! Open Dashboard to review.`,
        bubbleDurationMs: 5000,
        sound: 'chime',
      });
    });

    updater.on('update-not-available', () => {
      this.patchState({
        status: 'not_available',
        availableVersion: null,
        releaseName: null,
        releaseDate: null,
        releaseNotes: [],
        downloadPercent: null,
        lastCheckedAt: new Date().toISOString(),
        error: null,
      });
    });

    updater.on('download-progress', (progress) => {
      const pct = Number.isFinite(progress.percent)
        ? Math.max(0, Math.min(100, Math.round(progress.percent)))
        : 0;
      this.patchState({
        status: 'downloading',
        downloadPercent: pct,
        error: null,
      });
    });

    updater.on('update-downloaded', (info) => {
      const notes = normalizeReleaseNotes(info.releaseNotes);
      const finalNotes = notes.length > 0 ? notes : getBuiltInReleaseNotes(info.version);
      this.db.setSetting(PENDING_NOTES_KEY, {
        version: info.version,
        notes: finalNotes,
      } satisfies StoredPendingNotes);

      this.patchState({
        status: 'downloaded',
        availableVersion: info.version,
        releaseName: info.releaseName ?? `AI Genie Mascot v${info.version}`,
        releaseDate: info.releaseDate ?? null,
        releaseNotes: finalNotes,
        downloadPercent: 100,
        lastCheckedAt: new Date().toISOString(),
        error: null,
      });
      this.options.onMascotEvent?.({
        animation: 'celebrate',
        bubbleText: `🎉 v${info.version} is ready! Restart anytime to apply the signed update.`,
        bubbleDurationMs: 5500,
        sound: 'celebrate',
      });
    });

    updater.on('error', (err) => {
      const message = err instanceof Error ? err.message : String(err);
      logger.warn('AutoUpdater', `Update check/download error: ${message}`);
      this.patchState({
        status: 'error',
        downloadPercent: null,
        lastCheckedAt: new Date().toISOString(),
        error: message,
      });
    });
  }

  private patchState(partial: Partial<UpdateState>): void {
    this.state = {
      ...this.state,
      ...partial,
    };
    this.options.onStateChange?.(this.getState());
  }

  public getState(): UpdateState {
    return {
      ...this.state,
      releaseNotes: [...this.state.releaseNotes],
      whatsNewNotes: [...this.state.whatsNewNotes],
    };
  }

  public startPeriodicChecks(): void {
    this.stopPeriodicChecks();
    if (!this.supported) return;
    if (!this.settings.get().autoCheckUpdates) return;

    this.checkTimer = setInterval(() => {
      if (this.settings.get().autoCheckUpdates) {
        void this.checkForUpdates();
      }
    }, CHECK_INTERVAL_MS);
    this.checkTimer.unref?.();
  }

  public stopPeriodicChecks(): void {
    if (this.checkTimer) {
      clearInterval(this.checkTimer);
      this.checkTimer = null;
    }
  }

  public setChannel(channel: UpdateChannel): UpdateState {
    this.settings.update({ updateChannel: channel });
    this.configureUpdater(channel);
    this.patchState({
      channel,
      status: this.supported ? 'idle' : 'unsupported',
      availableVersion: null,
      releaseName: null,
      releaseDate: null,
      releaseNotes: [],
      downloadPercent: null,
      error: null,
    });
    return this.getState();
  }

  public async checkForUpdates(): Promise<UpdateState> {
    if (!this.supported || !this.updater) {
      this.patchState({
        status: 'unsupported',
        lastCheckedAt: new Date().toISOString(),
        error: null,
      });
      return this.getState();
    }

    this.configureUpdater(this.settings.get().updateChannel);
    this.patchState({ status: 'checking', error: null });
    try {
      await this.updater.checkForUpdates();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logger.warn('AutoUpdater', `checkForUpdates failed: ${message}`);
      this.patchState({
        status: 'error',
        lastCheckedAt: new Date().toISOString(),
        error: message,
      });
    }
    return this.getState();
  }

  public async downloadUpdate(): Promise<UpdateState> {
    if (!this.supported || !this.updater) {
      return this.getState();
    }
    if (this.state.status !== 'available' && this.state.status !== 'error') {
      return this.getState();
    }

    this.patchState({ status: 'downloading', downloadPercent: 0, error: null });
    try {
      await this.updater.downloadUpdate();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logger.warn('AutoUpdater', `downloadUpdate failed: ${message}`);
      this.patchState({
        status: 'error',
        downloadPercent: null,
        error: message,
      });
    }
    return this.getState();
  }

  public installUpdate(): { success: boolean } {
    if (!this.supported || !this.updater || this.state.status !== 'downloaded') {
      return { success: false };
    }
    logger.info('AutoUpdater', `Installing signed update v${this.state.availableVersion}`);
    this.options.onBeforeInstall?.();
    this.updater.quitAndInstall(false, true);
    return { success: true };
  }

  public dismissWhatsNew(): UpdateState {
    this.settings.update({ lastSeenVersion: this.options.currentVersion });
    this.patchState({ whatsNewPending: false });
    return this.getState();
  }
}
