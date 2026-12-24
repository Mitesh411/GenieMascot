import type {
  ChatMessage,
  ConversationOrigin,
  DashboardSnapshot,
  ManualUsageEntryInput,
  ProviderConnectionConfig,
  ProviderCredentialsInput,
  ProviderId,
} from '@shared/types';
import {
  chatPromptSchema,
  manualUsageEntrySchema,
  providerCredentialsInputSchema,
} from '@shared/schemas';
import type { DatabaseService, StoredProviderRow } from '@main/database/DatabaseService';
import { CredentialVault, VAULT_UNAVAILABLE_MESSAGE } from '@main/security/CredentialVault';
import { logger } from '@main/security/Logger';
import type { AnalyticsEngine } from '@main/analytics/AnalyticsEngine';
import type { NotificationManager } from '@main/notifications/NotificationManager';
import type { DecryptedProviderAuth, ProviderAdapter } from './BaseProvider';
import { ChatStore } from '@main/chat/ChatStore';
import { PROVIDER_IDS, mapProviders } from '@shared/providerRegistry';
import type { ProviderRegistry } from './ProviderRegistry';
import { createDefaultProviderRegistry } from './plugins';

export interface QuickChatOptions {
  /** N-07: conversation to continue; a new one is created when missing or invalid. */
  conversationId?: number | null;
  /** N-06: receives streamed reply text as it arrives. */
  onDelta?: (text: string) => void;
  origin?: ConversationOrigin;
  /** Title for a newly created conversation (defaults to the first prompt). */
  title?: string;
}

export interface QuickChatResult {
  success: boolean;
  reply?: ChatMessage;
  error?: string;
  usageRecorded?: { inputTokens: number; outputTokens: number };
  snapshot?: DashboardSnapshot;
  conversationId?: number;
  streamed?: boolean;
}
import {
  DEFAULT_MODELS,
  type ModelCatalog,
  type ProviderModelCatalog,
} from '@shared/modelCatalog';

const MODEL_CATALOG_KEY = 'model_catalog_v1';

export class ProviderManager {
  private adapters: Record<ProviderId, ProviderAdapter>;
  private syncInFlight = new Set<ProviderId>();
  private lastCacheAt = new Map<ProviderId, number>();
  public readonly chat: ChatStore;

  constructor(
    private db: DatabaseService,
    private vault: CredentialVault,
    private analytics: AnalyticsEngine,
    private notifications: NotificationManager,
    customAdapters?: Partial<Record<ProviderId, ProviderAdapter>>,
    chatStore?: ChatStore,
    registry?: ProviderRegistry
  ) {
    this.chat = chatStore ?? new ChatStore(db, vault);
    // L-01: adapters come from the plugin registry; tests may override single adapters.
    this.registry = registry ?? createDefaultProviderRegistry();
    this.adapters = this.registry.createAdapters(customAdapters);
  }

  public readonly registry: ProviderRegistry;

  private toPublicConfig(row: StoredProviderRow): ProviderConnectionConfig {
    return {
      providerId: row.providerId,
      authMethod: row.authMethod,
      status: row.status,
      hasApiKey: Boolean(row.encryptedApiKey),
      hasAdminKey: Boolean(row.encryptedAdminKey),
      maskedApiKey: row.maskedApiKey,
      maskedAdminKey: row.maskedAdminKey,
      organizationId: row.organizationId,
      projectId: row.projectId,
      model: row.model,
      customDailyLimit: row.customDailyLimit,
      customWeeklyLimit: row.customWeeklyLimit,
      quotaUnit: row.quotaUnit,
      resetScheduleType: row.resetScheduleType,
      resetHour: row.resetHour,
      lastSyncAt: row.lastSyncAt,
      lastError: row.lastError,
      healthLatencyMs: row.healthLatencyMs,
      availableModelsCount: row.availableModelsCount,
    };
  }

  private getDecryptedAuth(row: StoredProviderRow): DecryptedProviderAuth {
    return {
      providerId: row.providerId,
      authMethod: row.authMethod,
      apiKey: this.vault.decrypt(row.encryptedApiKey),
      adminKey: this.vault.decrypt(row.encryptedAdminKey),
      organizationId: row.organizationId,
      projectId: row.projectId,
      model: row.model,
    };
  }

