import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { reportBetaProductEvent, type BetaProductEventName } from '@/lib/observability';
import {
  createAppError,
  type AppError,
  type MediaSeason,
  type MediaUnit,
  type UnitProgressRecord,
  type UserMediaEntry,
} from '@/types';
import {
  buildManualEpisodeUnitsForEntry,
  buildSeasonNumberMap,
  resolveQuickProgressTarget,
  type QuickProgressTarget,
} from './rules';
import type { ProgressSummaryKey, ProgressSummaryTranslator } from './progress-summary';
import { LibraryDomainError } from './sqlite-library-repository';
import type {
  AddEntryInput,
  AddEntryResult,
  CompleteMovieInput,
  CompleteMovieResult,
  CompleteUnitInput,
  CompleteUnitResult,
  ConflictResolutionChoice,
  ConvertChapterModeInput,
  CreateManualMediaInput,
  CreateManualMediaResult,
  DeleteEntryInput,
  IncrementProgressInput,
  IncrementProgressResult,
  MutationResult,
  SetChapterCounterInput,
  SetChapterLabelInput,
  SetChapterUnitsInput,
  SetEpisodeProgressInput,
  SetFavoriteInput,
  SetPrivateNoteInput,
  SetScoreInput,
  SetShowcaseInput,
  StartRewatchInput,
  UndoActionInput,
  UndoActionResult,
  UpdateStatusInput,
} from './types';
import { notifyLibraryScopeChanged, useLibraryRepository } from './use-library';

type OmitScope<T> = Omit<T, 'scopeId'>;

const BETA_FIRST_TRACK_FLAG = 'beta_first_track_reported';
const BETA_FIRST_LOCAL_PROGRESS_FLAG = 'beta_first_local_progress_reported';

export interface UseTrackProgressActions {
  readonly isMutating: boolean;
  readonly inFlightMediaIds: ReadonlySet<string>;
  readonly isMediaInFlight: (mediaId: string) => boolean;
  readonly lastError: AppError | null;
  readonly clearError: () => void;
  readonly addOrGetEntry: (input: OmitScope<AddEntryInput>) => Promise<AddEntryResult>;
  readonly createManualMedia: (
    input: OmitScope<CreateManualMediaInput>,
  ) => Promise<CreateManualMediaResult>;
  readonly completeMovie: (
    input: OmitScope<CompleteMovieInput>,
  ) => Promise<CompleteMovieResult | null>;
  readonly incrementProgress: (
    input: OmitScope<IncrementProgressInput>,
  ) => Promise<IncrementProgressResult | null>;
  readonly completeUnit: (
    input: OmitScope<CompleteUnitInput>,
  ) => Promise<CompleteUnitResult | null>;
  readonly setEpisodeProgress: (
    input: OmitScope<SetEpisodeProgressInput>,
  ) => Promise<MutationResult | null>;
  readonly setChapterUnits: (
    input: OmitScope<SetChapterUnitsInput>,
  ) => Promise<MutationResult | null>;
  readonly setChapterCounter: (input: OmitScope<SetChapterCounterInput>) => Promise<MutationResult>;
  readonly setChapterLabel: (input: OmitScope<SetChapterLabelInput>) => Promise<MutationResult>;
  readonly convertChapterModeToUnits: (
    input: OmitScope<ConvertChapterModeInput>,
  ) => Promise<MutationResult>;
  readonly updateStatus: (input: OmitScope<UpdateStatusInput>) => Promise<MutationResult>;
  readonly setScore: (input: OmitScope<SetScoreInput>) => Promise<MutationResult>;
  readonly setPrivateNote: (input: OmitScope<SetPrivateNoteInput>) => Promise<MutationResult>;
  readonly setFavorite: (input: OmitScope<SetFavoriteInput>) => Promise<MutationResult>;
  readonly setShowcase: (input: OmitScope<SetShowcaseInput>) => Promise<MutationResult>;
  readonly startRewatch: (input: OmitScope<StartRewatchInput>) => Promise<MutationResult>;
  readonly undoAction: (input: OmitScope<UndoActionInput>) => Promise<UndoActionResult>;
  readonly deleteEntry: (input: OmitScope<DeleteEntryInput>) => Promise<void>;
  readonly resolveEntryConflict: (
    mediaId: string,
    choice: ConflictResolutionChoice,
  ) => Promise<UserMediaEntry>;
}

