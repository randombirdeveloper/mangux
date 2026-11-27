import { z } from 'zod';
import { createUuid, runMigrations, type SqliteDriver } from '@/lib/storage';
import { duplicateBoard } from './commands';
import type {
  DeleteTierBoardInput,
  ListTierBoardsFilter,
  ListTierOutboxOptions,
  ReconcileTierManifestResult,
  ResolveTierConflictOptions,
  SaveTierBoardDraftInput,
  TierListsRepository,
  TierOutboxSuccessApply,
  TierScopeChangeListener,
  TierScopeChangeSource,
} from './repository';
import {
  createTierDomainError,
  tierBoardDocumentSchema,
  tierConflictRecordSchema,
  tierOutboxOperationKindSchema,
  tierOutboxStateSchema,
  tierServerSnapshotSchema,
  tierSyncStatusSchema,
  validateTierBoardDocument,
  validateTierBoardTitle,
} from './schemas';
import {
  MAX_ACTIVE_TIER_LISTS,
  MAX_ACTIVE_TIER_TEMPLATES,
  type GuestTierBoardImportCandidate,
  type GuestTierImportPreview,
  type TierBoardDocument,
  type TierBoardKind,
  type TierBoardManifestEntry,
  type TierBoardRecord,
  type TierConflictRecord,
  type TierConflictResolutionChoice,
  type TierOutboxEntry,
  type TierOutboxSummary,
  type TierPublicationSummary,
  type TierScopeExportData,
  type TierServerSnapshot,
  type TierSyncStatus,
  type TierVisibility,
} from './types';

const TIER_GUEST_SCOPE_ID = 'guest';

function isGuestTierScope(scopeId: string): boolean {
  return scopeId === TIER_GUEST_SCOPE_ID;
}

const localTierBoardRowSchema = z.object({
  scope_id: z.string(),
  board_id: z.string(),
  draft_json: z.string().nullable(),
  server_snapshot_json: z.string().nullable(),
  conflict_json: z.string().nullable(),
  server_revision: z.number().int().nonnegative(),
  local_revision: z.number().int().nonnegative(),
  deleted_at: z.string().nullable(),
  updated_at: z.string(),
  sync_status: tierSyncStatusSchema,
});

type LocalTierBoardRow = z.infer<typeof localTierBoardRowSchema>;

const localTierOutboxRowSchema = z.object({
  scope_id: z.string(),
  operation_id: z.string(),
  board_id: z.string(),
  sequence: z.number().int().nonnegative(),
  operation_kind: tierOutboxOperationKindSchema,
  expected_revision: z.number().int().nonnegative(),
  payload_json: z.string(),
  state: tierOutboxStateSchema,
  attempt_count: z.number().int().nonnegative(),
  next_attempt_at: z.string().nullable(),
  first_sent_at: z.string().nullable(),
  last_error: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});

const sequenceRowSchema = z.object({
  sequence: z.number().int().nonnegative(),
});

const countRowSchema = z.object({
  total: z.number().int().nonnegative(),
});

function parseJsonWithSchema<T>(raw: string | null, schema: z.ZodType<T>): T | null {
  if (raw === null) {
    return null;
  }
  const parsedJson: unknown = JSON.parse(raw);
  return schema.parse(parsedJson);
}

function mapRowToBoardRecord(row: LocalTierBoardRow): TierBoardRecord {
  const document = parseJsonWithSchema(row.draft_json, tierBoardDocumentSchema);
  const serverSnapshot = parseJsonWithSchema(row.server_snapshot_json, tierServerSnapshotSchema);
  const conflict = parseJsonWithSchema(row.conflict_json, tierConflictRecordSchema);

  const visibility: TierVisibility =
    serverSnapshot !== null ? serverSnapshot.visibility : 'private';
  const publication: TierPublicationSummary | null =
    serverSnapshot !== null ? serverSnapshot.publication : null;

  const hasUnpublishedChanges =
    publication !== null &&
    document !== null &&
    (document.draftRevision !== publication.draftRevision ||
      row.sync_status === 'pending' ||
      row.sync_status === 'conflict');

  return {
    scopeId: row.scope_id,
    boardId: row.board_id,
    document,
    serverSnapshot,
    conflict,
    serverRevision: row.server_revision,
    localRevision: row.local_revision,
    visibility,
    publication,
    hasUnpublishedChanges,
    isDeleted: row.deleted_at !== null,
    deletedAt: row.deleted_at,
    updatedAt: row.updated_at,
    syncStatus: row.sync_status,
  };
}

