import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { EventEmitter } from 'events';
import fs from 'fs';
import path from 'path';
import { DatabaseService } from '@main/database/DatabaseService';
import { SettingsManager } from '@main/settings/SettingsManager';
import {
  AutoUpdateManager,
  type AutoUpdaterLike,
  type UpdaterUpdateInfo,
} from '@main/updater/AutoUpdateManager';
import { normalizeReleaseNotes } from '@shared/releaseNotes';
import type { MascotEventPayload, UpdateState } from '@shared/types';

class MockAutoUpdater extends EventEmitter implements AutoUpdaterLike {
  public channel: string | null = null;
  public allowPrerelease = false;
  public allowDowngrade = false;
  public autoDownload = true;
  public autoInstallOnAppQuit = false;
  public checkCalls = 0;
  public downloadCalls = 0;
  public quitAndInstallCalls = 0;

  public async checkForUpdates(): Promise<void> {
    this.checkCalls++;
    this.emit('checking-for-update');
  }

  public async downloadUpdate(): Promise<void> {
    this.downloadCalls++;
  }

  public quitAndInstall(): void {
    this.quitAndInstallCalls++;
  }
}

describe('R-08: Auto-Update Manager (stable/beta channels, signed feeds, What\'s New)', () => {
  let db: DatabaseService;
  let settings: SettingsManager;

  beforeEach(async () => {
    db = new DatabaseService();
    await db.init(null);
    settings = new SettingsManager(db);
  });

  afterEach(() => {
    db.close();
  });

  it('wires electron-updater, publish config, and verifyUpdateCodeSignature in package.json', () => {
    const pkg = JSON.parse(
      fs.readFileSync(path.resolve(__dirname, '..', 'package.json'), 'utf8')
    );
    expect(pkg.dependencies['electron-updater']).toBeTruthy();
    expect(pkg.build.win.verifyUpdateCodeSignature).toBe(true);
    expect(Array.isArray(pkg.build.publish)).toBe(true);
    expect(pkg.build.publish[0].provider).toBe('github');
  });

  it('switches cleanly between stable (latest) and beta (prerelease) channels', () => {
    const mockUpdater = new MockAutoUpdater();
    const mgr = new AutoUpdateManager(db, settings, {
      currentVersion: '1.0.0',
      isPackaged: true,
      updater: mockUpdater,
    });

    // Defaults to stable
    expect(mockUpdater.channel).toBe('latest');
    expect(mockUpdater.allowPrerelease).toBe(false);
    expect(mockUpdater.autoDownload).toBe(false);
    expect(mockUpdater.autoInstallOnAppQuit).toBe(true);
    expect(mgr.getState().signedFeedVerified).toBe(true);

    // Switch to beta
    const betaState = mgr.setChannel('beta');
    expect(betaState.channel).toBe('beta');
    expect(settings.get().updateChannel).toBe('beta');
    expect(mockUpdater.channel).toBe('beta');
    expect(mockUpdater.allowPrerelease).toBe(true);

    // Switch back to stable
    const stableState = mgr.setChannel('stable');
    expect(stableState.channel).toBe('stable');
    expect(mockUpdater.channel).toBe('latest');
    expect(mockUpdater.allowPrerelease).toBe(false);
  });

  it('handles full update lifecycle: check -> available -> progress -> downloaded -> install', async () => {
    const mockUpdater = new MockAutoUpdater();
    const states: UpdateState[] = [];
    const mascotEvents: MascotEventPayload[] = [];
    const beforeInstall = vi.fn();

    const mgr = new AutoUpdateManager(db, settings, {
      currentVersion: '1.0.0',
      isPackaged: true,
      updater: mockUpdater,
      onStateChange: (s) => states.push(s),
      onMascotEvent: (e) => mascotEvents.push(e),
      onBeforeInstall: beforeInstall,
    });

    await mgr.checkForUpdates();
    expect(mockUpdater.checkCalls).toBe(1);

    const updateInfo: UpdaterUpdateInfo = {
      version: '1.1.0',
      releaseName: 'AI Genie Mascot v1.1.0',
      releaseDate: '2027-02-01T00:00:00.000Z',
      releaseNotes: '<ul><li>Added live model catalog</li><li>Improved battery life</li></ul>',
    };
    mockUpdater.emit('update-available', updateInfo);

    expect(mgr.getState().status).toBe('available');
    expect(mgr.getState().availableVersion).toBe('1.1.0');
    expect(mgr.getState().releaseNotes).toEqual([
      'Added live model catalog',
      'Improved battery life',
    ]);
    expect(mascotEvents.some((e) => e.animation === 'magic_wand')).toBe(true);

    await mgr.downloadUpdate();
    expect(mockUpdater.downloadCalls).toBe(1);

    mockUpdater.emit('download-progress', { percent: 42.6 });
    expect(mgr.getState().status).toBe('downloading');
    expect(mgr.getState().downloadPercent).toBe(43);

    mockUpdater.emit('update-downloaded', updateInfo);
    expect(mgr.getState().status).toBe('downloaded');
    expect(mgr.getState().downloadPercent).toBe(100);
    expect(mascotEvents.some((e) => e.animation === 'celebrate')).toBe(true);

    const installRes = mgr.installUpdate();
    expect(installRes.success).toBe(true);
    expect(beforeInstall).toHaveBeenCalledTimes(1);
    expect(mockUpdater.quitAndInstallCalls).toBe(1);
    expect(states.length).toBeGreaterThanOrEqual(4);
  });

  it('surfaces What\'s New with saved release notes after upgrading and persists dismissal', () => {
    const mockUpdater = new MockAutoUpdater();

    // Simulate v1.0.0 downloading v1.1.0 release notes before restart
    const prevMgr = new AutoUpdateManager(db, settings, {
      currentVersion: '1.0.0',
      isPackaged: true,
      updater: mockUpdater,
    });
    prevMgr.dismissWhatsNew();
    expect(settings.get().lastSeenVersion).toBe('1.0.0');

    mockUpdater.emit('update-downloaded', {
      version: '1.1.0',
      releaseNotes: '- Streaming Quick Chat\n- Burn-rate forecast',
    });

    // Simulate next launch on v1.1.0
    const nextMgr = new AutoUpdateManager(db, settings, {
      currentVersion: '1.1.0',
      isPackaged: true,
      updater: new MockAutoUpdater(),
    });
    const state = nextMgr.getState();
    expect(state.whatsNewPending).toBe(true);
    expect(state.whatsNewVersion).toBe('1.1.0');
    expect(state.whatsNewNotes).toEqual(['Streaming Quick Chat', 'Burn-rate forecast']);

    const afterDismiss = nextMgr.dismissWhatsNew();
    expect(afterDismiss.whatsNewPending).toBe(false);
    expect(settings.get().lastSeenVersion).toBe('1.1.0');
  });

  it('gracefully reports unsupported in dev or portable builds without throwing', async () => {
    const mgr = new AutoUpdateManager(db, settings, {
      currentVersion: '1.0.0',
      isPackaged: false,
      updater: new MockAutoUpdater(),
    });
    expect(mgr.getState().status).toBe('unsupported');
    const checked = await mgr.checkForUpdates();
    expect(checked.status).toBe('unsupported');
    expect(mgr.installUpdate().success).toBe(false);
  });

  it('normalizes HTML and ReleaseNoteInfo[] payloads into clean highlights', () => {
    expect(
      normalizeReleaseNotes([
        { version: '1.1.0', note: '<p>- Signed auto-update</p><p>- Beta channel</p>' },
      ])
    ).toEqual(['v1.1.0: - Signed auto-update', 'Beta channel']);
  });
});