export type QuickProgressActionDescriptor =
  | { readonly target: QuickProgressTarget; readonly kind: 'completeMovie' }
  | {
      readonly target: QuickProgressTarget;
      readonly kind: 'completeEpisode';
      readonly seasonNumber: number | null;
      readonly episodeLabel: string;
    }
  | {
      readonly target: QuickProgressTarget;
      readonly kind: 'completeChapter';
      readonly chapterLabel: string;
    }
  | { readonly target: QuickProgressTarget; readonly kind: 'openEditor' };

const EPISODE_LABEL_PREFIX_PATTERN = /^(?:S\d+)?E(\d+(?:\.\d+)?)$/i;

export function extractEpisodeNumberLabel(unitNumberLabel: string): string {
  const trimmed = unitNumberLabel.trim();
  const match = EPISODE_LABEL_PREFIX_PATTERN.exec(trimmed);
  if (match !== null && match[1] !== undefined) {
    return match[1];
  }
  return trimmed;
}

export { buildManualEpisodeUnitsForEntry, buildSeasonNumberMap };

export function collectCompletedUnitIdsInRun(
  unitProgress: readonly UnitProgressRecord[],
  mediaId: string,
  activeRunId: string,
): ReadonlySet<string> {
  const completed = new Set<string>();
  for (const record of unitProgress) {
    if (
      record.mediaId === mediaId &&
      record.runId === activeRunId &&
      record.undoneAt === null
    ) {
      completed.add(record.unitId);
    }
  }
  return completed;
}

export function resolveQuickProgressDescriptor(input: {
  readonly entry: UserMediaEntry;
  readonly units: readonly MediaUnit[];
  readonly seasons?: readonly MediaSeason[] | undefined;
  readonly unitProgress?: readonly UnitProgressRecord[] | undefined;
  readonly completedUnitIds?: readonly string[] | undefined;
}): QuickProgressActionDescriptor {
  const { entry, units, seasons, unitProgress, completedUnitIds } = input;
  const completedUnitIdsInRun: ReadonlySet<string> =
    completedUnitIds !== undefined
      ? new Set(completedUnitIds)
      : collectCompletedUnitIdsInRun(unitProgress ?? [], entry.mediaId, entry.activeRunId);
  const resolvedUnits =
    units.length > 0
      ? units
      : entry.trackingFormat === 'episode' &&
          (entry.isManual ||
            (entry.episodeProgress !== undefined &&
              entry.episodeProgress !== null &&
              entry.episodeProgress.episodeNumber > 0))
        ? buildManualEpisodeUnitsForEntry(entry, completedUnitIdsInRun.size)
        : [];
  const seasonNumberById = buildSeasonNumberMap(seasons);

  const target = resolveQuickProgressTarget({
    entry,
    units: resolvedUnits,
    completedUnitIdsInRun,
    seasonNumberById,
  });

  switch (target.kind) {
    case 'completeMovie':
      return { target, kind: 'completeMovie' };
    case 'completeEpisode':
      return {
        target,
        kind: 'completeEpisode',
        seasonNumber: target.seasonNumber,
        episodeLabel: extractEpisodeNumberLabel(target.unitNumberLabel),
      };
    case 'completeChapterUnit':
      return {
        target,
        kind: 'completeChapter',
        chapterLabel: target.unitNumberLabel,
      };
    case 'incrementChapterCounter':
      return {
        target,
        kind: 'completeChapter',
        chapterLabel: String(target.nextChapterNumber),
      };
    case 'openEditor':
      return { target, kind: 'openEditor' };
  }
}

function normalizeMutationError(error: unknown): AppError {
  if (error instanceof LibraryDomainError) {
    return error.appError;
  }
  return createAppError({
    kind: 'storage',
    messageKey: 'errors.storageWriteFailed',
    retryable: false,
  });
}

