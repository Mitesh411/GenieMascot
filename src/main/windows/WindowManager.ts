import { app, BrowserWindow, screen, shell } from 'electron';
import path from 'path';
import type {
  AppSettings,
  DashboardSnapshot,
  DashboardTab,
  GenieSize,
  MascotEventPayload,
  UpdateState,
} from '@shared/types';
import type { SettingsManager } from '@main/settings/SettingsManager';
import { logger } from '@main/security/Logger';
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

const ALLOWED_EXTERNAL_HOSTS = new Set([
  'console.anthropic.com',
  'docs.anthropic.com',
  'aistudio.google.com',
  'ai.google.dev',
  'platform.openai.com',
  'openai.com',
]);

export class WindowManager {
  public mascotWindow: BrowserWindow | null = null;
  public dashboardWindow: BrowserWindow | null = null;
  private isQuitting = false;
  private displayListenersRegistered = false;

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

  private getRendererUrl(page: 'mascot' | 'dashboard'): string {
    if (!app.isPackaged && process.env.VITE_DEV_SERVER_URL) {
      return `${process.env.VITE_DEV_SERVER_URL}/${page}.html`;
    }
    if (!app.isPackaged) {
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
      if (!current.mascotMinimized) {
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

  public createOrShowDashboard(tab?: DashboardTab): BrowserWindow {
    const current = this.settings.get();

    if (this.dashboardWindow && !this.dashboardWindow.isDestroyed()) {
      if (tab) {
        this.dashboardWindow.webContents.send('event:dashboard-tab', tab);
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
      backgroundColor: current.theme === 'dark' ? '#090e1f' : '#f4f7fb',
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

      if (updated.mascotMinimized) {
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

  private broadcast(channel: string, payload: unknown): void {
    for (const win of [this.mascotWindow, this.dashboardWindow]) {
      if (win && !win.isDestroyed()) {
        win.webContents.send(channel, payload);
      }
    }
  }
}