function mapOutboxRow(raw: unknown): TierOutboxEntry {
  const row = localTierOutboxRowSchema.parse(raw);
  return {
    scopeId: row.scope_id,
    operationId: row.operation_id,
    boardId: row.board_id,
    sequence: row.sequence,
    operationKind: row.operation_kind,
    expectedRevision: row.expected_revision,
    payloadJson: row.payload_json,
    state: row.state,
    attemptCount: row.attempt_count,
    nextAttemptAt: row.next_attempt_at,
    firstSentAt: row.first_sent_at,
    lastError: row.last_error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function serializeSavePayload(document: TierBoardDocument): string {
  return JSON.stringify({
    kind: document.kind,
    title: document.title,
    description: document.description,
    tiers: document.tiers,
    items: document.items,
    draftRevision: document.draftRevision,
  });
}

async function getNextSequence(tx: SqliteDriver, scopeId: string): Promise<number> {
  const raw = await tx.getFirst(
    'SELECT sequence FROM local_tier_outbox WHERE scope_id = ? ORDER BY sequence DESC LIMIT 1',
    [scopeId],
  );
  if (raw === null) {
    return 1;
  }
  return sequenceRowSchema.parse(raw).sequence + 1;
}

async function getBoardRow(
  tx: SqliteDriver,
  scopeId: string,
  boardId: string,
): Promise<LocalTierBoardRow | null> {
  const raw = await tx.getFirst(
    'SELECT * FROM local_tier_boards WHERE scope_id = ? AND board_id = ?',
    [scopeId, boardId],
  );
  if (raw === null) {
    return null;
  }
  return localTierBoardRowSchema.parse(raw);
}

async function listBoardRows(
  tx: SqliteDriver,
  scopeId: string,
  includeDeleted: boolean,
): Promise<readonly LocalTierBoardRow[]> {
  const rows = includeDeleted
    ? await tx.getAll(
        'SELECT * FROM local_tier_boards WHERE scope_id = ? ORDER BY updated_at DESC, board_id ASC',
        [scopeId],
      )
    : await tx.getAll(
        'SELECT * FROM local_tier_boards WHERE scope_id = ? AND deleted_at IS NULL ORDER BY updated_at DESC, board_id ASC',
        [scopeId],
      );
  return rows.map((row) => localTierBoardRowSchema.parse(row));
}

async function countActiveBoardsByKind(
  tx: SqliteDriver,
  scopeId: string,
  kind: TierBoardKind,
  excludeBoardId?: string,
): Promise<number> {
  const rows = await listBoardRows(tx, scopeId, false);
  let count = 0;
  for (const row of rows) {
    if (excludeBoardId !== undefined && row.board_id === excludeBoardId) {
      continue;
    }
    const doc = parseJsonWithSchema(row.draft_json, tierBoardDocumentSchema);
    const snapshot = parseJsonWithSchema(row.server_snapshot_json, tierServerSnapshotSchema);
    const boardKind = doc?.kind ?? snapshot?.document.kind;
    if (boardKind === kind) {
      count += 1;
    }
  }
  return count;
}

function assertKindLimitNotReached(kind: TierBoardKind, activeCount: number): void {
  const max = kind === 'list' ? MAX_ACTIVE_TIER_LISTS : MAX_ACTIVE_TIER_TEMPLATES;
  if (activeCount >= max) {
    throw createTierDomainError(
      'LIMIT_REACHED',
      kind === 'list' ? 'tierLists:errors.listLimitReached' : 'tierLists:errors.templateLimitReached',
      { field: 'kind' },
    );
  }
}

export interface SqliteTierListRepositoryOptions {
  readonly now?: () => string;
  readonly generateId?: () => string;
}

export class SqliteTierListRepository implements TierListsRepository {
  private readonly driver: SqliteDriver;
  private readonly now: () => string;
  private readonly generateId: () => string;
  private readonly scopeListeners = new Set<TierScopeChangeListener>();
  private initializedPromise: Promise<void> | null = null;

  constructor(driver: SqliteDriver, options: SqliteTierListRepositoryOptions = {}) {
    this.driver = driver;
    this.now = options.now ?? (() => new Date().toISOString());
    this.generateId = options.generateId ?? createUuid;
  }

  async initialize(): Promise<void> {
    if (this.initializedPromise === null) {
      this.initializedPromise = runMigrations(this.driver).then(() => undefined);
    }
    await this.initializedPromise;
  }

  subscribeScope(listener: TierScopeChangeListener): () => void {
    this.scopeListeners.add(listener);
    return () => {
      this.scopeListeners.delete(listener);
    };
  }

  notifyScopeChanged(scopeId: string, source: TierScopeChangeSource = 'local'): void {
    for (const listener of Array.from(this.scopeListeners)) {
      listener(scopeId, source);
    }
  }

  async listBoards(
    scopeId: string,
    filter: ListTierBoardsFilter = {},
  ): Promise<readonly TierBoardRecord[]> {
    const rows = await listBoardRows(this.driver, scopeId, filter.includeDeleted ?? false);
    const records = rows.map(mapRowToBoardRecord);
    if (filter.kind === undefined) {
      return records;
    }
    return records.filter((record) => {
      const kind = record.document?.kind ?? record.serverSnapshot?.document.kind;
      return kind === filter.kind;
    });
  }

  async getBoard(scopeId: string, boardId: string): Promise<TierBoardRecord | null> {
    const row = await getBoardRow(this.driver, scopeId, boardId);
    if (row === null) {
      return null;
    }
    return mapRowToBoardRecord(row);
  }

  async saveBoardDraft(input: SaveTierBoardDraftInput): Promise<TierBoardRecord> {
    const validatedDoc = validateTierBoardDocument(input.document);
    const nowIso = this.now();
    const isGuest = isGuestTierScope(input.scopeId);

    const saved = await this.driver.withTransaction(async (tx) => {
      const existingRow = await getBoardRow(tx, input.scopeId, validatedDoc.id);
      if (existingRow !== null && existingRow.deleted_at !== null) {
        throw createTierDomainError('NOT_FOUND', 'tierLists:errors.boardDeleted', {
          field: 'boardId',
        });
      }
      if (existingRow !== null && existingRow.sync_status === 'conflict') {
        throw createTierDomainError('REVISION_CONFLICT', 'tierLists:errors.resolveConflictFirst', {
          field: 'boardId',
          serverRevision: existingRow.server_revision,
        });
      }

      if (existingRow === null) {
        const currentCount = await countActiveBoardsByKind(tx, input.scopeId, validatedDoc.kind);
        assertKindLimitNotReached(validatedDoc.kind, currentCount);
      }

      const nextLocalRevision = (existingRow?.local_revision ?? 0) + 1;
      const serverRevision = existingRow?.server_revision ?? 0;
      const serverSnapshotJson = existingRow?.server_snapshot_json ?? null;
      const syncStatus: TierSyncStatus = isGuest ? 'local' : 'pending';
      const draftJson = JSON.stringify(validatedDoc);

      await tx.run(
        `INSERT OR REPLACE INTO local_tier_boards (
          scope_id, board_id, draft_json, server_snapshot_json, conflict_json,
          server_revision, local_revision, deleted_at, updated_at, sync_status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          input.scopeId,
          validatedDoc.id,
          draftJson,
          serverSnapshotJson,
          null,
          serverRevision,
          nextLocalRevision,
          null,
          nowIso,
          syncStatus,
        ],
      );

      if (!isGuest) {
        const payloadJson = serializeSavePayload(validatedDoc);
        const existingOpsRaw = await tx.getAll(
          'SELECT * FROM local_tier_outbox WHERE scope_id = ? AND board_id = ? ORDER BY sequence ASC',
          [input.scopeId, validatedDoc.id],
        );
        const existingOps = existingOpsRaw.map(mapOutboxRow);

        for (const failedOp of existingOps) {
          if (failedOp.state === 'failed' && failedOp.operationKind === 'save') {
            await tx.run(
              'DELETE FROM local_tier_outbox WHERE scope_id = ? AND operation_id = ?',
              [input.scopeId, failedOp.operationId],
            );
          }
        }

        const remainingOpsRaw = await tx.getAll(
          'SELECT * FROM local_tier_outbox WHERE scope_id = ? AND board_id = ? ORDER BY sequence ASC',
          [input.scopeId, validatedDoc.id],
        );
        const remainingOps = remainingOpsRaw.map(mapOutboxRow);
        const lastOp = remainingOps[remainingOps.length - 1];

        if (
          lastOp !== undefined &&
          lastOp.operationKind === 'save' &&
          lastOp.state === 'pending' &&
          lastOp.firstSentAt === null
        ) {
          await tx.run(
            `UPDATE local_tier_outbox
             SET payload_json = ?, next_attempt_at = ?, last_error = ?, updated_at = ?
             WHERE scope_id = ? AND operation_id = ?`,
            [payloadJson, null, null, nowIso, input.scopeId, lastOp.operationId],
          );
        } else {
          const nextSeq = await getNextSequence(tx, input.scopeId);
          const operationId = input.operationId ?? this.generateId();
          await tx.run(
            `INSERT INTO local_tier_outbox (
              scope_id, operation_id, board_id, sequence, operation_kind, expected_revision,
              payload_json, state, attempt_count, next_attempt_at, first_sent_at, last_error,
              created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              input.scopeId,
              operationId,
              validatedDoc.id,
              nextSeq,
              'save',
              serverRevision,
              payloadJson,
              'pending',
              0,
              null,
              null,
              null,
              nowIso,
              nowIso,
            ],
          );
        }
      }

      const updatedRow = await getBoardRow(tx, input.scopeId, validatedDoc.id);
      if (updatedRow === null) {
        throw createTierDomainError('UNAVAILABLE', 'tierLists:errors.storageWriteFailed', {
          field: 'boardId',
        });
      }
      return mapRowToBoardRecord(updatedRow);
    });

    this.notifyScopeChanged(input.scopeId, 'local');
    return saved;
  }

  async deleteBoard(input: DeleteTierBoardInput): Promise<void> {
    const nowIso = this.now();
    const isGuest = isGuestTierScope(input.scopeId);
    let mutated = false;

    await this.driver.withTransaction(async (tx) => {
      const existingRow = await getBoardRow(tx, input.scopeId, input.boardId);
      if (existingRow === null || existingRow.deleted_at !== null) {
        return;
      }

      mutated = true;

      if (isGuest) {
        await tx.run('DELETE FROM local_tier_outbox WHERE scope_id = ? AND board_id = ?', [
          input.scopeId,
          input.boardId,
        ]);
        await tx.run('DELETE FROM local_tier_boards WHERE scope_id = ? AND board_id = ?', [
          input.scopeId,
          input.boardId,
        ]);
        return;
      }

      const existingOpsRaw = await tx.getAll(
        'SELECT * FROM local_tier_outbox WHERE scope_id = ? AND board_id = ? ORDER BY sequence ASC',
        [input.scopeId, input.boardId],
      );
      const existingOps = existingOpsRaw.map(mapOutboxRow);
      const hasInFlightOp = existingOps.some((op) => op.firstSentAt !== null);

      if (
        existingRow.server_revision === 0 &&
        existingRow.server_snapshot_json === null &&
        !hasInFlightOp
      ) {
        await tx.run('DELETE FROM local_tier_outbox WHERE scope_id = ? AND board_id = ?', [
          input.scopeId,
          input.boardId,
        ]);
        await tx.run('DELETE FROM local_tier_boards WHERE scope_id = ? AND board_id = ?', [
          input.scopeId,
          input.boardId,
        ]);
        return;
      }

      for (const op of existingOps) {
        if (op.firstSentAt === null) {
          await tx.run('DELETE FROM local_tier_outbox WHERE scope_id = ? AND operation_id = ?', [
            input.scopeId,
            op.operationId,
          ]);
        }
      }

      await tx.run(
        `UPDATE local_tier_boards
         SET draft_json = ?, conflict_json = ?, local_revision = local_revision + 1,
             deleted_at = ?, updated_at = ?, sync_status = ?
         WHERE scope_id = ? AND board_id = ?`,
        [null, null, nowIso, nowIso, 'pending', input.scopeId, input.boardId],
      );

      const nextSeq = await getNextSequence(tx, input.scopeId);
      const operationId = input.operationId ?? this.generateId();
      await tx.run(
        `INSERT INTO local_tier_outbox (
          scope_id, operation_id, board_id, sequence, operation_kind, expected_revision,
          payload_json, state, attempt_count, next_attempt_at, first_sent_at, last_error,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          input.scopeId,
          operationId,
          input.boardId,
          nextSeq,
          'delete',
          existingRow.server_revision,
          JSON.stringify({ boardId: input.boardId }),
          'pending',
          0,
          null,
          null,
          null,
          nowIso,
          nowIso,
        ],
      );
    });

    if (mutated) {
      this.notifyScopeChanged(input.scopeId, 'local');
    }
  }

  async listOutbox(
    scopeId: string,
    options: ListTierOutboxOptions = {},
  ): Promise<readonly TierOutboxEntry[]> {
    const clauses: string[] = ['scope_id = ?'];
    const params: Array<string> = [scopeId];

    if (options.boardId !== undefined) {
      clauses.push('board_id = ?');
      params.push(options.boardId);
    }
    if (options.state !== undefined) {
      clauses.push('state = ?');
      params.push(options.state);
    }

    const rows = await this.driver.getAll(
      `SELECT * FROM local_tier_outbox WHERE ${clauses.join(' AND ')} ORDER BY sequence ASC`,
      params,
    );
    return rows.map(mapOutboxRow);
  }

  async getOutboxSummary(scopeId: string): Promise<TierOutboxSummary> {
    const [pendingRaw, failedRaw, conflictRaw] = await Promise.all([
      this.driver.getFirst(
        'SELECT COUNT(*) AS total FROM local_tier_outbox WHERE scope_id = ? AND state = ?',
        [scopeId, 'pending'],
      ),
      this.driver.getFirst(
        'SELECT COUNT(*) AS total FROM local_tier_outbox WHERE scope_id = ? AND state = ?',
        [scopeId, 'failed'],
      ),
      this.driver.getFirst(
        'SELECT COUNT(*) AS total FROM local_tier_outbox WHERE scope_id = ? AND state = ?',
        [scopeId, 'conflict'],
      ),
    ]);

    return {
      pendingCount: pendingRaw === null ? 0 : countRowSchema.parse(pendingRaw).total,
      failedCount: failedRaw === null ? 0 : countRowSchema.parse(failedRaw).total,
      conflictCount: conflictRaw === null ? 0 : countRowSchema.parse(conflictRaw).total,
    };
  }

  async markOutboxInFlight(scopeId: string, operationId: string): Promise<TierOutboxEntry | null> {
    const nowIso = this.now();
    return this.driver.withTransaction(async (tx) => {
      const raw = await tx.getFirst(
        'SELECT * FROM local_tier_outbox WHERE scope_id = ? AND operation_id = ?',
        [scopeId, operationId],
      );
      if (raw === null) {
        return null;
      }
      const existing = mapOutboxRow(raw);
      if (existing.firstSentAt !== null) {
        return existing;
      }
      await tx.run(
        'UPDATE local_tier_outbox SET first_sent_at = ?, updated_at = ? WHERE scope_id = ? AND operation_id = ?',
        [nowIso, nowIso, scopeId, operationId],
      );
      const updatedRaw = await tx.getFirst(
        'SELECT * FROM local_tier_outbox WHERE scope_id = ? AND operation_id = ?',
        [scopeId, operationId],
      );
      return updatedRaw === null ? null : mapOutboxRow(updatedRaw);
    });
  }

  async markOutboxOperationSucceeded(
    scopeId: string,
    operationId: string,
    result: TierOutboxSuccessApply,
  ): Promise<TierBoardRecord | null> {
    const nowIso = this.now();
    const updatedBoard = await this.driver.withTransaction(async (tx) => {
      const opRaw = await tx.getFirst(
        'SELECT * FROM local_tier_outbox WHERE scope_id = ? AND operation_id = ?',
        [scopeId, operationId],
      );
      if (opRaw === null) {
        return null;
      }
      const op = mapOutboxRow(opRaw);

      await tx.run('DELETE FROM local_tier_outbox WHERE scope_id = ? AND operation_id = ?', [
        scopeId,
        operationId,
      ]);

      if (result.kind === 'delete') {
        const remainingRaw = await tx.getFirst(
          'SELECT COUNT(*) AS total FROM local_tier_outbox WHERE scope_id = ? AND board_id = ?',
          [scopeId, op.boardId],
        );
        const remainingCount =
          remainingRaw === null ? 0 : countRowSchema.parse(remainingRaw).total;
        if (remainingCount === 0) {
          await tx.run('DELETE FROM local_tier_boards WHERE scope_id = ? AND board_id = ?', [
            scopeId,
            op.boardId,
          ]);
        }
        return null;
      }

      const nextSnapshot = result.snapshot;
      const snapshotJson = JSON.stringify(nextSnapshot);

      const remainingOpsRaw = await tx.getAll(
        'SELECT * FROM local_tier_outbox WHERE scope_id = ? AND board_id = ? ORDER BY sequence ASC',
        [scopeId, op.boardId],
      );
      const remainingOps = remainingOpsRaw.map(mapOutboxRow);

      for (const pendingOp of remainingOps) {
        if (pendingOp.firstSentAt === null) {
          await tx.run(
            'UPDATE local_tier_outbox SET expected_revision = ?, updated_at = ? WHERE scope_id = ? AND operation_id = ?',
            [nextSnapshot.revision, nowIso, scopeId, pendingOp.operationId],
          );
        }
      }

      const boardRow = await getBoardRow(tx, scopeId, op.boardId);
      if (boardRow === null) {
        return null;
      }

      const hasPendingOrConflict = remainingOps.length > 0;
      const nextSyncStatus: TierSyncStatus = hasPendingOrConflict ? 'pending' : 'synced';
      const nextDraftJson =
        hasPendingOrConflict || boardRow.deleted_at !== null
          ? boardRow.draft_json
          : JSON.stringify(nextSnapshot.document);

      await tx.run(
        `UPDATE local_tier_boards
         SET draft_json = ?, server_snapshot_json = ?, conflict_json = ?,
             server_revision = ?, updated_at = ?, sync_status = ?
         WHERE scope_id = ? AND board_id = ?`,
        [
          nextDraftJson,
          snapshotJson,
          null,
          nextSnapshot.revision,
          hasPendingOrConflict ? boardRow.updated_at : nextSnapshot.document.updatedAt,
          nextSyncStatus,
          scopeId,
          op.boardId,
        ],
      );

      const reloaded = await getBoardRow(tx, scopeId, op.boardId);
      return reloaded === null ? null : mapRowToBoardRecord(reloaded);
    });

    this.notifyScopeChanged(scopeId, 'sync');
    return updatedBoard;
  }

  async markOutboxOperationRetry(
    scopeId: string,
    operationId: string,
    errorMessage: string,
    nextAttemptAt: string | null,
  ): Promise<void> {
    const nowIso = this.now();
    await this.driver.withTransaction(async (tx) => {
      await tx.run(
        `UPDATE local_tier_outbox
         SET attempt_count = attempt_count + 1, next_attempt_at = ?, last_error = ?, updated_at = ?
         WHERE scope_id = ? AND operation_id = ?`,
        [nextAttemptAt, errorMessage, nowIso, scopeId, operationId],
      );
    });
    this.notifyScopeChanged(scopeId, 'sync');
  }

  async markOutboxOperationFailed(
    scopeId: string,
    operationId: string,
    errorMessage: string,
  ): Promise<void> {
    const nowIso = this.now();
    await this.driver.withTransaction(async (tx) => {
      await tx.run(
        `UPDATE local_tier_outbox
         SET state = ?, attempt_count = attempt_count + 1, last_error = ?, updated_at = ?
         WHERE scope_id = ? AND operation_id = ?`,
        ['failed', errorMessage, nowIso, scopeId, operationId],
      );
    });
    this.notifyScopeChanged(scopeId, 'sync');
  }

  async markBoardConflict(
    scopeId: string,
    operationId: string,
    conflict: TierConflictRecord,
  ): Promise<TierBoardRecord | null> {
    const nowIso = this.now();
    const updated = await this.driver.withTransaction(async (tx) => {
      await tx.run(
        `UPDATE local_tier_outbox
         SET state = ?, last_error = ?, updated_at = ?
         WHERE scope_id = ? AND operation_id = ?`,
        ['conflict', 'tierLists:errors.revisionConflict', nowIso, scopeId, operationId],
      );

      const boardRow = await getBoardRow(tx, scopeId, conflict.boardId);
      if (boardRow === null) {
        return null;
      }

      const localDraft = parseJsonWithSchema(boardRow.draft_json, tierBoardDocumentSchema);
      const conflictPayload: TierConflictRecord = {
        ...conflict,
        localDraft: conflict.localDraft ?? localDraft,
      };

      const nextServerSnapshotJson =
        conflict.serverSnapshot !== null
          ? JSON.stringify(conflict.serverSnapshot)
          : boardRow.server_snapshot_json;

      await tx.run(
        `UPDATE local_tier_boards
         SET server_snapshot_json = ?, conflict_json = ?, server_revision = ?,
             updated_at = ?, sync_status = ?
         WHERE scope_id = ? AND board_id = ?`,
        [
          nextServerSnapshotJson,
          JSON.stringify(conflictPayload),
          conflict.serverRevision,
          nowIso,
          'conflict',
          scopeId,
          conflict.boardId,
        ],
      );

      const reloaded = await getBoardRow(tx, scopeId, conflict.boardId);
      return reloaded === null ? null : mapRowToBoardRecord(reloaded);
    });

    this.notifyScopeChanged(scopeId, 'sync');
    return updated;
  }

  async resolveConflict(
    scopeId: string,
    boardId: string,
    choice: TierConflictResolutionChoice,
    options: ResolveTierConflictOptions = {},
  ): Promise<TierBoardRecord | null> {
    const nowIso = this.now();
    const isGuest = isGuestTierScope(scopeId);

    const resolved = await this.driver.withTransaction(async (tx) => {
      const boardRow = await getBoardRow(tx, scopeId, boardId);
      if (boardRow === null) {
        throw createTierDomainError('NOT_FOUND', 'tierLists:errors.boardNotFound', {
          field: 'boardId',
        });
      }

      const conflict = parseJsonWithSchema(boardRow.conflict_json, tierConflictRecordSchema);
      if (conflict === null) {
        return mapRowToBoardRecord(boardRow);
      }

      const serverSnapshot =
        conflict.serverSnapshot ??
        parseJsonWithSchema(boardRow.server_snapshot_json, tierServerSnapshotSchema);
      const localDraft =
        conflict.localDraft ?? parseJsonWithSchema(boardRow.draft_json, tierBoardDocumentSchema);

      if (choice === 'saveLocalAsNewPrivate') {
        if (localDraft === null) {
          throw createTierDomainError('INVALID_INPUT', 'tierLists:errors.noLocalDraftToSave', {
            field: 'boardId',
          });
        }
        const activeCount = await countActiveBoardsByKind(tx, scopeId, localDraft.kind);
        assertKindLimitNotReached(localDraft.kind, activeCount);

        const newBoardId = options.newBoardId ?? this.generateId();
        const copiedDoc = duplicateBoard(localDraft, {
          id: newBoardId,
          title: validateTierBoardTitle(options.newTitle ?? localDraft.title),
          now: () => nowIso,
          generateId: this.generateId,
        });

        await tx.run(
          `INSERT INTO local_tier_boards (
            scope_id, board_id, draft_json, server_snapshot_json, conflict_json,
            server_revision, local_revision, deleted_at, updated_at, sync_status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            scopeId,
            copiedDoc.id,
            JSON.stringify(copiedDoc),
            null,
            null,
            0,
            1,
            null,
            nowIso,
            isGuest ? 'local' : 'pending',
          ],
        );

        if (!isGuest) {
          const nextSeq = await getNextSequence(tx, scopeId);
          await tx.run(
            `INSERT INTO local_tier_outbox (
              scope_id, operation_id, board_id, sequence, operation_kind, expected_revision,
              payload_json, state, attempt_count, next_attempt_at, first_sent_at, last_error,
              created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              scopeId,
              options.operationId ?? this.generateId(),
              copiedDoc.id,
              nextSeq,
              'save',
              0,
              serializeSavePayload(copiedDoc),
              'pending',
              0,
              null,
              null,
              null,
              nowIso,
              nowIso,
            ],
          );
        }
      }

      if (choice === 'useServer' || choice === 'saveLocalAsNewPrivate') {
        await tx.run('DELETE FROM local_tier_outbox WHERE scope_id = ? AND board_id = ?', [
          scopeId,
          boardId,
        ]);

        if (conflict.reason === 'deletedOnServer' || serverSnapshot === null) {
          await tx.run('DELETE FROM local_tier_boards WHERE scope_id = ? AND board_id = ?', [
            scopeId,
            boardId,
          ]);
          return null;
        }

        await tx.run(
          `UPDATE local_tier_boards
           SET draft_json = ?, server_snapshot_json = ?, conflict_json = ?,
               server_revision = ?, local_revision = local_revision + 1,
               deleted_at = ?, updated_at = ?, sync_status = ?
           WHERE scope_id = ? AND board_id = ?`,
          [
            JSON.stringify(serverSnapshot.document),
            JSON.stringify(serverSnapshot),
            null,
            serverSnapshot.revision,
            null,
            serverSnapshot.document.updatedAt,
            'synced',
            scopeId,
            boardId,
          ],
        );

        const updatedOriginal = await getBoardRow(tx, scopeId, boardId);
        return updatedOriginal === null ? null : mapRowToBoardRecord(updatedOriginal);
      }

      if (conflict.reason === 'deletedOnServer' || serverSnapshot === null) {
        throw createTierDomainError('NOT_FOUND', 'tierLists:errors.boardDeletedOnServer', {
          field: 'boardId',
        });
      }

      const baseDraft = options.editedDocument ?? localDraft ?? serverSnapshot.document;
      const nextDraft = validateTierBoardDocument({
        ...baseDraft,
        id: boardId,
        kind: serverSnapshot.document.kind,
        draftRevision: Math.max(baseDraft.draftRevision, serverSnapshot.document.draftRevision) + 1,
        updatedAt: nowIso,
      });

      await tx.run('DELETE FROM local_tier_outbox WHERE scope_id = ? AND board_id = ?', [
        scopeId,
        boardId,
      ]);

      await tx.run(
        `UPDATE local_tier_boards
         SET draft_json = ?, server_snapshot_json = ?, conflict_json = ?,
             server_revision = ?, local_revision = local_revision + 1,
             deleted_at = ?, updated_at = ?, sync_status = ?
         WHERE scope_id = ? AND board_id = ?`,
        [
          JSON.stringify(nextDraft),
          JSON.stringify(serverSnapshot),
          null,
          serverSnapshot.revision,
          null,
          nowIso,
          isGuest ? 'local' : 'pending',
          scopeId,
          boardId,
        ],
      );

      if (!isGuest) {
        const nextSeq = await getNextSequence(tx, scopeId);
        await tx.run(
          `INSERT INTO local_tier_outbox (
            scope_id, operation_id, board_id, sequence, operation_kind, expected_revision,
            payload_json, state, attempt_count, next_attempt_at, first_sent_at, last_error,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            scopeId,
            options.operationId ?? this.generateId(),
            boardId,
            nextSeq,
            'save',
            serverSnapshot.revision,
            serializeSavePayload(nextDraft),
            'pending',
            0,
            null,
            null,
            null,
            nowIso,
            nowIso,
          ],
        );
      }

      const reloaded = await getBoardRow(tx, scopeId, boardId);
      return reloaded === null ? null : mapRowToBoardRecord(reloaded);
    });

    this.notifyScopeChanged(scopeId, 'local');
    return resolved;
  }

  async applyServerBoardDetail(
    scopeId: string,
    snapshot: TierServerSnapshot,
  ): Promise<TierBoardRecord> {
    const validatedDoc = validateTierBoardDocument(snapshot.document);
    const normalizedSnapshot: TierServerSnapshot = {
      ...snapshot,
      document: validatedDoc,
    };
    const nowIso = this.now();

    const record = await this.driver.withTransaction(async (tx) => {
      const existingRow = await getBoardRow(tx, scopeId, validatedDoc.id);
      const outboxRaw = await tx.getAll(
        'SELECT * FROM local_tier_outbox WHERE scope_id = ? AND board_id = ?',
        [scopeId, validatedDoc.id],
      );
      const hasPendingOutbox = outboxRaw.length > 0;
      const isConflicted = existingRow?.sync_status === 'conflict';

      const nextDraftJson =
        existingRow !== null && (hasPendingOutbox || isConflicted || existingRow.deleted_at !== null)
          ? existingRow.draft_json
          : JSON.stringify(validatedDoc);

      const nextSyncStatus: TierSyncStatus = isConflicted
        ? 'conflict'
        : hasPendingOutbox || existingRow?.deleted_at !== null
          ? 'pending'
          : isGuestTierScope(scopeId)
            ? 'local'
            : 'synced';

      await tx.run(
        `INSERT OR REPLACE INTO local_tier_boards (
          scope_id, board_id, draft_json, server_snapshot_json, conflict_json,
          server_revision, local_revision, deleted_at, updated_at, sync_status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          scopeId,
          validatedDoc.id,
          nextDraftJson,
          JSON.stringify(normalizedSnapshot),
          existingRow?.conflict_json ?? null,
          normalizedSnapshot.revision,
          existingRow?.local_revision ?? 0,
          existingRow?.deleted_at ?? null,
          hasPendingOutbox && existingRow !== null
            ? existingRow.updated_at
            : normalizedSnapshot.document.updatedAt || nowIso,
          nextSyncStatus,
        ],
      );

      const reloaded = await getBoardRow(tx, scopeId, validatedDoc.id);
      if (reloaded === null) {
        throw createTierDomainError('UNAVAILABLE', 'tierLists:errors.storageWriteFailed', {
          field: 'boardId',
        });
      }
      return mapRowToBoardRecord(reloaded);
    });

    this.notifyScopeChanged(scopeId, 'sync');
    return record;
  }

  async applyPublicationChange(
    scopeId: string,
    boardId: string,
    snapshot: TierServerSnapshot,
  ): Promise<TierBoardRecord | null> {
    const record = await this.applyServerBoardDetail(scopeId, {
      ...snapshot,
      document: {
        ...snapshot.document,
        id: boardId,
      },
    });
    return record;
  }

  async reconcileManifest(
    scopeId: string,
    manifest: readonly TierBoardManifestEntry[],
    isCompleteManifest: boolean,
  ): Promise<ReconcileTierManifestResult> {
    if (isGuestTierScope(scopeId)) {
      return { boardsToFetch: [], deletedBoardIds: [] };
    }

    const result = await this.driver.withTransaction(async (tx) => {
      const localRows = await listBoardRows(tx, scopeId, true);
      const outboxRaw = await tx.getAll(
        'SELECT * FROM local_tier_outbox WHERE scope_id = ? ORDER BY sequence ASC',
        [scopeId],
      );
      const outbox = outboxRaw.map(mapOutboxRow);
      const boardsWithOutbox = new Set(outbox.map((item) => item.boardId));

      const localById = new Map<string, LocalTierBoardRow>();
      for (const row of localRows) {
        localById.set(row.board_id, row);
      }

      const manifestIds = new Set<string>();
      const boardsToFetch: string[] = [];

      for (const entry of manifest) {
        manifestIds.add(entry.boardId);
        const local = localById.get(entry.boardId);
        if (local === undefined) {
          boardsToFetch.push(entry.boardId);
          continue;
        }
        const snapshot = parseJsonWithSchema(local.server_snapshot_json, tierServerSnapshotSchema);
        const publicationMismatch =
          (snapshot?.publication?.shareId ?? null) !== (entry.publication?.shareId ?? null) ||
          (snapshot?.publication?.version ?? null) !== (entry.publication?.version ?? null) ||
          (snapshot?.visibility ?? null) !== entry.visibility;
        if (local.server_revision !== entry.revision || snapshot === null || publicationMismatch) {
          boardsToFetch.push(entry.boardId);
        }
      }

      const deletedBoardIds: string[] = [];
      if (isCompleteManifest) {
        for (const row of localRows) {
          const wasPreviouslySynced =
            row.server_snapshot_json !== null || row.server_revision > 0;
          const hasPendingLocalChanges =
            boardsWithOutbox.has(row.board_id) ||
            row.sync_status === 'pending' ||
            row.sync_status === 'conflict';

          if (wasPreviouslySynced && !hasPendingLocalChanges && !manifestIds.has(row.board_id)) {
            await tx.run('DELETE FROM local_tier_boards WHERE scope_id = ? AND board_id = ?', [
              scopeId,
              row.board_id,
            ]);
            deletedBoardIds.push(row.board_id);
          }
        }
      }

      return { boardsToFetch, deletedBoardIds };
    });

    if (result.deletedBoardIds.length > 0) {
      this.notifyScopeChanged(scopeId, 'sync');
    }
    return result;
  }

  async getGuestImportPreview(
    targetScopeId: string,
    mappedManualMediaIds: ReadonlySet<string> = new Set(),
  ): Promise<GuestTierImportPreview> {
    const guestBoards = await this.listBoards(TIER_GUEST_SCOPE_ID, { includeDeleted: false });
    const candidates: GuestTierBoardImportCandidate[] = [];
    const importableBoardIds: string[] = [];
    const blockedBoardIds: string[] = [];

    for (const record of guestBoards) {
      if (record.document === null) {
        continue;
      }
      const missingManualMediaIds: string[] = [];
      for (const item of record.document.items) {
        if (
          item.mediaId !== null &&
          item.mediaId.startsWith('manual-') &&
          !mappedManualMediaIds.has(item.mediaId)
        ) {
          missingManualMediaIds.push(item.mediaId);
        }
      }
      const eligibleForImport = missingManualMediaIds.length === 0;
      candidates.push({
        boardId: record.boardId,
        kind: record.document.kind,
        title: record.document.title,
        tierCount: record.document.tiers.length,
        itemCount: record.document.items.length,
        missingManualMediaIds,
        eligibleForImport,
      });
      if (eligibleForImport) {
        importableBoardIds.push(record.boardId);
      } else {
        blockedBoardIds.push(record.boardId);
      }
    }

    return {
      targetScopeId,
      candidates,
      importableBoardIds,
      blockedBoardIds,
    };
  }

  async markGuestBoardImported(boardId: string): Promise<void> {
    await this.driver.withTransaction(async (tx) => {
      await tx.run('DELETE FROM local_tier_outbox WHERE scope_id = ? AND board_id = ?', [
        TIER_GUEST_SCOPE_ID,
        boardId,
      ]);
      await tx.run('DELETE FROM local_tier_boards WHERE scope_id = ? AND board_id = ?', [
        TIER_GUEST_SCOPE_ID,
        boardId,
      ]);
    });
    this.notifyScopeChanged(TIER_GUEST_SCOPE_ID, 'local');
  }

  async exportScopeData(scopeId: string): Promise<TierScopeExportData> {
    const [boards, outbox] = await Promise.all([
      this.listBoards(scopeId, { includeDeleted: false }),
      this.listOutbox(scopeId),
    ]);
    const pendingBoardIds = new Set(outbox.map((op) => op.boardId));

    const exportedBoards: TierScopeExportData['boards'][number][] = [];
    for (const record of boards) {
      const doc = record.document ?? record.serverSnapshot?.document;
      if (doc === undefined) {
        continue;
      }
      exportedBoards.push({
        boardId: record.boardId,
        kind: doc.kind,
        title: doc.title,
        description: doc.description,
        visibility: record.visibility,
        syncStatus: record.syncStatus,
        localRevision: record.localRevision,
        serverRevision: record.serverRevision,
        hasPendingEdits:
          pendingBoardIds.has(record.boardId) ||
          record.syncStatus === 'pending' ||
          record.syncStatus === 'conflict',
        tiers: doc.tiers,
        items: doc.items,
        publication: record.publication,
        updatedAt: record.updatedAt,
      });
    }

    return {
      exportedAt: this.now(),
      scopeId,
      boards: exportedBoards,
    };
  }

  async purgeScopeData(scopeId: string): Promise<void> {
    await this.driver.withTransaction(async (tx) => {
      await tx.run('DELETE FROM local_tier_outbox WHERE scope_id = ?', [scopeId]);
      await tx.run('DELETE FROM local_tier_boards WHERE scope_id = ?', [scopeId]);
    });
    this.notifyScopeChanged(scopeId, 'sync');
  }
}
