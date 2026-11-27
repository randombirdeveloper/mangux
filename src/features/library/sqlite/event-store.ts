import type { SqliteDriver } from '@/lib/storage';
import {
  createAppError,
  type AppError,
  type ChapterProgressMode,
  type EpisodeProgress,
  type TrackingEventRecord,
  type TrackingEventType,
  type TrackingStatus,
  type UnitProgressRecord,
  type UserMediaEntry,
} from '@/types';
import {
  canonicalizeJson,
  checkUndoSuperseding,
  computeActionPayloadHash,
} from '../rules';
import {
  isGuestScope,
  type AddEntryInput,
  type CompleteUnitInput,
  type ConflictResolutionChoice,
  type LibraryListFilter,
  type ManualMediaRecord,
  type MutationResult,
  type TrackingEventsPage,
  type TrackingEventsPageOptions,
  type UndoActionInput,
  type UndoActionResult,
} from '../types';
import {
  chapterUndoPayloadSchema,
  countRowSchema,
  favoriteUndoPayloadSchema,
  localMetaRowSchema,
  movieUndoPayloadSchema,
  noteUndoPayloadSchema,
  parseManualMediaRow,
  parseOfflineSearchCandidate,
  parseTrackingEventRow,
  parseUnitProgressRow,
  parseUserMediaRow,
  scoreUndoPayloadSchema,
  setChapterUnitsUndoPayloadSchema,
  setEpisodeProgressUndoPayloadSchema,
  showcaseUndoPayloadSchema,
  statusUndoPayloadSchema,
  toTrackingEventRecord,
  unitUndoPayloadSchema,
} from './row-schemas';

export class LibraryDomainError extends Error {
  readonly appError: AppError;

  constructor(appError: AppError) {
    super(appError.messageKey);
    this.name = 'LibraryDomainError';
    this.appError = appError;
  }
}

export interface RecordTrackingEventInput {
  readonly actionId: string;
  readonly scopeId: string;
  readonly mediaId: string;
  readonly runId: string;
  readonly eventType: TrackingEventType;
  readonly payload: unknown;
  readonly payloadHash: string;
  readonly expectedRevision: number;
  readonly createdAt: string;
}

export interface EntryMutationPlan {
  readonly eventType: TrackingEventType;
  readonly payload: Record<string, unknown>;
  readonly patch: Partial<UserMediaEntry>;
  readonly eventRunId?: string;
}

export function buildAddEntryPayload(media: AddEntryInput['media']): Record<string, unknown> {
  return {
    mediaId: media.mediaId,
    mediaKind: media.mediaKind,
    trackingFormat: media.trackingFormat,
    isManual: media.isManual,
  };
}

export function buildManualMediaAddPayload(
  manualMedia: ManualMediaRecord,
): Record<string, unknown> {
  return {
    mediaId: manualMedia.id,
    kind: manualMedia.kind,
    title: manualMedia.title,
    totalUnits: manualMedia.totalUnits,
    runtimeMinutes: manualMedia.runtimeMinutes,
    lastChapterLabel: manualMedia.lastChapterLabel,
  };
}

export function buildCompleteMoviePayload(
  runId: string,
  runtimeMinutes: number | null,
  runtimeIsEstimate: boolean,
): Record<string, unknown> {
  return {
    runId,
    runtimeMinutes,
    runtimeIsEstimate,
  };
}

export function buildCompleteUnitPayload(
  unit: CompleteUnitInput['unit'],
  runId: string,
): Record<string, unknown> {
  return {
    unitId: unit.id,
    runId,
    unitType: unit.unitType,
    runtimeMinutes: unit.runtimeMinutes,
    runtimeIsEstimate: unit.runtimeIsEstimate,
  };
}

export function buildChapterProgressPayload(
  previousChapterProgress: ChapterProgressMode,
  nextChapterProgress: ChapterProgressMode,
): Record<string, unknown> {
  return {
    previousChapterProgress,
    nextChapterProgress,
  };
}

export interface SetEpisodeProgressPayloadInput {
  readonly runId: string;
  readonly previousEpisodeProgress: EpisodeProgress | null;
  readonly nextEpisodeProgress: EpisodeProgress | null;
  readonly completedUnits: readonly string[];
  readonly undoneUnitIds: readonly string[];
  readonly completedUnitPayloads: ReadonlyArray<{
    readonly unitId: string;
    readonly unitType: 'movie' | 'episode' | 'chapter' | 'volume';
    readonly runtimeMinutes: number | null;
    readonly runtimeIsEstimate: boolean;
  }>;
}

