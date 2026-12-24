import fs from 'fs';
import path from 'path';
import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js';
import type {
  AuthMethod,
  ChatMessage,
  ConnectionStatus,
  DataProvenance,
  NotificationRecord,
  ProviderId,
  QuotaSnapshot,
  ResetScheduleType,
  UsageRecord,
  UsageUnit,
} from '@shared/types';
import { logger } from '@main/security/Logger';
import { DEFAULT_MODEL, LEGACY_DEFAULT_MODELS } from '@shared/modelCatalog';
import { LATEST_SCHEMA_VERSION, getUserVersion, pendingMigrations, runMigrations } from './migrations';

export interface StoredConversationRow {
  id: number;
  providerId: ProviderId;
  title: string;
  titleEncrypted: boolean;
  origin: 'chat' | 'quick_action' | 'bubble';
  createdAt: string;
  updatedAt: string;
  messageCount: number;
}

export interface StoredChatRow {
  id: number;
  providerId: ProviderId;
  conversationId: number | null;
  role: 'user' | 'assistant';
  content: string;
  encrypted: boolean;
  tokensUsed: number;
  modelName: string | null;
  createdAt: string;
}

export interface PruneResult {
  chatMessages: number;
  conversations: number;
  usageRecords: number;
  notifications: number;
}

export interface StoredProviderRow {
  providerId: ProviderId;
  authMethod: AuthMethod;
  status: ConnectionStatus;
  encryptedApiKey: string | null;
  encryptedAdminKey: string | null;
  maskedApiKey: string | null;
  maskedAdminKey: string | null;
  organizationId: string | null;
  projectId: string | null;
  model: string;
  customDailyLimit: number | null;
  customWeeklyLimit: number | null;
  quotaUnit: UsageUnit;
  resetScheduleType: ResetScheduleType;
  resetHour: number;
  lastSyncAt: string | null;
  lastError: string | null;
  healthLatencyMs: number | null;
  availableModelsCount: number | null;
}

const DEFAULT_PROVIDERS: Array<Omit<StoredProviderRow, 'encryptedApiKey' | 'encryptedAdminKey' | 'maskedApiKey' | 'maskedAdminKey' | 'organizationId' | 'projectId' | 'lastSyncAt' | 'lastError' | 'healthLatencyMs' | 'availableModelsCount'>> = [
  {
    providerId: 'claude',
    authMethod: 'api_key',
    status: 'disconnected',
    model: DEFAULT_MODEL.claude,
    customDailyLimit: null,
    customWeeklyLimit: null,
    quotaUnit: 'requests',
    resetScheduleType: 'provider_header',
    resetHour: 0,
  },
  {
    providerId: 'gemini',
    authMethod: 'api_key',
    status: 'disconnected',
    model: DEFAULT_MODEL.gemini,
    customDailyLimit: null,
    customWeeklyLimit: null,
    quotaUnit: 'requests',
    resetScheduleType: 'daily_pacific', // Gemini AI Studio RPD resets at midnight Pacific Time
    resetHour: 0,
  },
  {
    providerId: 'codex',
    authMethod: 'api_key',
    status: 'disconnected',
    model: DEFAULT_MODEL.codex,
    customDailyLimit: null,
    customWeeklyLimit: null,
    quotaUnit: 'requests',
    resetScheduleType: 'provider_header',
    resetHour: 0,
  },
];

export class DatabaseService {
  private sql: SqlJsStatic | null = null;
  private db: Database | null = null;
  private dbFilePath: string | null = null;
  private recoveredFromCorruption = false;
  private corruptionBackupPath: string | null = null;

  /** Debounce window for coalescing rapid writes into one disk flush. */
  public static readonly PERSIST_DEBOUNCE_MS = 500;
  private static readonly PERSIST_RETRY_MS = 5000;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private asyncWriteInFlight = false;
  private dirtyVersion = 0;
  private committedVersion = 0;

  public getRecoveryStatus(): { recovered: boolean; backupPath: string | null } {
    return {
      recovered: this.recoveredFromCorruption,
      backupPath: this.corruptionBackupPath,
    };
  }

