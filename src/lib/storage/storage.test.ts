import { ExpoSqliteDriver, type ExpoSqliteDatabaseLike } from './expo-sqlite-adapter';
import { z } from 'zod';
import { setObservabilitySink, type ObservabilitySink } from '@/lib/observability';
import {
  CURRENT_SCHEMA_VERSION,
  DeferredNativeSqliteDriver,
  INITIAL_SCHEMA_STATEMENTS,
  MemorySqliteDriver,
  StorageInitializationError,
  createUuid,
  getSchemaVersion,
  isValidUuid,
  runMigrations,
  type StorageHealthState,
} from './index';

const countRowSchema = z.object({
  total: z.number(),
});

const userMediaRowSchema = z.object({
  id: z.string(),
  scope_id: z.string(),
  media_id: z.string(),
  status: z.string(),
});

describe('SQLite storage layer', () => {
  it('runs migrations idempotently and tracks schema version', async () => {
    const driver = new MemorySqliteDriver();
    expect(await getSchemaVersion(driver)).toBe(0);

    const firstVersion = await runMigrations(driver);
    expect(firstVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(await getSchemaVersion(driver)).toBe(CURRENT_SCHEMA_VERSION);

    const secondVersion = await runMigrations(driver);
    expect(secondVersion).toBe(CURRENT_SCHEMA_VERSION);
  });

  it('enforces unique constraints on user_media and tracking_events', async () => {
    const driver = new MemorySqliteDriver();
    await runMigrations(driver);

    const now = '2026-01-01T00:00:00.000Z';
    await driver.run(
      `INSERT INTO user_media (
        id, scope_id, media_id, media_kind, tracking_format, status, score,
        is_favorite, private_note, show_in_showcase, active_run_id, run_count,
        chapter_progress_json, revision, updated_at, sync_state, is_manual,
        snapshot_title, snapshot_poster_url, snapshot_total_units,
        snapshot_release_status, snapshot_runtime_minutes, conflict_payload_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        'um-1',
        'guest',
        'media-1',
        'movie',
        'movie',
        'planned',
        null,
        0,
        null,
        0,
        'run-1',
        1,
        '{"mode":"units","completedUnitIds":[],"volumeCount":0}',
        0,
        now,
        'local',
        0,
        'Test Movie',
        null,
        1,
        'completed',
        100,
        null,
      ],
    );

    await expect(
      driver.run(
        `INSERT INTO user_media (
          id, scope_id, media_id, media_kind, tracking_format, status, score,
          is_favorite, private_note, show_in_showcase, active_run_id, run_count,
          chapter_progress_json, revision, updated_at, sync_state, is_manual,
          snapshot_title, snapshot_poster_url, snapshot_total_units,
          snapshot_release_status, snapshot_runtime_minutes, conflict_payload_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          'um-2',
          'guest',
          'media-1',
          'movie',
          'movie',
          'inProgress',
          null,
          0,
          null,
          0,
          'run-1',
          1,
          '{"mode":"units","completedUnitIds":[],"volumeCount":0}',
          0,
          now,
          'local',
          0,
          'Test Movie',
          null,
          1,
          'completed',
          100,
          null,
        ],
      ),
    ).rejects.toThrow(/UNIQUE constraint failed/);

    await driver.run(
      `INSERT INTO tracking_events (
        action_id, scope_id, media_id, run_id, event_type,
        payload_json, payload_hash, expected_revision, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ['act-1', 'user:a', 'media-1', 'run-1', 'add', '{}', 'hash-1', 0, now],
    );

    await expect(
      driver.run(
        `INSERT INTO tracking_events (
          action_id, scope_id, media_id, run_id, event_type,
          payload_json, payload_hash, expected_revision, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ['act-1', 'user:a', 'media-1', 'run-1', 'add', '{}', 'hash-1', 0, now],
      ),
    ).rejects.toThrow(/UNIQUE constraint failed/);

    const otherScopeResult = await driver.run(
      `INSERT INTO tracking_events (
        action_id, scope_id, media_id, run_id, event_type,
        payload_json, payload_hash, expected_revision, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ['act-1', 'user:b', 'media-1', 'run-1', 'add', '{}', 'hash-1', 0, now],
    );
    expect(otherScopeResult.changes).toBe(1);
  });

  it('rolls back all writes when a transaction fails', async () => {
    const driver = new MemorySqliteDriver();
    await runMigrations(driver);

    const now = '2026-01-01T00:00:00.000Z';

    await expect(
      driver.withTransaction(async () => {
        await driver.run(
          `INSERT INTO local_profile (
            scope_id, handle, display_name, bio, avatar_url,
            is_public, show_stats, show_showcase, showcase_json, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ['guest', null, 'Guest User', null, null, 0, 0, 0, '[]', now],
        );
        throw new Error('Simulated crash mid-transaction');
      }),
    ).rejects.toThrow('Simulated crash mid-transaction');

    const rawCount = await driver.getFirst('SELECT COUNT(*) AS total FROM local_profile');
    const parsed = countRowSchema.parse(rawCount);
    expect(parsed.total).toBe(0);
  });

  it('persists and restores database state across cold reopen snapshot', async () => {
    const driver = new MemorySqliteDriver();
    await runMigrations(driver);

    const now = '2026-01-01T00:00:00.000Z';
    await driver.run(
      `INSERT INTO user_media (
        id, scope_id, media_id, media_kind, tracking_format, status, score,
        is_favorite, private_note, show_in_showcase, active_run_id, run_count,
        chapter_progress_json, revision, updated_at, sync_state, is_manual,
        snapshot_title, snapshot_poster_url, snapshot_total_units,
        snapshot_release_status, snapshot_runtime_minutes, conflict_payload_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        'um-1',
        'guest',
        'media-10',
        'anime',
        'episode',
        'inProgress',
        85,
        1,
        'Great arc',
        0,
        'run-1',
        1,
        '{"mode":"units","completedUnitIds":[],"volumeCount":0}',
        2,
        now,
        'local',
        0,
        'Sky Chronicle',
        null,
        24,
        'completed',
        24,
        null,
      ],
    );

    const snapshot = driver.serializeSnapshot();
    await driver.close();

    await expect(driver.getAll('SELECT * FROM user_media')).rejects.toThrow(/closed/);

    const reopened = MemorySqliteDriver.fromSnapshot(snapshot);
    expect(await getSchemaVersion(reopened)).toBe(CURRENT_SCHEMA_VERSION);
    const row = await reopened.getFirst(
      'SELECT id, scope_id, media_id, status FROM user_media WHERE scope_id = ? AND media_id = ?',
      ['guest', 'media-10'],
    );
    const parsed = userMediaRowSchema.parse(row);
    expect(parsed).toEqual({
      id: 'um-1',
      scope_id: 'guest',
      media_id: 'media-10',
      status: 'inProgress',
    });
  });
});

describe('DeferredNativeSqliteDriver', () => {
  afterEach(() => {
    setObservabilitySink(null);
  });

  it('surfaces StorageInitializationError without falling back to memory and recovers on retryOpen', async () => {
    const capturedContexts: string[] = [];
    const sink: ObservabilitySink = {
      captureError: (context) => {
        capturedContexts.push(context);
      },
      captureEvent: () => undefined,
    };
    setObservabilitySink(sink);

    let shouldFail = true;
    const backingMemoryDriver = new MemorySqliteDriver();
    const driver = new DeferredNativeSqliteDriver('mangux.db', async () => {
      if (shouldFail) {
        throw new Error('Disk locked');
      }
      return backingMemoryDriver;
    });

    const observedStates: StorageHealthState[] = [];
    const unsubscribe = driver.subscribeHealth((state) => {
      observedStates.push(state);
    });

    expect(driver.getHealthState()).toEqual({ status: 'idle', error: null });

    await expect(driver.getAll('SELECT 1')).rejects.toBeInstanceOf(StorageInitializationError);

    expect(capturedContexts).toEqual(['storage.open']);
    expect(driver.getHealthState()).toEqual({
      status: 'error',
      error: {
        kind: 'storage',
        messageKey: 'errors:storage',
        retryable: false,
      },
    });
    expect(observedStates).toEqual([
      {
        status: 'error',
        error: {
          kind: 'storage',
          messageKey: 'errors:storage',
          retryable: false,
        },
      },
    ]);

    shouldFail = false;
    await expect(driver.retryOpen()).resolves.toBeUndefined();

    expect(driver.getHealthState()).toEqual({ status: 'ready', error: null });
    expect(observedStates[observedStates.length - 1]).toEqual({
      status: 'ready',
      error: null,
    });

    await runMigrations(driver);
    expect(await getSchemaVersion(driver)).toBe(CURRENT_SCHEMA_VERSION);

    unsubscribe();
    await driver.close();
    expect(driver.getHealthState()).toEqual({ status: 'idle', error: null });
  });
});

describe('UUID helper', () => {
  it('generates valid RFC 4122 v4 UUIDs and validates UUID strings', () => {
    const generated = createUuid();
    expect(isValidUuid(generated)).toBe(true);
    expect(generated).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    expect(isValidUuid('not-a-uuid')).toBe(false);
    expect(isValidUuid('12345678-1234-4123-8123-1234567890ab')).toBe(true);
  });
});

const v2UserMediaRowSchema = z.object({
  id: z.string(),
  scope_id: z.string(),
  media_id: z.string(),
  status: z.string(),
  score: z.number().nullable(),
  private_note: z.string().nullable(),
  updated_at: z.string(),
  last_progress_at: z.string().nullable(),
  snapshot_title: z.string(),
});

describe('SQLite v1 -> v2 migration and MemorySqliteDriver SQL upgrades', () => {
  it('upgrades a populated v1 database to v2 with zero data loss and backfills last_progress_at', async () => {
    const driver = new MemorySqliteDriver();
    for (const statement of INITIAL_SCHEMA_STATEMENTS) {
      await driver.exec(statement);
    }
    await driver.run(
      `INSERT OR REPLACE INTO local_meta (key, value, updated_at) VALUES (?, ?, ?)`,
      ['schema_version', '1', '2026-01-01T00:00:00.000Z'],
    );
    expect(await getSchemaVersion(driver)).toBe(1);

    await driver.run(
      `INSERT INTO user_media (
        id, scope_id, media_id, media_kind, tracking_format, status, score,
        is_favorite, private_note, show_in_showcase, active_run_id, run_count,
        chapter_progress_json, revision, updated_at, sync_state, is_manual,
        snapshot_title, snapshot_poster_url, snapshot_total_units,
        snapshot_release_status, snapshot_runtime_minutes, conflict_payload_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        'um-v1-1',
        'user:11111111-1111-4111-8111-111111111111',
        'media-v1-a',
        'anime',
        'episode',
        'inProgress',
        92,
        1,
        'Best season finale',
        1,
        'run-1',
        1,
        '{"mode":"units","completedUnitIds":["ep-1","ep-2"],"volumeCount":0}',
        3,
        '2026-01-10T12:00:00.000Z',
        'synced',
        0,
        'Alpha Odyssey',
        null,
        24,
        'completed',
        24,
        null,
      ],
    );
    await driver.run(
      `INSERT INTO user_media (
        id, scope_id, media_id, media_kind, tracking_format, status, score,
        is_favorite, private_note, show_in_showcase, active_run_id, run_count,
        chapter_progress_json, revision, updated_at, sync_state, is_manual,
        snapshot_title, snapshot_poster_url, snapshot_total_units,
        snapshot_release_status, snapshot_runtime_minutes, conflict_payload_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        'um-v1-2',
        'user:11111111-1111-4111-8111-111111111111',
        'media-v1-b',
        'manga',
        'chapter',
        'completed',
        88,
        0,
        'Finished reading',
        0,
        'run-2',
        1,
        '{"mode":"chapters","completedUnitIds":[],"volumeCount":10}',
        5,
        '2026-01-05T08:30:00.000Z',
        'pending',
        0,
        'beta chronicle',
        null,
        120,
        'completed',
        null,
        null,
      ],
    );

    await driver.run(
      `INSERT INTO user_unit_progress (
        id, scope_id, media_id, unit_id, run_id, unit_type,
        runtime_minutes, runtime_is_estimate, completed_at, undone_at, action_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        'uup-1',
        'user:11111111-1111-4111-8111-111111111111',
        'media-v1-a',
        'ep-1',
        'run-1',
        'episode',
        24,
        0,
        '2026-01-10T11:30:00.000Z',
        null,
        'act-uup-1',
      ],
    );

    await driver.run(
      `INSERT INTO tracking_events (
        action_id, scope_id, media_id, run_id, event_type,
        payload_json, payload_hash, expected_revision, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        'act-evt-1',
        'user:11111111-1111-4111-8111-111111111111',
        'media-v1-a',
        'run-1',
        'unit_complete',
        '{"unitId":"ep-1"}',
        'hash-evt-1',
        2,
        '2026-01-10T11:30:00.000Z',
      ],
    );

    await driver.run(
      `INSERT INTO sync_outbox (
        action_id, scope_id, media_id, event_type, payload_json, payload_hash,
        expected_revision, status, attempt_count, last_error, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        'act-out-1',
        'user:11111111-1111-4111-8111-111111111111',
        'media-v1-b',
        'set_status',
        '{"status":"completed"}',
        'hash-out-1',
        4,
        'pending',
        1,
        null,
        '2026-01-05T08:30:00.000Z',
        '2026-01-05T08:30:00.000Z',
      ],
    );

    const upgradedVersion = await runMigrations(driver);
    expect(upgradedVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(await getSchemaVersion(driver)).toBe(CURRENT_SCHEMA_VERSION);

    const rows = await driver.getAll(
      `SELECT id, scope_id, media_id, status, score, private_note, updated_at, last_progress_at, snapshot_title
       FROM user_media
       WHERE scope_id = ?
       ORDER BY id ASC`,
      ['user:11111111-1111-4111-8111-111111111111'],
    );
    const parsedRows = z.array(v2UserMediaRowSchema).parse(rows);
    expect(parsedRows).toEqual([
      {
        id: 'um-v1-1',
        scope_id: 'user:11111111-1111-4111-8111-111111111111',
        media_id: 'media-v1-a',
        status: 'inProgress',
        score: 92,
        private_note: 'Best season finale',
        updated_at: '2026-01-10T12:00:00.000Z',
        last_progress_at: '2026-01-10T12:00:00.000Z',
        snapshot_title: 'Alpha Odyssey',
      },
      {
        id: 'um-v1-2',
        scope_id: 'user:11111111-1111-4111-8111-111111111111',
        media_id: 'media-v1-b',
        status: 'completed',
        score: 88,
        private_note: 'Finished reading',
        updated_at: '2026-01-05T08:30:00.000Z',
        last_progress_at: '2026-01-05T08:30:00.000Z',
        snapshot_title: 'beta chronicle',
      },
    ]);

    const unitCount = countRowSchema.parse(
      await driver.getFirst('SELECT COUNT(*) AS total FROM user_unit_progress'),
    );
    const eventCount = countRowSchema.parse(
      await driver.getFirst('SELECT COUNT(*) AS total FROM tracking_events'),
    );
    const outboxCount = countRowSchema.parse(
      await driver.getFirst('SELECT COUNT(*) AS total FROM sync_outbox'),
    );
    expect(unitCount.total).toBe(1);
    expect(eventCount.total).toBe(1);
    expect(outboxCount.total).toBe(1);

    await driver.run(`UPDATE user_media SET last_progress_at = ? WHERE id = ?`, [
      '2026-02-01T00:00:00.000Z',
      'um-v1-1',
    ]);
    expect(await runMigrations(driver)).toBe(CURRENT_SCHEMA_VERSION);
    const afterReRun = v2UserMediaRowSchema.parse(
      await driver.getFirst(
        `SELECT id, scope_id, media_id, status, score, private_note, updated_at, last_progress_at, snapshot_title
         FROM user_media WHERE id = ?`,
        ['um-v1-1'],
      ),
    );
    expect(afterReRun.last_progress_at).toBe('2026-02-01T00:00:00.000Z');
  });

  it('supports ALTER TABLE, LIKE, LOWER() LIKE, NOT IN, ORDER BY COALESCE/COLLATE NOCASE, LIMIT/OFFSET, and column UPDATE', async () => {
    const driver = new MemorySqliteDriver();
    await driver.exec(`CREATE TABLE items (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      status TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`);
    await driver.run(`INSERT INTO items (id, title, status, updated_at) VALUES (?, ?, ?, ?)`, [
      '1',
      'alpha.one',
      'inProgress',
      '2026-01-03T00:00:00.000Z',
    ]);
    await driver.run(`INSERT INTO items (id, title, status, updated_at) VALUES (?, ?, ?, ?)`, [
      '2',
      'Beta Two',
      'planned',
      '2026-01-04T00:00:00.000Z',
    ]);
    await driver.run(`INSERT INTO items (id, title, status, updated_at) VALUES (?, ?, ?, ?)`, [
      '3',
      'alpha two',
      'completed',
      '2026-01-01T00:00:00.000Z',
    ]);
    await driver.run(`INSERT INTO items (id, title, status, updated_at) VALUES (?, ?, ?, ?)`, [
      '4',
      'Gamma Ray',
      'dropped',
      '2026-01-02T00:00:00.000Z',
    ]);

    await driver.exec(`ALTER TABLE items ADD COLUMN last_progress_at TEXT`);
    await driver.exec(`ALTER TABLE items ADD COLUMN last_progress_at TEXT`);
    await driver.run(
      `UPDATE items SET last_progress_at = updated_at WHERE id = ?`,
      ['1'],
    );
    await driver.run(
      `UPDATE items SET last_progress_at = ? WHERE id = ?`,
      ['2026-01-10T00:00:00.000Z', '3'],
    );

    const itemSchema = z.object({
      id: z.string(),
      title: z.string(),
      status: z.string(),
      updated_at: z.string(),
      last_progress_at: z.string().nullable(),
    });

    const coalesceSorted = z.array(itemSchema).parse(
      await driver.getAll(
        `SELECT * FROM items
         WHERE status NOT IN (?, ?)
         ORDER BY COALESCE(last_progress_at, updated_at) DESC, id ASC`,
        ['dropped', 'archived'],
      ),
    );
    expect(coalesceSorted.map((row) => row.id)).toEqual(['3', '2', '1']);
    expect(coalesceSorted.find((row) => row.id === '2')?.last_progress_at).toBeNull();

    const likeMatched = z.array(itemSchema).parse(
      await driver.getAll(
        `SELECT * FROM items WHERE LOWER(title) LIKE ? ORDER BY title COLLATE NOCASE ASC, id ASC`,
        ['%alpha%'],
      ),
    );
    expect(likeMatched.map((row) => row.id)).toEqual(['3', '1']);

    const underscoreMatched = z.array(itemSchema).parse(
      await driver.getAll(`SELECT * FROM items WHERE title LIKE ?`, ['alpha_one']),
    );
    expect(underscoreMatched.map((row) => row.id)).toEqual(['1']);

    const paginated = z.array(itemSchema).parse(
      await driver.getAll(
        `SELECT * FROM items ORDER BY title COLLATE NOCASE ASC, id ASC LIMIT ? OFFSET ?`,
        [2, 1],
      ),
    );
    expect(paginated.map((row) => row.id)).toEqual(['1', '2']);
  });
});

