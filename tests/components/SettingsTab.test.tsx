// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SettingsTab } from '@renderer/dashboard/components/SettingsTab';
import { DEFAULT_SETTINGS } from '@shared/defaults';
import type { AppSettings, SettingsSection } from '@shared/types';
import { installGenieApi, makeConfigs, renderWithI18n, type GenieApiMock } from './genieApiMock';

/** N-17: SettingsTab (custom thresholds, encryption, retention, deep links, reset confirmation). */
describe('SettingsTab', () => {
  let api: GenieApiMock;
  let onUpdate: ReturnType<typeof vi.fn<(partial: Partial<AppSettings>) => Promise<void>>>;
  let onResetDatabase: ReturnType<typeof vi.fn<() => Promise<void>>>;

  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })) as unknown as typeof window.matchMedia;
    api = installGenieApi({
      setChatEncryption: async (enabled: boolean) => ({ success: true, enabled, converted: 12, unreadable: 0 }),
    });
    onUpdate = vi.fn<(partial: Partial<AppSettings>) => Promise<void>>(async () => undefined);
    onResetDatabase = vi.fn<() => Promise<void>>(async () => undefined);
  });
  afterEach(cleanup);

  const renderTab = (
    settings: AppSettings = DEFAULT_SETTINGS,
    focusSection: { section: SettingsSection; nonce: number } | null = null,
    vaultAvailable = true
  ) =>
    renderWithI18n(
      <SettingsTab
        settings={settings}
        updateState={null}
        isDark
        vaultAvailable={vaultAvailable}
        configs={makeConfigs({ claude: { hasApiKey: true, status: 'connected' } })}
        hotkeyStatus={{ accelerator: 'Control+Alt+G', enabled: true, registered: true, error: null }}
        contextState={{ hidden: false, reason: null, detectionAvailable: true }}
        focusSection={focusSection}
        onUpdate={onUpdate}
        onCheckForUpdates={async () => undefined}
        onDownloadUpdate={async () => undefined}
        onInstallUpdate={async () => undefined}
        onChangeUpdateChannel={async () => undefined}
        onOpenWhatsNew={() => undefined}
        onReplayOnboarding={() => undefined}
        onTestNotification={async () => undefined}
        onClearHistory={async () => undefined}
        onResetDatabase={onResetDatabase}
      />
    );

  it('adds a custom daily threshold and rejects invalid input (BUG-06)', async () => {
    const user = userEvent.setup();
    renderTab();
    const daily = screen.getByRole('group', { name: 'Daily Usage Alert Thresholds' });
    const input = within(daily).getByLabelText('Custom threshold percent');

    await user.type(input, '150{Enter}');
    expect(within(daily).getByText('Enter a whole number from 1 to 100.')).toBeInTheDocument();
    expect(onUpdate).not.toHaveBeenCalled();

    await user.clear(input);
    await user.type(input, '60{Enter}');
    await waitFor(() => expect(onUpdate).toHaveBeenCalled());
    const partial = onUpdate.mock.calls.at(-1)![0] as Partial<AppSettings>;
    expect(partial.notifications?.dailyThresholds).toEqual(
      [...DEFAULT_SETTINGS.notifications.dailyThresholds, 60].sort((a, b) => a - b)
    );
  });

  it('turns chat encryption on through its own channel and reports the converted count', async () => {
    const user = userEvent.setup();
    renderTab();
    await user.click(screen.getByLabelText(/Encrypt chats at rest/));
    await waitFor(() => expect(api.setChatEncryption).toHaveBeenCalledWith(true));
    expect(await screen.findByText('Encryption on — 12 messages encrypted.')).toBeInTheDocument();
    // Encryption is never written through the generic settings update
    expect(onUpdate.mock.calls.some(([p]) => 'chatEncryptionEnabled' in (p as object))).toBe(false);
  });

  it('disables the encryption switch when Windows data protection is unavailable', () => {
    renderTab(DEFAULT_SETTINGS, null, false);
    expect(screen.getByLabelText(/Encrypt chats at rest/)).toBeDisabled();
    expect(screen.getByText('Windows data protection is unavailable on this device.')).toBeInTheDocument();
  });

  it('changes chat retention', async () => {
    const user = userEvent.setup();
    renderTab();
    await user.selectOptions(screen.getByLabelText('Keep chat history for'), '90');
    expect(onUpdate).toHaveBeenCalledWith({ historyRetentionDays: 90 });
    await user.selectOptions(screen.getByLabelText('Keep chat history for'), 'forever');
    expect(onUpdate).toHaveBeenLastCalledWith({ historyRetentionDays: null });
  });

  it('scrolls to and highlights the section a menu deep link asks for (BUG-09)', async () => {
    renderTab(DEFAULT_SETTINGS, { section: 'notifications', nonce: 1 });
    const section = document.getElementById('settings-notifications')!;
    await waitFor(() => expect(section.className).toContain('ring-2'));
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    expect(document.getElementById('settings-privacy')!.className).not.toContain('ring-2');
  });

  it('asks for confirmation before resetting the database', async () => {
    const user = userEvent.setup();
    renderTab();
    await user.click(screen.getByRole('button', { name: 'Reset Database' }));
    expect(onResetDatabase).not.toHaveBeenCalled();
    expect(screen.getByText('Erase all local data?')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText('Erase all local data?')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Reset Database' }));
    await user.click(screen.getByRole('button', { name: 'Reset Database' }));
    expect(onResetDatabase).toHaveBeenCalledTimes(1);
  });

  it('shows the hotkey status in words', () => {
    renderTab();
    expect(screen.getByText('Ctrl + Alt + G opens the chat bubble from anywhere.')).toBeInTheDocument();
  });
});
