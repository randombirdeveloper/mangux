import { runMigrations, type SqliteDriver } from '@/lib/storage';
import {
  createAppError,
  type ChapterProgressMode,
  type TrackingEventRecord,
  type TrackingStatus,
  type UnitProgressRecord,
  type UserMediaEntry,
} from '@/types';
import type { LibraryRepository } from './repository';
import {
  buildManualMediaArtifacts,
  canTransitionChapterModeToUnits,
  canonicalizeJson,
  computeActionPayloadHash,
  createNextRunId,
  determineInitialChapterProgress,
  resolveStatusOnProgress,
  selectNextNormalReleasedUnit,
  shouldSuggestCompletion,
  uiScoreToInternal,
} from './rules';
import {
  LibraryDomainError,
  assertSamePayloadHash,
  buildAddEntryPayload,
  buildChapterProgressPayload,
  buildCompleteMoviePayload,
  buildCompleteUnitPayload,
  buildFavoriteChangePayload,
  buildManualMediaAddPayload,
  buildNoteChangePayload,
  buildScoreChangePayload,
  buildShowcaseChangePayload,
  buildStartRewatchPayload,
  buildStatusChangePayload,
  executeUndoAction,
  findExistingEvent,
  findUnitProgress,
  getEntryFromDriver,
  getEntryOrThrow,
  insertManualMedia,
  insertUserMedia,
  listEntriesFromDriver,
  listManualMediaFromDriver,
  listTrackingEventsFromDriver,
  listUnitProgressFromDriver,
  recordTrackingEventAndOutbox,
  runIdempotentEntryMutation,
  updateUserMedia,
  upsertUnitProgress,
} from './sqlite/event-store';
import { parseManualMediaRow } from './sqlite/row-schemas';
import {
  applyRemoteSnapshot,
  exportScopeData,
  getScopeSnapshot,
  purgeScopeData,
} from './sqlite/scope-ops';
import {
  getEntryConflict,
  incrementOutboxAttempt,
  listOutbox,
  markEntryConflict,
  markOutboxFailed,
  markOutboxSynced,
  resolveEntryConflict,
} from './sqlite/sync-ops';
import {
  isGuestScope,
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

export { LibraryDomainError };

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

  listEntries(
    scopeId: string,
    filter: LibraryListFilter = {},
  ): Promise<readonly UserMediaEntry[]> {
    return listEntriesFromDriver(this.driver, scopeId, filter);
  }

  getEntry(scopeId: string, mediaId: string): Promise<UserMediaEntry | null> {
    return getEntryFromDriver(this.driver, scopeId, mediaId);
  }

  listUnitProgress(scopeId: string, mediaId?: string): Promise<readonly UnitProgressRecord[]> {
    return listUnitProgressFromDriver(this.driver, scopeId, mediaId);
  }

  listManualMedia(scopeId: string): Promise<readonly ManualMediaRecord[]> {
    return listManualMediaFromDriver(this.driver, scopeId);
  }

  listTrackingEvents(
    scopeId: string,
    mediaId?: string,
  ): Promise<readonly TrackingEventRecord[]> {
    return listTrackingEventsFromDriver(this.driver, scopeId, mediaId);
  }

  listOutbox(scopeId: string, status?: OutboxStatus): Promise<readonly OutboxItem[]> {
    return listOutbox(this.driver, scopeId, status);
  }

  getEntryConflict(scopeId: string, mediaId: string): Promise<EntryConflictRecord | null> {
    return getEntryConflict(this.driver, scopeId, mediaId);
  }

  addOrGetEntry(input: AddEntryInput): Promise<AddEntryResult> {
    const actionId = input.actionId ?? this.generateId('act');
    const payload = buildAddEntryPayload(input.media);
    const payloadHash = computeActionPayloadHash('add', payload);

    return this.driver.withTransaction(async () => {
      const existingEvent = await findExistingEvent(this.driver, input.scopeId, actionId);
      if (existingEvent !== null) {
        assertSamePayloadHash(existingEvent, payloadHash, 0);
        const existingEntry = await getEntryOrThrow(this.driver, input.scopeId, input.media.mediaId);
        return { entry: existingEntry, created: false, event: existingEvent };
      }

      const existingEntry = await getEntryFromDriver(this.driver, input.scopeId, input.media.mediaId);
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

      await insertUserMedia(this.driver, entry);
      const event = await recordTrackingEventAndOutbox(this.driver, {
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
    const payload = buildManualMediaAddPayload(built.manualMedia);
    const payloadHash = computeActionPayloadHash('add', payload);

    return this.driver.withTransaction(async () => {
      const existingEvent = await findExistingEvent(this.driver, input.scopeId, actionId);
      if (existingEvent !== null) {
        assertSamePayloadHash(existingEvent, payloadHash, 0);
        const existingEntry = await getEntryOrThrow(
          this.driver,
          input.scopeId,
          built.manualMedia.id,
        );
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

      await insertManualMedia(this.driver, built.manualMedia);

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

      await insertUserMedia(this.driver, entry);
      const event = await recordTrackingEventAndOutbox(this.driver, {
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

  completeMovie(input: CompleteMovieInput): Promise<CompleteMovieResult> {
    const actionId = input.actionId ?? this.generateId('act');

    return this.driver.withTransaction(async () => {
      const entry = await getEntryOrThrow(this.driver, input.scopeId, input.mediaId);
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

      const payload = buildCompleteMoviePayload(
        entry.activeRunId,
        runtimeMinutes,
        runtimeIsEstimate,
      );
      const payloadHash = computeActionPayloadHash('complete_movie', payload);

      const existingEvent = await findExistingEvent(this.driver, input.scopeId, actionId);
      if (existingEvent !== null) {
        assertSamePayloadHash(existingEvent, payloadHash, entry.revision);
        const existingUnit = await findUnitProgress(
          this.driver,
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

      const existingUnit = await findUnitProgress(
        this.driver,
        input.scopeId,
        input.mediaId,
        entry.activeRunId,
        'movie',
      );
      const nowIso = this.now();

      if (existingUnit !== null && existingUnit.undoneAt === null) {
        const previousEvent = await findExistingEvent(
          this.driver,
          input.scopeId,
          existingUnit.actionId,
        );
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

      await upsertUnitProgress(this.driver, unitRecord);

      const updatedEntry: UserMediaEntry = {
        ...entry,
        status: 'completed',
        revision: entry.revision + 1,
        updatedAt: nowIso,
        syncState: isGuestScope(input.scopeId) ? 'local' : 'pending',
      };
      await updateUserMedia(this.driver, updatedEntry);

      const event = await recordTrackingEventAndOutbox(this.driver, {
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
    const entry = await getEntryOrThrow(this.driver, input.scopeId, input.mediaId);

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

  completeUnit(input: CompleteUnitInput): Promise<CompleteUnitResult> {
    const actionId = input.actionId ?? this.generateId('act');

    return this.driver.withTransaction(async () => {
      const entry = await getEntryOrThrow(this.driver, input.scopeId, input.mediaId);
      const statusCheck = resolveStatusOnProgress(entry.status, input.confirmResume ?? false);
      if (!statusCheck.allowed) {
        return {
          outcome: 'requiresResumeConfirmation',
          entry,
          currentStatus: statusCheck.currentStatus,
        };
      }

      const payload = buildCompleteUnitPayload(input.unit, entry.activeRunId);
      const payloadHash = computeActionPayloadHash('complete_unit', payload);

      const existingEvent = await findExistingEvent(this.driver, input.scopeId, actionId);
      if (existingEvent !== null) {
        assertSamePayloadHash(existingEvent, payloadHash, entry.revision);
        const existingUnit = await findUnitProgress(
          this.driver,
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

      const existingUnit = await findUnitProgress(
        this.driver,
        input.scopeId,
        input.mediaId,
        entry.activeRunId,
        input.unit.id,
      );
      if (existingUnit !== null && existingUnit.undoneAt === null) {
        const previousEvent = await findExistingEvent(
          this.driver,
          input.scopeId,
          existingUnit.actionId,
        );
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
      await upsertUnitProgress(this.driver, unitRecord);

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
      await updateUserMedia(this.driver, updatedEntry);

      const event = await recordTrackingEventAndOutbox(this.driver, {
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
      const entry = await getEntryOrThrow(this.driver, input.scopeId, input.mediaId);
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
      const payload = buildChapterProgressPayload(entry.chapterProgress, nextChapterProgress);
      const payloadHash = computeActionPayloadHash('set_counter', payload);

      const existingEvent = await findExistingEvent(this.driver, input.scopeId, actionId);
      if (existingEvent !== null) {
        assertSamePayloadHash(existingEvent, payloadHash, entry.revision);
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
      await updateUserMedia(this.driver, updatedEntry);

      const event = await recordTrackingEventAndOutbox(this.driver, {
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
      const entry = await getEntryOrThrow(this.driver, input.scopeId, input.mediaId);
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
      const payload = buildChapterProgressPayload(entry.chapterProgress, nextChapterProgress);
      const payloadHash = computeActionPayloadHash('set_label', payload);

      const existingEvent = await findExistingEvent(this.driver, input.scopeId, actionId);
      if (existingEvent !== null) {
        assertSamePayloadHash(existingEvent, payloadHash, entry.revision);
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
      await updateUserMedia(this.driver, updatedEntry);

      const event = await recordTrackingEventAndOutbox(this.driver, {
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

  convertChapterModeToUnits(input: ConvertChapterModeInput): Promise<MutationResult> {
    const actionId = input.actionId ?? this.generateId('act');

    return runIdempotentEntryMutation(
      this.driver,
      this.now,
      input.scopeId,
      input.mediaId,
      actionId,
      (entry) => {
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

        return {
          eventType: 'set_counter',
          payload: buildChapterProgressPayload(entry.chapterProgress, nextChapterProgress),
          patch: { chapterProgress: nextChapterProgress },
        };
      },
    );
  }

  updateStatus(input: UpdateStatusInput): Promise<MutationResult> {
    const actionId = input.actionId ?? this.generateId('act');

    return this.driver.withTransaction(async () => {
      const entry = await getEntryOrThrow(this.driver, input.scopeId, input.mediaId);
      const payload = buildStatusChangePayload(entry.status, input.status);
      const payloadHash = computeActionPayloadHash('status_change', payload);

      const existingEvent = await findExistingEvent(this.driver, input.scopeId, actionId);
      if (existingEvent !== null) {
        assertSamePayloadHash(existingEvent, payloadHash, entry.revision);
        return {
          outcome: 'applied',
          entry,
          event: existingEvent,
          suggestCompletion: false,
        };
      }

      const nowIso = this.now();
      if (entry.trackingFormat === 'movie' && input.status === 'completed') {
        const existingMovieUnit = await findUnitProgress(
          this.driver,
          input.scopeId,
          input.mediaId,
          entry.activeRunId,
          'movie',
        );
        if (existingMovieUnit === null || existingMovieUnit.undoneAt !== null) {
          await upsertUnitProgress(this.driver, {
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
      await updateUserMedia(this.driver, updatedEntry);

      const event = await recordTrackingEventAndOutbox(this.driver, {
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

    return runIdempotentEntryMutation(
      this.driver,
      this.now,
      input.scopeId,
      input.mediaId,
      actionId,
      (entry) => ({
        eventType: 'set_score',
        payload: buildScoreChangePayload(entry.score, validated.value),
        patch: { score: validated.value },
      }),
    );
  }

  setPrivateNote(input: SetPrivateNoteInput): Promise<MutationResult> {
    const actionId = input.actionId ?? this.generateId('act');
    const normalizedNote =
      input.privateNote !== null && input.privateNote.trim().length > 0
        ? input.privateNote
        : null;

    return runIdempotentEntryMutation(
      this.driver,
      this.now,
      input.scopeId,
      input.mediaId,
      actionId,
      (entry) => ({
        eventType: 'set_note',
        payload: buildNoteChangePayload(entry.privateNote, normalizedNote),
        patch: { privateNote: normalizedNote },
      }),
    );
  }

  setFavorite(input: SetFavoriteInput): Promise<MutationResult> {
    const actionId = input.actionId ?? this.generateId('act');

    return runIdempotentEntryMutation(
      this.driver,
      this.now,
      input.scopeId,
      input.mediaId,
      actionId,
      (entry) => ({
        eventType: 'set_favorite',
        payload: buildFavoriteChangePayload(entry.isFavorite, input.isFavorite),
        patch: { isFavorite: input.isFavorite },
      }),
    );
  }

  setShowcase(input: SetShowcaseInput): Promise<MutationResult> {
    const actionId = input.actionId ?? this.generateId('act');

    return runIdempotentEntryMutation(
      this.driver,
      this.now,
      input.scopeId,
      input.mediaId,
      actionId,
      (entry) => ({
        eventType: 'set_showcase',
        payload: buildShowcaseChangePayload(entry.showInShowcase, input.showInShowcase),
        patch: { showInShowcase: input.showInShowcase },
      }),
    );
  }

  startRewatch(input: StartRewatchInput): Promise<MutationResult> {
    const actionId = input.actionId ?? this.generateId('act');

    return runIdempotentEntryMutation(
      this.driver,
      this.now,
      input.scopeId,
      input.mediaId,
      actionId,
      (entry) => {
        const nextRunId = createNextRunId(entry.runCount);
        const nextChapterProgress: ChapterProgressMode =
          entry.chapterProgress.mode === 'units'
            ? {
                mode: 'units',
                completedUnitIds: [],
                volumeCount: entry.chapterProgress.volumeCount,
              }
            : entry.chapterProgress;

        return {
          eventType: 'start_rewatch',
          payload: buildStartRewatchPayload(entry.activeRunId, nextRunId, entry.runCount + 1),
          patch: {
            status: 'inProgress',
            activeRunId: nextRunId,
            runCount: entry.runCount + 1,
            chapterProgress: nextChapterProgress,
          },
          eventRunId: nextRunId,
        };
      },
    );
  }

  undoAction(input: UndoActionInput): Promise<UndoActionResult> {
    return executeUndoAction(
      {
        driver: this.driver,
        now: this.now,
        generateId: this.generateId,
      },
      input,
    );
  }

  deleteEntry(input: DeleteEntryInput): Promise<void> {
    const actionId = input.actionId ?? this.generateId('del');

    return this.driver.withTransaction(async () => {
      const entry = await getEntryFromDriver(this.driver, input.scopeId, input.mediaId);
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

      await recordTrackingEventAndOutbox(this.driver, {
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

  markOutboxSynced(
    scopeId: string,
    actionId: string,
    serverRevision: number,
    authoritativeEntry?: UserMediaEntry,
  ): Promise<void> {
    return markOutboxSynced(this.driver, scopeId, actionId, serverRevision, authoritativeEntry);
  }

  markOutboxFailed(scopeId: string, actionId: string, errorMessage: string): Promise<void> {
    return markOutboxFailed(this.driver, this.now, scopeId, actionId, errorMessage);
  }

  incrementOutboxAttempt(
    scopeId: string,
    actionId: string,
    errorMessage: string,
  ): Promise<void> {
    return incrementOutboxAttempt(this.driver, this.now, scopeId, actionId, errorMessage);
  }

  markEntryConflict(
    scopeId: string,
    mediaId: string,
    actionId: string,
    conflict: EntryConflictRecord,
  ): Promise<void> {
    return markEntryConflict(this.driver, this.now, scopeId, mediaId, actionId, conflict);
  }

  resolveEntryConflict(
    scopeId: string,
    mediaId: string,
    choice: ConflictResolutionChoice,
    actionId?: string,
  ): Promise<UserMediaEntry> {
    return resolveEntryConflict(
      {
        driver: this.driver,
        now: this.now,
        generateId: this.generateId,
      },
      scopeId,
      mediaId,
      choice,
      actionId,
    );
  }

  applyRemoteSnapshot(
    scopeId: string,
    entries: readonly UserMediaEntry[],
    unitProgress: readonly UnitProgressRecord[],
    manualMedia: readonly ManualMediaRecord[] = [],
  ): Promise<void> {
    return applyRemoteSnapshot(
      {
        driver: this.driver,
        generateId: this.generateId,
      },
      scopeId,
      entries,
      unitProgress,
      manualMedia,
    );
  }

  getScopeSnapshot(scopeId: string): Promise<ScopeSnapshot> {
    return getScopeSnapshot(this.driver, scopeId);
  }

  exportScopeData(scopeId: string): Promise<ScopeExportData> {
    return exportScopeData(this.driver, this.now, scopeId);
  }

  purgeScopeData(scopeId: string): Promise<void> {
    return purgeScopeData(this.driver, scopeId);
  }
}
