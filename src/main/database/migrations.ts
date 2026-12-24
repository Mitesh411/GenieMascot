import type { Database } from 'sql.js';

/**
 * N-11: versioned schema migrations tracked with `PRAGMA user_version`.
 *
 * Rules for adding a migration:
 * - Append a new entry with the next version number; never edit or reorder shipped ones.
 * - Each migration runs inside a transaction together with the `user_version` bump, so a
 *   failure leaves the database exactly as it was.
 * - Version 1 is the original schema. It uses `CREATE ... IF NOT EXISTS`, so databases created
 *   before this runner existed (user_version 0) upgrade without changes.
 */

export interface Migration {
  version: number;
  name: string;
  up: (db: Database) => void;
}

const BASE_SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS provider_configs (
    provider_id TEXT PRIMARY KEY,
    auth_method TEXT NOT NULL DEFAULT 'api_key',
    status TEXT NOT NULL DEFAULT 'disconnected',
    encrypted_api_key TEXT,
    encrypted_admin_key TEXT,
    masked_api_key TEXT,
    masked_admin_key TEXT,
    organization_id TEXT,
    project_id TEXT,
    model TEXT NOT NULL,
    custom_daily_limit REAL,
    custom_weekly_limit REAL,
    quota_unit TEXT NOT NULL DEFAULT 'requests',
    reset_schedule_type TEXT NOT NULL DEFAULT 'provider_header',
    reset_hour INTEGER NOT NULL DEFAULT 0,
    last_sync_at TEXT,
    last_error TEXT,
    health_latency_ms INTEGER,
    available_models_count INTEGER
  );

  CREATE TABLE IF NOT EXISTS usage_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    provider_id TEXT NOT NULL,
    recorded_at TEXT NOT NULL,
    requests_count INTEGER NOT NULL DEFAULT 0,
    input_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    total_tokens INTEGER NOT NULL DEFAULT 0,
    cost_usd REAL NOT NULL DEFAULT 0,
    provenance TEXT NOT NULL,
    source TEXT NOT NULL,
    model_name TEXT,
    metadata_json TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_usage_provider_date ON usage_records(provider_id, recorded_at);

  CREATE TABLE IF NOT EXISTS quota_snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    provider_id TEXT NOT NULL,
    captured_at TEXT NOT NULL,
    daily_used REAL,
    daily_limit REAL,
    daily_remaining REAL,
    weekly_used REAL,
    weekly_limit REAL,
    weekly_remaining REAL,
    unit TEXT NOT NULL DEFAULT 'requests',
    reset_at TEXT,
    provenance TEXT NOT NULL,
    provenance_detail TEXT NOT NULL,
    raw_headers_json TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_quota_provider_captured ON quota_snapshots(provider_id, captured_at);

  CREATE TABLE IF NOT EXISTS notification_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    provider_id TEXT NOT NULL,
    category TEXT NOT NULL,
    threshold INTEGER,
    dedupe_key TEXT,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    sent_at TEXT NOT NULL,
    acknowledged INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_notif_dedupe ON notification_history(dedupe_key, sent_at);

  CREATE TABLE IF NOT EXISTS chat_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    provider_id TEXT NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    tokens_used INTEGER NOT NULL DEFAULT 0,
    model_name TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_chat_provider ON chat_messages(provider_id, created_at);

  CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`;

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'base schema',
    up: (db) => db.run(BASE_SCHEMA_SQL),
  },
  {
    version: 2,
    name: 'conversations and optional chat encryption (N-07, N-10)',
    up: (db) => {
      db.run(`
        CREATE TABLE conversations (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          provider_id TEXT NOT NULL,
          title TEXT NOT NULL,
          title_encrypted INTEGER NOT NULL DEFAULT 0,
          origin TEXT NOT NULL DEFAULT 'chat',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX idx_conversations_provider_updated ON conversations(provider_id, updated_at);

        ALTER TABLE chat_messages ADD COLUMN conversation_id INTEGER;
        ALTER TABLE chat_messages ADD COLUMN encrypted INTEGER NOT NULL DEFAULT 0;
        CREATE INDEX idx_chat_conversation ON chat_messages(conversation_id, created_at);
        CREATE INDEX idx_chat_created ON chat_messages(created_at);
        CREATE INDEX idx_usage_recorded ON usage_records(recorded_at);

        -- Existing single-thread history becomes one conversation per provider.
        INSERT INTO conversations (provider_id, title, created_at, updated_at)
          SELECT provider_id, 'Earlier chat', MIN(created_at), MAX(created_at)
          FROM chat_messages GROUP BY provider_id;
        UPDATE chat_messages SET conversation_id = (
          SELECT c.id FROM conversations c WHERE c.provider_id = chat_messages.provider_id
        ) WHERE conversation_id IS NULL;
      `);
    },
  },
];

export const LATEST_SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;

export class MigrationError extends Error {
  constructor(
    public readonly version: number,
    public readonly migrationName: string,
    cause: unknown
  ) {
    super(
      `Database migration ${version} (${migrationName}) failed: ${
        cause instanceof Error ? cause.message : String(cause)
      }`
    );
    this.name = 'MigrationError';
  }
}

export class NewerSchemaError extends Error {
  constructor(
    public readonly found: number,
    public readonly supported: number
  ) {
    super(
      `This database was created by a newer version of AI Genie Mascot (schema ${found}; this version supports up to ${supported}).`
    );
    this.name = 'NewerSchemaError';
  }
}

export function getUserVersion(db: Database): number {
  const res = db.exec('PRAGMA user_version');
  return Number(res[0]?.values[0]?.[0] ?? 0);
}

export function pendingMigrations(db: Database, migrations: Migration[] = MIGRATIONS): Migration[] {
  const current = getUserVersion(db);
  return migrations.filter((m) => m.version > current).sort((a, b) => a.version - b.version);
}

/**
 * Applies every pending migration in order, each in its own transaction.
 * Throws NewerSchemaError for a database from a newer app version and MigrationError
 * (after rolling back) when a migration fails.
 */
export function runMigrations(
  db: Database,
  migrations: Migration[] = MIGRATIONS
): { from: number; to: number; applied: number[] } {
  const from = getUserVersion(db);
  const latest = migrations.reduce((max, m) => Math.max(max, m.version), 0);
  if (from > latest) throw new NewerSchemaError(from, latest);

  const applied: number[] = [];
  for (const migration of pendingMigrations(db, migrations)) {
    db.run('BEGIN');
    try {
      migration.up(db);
      // PRAGMA does not accept bound parameters; the version is a trusted integer.
      db.run(`PRAGMA user_version = ${Math.trunc(migration.version)}`);
      db.run('COMMIT');
      applied.push(migration.version);
    } catch (err) {
      try {
        db.run('ROLLBACK');
      } catch {
        // transaction may already be closed
      }
      throw new MigrationError(migration.version, migration.name, err);
    }
  }
  return { from, to: getUserVersion(db), applied };
}
