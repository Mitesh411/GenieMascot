import { app, Menu, nativeImage, Tray, type MenuItemConstructorOptions } from 'electron';
import path from 'path';
import type { DashboardTab, GenieAppearance, SettingsSection } from '@shared/types';
import { translate, type MessageKey } from '@shared/i18n';
import { formatAccelerator } from '@shared/hotkey';
import type { SettingsManager } from '@main/settings/SettingsManager';
import type { WindowManager } from './WindowManager';

export interface MenuActions {
  onOpenDashboard: (tab: DashboardTab, section?: SettingsSection) => void;
  onChangeAppearance: (appearance: GenieAppearance) => void;
  onToggleStartup: (enabled: boolean) => void;
  onToggleAlwaysOnTop: (enabled: boolean) => void;
  onTogglePauseAnimations: (paused: boolean) => void;
  onToggleMinimizeMascot: () => void;
  onRequestQuit: () => void;
  /** N-08 */
  onOpenChatBubble?: () => void;
  /** N-14 */
  onToggleDoNotDisturb?: (enabled: boolean) => void;
  /** N-16 */
  onResetPosition?: () => void;
}

const APPEARANCES: GenieAppearance[] = ['celestial_sapphire', 'astral_amethyst', 'aurora_emerald', 'solaris_gold'];

export class MenuAndTrayManager {
  private tray: Tray | null = null;

  constructor(
    private settings: SettingsManager,
    private windows: WindowManager,
    private actions: MenuActions
  ) {}

  private tr(key: MessageKey): string {
    return translate(this.settings.get().language ?? 'en', key);
  }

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
    this.tray.setToolTip(this.tr('menu.trayTooltip'));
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

  private trayMenu: Menu | null = null;

  public refreshTrayMenu(): void {
    if (!this.tray) return;
    this.tray.setToolTip(this.tr('menu.trayTooltip'));
    this.trayMenu = this.buildMenu();
    this.tray.setContextMenu(this.trayMenu);
  }

  /** Labels of the current tray menu (top level), for the end-to-end smoke test. */
  public getTrayMenuLabels(): string[] {
    if (!this.tray || this.tray.isDestroyed() || !this.trayMenu) return [];
    return this.trayMenu.items.map((i) => i.label).filter((l): l is string => Boolean(l));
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
   * Builds the Genie context menu (also used for the tray). N-12: labels follow the UI language.
   * N-16: settings entries deep-link to their Settings section.
   */
  public buildMenu(): Menu {
    const s = this.settings.get();

    const appearanceSubmenu: MenuItemConstructorOptions[] = APPEARANCES.map((appearance) => ({
      label: this.tr(`menu.appearance.${appearance}` as MessageKey),
      type: 'radio',
      checked: s.genieAppearance === appearance,
      click: () => this.actions.onChangeAppearance(appearance),
    }));

    const bubbleLabel =
      s.globalHotkeyEnabled && s.globalHotkey
        ? `${this.tr('menu.chatBubble')}\t${formatAccelerator(s.globalHotkey)}`
        : this.tr('menu.chatBubble');

    const template: MenuItemConstructorOptions[] = [
      { label: this.tr('menu.openDashboard'), click: () => this.actions.onOpenDashboard('overview') },
      { label: this.tr('menu.connections'), click: () => this.actions.onOpenDashboard('connections') },
      { label: this.tr('menu.analytics'), click: () => this.actions.onOpenDashboard('analytics') },
      { label: this.tr('menu.weekly'), click: () => this.actions.onOpenDashboard('weekly') },
      { label: this.tr('menu.daily'), click: () => this.actions.onOpenDashboard('daily') },
      { label: this.tr('menu.chat'), click: () => this.actions.onOpenDashboard('chat') },
      ...(this.actions.onOpenChatBubble
        ? [{ label: bubbleLabel, click: () => this.actions.onOpenChatBubble?.() }]
        : []),
      { type: 'separator' },
      { label: this.tr('menu.appearance'), submenu: appearanceSubmenu },
      {
        label: this.tr('menu.animationSettings'),
        click: () => this.actions.onOpenDashboard('settings', 'appearance'),
      },
      {
        label: this.tr('menu.notificationSettings'),
        click: () => this.actions.onOpenDashboard('settings', 'notifications'),
      },
      { type: 'separator' },
      {
        label: this.tr('menu.launchAtStartup'),
        type: 'checkbox',
        checked: s.launchAtStartup,
        click: (item) => this.actions.onToggleStartup(item.checked),
      },
      {
        label: this.tr('menu.alwaysOnTop'),
        type: 'checkbox',
        checked: s.alwaysOnTop,
        click: (item) => this.actions.onToggleAlwaysOnTop(item.checked),
      },
      {
        label: this.tr('menu.pauseAnimations'),
        type: 'checkbox',
        checked: s.animationsPaused,
        click: (item) => this.actions.onTogglePauseAnimations(item.checked),
      },
      ...(this.actions.onToggleDoNotDisturb
        ? [
            {
              label: this.tr('menu.doNotDisturb'),
              type: 'checkbox' as const,
              checked: s.contextAwareness.dndManual,
              click: (item: Electron.MenuItem) => this.actions.onToggleDoNotDisturb?.(item.checked),
            },
          ]
        : []),
      { type: 'separator' },
      ...(this.actions.onResetPosition
        ? [{ label: this.tr('menu.resetPosition'), click: () => this.actions.onResetPosition?.() }]
        : []),
      {
        label: s.mascotMinimized ? this.tr('menu.showGenie') : this.tr('menu.minimizeGenie'),
        click: () => this.actions.onToggleMinimizeMascot(),
      },
      { label: this.tr('menu.exit'), click: () => this.actions.onRequestQuit() },
    ];

    return Menu.buildFromTemplate(template);
  }
}