export function useProgressSummaryTranslator(): ProgressSummaryTranslator {
  const { t } = useTranslation(['library', 'common']);
  return useCallback(
    (key: ProgressSummaryKey, options?: Record<string, string | number>): string => {
      switch (key) {
        case 'library:progress.movieUnwatched':
          return t('library:progress.movieUnwatched');
        case 'library:progress.movieWatched':
          return t('library:progress.movieWatched', { count: Number(options?.count ?? 1) });
        case 'library:progress.unitOfTotal':
          return t('library:progress.unitOfTotal', {
            completed: Number(options?.completed ?? 0),
            total: Number(options?.total ?? 0),
          });
        case 'library:progress.unitUnknownTotal':
          return t('library:progress.unitUnknownTotal', {
            completed: Number(options?.completed ?? 0),
          });
        case 'library:progress.chapterLabel':
          return t('library:progress.chapterLabel', { label: String(options?.label ?? '') });
        case 'library:progress.volumeCount':
          return t('library:progress.volumeCount', { count: Number(options?.count ?? 0) });
        case 'library:progress.seasonEpisode':
          return t('library:progress.seasonEpisode', {
            season: Number(options?.season ?? 0),
            episode: Number(options?.episode ?? 0),
          });
        case 'library:progress.episodeShort':
          return t('library:progress.episodeShort', { episode: Number(options?.episode ?? 0) });
        case 'common:units.season':
          return t('common:units.season', { count: Number(options?.count ?? 0) });
      }
    },
    [t],
  );
}

