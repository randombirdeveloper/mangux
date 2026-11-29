import { runMigrations, type SqliteDriver } from '@/lib/storage';
import {
  createAppError,
  type ChapterProgressMode,
  type EpisodeProgress,
  type MediaUnit,
  type TrackingEventRecord,
  type TrackingStatus,
  type UnitProgressRecord,
  type UserMediaEntry,
} from '@/types';
import type { LibraryRepository } from './repository';
import {
  buildManualEpisodeUnitsForEntry,
  buildManualMediaArtifacts,
  buildSeasonNumberMap,
  canTransitionChapterModeToUnits,
  canonicalizeJson,
  computeActionPayloadHash,
  computeChapterUnitRangeChanges,
  computeEpisodeUnitRangeChanges,
  createNextRunId,
  determineInitialChapterProgress,
  isEpisodePositionHigher,
  parseEpisodePositionFromUnit,
  resolveStatusOnProgress,
  selectNextNormalReleasedUnit,
  shouldSuggestCompletion,
  uiScoreToInternal,
} from './rules';
import {
  LibraryDomainError,
  assertSamePayloadHash,
  batchSetEntryTagsInDriver,
  buildAddEntryPayload,
  buildChapterProgressPayload,
  buildCompleteMoviePayload,
  buildCompleteUnitPayload,
  buildFavoriteChangePayload,
  buildManualMediaAddPayload,
  buildNoteChangePayload,
  buildScoreChangePayload,
  buildSetChapterUnitsPayload,
  buildSetEpisodeProgressPayload,
  buildShowcaseChangePayload,
  buildStartRewatchPayload,
  buildStatusChangePayload,
  executeUndoAction,
  findExistingEvent,
  findUnitProgress,
  getEntryFromDriver,
  getEntryOrThrow,
  getLibrarySummaryFromDriver,
  getLocalMetaFlagFromDriver,
  getMonthlyGoalsFromDriver,
  insertManualMedia,
  insertUserMedia,
  listContinueEntriesFromDriver,
  listEntriesFromDriver,
  listEntryProgressSummariesFromDriver,
  listEntryTagsForMediaIdsFromDriver,
  listEntryTagsFromDriver,
  listOfflineSearchCandidatesFromDriver,
  listManualMediaFromDriver,
  listReleaseRemindersFromDriver,
  listScopeTagsFromDriver,
  listTrackingEventsFromDriver,
  listTrackingEventsPageFromDriver,
  listUnitProgressForMediaIdsFromDriver,
  listUnitProgressFromDriver,
  recordTrackingEventAndOutbox,
  runIdempotentEntryMutation,
  setEntryTagsInDriver,
  setLocalMetaFlagInDriver,
  setMonthlyGoalsInDriver,
  setReleaseReminderInDriver,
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
  getOutboxSummary,
  incrementOutboxAttempt,
  listOutbox,
  markEntryConflict,
  markOutboxFailed,
  markOutboxSynced,
  requeueMissingUnitCompletions,
  resolveEntryConflict,
} from './sqlite/sync-ops';
import {
  isGuestScope,
  manualMediaInputSchema,
  type AddEntryInput,
  type AddEntryResult,
  type ApplyRemoteSnapshotOptions,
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
  type EntryProgressSummary,
  type EntryTagRecord,
  type IncrementProgressInput,
  type IncrementProgressResult,
  type LibraryListFilter,
  type LibraryStatusSummary,
  type ManualMediaRecord,
  type MonthlyGoalTargets,
  type MutationResult,
  type OutboxItem,
  type OutboxStatus,
  type OutboxSummary,
  type ReleaseReminderRecord,
  type ScopeExportData,
  type ScopeSnapshot,
  type SetChapterCounterInput,
  type SetChapterLabelInput,
  type SetChapterUnitsInput,
  type SetEpisodeProgressInput,
  type SetFavoriteInput,
  type SetPrivateNoteInput,
  type SetScoreInput,
  type SetShowcaseInput,
  type StartRewatchInput,
  type TrackingEventsPage,
  type TrackingEventsPageOptions,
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

  getLibrarySummary(
    scopeId: string,
    filter: LibraryListFilter = {},
  ): Promise<LibraryStatusSummary> {
    return getLibrarySummaryFromDriver(this.driver, scopeId, filter);
  }

  listEntryProgressSummaries(
    scopeId: string,
    entries: readonly Pick<UserMediaEntry, 'mediaId' | 'activeRunId'>[],
  ): Promise<Record<string, EntryProgressSummary>> {
    return listEntryProgressSummariesFromDriver(this.driver, scopeId, entries);
  }

  listOfflineSearchCandidates(
    scopeId: string,
    mediaKind: UserMediaEntry['mediaKind'] | undefined,
    limit: number,
    offset: number,
  ) {
    return listOfflineSearchCandidatesFromDriver(this.driver, scopeId, mediaKind, limit, offset);
  }

  listContinueEntries(scopeId: string, limit?: number): Promise<UserMediaEntry[]> {
    return listContinueEntriesFromDriver(this.driver, scopeId, limit);
  }

  getEntry(scopeId: string, mediaId: string): Promise<UserMediaEntry | null> {
    return getEntryFromDriver(this.driver, scopeId, mediaId);
  }

  listUnitProgress(scopeId: string, mediaId?: string): Promise<readonly UnitProgressRecord[]> {
    return listUnitProgressFromDriver(this.driver, scopeId, mediaId);
  }

  listUnitProgressForMediaIds(
    scopeId: string,
    mediaIds: readonly string[],
  ): Promise<UnitProgressRecord[]> {
    return listUnitProgressForMediaIdsFromDriver(this.driver, scopeId, mediaIds);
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

  listTrackingEventsPage(
    scopeId: string,
    options: TrackingEventsPageOptions,
  ): Promise<TrackingEventsPage> {
    return listTrackingEventsPageFromDriver(this.driver, scopeId, options);
  }

  listOutbox(scopeId: string, status?: OutboxStatus): Promise<readonly OutboxItem[]> {
    return listOutbox(this.driver, scopeId, status);
  }

  getOutboxSummary(scopeId: string): Promise<OutboxSummary> {
    return getOutboxSummary(this.driver, scopeId);
  }

  getLocalMetaFlag(key: string): Promise<string | null> {
    return getLocalMetaFlagFromDriver(this.driver, key);
  }

  setLocalMetaFlag(key: string, value: string): Promise<void> {
    return setLocalMetaFlagInDriver(this.driver, this.now, key, value);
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
        episodeProgress: null,
        revision: 1,
        updatedAt: nowIso,
        lastProgressAt: null,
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
    const parsedInput = manualMediaInputSchema.parse(input.input);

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
        episodeProgress: null,
        revision: 1,
        updatedAt: nowIso,
        lastProgressAt: null,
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

      let latestEntry = entry;
      const initProgressActionId = `${actionId}-init-progress`;
      const initStatusActionId = `${actionId}-init-status`;

      if (latestEntry.trackingFormat === 'movie' && parsedInput.initialMovieWatched === true) {
        const movieResult = await this.applyCompleteMovieInTx({
          scopeId: input.scopeId,
          mediaId: latestEntry.mediaId,
          runtimeMinutes: latestEntry.snapshotRuntimeMinutes,
          actionId: initProgressActionId,
        });
        if (movieResult.outcome === 'applied') {
          latestEntry = movieResult.entry;
        }
      } else if (
        latestEntry.trackingFormat === 'episode' &&
        parsedInput.initialEpisodeNumber !== undefined &&
        parsedInput.initialEpisodeNumber !== null &&
        (parsedInput.initialEpisodeNumber > 0 ||
          (parsedInput.initialSeasonNumber !== undefined &&
            parsedInput.initialSeasonNumber !== null &&
            parsedInput.initialSeasonNumber > 1))
      ) {
        const epResult = await this.applySetEpisodeProgressInTx({
          scopeId: input.scopeId,
          mediaId: latestEntry.mediaId,
          seasonNumber: parsedInput.initialSeasonNumber ?? null,
          episodeNumber: parsedInput.initialEpisodeNumber,
          actionId: initProgressActionId,
        });
        if (epResult.outcome === 'applied') {
          latestEntry = epResult.entry;
        }
      } else if (latestEntry.trackingFormat === 'chapter') {
        const initVolumes = parsedInput.initialVolumeCount ?? 0;
        if (
          built.manualMedia.lastChapterLabel !== null &&
          built.manualMedia.lastChapterLabel.trim().length > 0
        ) {
          if (initVolumes > 0) {
            const labelResult = await this.applySetChapterLabelInTx({
              scopeId: input.scopeId,
              mediaId: latestEntry.mediaId,
              lastLabel: built.manualMedia.lastChapterLabel,
              volumeCount: initVolumes,
              actionId: initProgressActionId,
            });
            if (labelResult.outcome === 'applied') {
              latestEntry = labelResult.entry;
            }
          }
        } else if (
          (parsedInput.initialChapterCount !== undefined &&
            parsedInput.initialChapterCount !== null &&
            parsedInput.initialChapterCount > 0) ||
          initVolumes > 0
        ) {
          const counterResult = await this.applySetChapterCounterInTx({
            scopeId: input.scopeId,
            mediaId: latestEntry.mediaId,
            chapterCount: parsedInput.initialChapterCount ?? 0,
            volumeCount: initVolumes,
            actionId: initProgressActionId,
          });
          if (counterResult.outcome === 'applied') {
            latestEntry = counterResult.entry;
          }
        }
      }

      if (
        parsedInput.initialStatus !== undefined &&
        parsedInput.initialStatus !== latestEntry.status
      ) {
        const statusResult = await this.applyUpdateStatusInTx({
          scopeId: input.scopeId,
          mediaId: latestEntry.mediaId,
          status: parsedInput.initialStatus,
          actionId: initStatusActionId,
        });
        if (statusResult.outcome === 'applied') {
          latestEntry = statusResult.entry;
        }
      }

      return { manualMedia: built.manualMedia, entry: latestEntry, event };
    });
  }

  completeMovie(input: CompleteMovieInput): Promise<CompleteMovieResult> {
    return this.driver.withTransaction(() => this.applyCompleteMovieInTx(input));
  }

  private async applyCompleteMovieInTx(input: CompleteMovieInput): Promise<CompleteMovieResult> {
    const actionId = input.actionId ?? this.generateId('act');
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
      lastProgressAt: nowIso,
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

    if (entry.trackingFormat === 'episode' && units.length === 0) {
      if (entry.isManual) {
        const manualUnits = buildManualEpisodeUnitsForEntry(entry, completedIdsInRun.size);
        const firstManualUnit = manualUnits[0];
        if (firstManualUnit === undefined) {
          return {
            outcome: 'noEligibleUnit',
            entry,
            reason: 'allCompleted',
          };
        }
        const manualResult = await this.completeUnit({
          scopeId: input.scopeId,
          mediaId: input.mediaId,
          unit: firstManualUnit,
          allUnits: manualUnits,
          ...(input.confirmResume !== undefined ? { confirmResume: input.confirmResume } : {}),
          ...(input.actionId !== undefined ? { actionId: input.actionId } : {}),
        });
        if (manualResult.outcome === 'requiresResumeConfirmation') {
          return manualResult;
        }
        return {
          outcome: 'applied',
          entry: manualResult.entry,
          unitProgress: manualResult.unitProgress,
          event: manualResult.event,
          suggestCompletion: manualResult.suggestCompletion,
        };
      }

      const currentEp = entry.episodeProgress ?? null;
      if (currentEp !== null && currentEp.episodeNumber > 0) {
        const nextEpisodeNumber = Math.floor(currentEp.episodeNumber) + 1;
        const epSetResult = await this.setEpisodeProgress({
          scopeId: input.scopeId,
          mediaId: input.mediaId,
          seasonNumber: currentEp.seasonNumber,
          episodeNumber: nextEpisodeNumber,
          ...(input.confirmResume !== undefined ? { confirmResume: input.confirmResume } : {}),
          ...(input.actionId !== undefined ? { actionId: input.actionId } : {}),
        });
        if (epSetResult.outcome === 'requiresResumeConfirmation') {
          return epSetResult;
        }
        return {
          outcome: 'applied',
          entry: epSetResult.entry,
          unitProgress: null,
          event: epSetResult.event,
          suggestCompletion: epSetResult.suggestCompletion,
        };
      }
    }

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

      let nextEpisodeProgress: EpisodeProgress | null = entry.episodeProgress ?? null;
      if (input.unit.unitType === 'episode') {
        const seasonNumberById = buildSeasonNumberMap(input.seasons);
        const unitPosition = parseEpisodePositionFromUnit(input.unit, seasonNumberById);
        if (
          unitPosition !== null &&
          (!input.unit.isSpecial || nextEpisodeProgress === null) &&
          isEpisodePositionHigher(unitPosition, nextEpisodeProgress)
        ) {
          nextEpisodeProgress = unitPosition;
        }
      }

      const updatedEntry: UserMediaEntry = {
        ...entry,
        status: statusCheck.nextStatus,
        chapterProgress: nextChapterProgress,
        episodeProgress: nextEpisodeProgress,
        revision: entry.revision + 1,
        updatedAt: nowIso,
        lastProgressAt: nowIso,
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

  async setEpisodeProgress(input: SetEpisodeProgressInput): Promise<MutationResult> {
    if (!Number.isFinite(input.episodeNumber) || input.episodeNumber < 0) {
      throw new LibraryDomainError(
        createAppError({
          kind: 'validation',
          messageKey: 'errors.invalidEpisodeProgress',
          field: 'episodeNumber',
          retryable: false,
        }),
      );
    }
    if (
      input.seasonNumber !== null &&
      (!Number.isInteger(input.seasonNumber) || input.seasonNumber < 0)
    ) {
      throw new LibraryDomainError(
        createAppError({
          kind: 'validation',
          messageKey: 'errors.invalidEpisodeProgress',
          field: 'seasonNumber',
          retryable: false,
        }),
      );
    }

    return this.driver.withTransaction(() => this.applySetEpisodeProgressInTx(input));
  }

  private async applySetEpisodeProgressInTx(
    input: SetEpisodeProgressInput,
  ): Promise<MutationResult> {
    const actionId = input.actionId ?? this.generateId('act');
    const entry = await getEntryOrThrow(this.driver, input.scopeId, input.mediaId);
    const statusCheck = resolveStatusOnProgress(entry.status, input.confirmResume ?? false);
    if (!statusCheck.allowed) {
      return {
        outcome: 'requiresResumeConfirmation',
        entry,
        currentStatus: statusCheck.currentStatus,
      };
    }

    const units = input.units ?? [];
    const seasons = input.seasons ?? [];
    const episodeUnits = units.filter((unit) => unit.unitType === 'episode');
    const existingRecords = await listUnitProgressFromDriver(
      this.driver,
      input.scopeId,
      input.mediaId,
    );
    const activeRunRecords = existingRecords.filter((u) => u.runId === entry.activeRunId);
    const existingByUnitId = new Map<string, UnitProgressRecord>();
    const completedIdsInRun = new Set<string>();
    for (const record of activeRunRecords) {
      existingByUnitId.set(record.unitId, record);
      if (record.undoneAt === null) {
        completedIdsInRun.add(record.unitId);
      }
    }

    let completedUnitsToInsert: MediaUnit[] = [];
    let undoneUnitIds: string[] = [];
    let nextEpisodeProgress: EpisodeProgress | null;

    if (episodeUnits.length > 0) {
      const range = computeEpisodeUnitRangeChanges(units, seasons, completedIdsInRun, {
        seasonNumber: input.seasonNumber,
        episodeNumber: input.episodeNumber,
      });
      completedUnitsToInsert = [...range.completedUnits];
      undoneUnitIds = [...range.undoneUnitIds];
      nextEpisodeProgress = range.nextEpisodeProgress;
    } else {
      nextEpisodeProgress =
        input.episodeNumber === 0 && (input.seasonNumber === null || input.seasonNumber <= 1)
          ? null
          : {
              seasonNumber: input.seasonNumber,
              episodeNumber: input.episodeNumber,
            };

      if (entry.isManual) {
        const isFirstOrFlatSeason = input.seasonNumber === null || input.seasonNumber === 1;
        if (isFirstOrFlatSeason && Number.isInteger(input.episodeNumber)) {
          const targetCount = input.episodeNumber;
          for (let epIndex = 1; epIndex <= targetCount; epIndex += 1) {
            const unitId = `manual-ep-${epIndex}`;
            if (!completedIdsInRun.has(unitId)) {
              completedUnitsToInsert.push({
                id: unitId,
                mediaId: entry.mediaId,
                seasonId: null,
                unitType: 'episode',
                providerUnitId: null,
                numberLabel:
                  input.seasonNumber === 1 ? `S1E${epIndex}` : String(epIndex),
                sortKey: epIndex,
                title: null,
                overview: null,
                runtimeMinutes: entry.snapshotRuntimeMinutes,
                runtimeIsEstimate: false,
                isSpecial: false,
                isReleased: true,
                releaseDate: null,
              });
            }
          }
          for (const record of activeRunRecords) {
            if (record.undoneAt !== null || record.unitType !== 'episode') {
              continue;
            }
            if (targetCount === 0) {
              undoneUnitIds.push(record.unitId);
              continue;
            }
            const flatMatch = /^manual-ep-(\d+)$/.exec(record.unitId);
            if (flatMatch !== null && flatMatch[1] !== undefined) {
              if (Number(flatMatch[1]) > targetCount) {
                undoneUnitIds.push(record.unitId);
              }
              continue;
            }
            const seasonMatch = /^manual-ep-s(\d+)-(\d+)$/.exec(record.unitId);
            if (seasonMatch !== null && seasonMatch[1] !== undefined) {
              if (Number(seasonMatch[1]) > 1) {
                undoneUnitIds.push(record.unitId);
              }
            }
          }
        } else if (input.seasonNumber !== null && input.seasonNumber > 1) {
          for (const record of activeRunRecords) {
            if (record.undoneAt !== null || record.unitType !== 'episode') {
              continue;
            }
            const seasonMatch = /^manual-ep-s(\d+)-(\d+)$/.exec(record.unitId);
            if (
              seasonMatch !== null &&
              seasonMatch[1] !== undefined &&
              seasonMatch[2] !== undefined
            ) {
              const recSeason = Number(seasonMatch[1]);
              const recEp = Number(seasonMatch[2]);
              if (
                recSeason > input.seasonNumber ||
                (recSeason === input.seasonNumber && recEp > input.episodeNumber)
              ) {
                undoneUnitIds.push(record.unitId);
              }
            }
          }
        }
      }
    }

    const payload = buildSetEpisodeProgressPayload({
      runId: entry.activeRunId,
      previousEpisodeProgress: entry.episodeProgress ?? null,
      nextEpisodeProgress,
      completedUnits: completedUnitsToInsert.map((u) => u.id),
      undoneUnitIds,
      completedUnitPayloads: completedUnitsToInsert.map((u) => ({
        unitId: u.id,
        unitType: u.unitType,
        runtimeMinutes: u.runtimeMinutes,
        runtimeIsEstimate: u.runtimeIsEstimate,
      })),
    });
    const payloadHash = computeActionPayloadHash('set_episode_progress', {
      runId: entry.activeRunId,
      nextEpisodeProgress,
    });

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
    for (const unit of completedUnitsToInsert) {
      const existingUnit = existingByUnitId.get(unit.id);
      await upsertUnitProgress(this.driver, {
        id: existingUnit?.id ?? this.generateId('up'),
        scopeId: input.scopeId,
        mediaId: input.mediaId,
        unitId: unit.id,
        runId: entry.activeRunId,
        unitType: unit.unitType,
        runtimeMinutes: unit.runtimeMinutes,
        runtimeIsEstimate: unit.runtimeIsEstimate,
        completedAt: nowIso,
        undoneAt: null,
        actionId,
      });
    }

    for (const unitId of undoneUnitIds) {
      await this.driver.run(
        'UPDATE user_unit_progress SET undone_at = ? WHERE scope_id = ? AND media_id = ? AND run_id = ? AND unit_id = ?',
        [nowIso, input.scopeId, input.mediaId, entry.activeRunId, unitId],
      );
    }

    const hasProgress =
      (nextEpisodeProgress !== null && nextEpisodeProgress.episodeNumber > 0) ||
      completedUnitsToInsert.length > 0;
    const nextStatus: TrackingStatus = hasProgress ? statusCheck.nextStatus : entry.status;

    const updatedEntry: UserMediaEntry = {
      ...entry,
      status: nextStatus,
      episodeProgress: nextEpisodeProgress,
      revision: entry.revision + 1,
      updatedAt: nowIso,
      lastProgressAt: nowIso,
      syncState: isGuestScope(input.scopeId) ? 'local' : 'pending',
    };
    await updateUserMedia(this.driver, updatedEntry);

    const event = await recordTrackingEventAndOutbox(this.driver, {
      actionId,
      scopeId: input.scopeId,
      mediaId: input.mediaId,
      runId: entry.activeRunId,
      eventType: 'set_episode_progress',
      payload,
      payloadHash,
      expectedRevision: entry.revision,
      createdAt: nowIso,
    });

    const nextCompletedSet = new Set(completedIdsInRun);
    for (const unitId of undoneUnitIds) {
      nextCompletedSet.delete(unitId);
    }
    for (const unit of completedUnitsToInsert) {
      nextCompletedSet.add(unit.id);
    }

    let suggestCompletion = false;
    if (episodeUnits.length > 0) {
      suggestCompletion = shouldSuggestCompletion(updatedEntry, units, nextCompletedSet);
    } else if (
      updatedEntry.isManual &&
      updatedEntry.snapshotReleaseStatus === 'completed' &&
      updatedEntry.snapshotTotalUnits !== null &&
      nextEpisodeProgress !== null &&
      (nextEpisodeProgress.seasonNumber === null || nextEpisodeProgress.seasonNumber === 1) &&
      nextEpisodeProgress.episodeNumber >= updatedEntry.snapshotTotalUnits
    ) {
      suggestCompletion = true;
    }

    return {
      outcome: 'applied',
      entry: updatedEntry,
      event,
      suggestCompletion,
    };
  }

  async setChapterUnits(input: SetChapterUnitsInput): Promise<MutationResult> {
    if (
      input.volumeCount !== undefined &&
      (!Number.isInteger(input.volumeCount) || input.volumeCount < 0)
    ) {
      throw new LibraryDomainError(
        createAppError({
          kind: 'validation',
          messageKey: 'errors.invalidVolumeCount',
          field: 'volumeCount',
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

      const existingRecords = await listUnitProgressFromDriver(
        this.driver,
        input.scopeId,
        input.mediaId,
      );
      const activeRunRecords = existingRecords.filter((u) => u.runId === entry.activeRunId);
      const existingByUnitId = new Map<string, UnitProgressRecord>();
      const activeIdsInRun = new Set<string>(
        entry.chapterProgress.mode === 'units' ? entry.chapterProgress.completedUnitIds : [],
      );
      for (const record of activeRunRecords) {
        existingByUnitId.set(record.unitId, record);
        if (record.undoneAt === null && record.unitType === 'chapter') {
          activeIdsInRun.add(record.unitId);
        }
      }

      const range = computeChapterUnitRangeChanges(
        input.units,
        activeIdsInRun,
        input.targetUnitId,
      );
      if (!range.ok) {
        throw new LibraryDomainError(
          createAppError({
            kind: 'validation',
            messageKey: 'errors.invalidChapterUnit',
            field: 'targetUnitId',
            retryable: false,
          }),
        );
      }

      const nextVolumeCount = input.volumeCount ?? entry.chapterProgress.volumeCount;
      const nextCompletedUnitIds = [...range.nextCompletedUnitIds];
      const nextChapterProgress: ChapterProgressMode = {
        mode: 'units',
        completedUnitIds: nextCompletedUnitIds,
        volumeCount: nextVolumeCount,
      };
      const payload = buildSetChapterUnitsPayload({
        runId: entry.activeRunId,
        previousChapterProgress: entry.chapterProgress,
        nextChapterProgress,
        completedUnits: range.completedUnits.map((u) => u.id),
        undoneUnitIds: range.undoneUnitIds,
      });
      const payloadHash = computeActionPayloadHash('set_chapter_units', {
        runId: entry.activeRunId,
        targetUnitId: input.targetUnitId,
        volumeCount: nextVolumeCount,
      });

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
      for (const unit of range.completedUnits) {
        const existingUnit = existingByUnitId.get(unit.id);
        await upsertUnitProgress(this.driver, {
          id: existingUnit?.id ?? this.generateId('up'),
          scopeId: input.scopeId,
          mediaId: input.mediaId,
          unitId: unit.id,
          runId: entry.activeRunId,
          unitType: unit.unitType,
          runtimeMinutes: unit.runtimeMinutes,
          runtimeIsEstimate: unit.runtimeIsEstimate,
          completedAt: nowIso,
          undoneAt: null,
          actionId,
        });
      }

      for (const unitId of range.undoneUnitIds) {
        await this.driver.run(
          'UPDATE user_unit_progress SET undone_at = ? WHERE scope_id = ? AND media_id = ? AND run_id = ? AND unit_id = ?',
          [nowIso, input.scopeId, input.mediaId, entry.activeRunId, unitId],
        );
      }

      const hasProgress = nextCompletedUnitIds.length > 0 || nextVolumeCount > 0;
      const nextStatus: TrackingStatus = hasProgress ? statusCheck.nextStatus : entry.status;
      const updatedEntry: UserMediaEntry = {
        ...entry,
        status: nextStatus,
        chapterProgress: nextChapterProgress,
        revision: entry.revision + 1,
        updatedAt: nowIso,
        lastProgressAt: nowIso,
        syncState: isGuestScope(input.scopeId) ? 'local' : 'pending',
      };
      await updateUserMedia(this.driver, updatedEntry);

      const event = await recordTrackingEventAndOutbox(this.driver, {
        actionId,
        scopeId: input.scopeId,
        mediaId: input.mediaId,
        runId: entry.activeRunId,
        eventType: 'set_chapter_units',
        payload,
        payloadHash,
        expectedRevision: entry.revision,
        createdAt: nowIso,
      });

      const suggestCompletion = shouldSuggestCompletion(
        updatedEntry,
        input.units,
        new Set(nextCompletedUnitIds),
      );

      return {
        outcome: 'applied',
        entry: updatedEntry,
        event,
        suggestCompletion,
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
    return this.driver.withTransaction(() => this.applySetChapterCounterInTx(input));
  }

  private async applySetChapterCounterInTx(
    input: SetChapterCounterInput,
  ): Promise<MutationResult> {
    const actionId = input.actionId ?? this.generateId('act');
    const entry = await getEntryOrThrow(this.driver, input.scopeId, input.mediaId);
    const statusCheck = resolveStatusOnProgress(entry.status, input.confirmResume ?? false);
    if (!statusCheck.allowed) {
      return {
        outcome: 'requiresResumeConfirmation',
        entry,
        currentStatus: statusCheck.currentStatus,
      };
    }

    const nextVolumeCount = input.volumeCount ?? entry.chapterProgress.volumeCount;
    const nextChapterProgress: ChapterProgressMode = {
      mode: 'counter',
      chapterCount: input.chapterCount,
      volumeCount: nextVolumeCount,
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
    const hasProgress = input.chapterCount > 0 || nextVolumeCount > 0;
    const nextStatus: TrackingStatus = hasProgress ? statusCheck.nextStatus : entry.status;
    const updatedEntry: UserMediaEntry = {
      ...entry,
      status: nextStatus,
      chapterProgress: nextChapterProgress,
      revision: entry.revision + 1,
      updatedAt: nowIso,
      lastProgressAt: nowIso,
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
    return this.driver.withTransaction(() =>
      this.applySetChapterLabelInTx({ ...input, lastLabel: trimmed }),
    );
  }

  private async applySetChapterLabelInTx(
    input: SetChapterLabelInput,
  ): Promise<MutationResult> {
    const actionId = input.actionId ?? this.generateId('act');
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
      lastLabel: input.lastLabel.trim(),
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
      lastProgressAt: nowIso,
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
    return this.driver.withTransaction(() => this.applyUpdateStatusInTx(input));
  }

  private async applyUpdateStatusInTx(input: UpdateStatusInput): Promise<MutationResult> {
    const actionId = input.actionId ?? this.generateId('act');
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
            episodeProgress: null,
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
      await this.driver.run(
        'DELETE FROM local_entry_tags WHERE scope_id = ? AND media_id = ?',
        [input.scopeId, input.mediaId],
      );
      await this.driver.run(
        'DELETE FROM local_release_reminders WHERE scope_id = ? AND media_id = ?',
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
    options: ApplyRemoteSnapshotOptions = {},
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
      options,
    );
  }

  requeueMissingUnitCompletions(
    scopeId: string,
    mediaId: string,
    units: readonly UnitProgressRecord[],
  ): Promise<void> {
    return requeueMissingUnitCompletions(
      {
        driver: this.driver,
        now: this.now,
        generateId: this.generateId,
      },
      scopeId,
      mediaId,
      units,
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

  listEntryTags(scopeId: string, mediaId?: string): Promise<readonly EntryTagRecord[]> {
    return listEntryTagsFromDriver(this.driver, scopeId, mediaId);
  }

  listEntryTagsForMediaIds(
    scopeId: string,
    mediaIds: readonly string[],
  ): Promise<Record<string, readonly EntryTagRecord[]>> {
    return listEntryTagsForMediaIdsFromDriver(this.driver, scopeId, mediaIds);
  }

  listScopeTags(scopeId: string): Promise<readonly string[]> {
    return listScopeTagsFromDriver(this.driver, scopeId);
  }

  setEntryTags(
    scopeId: string,
    mediaId: string,
    tags: readonly string[],
  ): Promise<readonly EntryTagRecord[]> {
    return setEntryTagsInDriver(this.driver, this.now, scopeId, mediaId, tags);
  }

  batchSetEntryTags(
    scopeId: string,
    mediaIds: readonly string[],
    addTags: readonly string[],
    removeTags: readonly string[] = [],
  ): Promise<void> {
    return batchSetEntryTagsInDriver(
      this.driver,
      this.now,
      scopeId,
      mediaIds,
      addTags,
      removeTags,
    );
  }

  async batchUpdateStatus(
    scopeId: string,
    mediaIds: readonly string[],
    status: TrackingStatus,
  ): Promise<void> {
    const uniqueMediaIds = Array.from(
      new Set(mediaIds.map((id) => id.trim()).filter((id) => id.length > 0)),
    );
    for (const mediaId of uniqueMediaIds) {
      await this.updateStatus({ scopeId, mediaId, status });
    }
  }

  getMonthlyGoals(scopeId: string): Promise<MonthlyGoalTargets | null> {
    return getMonthlyGoalsFromDriver(this.driver, scopeId);
  }

  setMonthlyGoals(
    scopeId: string,
    goals: {
      readonly moviesTarget: number | null;
      readonly episodesTarget: number | null;
      readonly chaptersTarget: number | null;
    },
  ): Promise<MonthlyGoalTargets> {
    return setMonthlyGoalsInDriver(this.driver, this.now, scopeId, goals);
  }

  listReleaseReminders(scopeId: string): Promise<readonly ReleaseReminderRecord[]> {
    return listReleaseRemindersFromDriver(this.driver, scopeId);
  }

  setReleaseReminder(scopeId: string, mediaId: string, enabled: boolean): Promise<void> {
    return setReleaseReminderInDriver(this.driver, this.now, scopeId, mediaId, enabled);
  }
}
