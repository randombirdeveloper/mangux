import { z } from 'zod';
import { runMigrations, type SqliteDriver } from '@/lib/storage';
import {
  chapterProgressModeSchema,
  createAppError,
  mediaKindSchema,
  mediaReleaseStatusSchema,
  primaryMediaKindSchema,
  syncStateSchema,
  trackingEventTypeSchema,
  trackingStatusSchema,
  trackingUnitTypeSchema,
  type AppError,
  type ChapterProgressMode,
  type TrackingEventRecord,
  type TrackingEventType,
  type TrackingStatus,
  type UnitProgressRecord,
  type UserMediaEntry,
} from '@/types';
import { applyConflictResolution } from './conflict-resolver';
import type { LibraryRepository } from './repository';
import {
  buildManualMediaArtifacts,
  canTransitionChapterModeToUnits,
  canonicalizeJson,
  checkUndoSuperseding,
  computeActionPayloadHash,
  createNextRunId,
  determineInitialChapterProgress,
  resolveStatusOnProgress,
  selectNextNormalReleasedUnit,
  shouldSuggestCompletion,
  uiScoreToInternal,
} from './rules';
import {
  entryConflictRecordSchema,
  isGuestScope,
  outboxStatusSchema,
  type AddEntryInput,
  type AddEntryResult,
  type CompleteMovieInput,
  type CompleteMovieResult,
  type CompleteUnitInput,
  type CompleteUnitResult,
  type ConflictResolutionChoice,
  type ConvertChapterModeInput,
  type CreateManualMediaInput,
  type CreateManualMediaResult,
  type DeleteEntryInput,
  type EntryConflictRecord,
  type IncrementProgressInput,
  type IncrementProgressResult,
  type LibraryListFilter,
  type ManualMediaRecord,
  type MutationResult,
  type OutboxItem,
  type OutboxStatus,
  type ScopeExportData,
  type ScopeSnapshot,
  type SetChapterCounterInput,
  type SetChapterLabelInput,
  type SetFavoriteInput,
  type SetPrivateNoteInput,
  type SetScoreInput,
  type SetShowcaseInput,
  type StartRewatchInput,
  type UndoActionInput,
  type UndoActionResult,
  type UpdateStatusInput,
} from './types';

export class LibraryDomainError extends Error {
  readonly appError: AppError;

  constructor(appError: AppError) {
    super(appError.messageKey);
    this.name = 'LibraryDomainError';
    this.appError = appError;
  }
}

const userMediaRowSchema = z.object({
  id: z.string(),
  scope_id: z.string(),
  media_id: z.string(),
  media_kind: mediaKindSchema,
  tracking_format: trackingUnitTypeSchema,
  status: trackingStatusSchema,
  score: z.number().int().nullable(),
  is_favorite: z.number().int(),
  private_note: z.string().nullable(),
  show_in_showcase: z.number().int(),
  active_run_id: z.string(),
  run_count: z.number().int(),
  chapter_progress_json: z.string(),
  revision: z.number().int(),
  updated_at: z.string(),
  sync_state: syncStateSchema,
  is_manual: z.number().int(),
  snapshot_title: z.string(),
  snapshot_poster_url: z.string().nullable(),
  snapshot_total_units: z.number().int().nullable(),
  snapshot_release_status: mediaReleaseStatusSchema,
  snapshot_runtime_minutes: z.number().nullable(),
  conflict_payload_json: z.string().nullable(),
});

const unitProgressRowSchema = z.object({
  id: z.string(),
  scope_id: z.string(),
  media_id: z.string(),
  unit_id: z.string(),
  run_id: z.string(),
  unit_type: z.enum(['movie', 'episode', 'chapter', 'volume']),
  runtime_minutes: z.number().nullable(),
  runtime_is_estimate: z.number().int(),
  completed_at: z.string(),
  undone_at: z.string().nullable(),
  action_id: z.string(),
});

const manualMediaRowSchema = z.object({
  id: z.string(),
  scope_id: z.string(),
  kind: primaryMediaKindSchema,
  tracking_format: trackingUnitTypeSchema,
  title: z.string(),
  total_units: z.number().int().nullable(),
  runtime_minutes: z.number().nullable(),
  last_chapter_label: z.string().nullable(),
  release_status: mediaReleaseStatusSchema,
  created_at: z.string(),
  updated_at: z.string(),
});

const trackingEventRowSchema = z.object({
  id: z.number().int(),
  action_id: z.string(),
  scope_id: z.string(),
  media_id: z.string(),
  run_id: z.string(),
  event_type: trackingEventTypeSchema,
  payload_json: z.string(),
  payload_hash: z.string(),
  expected_revision: z.number().int(),
  created_at: z.string(),
});

const outboxRowSchema = z.object({
  id: z.number().int(),
  action_id: z.string(),
  scope_id: z.string(),
  media_id: z.string(),
  event_type: trackingEventTypeSchema,
  payload_json: z.string(),
  payload_hash: z.string(),
  expected_revision: z.number().int(),
  status: outboxStatusSchema,
  attempt_count: z.number().int(),
  last_error: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});

const countRowSchema = z.object({
  total: z.number().int(),
});

const statusUndoPayloadSchema = z.object({
  previousStatus: trackingStatusSchema,
  nextStatus: trackingStatusSchema,
});

const scoreUndoPayloadSchema = z.object({
  previousScore: z.number().int().min(0).max(100).nullable(),
  nextScore: z.number().int().min(0).max(100).nullable(),
});

const noteUndoPayloadSchema = z.object({
  previousNote: z.string().nullable(),
  nextNote: z.string().nullable(),
});

const favoriteUndoPayloadSchema = z.object({
  previousFavorite: z.boolean(),
  nextFavorite: z.boolean(),
});

const showcaseUndoPayloadSchema = z.object({
  previousShowcase: z.boolean(),
  nextShowcase: z.boolean(),
});

const chapterUndoPayloadSchema = z.object({
  previousChapterProgress: chapterProgressModeSchema,
  nextChapterProgress: chapterProgressModeSchema,
});

const unitUndoPayloadSchema = z.object({
  unitId: z.string(),
  runId: z.string(),
  unitType: z.enum(['movie', 'episode', 'chapter', 'volume']),
});

const movieUndoPayloadSchema = z.object({
  runId: z.string(),
});

function parseUserMediaRow(raw: unknown): UserMediaEntry {
  const row = userMediaRowSchema.parse(raw);
  const chapterRaw: unknown = JSON.parse(row.chapter_progress_json);
  const chapterProgress = chapterProgressModeSchema.parse(chapterRaw);
  return {
    id: row.id,
    scopeId: row.scope_id,
    mediaId: row.media_id,
    mediaKind: row.media_kind,
    trackingFormat: row.tracking_format,
    status: row.status,
    score: row.score,
    isFavorite: row.is_favorite === 1,
    privateNote: row.private_note,
    showInShowcase: row.show_in_showcase === 1,
    activeRunId: row.active_run_id,
    runCount: row.run_count,
    chapterProgress,
    revision: row.revision,
    updatedAt: row.updated_at,
    syncState: row.sync_state,
    isManual: row.is_manual === 1,
    snapshotTitle: row.snapshot_title,
    snapshotPosterUrl: row.snapshot_poster_url,
    snapshotTotalUnits: row.snapshot_total_units,
    snapshotReleaseStatus: row.snapshot_release_status,
    snapshotRuntimeMinutes: row.snapshot_runtime_minutes,
  };
}

function parseUnitProgressRow(raw: unknown): UnitProgressRecord {
  const row = unitProgressRowSchema.parse(raw);
  return {
    id: row.id,
    scopeId: row.scope_id,
    mediaId: row.media_id,
    unitId: row.unit_id,
    runId: row.run_id,
    unitType: row.unit_type,
    runtimeMinutes: row.runtime_minutes,
    runtimeIsEstimate: row.runtime_is_estimate === 1,
    completedAt: row.completed_at,
    undoneAt: row.undone_at,
    actionId: row.action_id,
  };
}