describe('SQLite v3 tier list tables and transaction serialization gate', () => {
  it('creates local_tier_boards and local_tier_outbox in schema v3 and enforces composite primary keys', async () => {
    const driver = new MemorySqliteDriver();
    const version = await runMigrations(driver);
    expect(version).toBe(CURRENT_SCHEMA_VERSION);

    const now = '2026-03-01T00:00:00.000Z';
    await driver.run(
      `INSERT INTO local_tier_boards (
        scope_id, board_id, draft_json, server_snapshot_json, conflict_json,
        server_revision, local_revision, deleted_at, updated_at, sync_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ['guest', 'board-1', '{"id":"board-1"}', null, null, 0, 1, null, now, 'local'],
    );

    await expect(
      driver.run(
        `INSERT INTO local_tier_boards (
          scope_id, board_id, draft_json, server_snapshot_json, conflict_json,
          server_revision, local_revision, deleted_at, updated_at, sync_status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ['guest', 'board-1', '{"id":"board-1"}', null, null, 0, 2, null, now, 'local'],
      ),
    ).rejects.toThrow(/UNIQUE constraint failed/);

    await driver.run(
      `INSERT INTO local_tier_outbox (
        scope_id, operation_id, board_id, sequence, operation_kind, expected_revision,
        payload_json, state, attempt_count, next_attempt_at, first_sent_at, last_error,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ['user:u1', 'op-1', 'board-1', 1, 'save', 0, '{}', 'pending', 0, null, null, null, now, now],
    );

    const boardCount = countRowSchema.parse(
      await driver.getFirst('SELECT COUNT(*) AS total FROM local_tier_boards'),
    );
    const outboxCount = countRowSchema.parse(
      await driver.getFirst('SELECT COUNT(*) AS total FROM local_tier_outbox'),
    );
    expect(boardCount.total).toBe(1);
    expect(outboxCount.total).toBe(1);
  });

  it('upgrades a populated v3 database to v4 adding episode_progress_json as null with zero data loss', async () => {
    const driver = new MemorySqliteDriver();
    const preV4 = await runMigrations(driver);
    expect(preV4).toBe(CURRENT_SCHEMA_VERSION);

    const v3Driver = new MemorySqliteDriver();
    for (const statement of INITIAL_SCHEMA_STATEMENTS) {
      await v3Driver.exec(statement);
    }
    await v3Driver.exec('ALTER TABLE user_media ADD COLUMN last_progress_at TEXT');
    await v3Driver.run(
      `INSERT OR REPLACE INTO local_meta (key, value, updated_at) VALUES (?, ?, ?)`,
      ['schema_version', '3', '2026-03-01T00:00:00.000Z'],
    );
    await v3Driver.run(
      `INSERT INTO user_media (
        id, scope_id, media_id, media_kind, tracking_format, status, score,
        is_favorite, private_note, show_in_showcase, active_run_id, run_count,
        chapter_progress_json, revision, updated_at, last_progress_at, sync_state, is_manual,
        snapshot_title, snapshot_poster_url, snapshot_total_units,
        snapshot_release_status, snapshot_runtime_minutes, conflict_payload_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        'um-v3-1',
        'guest',
        'series-v3',
        'series',
        'episode',
        'inProgress',
        null,
        0,
        null,
        0,
        'run-1',
        1,
        '{"mode":"units","completedUnitIds":[],"volumeCount":0}',
        1,
        '2026-03-01T00:00:00.000Z',
        '2026-03-01T00:00:00.000Z',
        'local',
        0,
        'V3 Series',
        null,
        10,
        'ongoing',
        45,
        null,
      ],
    );

    const upgraded = await runMigrations(v3Driver);
    expect(upgraded).toBe(CURRENT_SCHEMA_VERSION);
    const v4Row = z
      .object({
        id: z.string(),
        snapshot_title: z.string(),
        episode_progress_json: z.string().nullable(),
      })
      .parse(await v3Driver.getFirst('SELECT id, snapshot_title, episode_progress_json FROM user_media WHERE id = ?', ['um-v3-1']));
    expect(v4Row).toEqual({
      id: 'um-v3-1',
      snapshot_title: 'V3 Series',
      episode_progress_json: null,
    });

    await v3Driver.run(
      `INSERT INTO local_entry_tags (scope_id, media_id, tag_name, normalized_tag, created_at)
       VALUES (?, ?, ?, ?, ?)`,
      ['guest', 'series-v3', 'Weekend', 'weekend', '2026-03-02T00:00:00.000Z'],
    );
    await v3Driver.run(
      `INSERT INTO local_goals (scope_id, movies_target, episodes_target, chapters_target, updated_at)
       VALUES (?, ?, ?, ?, ?)`,
      ['guest', 4, 20, null, '2026-03-02T00:00:00.000Z'],
    );
    await v3Driver.run(
      `INSERT INTO local_release_reminders (scope_id, media_id, enabled, updated_at)
       VALUES (?, ?, ?, ?)`,
      ['guest', 'series-v3', 1, '2026-03-02T00:00:00.000Z'],
    );
    const tagRow = countRowSchema.parse(
      await v3Driver.getFirst('SELECT COUNT(*) AS total FROM local_entry_tags'),
    );
    const goalRow = countRowSchema.parse(
      await v3Driver.getFirst('SELECT COUNT(*) AS total FROM local_goals'),
    );
    const reminderRow = countRowSchema.parse(
      await v3Driver.getFirst('SELECT COUNT(*) AS total FROM local_release_reminders'),
    );
    expect(tagRow.total).toBe(1);
    expect(goalRow.total).toBe(1);
    expect(reminderRow.total).toBe(1);
  });

  it('serializes outside queries behind active tx-scoped transaction and hides rolled-back writes', async () => {
    const driver = new MemorySqliteDriver();
    await runMigrations(driver);

    const timeline: string[] = [];
    let releaseTx!: () => void;
    const txGate = new Promise<void>((resolve) => {
      releaseTx = resolve;
    });

    const txPromise = driver
      .withTransaction(async (tx) => {
        timeline.push('tx:start');
        await tx.run(
          `INSERT INTO local_meta (key, value, updated_at) VALUES (?, ?, ?)`,
          ['concurrent_key', 'uncommitted', '2026-03-01T00:00:00.000Z'],
        );
        timeline.push('tx:inserted');
        await txGate;
        timeline.push('tx:throwing');
        throw new Error('rollback_me');
      })
      .catch((error: unknown) => {
        timeline.push('tx:rolled_back');
        return error;
      });

    await Promise.resolve();

    const outsideReadPromise = driver
      .getFirst(`SELECT value FROM local_meta WHERE key = ?`, ['concurrent_key'])
      .then((row) => {
        timeline.push('outside:read');
        return row;
      });

    const outsideTxPromise = driver.withTransaction(async (tx) => {
      timeline.push('tx2:start');
      await tx.run(
        `INSERT INTO local_meta (key, value, updated_at) VALUES (?, ?, ?)`,
        ['concurrent_key', 'committed_after', '2026-03-01T00:00:01.000Z'],
      );
      timeline.push('tx2:done');
    });

    await Promise.resolve();
    expect(timeline).toEqual(['tx:start', 'tx:inserted']);

    releaseTx();
    const txError = await txPromise;
    expect(txError).toBeInstanceOf(Error);

    const outsideRow = await outsideReadPromise;
    expect(outsideRow).toBeNull();

    await outsideTxPromise;
    expect(timeline.indexOf('tx:rolled_back')).toBeGreaterThan(-1);
    expect(timeline.indexOf('outside:read')).toBeGreaterThan(timeline.indexOf('tx:rolled_back'));
    expect(timeline.indexOf('tx2:start')).toBeGreaterThan(timeline.indexOf('tx:rolled_back'));
    expect(timeline.indexOf('tx2:done')).toBeGreaterThan(timeline.indexOf('tx2:start'));

    const finalRow = z
      .object({ value: z.string() })
      .parse(await driver.getFirst(`SELECT value FROM local_meta WHERE key = ?`, ['concurrent_key']));
    expect(finalRow.value).toBe('committed_after');
  });

  it('keeps legacy zero-arg withTransaction callers re-entrant without deadlocking', async () => {
    const driver = new MemorySqliteDriver();
    await runMigrations(driver);

    await driver.withTransaction(async () => {
      await driver.run(
        `INSERT INTO local_meta (key, value, updated_at) VALUES (?, ?, ?)`,
        ['legacy_key', 'ok', '2026-03-01T00:00:00.000Z'],
      );
      const inside = z
        .object({ value: z.string() })
        .parse(await driver.getFirst(`SELECT value FROM local_meta WHERE key = ?`, ['legacy_key']));
      expect(inside.value).toBe('ok');
    });
  });

  it('serializes ExpoSqliteDriver outside queries behind active tx-scoped transaction', async () => {
    const events: string[] = [];
    const fakeDb: ExpoSqliteDatabaseLike = {
      execAsync: async (sql: string): Promise<void> => {
        events.push(`exec:${sql}`);
      },
      runAsync: async (sql: string) => {
        events.push(`run:${sql}`);
        return { changes: 1, lastInsertRowId: 1 };
      },
      getFirstAsync: async <T>(_sql: string): Promise<T | null> => {
        events.push(`first:${_sql}`);
        return null;
      },
      getAllAsync: async <T>(_sql: string): Promise<T[]> => {
        events.push(`all:${_sql}`);
        return [];
      },
      withTransactionAsync: async (task: () => Promise<void>): Promise<void> => {
        events.push('native:tx:begin');
        try {
          await task();
          events.push('native:tx:commit');
        } catch (error) {
          events.push('native:tx:rollback');
          throw error;
        }
      },
      closeAsync: async (): Promise<void> => {
        events.push('close');
      },
    };

    const driver = new ExpoSqliteDriver(fakeDb);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    const txDone = driver.withTransaction(async (tx) => {
      await tx.run('INSERT INTO t VALUES (1)');
      await gate;
      await tx.run('INSERT INTO t VALUES (2)');
      return 'done';
    });

    await Promise.resolve();
    const outsideDone = driver.getAll('SELECT * FROM t');

    await Promise.resolve();
    expect(events).toEqual(['native:tx:begin', 'run:INSERT INTO t VALUES (1)']);

    release();
    expect(await txDone).toBe('done');
    await outsideDone;
    expect(events).toEqual([
      'native:tx:begin',
      'run:INSERT INTO t VALUES (1)',
      'run:INSERT INTO t VALUES (2)',
      'native:tx:commit',
      'all:SELECT * FROM t',
    ]);
  });
});