  public async init(dbFilePath: string | null): Promise<void> {
    this.dbFilePath = dbFilePath;
    this.recoveredFromCorruption = false;
    this.corruptionBackupPath = null;
    const wasmPath = this.resolveWasmPath();
    this.sql = await initSqlJs({
      locateFile: () => wasmPath,
    });

    let loadedFromDisk = false;
    if (dbFilePath && fs.existsSync(dbFilePath)) {
      try {
        const fileBuffer = fs.readFileSync(dbFilePath);
        if (fileBuffer.length === 0) {
          throw new Error('SQLite database file is empty (0 bytes)');
        }
        const candidate = new this.sql.Database(fileBuffer);
        // Verify SQLite structural integrity
        const integrity = candidate.exec('PRAGMA integrity_check');
        const checkResult = String(integrity[0]?.values[0]?.[0] ?? '').toLowerCase();
        if (checkResult !== 'ok') {
          candidate.close();
          throw new Error(`SQLite integrity_check failed: ${checkResult}`);
        }
        this.db = candidate;
        loadedFromDisk = true;
        logger.info('Database', `Loaded SQLite database from ${dbFilePath}`);
      } catch (err) {
        logger.error('Database', 'Corrupted SQLite database detected; quarantining and recovering', err);
        this.quarantineCorruptFile(dbFilePath);
        this.db = new this.sql.Database();
        this.recoveredFromCorruption = true;
      }
    } else {
      this.db = new this.sql.Database();
      logger.info('Database', 'Initialized new SQLite database');
    }

    // N-11: migrations run outside the corruption handler. A failed migration rolls back and
    // throws (MigrationError / NewerSchemaError) without touching the file on disk, so a bug in
    // a migration can never be mistaken for corruption and quarantine the user's data.
    if (loadedFromDisk && dbFilePath && pendingMigrations(this.db).length > 0) {
      this.backupBeforeMigration(dbFilePath);
    }
    this.applySchema();
    this.seedDefaults();

    this.persist();
  }

  /** Copies the on-disk database before upgrading its schema (overwrites the previous copy). */
  private backupBeforeMigration(dbFilePath: string): void {
    try {
      const from = getUserVersion(this.ensureDb());
      const backupPath = `${dbFilePath}.v${from}.bak`;
      fs.copyFileSync(dbFilePath, backupPath);
      logger.info('Database', `Backed up schema v${from} database to ${backupPath} before migrating`);
    } catch (err) {
      logger.warn('Database', 'Could not back up database before migrating', err);
    }
  }

  public getSchemaVersion(): number {
    return getUserVersion(this.ensureDb());
  }

  public static readonly LATEST_SCHEMA_VERSION = LATEST_SCHEMA_VERSION;

  private quarantineCorruptFile(filePath: string): void {
    try {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const backupPath = `${filePath}.corrupt-${stamp}`;
      fs.renameSync(filePath, backupPath);
      this.corruptionBackupPath = backupPath;
      logger.warn('Database', `Quarantined corrupted database to ${backupPath}`);
    } catch (renameErr) {
      logger.error('Database', 'Failed to rename corrupt database; unlinking', renameErr);
      try {
        fs.unlinkSync(filePath);
      } catch {
        // ignore
      }
    }
  }

  public resetDatabase(): void {
    if (!this.sql) {
      throw new Error('DatabaseService not initialized.');
    }
    if (this.db) {
      this.db.close();
    }
    this.db = new this.sql.Database();
    this.recoveredFromCorruption = false;
    this.corruptionBackupPath = null;
    this.applySchema();
    this.seedDefaults();
    this.markDirty();
    this.persist();
    logger.info('Database', 'Database reset to clean initial state by user');
  }

