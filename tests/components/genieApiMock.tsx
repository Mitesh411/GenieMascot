import React from 'react';
import { vi } from 'vitest';
import { render } from '@testing-library/react';
import type { GenieIPCBridge, ProviderConnectionConfig, ProviderId, SupportedLanguage } from '@shared/types';
import { I18nProvider } from '@renderer/shared/i18n';

/**
 * N-17: a mocked `window.genieAPI` for React Testing Library tests. Every bridge method is a
 * vi.fn(); `on*` subscriptions record their listener so tests can emit events, and return an
 * unsubscribe function like the real preload.
 */
export type GenieApiMock = Record<string, ReturnType<typeof vi.fn>> & {
  emit: (event: string, payload: unknown) => void;
};

export function installGenieApi(overrides: Partial<Record<keyof GenieIPCBridge, unknown>> = {}): GenieApiMock {
  const listeners = new Map<string, Set<(payload: unknown) => void>>();
  const fns = new Map<string, ReturnType<typeof vi.fn>>();
  const base = {
    emit: (event: string, payload: unknown) => listeners.get(event)?.forEach((l) => l(payload)),
  };
  const api = new Proxy(base as GenieApiMock, {
    get(target, prop: string) {
      if (prop in target) return (target as Record<string, unknown>)[prop];
      if (!fns.has(prop)) {
        const override = (overrides as Record<string, unknown>)[prop];
        let fn: ReturnType<typeof vi.fn>;
        if (typeof override === 'function') fn = vi.fn(override as (...args: unknown[]) => unknown);
        else if (prop.startsWith('on')) {
          fn = vi.fn((listener: (payload: unknown) => void) => {
            if (!listeners.has(prop)) listeners.set(prop, new Set());
            listeners.get(prop)!.add(listener);
            return () => listeners.get(prop)?.delete(listener);
          });
        } else fn = vi.fn(async () => override);
        fns.set(prop, fn);
      }
      return fns.get(prop);
    },
  });
  (window as unknown as { genieAPI: unknown }).genieAPI = api;
  return api;
}

export function renderWithI18n(ui: React.ReactElement, lang: SupportedLanguage = 'en') {
  const Wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
    <I18nProvider lang={lang}>{children}</I18nProvider>
  );
  return render(ui, { wrapper: Wrapper });
}

export function makeConfig(providerId: ProviderId, over: Partial<ProviderConnectionConfig> = {}): ProviderConnectionConfig {
  return {
    providerId,
    authMethod: 'api_key',
    status: 'disconnected',
    hasApiKey: false,
    hasAdminKey: false,
    maskedApiKey: null,
    maskedAdminKey: null,
    organizationId: null,
    projectId: null,
    model: providerId === 'claude' ? 'claude-sonnet-4-5' : providerId === 'gemini' ? 'gemini-2.5-flash' : 'gpt-5-mini',
    customDailyLimit: null,
    customWeeklyLimit: null,
    quotaUnit: 'requests',
    resetScheduleType: 'provider_header',
    resetHour: 0,
    lastSyncAt: null,
    lastError: null,
    healthLatencyMs: null,
    availableModelsCount: null,
    ...over,
  };
}

export function makeConfigs(over: Partial<Record<ProviderId, Partial<ProviderConnectionConfig>>> = {}) {
  return {
    claude: makeConfig('claude', over.claude),
    gemini: makeConfig('gemini', over.gemini),
    codex: makeConfig('codex', over.codex),
  };
}
