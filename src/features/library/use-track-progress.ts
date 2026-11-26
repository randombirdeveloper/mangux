import { useCallback, useState } from 'react';
import { createAppError, type AppError, type UserMediaEntry } from '@/types';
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

export interface UseTrackProgressActions {
  readonly isMutating: boolean;
  readonly lastError: AppError | null;
  readonly clearError: () => void;
  readonly addOrGetEntry: (input: OmitScope<AddEntryInput>) => Promise<AddEntryResult>;
  readonly createManualMedia: (
    input: OmitScope<CreateManualMediaInput>,
  ) => Promise<CreateManualMediaResult>;
  readonly completeMovie: (input: OmitScope<CompleteMovieInput>) => Promise<CompleteMovieResult>;
  readonly incrementProgress: (
    input: OmitScope<IncrementProgressInput>,
  ) => Promise<IncrementProgressResult>;
  readonly completeUnit: (input: OmitScope<CompleteUnitInput>) => Promise<CompleteUnitResult>;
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

export function useTrackProgress(scopeId: string): UseTrackProgressActions {
  const repository = useLibraryRepository();
  const [isMutating, setIsMutating] = useState(false);
  const [lastError, setLastError] = useState<AppError | null>(null);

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

  const addOrGetEntry = useCallback(
    (input: OmitScope<AddEntryInput>) =>
      runMutation(() => repository.addOrGetEntry({ ...input, scopeId })),
    [repository, runMutation, scopeId],
  );

  const createManualMedia = useCallback(
    (input: OmitScope<CreateManualMediaInput>) =>
      runMutation(() => repository.createManualMedia({ ...input, scopeId })),
    [repository, runMutation, scopeId],
  );

  const completeMovie = useCallback(
    (input: OmitScope<CompleteMovieInput>) =>
      runMutation(() => repository.completeMovie({ ...input, scopeId })),
    [repository, runMutation, scopeId],
  );

  const incrementProgress = useCallback(
    (input: OmitScope<IncrementProgressInput>) =>
      runMutation(() => repository.incrementProgress({ ...input, scopeId })),
    [repository, runMutation, scopeId],
  );

  const completeUnit = useCallback(
    (input: OmitScope<CompleteUnitInput>) =>
      runMutation(() => repository.completeUnit({ ...input, scopeId })),
    [repository, runMutation, scopeId],
  );

  const setChapterCounter = useCallback(
    (input: OmitScope<SetChapterCounterInput>) =>
      runMutation(() => repository.setChapterCounter({ ...input, scopeId })),
    [repository, runMutation, scopeId],
  );

  const setChapterLabel = useCallback(
    (input: OmitScope<SetChapterLabelInput>) =>
      runMutation(() => repository.setChapterLabel({ ...input, scopeId })),
    [repository, runMutation, scopeId],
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
    lastError,
    clearError,
    addOrGetEntry,
    createManualMedia,
    completeMovie,
    incrementProgress,
    completeUnit,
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