  private resolveWasmPath(): string {
    const candidates = [
      process.resourcesPath ? path.join(process.resourcesPath, 'sql-wasm.wasm') : '',
      path.join(process.cwd(), 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm'),
      path.join(__dirname, '..', '..', 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm'),
      path.join(__dirname, '..', '..', '..', 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm'),
    ].filter(Boolean);

    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    }
    return candidates[0] ?? 'sql-wasm.wasm';
  }

  private ensureDb(): Database {
    if (!this.db) {
      throw new Error('DatabaseService not initialized. Call init() first.');
    }
    return this.db;
  }

  private applySchema(): void {
    // N-10: overwrite deleted/updated content instead of leaving it in free pages, so deleted
    // or newly encrypted chat text does not linger in the database file.
    this.ensureDb().run('PRAGMA secure_delete = ON');
    const result = runMigrations(this.ensureDb());
    if (result.applied.length > 0) {
      logger.info('Database', `Schema migrated v${result.from} -> v${result.to} (${result.applied.join(', ')})`);
    }
  }

  private seedDefaults(): void {
    const db = this.ensureDb();
    // R-11: move providers that were never configured off retired hard-coded default models.
    // Rows with stored keys keep whatever model the user chose.
    for (const def of DEFAULT_PROVIDERS) {
      for (const legacy of LEGACY_DEFAULT_MODELS[def.providerId]) {
        db.run(
          `UPDATE provider_configs SET model = ?
           WHERE provider_id = ? AND model = ? AND encrypted_api_key IS NULL AND encrypted_admin_key IS NULL`,
          [def.model, def.providerId, legacy]
        );
      }
    }
    for (const def of DEFAULT_PROVIDERS) {
      db.run(
        `INSERT OR IGNORE INTO provider_configs
         (provider_id, auth_method, status, model, custom_daily_limit, custom_weekly_limit, quota_unit, reset_schedule_type, reset_hour)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          def.providerId,
          def.authMethod,
          def.status,
          def.model,
          def.customDailyLimit,
          def.customWeeklyLimit,
          def.quotaUnit,
          def.resetScheduleType,
          def.resetHour,
        ]
      );
    }
  }

  // --- Persistence (PERF-01: debounced async flush + synchronous flush on demand) ---

  /** Records that the in-memory database has changed since the last disk commit. */
  private markDirty(): void {
    this.dirtyVersion++;
  }

  /**
   * Coalesces rapid writes into a single asynchronous disk flush after
   * `PERSIST_DEBOUNCE_MS`. Call `persist()` (synchronous) on shutdown / crash.
   */
  public schedulePersist(): void {
    if (!this.dbFilePath || !this.db) return;
    this.markDirty();
    // If an async write is in flight it re-arms the timer on completion.
    if (this.persistTimer || this.asyncWriteInFlight) return;
    this.armPersistTimer(DatabaseService.PERSIST_DEBOUNCE_MS);
  }

  /** True when in-memory changes have not yet been committed to disk. */
  public hasPendingWrites(): boolean {
    return this.dirtyVersion !== this.committedVersion;
  }

  private armPersistTimer(delayMs: number): void {
    if (this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      void this.flushAsync();
    }, delayMs);
    // Never keep the process (or a test runner) alive just for a pending flush.
    this.persistTimer.unref?.();
  }

  private clearPersistTimer(): void {
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
  }

  private async flushAsync(): Promise<void> {
    if (!this.dbFilePath || !this.db || !this.hasPendingWrites()) return;
    const targetPath = this.dbFilePath;
    const version = this.dirtyVersion;
    const tmpPath = `${targetPath}.async.tmp`;
    let retryDelay = DatabaseService.PERSIST_DEBOUNCE_MS;

    this.asyncWriteInFlight = true;
    try {
      const data = this.db.export();
      await fs.promises.mkdir(path.dirname(targetPath), { recursive: true });
      await fs.promises.writeFile(tmpPath, Buffer.from(data));
      if (this.committedVersion >= version || this.dbFilePath !== targetPath) {
        // A synchronous flush already committed newer (or equal) data while we were writing.
        await fs.promises.rm(tmpPath, { force: true });
      } else {
        // renameSync runs on the main thread, so it can never interleave with persist().
        fs.renameSync(tmpPath, targetPath);
        this.committedVersion = version;
      }
    } catch (err) {
      retryDelay = DatabaseService.PERSIST_RETRY_MS;
      logger.error('Database', 'Failed to asynchronously persist SQLite file', err);
    } finally {
      this.asyncWriteInFlight = false;
      if (this.db && this.hasPendingWrites()) {
        this.armPersistTimer(retryDelay);
      }
    }
  }

  /** Synchronous, atomic flush. Used on init, reset, settings writes, shutdown and crash. */
  public persist(): void {
    this.clearPersistTimer();
    if (!this.dbFilePath || !this.db) return;
    const version = this.dirtyVersion;
    try {
      const dir = path.dirname(this.dbFilePath);
      fs.mkdirSync(dir, { recursive: true });
      const data = this.db.export();
      const tmpPath = `${this.dbFilePath}.tmp`;
      fs.writeFileSync(tmpPath, Buffer.from(data));
      fs.renameSync(tmpPath, this.dbFilePath);
      this.committedVersion = version;
    } catch (err) {
      logger.error('Database', 'Failed to persist SQLite file', err);
    }
  }

  public close(): void {
    this.persist();
    this.clearPersistTimer();
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }

  // --- Settings ---
  public getSetting<T>(key: string): T | null {
    const db = this.ensureDb();
    const stmt = db.prepare('SELECT value_json FROM app_settings WHERE key = ?');
    stmt.bind([key]);
    try {
      if (stmt.step()) {
        const row = stmt.getAsObject();
        return JSON.parse(String(row.value_json)) as T;
      }
      return null;
    } finally {
      stmt.free();
    }
  }

  public setSetting(key: string, value: unknown): void {
    const db = this.ensureDb();
    db.run(
      `INSERT INTO app_settings (key, value_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      [key, JSON.stringify(value), new Date().toISOString()]
    );
    // User settings are low-frequency & must survive a crash: flush synchronously.
    this.markDirty();
    this.persist();
  }

  // --- Provider Configs ---
  public getProviderRow(providerId: ProviderId): StoredProviderRow {
    const db = this.ensureDb();
    const stmt = db.prepare('SELECT * FROM provider_configs WHERE provider_id = ?');
    stmt.bind([providerId]);
    try {
      if (!stmt.step()) {
        throw new Error(`Provider config missing for ${providerId}`);
      }
      return this.mapProviderRow(stmt.getAsObject());
    } finally {
      stmt.free();
    }
  }

  public getAllProviderRows(): Record<ProviderId, StoredProviderRow> {
    return {
      claude: this.getProviderRow('claude'),
      gemini: this.getProviderRow('gemini'),
      codex: this.getProviderRow('codex'),
    };
  }

  public upsertProviderRow(row: StoredProviderRow): void {
    const db = this.ensureDb();
    db.run(
      `UPDATE provider_configs SET
        auth_method = ?,
        status = ?,
        encrypted_api_key = ?,
        encrypted_admin_key = ?,
        masked_api_key = ?,
        masked_admin_key = ?,
        organization_id = ?,
        project_id = ?,
        model = ?,
        custom_daily_limit = ?,
        custom_weekly_limit = ?,
        quota_unit = ?,
        reset_schedule_type = ?,
        reset_hour = ?,
        last_sync_at = ?,
        last_error = ?,
        health_latency_ms = ?,
        available_models_count = ?
       WHERE provider_id = ?`,
      [
        row.authMethod,
        row.status,
        row.encryptedApiKey,
        row.encryptedAdminKey,
        row.maskedApiKey,
        row.maskedAdminKey,
        row.organizationId,
        row.projectId,
        row.model,
        row.customDailyLimit,
        row.customWeeklyLimit,
        row.quotaUnit,
        row.resetScheduleType,
        row.resetHour,
        row.lastSyncAt,
        row.lastError,
        row.healthLatencyMs,
        row.availableModelsCount,
        row.providerId,
      ]
    );
    this.schedulePersist();
  }

  private mapProviderRow(obj: Record<string, unknown>): StoredProviderRow {
    return {
      providerId: String(obj.provider_id) as ProviderId,
      authMethod: String(obj.auth_method) as AuthMethod,
      status: String(obj.status) as ConnectionStatus,
      encryptedApiKey: obj.encrypted_api_key ? String(obj.encrypted_api_key) : null,
      encryptedAdminKey: obj.encrypted_admin_key ? String(obj.encrypted_admin_key) : null,
      maskedApiKey: obj.masked_api_key ? String(obj.masked_api_key) : null,
      maskedAdminKey: obj.masked_admin_key ? String(obj.masked_admin_key) : null,
      organizationId: obj.organization_id ? String(obj.organization_id) : null,
      projectId: obj.project_id ? String(obj.project_id) : null,
      model: String(obj.model),
      customDailyLimit: obj.custom_daily_limit != null ? Number(obj.custom_daily_limit) : null,
      customWeeklyLimit: obj.custom_weekly_limit != null ? Number(obj.custom_weekly_limit) : null,
      quotaUnit: String(obj.quota_unit) as UsageUnit,
      resetScheduleType: String(obj.reset_schedule_type) as ResetScheduleType,
      resetHour: Number(obj.reset_hour ?? 0),
      lastSyncAt: obj.last_sync_at ? String(obj.last_sync_at) : null,
      lastError: obj.last_error ? String(obj.last_error) : null,
      healthLatencyMs: obj.health_latency_ms != null ? Number(obj.health_latency_ms) : null,
      availableModelsCount:
        obj.available_models_count != null ? Number(obj.available_models_count) : null,
    };
  }

  // --- Usage Records ---
  public insertUsageRecord(record: Omit<UsageRecord, 'id'>): number {
    const db = this.ensureDb();
    db.run(
      `INSERT INTO usage_records
       (provider_id, recorded_at, requests_count, input_tokens, output_tokens, total_tokens, cost_usd, provenance, source, model_name, metadata_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        record.providerId,
        record.recordedAt,
        record.requestsCount,
        record.inputTokens,
        record.outputTokens,
        record.totalTokens,
        record.costUsd,
        record.provenance,
        record.source,
        record.modelName,
        record.metadataJson,
      ]
    );
    const idResult = db.exec('SELECT last_insert_rowid() as id');
    const id = Number(idResult[0]?.values[0]?.[0] ?? 0);
    this.schedulePersist();
    return id;
  }

  public replaceVerifiedUsageInRange(
    providerId: ProviderId,
    source: UsageRecord['source'],
    startIso: string,
    endIso: string,
    records: Array<Omit<UsageRecord, 'id'>>
  ): void {
    const db = this.ensureDb();
    db.run(
      `DELETE FROM usage_records
       WHERE provider_id = ? AND source = ? AND recorded_at >= ? AND recorded_at <= ?`,
      [providerId, source, startIso, endIso]
    );
    for (const r of records) {
      db.run(
        `INSERT INTO usage_records
         (provider_id, recorded_at, requests_count, input_tokens, output_tokens, total_tokens, cost_usd, provenance, source, model_name, metadata_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          r.providerId,
          r.recordedAt,
          r.requestsCount,
          r.inputTokens,
          r.outputTokens,
          r.totalTokens,
          r.costUsd,
          r.provenance,
          r.source,
          r.modelName,
          r.metadataJson,
        ]
      );
    }
    this.schedulePersist();
  }

  public getUsageRecordsSince(sinceIso: string, providerId?: ProviderId): UsageRecord[] {
    const db = this.ensureDb();
    const sql = providerId
      ? 'SELECT * FROM usage_records WHERE recorded_at >= ? AND provider_id = ? ORDER BY recorded_at ASC'
      : 'SELECT * FROM usage_records WHERE recorded_at >= ? ORDER BY recorded_at ASC';
    const stmt = db.prepare(sql);
    stmt.bind(providerId ? [sinceIso, providerId] : [sinceIso]);
    const rows: UsageRecord[] = [];
    try {
      while (stmt.step()) {
        const o = stmt.getAsObject();
        rows.push({
          id: Number(o.id),
          providerId: String(o.provider_id) as ProviderId,
          recordedAt: String(o.recorded_at),
          requestsCount: Number(o.requests_count),
          inputTokens: Number(o.input_tokens),
          outputTokens: Number(o.output_tokens),
          totalTokens: Number(o.total_tokens),
          costUsd: Number(o.cost_usd),
          provenance: String(o.provenance) as Exclude<DataProvenance, 'unavailable'>,
          source: String(o.source) as UsageRecord['source'],
          modelName: o.model_name ? String(o.model_name) : null,
          metadataJson: o.metadata_json ? String(o.metadata_json) : null,
        });
      }
      return rows;
    } finally {
      stmt.free();
    }
  }

  public clearProviderQuotaSnapshots(providerId: ProviderId): void {
    const db = this.ensureDb();
    db.run('DELETE FROM quota_snapshots WHERE provider_id = ?', [providerId]);
    this.schedulePersist();
  }

  public clearAllUsageData(): void {
    const db = this.ensureDb();
    db.run('DELETE FROM usage_records');
    db.run('DELETE FROM quota_snapshots');
    db.run('DELETE FROM notification_history');
    this.schedulePersist();
  }

  // --- Quota Snapshots ---
  public insertQuotaSnapshot(snapshot: Omit<QuotaSnapshot, 'id'>): void {
    const db = this.ensureDb();
    db.run(
      `INSERT INTO quota_snapshots
       (provider_id, captured_at, daily_used, daily_limit, daily_remaining, weekly_used, weekly_limit, weekly_remaining, unit, reset_at, provenance, provenance_detail, raw_headers_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        snapshot.providerId,
        snapshot.capturedAt,
        snapshot.dailyUsed,
        snapshot.dailyLimit,
        snapshot.dailyRemaining,
        snapshot.weeklyUsed,
        snapshot.weeklyLimit,
        snapshot.weeklyRemaining,
        snapshot.unit,
        snapshot.resetAt,
        snapshot.provenance,
        snapshot.provenanceDetail,
        snapshot.rawHeadersJson ?? null,
      ]
    );
    // Prune older snapshots beyond latest 100 per provider
    db.run(
      `DELETE FROM quota_snapshots WHERE provider_id = ? AND id NOT IN (
        SELECT id FROM quota_snapshots WHERE provider_id = ? ORDER BY captured_at DESC LIMIT 100
      )`,
      [snapshot.providerId, snapshot.providerId]
    );
    this.schedulePersist();
  }

  public getLatestQuotaSnapshot(providerId: ProviderId): QuotaSnapshot | null {
    const db = this.ensureDb();
    const stmt = db.prepare(
      'SELECT * FROM quota_snapshots WHERE provider_id = ? ORDER BY captured_at DESC LIMIT 1'
    );
    stmt.bind([providerId]);
    try {
      if (!stmt.step()) return null;
      const o = stmt.getAsObject();
      return {
        id: Number(o.id),
        providerId: String(o.provider_id) as ProviderId,
        capturedAt: String(o.captured_at),
        dailyUsed: o.daily_used != null ? Number(o.daily_used) : null,
        dailyLimit: o.daily_limit != null ? Number(o.daily_limit) : null,
        dailyRemaining: o.daily_remaining != null ? Number(o.daily_remaining) : null,
        weeklyUsed: o.weekly_used != null ? Number(o.weekly_used) : null,
        weeklyLimit: o.weekly_limit != null ? Number(o.weekly_limit) : null,
        weeklyRemaining: o.weekly_remaining != null ? Number(o.weekly_remaining) : null,
        unit: String(o.unit) as UsageUnit,
        resetAt: o.reset_at ? String(o.reset_at) : null,
        provenance: String(o.provenance) as DataProvenance,
        provenanceDetail: String(o.provenance_detail),
        rawHeadersJson: o.raw_headers_json ? String(o.raw_headers_json) : null,
      };
    } finally {
      stmt.free();
    }
  }

  // --- Notifications ---
  public hasNotificationWithDedupeKey(dedupeKey: string): boolean {
    const db = this.ensureDb();
    const stmt = db.prepare(
      'SELECT 1 FROM notification_history WHERE dedupe_key = ? LIMIT 1'
    );
    stmt.bind([dedupeKey]);
    try {
      return stmt.step();
    } finally {
      stmt.free();
    }
  }

  public insertNotification(
    notif: Omit<NotificationRecord, 'id' | 'acknowledged'> & { dedupeKey?: string }
  ): NotificationRecord {
    const db = this.ensureDb();
    db.run(
      `INSERT INTO notification_history
       (provider_id, category, threshold, dedupe_key, title, message, sent_at, acknowledged)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0)`,
      [
        notif.providerId,
        notif.category,
        notif.threshold,
        notif.dedupeKey ?? null,
        notif.title,
        notif.message,
        notif.sentAt,
      ]
    );
    const idResult = db.exec('SELECT last_insert_rowid() as id');
    const id = Number(idResult[0]?.values[0]?.[0] ?? 0);
    this.schedulePersist();
    return {
      id,
      providerId: notif.providerId,
      category: notif.category,
      threshold: notif.threshold,
      title: notif.title,
      message: notif.message,
      sentAt: notif.sentAt,
      acknowledged: false,
    };
  }

  public getRecentNotifications(limit = 30): NotificationRecord[] {
    const db = this.ensureDb();
    const stmt = db.prepare(
      'SELECT * FROM notification_history ORDER BY sent_at DESC LIMIT ?'
    );
    stmt.bind([limit]);
    const list: NotificationRecord[] = [];
    try {
      while (stmt.step()) {
        const o = stmt.getAsObject();
        list.push({
          id: Number(o.id),
          providerId: String(o.provider_id) as NotificationRecord['providerId'],
          category: String(o.category) as NotificationRecord['category'],
          threshold: o.threshold != null ? Number(o.threshold) : null,
          title: String(o.title),
          message: String(o.message),
          sentAt: String(o.sent_at),
          acknowledged: Number(o.acknowledged) === 1,
        });
      }
      return list;
    } finally {
      stmt.free();
    }
  }

  public acknowledgeAllNotifications(): void {
    const db = this.ensureDb();
    db.run('UPDATE notification_history SET acknowledged = 1 WHERE acknowledged = 0');
    this.schedulePersist();
  }

  // --- Chat Messages ---
  /**
   * Inserts one chat message. `content` is stored as given; callers that encrypt (ChatStore)
   * pass ciphertext with `encrypted: true`.
   */
  public insertChatMessage(
    msg: Omit<ChatMessage, 'id'> & { conversationId?: number | null; encrypted?: boolean }
  ): ChatMessage {
    const db = this.ensureDb();
    db.run(
      `INSERT INTO chat_messages (provider_id, conversation_id, role, content, encrypted, tokens_used, model_name, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        msg.providerId,
        msg.conversationId ?? null,
        msg.role,
        msg.content,
        msg.encrypted ? 1 : 0,
        msg.tokensUsed,
        msg.modelName,
        msg.createdAt,
      ]
    );
    const idResult = db.exec('SELECT last_insert_rowid() as id');
    const id = Number(idResult[0]?.values[0]?.[0] ?? 0);
    if (msg.conversationId) {
      db.run('UPDATE conversations SET updated_at = ? WHERE id = ?', [msg.createdAt, msg.conversationId]);
    }
    this.schedulePersist();
    const { encrypted: _encrypted, ...rest } = msg;
    return { id, ...rest, conversationId: msg.conversationId ?? null };
  }

  private mapChatRow(o: Record<string, unknown>): StoredChatRow {
    return {
      id: Number(o.id),
      providerId: String(o.provider_id) as ProviderId,
      conversationId: o.conversation_id === null || o.conversation_id === undefined ? null : Number(o.conversation_id),
      role: String(o.role) as 'user' | 'assistant',
      content: String(o.content),
      encrypted: Number(o.encrypted ?? 0) === 1,
      tokensUsed: Number(o.tokens_used),
      modelName: o.model_name ? String(o.model_name) : null,
      createdAt: String(o.created_at),
    };
  }

  private queryChatRows(sql: string, params: Array<string | number>): StoredChatRow[] {
    const stmt = this.ensureDb().prepare(sql);
    stmt.bind(params);
    const list: StoredChatRow[] = [];
    try {
      while (stmt.step()) list.push(this.mapChatRow(stmt.getAsObject()));
      return list;
    } finally {
      stmt.free();
    }
  }

  /** Newest `limit` messages for a provider across conversations, oldest-first (raw storage form). */
  public getChatMessages(providerId: ProviderId, limit = 60): ChatMessage[] {
    // BUG-02: take the NEWEST `limit` rows, then return them oldest-first for display/context.
    // `id` breaks ties between messages saved within the same millisecond.
    return this.queryChatRows(
      `SELECT * FROM (
         SELECT * FROM chat_messages WHERE provider_id = ?
         ORDER BY created_at DESC, id DESC LIMIT ?
       ) ORDER BY created_at ASC, id ASC`,
      [providerId, limit]
    ).map(({ encrypted: _e, ...m }) => m);
  }

  /** Newest `limit` messages of one conversation, oldest-first, with the encryption flag. */
  public getConversationChatRows(conversationId: number, limit = 60): StoredChatRow[] {
    return this.queryChatRows(
      `SELECT * FROM (
         SELECT * FROM chat_messages WHERE conversation_id = ?
         ORDER BY created_at DESC, id DESC LIMIT ?
       ) ORDER BY created_at ASC, id ASC`,
      [conversationId, limit]
    );
  }

  /** Every message of a provider (or all providers), for search and re-encryption. */
  public getAllChatRows(providerId?: ProviderId): StoredChatRow[] {
    return providerId
      ? this.queryChatRows('SELECT * FROM chat_messages WHERE provider_id = ? ORDER BY created_at ASC, id ASC', [providerId])
      : this.queryChatRows('SELECT * FROM chat_messages ORDER BY created_at ASC, id ASC', []);
  }

  public updateChatMessageContent(id: number, content: string, encrypted: boolean): void {
    this.ensureDb().run('UPDATE chat_messages SET content = ?, encrypted = ? WHERE id = ?', [
      content,
      encrypted ? 1 : 0,
      id,
    ]);
    this.schedulePersist();
  }

  public clearChatMessages(providerId: ProviderId): void {
    const db = this.ensureDb();
    db.run('DELETE FROM chat_messages WHERE provider_id = ?', [providerId]);
    db.run('DELETE FROM conversations WHERE provider_id = ?', [providerId]);
    this.schedulePersist();
  }

  // --- Conversations (N-07) ---
  private mapConversationRow(o: Record<string, unknown>): StoredConversationRow {
    const origin = String(o.origin);
    return {
      id: Number(o.id),
      providerId: String(o.provider_id) as ProviderId,
      title: String(o.title),
      titleEncrypted: Number(o.title_encrypted ?? 0) === 1,
      origin: origin === 'quick_action' || origin === 'bubble' ? origin : 'chat',
      createdAt: String(o.created_at),
      updatedAt: String(o.updated_at),
      messageCount: Number(o.message_count ?? 0),
    };
  }

  private queryConversations(where: string, params: Array<string | number>): StoredConversationRow[] {
    const stmt = this.ensureDb().prepare(
      `SELECT c.*, (SELECT COUNT(*) FROM chat_messages m WHERE m.conversation_id = c.id) AS message_count
       FROM conversations c ${where}
       ORDER BY c.updated_at DESC, c.id DESC`
    );
    stmt.bind(params);
    const list: StoredConversationRow[] = [];
    try {
      while (stmt.step()) list.push(this.mapConversationRow(stmt.getAsObject()));
      return list;
    } finally {
      stmt.free();
    }
  }

  public createConversation(input: {
    providerId: ProviderId;
    title: string;
    titleEncrypted: boolean;
    origin: 'chat' | 'quick_action' | 'bubble';
    createdAt: string;
  }): StoredConversationRow {
    const db = this.ensureDb();
    db.run(
      `INSERT INTO conversations (provider_id, title, title_encrypted, origin, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [input.providerId, input.title, input.titleEncrypted ? 1 : 0, input.origin, input.createdAt, input.createdAt]
    );
    const id = Number(db.exec('SELECT last_insert_rowid() as id')[0]?.values[0]?.[0] ?? 0);
    this.schedulePersist();
    return { id, ...input, updatedAt: input.createdAt, messageCount: 0 };
  }

  public listConversations(providerId?: ProviderId): StoredConversationRow[] {
    return providerId ? this.queryConversations('WHERE c.provider_id = ?', [providerId]) : this.queryConversations('', []);
  }

  public getConversation(id: number): StoredConversationRow | null {
    return this.queryConversations('WHERE c.id = ?', [id])[0] ?? null;
  }

  public updateConversationTitle(id: number, title: string, encrypted: boolean): void {
    this.ensureDb().run('UPDATE conversations SET title = ?, title_encrypted = ? WHERE id = ?', [
      title,
      encrypted ? 1 : 0,
      id,
    ]);
    this.schedulePersist();
  }

  public deleteConversation(id: number): void {
    const db = this.ensureDb();
    db.run('DELETE FROM chat_messages WHERE conversation_id = ?', [id]);
    db.run('DELETE FROM conversations WHERE id = ?', [id]);
    this.schedulePersist();
  }

  /** Rebuilds the database file so no stale pages (e.g. pre-encryption plaintext) remain. */
  public vacuum(): void {
    this.ensureDb().run('VACUUM');
    this.markDirty();
    this.persist();
  }

  /** Deletes the `*.v<N>.bak` copies written before schema migrations. Returns how many. */
  public removeMigrationBackups(): number {
    if (!this.dbFilePath) return 0;
    const dir = path.dirname(this.dbFilePath);
    const base = path.basename(this.dbFilePath);
    let removed = 0;
    try {
      for (const name of fs.readdirSync(dir)) {
        if (name.startsWith(`${base}.v`) && name.endsWith('.bak')) {
          fs.rmSync(path.join(dir, name), { force: true });
          removed++;
        }
      }
    } catch (err) {
      logger.warn('Database', 'Could not remove migration backups', err);
    }
    return removed;
  }

  // --- Retention (N-10 / PERF-05) ---
  /**
   * Deletes chat messages and usage records older than the given cutoffs, removes conversations
   * left empty by that, and keeps only the newest `keepNotifications` notification rows.
   */
  public pruneHistory(cutoffs: {
    chatBeforeIso: string | null;
    usageBeforeIso: string | null;
    keepNotifications: number;
  }): PruneResult {
    const db = this.ensureDb();
    const count = (sql: string, params: Array<string | number> = []) => {
      const stmt = db.prepare(sql);
      stmt.bind(params);
      try {
        return stmt.step() ? Number(stmt.get()[0] ?? 0) : 0;
      } finally {
        stmt.free();
      }
    };
    const result: PruneResult = { chatMessages: 0, conversations: 0, usageRecords: 0, notifications: 0 };

    if (cutoffs.chatBeforeIso) {
      result.chatMessages = count('SELECT COUNT(*) FROM chat_messages WHERE created_at < ?', [cutoffs.chatBeforeIso]);
      db.run('DELETE FROM chat_messages WHERE created_at < ?', [cutoffs.chatBeforeIso]);
      result.conversations = count(
        'SELECT COUNT(*) FROM conversations c WHERE NOT EXISTS (SELECT 1 FROM chat_messages m WHERE m.conversation_id = c.id) AND c.updated_at < ?',
        [cutoffs.chatBeforeIso]
      );
      db.run(
        'DELETE FROM conversations WHERE NOT EXISTS (SELECT 1 FROM chat_messages m WHERE m.conversation_id = conversations.id) AND updated_at < ?',
        [cutoffs.chatBeforeIso]
      );
    }
    if (cutoffs.usageBeforeIso) {
      result.usageRecords = count('SELECT COUNT(*) FROM usage_records WHERE recorded_at < ?', [cutoffs.usageBeforeIso]);
      db.run('DELETE FROM usage_records WHERE recorded_at < ?', [cutoffs.usageBeforeIso]);
    }
    const keep = Math.max(0, Math.trunc(cutoffs.keepNotifications));
    result.notifications = Math.max(0, count('SELECT COUNT(*) FROM notification_history') - keep);
    if (result.notifications > 0) {
      db.run(
        `DELETE FROM notification_history WHERE id NOT IN (
           SELECT id FROM notification_history ORDER BY sent_at DESC, id DESC LIMIT ?
         )`,
        [keep]
      );
    }
    if (result.chatMessages + result.conversations + result.usageRecords + result.notifications > 0) {
      this.schedulePersist();
    }
    return result;
  }
}
