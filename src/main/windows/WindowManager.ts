import { app, BrowserWindow, screen, shell } from 'electron';
import path from 'path';
import type {
  AppSettings,
  BubbleOpenPayload,
  DashboardSnapshot,
  DashboardTab,
  GenieSize,
  MascotEventPayload,
  SettingsSection,
  UpdateState,
} from '@shared/types';
import type { SettingsManager } from '@main/settings/SettingsManager';
import { logger } from '@main/security/Logger';
import { allProviderExternalHosts } from '@shared/providerRegistry';
import {
  resolveSafeMascotPlacement,
  type DisplayWorkArea,
} from './ScreenBoundsHelper';

const MASCOT_DIMENSIONS: Record<GenieSize, { width: number; height: number }> = {
  small: { width: 250, height: 290 },
  medium: { width: 300, height: 340 },
  large: { width: 350, height: 390 },
  xl: { width: 410, height: 450 },
};

/** N-08: compact chat bubble. */
export const BUBBLE_DIMENSIONS = { width: 380, height: 460 };

/** Background colour per dashboard theme (avoids a white flash before CSS loads). */
export function themeBackground(theme: AppSettings['theme']): string {
  if (theme === 'light') return '#f4f7fb';
  if (theme === 'high_contrast') return '#000000';
  return '#090e1f';
}

/**
 * Places the bubble beside the mascot (left if it fits, otherwise right), clamped to the work area.
 * Pure for unit tests.
 */
export function computeBubblePlacement(
  mascot: { x: number; y: number; width: number; height: number } | null,
  workArea: { x: number; y: number; width: number; height: number },
  size: { width: number; height: number } = BUBBLE_DIMENSIONS,
  gap = 8
): { x: number; y: number } {
  const clampX = (x: number) => Math.max(workArea.x, Math.min(workArea.x + workArea.width - size.width, x));
  const clampY = (y: number) => Math.max(workArea.y, Math.min(workArea.y + workArea.height - size.height, y));
  if (!mascot) {
    return {
      x: clampX(workArea.x + workArea.width - size.width - 24),
      y: clampY(workArea.y + workArea.height - size.height - 24),
    };
  }
  const leftX = mascot.x - size.width - gap;
  const x = leftX >= workArea.x ? leftX : mascot.x + mascot.width + gap;
  const y = mascot.y + mascot.height - size.height;
  return { x: clampX(x), y: clampY(y) };
}

// L-01: the allowlist is the union of every provider manifest's `externalHosts`.
const ALLOWED_EXTERNAL_HOSTS = new Set(allProviderExternalHosts());

export class WindowManager {
  public mascotWindow: BrowserWindow | null = null;
  public dashboardWindow: BrowserWindow | null = null;
  public bubbleWindow: BrowserWindow | null = null;
  private isQuitting = false;
  private displayListenersRegistered = false;
  /** N-14: hidden because of full-screen / presentation / DND, independent of mascotMinimized. */
  private contextHidden = false;
  /** Last click-through state requested by the mascot renderer (read by the e2e smoke test). */
  public mascotIgnoringMouse = false;
  private pendingBubblePayload: BubbleOpenPayload | null = null;

  constructor(private settings: SettingsManager) {}

  private getDisplayWorkAreas(): DisplayWorkArea[] {
    const primaryId = screen.getPrimaryDisplay().id;
    return screen.getAllDisplays().map((d) => ({
      id: d.id,
      workArea: d.workArea,
      isPrimary: d.id === primaryId,
    }));
  }

  public registerDisplayListeners(): void {
    if (this.displayListenersRegistered) return;
    this.displayListenersRegistered = true;

    const handleDisplayChange = () => {
      logger.info('Windows', 'Display metrics/monitors changed; repositioning windows safely');
      this.repositionForDisplayChange();
    };

    screen.on('display-metrics-changed', handleDisplayChange);
    screen.on('display-removed', handleDisplayChange);
    screen.on('display-added', handleDisplayChange);
  }

  public repositionForDisplayChange(): void {
    const current = this.settings.get();
    if (this.mascotWindow && !this.mascotWindow.isDestroyed()) {
      const dims = MASCOT_DIMENSIONS[current.genieSize];
      const bounds = this.mascotWindow.getBounds();
      const placement = resolveSafeMascotPlacement(
        {
          x: bounds.x,
          y: bounds.y,
          displayId: current.geniePosition?.displayId,
        },
        dims.width,
        dims.height,
        this.getDisplayWorkAreas()
      );
      this.mascotWindow.setBounds({
        x: placement.x,
        y: placement.y,
        width: dims.width,
        height: dims.height,
      });
    }

    if (this.dashboardWindow && !this.dashboardWindow.isDestroyed()) {
      const b = this.dashboardWindow.getBounds();
      const safe = resolveSafeMascotPlacement(
        { x: b.x, y: b.y },
        b.width,
        b.height,
        this.getDisplayWorkAreas()
      );
      this.dashboardWindow.setPosition(safe.x, safe.y, false);
    }
  }