  // --- R-11: live model catalog (cached in app_settings) ---

  private readStoredCatalog(): Partial<Record<ProviderId, { models: string[]; fetchedAt: string }>> {
    return (
      this.db.getSetting<Partial<Record<ProviderId, { models: string[]; fetchedAt: string }>>>(
        MODEL_CATALOG_KEY
      ) ?? {}
    );
  }

  private storeLiveModels(providerId: ProviderId, modelIds: string[] | undefined): void {
    if (!modelIds || modelIds.length === 0) return; // keep the last good list on failure
    const stored = this.readStoredCatalog();
    const prev = stored[providerId];
    const unchanged =
      prev && prev.models.length === modelIds.length && prev.models.every((m, i) => m === modelIds[i]);
    // Only write when the list changed, plus a daily refresh of fetchedAt, to avoid needless disk flushes.
    if (unchanged && Date.now() - Date.parse(prev.fetchedAt) < 24 * 60 * 60 * 1000) return;
    stored[providerId] = { models: modelIds, fetchedAt: new Date().toISOString() };
    this.db.setSetting(MODEL_CATALOG_KEY, stored);
  }

  private clearLiveModels(providerId: ProviderId): void {
    const stored = this.readStoredCatalog();
    if (!stored[providerId]) return;
    delete stored[providerId];
    this.db.setSetting(MODEL_CATALOG_KEY, stored);
  }

  /** Live list from the provider's Models API when known, otherwise the current default list. */
  public getModelCatalog(): ModelCatalog {
    const stored = this.readStoredCatalog();
    const catalog = {} as ModelCatalog;
    for (const id of PROVIDER_IDS) {
      const live = stored[id];
      const entry: ProviderModelCatalog =
        live && live.models.length > 0
          ? { models: live.models, source: 'live', fetchedAt: live.fetchedAt }
          : { models: DEFAULT_MODELS[id], source: 'default', fetchedAt: null };
      catalog[id] = entry;
    }
    return catalog;
  }

  public getAllConfigs(): Record<ProviderId, ProviderConnectionConfig> {
    const rows = this.db.getAllProviderRows();
    return mapProviders((id) => this.toPublicConfig(rows[id]));
  }

  public async saveConnection(
    rawInput: ProviderCredentialsInput
  ): Promise<{ success: boolean; config: ProviderConnectionConfig; message: string }> {
    const base = providerCredentialsInputSchema.parse(rawInput);
    const current = this.db.getProviderRow(base.providerId);

    // L-01: each provider's plugin narrows what it accepts (auth modes, secrets, ids, schedules).
    const checked = this.registry.parseCredentials(base);
    if (!checked.success) {
      logger.warn('Providers', `Rejected connection settings for ${base.providerId}: ${checked.message}`);
      return { success: false, config: this.toPublicConfig(current), message: checked.message };
    }
    const input = checked.data;

    // SEC-03: refuse to store keys when OS credential protection (DPAPI) is unavailable.
    const hasNewSecret = Boolean(input.apiKey) || Boolean(input.adminKey);
    if (hasNewSecret && !this.vault.isAvailable()) {
      logger.warn('Providers', `Refused to store credentials for ${input.providerId}: OS vault unavailable`);
      return {
        success: false,
        config: this.toPublicConfig(current),
        message: VAULT_UNAVAILABLE_MESSAGE,
      };
    }

    const updated: StoredProviderRow = {
      ...current,
      authMethod: input.authMethod,
      organizationId:
        input.organizationId !== undefined
          ? input.organizationId || null
          : current.organizationId,
      projectId: input.projectId !== undefined ? input.projectId || null : current.projectId,
      model: input.model || current.model,
      customDailyLimit:
        input.customDailyLimit !== undefined ? input.customDailyLimit : current.customDailyLimit,
      customWeeklyLimit:
        input.customWeeklyLimit !== undefined
          ? input.customWeeklyLimit
          : current.customWeeklyLimit,
      quotaUnit: input.quotaUnit ?? current.quotaUnit,
      resetScheduleType: input.resetScheduleType ?? current.resetScheduleType,
      resetHour: input.resetHour !== undefined ? input.resetHour : current.resetHour,
    };

    if (input.apiKey && input.apiKey.length > 0) {
      updated.encryptedApiKey = this.vault.encrypt(input.apiKey);
      updated.maskedApiKey = CredentialVault.maskSecret(input.apiKey);
    }

    if (input.adminKey && input.adminKey.length > 0) {
      updated.encryptedAdminKey = this.vault.encrypt(input.adminKey);
      updated.maskedAdminKey = CredentialVault.maskSecret(input.adminKey);
    }

    this.db.upsertProviderRow(updated);
    logger.info('Providers', `Saved encrypted credentials & settings for ${input.providerId}`);

    if (!updated.encryptedApiKey && !updated.encryptedAdminKey) {
      return {
        success: true,
        config: this.toPublicConfig(updated),
        message: 'Saved local quota limits and reset schedule.',
      };
    }

    // Immediately verify official API connection & sync usage
    const testResult = await this.testAndSyncProvider(input.providerId, true);
    const refreshed = this.db.getProviderRow(input.providerId);
    return {
      success: testResult.ok,
      config: this.toPublicConfig(refreshed),
      message: testResult.ok
        ? `Connected to ${this.adapters[input.providerId].displayName} (${testResult.latencyMs}ms).`
        : testResult.error ?? 'Connection check failed.',
    };
  }