export function buildSetEpisodeProgressPayload(
  input: SetEpisodeProgressPayloadInput,
): Record<string, unknown> {
  return {
    runId: input.runId,
    previousEpisodeProgress: input.previousEpisodeProgress,
    nextEpisodeProgress: input.nextEpisodeProgress,
    completedUnits: input.completedUnits,
    undoneUnitIds: input.undoneUnitIds,
    completedUnitPayloads: input.completedUnitPayloads,
  };
}

export interface SetChapterUnitsPayloadInput {
  readonly runId: string;
  readonly previousChapterProgress: ChapterProgressMode;
  readonly nextChapterProgress: ChapterProgressMode;
  readonly completedUnits: readonly string[];
  readonly undoneUnitIds: readonly string[];
}

export function buildSetChapterUnitsPayload(
  input: SetChapterUnitsPayloadInput,
): Record<string, unknown> {
  return {
    runId: input.runId,
    previousChapterProgress: input.previousChapterProgress,
    nextChapterProgress: input.nextChapterProgress,
    completedUnits: input.completedUnits,
    undoneUnitIds: input.undoneUnitIds,
  };
}

export function buildStatusChangePayload(
  previousStatus: TrackingStatus,
  nextStatus: TrackingStatus,
): Record<string, unknown> {
  return {
    previousStatus,
    nextStatus,
  };
}

export function buildScoreChangePayload(
  previousScore: number | null,
  nextScore: number | null,
): Record<string, unknown> {
  return {
    previousScore,
    nextScore,
  };
}

export function buildNoteChangePayload(
  previousNote: string | null,
  nextNote: string | null,
): Record<string, unknown> {
  return {
    previousNote,
    nextNote,
  };
}

export function buildFavoriteChangePayload(
  previousFavorite: boolean,
  nextFavorite: boolean,
): Record<string, unknown> {
  return {
    previousFavorite,
    nextFavorite,
  };
}

export function buildShowcaseChangePayload(
  previousShowcase: boolean,
  nextShowcase: boolean,
): Record<string, unknown> {
  return {
    previousShowcase,
    nextShowcase,
  };
}

export function buildStartRewatchPayload(
  previousRunId: string,
  nextRunId: string,
  nextRunCount: number,
): Record<string, unknown> {
  return {
    previousRunId,
    nextRunId,
    nextRunCount,
  };
}

export function buildResolveConflictPayload(
  choice: ConflictResolutionChoice,
  resolvedEntry: UserMediaEntry,
): Record<string, unknown> {
  return {
    resolution: choice,
    status: resolvedEntry.status,
    score: resolvedEntry.score,
    privateNote: resolvedEntry.privateNote,
    isFavorite: resolvedEntry.isFavorite,
    showInShowcase: resolvedEntry.showInShowcase,
    chapterProgress: resolvedEntry.chapterProgress,
    activeRunId: resolvedEntry.activeRunId,
    runCount: resolvedEntry.runCount,
  };
}