  public setQuitting(quitting: boolean): void {
    this.isQuitting = quitting;
  }

  private getPreloadPath(): string {
    return path.join(__dirname, '..', 'preload', 'index.js');
  }

  private getIconPath(): string {
    const devPath = path.join(process.cwd(), 'assets', 'tray-icon.png');
    const prodPath = path.join(process.resourcesPath ?? '', 'assets', 'tray-icon.png');
    return app.isPackaged ? prodPath : devPath;
  }

  private getRendererUrl(page: 'mascot' | 'dashboard' | 'bubble'): string {
    // N-17: the Playwright smoke test runs the built renderer (dist/) without a dev server.
    const e2eBuilt = !app.isPackaged && process.env.GENIE_E2E === '1';
    if (!app.isPackaged && !e2eBuilt && process.env.VITE_DEV_SERVER_URL) {
      return `${process.env.VITE_DEV_SERVER_URL}/${page}.html`;
    }
    if (!app.isPackaged && !e2eBuilt) {
      return `http://localhost:5173/${page}.html`;
    }
    return `file://${path.join(__dirname, '..', '..', 'dist', `${page}.html`)}`;
  }

  private hardenWindow(win: BrowserWindow): void {
    win.webContents.setWindowOpenHandler(({ url }) => {
      this.openSafeExternal(url);
      return { action: 'deny' };
    });

    win.webContents.on('will-navigate', (event, url) => {
      const current = win.webContents.getURL();
      if (url !== current) {
        event.preventDefault();
        this.openSafeExternal(url);
      }
    });

    // Crash recovery: automatically reload renderer if GPU/renderer process crashes
    win.webContents.on('render-process-gone', (_event, details) => {
      logger.error('Windows', `Renderer process crashed (${details.reason}); attempting safe reload`);
      if (!win.isDestroyed()) {
        setTimeout(() => {
          if (!win.isDestroyed()) {
            win.reload();
          }
        }, 1000);
      }
    });
  }