  public disconnectProvider(providerId: ProviderId): void {
    const row = this.db.getProviderRow(providerId);
    this.db.upsertProviderRow({
      ...row,
      status: 'disconnected',
      encryptedApiKey: null,
      encryptedAdminKey: null,
      maskedApiKey: null,
      maskedAdminKey: null,
      organizationId: null,
      projectId: null,
      lastError: null,
      healthLatencyMs: null,
      availableModelsCount: null,
    });
    this.db.clearProviderQuotaSnapshots(providerId);
    this.clearLiveModels(providerId);
    this.lastCacheAt.delete(providerId);
    logger.info('Providers', `Disconnected and purged credentials & cached snapshots for ${providerId}`);
  }

  public async testConnection(
    providerId: ProviderId
  ): Promise<{ success: boolean; latencyMs: number | null; message: string }> {
    const row = this.db.getProviderRow(providerId);
    const auth = this.getDecryptedAuth(row);
    const res = await this.adapters[providerId].testConnection(auth);
    if (res.ok) this.storeLiveModels(providerId, res.modelIds);

    this.db.upsertProviderRow({
      ...row,
      status: res.ok
        ? 'connected'
        : res.isOffline
          ? 'offline'
          : res.authExpired
            ? 'expired'
            : 'error',
      healthLatencyMs: res.latencyMs,
      availableModelsCount: res.modelsCount,
      lastError: res.error,
      lastSyncAt: res.ok ? new Date().toISOString() : row.lastSyncAt,
    });

    return {
      success: res.ok,
      latencyMs: res.latencyMs,
      message: res.ok
        ? `Healthy (${res.latencyMs}ms${res.modelsCount ? `, ${res.modelsCount} models available` : ''})`
        : res.error ?? 'Connection test failed.',
    };
  }

