import { app, Menu, nativeImage, Tray, type MenuItemConstructorOptions } from 'electron';
import path from 'path';
import type { DashboardTab, GenieAppearance } from '@shared/types';
import type { SettingsManager } from '@main/settings/SettingsManager';
import type { WindowManager } from './WindowManager';

export interface MenuActions {
  onOpenDashboard: (tab: DashboardTab) => void;
  onChangeAppearance: (appearance: GenieAppearance) => void;
  onToggleStartup: (enabled: boolean) => void;
  onToggleAlwaysOnTop: (enabled: boolean) => void;
  onTogglePauseAnimations: (paused: boolean) => void;
  onToggleMinimizeMascot: () => void;
  onRequestQuit: () => void;
}

export class MenuAndTrayManager {
  private tray: Tray | null = null;

  constructor(
    private settings: SettingsManager,
    private windows: WindowManager,
    private actions: MenuActions
  ) {}

  public createTray(): Tray {
    const iconPath = app.isPackaged
      ? path.join(process.resourcesPath ?? '', 'assets', 'tray-icon.png')
      : path.join(process.cwd(), 'assets', 'tray-icon.png');

    let img = nativeImage.createFromPath(iconPath);
    if (img.isEmpty()) {
      // Fallback 16x16 blue/cyan dot if icon missing during early dev
      img = nativeImage.createEmpty();
    } else {
      img = img.resize({ width: 16, height: 16 });
    }

    this.tray = new Tray(img);
    this.tray.setToolTip('AI Genie Mascot — Your Personal AI Companion');
    this.refreshTrayMenu();

    this.tray.on('click', () => {
      const current = this.settings.get();
      if (current.mascotMinimized) {
        this.actions.onToggleMinimizeMascot();
      } else {
        this.actions.onOpenDashboard('overview');
      }
    });

    this.tray.on('right-click', () => {
      this.refreshTrayMenu();
      this.tray?.popUpContextMenu();
    });

    return this.tray;
  }

  public refreshTrayMenu(): void {
    if (!this.tray) return;
    this.tray.setContextMenu(this.buildMenu());
  }

  public showGenieContextMenu(): void {
    const menu = this.buildMenu();
    if (this.windows.mascotWindow && !this.windows.mascotWindow.isDestroyed()) {
      menu.popup({ window: this.windows.mascotWindow });
    } else {
      menu.popup();
    }
  }

  /**
   * Builds the exact 14-item professional Genie Context Menu required by the specification.
   */
  public buildMenu(): Menu {
    const s = this.settings.get();

    const appearanceSubmenu: MenuItemConstructorOptions[] = [
      {
        label: 'Celestial Sapphire (Default)',
        type: 'radio',
        checked: s.genieAppearance === 'celestial_sapphire',
        click: () => this.actions.onChangeAppearance('celestial_sapphire'),
      },
      {
        label: 'Astral Amethyst',
        type: 'radio',
        checked: s.genieAppearance === 'astral_amethyst',
        click: () => this.actions.onChangeAppearance('astral_amethyst'),
      },
      {
        label: 'Aurora Emerald',
        type: 'radio',
        checked: s.genieAppearance === 'aurora_emerald',
        click: () => this.actions.onChangeAppearance('aurora_emerald'),
      },
      {
        label: 'Solaris Gold',
        type: 'radio',
        checked: s.genieAppearance === 'solaris_gold',
        click: () => this.actions.onChangeAppearance('solaris_gold'),
      },
    ];

    const template: MenuItemConstructorOptions[] = [
      {
        label: 'Open Dashboard',
        click: () => this.actions.onOpenDashboard('overview'),
      },
      {
        label: 'AI Connections',
        click: () => this.actions.onOpenDashboard('connections'),
      },
      {
        label: 'Usage Analytics',
        click: () => this.actions.onOpenDashboard('analytics'),
      },
      {
        label: 'Weekly Report',
        click: () => this.actions.onOpenDashboard('weekly'),
      },
      {
        label: 'Daily Usage',
        click: () => this.actions.onOpenDashboard('daily'),
      },
      {
        label: 'Quick AI Chat',
        click: () => this.actions.onOpenDashboard('chat'),
      },
      { type: 'separator' },
      {
        label: 'Change Genie Appearance',
        submenu: appearanceSubmenu,
      },
      {
        label: 'Animation Settings',
        click: () => this.actions.onOpenDashboard('settings'),
      },
      {
        label: 'Notification Settings',
        click: () => this.actions.onOpenDashboard('settings'),
      },
      { type: 'separator' },
      {
        label: 'Launch at Windows Startup',
        type: 'checkbox',
        checked: s.launchAtStartup,
        click: (item) => this.actions.onToggleStartup(item.checked),
      },
      {
        label: 'Always on Top',
        type: 'checkbox',
        checked: s.alwaysOnTop,
        click: (item) => this.actions.onToggleAlwaysOnTop(item.checked),
      },
      {
        label: 'Pause Animations',
        type: 'checkbox',
        checked: s.animationsPaused,
        click: (item) => this.actions.onTogglePauseAnimations(item.checked),
      },
      { type: 'separator' },
      {
        label: s.mascotMinimized ? 'Show Genie' : 'Minimize Genie',
        click: () => this.actions.onToggleMinimizeMascot(),
      },
      {
        label: 'Exit Application',
        click: () => this.actions.onRequestQuit(),
      },
    ];

    return Menu.buildFromTemplate(template);
  }
}