  public openSafeExternal(rawUrl: string): void {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol === 'https:' && ALLOWED_EXTERNAL_HOSTS.has(parsed.hostname)) {
        void shell.openExternal(parsed.toString());
      }
    } catch {
      // Ignore malformed URLs
    }
  }

  public createMascotWindow(): BrowserWindow {
    this.registerDisplayListeners();
    const current = this.settings.get();
    const dims = MASCOT_DIMENSIONS[current.genieSize];

    const initialPos = resolveSafeMascotPlacement(
      current.geniePosition,
      dims.width,
      dims.height,
      this.getDisplayWorkAreas()
    );

    const win = new BrowserWindow({
      width: dims.width,
      height: dims.height,
      x: initialPos.x,
      y: initialPos.y,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: false,
      resizable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: current.alwaysOnTop,
      focusable: true,
      show: false,
      icon: this.getIconPath(),
      webPreferences: {
        preload: this.getPreloadPath(),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        backgroundThrottling: false,
      },
    });

    this.hardenWindow(win);
    win.setOpacity(current.transparency);
    if (current.alwaysOnTop) {
      win.setAlwaysOnTop(true, 'floating');
    }

    win.loadURL(this.getRendererUrl('mascot'));

    win.once('ready-to-show', () => {
      if (!current.mascotMinimized && !this.contextHidden) {
        win.showInactive();
        // Welcome animation on launch
        setTimeout(() => {
          this.sendMascotEvent({
            animation: 'welcome',
            bubbleText: '✨ Greetings! Your AI Genie is ready!',
            bubbleDurationMs: 4200,
            sound: 'chime',
          });
        }, 350);
      }
    });

    win.on('closed', () => {
      this.mascotWindow = null;
    });

    this.mascotWindow = win;
    return win;
  }

  public createOrShowDashboard(tab?: DashboardTab, section?: SettingsSection): BrowserWindow {
    const current = this.settings.get();

    if (this.dashboardWindow && !this.dashboardWindow.isDestroyed()) {
      if (tab) {
        this.dashboardWindow.webContents.send('event:dashboard-tab', tab);
      }
      if (section) {
        this.dashboardWindow.webContents.send('event:dashboard-section', section);
      }
      if (this.dashboardWindow.isMinimized()) {
        this.dashboardWindow.restore();
      }
      this.dashboardWindow.show();
      this.dashboardWindow.focus();
      return this.dashboardWindow;
    }

    const workArea = screen.getPrimaryDisplay().workArea;
    const width = Math.min(1120, workArea.width - 80);
    const height = Math.min(760, workArea.height - 80);

    // Position gracefully near the Genie without overlapping it if possible
    let x = workArea.x + Math.round((workArea.width - width) / 2);
    let y = workArea.y + Math.round((workArea.height - height) / 2);

    if (this.mascotWindow && !this.mascotWindow.isDestroyed()) {
      const mBounds = this.mascotWindow.getBounds();
      if (mBounds.x - width - 16 >= workArea.x) {
        x = mBounds.x - width - 16;
      }
      y = Math.max(workArea.y + 20, Math.min(workArea.y + workArea.height - height - 20, mBounds.y - 200));
    }

    const win = new BrowserWindow({
      width,
      height,
      minWidth: 880,
      minHeight: 600,
      x,
      y,
      frame: false,
      transparent: false,
      backgroundColor: themeBackground(current.theme),
      resizable: true,
      show: false,
      title: 'AI Genie Mascot — Usage Dashboard',
      icon: this.getIconPath(),
      webPreferences: {
        preload: this.getPreloadPath(),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });

    this.hardenWindow(win);
    win.loadURL(this.getRendererUrl('dashboard'));

    win.once('ready-to-show', () => {
      win.show();
      win.focus();
      if (tab) {
        win.webContents.send('event:dashboard-tab', tab);
      }
      if (section) {
        win.webContents.send('event:dashboard-section', section);
      }
    });

    win.on('close', (event) => {
      if (!this.isQuitting) {
        event.preventDefault();
        win.hide();
      }
    });

    win.on('closed', () => {
      this.dashboardWindow = null;
    });

    this.dashboardWindow = win;
    return win;
  }

  public applySettingsToWindows(updated: AppSettings): void {
    if (this.mascotWindow && !this.mascotWindow.isDestroyed()) {
      const dims = MASCOT_DIMENSIONS[updated.genieSize];
      const bounds = this.mascotWindow.getBounds();
      if (bounds.width !== dims.width || bounds.height !== dims.height) {
        const clamped = this.clampToScreen(
          bounds.x,
          bounds.y,
          dims.width,
          dims.height,
          updated.geniePosition?.displayId
        );
        this.mascotWindow.setBounds({
          x: clamped.x,
          y: clamped.y,
          width: dims.width,
          height: dims.height,
        });
      }
      this.mascotWindow.setAlwaysOnTop(updated.alwaysOnTop, 'floating');
      this.mascotWindow.setOpacity(updated.transparency);

      if (updated.mascotMinimized || this.contextHidden) {
        this.mascotWindow.hide();
      } else if (!this.mascotWindow.isVisible()) {
        this.mascotWindow.showInactive();
      }

      if (updated.geniePosition) {
        const clamped = this.clampToScreen(
          updated.geniePosition.x,
          updated.geniePosition.y,
          dims.width,
          dims.height,
          updated.geniePosition.displayId
        );
        if (Math.abs(bounds.x - clamped.x) > 4 || Math.abs(bounds.y - clamped.y) > 4) {
          this.mascotWindow.setPosition(clamped.x, clamped.y, false);
        }
      }
    }

    // Broadcast updated settings to all open renderer windows
    this.broadcast('event:settings-updated', updated);
  }

  /** N-14: hide or restore the mascot for context reasons without touching mascotMinimized. */
  public setContextHidden(hidden: boolean): void {
    if (this.contextHidden === hidden) return;
    this.contextHidden = hidden;
    const win = this.mascotWindow;
    if (!win || win.isDestroyed()) return;
    if (hidden) {
      win.hide();
      this.hideBubble();
    } else if (!this.settings.get().mascotMinimized) {
      win.showInactive();
    }
  }

  public isContextHidden(): boolean {
    return this.contextHidden;
  }

  /** N-16: default spot (bottom-right of the primary display's work area). */
  public computeDefaultMascotPosition(): { x: number; y: number; displayId: number } {
    const dims = MASCOT_DIMENSIONS[this.settings.get().genieSize];
    const primary = screen.getPrimaryDisplay();
    const wa = primary.workArea;
    return resolveSafeMascotPlacement(
      { x: wa.x + wa.width - dims.width - 24, y: wa.y + wa.height - dims.height - 24, displayId: primary.id },
      dims.width,
      dims.height,
      this.getDisplayWorkAreas()
    );
  }

  // ---------------------------------------------------------------- N-08 chat bubble

  public isBubbleVisible(): boolean {
    return Boolean(this.bubbleWindow && !this.bubbleWindow.isDestroyed() && this.bubbleWindow.isVisible());
  }

  public toggleBubble(payload: BubbleOpenPayload): void {
    if (this.isBubbleVisible()) this.hideBubble();
    else this.showBubble(payload);
  }

  public showBubble(payload: BubbleOpenPayload): BrowserWindow {
    const current = this.settings.get();
    const mascotBounds =
      this.mascotWindow && !this.mascotWindow.isDestroyed() && this.mascotWindow.isVisible()
        ? this.mascotWindow.getBounds()
        : null;
    const display = mascotBounds ? screen.getDisplayMatching(mascotBounds) : screen.getPrimaryDisplay();
    const pos = computeBubblePlacement(mascotBounds, display.workArea);

    if (this.bubbleWindow && !this.bubbleWindow.isDestroyed()) {
      this.bubbleWindow.setPosition(pos.x, pos.y, false);
      this.bubbleWindow.webContents.send('event:bubble-open', payload);
      this.bubbleWindow.show();
      this.bubbleWindow.focus();
      return this.bubbleWindow;
    }

    const win = new BrowserWindow({
      width: BUBBLE_DIMENSIONS.width,
      height: BUBBLE_DIMENSIONS.height,
      x: pos.x,
      y: pos.y,
      frame: false,
      resizable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      show: false,
      backgroundColor: themeBackground(current.theme),
      title: 'AI Genie — Quick Chat',
      icon: this.getIconPath(),
      webPreferences: {
        preload: this.getPreloadPath(),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    this.hardenWindow(win);
    win.setAlwaysOnTop(true, 'floating');
    this.pendingBubblePayload = payload;
    win.loadURL(this.getRendererUrl('bubble'));
    win.webContents.once('did-finish-load', () => {
      if (this.pendingBubblePayload) {
        win.webContents.send('event:bubble-open', this.pendingBubblePayload);
        this.pendingBubblePayload = null;
      }
    });
    win.once('ready-to-show', () => {
      win.show();
      win.focus();
    });
    win.on('close', (event) => {
      if (!this.isQuitting) {
        event.preventDefault();
        win.hide();
      }
    });
    win.on('closed', () => {
      this.bubbleWindow = null;
    });
    this.bubbleWindow = win;
    return win;
  }

  public hideBubble(): void {
    if (this.bubbleWindow && !this.bubbleWindow.isDestroyed()) this.bubbleWindow.hide();
  }

  public moveMascotBy(deltaX: number, deltaY: number): void {
    if (!this.mascotWindow || this.mascotWindow.isDestroyed()) return;
    const bounds = this.mascotWindow.getBounds();
    const clamped = this.clampToScreen(
      Math.round(bounds.x + deltaX),
      Math.round(bounds.y + deltaY),
      bounds.width,
      bounds.height
    );
    this.mascotWindow.setPosition(clamped.x, clamped.y, false);
  }

  public getMascotPosition(): { x: number; y: number; displayId: number } {
    if (!this.mascotWindow || this.mascotWindow.isDestroyed()) {
      return { x: 100, y: 100, displayId: screen.getPrimaryDisplay().id };
    }
    const b = this.mascotWindow.getBounds();
    const matched = screen.getDisplayMatching(b);
    return { x: b.x, y: b.y, displayId: matched.id };
  }

  private clampToScreen(
    x: number,
    y: number,
    width: number,
    height: number,
    displayId?: number
  ): { x: number; y: number; displayId: number } {
    return resolveSafeMascotPlacement(
      { x, y, displayId },
      width,
      height,
      this.getDisplayWorkAreas()
    );
  }

  public sendMascotEvent(payload: MascotEventPayload): void {
    if (this.mascotWindow && !this.mascotWindow.isDestroyed()) {
      this.mascotWindow.webContents.send('event:mascot', payload);
    }
  }

  public broadcastDashboard(snapshot: DashboardSnapshot): void {
    this.broadcast('event:dashboard-updated', snapshot);
  }

  public broadcastUpdateState(state: UpdateState): void {
    this.broadcast('event:update-state', state);
  }

  /** Sends to the mascot only (e.g. streaming mouth movement). */
  public sendToMascot(channel: string, payload: unknown): void {
    if (this.mascotWindow && !this.mascotWindow.isDestroyed()) {
      this.mascotWindow.webContents.send(channel, payload);
    }
  }

  public sendToBubble(channel: string, payload: unknown): void {
    if (this.bubbleWindow && !this.bubbleWindow.isDestroyed()) {
      this.bubbleWindow.webContents.send(channel, payload);
    }
  }

  public broadcastAll(channel: string, payload: unknown): void {
    this.broadcast(channel, payload);
  }

  private broadcast(channel: string, payload: unknown): void {
    for (const win of [this.mascotWindow, this.dashboardWindow, this.bubbleWindow]) {
      if (win && !win.isDestroyed()) {
        win.webContents.send(channel, payload);
      }
    }
  }
}