export function useTrackProgress(scopeId: string): UseTrackProgressActions {
  const repository = useLibraryRepository();
  const [isMutating, setIsMutating] = useState(false);
  const [lastError, setLastError] = useState<AppError | null>(null);
  const inFlightMediaIdsRef = useRef<Set<string>>(new Set());
  const [inFlightMediaIds, setInFlightMediaIds] = useState<ReadonlySet<string>>(() => new Set());

  const emitBetaEventOnce = useCallback(
    async (
      flagKey: string,
      eventName: BetaProductEventName,
      metadata: Record<string, unknown>,
    ): Promise<void> => {
      try {
        const existing = await repository.getLocalMetaFlag(flagKey);
        if (existing !== null) {
          return;
        }
        await repository.setLocalMetaFlag(flagKey, '1');
        reportBetaProductEvent(eventName, metadata);
      } catch {
        return;
      }
    },
    [repository],
  );

  const runMutation = useCallback(
    async <T,>(task: () => Promise<T>): Promise<T> => {
      setIsMutating(true);
      setLastError(null);
      try {
        await repository.initialize();
        const result = await task();
        notifyLibraryScopeChanged(scopeId);
        return result;
      } catch (caught) {
        const normalized = normalizeMutationError(caught);
        setLastError(normalized);
        throw caught;
      } finally {
        setIsMutating(false);
      }
    },
    [repository, scopeId],
  );

  const runMediaLockedMutation = useCallback(
    async <T,>(mediaId: string, task: () => Promise<T>): Promise<T | null> => {
      if (inFlightMediaIdsRef.current.has(mediaId)) {
        return null;
      }
      inFlightMediaIdsRef.current.add(mediaId);
      setInFlightMediaIds(new Set(inFlightMediaIdsRef.current));
      try {
        return await runMutation(task);
      } finally {
        inFlightMediaIdsRef.current.delete(mediaId);
        setInFlightMediaIds(new Set(inFlightMediaIdsRef.current));
      }
    },
    [runMutation],
  );

  const isMediaInFlight = useCallback(
    (mediaId: string) => inFlightMediaIds.has(mediaId),
    [inFlightMediaIds],
  );

  const addOrGetEntry = useCallback(
    async (input: OmitScope<AddEntryInput>): Promise<AddEntryResult> => {
      const result = await runMutation(() => repository.addOrGetEntry({ ...input, scopeId }));
      if (result.created) {
        void emitBetaEventOnce(BETA_FIRST_TRACK_FLAG, 'first_track', {
          mediaKind: result.entry.mediaKind,
          isManual: result.entry.isManual,
        });
      }
      return result;
    },
    [emitBetaEventOnce, repository, runMutation, scopeId],
  );

  const createManualMedia = useCallback(
    async (input: OmitScope<CreateManualMediaInput>): Promise<CreateManualMediaResult> => {
      const result = await runMutation(() => repository.createManualMedia({ ...input, scopeId }));
      void emitBetaEventOnce(BETA_FIRST_TRACK_FLAG, 'first_track', {
        mediaKind: result.entry.mediaKind,
        isManual: true,
      });
      return result;
    },
    [emitBetaEventOnce, repository, runMutation, scopeId],
  );

  const completeMovie = useCallback(
    async (input: OmitScope<CompleteMovieInput>): Promise<CompleteMovieResult | null> => {
      const result = await runMediaLockedMutation(input.mediaId, () =>
        repository.completeMovie({ ...input, scopeId }),
      );
      if (result !== null && result.outcome === 'applied') {
        void emitBetaEventOnce(BETA_FIRST_LOCAL_PROGRESS_FLAG, 'first_local_progress', {
          mediaKind: result.entry.mediaKind,
          trackingFormat: result.entry.trackingFormat,
        });
      }
      return result;
    },
    [emitBetaEventOnce, repository, runMediaLockedMutation, scopeId],
  );

  const incrementProgress = useCallback(
    async (input: OmitScope<IncrementProgressInput>): Promise<IncrementProgressResult | null> => {
      const result = await runMediaLockedMutation(input.mediaId, () =>
        repository.incrementProgress({ ...input, scopeId }),
      );
      if (result !== null && result.outcome === 'applied') {
        void emitBetaEventOnce(BETA_FIRST_LOCAL_PROGRESS_FLAG, 'first_local_progress', {
          mediaKind: result.entry.mediaKind,
          trackingFormat: result.entry.trackingFormat,
        });
      }
      return result;
    },
    [emitBetaEventOnce, repository, runMediaLockedMutation, scopeId],
  );

  const completeUnit = useCallback(
    async (input: OmitScope<CompleteUnitInput>): Promise<CompleteUnitResult | null> => {
      const result = await runMediaLockedMutation(input.mediaId, () =>
        repository.completeUnit({ ...input, scopeId }),
      );
      if (result !== null && result.outcome === 'applied') {
        void emitBetaEventOnce(BETA_FIRST_LOCAL_PROGRESS_FLAG, 'first_local_progress', {
          mediaKind: result.entry.mediaKind,
          trackingFormat: result.entry.trackingFormat,
        });
      }
      return result;
    },
    [emitBetaEventOnce, repository, runMediaLockedMutation, scopeId],
  );

  const setEpisodeProgress = useCallback(
    async (input: OmitScope<SetEpisodeProgressInput>): Promise<MutationResult | null> => {
      const result = await runMediaLockedMutation(input.mediaId, () =>
        repository.setEpisodeProgress({ ...input, scopeId }),
      );
      if (result !== null && result.outcome === 'applied') {
        void emitBetaEventOnce(BETA_FIRST_LOCAL_PROGRESS_FLAG, 'first_local_progress', {
          mediaKind: result.entry.mediaKind,
          trackingFormat: result.entry.trackingFormat,
        });
      }
      return result;
    },
    [emitBetaEventOnce, repository, runMediaLockedMutation, scopeId],
  );

  const setChapterUnits = useCallback(
    async (input: OmitScope<SetChapterUnitsInput>): Promise<MutationResult | null> => {
      const result = await runMediaLockedMutation(input.mediaId, () =>
        repository.setChapterUnits({ ...input, scopeId }),
      );
      if (result !== null && result.outcome === 'applied') {
        void emitBetaEventOnce(BETA_FIRST_LOCAL_PROGRESS_FLAG, 'first_local_progress', {
          mediaKind: result.entry.mediaKind,
          trackingFormat: result.entry.trackingFormat,
        });
      }
      return result;
    },
    [emitBetaEventOnce, repository, runMediaLockedMutation, scopeId],
  );

  const setChapterCounter = useCallback(
    async (input: OmitScope<SetChapterCounterInput>): Promise<MutationResult> => {
      const result = await runMutation(() => repository.setChapterCounter({ ...input, scopeId }));
      if (result.outcome === 'applied') {
        void emitBetaEventOnce(BETA_FIRST_LOCAL_PROGRESS_FLAG, 'first_local_progress', {
          mediaKind: result.entry.mediaKind,
          trackingFormat: result.entry.trackingFormat,
        });
      }
      return result;
    },
    [emitBetaEventOnce, repository, runMutation, scopeId],
  );

  const setChapterLabel = useCallback(
    async (input: OmitScope<SetChapterLabelInput>): Promise<MutationResult> => {
      const result = await runMutation(() => repository.setChapterLabel({ ...input, scopeId }));
      if (result.outcome === 'applied') {
        void emitBetaEventOnce(BETA_FIRST_LOCAL_PROGRESS_FLAG, 'first_local_progress', {
          mediaKind: result.entry.mediaKind,
          trackingFormat: result.entry.trackingFormat,
        });
      }
      return result;
    },
    [emitBetaEventOnce, repository, runMutation, scopeId],
  );

  const convertChapterModeToUnits = useCallback(
    (input: OmitScope<ConvertChapterModeInput>) =>
      runMutation(() => repository.convertChapterModeToUnits({ ...input, scopeId })),
    [repository, runMutation, scopeId],
  );

  const updateStatus = useCallback(
    (input: OmitScope<UpdateStatusInput>) =>
      runMutation(() => repository.updateStatus({ ...input, scopeId })),
    [repository, runMutation, scopeId],
  );

  const setScore = useCallback(
    (input: OmitScope<SetScoreInput>) =>
      runMutation(() => repository.setScore({ ...input, scopeId })),
    [repository, runMutation, scopeId],
  );

  const setPrivateNote = useCallback(
    (input: OmitScope<SetPrivateNoteInput>) =>
      runMutation(() => repository.setPrivateNote({ ...input, scopeId })),
    [repository, runMutation, scopeId],
  );

  const setFavorite = useCallback(
    (input: OmitScope<SetFavoriteInput>) =>
      runMutation(() => repository.setFavorite({ ...input, scopeId })),
    [repository, runMutation, scopeId],
  );

  const setShowcase = useCallback(
    (input: OmitScope<SetShowcaseInput>) =>
      runMutation(() => repository.setShowcase({ ...input, scopeId })),
    [repository, runMutation, scopeId],
  );

  const startRewatch = useCallback(
    (input: OmitScope<StartRewatchInput>) =>
      runMutation(() => repository.startRewatch({ ...input, scopeId })),
    [repository, runMutation, scopeId],
  );

  const undoAction = useCallback(
    (input: OmitScope<UndoActionInput>) =>
      runMutation(() => repository.undoAction({ ...input, scopeId })),
    [repository, runMutation, scopeId],
  );

  const deleteEntry = useCallback(
    (input: OmitScope<DeleteEntryInput>) =>
      runMutation(() => repository.deleteEntry({ ...input, scopeId })),
    [repository, runMutation, scopeId],
  );

  const resolveEntryConflict = useCallback(
    (mediaId: string, choice: ConflictResolutionChoice) =>
      runMutation(() => repository.resolveEntryConflict(scopeId, mediaId, choice)),
    [repository, runMutation, scopeId],
  );

  const clearError = useCallback(() => {
    setLastError(null);
  }, []);

  return {
    isMutating,
    inFlightMediaIds,
    isMediaInFlight,
    lastError,
    clearError,
    addOrGetEntry,
    createManualMedia,
    completeMovie,
    incrementProgress,
    completeUnit,
    setEpisodeProgress,
    setChapterUnits,
    setChapterCounter,
    setChapterLabel,
    convertChapterModeToUnits,
    updateStatus,
    setScore,
    setPrivateNote,
    setFavorite,
    setShowcase,
    startRewatch,
    undoAction,
    deleteEntry,
    resolveEntryConflict,
  };
}