  private async testAndSyncProvider(
    providerId: ProviderId,
    force = false
  ): Promise<{ ok: boolean; latencyMs: number; error: string | null }> {
    const row = this.db.getProviderRow(providerId);
    if (!row.encryptedApiKey && !row.encryptedAdminKey) {
      return { ok: false, latencyMs: 0, error: 'Provider not configured.' };
    }

    // Cache guard to avoid unnecessary API calls (30s minimum unless forced)
    const lastCached = this.lastCacheAt.get(providerId) ?? 0;
    if (!force && Date.now() - lastCached < 30_000) {
      return { ok: row.status === 'connected', latencyMs: row.healthLatencyMs ?? 0, error: row.lastError };
    }

    if (this.syncInFlight.has(providerId)) {
      return { ok: row.status === 'connected', latencyMs: row.healthLatencyMs ?? 0, error: null };
    }

    this.syncInFlight.add(providerId);
    try {
      const auth = this.getDecryptedAuth(row);
      const syncResult = await this.adapters[providerId].syncUsage(auth);
      this.storeLiveModels(providerId, syncResult.modelIds);

      this.db.upsertProviderRow({
        ...row,
        status: syncResult.ok
          ? 'connected'
          : syncResult.isOffline
            ? 'offline'
            : syncResult.authExpired
              ? 'expired'
              : 'error',
        healthLatencyMs: syncResult.latencyMs,
        availableModelsCount: syncResult.modelsCount ?? row.availableModelsCount,
        lastError: syncResult.error,
        lastSyncAt: syncResult.ok ? new Date().toISOString() : row.lastSyncAt,
      });

      // Only update quota snapshot when provider returned a fresh snapshot;
      // preserve previously cached usage when offline, rate-limited, or server down!
      if (syncResult.quotaSnapshot) {
        this.db.insertQuotaSnapshot(syncResult.quotaSnapshot);
      }

      if (syncResult.verifiedUsageRecords.length > 0) {
        const now = new Date();
        const start = new Date(now.getTime() - 8 * 24 * 60 * 60 * 1000).toISOString();
        this.db.replaceVerifiedUsageInRange(
          providerId,
          syncResult.verifiedUsageRecords[0].source,
          start,
          now.toISOString(),
          syncResult.verifiedUsageRecords
        );
      }

      this.lastCacheAt.set(providerId, Date.now());
      return {
        ok: syncResult.ok,
        latencyMs: syncResult.latencyMs,
        error: syncResult.error,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sync failed';
      logger.error('Providers', `Sync error for ${providerId}`, err);
      return { ok: false, latencyMs: 0, error: msg };
    } finally {
      this.syncInFlight.delete(providerId);
    }
  }

  private evaluateAndAttachNotifications(snapshot: DashboardSnapshot): DashboardSnapshot {
    const emitted = this.notifications.evaluateSnapshot(snapshot);
    if (emitted.length > 0) {
      snapshot.recentNotifications = this.db.getRecentNotifications(25);
    }
    return snapshot;
  }

  public async syncProvider(providerId: ProviderId, force = true): Promise<DashboardSnapshot> {
    await this.testAndSyncProvider(providerId, force);
    const snapshot = this.analytics.buildDashboardSnapshot();
    return this.evaluateAndAttachNotifications(snapshot);
  }

  public async syncAllConnected(force = false): Promise<DashboardSnapshot> {
    await Promise.all(PROVIDER_IDS.map((id) => this.testAndSyncProvider(id, force)));
    const snapshot = this.analytics.buildDashboardSnapshot();
    return this.evaluateAndAttachNotifications(snapshot);
  }

  public logManualUsage(rawInput: ManualUsageEntryInput): DashboardSnapshot {
    const input = manualUsageEntrySchema.parse(rawInput);
    this.db.insertUsageRecord({
      providerId: input.providerId,
      recordedAt: new Date().toISOString(),
      requestsCount: input.requestsCount,
      inputTokens: input.inputTokens,
      outputTokens: input.outputTokens,
      totalTokens: input.inputTokens + input.outputTokens,
      costUsd: input.costUsd ?? 0,
      provenance: 'local_estimated',
      source: 'manual_entry',
      modelName: input.modelName ?? null,
      metadataJson: JSON.stringify({ loggedManually: true }),
    });
    const snapshot = this.analytics.buildDashboardSnapshot();
    return this.evaluateAndAttachNotifications(snapshot);
  }

  /** N-03: explanation when the provider's monthly cap blocks Quick Chat, otherwise null. */
  public getQuickChatCapMessage(providerId: ProviderId): string | null {
    const budget = this.analytics.getBudget(providerId);
    if (!budget.blockQuickChatWhenExceeded) return null;
    const m = this.analytics.buildDashboardSnapshot().monthly.providers[providerId];
    if (!m.capReached) return null;
    const parts: string[] = [];
    if (m.budgetUsd !== null && m.estimatedCostUsd >= m.budgetUsd) {
      parts.push(`estimated spend $${m.estimatedCostUsd.toFixed(2)} of $${m.budgetUsd.toFixed(2)}`);
    }
    if (m.budgetTokens !== null && m.tokens >= m.budgetTokens) {
      parts.push(`${m.tokens.toLocaleString()} of ${m.budgetTokens.toLocaleString()} tokens`);
    }
    return `Monthly budget reached for ${m.name} (${parts.join(', ')}). Quick Chat is paused until next month; raise the budget or turn off the cap in Settings → Budgets & Caps.`;
  }

  public async sendQuickChat(
    providerId: ProviderId,
    rawPrompt: string,
    options: QuickChatOptions = {}
  ): Promise<QuickChatResult> {
    const parsed = chatPromptSchema.parse({ providerId, prompt: rawPrompt });

    // N-03: monthly cap. Only this app's Quick Chat can be paused; the provider account is not capped.
    const capMessage = this.getQuickChatCapMessage(parsed.providerId);
    if (capMessage) return { success: false, error: capMessage };

    const row = this.db.getProviderRow(parsed.providerId);
    const auth = this.getDecryptedAuth(row);

    // N-07: history and context come from one conversation, not the whole provider.
    const conversation = this.chat.resolveConversation(
      parsed.providerId,
      options.conversationId,
      options.origin ?? 'chat',
      options.title
    );
    const history = this.chat.getMessages(conversation.id, 16);
    this.chat.appendMessage(conversation.id, {
      providerId: parsed.providerId,
      role: 'user',
      content: parsed.prompt,
      tokensUsed: 0,
      modelName: row.model,
      createdAt: new Date().toISOString(),
    });
    if (history.length === 0) this.chat.autoTitle(conversation.id, parsed.prompt);

    const contextMessages = [
      ...history.slice(-10).map((m) => ({ role: m.role, content: m.content })),
      { role: 'user' as const, content: parsed.prompt },
    ];

    const result = await this.adapters[parsed.providerId].sendChat(
      auth,
      contextMessages,
      options.onDelta ? { onDelta: options.onDelta } : undefined
    );
    if (!result.ok) {
      if (result.authExpired) {
        // BUG-04: mark the provider expired, then immediately rebuild the dashboard and run the
        // notification rules so the auth-expiry alert fires now, not at the next poll.
        this.db.upsertProviderRow({
          ...this.db.getProviderRow(parsed.providerId),
          status: 'expired',
          lastError: result.error ?? 'Authentication expired',
        });
        this.lastCacheAt.delete(parsed.providerId);
        logger.warn('Providers', `Quick Chat auth rejected for ${parsed.providerId}; marked expired`);
        const snapshot = this.evaluateAndAttachNotifications(
          this.analytics.buildDashboardSnapshot()
        );
        return {
          success: false,
          error: result.error ?? 'Authentication expired.',
          snapshot,
          conversationId: conversation.id,
        };
      }
      return { success: false, error: result.error ?? 'Chat request failed.', conversationId: conversation.id };
    }

    const assistantMsg = this.chat.appendMessage(conversation.id, {
      providerId: parsed.providerId,
      role: 'assistant',
      content: result.replyText ?? '',
      tokensUsed: result.totalTokens,
      modelName: result.modelName ?? row.model,
      createdAt: new Date().toISOString(),
    });

    // Record real token usage from official API response as local_estimated (local app session usage)
    this.db.insertUsageRecord({
      providerId: parsed.providerId,
      recordedAt: new Date().toISOString(),
      requestsCount: 1,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      totalTokens: result.totalTokens,
      costUsd: result.estimatedCostUsd,
      provenance: 'local_estimated',
      source: 'quick_chat',
      modelName: result.modelName ?? row.model,
      metadataJson: JSON.stringify({ fromQuickChat: true, origin: options.origin ?? 'chat', streamed: Boolean(result.streamed) }),
    });

    // Save verified rate-limit headers if returned by provider
    if (result.rateLimitSnapshot) {
      this.db.insertQuotaSnapshot(result.rateLimitSnapshot);
    }

    const snapshot = this.evaluateAndAttachNotifications(
      this.analytics.buildDashboardSnapshot()
    );

    return {
      success: true,
      reply: assistantMsg,
      usageRecorded: {
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
      },
      snapshot,
      conversationId: conversation.id,
      streamed: Boolean(result.streamed),
    };
  }
}
