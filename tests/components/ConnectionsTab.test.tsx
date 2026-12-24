// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ConnectionsTab } from '@renderer/dashboard/components/ConnectionsTab';
import { installGenieApi, makeConfigs, renderWithI18n, type GenieApiMock } from './genieApiMock';

/** N-17: ConnectionsTab (credential form, BUG-03 form preservation, vault banner, i18n). */
describe('ConnectionsTab', () => {
  let api: GenieApiMock;
  const vault = { available: true, mechanism: 'Windows DPAPI' };

  beforeEach(() => {
    api = installGenieApi({
      getModelCatalog: async () => null,
      saveProviderConnection: async () => ({ success: true, message: 'Connected to Anthropic.' }),
      testProviderConnection: async () => ({ success: true, message: 'OK', latencyMs: 120 }),
      disconnectProvider: async () => undefined,
    });
  });
  afterEach(cleanup);

  it('saves the typed key with the selected settings and shows the result', async () => {
    const user = userEvent.setup();
    let refreshed = 0;
    renderWithI18n(
      <ConnectionsTab configs={makeConfigs()} encryptionStatus={vault} isDark onRefresh={async () => void refreshed++} />
    );
    await user.type(screen.getByLabelText('API Key'), '  sk-ant-api03-abcdef  ');
    await user.type(screen.getByLabelText('Daily Budget Limit (Optional)'), '1500');
    await user.selectOptions(screen.getByLabelText('Reset Schedule'), 'daily_utc');
    await user.click(screen.getByRole('button', { name: 'Save & Connect' }));

    await waitFor(() => expect(api.saveProviderConnection).toHaveBeenCalledTimes(1));
    expect(api.saveProviderConnection.mock.calls[0][0]).toMatchObject({
      providerId: 'claude',
      authMethod: 'api_key',
      apiKey: 'sk-ant-api03-abcdef',
      customDailyLimit: 1500,
      resetScheduleType: 'daily_utc',
    });
    expect(await screen.findByRole('status')).toHaveTextContent('Connected to Anthropic.');
    expect(refreshed).toBe(1);
  });

  it('offers only the auth modes and fields the provider manifest declares (L-01)', async () => {
    const user = userEvent.setup();
    renderWithI18n(<ConnectionsTab configs={makeConfigs()} encryptionStatus={vault} isDark onRefresh={async () => undefined} />);
    const modes = () =>
      Array.from((screen.getByLabelText('Official Authentication Mode') as HTMLSelectElement).options).map((o) => o.value);

    expect(modes()).toEqual(['api_key', 'admin_api_key']);
    expect(screen.queryByLabelText('OpenAI Organization ID (Optional)')).toBeNull();

    await user.click(screen.getByRole('radio', { name: /Google Gemini/ }));
    expect(modes()).toEqual(['api_key', 'google_oauth_monitoring']);
    expect(screen.queryByLabelText('Google Cloud Project ID')).toBeNull();
    await user.selectOptions(screen.getByLabelText('Official Authentication Mode'), 'google_oauth_monitoring');
    expect(screen.getByLabelText('Google Cloud Project ID')).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: /OpenAI Codex/ }));
    expect(screen.getByLabelText('OpenAI Organization ID (Optional)')).toBeInTheDocument();
  });

  it('does not send an admin key typed before switching back to a plain API key (L-01)', async () => {
    const user = userEvent.setup();
    renderWithI18n(<ConnectionsTab configs={makeConfigs()} encryptionStatus={vault} isDark onRefresh={async () => undefined} />);
    await user.selectOptions(screen.getByLabelText('Official Authentication Mode'), 'admin_api_key');
    await user.type(screen.getByLabelText('Official Admin API Key (Org Usage Reports)'), 'sk-ant-admin-typed');
    await user.selectOptions(screen.getByLabelText('Official Authentication Mode'), 'api_key');
    await user.click(screen.getByRole('button', { name: 'Save & Connect' }));

    await waitFor(() => expect(api.saveProviderConnection).toHaveBeenCalledTimes(1));
    const payload = api.saveProviderConnection.mock.calls[0][0];
    expect(payload.authMethod).toBe('api_key');
    expect(payload.adminKey).toBeUndefined();
  });

  it('keeps unsaved edits when background polling hands in a new configs object (BUG-03)', async () => {
    const user = userEvent.setup();
    const props = { encryptionStatus: vault, isDark: true, onRefresh: async () => undefined };
    const { rerender } = renderWithI18n(<ConnectionsTab configs={makeConfigs()} {...props} />);
    await user.type(screen.getByLabelText('API Key'), 'sk-typed-not-saved');
    await user.type(screen.getByLabelText('Weekly Budget Limit (Optional)'), '9000');

    // A background refresh produces a fresh object with the same stored values.
    // (rerender keeps the I18nProvider wrapper, so the component stays mounted.)
    rerender(<ConnectionsTab configs={makeConfigs({ claude: { status: 'connected' } })} {...props} />);
    expect(screen.getByLabelText('API Key')).toHaveValue('sk-typed-not-saved');
    expect(screen.getByLabelText('Weekly Budget Limit (Optional)')).toHaveValue(9000);

    // Switching provider loads that provider's stored form.
    await user.click(screen.getByRole('radio', { name: /Google Gemini/ }));
    expect(screen.getByLabelText('API Key')).toHaveValue('');
    expect(screen.getByRole('radio', { name: /Google Gemini/ })).toHaveAttribute('aria-checked', 'true');
  });

  it('only enables Test and Disconnect when a key is stored, and disconnects', async () => {
    const user = userEvent.setup();
    const { unmount } = renderWithI18n(
      <ConnectionsTab configs={makeConfigs()} encryptionStatus={vault} isDark onRefresh={async () => undefined} />
    );
    expect(screen.getByRole('button', { name: 'Test Connection' })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Disconnect/ })).toBeDisabled();
    unmount();

    renderWithI18n(
      <ConnectionsTab
        configs={makeConfigs({ claude: { hasApiKey: true, maskedApiKey: 'sk-ant-…cdef', status: 'connected' } })}
        encryptionStatus={vault}
        isDark
        onRefresh={async () => undefined}
      />
    );
    // The stored key is only ever shown masked
    expect(screen.getAllByText(/sk-ant-…cdef/).length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: /Disconnect/ }));
    await waitFor(() => expect(api.disconnectProvider).toHaveBeenCalledWith('claude'));
    expect(await screen.findByRole('status')).toHaveTextContent('Disconnected Anthropic Claude and purged stored credentials.');
  });

  it('shows an alert, not the protection badge, when the OS vault is unavailable', () => {
    renderWithI18n(
      <ConnectionsTab
        configs={makeConfigs()}
        encryptionStatus={{ available: false, mechanism: 'unavailable' }}
        isDark
        onRefresh={async () => undefined}
      />
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Credential protection unavailable');
    expect(screen.queryByText(/Credential Protection Active/)).toBeNull();
  });

  it('renders in the selected UI language', () => {
    renderWithI18n(
      <ConnectionsTab configs={makeConfigs()} encryptionStatus={vault} isDark onRefresh={async () => undefined} />,
      'es'
    );
    expect(screen.getByRole('button', { name: 'Guardar y conectar' })).toBeInTheDocument();
    expect(screen.getByLabelText('Clave de API')).toBeInTheDocument();
  });
});
