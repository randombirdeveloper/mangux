import type { SqliteDriver } from '@/lib/storage';
import type { UserMediaEntry } from '@/types';
import { applyConflictResolution } from '../conflict-resolver';
import { computeActionPayloadHash } from '../rules';
import {
  isGuestScope,
  type ConflictResolutionChoice,
  type EntryConflictRecord,
  type OutboxItem,
  type OutboxStatus,
} from '../types';
import {
  buildResolveConflictPayload,
  getEntryFromDriver,
  getEntryOrThrow,
  listUnitProgressFromDriver,
  recordTrackingEventAndOutbox,
  updateUserMedia,
  upsertUnitProgress,
} from './event-store';
import { countRowSchema, parseEntryConflictRow, parseOutboxRow } from './row-schemas';

export async function listOutbox(
  driver: SqliteDriver,
  scopeId: string,
  status?: OutboxStatus,
): Promise<readonly OutboxItem[]> {
  const rows =
    status !== undefined
      ? await driver.getAll(
          'SELECT * FROM sync_outbox WHERE scope_id = ? AND status = ? ORDER BY id ASC',
          [scopeId, status],
        )
      : await driver.getAll('SELECT * FROM sync_outbox WHERE scope_id = ? ORDER BY id ASC', [
          scopeId,
        ]);
  return rows.map(parseOutboxRow);
}

export async function getEntryConflict(
  driver: SqliteDriver,
  scopeId: string,
  mediaId: string,
): Promise<EntryConflictRecord | null> {
  const row = await driver.getFirst(
    'SELECT conflict_payload_json FROM user_media WHERE scope_id = ? AND media_id = ?',
    [scopeId, mediaId],
  );
  if (row === null) {
    return null;
  }
  return parseEntryConflictRow(row);
}

export async function markOutboxSynced(
  driver: SqliteDriver,
  scopeId: string,
  actionId: string,
  serverRevision: number,
  authoritativeEntry?: UserMediaEntry,
): Promise<void> {
  await driver.withTransaction(async () => {
    const outboxRowRaw = await driver.getFirst(
      'SELECT * FROM sync_outbox WHERE scope_id = ? AND action_id = ?',
      [scopeId, actionId],
    );
    if (outboxRowRaw === null) {
      return;
    }
    const outboxItem = parseOutboxRow(outboxRowRaw);

    await driver.run('DELETE FROM sync_outbox WHERE scope_id = ? AND action_id = ?', [
      scopeId,
      actionId,
    ]);

    const remainingRaw = await driver.getFirst(
      'SELECT COUNT(*) AS total FROM sync_outbox WHERE scope_id = ? AND media_id = ?',
      [scopeId, outboxItem.mediaId],
    );
    const remainingCount = remainingRaw === null ? 0 : countRowSchema.parse(remainingRaw).total;

    const currentEntry = await getEntryFromDriver(driver, scopeId, outboxItem.mediaId);
    if (currentEntry === null) {
      return;
    }

    if (authoritativeEntry !== undefined) {
      await updateUserMedia(driver, {
        ...authoritativeEntry,
        scopeId,
        revision: serverRevision,
        syncState: remainingCount === 0 ? 'synced' : 'pending',
      });
    } else {
      await driver.run(
        'UPDATE user_media SET revision = ?, sync_state = ?, conflict_payload_json = NULL WHERE scope_id = ? AND media_id = ?',
        [
          Math.max(currentEntry.revision, serverRevision),
          remainingCount === 0 ? 'synced' : 'pending',
          scopeId,
          outboxItem.mediaId,
        ],
      );
    }
  });
}

export async function markOutboxFailed(
  driver: SqliteDriver,
  now: () => string,
  scopeId: string,
  actionId: string,
  errorMessage: string,
): Promise<void> {
  const nowIso = now();
  await driver.run(
    'UPDATE sync_outbox SET status = ?, attempt_count = attempt_count + 1, last_error = ?, updated_at = ? WHERE scope_id = ? AND action_id = ?',
    ['failed', errorMessage, nowIso, scopeId, actionId],
  );
}

export async function incrementOutboxAttempt(
  driver: SqliteDriver,
  now: () => string,
  scopeId: string,
  actionId: string,
  errorMessage: string,
): Promise<void> {
  const nowIso = now();
  await driver.run(
    'UPDATE sync_outbox SET attempt_count = attempt_count + 1, last_error = ?, updated_at = ? WHERE scope_id = ? AND action_id = ?',
    [errorMessage, nowIso, scopeId, actionId],
  );
}

export async function markEntryConflict(
  driver: SqliteDriver,
  now: () => string,
  scopeId: string,
  mediaId: string,
  actionId: string,
  conflict: EntryConflictRecord,
): Promise<void> {
  const nowIso = now();
  await driver.withTransaction(async () => {
    await driver.run(
      'UPDATE sync_outbox SET status = ?, last_error = ?, updated_at = ? WHERE scope_id = ? AND action_id = ?',
      ['conflict', 'errors.syncConflict', nowIso, scopeId, actionId],
    );
    await driver.run(
      'UPDATE user_media SET sync_state = ?, conflict_payload_json = ?, updated_at = ? WHERE scope_id = ? AND media_id = ?',
      ['conflict', JSON.stringify(conflict), nowIso, scopeId, mediaId],
    );
  });
}

export async function resolveEntryConflict(
  deps: {
    readonly driver: SqliteDriver;
    readonly now: () => string;
    readonly generateId: (prefix: string) => string;
  },
  scopeId: string,
  mediaId: string,
  choice: ConflictResolutionChoice,
  actionId?: string,
): Promise<UserMediaEntry> {
  const resolvedActionId = actionId ?? deps.generateId('resolve');

  return deps.driver.withTransaction(async () => {
    const localEntry = await getEntryOrThrow(deps.driver, scopeId, mediaId);
    const conflictRecord = await getEntryConflict(deps.driver, scopeId, mediaId);
    if (conflictRecord === null) {
      return localEntry;
    }

    const localUnits = await listUnitProgressFromDriver(deps.driver, scopeId, mediaId);
    const nowIso = deps.now();
    const outcome = applyConflictResolution(
      localEntry,
      localUnits,
      conflictRecord,
      choice,
      nowIso,
    );

    await updateUserMedia(deps.driver, outcome.resolvedEntry);
    await deps.driver.run(
      'UPDATE user_media SET conflict_payload_json = NULL WHERE scope_id = ? AND media_id = ?',
      [scopeId, mediaId],
    );

    for (const unit of outcome.mergedUnits) {
      await upsertUnitProgress(deps.driver, unit);
    }

    await deps.driver.run(
      'DELETE FROM sync_outbox WHERE scope_id = ? AND media_id = ? AND status = ?',
      [scopeId, mediaId, 'conflict'],
    );

    if (outcome.requeueNeeded && !isGuestScope(scopeId)) {
      const payload = buildResolveConflictPayload(choice, outcome.resolvedEntry);
      const payloadHash = computeActionPayloadHash('status_change', payload);
      await recordTrackingEventAndOutbox(deps.driver, {
        actionId: resolvedActionId,
        scopeId,
        mediaId,
        runId: outcome.resolvedEntry.activeRunId,
        eventType: 'status_change',
        payload,
        payloadHash,
        expectedRevision: conflictRecord.serverRevision,
        createdAt: nowIso,
      });
    }

    return outcome.resolvedEntry;
  });
}