function escapeLikePattern(query: string): string {
  return query.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export async function listEntriesFromDriver(
  driver: SqliteDriver,
  scopeId: string,
  filter: LibraryListFilter = {},
): Promise<readonly UserMediaEntry[]> {
  const clauses = ['scope_id = ?'];
  const params: Array<string | number | null> = [scopeId];

  if (filter.status !== undefined) {
    clauses.push('status = ?');
    params.push(filter.status);
  }
  if (filter.mediaKind !== undefined) {
    clauses.push('media_kind = ?');
    params.push(filter.mediaKind);
  }
  if (filter.searchQuery !== undefined && filter.searchQuery.trim().length > 0) {
    clauses.push('LOWER(snapshot_title) LIKE ? ESCAPE ?');
    params.push(`%${escapeLikePattern(filter.searchQuery.trim().toLowerCase())}%`, '\\');
  }

  let orderByClause = 'updated_at DESC, id ASC';
  if (filter.sortBy === 'lastProgressAt') {
    orderByClause = 'COALESCE(last_progress_at, updated_at) DESC, updated_at DESC, id ASC';
  } else if (filter.sortBy === 'title') {
    orderByClause = 'snapshot_title COLLATE NOCASE ASC, id ASC';
  } else if (filter.sortBy === 'rating') {
    orderByClause = 'score DESC, updated_at DESC, id ASC';
  }

  let sql = `SELECT * FROM user_media WHERE ${clauses.join(' AND ')} ORDER BY ${orderByClause}`;
  if (filter.limit !== undefined) {
    sql += ' LIMIT ?';
    params.push(Math.max(0, Math.floor(filter.limit)));
    if (filter.offset !== undefined) {
      sql += ' OFFSET ?';
      params.push(Math.max(0, Math.floor(filter.offset)));
    }
  } else if (filter.offset !== undefined) {
    sql += ' LIMIT -1 OFFSET ?';
    params.push(Math.max(0, Math.floor(filter.offset)));
  }

  const rows = await driver.getAll(sql, params);
  return rows.map(parseUserMediaRow);
}

export async function listOfflineSearchCandidatesFromDriver(
  driver: SqliteDriver,
  scopeId: string,
  mediaKind: UserMediaEntry['mediaKind'] | undefined,
  limit: number,
  offset: number,
) {
  const clauses = ['scope_id = ?'];
  const params: Array<string | number | null> = [scopeId];
  if (mediaKind !== undefined) {
    clauses.push('media_kind = ?');
    params.push(mediaKind);
  }
  params.push(Math.max(1, Math.floor(limit)), Math.max(0, Math.floor(offset)));
  const rows = await driver.getAll(
    `SELECT id, media_id, media_kind, snapshot_title, snapshot_poster_url, is_manual, status FROM user_media WHERE ${clauses.join(' AND ')} ORDER BY updated_at DESC, id ASC LIMIT ? OFFSET ?`,
    params,
  );
  return rows.map(parseOfflineSearchCandidate);
}

export async function listContinueEntriesFromDriver(
  driver: SqliteDriver,
  scopeId: string,
  limit?: number,
): Promise<UserMediaEntry[]> {
  const params: Array<string | number | null> = [scopeId, 'inProgress'];
  let sql =
    'SELECT * FROM user_media WHERE scope_id = ? AND status = ? ORDER BY COALESCE(last_progress_at, updated_at) DESC, updated_at DESC, id ASC';
  if (limit !== undefined) {
    sql += ' LIMIT ?';
    params.push(Math.max(0, Math.floor(limit)));
  }
  const rows = await driver.getAll(sql, params);
  return rows.map(parseUserMediaRow);
}

export async function listUnitProgressForMediaIdsFromDriver(
  driver: SqliteDriver,
  scopeId: string,
  mediaIds: readonly string[],
): Promise<UnitProgressRecord[]> {
  const uniqueIds = Array.from(new Set(mediaIds));
  if (uniqueIds.length === 0) {
    return [];
  }

  const chunkSize = 200;
  const collected: UnitProgressRecord[] = [];
  for (let start = 0; start < uniqueIds.length; start += chunkSize) {
    const chunk = uniqueIds.slice(start, start + chunkSize);
    const placeholders = chunk.map(() => '?').join(', ');
    const rows = await driver.getAll(
      `SELECT * FROM user_unit_progress WHERE scope_id = ? AND media_id IN (${placeholders}) ORDER BY completed_at ASC, id ASC`,
      [scopeId, ...chunk],
    );
    for (const row of rows) {
      collected.push(parseUnitProgressRow(row));
    }
  }

  if (uniqueIds.length > chunkSize) {
    collected.sort((left, right) => {
      const cmp = left.completedAt.localeCompare(right.completedAt);
      return cmp !== 0 ? cmp : left.id.localeCompare(right.id);
    });
  }

  return collected;
}

export async function listTrackingEventsPageFromDriver(
  driver: SqliteDriver,
  scopeId: string,
  options: TrackingEventsPageOptions,
): Promise<TrackingEventsPage> {
  const safeLimit = Math.max(0, Math.floor(options.limit));
  const safeOffset = Math.max(0, Math.floor(options.offset));

  const whereClause =
    options.mediaId !== undefined ? 'scope_id = ? AND media_id = ?' : 'scope_id = ?';
  const whereParams: Array<string | number | null> =
    options.mediaId !== undefined ? [scopeId, options.mediaId] : [scopeId];

  const [countRaw, rows] = await Promise.all([
    driver.getFirst(`SELECT COUNT(*) AS total FROM tracking_events WHERE ${whereClause}`, whereParams),
    driver.getAll(
      `SELECT * FROM tracking_events WHERE ${whereClause} ORDER BY id DESC LIMIT ? OFFSET ?`,
      [...whereParams, safeLimit, safeOffset],
    ),
  ]);

  const totalCount = countRaw === null ? 0 : countRowSchema.parse(countRaw).total;
  const items = rows.map((row) => toTrackingEventRecord(parseTrackingEventRow(row)));
  const hasMore = safeOffset + items.length < totalCount;

  return {
    items,
    hasMore,
    totalCount,
  };
}

export async function getLocalMetaFlagFromDriver(
  driver: SqliteDriver,
  key: string,
): Promise<string | null> {
  const row = await driver.getFirst('SELECT value FROM local_meta WHERE key = ?', [key]);
  if (row === null) {
    return null;
  }
  const parsed = localMetaRowSchema.safeParse(row);
  return parsed.success ? parsed.data.value : null;
}

export async function setLocalMetaFlagInDriver(
  driver: SqliteDriver,
  now: () => string,
  key: string,
  value: string,
): Promise<void> {
  await driver.run(
    'INSERT OR REPLACE INTO local_meta (key, value, updated_at) VALUES (?, ?, ?)',
    [key, value, now()],
  );
}

export async function getEntryFromDriver(
  driver: SqliteDriver,
  scopeId: string,
  mediaId: string,
): Promise<UserMediaEntry | null> {
  const row = await driver.getFirst(
    'SELECT * FROM user_media WHERE scope_id = ? AND media_id = ?',
    [scopeId, mediaId],
  );
  return row === null ? null : parseUserMediaRow(row);
}

export async function getEntryOrThrow(
  driver: SqliteDriver,
  scopeId: string,
  mediaId: string,
): Promise<UserMediaEntry> {
  const entry = await getEntryFromDriver(driver, scopeId, mediaId);
  if (entry === null) {
    throw new LibraryDomainError(
      createAppError({
        kind: 'notFound',
        messageKey: 'errors.entryNotFound',
        retryable: false,
      }),
    );
  }
  return entry;
}

export async function listUnitProgressFromDriver(
  driver: SqliteDriver,
  scopeId: string,
  mediaId?: string,
): Promise<readonly UnitProgressRecord[]> {
  if (mediaId !== undefined) {
    const rows = await driver.getAll(
      'SELECT * FROM user_unit_progress WHERE scope_id = ? AND media_id = ? ORDER BY completed_at ASC, id ASC',
      [scopeId, mediaId],
    );
    return rows.map(parseUnitProgressRow);
  }
  const rows = await driver.getAll(
    'SELECT * FROM user_unit_progress WHERE scope_id = ? ORDER BY completed_at ASC, id ASC',
    [scopeId],
  );
  return rows.map(parseUnitProgressRow);
}

export async function listManualMediaFromDriver(
  driver: SqliteDriver,
  scopeId: string,
): Promise<readonly ManualMediaRecord[]> {
  const rows = await driver.getAll(
    'SELECT * FROM local_manual_media WHERE scope_id = ? ORDER BY created_at ASC, id ASC',
    [scopeId],
  );
  return rows.map(parseManualMediaRow);
}

export async function listTrackingEventsFromDriver(
  driver: SqliteDriver,
  scopeId: string,
  mediaId?: string,
): Promise<readonly TrackingEventRecord[]> {
  const rows =
    mediaId !== undefined
      ? await driver.getAll(
          'SELECT * FROM tracking_events WHERE scope_id = ? AND media_id = ? ORDER BY id ASC',
          [scopeId, mediaId],
        )
      : await driver.getAll(
          'SELECT * FROM tracking_events WHERE scope_id = ? ORDER BY id ASC',
          [scopeId],
        );

  return rows.map((row) => toTrackingEventRecord(parseTrackingEventRow(row)));
}

export async function findExistingEvent(
  driver: SqliteDriver,
  scopeId: string,
  actionId: string,
): Promise<TrackingEventRecord | null> {
  const row = await driver.getFirst(
    'SELECT * FROM tracking_events WHERE scope_id = ? AND action_id = ?',
    [scopeId, actionId],
  );
  if (row === null) {
    return null;
  }
  return toTrackingEventRecord(parseTrackingEventRow(row));
}

export function assertSamePayloadHash(
  existingEvent: TrackingEventRecord,
  incomingHash: string,
  revision: number,
): void {
  if (existingEvent.payloadHash !== incomingHash) {
    throw new LibraryDomainError(
      createAppError({
        kind: 'conflict',
        messageKey: 'errors.actionPayloadMismatch',
        field: 'actionId',
        serverRevision: revision,
        retryable: false,
      }),
    );
  }
}

export async function findUnitProgress(
  driver: SqliteDriver,
  scopeId: string,
  mediaId: string,
  runId: string,
  unitId: string,
): Promise<UnitProgressRecord | null> {
  const row = await driver.getFirst(
    'SELECT * FROM user_unit_progress WHERE scope_id = ? AND media_id = ? AND run_id = ? AND unit_id = ?',
    [scopeId, mediaId, runId, unitId],
  );
  return row === null ? null : parseUnitProgressRow(row);
}

export async function insertUserMedia(driver: SqliteDriver, entry: UserMediaEntry): Promise<void> {
  const episodeProgressJson =
    entry.episodeProgress !== undefined && entry.episodeProgress !== null
      ? JSON.stringify(entry.episodeProgress)
      : null;
  await driver.run(
    `INSERT INTO user_media (
      id, scope_id, media_id, media_kind, tracking_format, status, score,
      is_favorite, private_note, show_in_showcase, active_run_id, run_count,
      chapter_progress_json, episode_progress_json, revision, updated_at, last_progress_at, sync_state, is_manual,
      snapshot_title, snapshot_poster_url, snapshot_total_units,
      snapshot_release_status, snapshot_runtime_minutes, conflict_payload_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      entry.id,
      entry.scopeId,
      entry.mediaId,
      entry.mediaKind,
      entry.trackingFormat,
      entry.status,
      entry.score,
      entry.isFavorite ? 1 : 0,
      entry.privateNote,
      entry.showInShowcase ? 1 : 0,
      entry.activeRunId,
      entry.runCount,
      JSON.stringify(entry.chapterProgress),
      episodeProgressJson,
      entry.revision,
      entry.updatedAt,
      entry.lastProgressAt ?? null,
      entry.syncState,
      entry.isManual ? 1 : 0,
      entry.snapshotTitle,
      entry.snapshotPosterUrl,
      entry.snapshotTotalUnits,
      entry.snapshotReleaseStatus,
      entry.snapshotRuntimeMinutes,
      null,
    ],
  );
}

export async function updateUserMedia(driver: SqliteDriver, entry: UserMediaEntry): Promise<void> {
  const episodeProgressJson =
    entry.episodeProgress !== undefined && entry.episodeProgress !== null
      ? JSON.stringify(entry.episodeProgress)
      : null;
  await driver.run(
    `UPDATE user_media SET
      status = ?,
      score = ?,
      is_favorite = ?,
      private_note = ?,
      show_in_showcase = ?,
      active_run_id = ?,
      run_count = ?,
      chapter_progress_json = ?,
      episode_progress_json = ?,
      revision = ?,
      updated_at = ?,
      last_progress_at = ?,
      sync_state = ?,
      snapshot_title = ?,
      snapshot_poster_url = ?,
      snapshot_total_units = ?,
      snapshot_release_status = ?,
      snapshot_runtime_minutes = ?
    WHERE scope_id = ? AND media_id = ?`,
    [
      entry.status,
      entry.score,
      entry.isFavorite ? 1 : 0,
      entry.privateNote,
      entry.showInShowcase ? 1 : 0,
      entry.activeRunId,
      entry.runCount,
      JSON.stringify(entry.chapterProgress),
      episodeProgressJson,
      entry.revision,
      entry.updatedAt,
      entry.lastProgressAt ?? null,
      entry.syncState,
      entry.snapshotTitle,
      entry.snapshotPosterUrl,
      entry.snapshotTotalUnits,
      entry.snapshotReleaseStatus,
      entry.snapshotRuntimeMinutes,
      entry.scopeId,
      entry.mediaId,
    ],
  );
}

export async function upsertUnitProgress(
  driver: SqliteDriver,
  unit: UnitProgressRecord,
): Promise<void> {
  await driver.run(
    `INSERT INTO user_unit_progress (
      id, scope_id, media_id, unit_id, run_id, unit_type,
      runtime_minutes, runtime_is_estimate, completed_at, undone_at, action_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (scope_id, media_id, run_id, unit_id) DO UPDATE SET
      runtime_minutes = excluded.runtime_minutes,
      runtime_is_estimate = excluded.runtime_is_estimate,
      completed_at = excluded.completed_at,
      undone_at = excluded.undone_at,
      action_id = excluded.action_id`,
    [
      unit.id,
      unit.scopeId,
      unit.mediaId,
      unit.unitId,
      unit.runId,
      unit.unitType,
      unit.runtimeMinutes,
      unit.runtimeIsEstimate ? 1 : 0,
      unit.completedAt,
      unit.undoneAt,
      unit.actionId,
    ],
  );
}

export async function insertManualMedia(
  driver: SqliteDriver,
  manual: ManualMediaRecord,
): Promise<void> {
  await driver.run(
    `INSERT INTO local_manual_media (
      id, scope_id, kind, tracking_format, title, total_units,
      runtime_minutes, last_chapter_label, release_status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      manual.id,
      manual.scopeId,
      manual.kind,
      manual.trackingFormat,
      manual.title,
      manual.totalUnits,
      manual.runtimeMinutes,
      manual.lastChapterLabel,
      manual.releaseStatus,
      manual.createdAt,
      manual.updatedAt,
    ],
  );
}

export async function upsertManualMedia(
  driver: SqliteDriver,
  manual: ManualMediaRecord,
  scopeId: string,
): Promise<void> {
  await driver.run(
    `INSERT INTO local_manual_media (
      id, scope_id, kind, tracking_format, title, total_units,
      runtime_minutes, last_chapter_label, release_status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (scope_id, id) DO UPDATE SET
      kind = excluded.kind,
      tracking_format = excluded.tracking_format,
      title = excluded.title,
      total_units = excluded.total_units,
      runtime_minutes = excluded.runtime_minutes,
      last_chapter_label = excluded.last_chapter_label,
      release_status = excluded.release_status,
      updated_at = excluded.updated_at`,
    [
      manual.id,
      scopeId,
      manual.kind,
      manual.trackingFormat,
      manual.title,
      manual.totalUnits,
      manual.runtimeMinutes,
      manual.lastChapterLabel,
      manual.releaseStatus,
      manual.createdAt,
      manual.updatedAt,
    ],
  );
}

export async function recordTrackingEventAndOutbox(
  driver: SqliteDriver,
  input: RecordTrackingEventInput,
): Promise<TrackingEventRecord> {
  const payloadJson = canonicalizeJson(input.payload);

  await driver.run(
    `INSERT INTO tracking_events (
      action_id, scope_id, media_id, run_id, event_type,
      payload_json, payload_hash, expected_revision, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.actionId,
      input.scopeId,
      input.mediaId,
      input.runId,
      input.eventType,
      payloadJson,
      input.payloadHash,
      input.expectedRevision,
      input.createdAt,
    ],
  );

  if (!isGuestScope(input.scopeId)) {
    await driver.run(
      `INSERT INTO sync_outbox (
        action_id, scope_id, media_id, event_type, payload_json, payload_hash,
        expected_revision, status, attempt_count, last_error, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.actionId,
        input.scopeId,
        input.mediaId,
        input.eventType,
        payloadJson,
        input.payloadHash,
        input.expectedRevision,
        'pending',
        0,
        null,
        input.createdAt,
        input.createdAt,
      ],
    );
  }

  return {
    actionId: input.actionId,
    scopeId: input.scopeId,
    mediaId: input.mediaId,
    runId: input.runId,
    eventType: input.eventType,
    payloadJson,
    payloadHash: input.payloadHash,
    expectedRevision: input.expectedRevision,
    createdAt: input.createdAt,
  };
}

export async function runIdempotentEntryMutation(
  driver: SqliteDriver,
  now: () => string,
  scopeId: string,
  mediaId: string,
  actionId: string,
  buildPlan: (entry: UserMediaEntry) => EntryMutationPlan,
): Promise<MutationResult> {
  return driver.withTransaction(async () => {
    const entry = await getEntryOrThrow(driver, scopeId, mediaId);
    const plan = buildPlan(entry);
    const payloadHash = computeActionPayloadHash(plan.eventType, plan.payload);

    const existingEvent = await findExistingEvent(driver, scopeId, actionId);
    if (existingEvent !== null) {
      assertSamePayloadHash(existingEvent, payloadHash, entry.revision);
      return {
        outcome: 'applied',
        entry,
        event: existingEvent,
        suggestCompletion: false,
      };
    }

    const nowIso = now();
    const updatedEntry: UserMediaEntry = {
      ...entry,
      ...plan.patch,
      revision: entry.revision + 1,
      updatedAt: nowIso,
      syncState: isGuestScope(scopeId) ? 'local' : 'pending',
    };
    await updateUserMedia(driver, updatedEntry);

    const event = await recordTrackingEventAndOutbox(driver, {
      actionId,
      scopeId,
      mediaId,
      runId: plan.eventRunId ?? entry.activeRunId,
      eventType: plan.eventType,
      payload: plan.payload,
      payloadHash,
      expectedRevision: entry.revision,
      createdAt: nowIso,
    });

    return {
      outcome: 'applied',
      entry: updatedEntry,
      event,
      suggestCompletion: false,
    };
  });
}

export async function executeUndoAction(
  deps: {
    readonly driver: SqliteDriver;
    readonly now: () => string;
    readonly generateId: (prefix: string) => string;
  },
  input: UndoActionInput,
): Promise<UndoActionResult> {
  const undoActionId = input.undoActionId ?? deps.generateId('undo');

  return deps.driver.withTransaction(async () => {
    const targetRowRaw = await deps.driver.getFirst(
      'SELECT * FROM tracking_events WHERE scope_id = ? AND action_id = ?',
      [input.scopeId, input.actionId],
    );
    if (targetRowRaw === null) {
      return {
        outcome: 'notFound',
        error: createAppError({
          kind: 'notFound',
          messageKey: 'errors.actionNotFound',
          retryable: false,
        }),
      };
    }

    const targetEvent = parseTrackingEventRow(targetRowRaw);
    const entry = await getEntryFromDriver(deps.driver, input.scopeId, targetEvent.mediaId);
    if (entry === null) {
      return {
        outcome: 'notFound',
        error: createAppError({
          kind: 'notFound',
          messageKey: 'errors.entryNotFound',
          retryable: false,
        }),
      };
    }

    const subsequentRowsRaw = await deps.driver.getAll(
      'SELECT * FROM tracking_events WHERE scope_id = ? AND media_id = ? AND id > ? ORDER BY id ASC',
      [input.scopeId, targetEvent.mediaId, targetEvent.seqId],
    );
    const subsequentEvents = subsequentRowsRaw.map(parseTrackingEventRow);
    const supersedingCheck = checkUndoSuperseding(targetEvent, subsequentEvents);

    if (!supersedingCheck.canUndo) {
      return {
        outcome: 'conflict',
        supersedingActionId: supersedingCheck.supersedingActionId,
        error: createAppError({
          kind: 'conflict',
          messageKey: 'errors.undoSuperseded',
          field: supersedingCheck.field,
          serverRevision: entry.revision,
          retryable: false,
        }),
      };
    }

    const nowIso = deps.now();
    const targetPayloadRaw: unknown = JSON.parse(targetEvent.payloadJson);
    let updatedEntry: UserMediaEntry = {
      ...entry,
      revision: entry.revision + 1,
      updatedAt: nowIso,
      syncState: isGuestScope(input.scopeId) ? 'local' : 'pending',
    };
    let undoEventType: TrackingEventType = targetEvent.eventType;
    let undoPayload: Record<string, unknown> = { undoneActionId: input.actionId };

    if (targetEvent.eventType === 'complete_unit') {
      const parsed = unitUndoPayloadSchema.parse(targetPayloadRaw);
      await deps.driver.run(
        'UPDATE user_unit_progress SET undone_at = ? WHERE scope_id = ? AND media_id = ? AND run_id = ? AND unit_id = ?',
        [nowIso, input.scopeId, entry.mediaId, parsed.runId, parsed.unitId],
      );
      if (
        updatedEntry.chapterProgress.mode === 'units' &&
        parsed.unitType === 'chapter' &&
        parsed.runId === updatedEntry.activeRunId
      ) {
        updatedEntry = {
          ...updatedEntry,
          chapterProgress: {
            mode: 'units',
            completedUnitIds: updatedEntry.chapterProgress.completedUnitIds.filter(
              (id) => id !== parsed.unitId,
            ),
            volumeCount: updatedEntry.chapterProgress.volumeCount,
          },
        };
      }
      undoEventType = 'undo_unit';
      undoPayload = {
        undoneActionId: input.actionId,
        unitId: parsed.unitId,
        runId: parsed.runId,
      };
    } else if (targetEvent.eventType === 'complete_movie') {
      const parsed = movieUndoPayloadSchema.parse(targetPayloadRaw);
      await deps.driver.run(
        'UPDATE user_unit_progress SET undone_at = ? WHERE scope_id = ? AND media_id = ? AND run_id = ? AND unit_id = ?',
        [nowIso, input.scopeId, entry.mediaId, parsed.runId, 'movie'],
      );
      undoEventType = 'undo_movie';
      undoPayload = {
        undoneActionId: input.actionId,
        runId: parsed.runId,
      };
    } else if (targetEvent.eventType === 'status_change') {
      const parsed = statusUndoPayloadSchema.parse(targetPayloadRaw);
      updatedEntry = { ...updatedEntry, status: parsed.previousStatus };
      undoEventType = 'status_change';
      undoPayload = {
        undoneActionId: input.actionId,
        previousStatus: entry.status,
        nextStatus: parsed.previousStatus,
      };
    } else if (targetEvent.eventType === 'set_score') {
      const parsed = scoreUndoPayloadSchema.parse(targetPayloadRaw);
      updatedEntry = { ...updatedEntry, score: parsed.previousScore };
      undoEventType = 'set_score';
      undoPayload = {
        undoneActionId: input.actionId,
        previousScore: entry.score,
        nextScore: parsed.previousScore,
      };
    } else if (targetEvent.eventType === 'set_note') {
      const parsed = noteUndoPayloadSchema.parse(targetPayloadRaw);
      updatedEntry = { ...updatedEntry, privateNote: parsed.previousNote };
      undoEventType = 'set_note';
      undoPayload = {
        undoneActionId: input.actionId,
        previousNote: entry.privateNote,
        nextNote: parsed.previousNote,
      };
    } else if (targetEvent.eventType === 'set_favorite') {
      const parsed = favoriteUndoPayloadSchema.parse(targetPayloadRaw);
      updatedEntry = { ...updatedEntry, isFavorite: parsed.previousFavorite };
      undoEventType = 'set_favorite';
      undoPayload = {
        undoneActionId: input.actionId,
        previousFavorite: entry.isFavorite,
        nextFavorite: parsed.previousFavorite,
      };
    } else if (targetEvent.eventType === 'set_showcase') {
      const parsed = showcaseUndoPayloadSchema.parse(targetPayloadRaw);
      updatedEntry = { ...updatedEntry, showInShowcase: parsed.previousShowcase };
      undoEventType = 'set_showcase';
      undoPayload = {
        undoneActionId: input.actionId,
        previousShowcase: entry.showInShowcase,
        nextShowcase: parsed.previousShowcase,
      };
    } else if (targetEvent.eventType === 'set_counter' || targetEvent.eventType === 'set_label') {
      const parsed = chapterUndoPayloadSchema.parse(targetPayloadRaw);
      updatedEntry = { ...updatedEntry, chapterProgress: parsed.previousChapterProgress };
      undoEventType =
        parsed.previousChapterProgress.mode === 'label' ? 'set_label' : 'set_counter';
      undoPayload = {
        undoneActionId: input.actionId,
        previousChapterProgress: entry.chapterProgress,
        nextChapterProgress: parsed.previousChapterProgress,
      };
    } else if (targetEvent.eventType === 'set_episode_progress') {
      const parsed = setEpisodeProgressUndoPayloadSchema.parse(targetPayloadRaw);
      for (const unitId of parsed.completedUnits) {
        await deps.driver.run(
          'UPDATE user_unit_progress SET undone_at = ? WHERE scope_id = ? AND media_id = ? AND run_id = ? AND unit_id = ?',
          [nowIso, input.scopeId, entry.mediaId, parsed.runId, unitId],
        );
      }
      for (const unitId of parsed.undoneUnitIds) {
        await deps.driver.run(
          'UPDATE user_unit_progress SET undone_at = NULL WHERE scope_id = ? AND media_id = ? AND run_id = ? AND unit_id = ?',
          [input.scopeId, entry.mediaId, parsed.runId, unitId],
        );
      }
      updatedEntry = { ...updatedEntry, episodeProgress: parsed.previousEpisodeProgress };
      undoEventType = 'set_episode_progress';
      undoPayload = {
        undoneActionId: input.actionId,
        runId: parsed.runId,
        previousEpisodeProgress: entry.episodeProgress ?? null,
        nextEpisodeProgress: parsed.previousEpisodeProgress,
        completedUnits: parsed.undoneUnitIds,
        undoneUnitIds: parsed.completedUnits,
      };
    } else if (targetEvent.eventType === 'set_chapter_units') {
      const parsed = setChapterUnitsUndoPayloadSchema.parse(targetPayloadRaw);
      for (const unitId of parsed.completedUnits) {
        await deps.driver.run(
          'UPDATE user_unit_progress SET undone_at = ? WHERE scope_id = ? AND media_id = ? AND run_id = ? AND unit_id = ?',
          [nowIso, input.scopeId, entry.mediaId, parsed.runId, unitId],
        );
      }
      for (const unitId of parsed.undoneUnitIds) {
        await deps.driver.run(
          'UPDATE user_unit_progress SET undone_at = NULL WHERE scope_id = ? AND media_id = ? AND run_id = ? AND unit_id = ?',
          [input.scopeId, entry.mediaId, parsed.runId, unitId],
        );
      }
      updatedEntry = { ...updatedEntry, chapterProgress: parsed.previousChapterProgress };
      undoEventType = 'set_chapter_units';
      undoPayload = {
        undoneActionId: input.actionId,
        runId: parsed.runId,
        previousChapterProgress: entry.chapterProgress,
        nextChapterProgress: parsed.previousChapterProgress,
        completedUnits: parsed.undoneUnitIds,
        undoneUnitIds: parsed.completedUnits,
      };
    } else {
      return {
        outcome: 'conflict',
        supersedingActionId: input.actionId,
        error: createAppError({
          kind: 'validation',
          messageKey: 'errors.actionNotUndoable',
          field: 'actionId',
          retryable: false,
        }),
      };
    }

    const undoPayloadHash = computeActionPayloadHash(undoEventType, undoPayload);
    const existingUndo = await findExistingEvent(deps.driver, input.scopeId, undoActionId);
    if (existingUndo !== null) {
      assertSamePayloadHash(existingUndo, undoPayloadHash, entry.revision);
      return {
        outcome: 'undone',
        entry,
        undoneActionId: input.actionId,
        event: existingUndo,
      };
    }

    await updateUserMedia(deps.driver, updatedEntry);
    const event = await recordTrackingEventAndOutbox(deps.driver, {
      actionId: undoActionId,
      scopeId: input.scopeId,
      mediaId: entry.mediaId,
      runId: targetEvent.runId,
      eventType: undoEventType,
      payload: undoPayload,
      payloadHash: undoPayloadHash,
      expectedRevision: entry.revision,
      createdAt: nowIso,
    });

    return {
      outcome: 'undone',
      entry: updatedEntry,
      undoneActionId: input.actionId,
      event,
    };
  });
}