function parseManualMediaRow(raw: unknown): ManualMediaRecord {
  const row = manualMediaRowSchema.parse(raw);
  return {
    id: row.id,
    scopeId: row.scope_id,
    kind: row.kind,
    trackingFormat: row.tracking_format,
    title: row.title,
    totalUnits: row.total_units,
    runtimeMinutes: row.runtime_minutes,
    lastChapterLabel: row.last_chapter_label,
    releaseStatus: row.release_status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function parseTrackingEventRow(raw: unknown): TrackingEventRecord & { readonly seqId: number } {
  const row = trackingEventRowSchema.parse(raw);
  return {
    seqId: row.id,
    actionId: row.action_id,
    scopeId: row.scope_id,
    mediaId: row.media_id,
    runId: row.run_id,
    eventType: row.event_type,
    payloadJson: row.payload_json,
    payloadHash: row.payload_hash,
    expectedRevision: row.expected_revision,
    createdAt: row.created_at,
  };
}

function parseOutboxRow(raw: unknown): OutboxItem {
  const row = outboxRowSchema.parse(raw);
  return {
    id: row.id,
    actionId: row.action_id,
    scopeId: row.scope_id,
    mediaId: row.media_id,
    eventType: row.event_type,
    payloadJson: row.payload_json,
    payloadHash: row.payload_hash,
    expectedRevision: row.expected_revision,
    status: row.status,
    attemptCount: row.attempt_count,
    lastError: row.last_error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface SqliteLibraryRepositoryOptions {
  readonly now?: () => string;
  readonly generateId?: (prefix: string) => string;
}

export class SqliteLibraryRepository implements LibraryRepository {
  private readonly driver: SqliteDriver;
  private readonly now: () => string;
  private readonly generateId: (prefix: string) => string;
  private idCounter = 0;

  constructor(driver: SqliteDriver, options: SqliteLibraryRepositoryOptions = {}) {
    this.driver = driver;
    this.now = options.now ?? (() => new Date().toISOString());
    this.generateId =
      options.generateId ??
      ((prefix: string) => {
        this.idCounter += 1;
        return `${prefix}-${Date.now()}-${this.idCounter}`;
      });
  }

  async initialize(): Promise<void> {
    await runMigrations(this.driver);
  }

  async listEntries(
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

    const rows = await this.driver.getAll(
      `SELECT * FROM user_media WHERE ${clauses.join(' AND ')} ORDER BY updated_at DESC, id ASC`,
      params,
    );
    return rows.map(parseUserMediaRow);
  }

  async getEntry(scopeId: string, mediaId: string): Promise<UserMediaEntry | null> {
    const row = await this.driver.getFirst(
      'SELECT * FROM user_media WHERE scope_id = ? AND media_id = ?',
      [scopeId, mediaId],
    );
    return row === null ? null : parseUserMediaRow(row);
  }

  async listUnitProgress(scopeId: string, mediaId?: string): Promise<readonly UnitProgressRecord[]> {
    if (mediaId !== undefined) {
      const rows = await this.driver.getAll(
        'SELECT * FROM user_unit_progress WHERE scope_id = ? AND media_id = ? ORDER BY completed_at ASC, id ASC',
        [scopeId, mediaId],
      );
      return rows.map(parseUnitProgressRow);
    }
    const rows = await this.driver.getAll(
      'SELECT * FROM user_unit_progress WHERE scope_id = ? ORDER BY completed_at ASC, id ASC',
      [scopeId],
    );
    return rows.map(parseUnitProgressRow);
  }

  async listManualMedia(scopeId: string): Promise<readonly ManualMediaRecord[]> {
    const rows = await this.driver.getAll(
      'SELECT * FROM local_manual_media WHERE scope_id = ? ORDER BY created_at ASC, id ASC',
      [scopeId],
    );
    return rows.map(parseManualMediaRow);
  }

  async listTrackingEvents(
    scopeId: string,
    mediaId?: string,
  ): Promise<readonly TrackingEventRecord[]> {
    const rows =
      mediaId !== undefined
        ? await this.driver.getAll(
            'SELECT * FROM tracking_events WHERE scope_id = ? AND media_id = ? ORDER BY id ASC',
            [scopeId, mediaId],
          )
        : await this.driver.getAll(
            'SELECT * FROM tracking_events WHERE scope_id = ? ORDER BY id ASC',
            [scopeId],
          );

    return rows.map((row) => {
      const parsed = parseTrackingEventRow(row);
      return {
        actionId: parsed.actionId,
        scopeId: parsed.scopeId,
        mediaId: parsed.mediaId,
        runId: parsed.runId,
        eventType: parsed.eventType,
        payloadJson: parsed.payloadJson,
        payloadHash: parsed.payloadHash,
        expectedRevision: parsed.expectedRevision,
        createdAt: parsed.createdAt,
      };
    });
  }

  async listOutbox(scopeId: string, status?: OutboxStatus): Promise<readonly OutboxItem[]> {
    const rows =
      status !== undefined
        ? await this.driver.getAll(
            'SELECT * FROM sync_outbox WHERE scope_id = ? AND status = ? ORDER BY id ASC',
            [scopeId, status],
          )
        : await this.driver.getAll(
            'SELECT * FROM sync_outbox WHERE scope_id = ? ORDER BY id ASC',
            [scopeId],
          );
    return rows.map(parseOutboxRow);
  }

  async getEntryConflict(scopeId: string, mediaId: string): Promise<EntryConflictRecord | null> {
    const row = await this.driver.getFirst(
      'SELECT conflict_payload_json FROM user_media WHERE scope_id = ? AND media_id = ?',
      [scopeId, mediaId],
    );
    if (row === null) {
      return null;
    }
    const parsedRow = z.object({ conflict_payload_json: z.string().nullable() }).parse(row);
    if (parsedRow.conflict_payload_json === null) {
      return null;
    }
    const parsedJson: unknown = JSON.parse(parsedRow.conflict_payload_json);
    return entryConflictRecordSchema.parse(parsedJson);
  }

  async addOrGetEntry(input: AddEntryInput): Promise<AddEntryResult> {
    const actionId = input.actionId ?? this.generateId('act');
    const payload = {
      mediaId: input.media.mediaId,
      mediaKind: input.media.mediaKind,
      trackingFormat: input.media.trackingFormat,
      isManual: input.media.isManual,
    };
    const payloadHash = computeActionPayloadHash('add', payload);

    return this.driver.withTransaction(async () => {
      const existingEvent = await this.findExistingEvent(input.scopeId, actionId);
      if (existingEvent !== null) {
        this.assertSamePayloadHash(existingEvent, payloadHash, 0);
        const existingEntry = await this.getEntryOrThrow(input.scopeId, input.media.mediaId);
        return { entry: existingEntry, created: false, event: existingEvent };
      }

      const existingEntry = await this.getEntry(input.scopeId, input.media.mediaId);
      if (existingEntry !== null) {
        return { entry: existingEntry, created: false, event: null };
      }

      const nowIso = this.now();
      const chapterProgress = determineInitialChapterProgress(
        input.media.trackingFormat,
        input.units ?? [],
        input.lastChapterLabel,
      );
      const syncState = isGuestScope(input.scopeId) ? 'local' : 'pending';
      const entry: UserMediaEntry = {
        id: this.generateId('um'),
        scopeId: input.scopeId,
        mediaId: input.media.mediaId,
        mediaKind: input.media.mediaKind,
        trackingFormat: input.media.trackingFormat,
        status: 'planned',
        score: null,
        isFavorite: false,
        privateNote: null,
        showInShowcase: false,
        activeRunId: 'run-1',
        runCount: 1,
        chapterProgress,
        revision: 1,
        updatedAt: nowIso,
        syncState,
        isManual: input.media.isManual,
        snapshotTitle: input.media.title,
        snapshotPosterUrl: input.media.posterUrl,
        snapshotTotalUnits: input.media.totalUnits,
        snapshotReleaseStatus: input.media.releaseStatus,
        snapshotRuntimeMinutes: input.media.runtimeMinutes,
      };

      await this.insertUserMedia(entry);
      const event = await this.recordEventAndOutbox({
        actionId,
        scopeId: input.scopeId,
        mediaId: entry.mediaId,
        runId: entry.activeRunId,
        eventType: 'add',
        payload,
        payloadHash,
        expectedRevision: 0,
        createdAt: nowIso,
      });

      return { entry, created: true, event };
    });
  }

  async createManualMedia(input: CreateManualMediaInput): Promise<CreateManualMediaResult> {
    const nowIso = this.now();
    const mediaId = input.mediaId ?? this.generateId('manual');
    const built = buildManualMediaArtifacts(input.scopeId, input.input, mediaId, nowIso);
    if (!built.ok) {
      throw new LibraryDomainError(built.error);
    }

    const actionId = input.actionId ?? this.generateId('act');
    const payload = {
      mediaId: built.manualMedia.id,
      kind: built.manualMedia.kind,
      title: built.manualMedia.title,
      totalUnits: built.manualMedia.totalUnits,
      runtimeMinutes: built.manualMedia.runtimeMinutes,
      lastChapterLabel: built.manualMedia.lastChapterLabel,
    };
    const payloadHash = computeActionPayloadHash('add', payload);

    return this.driver.withTransaction(async () => {
      const existingEvent = await this.findExistingEvent(input.scopeId, actionId);
      if (existingEvent !== null) {
        this.assertSamePayloadHash(existingEvent, payloadHash, 0);
        const existingEntry = await this.getEntryOrThrow(input.scopeId, built.manualMedia.id);
        const manualRow = await this.driver.getFirst(
          'SELECT * FROM local_manual_media WHERE scope_id = ? AND id = ?',
          [input.scopeId, built.manualMedia.id],
        );
        if (manualRow === null) {
          throw new LibraryDomainError(
            createAppError({
              kind: 'notFound',
              messageKey: 'errors.manualMediaNotFound',
              retryable: false,
            }),
          );
        }
        return {
          manualMedia: parseManualMediaRow(manualRow),
          entry: existingEntry,
          event: existingEvent,
        };
      }

      await this.driver.run(
        `INSERT INTO local_manual_media (
          id, scope_id, kind, tracking_format, title, total_units,
          runtime_minutes, last_chapter_label, release_status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          built.manualMedia.id,
          built.manualMedia.scopeId,
          built.manualMedia.kind,
          built.manualMedia.trackingFormat,
          built.manualMedia.title,
          built.manualMedia.totalUnits,
          built.manualMedia.runtimeMinutes,
          built.manualMedia.lastChapterLabel,
          built.manualMedia.releaseStatus,
          built.manualMedia.createdAt,
          built.manualMedia.updatedAt,
        ],
      );

      const chapterProgress = determineInitialChapterProgress(
        built.snapshot.trackingFormat,
        [],
        built.manualMedia.lastChapterLabel,
      );
      const syncState = isGuestScope(input.scopeId) ? 'local' : 'pending';
      const entry: UserMediaEntry = {
        id: this.generateId('um'),
        scopeId: input.scopeId,
        mediaId: built.snapshot.mediaId,
        mediaKind: built.snapshot.mediaKind,
        trackingFormat: built.snapshot.trackingFormat,
        status: 'planned',
        score: null,
        isFavorite: false,
        privateNote: null,
        showInShowcase: false,
        activeRunId: 'run-1',
        runCount: 1,
        chapterProgress,
        revision: 1,
        updatedAt: nowIso,
        syncState,
        isManual: true,
        snapshotTitle: built.snapshot.title,
        snapshotPosterUrl: null,
        snapshotTotalUnits: built.snapshot.totalUnits,
        snapshotReleaseStatus: built.snapshot.releaseStatus,
        snapshotRuntimeMinutes: built.snapshot.runtimeMinutes,
      };

      await this.insertUserMedia(entry);
      const event = await this.recordEventAndOutbox({
        actionId,
        scopeId: input.scopeId,
        mediaId: entry.mediaId,
        runId: entry.activeRunId,
        eventType: 'add',
        payload,
        payloadHash,
        expectedRevision: 0,
        createdAt: nowIso,
      });

      return { manualMedia: built.manualMedia, entry, event };
    });
  }

  async completeMovie(input: CompleteMovieInput): Promise<CompleteMovieResult> {
    const actionId = input.actionId ?? this.generateId('act');

    return this.driver.withTransaction(async () => {
      const entry = await this.getEntryOrThrow(input.scopeId, input.mediaId);
      const statusCheck = resolveStatusOnProgress(entry.status, input.confirmResume ?? false);
      if (!statusCheck.allowed) {
        return {
          outcome: 'requiresResumeConfirmation',
          entry,
          currentStatus: statusCheck.currentStatus,
        };
      }

      const runtimeMinutes =
        input.runtimeMinutes !== undefined ? input.runtimeMinutes : entry.snapshotRuntimeMinutes;
      const runtimeIsEstimate = input.runtimeIsEstimate ?? false;

      const payload = {
        runId: entry.activeRunId,
        runtimeMinutes,
        runtimeIsEstimate,
      };
      const payloadHash = computeActionPayloadHash('complete_movie', payload);

      const existingEvent = await this.findExistingEvent(input.scopeId, actionId);
      if (existingEvent !== null) {
        this.assertSamePayloadHash(existingEvent, payloadHash, entry.revision);
        const existingUnit = await this.findUnitProgress(
          input.scopeId,
          input.mediaId,
          entry.activeRunId,
          'movie',
        );
        if (existingUnit === null) {
          throw new LibraryDomainError(
            createAppError({
              kind: 'storage',
              messageKey: 'errors.unitProgressMissing',
              retryable: false,
            }),
          );
        }
        return {
          outcome: 'applied',
          entry,
          unitProgress: existingUnit,
          event: existingEvent,
          alreadyCompletedInRun: true,
        };
      }

      const existingUnit = await this.findUnitProgress(
        input.scopeId,
        input.mediaId,
        entry.activeRunId,
        'movie',
      );
      const nowIso = this.now();

      if (existingUnit !== null && existingUnit.undoneAt === null) {
        const previousEvent = await this.findExistingEvent(input.scopeId, existingUnit.actionId);
        const fallbackEvent: TrackingEventRecord = previousEvent ?? {
          actionId: existingUnit.actionId,
          scopeId: input.scopeId,
          mediaId: input.mediaId,
          runId: entry.activeRunId,
          eventType: 'complete_movie',
          payloadJson: canonicalizeJson(payload),
          payloadHash,
          expectedRevision: entry.revision,
          createdAt: existingUnit.completedAt,
        };
        return {
          outcome: 'applied',
          entry,
          unitProgress: existingUnit,
          event: fallbackEvent,
          alreadyCompletedInRun: true,
        };
      }

      const unitRecord: UnitProgressRecord = {
        id: existingUnit?.id ?? this.generateId('up'),
        scopeId: input.scopeId,
        mediaId: input.mediaId,
        unitId: 'movie',
        runId: entry.activeRunId,
        unitType: 'movie',
        runtimeMinutes,
        runtimeIsEstimate,
        completedAt: nowIso,
        undoneAt: null,
        actionId,
      };

      await this.upsertUnitProgress(unitRecord);

      const updatedEntry: UserMediaEntry = {
        ...entry,
        status: 'completed',
        revision: entry.revision + 1,
        updatedAt: nowIso,
        syncState: isGuestScope(input.scopeId) ? 'local' : 'pending',
      };
      await this.updateUserMedia(updatedEntry);

      const event = await this.recordEventAndOutbox({
        actionId,
        scopeId: input.scopeId,
        mediaId: input.mediaId,
        runId: entry.activeRunId,
        eventType: 'complete_movie',
        payload,
        payloadHash,
        expectedRevision: entry.revision,
        createdAt: nowIso,
      });

      return {
        outcome: 'applied',
        entry: updatedEntry,
        unitProgress: unitRecord,
        event,
        alreadyCompletedInRun: false,
      };
    });
  }

  async incrementProgress(input: IncrementProgressInput): Promise<IncrementProgressResult> {
    const entry = await this.getEntryOrThrow(input.scopeId, input.mediaId);

    const statusCheck = resolveStatusOnProgress(entry.status, input.confirmResume ?? false);
    if (!statusCheck.allowed) {
      return {
        outcome: 'requiresResumeConfirmation',
        entry,
        currentStatus: statusCheck.currentStatus,
      };
    }

    if (entry.trackingFormat === 'movie') {
      const movieResult = await this.completeMovie({
        scopeId: input.scopeId,
        mediaId: input.mediaId,
        ...(input.confirmResume !== undefined ? { confirmResume: input.confirmResume } : {}),
        ...(input.actionId !== undefined ? { actionId: input.actionId } : {}),
      });
      if (movieResult.outcome === 'requiresResumeConfirmation') {
        return movieResult;
      }
      if (movieResult.alreadyCompletedInRun) {
        return {
          outcome: 'noEligibleUnit',
          entry: movieResult.entry,
          reason: 'alreadyCompletedRun',
        };
      }
      return {
        outcome: 'applied',
        entry: movieResult.entry,
        unitProgress: movieResult.unitProgress,
        event: movieResult.event,
        suggestCompletion: false,
      };
    }

    if (entry.trackingFormat === 'chapter') {
      if (entry.chapterProgress.mode === 'label') {
        return {
          outcome: 'openEditor',
          entry,
        };
      }

      if (entry.chapterProgress.mode === 'counter') {
        const nextCount = entry.chapterProgress.chapterCount + 1;
        const counterResult = await this.setChapterCounter({
          scopeId: input.scopeId,
          mediaId: input.mediaId,
          chapterCount: nextCount,
          volumeCount: entry.chapterProgress.volumeCount,
          ...(input.confirmResume !== undefined ? { confirmResume: input.confirmResume } : {}),
          ...(input.actionId !== undefined ? { actionId: input.actionId } : {}),
        });
        if (counterResult.outcome === 'requiresResumeConfirmation') {
          return counterResult;
        }
        return {
          outcome: 'applied',
          entry: counterResult.entry,
          unitProgress: null,
          event: counterResult.event,
          suggestCompletion: counterResult.suggestCompletion,
        };
      }
    }

    const units = input.units ?? [];
    const existingUnits = await this.listUnitProgress(input.scopeId, input.mediaId);
    const completedIdsInRun = new Set(
      existingUnits
        .filter((u) => u.runId === entry.activeRunId && u.undoneAt === null)
        .map((u) => u.unitId),
    );

    const nextUnit = selectNextNormalReleasedUnit(units, completedIdsInRun);
    if (nextUnit === null) {
      const hasNormalReleased = units.some((u) => !u.isSpecial && u.isReleased);
      return {
        outcome: 'noEligibleUnit',
        entry,
        reason: hasNormalReleased ? 'allCompleted' : 'onlySpecialOrUpcoming',
      };
    }

    const unitResult = await this.completeUnit({
      scopeId: input.scopeId,
      mediaId: input.mediaId,
      unit: nextUnit,
      allUnits: units,
      ...(input.confirmResume !== undefined ? { confirmResume: input.confirmResume } : {}),
      ...(input.actionId !== undefined ? { actionId: input.actionId } : {}),
    });

    if (unitResult.outcome === 'requiresResumeConfirmation') {
      return unitResult;
    }

    return {
      outcome: 'applied',
      entry: unitResult.entry,
      unitProgress: unitResult.unitProgress,
      event: unitResult.event,
      suggestCompletion: unitResult.suggestCompletion,
    };
  }

  async completeUnit(input: CompleteUnitInput): Promise<CompleteUnitResult> {
    const actionId = input.actionId ?? this.generateId('act');

    return this.driver.withTransaction(async () => {
      const entry = await this.getEntryOrThrow(input.scopeId, input.mediaId);
      const statusCheck = resolveStatusOnProgress(entry.status, input.confirmResume ?? false);
      if (!statusCheck.allowed) {
        return {
          outcome: 'requiresResumeConfirmation',
          entry,
          currentStatus: statusCheck.currentStatus,
        };
      }

      const payload = {
        unitId: input.unit.id,
        runId: entry.activeRunId,
        unitType: input.unit.unitType,
        runtimeMinutes: input.unit.runtimeMinutes,
        runtimeIsEstimate: input.unit.runtimeIsEstimate,
      };
      const payloadHash = computeActionPayloadHash('complete_unit', payload);

      const existingEvent = await this.findExistingEvent(input.scopeId, actionId);
      if (existingEvent !== null) {
        this.assertSamePayloadHash(existingEvent, payloadHash, entry.revision);
        const existingUnit = await this.findUnitProgress(
          input.scopeId,
          input.mediaId,
          entry.activeRunId,
          input.unit.id,
        );
        if (existingUnit === null) {
          throw new LibraryDomainError(
            createAppError({
              kind: 'storage',
              messageKey: 'errors.unitProgressMissing',
              retryable: false,
            }),
          );
        }
        return {
          outcome: 'applied',
          entry,
          unitProgress: existingUnit,
          event: existingEvent,
          suggestCompletion: false,
          alreadyCompletedInRun: true,
        };
      }

      const existingUnit = await this.findUnitProgress(
        input.scopeId,
        input.mediaId,
        entry.activeRunId,
        input.unit.id,
      );
      if (existingUnit !== null && existingUnit.undoneAt === null) {
        const previousEvent = await this.findExistingEvent(input.scopeId, existingUnit.actionId);
        const fallbackEvent: TrackingEventRecord = previousEvent ?? {
          actionId: existingUnit.actionId,
          scopeId: input.scopeId,
          mediaId: input.mediaId,
          runId: entry.activeRunId,
          eventType: 'complete_unit',
          payloadJson: canonicalizeJson(payload),
          payloadHash,
          expectedRevision: entry.revision,
          createdAt: existingUnit.completedAt,
        };
        return {
          outcome: 'applied',
          entry,
          unitProgress: existingUnit,
          event: fallbackEvent,
          suggestCompletion: false,
          alreadyCompletedInRun: true,
        };
      }

      const nowIso = this.now();
      const unitRecord: UnitProgressRecord = {
        id: existingUnit?.id ?? this.generateId('up'),
        scopeId: input.scopeId,
        mediaId: input.mediaId,
        unitId: input.unit.id,
        runId: entry.activeRunId,
        unitType: input.unit.unitType,
        runtimeMinutes: input.unit.runtimeMinutes,
        runtimeIsEstimate: input.unit.runtimeIsEstimate,
        completedAt: nowIso,
        undoneAt: null,
        actionId,
      };
      await this.upsertUnitProgress(unitRecord);

      let nextChapterProgress = entry.chapterProgress;
      if (
        entry.trackingFormat === 'chapter' &&
        entry.chapterProgress.mode === 'units' &&
        input.unit.unitType === 'chapter'
      ) {
        const nextIds = Array.from(
          new Set([...entry.chapterProgress.completedUnitIds, input.unit.id]),
        ).sort();
        nextChapterProgress = {
          mode: 'units',
          completedUnitIds: nextIds,
          volumeCount: entry.chapterProgress.volumeCount,
        };
      }

      const updatedEntry: UserMediaEntry = {
        ...entry,
        status: statusCheck.nextStatus,
        chapterProgress: nextChapterProgress,
        revision: entry.revision + 1,
        updatedAt: nowIso,
        syncState: isGuestScope(input.scopeId) ? 'local' : 'pending',
      };
      await this.updateUserMedia(updatedEntry);

      const event = await this.recordEventAndOutbox({
        actionId,
        scopeId: input.scopeId,
        mediaId: input.mediaId,
        runId: entry.activeRunId,
        eventType: 'complete_unit',
        payload,
        payloadHash,
        expectedRevision: entry.revision,
        createdAt: nowIso,
      });

      const allRunUnits = await this.listUnitProgress(input.scopeId, input.mediaId);
      const completedInRun = new Set(
        allRunUnits
          .filter((u) => u.runId === entry.activeRunId && u.undoneAt === null)
          .map((u) => u.unitId),
      );
      const suggestCompletion = shouldSuggestCompletion(
        updatedEntry,
        input.allUnits ?? [input.unit],
        completedInRun,
      );

      return {
        outcome: 'applied',
        entry: updatedEntry,
        unitProgress: unitRecord,
        event,
        suggestCompletion,
        alreadyCompletedInRun: false,
      };
    });
  }

  async setChapterCounter(input: SetChapterCounterInput): Promise<MutationResult> {
    if (!Number.isFinite(input.chapterCount) || input.chapterCount < 0) {
      throw new LibraryDomainError(
        createAppError({
          kind: 'validation',
          messageKey: 'errors.invalidChapterCount',
          field: 'chapterCount',
          retryable: false,
        }),
      );
    }
    const actionId = input.actionId ?? this.generateId('act');

    return this.driver.withTransaction(async () => {
      const entry = await this.getEntryOrThrow(input.scopeId, input.mediaId);
      const statusCheck = resolveStatusOnProgress(entry.status, input.confirmResume ?? false);
      if (!statusCheck.allowed) {
        return {
          outcome: 'requiresResumeConfirmation',
          entry,
          currentStatus: statusCheck.currentStatus,
        };
      }

      const nextChapterProgress: ChapterProgressMode = {
        mode: 'counter',
        chapterCount: input.chapterCount,
        volumeCount: input.volumeCount ?? entry.chapterProgress.volumeCount,
      };
      const payload = {
        previousChapterProgress: entry.chapterProgress,
        nextChapterProgress,
      };
      const payloadHash = computeActionPayloadHash('set_counter', payload);

      const existingEvent = await this.findExistingEvent(input.scopeId, actionId);
      if (existingEvent !== null) {
        this.assertSamePayloadHash(existingEvent, payloadHash, entry.revision);
        return {
          outcome: 'applied',
          entry,
          event: existingEvent,
          suggestCompletion: false,
        };
      }

      const nowIso = this.now();
      const nextStatus: TrackingStatus =
        input.chapterCount > 0 ? statusCheck.nextStatus : entry.status;
      const updatedEntry: UserMediaEntry = {
        ...entry,
        status: nextStatus,
        chapterProgress: nextChapterProgress,
        revision: entry.revision + 1,
        updatedAt: nowIso,
        syncState: isGuestScope(input.scopeId) ? 'local' : 'pending',
      };
      await this.updateUserMedia(updatedEntry);

      const event = await this.recordEventAndOutbox({
        actionId,
        scopeId: input.scopeId,
        mediaId: input.mediaId,
        runId: entry.activeRunId,
        eventType: 'set_counter',
        payload,
        payloadHash,
        expectedRevision: entry.revision,
        createdAt: nowIso,
      });

      const suggestCompletion = shouldSuggestCompletion(updatedEntry, [], new Set());

      return {
        outcome: 'applied',
        entry: updatedEntry,
        event,
        suggestCompletion,
      };
    });
  }

  async setChapterLabel(input: SetChapterLabelInput): Promise<MutationResult> {
    const trimmed = input.lastLabel.trim();
    if (trimmed.length === 0) {
      throw new LibraryDomainError(
        createAppError({
          kind: 'validation',
          messageKey: 'errors.invalidChapterLabel',
          field: 'lastLabel',
          retryable: false,
        }),
      );
    }
    const actionId = input.actionId ?? this.generateId('act');

    return this.driver.withTransaction(async () => {
      const entry = await this.getEntryOrThrow(input.scopeId, input.mediaId);
      const statusCheck = resolveStatusOnProgress(entry.status, input.confirmResume ?? false);
      if (!statusCheck.allowed) {
        return {
          outcome: 'requiresResumeConfirmation',
          entry,
          currentStatus: statusCheck.currentStatus,
        };
      }

      const nextChapterProgress: ChapterProgressMode = {
        mode: 'label',
        lastLabel: trimmed,
        volumeCount: input.volumeCount ?? entry.chapterProgress.volumeCount,
      };
      const payload = {
        previousChapterProgress: entry.chapterProgress,
        nextChapterProgress,
      };
      const payloadHash = computeActionPayloadHash('set_label', payload);

      const existingEvent = await this.findExistingEvent(input.scopeId, actionId);
      if (existingEvent !== null) {
        this.assertSamePayloadHash(existingEvent, payloadHash, entry.revision);
        return {
          outcome: 'applied',
          entry,
          event: existingEvent,
          suggestCompletion: false,
        };
      }

      const nowIso = this.now();
      const updatedEntry: UserMediaEntry = {
        ...entry,
        status: statusCheck.nextStatus,
        chapterProgress: nextChapterProgress,
        revision: entry.revision + 1,
        updatedAt: nowIso,
        syncState: isGuestScope(input.scopeId) ? 'local' : 'pending',
      };
      await this.updateUserMedia(updatedEntry);

      const event = await this.recordEventAndOutbox({
        actionId,
        scopeId: input.scopeId,
        mediaId: input.mediaId,
        runId: entry.activeRunId,
        eventType: 'set_label',
        payload,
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

  async convertChapterModeToUnits(input: ConvertChapterModeInput): Promise<MutationResult> {
    const actionId = input.actionId ?? this.generateId('act');

    return this.driver.withTransaction(async () => {
      const entry = await this.getEntryOrThrow(input.scopeId, input.mediaId);
      if (
        !canTransitionChapterModeToUnits(
          entry.chapterProgress,
          input.explicitUserConfirmation,
        )
      ) {
        throw new LibraryDomainError(
          createAppError({
            kind: 'validation',
            messageKey: 'errors.chapterConversionRequiresConfirmation',
            field: 'chapterProgress',
            retryable: false,
          }),
        );
      }

      const nextChapterProgress: ChapterProgressMode = {
        mode: 'units',
        completedUnitIds: Array.from(new Set(input.completedUnitIds)).sort(),
        volumeCount: entry.chapterProgress.volumeCount,
      };
      const payload = {
        previousChapterProgress: entry.chapterProgress,
        nextChapterProgress,
      };
      const payloadHash = computeActionPayloadHash('set_counter', payload);

      const existingEvent = await this.findExistingEvent(input.scopeId, actionId);
      if (existingEvent !== null) {
        this.assertSamePayloadHash(existingEvent, payloadHash, entry.revision);
        return {
          outcome: 'applied',
          entry,
          event: existingEvent,
          suggestCompletion: false,
        };
      }

      const nowIso = this.now();
      const updatedEntry: UserMediaEntry = {
        ...entry,
        chapterProgress: nextChapterProgress,
        revision: entry.revision + 1,
        updatedAt: nowIso,
        syncState: isGuestScope(input.scopeId) ? 'local' : 'pending',
      };
      await this.updateUserMedia(updatedEntry);

      const event = await this.recordEventAndOutbox({
        actionId,
        scopeId: input.scopeId,
        mediaId: input.mediaId,
        runId: entry.activeRunId,
        eventType: 'set_counter',
        payload,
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

  async updateStatus(input: UpdateStatusInput): Promise<MutationResult> {
    const actionId = input.actionId ?? this.generateId('act');

    return this.driver.withTransaction(async () => {
      const entry = await this.getEntryOrThrow(input.scopeId, input.mediaId);
      const payload = {
        previousStatus: entry.status,
        nextStatus: input.status,
      };
      const payloadHash = computeActionPayloadHash('status_change', payload);

      const existingEvent = await this.findExistingEvent(input.scopeId, actionId);
      if (existingEvent !== null) {
        this.assertSamePayloadHash(existingEvent, payloadHash, entry.revision);
        return {
          outcome: 'applied',
          entry,
          event: existingEvent,
          suggestCompletion: false,
        };
      }

      const nowIso = this.now();
      if (entry.trackingFormat === 'movie' && input.status === 'completed') {
        const existingMovieUnit = await this.findUnitProgress(
          input.scopeId,
          input.mediaId,
          entry.activeRunId,
          'movie',
        );
        if (existingMovieUnit === null || existingMovieUnit.undoneAt !== null) {
          await this.upsertUnitProgress({
            id: existingMovieUnit?.id ?? this.generateId('up'),
            scopeId: input.scopeId,
            mediaId: input.mediaId,
            unitId: 'movie',
            runId: entry.activeRunId,
            unitType: 'movie',
            runtimeMinutes: entry.snapshotRuntimeMinutes,
            runtimeIsEstimate: false,
            completedAt: nowIso,
            undoneAt: null,
            actionId,
          });
        }
      }

      const updatedEntry: UserMediaEntry = {
        ...entry,
        status: input.status,
        revision: entry.revision + 1,
        updatedAt: nowIso,
        syncState: isGuestScope(input.scopeId) ? 'local' : 'pending',
      };
      await this.updateUserMedia(updatedEntry);

      const event = await this.recordEventAndOutbox({
        actionId,
        scopeId: input.scopeId,
        mediaId: input.mediaId,
        runId: entry.activeRunId,
        eventType: 'status_change',
        payload,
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

  async setScore(input: SetScoreInput): Promise<MutationResult> {
    const validated = uiScoreToInternal(input.uiScore);
    if (!validated.ok) {
      throw new LibraryDomainError(validated.error);
    }
    const actionId = input.actionId ?? this.generateId('act');

    return this.driver.withTransaction(async () => {
      const entry = await this.getEntryOrThrow(input.scopeId, input.mediaId);
      const payload = {
        previousScore: entry.score,
        nextScore: validated.value,
      };
      const payloadHash = computeActionPayloadHash('set_score', payload);

      const existingEvent = await this.findExistingEvent(input.scopeId, actionId);
      if (existingEvent !== null) {
        this.assertSamePayloadHash(existingEvent, payloadHash, entry.revision);
        return {
          outcome: 'applied',
          entry,
          event: existingEvent,
          suggestCompletion: false,
        };
      }

      const nowIso = this.now();
      const updatedEntry: UserMediaEntry = {
        ...entry,
        score: validated.value,
        revision: entry.revision + 1,
        updatedAt: nowIso,
        syncState: isGuestScope(input.scopeId) ? 'local' : 'pending',
      };
      await this.updateUserMedia(updatedEntry);

      const event = await this.recordEventAndOutbox({
        actionId,
        scopeId: input.scopeId,
        mediaId: input.mediaId,
        runId: entry.activeRunId,
        eventType: 'set_score',
        payload,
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

  async setPrivateNote(input: SetPrivateNoteInput): Promise<MutationResult> {
    const actionId = input.actionId ?? this.generateId('act');
    const normalizedNote =
      input.privateNote !== null && input.privateNote.trim().length > 0
        ? input.privateNote
        : null;

    return this.driver.withTransaction(async () => {
      const entry = await this.getEntryOrThrow(input.scopeId, input.mediaId);
      const payload = {
        previousNote: entry.privateNote,
        nextNote: normalizedNote,
      };
      const payloadHash = computeActionPayloadHash('set_note', payload);

      const existingEvent = await this.findExistingEvent(input.scopeId, actionId);
      if (existingEvent !== null) {
        this.assertSamePayloadHash(existingEvent, payloadHash, entry.revision);
        return {
          outcome: 'applied',
          entry,
          event: existingEvent,
          suggestCompletion: false,
        };
      }

      const nowIso = this.now();
      const updatedEntry: UserMediaEntry = {
        ...entry,
        privateNote: normalizedNote,
        revision: entry.revision + 1,
        updatedAt: nowIso,
        syncState: isGuestScope(input.scopeId) ? 'local' : 'pending',
      };
      await this.updateUserMedia(updatedEntry);

      const event = await this.recordEventAndOutbox({
        actionId,
        scopeId: input.scopeId,
        mediaId: input.mediaId,
        runId: entry.activeRunId,
        eventType: 'set_note',
        payload,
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

  async setFavorite(input: SetFavoriteInput): Promise<MutationResult> {
    const actionId = input.actionId ?? this.generateId('act');

    return this.driver.withTransaction(async () => {
      const entry = await this.getEntryOrThrow(input.scopeId, input.mediaId);
      const payload = {
        previousFavorite: entry.isFavorite,
        nextFavorite: input.isFavorite,
      };
      const payloadHash = computeActionPayloadHash('set_favorite', payload);

      const existingEvent = await this.findExistingEvent(input.scopeId, actionId);
      if (existingEvent !== null) {
        this.assertSamePayloadHash(existingEvent, payloadHash, entry.revision);
        return {
          outcome: 'applied',
          entry,
          event: existingEvent,
          suggestCompletion: false,
        };
      }

      const nowIso = this.now();
      const updatedEntry: UserMediaEntry = {
        ...entry,
        isFavorite: input.isFavorite,
        revision: entry.revision + 1,
        updatedAt: nowIso,
        syncState: isGuestScope(input.scopeId) ? 'local' : 'pending',
      };
      await this.updateUserMedia(updatedEntry);

      const event = await this.recordEventAndOutbox({
        actionId,
        scopeId: input.scopeId,
        mediaId: input.mediaId,
        runId: entry.activeRunId,
        eventType: 'set_favorite',
        payload,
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

  async setShowcase(input: SetShowcaseInput): Promise<MutationResult> {
    const actionId = input.actionId ?? this.generateId('act');

    return this.driver.withTransaction(async () => {
      const entry = await this.getEntryOrThrow(input.scopeId, input.mediaId);
      const payload = {
        previousShowcase: entry.showInShowcase,
        nextShowcase: input.showInShowcase,
      };
      const payloadHash = computeActionPayloadHash('set_showcase', payload);

      const existingEvent = await this.findExistingEvent(input.scopeId, actionId);
      if (existingEvent !== null) {
        this.assertSamePayloadHash(existingEvent, payloadHash, entry.revision);
        return {
          outcome: 'applied',
          entry,
          event: existingEvent,
          suggestCompletion: false,
        };
      }

      const nowIso = this.now();
      const updatedEntry: UserMediaEntry = {
        ...entry,
        showInShowcase: input.showInShowcase,
        revision: entry.revision + 1,
        updatedAt: nowIso,
        syncState: isGuestScope(input.scopeId) ? 'local' : 'pending',
      };
      await this.updateUserMedia(updatedEntry);

      const event = await this.recordEventAndOutbox({
        actionId,
        scopeId: input.scopeId,
        mediaId: input.mediaId,
        runId: entry.activeRunId,
        eventType: 'set_showcase',
        payload,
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

  async startRewatch(input: StartRewatchInput): Promise<MutationResult> {
    const actionId = input.actionId ?? this.generateId('act');

    return this.driver.withTransaction(async () => {
      const entry = await this.getEntryOrThrow(input.scopeId, input.mediaId);
      const nextRunId = createNextRunId(entry.runCount);
      const payload = {
        previousRunId: entry.activeRunId,
        nextRunId,
        nextRunCount: entry.runCount + 1,
      };
      const payloadHash = computeActionPayloadHash('start_rewatch', payload);

      const existingEvent = await this.findExistingEvent(input.scopeId, actionId);
      if (existingEvent !== null) {
        this.assertSamePayloadHash(existingEvent, payloadHash, entry.revision);
        return {
          outcome: 'applied',
          entry,
          event: existingEvent,
          suggestCompletion: false,
        };
      }

      const nowIso = this.now();
      const nextChapterProgress: ChapterProgressMode =
        entry.chapterProgress.mode === 'units'
          ? {
              mode: 'units',
              completedUnitIds: [],
              volumeCount: entry.chapterProgress.volumeCount,
            }
          : entry.chapterProgress;

      const updatedEntry: UserMediaEntry = {
        ...entry,
        status: 'inProgress',
        activeRunId: nextRunId,
        runCount: entry.runCount + 1,
        chapterProgress: nextChapterProgress,
        revision: entry.revision + 1,
        updatedAt: nowIso,
        syncState: isGuestScope(input.scopeId) ? 'local' : 'pending',
      };
      await this.updateUserMedia(updatedEntry);

      const event = await this.recordEventAndOutbox({
        actionId,
        scopeId: input.scopeId,
        mediaId: input.mediaId,
        runId: nextRunId,
        eventType: 'start_rewatch',
        payload,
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

  async undoAction(input: UndoActionInput): Promise<UndoActionResult> {
    const undoActionId = input.undoActionId ?? this.generateId('undo');

    return this.driver.withTransaction(async () => {
      const targetRowRaw = await this.driver.getFirst(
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
      const entry = await this.getEntry(input.scopeId, targetEvent.mediaId);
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

      const subsequentRowsRaw = await this.driver.getAll(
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

      const nowIso = this.now();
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
        await this.driver.run(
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
        await this.driver.run(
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
      const existingUndo = await this.findExistingEvent(input.scopeId, undoActionId);
      if (existingUndo !== null) {
        this.assertSamePayloadHash(existingUndo, undoPayloadHash, entry.revision);
        return {
          outcome: 'undone',
          entry,
          undoneActionId: input.actionId,
          event: existingUndo,
        };
      }

      await this.updateUserMedia(updatedEntry);
      const event = await this.recordEventAndOutbox({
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

  async deleteEntry(input: DeleteEntryInput): Promise<void> {
    const actionId = input.actionId ?? this.generateId('del');

    await this.driver.withTransaction(async () => {
      const entry = await this.getEntry(input.scopeId, input.mediaId);
      if (entry === null) {
        return;
      }

      const nowIso = this.now();
      const payload = { mediaId: input.mediaId };
      const payloadHash = computeActionPayloadHash('delete_entry', payload);

      await this.driver.run(
        'DELETE FROM user_unit_progress WHERE scope_id = ? AND media_id = ?',
        [input.scopeId, input.mediaId],
      );
      await this.driver.run('DELETE FROM user_media WHERE scope_id = ? AND media_id = ?', [
        input.scopeId,
        input.mediaId,
      ]);
      if (entry.isManual) {
        await this.driver.run('DELETE FROM local_manual_media WHERE scope_id = ? AND id = ?', [
          input.scopeId,
          input.mediaId,
        ]);
      }

      await this.recordEventAndOutbox({
        actionId,
        scopeId: input.scopeId,
        mediaId: input.mediaId,
        runId: entry.activeRunId,
        eventType: 'delete_entry',
        payload,
        payloadHash,
        expectedRevision: entry.revision,
        createdAt: nowIso,
      });
    });
  }

  async markOutboxSynced(
    scopeId: string,
    actionId: string,
    serverRevision: number,
    authoritativeEntry?: UserMediaEntry,
  ): Promise<void> {
    await this.driver.withTransaction(async () => {
      const outboxRowRaw = await this.driver.getFirst(
        'SELECT * FROM sync_outbox WHERE scope_id = ? AND action_id = ?',
        [scopeId, actionId],
      );
      if (outboxRowRaw === null) {
        return;
      }
      const outboxItem = parseOutboxRow(outboxRowRaw);

      await this.driver.run('DELETE FROM sync_outbox WHERE scope_id = ? AND action_id = ?', [
        scopeId,
        actionId,
      ]);

      const remainingRaw = await this.driver.getFirst(
        'SELECT COUNT(*) AS total FROM sync_outbox WHERE scope_id = ? AND media_id = ?',
        [scopeId, outboxItem.mediaId],
      );
      const remainingCount = remainingRaw === null ? 0 : countRowSchema.parse(remainingRaw).total;

      const currentEntry = await this.getEntry(scopeId, outboxItem.mediaId);
      if (currentEntry === null) {
        return;
      }

      if (authoritativeEntry !== undefined) {
        await this.updateUserMedia({
          ...authoritativeEntry,
          scopeId,
          revision: serverRevision,
          syncState: remainingCount === 0 ? 'synced' : 'pending',
        });
      } else {
        await this.driver.run(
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

  async markOutboxFailed(scopeId: string, actionId: string, errorMessage: string): Promise<void> {
    const nowIso = this.now();
    await this.driver.run(
      'UPDATE sync_outbox SET status = ?, attempt_count = attempt_count + 1, last_error = ?, updated_at = ? WHERE scope_id = ? AND action_id = ?',
      ['failed', errorMessage, nowIso, scopeId, actionId],
    );
  }

  async incrementOutboxAttempt(
    scopeId: string,
    actionId: string,
    errorMessage: string,
  ): Promise<void> {
    const nowIso = this.now();
    await this.driver.run(
      'UPDATE sync_outbox SET attempt_count = attempt_count + 1, last_error = ?, updated_at = ? WHERE scope_id = ? AND action_id = ?',
      [errorMessage, nowIso, scopeId, actionId],
    );
  }

  async markEntryConflict(
    scopeId: string,
    mediaId: string,
    actionId: string,
    conflict: EntryConflictRecord,
  ): Promise<void> {
    const nowIso = this.now();
    await this.driver.withTransaction(async () => {
      await this.driver.run(
        'UPDATE sync_outbox SET status = ?, last_error = ?, updated_at = ? WHERE scope_id = ? AND action_id = ?',
        ['conflict', 'errors.syncConflict', nowIso, scopeId, actionId],
      );
      await this.driver.run(
        'UPDATE user_media SET sync_state = ?, conflict_payload_json = ?, updated_at = ? WHERE scope_id = ? AND media_id = ?',
        ['conflict', JSON.stringify(conflict), nowIso, scopeId, mediaId],
      );
    });
  }

  async resolveEntryConflict(
    scopeId: string,
    mediaId: string,
    choice: ConflictResolutionChoice,
    actionId?: string,
  ): Promise<UserMediaEntry> {
    const resolvedActionId = actionId ?? this.generateId('resolve');

    return this.driver.withTransaction(async () => {
      const localEntry = await this.getEntryOrThrow(scopeId, mediaId);
      const conflictRecord = await this.getEntryConflict(scopeId, mediaId);
      if (conflictRecord === null) {
        return localEntry;
      }

      const localUnits = await this.listUnitProgress(scopeId, mediaId);
      const nowIso = this.now();
      const outcome = applyConflictResolution(
        localEntry,
        localUnits,
        conflictRecord,
        choice,
        nowIso,
      );

      await this.updateUserMedia(outcome.resolvedEntry);
      await this.driver.run(
        'UPDATE user_media SET conflict_payload_json = NULL WHERE scope_id = ? AND media_id = ?',
        [scopeId, mediaId],
      );

      for (const unit of outcome.mergedUnits) {
        await this.upsertUnitProgress(unit);
      }

      await this.driver.run(
        'DELETE FROM sync_outbox WHERE scope_id = ? AND media_id = ? AND status = ?',
        [scopeId, mediaId, 'conflict'],
      );

      if (outcome.requeueNeeded && !isGuestScope(scopeId)) {
        const payload = {
          resolution: choice,
          status: outcome.resolvedEntry.status,
          score: outcome.resolvedEntry.score,
          privateNote: outcome.resolvedEntry.privateNote,
          chapterProgress: outcome.resolvedEntry.chapterProgress,
        };
        const payloadHash = computeActionPayloadHash('status_change', payload);
        await this.recordEventAndOutbox({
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

  async applyRemoteSnapshot(
    scopeId: string,
    entries: readonly UserMediaEntry[],
    unitProgress: readonly UnitProgressRecord[],
    manualMedia: readonly ManualMediaRecord[] = [],
  ): Promise<void> {
    await this.driver.withTransaction(async () => {
      for (const manual of manualMedia) {
        await this.driver.run(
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

      for (const entry of entries) {
        const existing = await this.getEntry(scopeId, entry.mediaId);
        const scopedEntry: UserMediaEntry = {
          ...entry,
          id: existing !== null ? existing.id : this.generateId('um'),
          scopeId,
          syncState: isGuestScope(scopeId) ? 'local' : 'synced',
        };
        if (existing === null) {
          await this.insertUserMedia(scopedEntry);
        } else {
          await this.updateUserMedia(scopedEntry);
        }
      }

      for (const unit of unitProgress) {
        const existingUnit = await this.findUnitProgress(
          scopeId,
          unit.mediaId,
          unit.runId,
          unit.unitId,
        );
        await this.upsertUnitProgress({
          ...unit,
          id: existingUnit !== null ? existingUnit.id : this.generateId('up'),
          scopeId,
        });
      }
    });
  }

  async getScopeSnapshot(scopeId: string): Promise<ScopeSnapshot> {
    const [entries, unitProgress, manualMedia, events, outbox] = await Promise.all([
      this.listEntries(scopeId),
      this.listUnitProgress(scopeId),
      this.listManualMedia(scopeId),
      this.listTrackingEvents(scopeId),
      this.listOutbox(scopeId),
    ]);
    return {
      scopeId,
      entries,
      unitProgress,
      manualMedia,
      events,
      outbox,
    };
  }

  async exportScopeData(scopeId: string): Promise<ScopeExportData> {
    const [entries, unitProgress, manualMedia] = await Promise.all([
      this.listEntries(scopeId),
      this.listUnitProgress(scopeId),
      this.listManualMedia(scopeId),
    ]);

    return {
      exportedAt: this.now(),
      scopeId,
      entries: entries.map((entry) => ({
        mediaId: entry.mediaId,
        mediaKind: entry.mediaKind,
        trackingFormat: entry.trackingFormat,
        title: entry.snapshotTitle,
        status: entry.status,
        score: entry.score,
        isFavorite: entry.isFavorite,
        privateNote: entry.privateNote,
        showInShowcase: entry.showInShowcase,
        runCount: entry.runCount,
        chapterProgress: entry.chapterProgress,
        isManual: entry.isManual,
        updatedAt: entry.updatedAt,
      })),
      unitProgress: unitProgress.map((unit) => ({
        mediaId: unit.mediaId,
        unitId: unit.unitId,
        runId: unit.runId,
        unitType: unit.unitType,
        runtimeMinutes: unit.runtimeMinutes,
        runtimeIsEstimate: unit.runtimeIsEstimate,
        completedAt: unit.completedAt,
        undoneAt: unit.undoneAt,
      })),
      manualMedia: manualMedia.map((manual) => ({
        id: manual.id,
        kind: manual.kind,
        title: manual.title,
        totalUnits: manual.totalUnits,
        runtimeMinutes: manual.runtimeMinutes,
        lastChapterLabel: manual.lastChapterLabel,
        releaseStatus: manual.releaseStatus,
      })),
    };
  }

  async purgeScopeData(scopeId: string): Promise<void> {
    await this.driver.withTransaction(async () => {
      await this.driver.run('DELETE FROM sync_outbox WHERE scope_id = ?', [scopeId]);
      await this.driver.run('DELETE FROM tracking_events WHERE scope_id = ?', [scopeId]);
      await this.driver.run('DELETE FROM user_unit_progress WHERE scope_id = ?', [scopeId]);
      await this.driver.run('DELETE FROM user_media WHERE scope_id = ?', [scopeId]);
      await this.driver.run('DELETE FROM local_manual_media WHERE scope_id = ?', [scopeId]);
      await this.driver.run('DELETE FROM local_profile WHERE scope_id = ?', [scopeId]);
    });
  }

  private async getEntryOrThrow(scopeId: string, mediaId: string): Promise<UserMediaEntry> {
    const entry = await this.getEntry(scopeId, mediaId);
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

  private async findExistingEvent(
    scopeId: string,
    actionId: string,
  ): Promise<TrackingEventRecord | null> {
    const row = await this.driver.getFirst(
      'SELECT * FROM tracking_events WHERE scope_id = ? AND action_id = ?',
      [scopeId, actionId],
    );
    if (row === null) {
      return null;
    }
    const parsed = parseTrackingEventRow(row);
    return {
      actionId: parsed.actionId,
      scopeId: parsed.scopeId,
      mediaId: parsed.mediaId,
      runId: parsed.runId,
      eventType: parsed.eventType,
      payloadJson: parsed.payloadJson,
      payloadHash: parsed.payloadHash,
      expectedRevision: parsed.expectedRevision,
      createdAt: parsed.createdAt,
    };
  }

  private assertSamePayloadHash(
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

  private async findUnitProgress(
    scopeId: string,
    mediaId: string,
    runId: string,
    unitId: string,
  ): Promise<UnitProgressRecord | null> {
    const row = await this.driver.getFirst(
      'SELECT * FROM user_unit_progress WHERE scope_id = ? AND media_id = ? AND run_id = ? AND unit_id = ?',
      [scopeId, mediaId, runId, unitId],
    );
    return row === null ? null : parseUnitProgressRow(row);
  }

  private async insertUserMedia(entry: UserMediaEntry): Promise<void> {
    await this.driver.run(
      `INSERT INTO user_media (
        id, scope_id, media_id, media_kind, tracking_format, status, score,
        is_favorite, private_note, show_in_showcase, active_run_id, run_count,
        chapter_progress_json, revision, updated_at, sync_state, is_manual,
        snapshot_title, snapshot_poster_url, snapshot_total_units,
        snapshot_release_status, snapshot_runtime_minutes, conflict_payload_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
        entry.revision,
        entry.updatedAt,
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

  private async updateUserMedia(entry: UserMediaEntry): Promise<void> {
    await this.driver.run(
      `UPDATE user_media SET
        status = ?,
        score = ?,
        is_favorite = ?,
        private_note = ?,
        show_in_showcase = ?,
        active_run_id = ?,
        run_count = ?,
        chapter_progress_json = ?,
        revision = ?,
        updated_at = ?,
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
        entry.revision,
        entry.updatedAt,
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

  private async upsertUnitProgress(unit: UnitProgressRecord): Promise<void> {
    await this.driver.run(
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

  private async recordEventAndOutbox(input: {
    readonly actionId: string;
    readonly scopeId: string;
    readonly mediaId: string;
    readonly runId: string;
    readonly eventType: TrackingEventType;
    readonly payload: unknown;
    readonly payloadHash: string;
    readonly expectedRevision: number;
    readonly createdAt: string;
  }): Promise<TrackingEventRecord> {
    const payloadJson = canonicalizeJson(input.payload);

    await this.driver.run(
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
      await this.driver.run(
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
}
