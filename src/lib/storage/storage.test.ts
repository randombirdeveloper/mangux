import { z } from 'zod';
import { setObservabilitySink, type ObservabilitySink } from '@/lib/observability';
import {
  CURRENT_SCHEMA_VERSION,
  DeferredNativeSqliteDriver,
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
