import { z } from 'zod';
import { CURRENT_SCHEMA_VERSION, type SqliteDriver } from './sqlite-driver';

export interface StorageMigration {
  readonly version: number;
  readonly statements: readonly string[];
}

export const INITIAL_SCHEMA_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS local_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS local_manual_media (
    id TEXT NOT NULL,
    scope_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    tracking_format TEXT NOT NULL,
    title TEXT NOT NULL,
    total_units INTEGER,
    runtime_minutes REAL,
    last_chapter_label TEXT,
    release_status TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (scope_id, id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_local_manual_media_scope ON local_manual_media (scope_id)`,
  `CREATE TABLE IF NOT EXISTS user_media (
    id TEXT PRIMARY KEY,
    scope_id TEXT NOT NULL,
    media_id TEXT NOT NULL,
    media_kind TEXT NOT NULL,
    tracking_format TEXT NOT NULL,
    status TEXT NOT NULL,
    score INTEGER,
    is_favorite INTEGER NOT NULL,
    private_note TEXT,
    show_in_showcase INTEGER NOT NULL,
    active_run_id TEXT NOT NULL,
    run_count INTEGER NOT NULL,
    chapter_progress_json TEXT NOT NULL,
    revision INTEGER NOT NULL,
    updated_at TEXT NOT NULL,
    sync_state TEXT NOT NULL,
    is_manual INTEGER NOT NULL,
    snapshot_title TEXT NOT NULL,
    snapshot_poster_url TEXT,
    snapshot_total_units INTEGER,
    snapshot_release_status TEXT NOT NULL,
    snapshot_runtime_minutes REAL,
    conflict_payload_json TEXT,
    UNIQUE(scope_id, media_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_user_media_scope_status ON user_media (scope_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_user_media_scope_sync ON user_media (scope_id, sync_state)`,
  `CREATE TABLE IF NOT EXISTS user_unit_progress (
    id TEXT PRIMARY KEY,
    scope_id TEXT NOT NULL,
    media_id TEXT NOT NULL,
    unit_id TEXT NOT NULL,
    run_id TEXT NOT NULL,
    unit_type TEXT NOT NULL,
    runtime_minutes REAL,
    runtime_is_estimate INTEGER NOT NULL,
    completed_at TEXT NOT NULL,
    undone_at TEXT,
    action_id TEXT NOT NULL,
    UNIQUE(scope_id, media_id, run_id, unit_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_user_unit_progress_scope_media ON user_unit_progress (scope_id, media_id)`,
  `CREATE INDEX IF NOT EXISTS idx_user_unit_progress_scope_action ON user_unit_progress (scope_id, action_id)`,
  `CREATE TABLE IF NOT EXISTS tracking_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    action_id TEXT NOT NULL,
    scope_id TEXT NOT NULL,
    media_id TEXT NOT NULL,
    run_id TEXT NOT NULL,
    event_type TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    expected_revision INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE(scope_id, action_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_tracking_events_scope_media ON tracking_events (scope_id, media_id, id)`,
  `CREATE TABLE IF NOT EXISTS sync_outbox (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    action_id TEXT NOT NULL,
    scope_id TEXT NOT NULL,
    media_id TEXT NOT NULL,
    event_type TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    expected_revision INTEGER NOT NULL,
    status TEXT NOT NULL,
    attempt_count INTEGER NOT NULL,
    last_error TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(scope_id, action_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_sync_outbox_scope_status ON sync_outbox (scope_id, status, id)`,
  `CREATE TABLE IF NOT EXISTS local_profile (
    scope_id TEXT PRIMARY KEY,
    handle TEXT,
    display_name TEXT NOT NULL,
    bio TEXT,
    avatar_url TEXT,
    is_public INTEGER NOT NULL,
    show_stats INTEGER NOT NULL,
    show_showcase INTEGER NOT NULL,
    showcase_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
];

export const STORAGE_MIGRATIONS: readonly StorageMigration[] = [
  {
    version: CURRENT_SCHEMA_VERSION,
    statements: INITIAL_SCHEMA_STATEMENTS,
  },
];

const metaRowSchema = z.object({
  value: z.string(),
});

export async function getSchemaVersion(driver: SqliteDriver): Promise<number> {
  await driver.exec(
    `CREATE TABLE IF NOT EXISTS local_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
  );
  const raw = await driver.getFirst('SELECT value FROM local_meta WHERE key = ?', ['schema_version']);
  if (raw === null) {
    return 0;
  }
  const parsed = metaRowSchema.safeParse(raw);
  if (!parsed.success) {
    return 0;
  }
  const numeric = Number(parsed.data.value);
  return Number.isInteger(numeric) && numeric >= 0 ? numeric : 0;
}

export async function runMigrations(driver: SqliteDriver): Promise<number> {
  const currentVersion = await getSchemaVersion(driver);
  const pending = STORAGE_MIGRATIONS.filter((migration) => migration.version > currentVersion).sort(
    (left, right) => left.version - right.version,
  );

  let appliedVersion = currentVersion;

  for (const migration of pending) {
    await driver.withTransaction(async () => {
      for (const statement of migration.statements) {
        await driver.exec(statement);
      }
      const nowIso = new Date().toISOString();
      await driver.run(
        `INSERT OR REPLACE INTO local_meta (key, value, updated_at) VALUES (?, ?, ?)`,
        ['schema_version', String(migration.version), nowIso],
      );
    });
    appliedVersion = migration.version;
  }

  return appliedVersion;
}
