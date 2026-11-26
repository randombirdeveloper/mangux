import type { TrackingEventRecord, UnitProgressRecord, UserMediaEntry } from '@/types';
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
  EntryConflictRecord,
  IncrementProgressInput,
  IncrementProgressResult,
  LibraryListFilter,
  ManualMediaRecord,
  MutationResult,
  OutboxItem,
  OutboxStatus,
  ScopeExportData,
  ScopeSnapshot,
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

export interface LibraryRepository {
  initialize(): Promise<void>;
  listEntries(scopeId: string, filter?: LibraryListFilter): Promise<readonly UserMediaEntry[]>;
  getEntry(scopeId: string, mediaId: string): Promise<UserMediaEntry | null>;
  listUnitProgress(scopeId: string, mediaId?: string): Promise<readonly UnitProgressRecord[]>;
  listManualMedia(scopeId: string): Promise<readonly ManualMediaRecord[]>;
  listTrackingEvents(scopeId: string, mediaId?: string): Promise<readonly TrackingEventRecord[]>;
  listOutbox(scopeId: string, status?: OutboxStatus): Promise<readonly OutboxItem[]>;
  getEntryConflict(scopeId: string, mediaId: string): Promise<EntryConflictRecord | null>;
  addOrGetEntry(input: AddEntryInput): Promise<AddEntryResult>;
  createManualMedia(input: CreateManualMediaInput): Promise<CreateManualMediaResult>;
  completeMovie(input: CompleteMovieInput): Promise<CompleteMovieResult>;
  incrementProgress(input: IncrementProgressInput): Promise<IncrementProgressResult>;
  completeUnit(input: CompleteUnitInput): Promise<CompleteUnitResult>;
  setChapterCounter(input: SetChapterCounterInput): Promise<MutationResult>;
  setChapterLabel(input: SetChapterLabelInput): Promise<MutationResult>;
  convertChapterModeToUnits(input: ConvertChapterModeInput): Promise<MutationResult>;
  updateStatus(input: UpdateStatusInput): Promise<MutationResult>;
  setScore(input: SetScoreInput): Promise<MutationResult>;
  setPrivateNote(input: SetPrivateNoteInput): Promise<MutationResult>;
  setFavorite(input: SetFavoriteInput): Promise<MutationResult>;
  setShowcase(input: SetShowcaseInput): Promise<MutationResult>;
  startRewatch(input: StartRewatchInput): Promise<MutationResult>;
  undoAction(input: UndoActionInput): Promise<UndoActionResult>;
  deleteEntry(input: DeleteEntryInput): Promise<void>;
  markOutboxSynced(
    scopeId: string,
    actionId: string,
    serverRevision: number,
    authoritativeEntry?: UserMediaEntry,
  ): Promise<void>;
  markOutboxFailed(scopeId: string, actionId: string, errorMessage: string): Promise<void>;
  incrementOutboxAttempt(scopeId: string, actionId: string, errorMessage: string): Promise<void>;
  markEntryConflict(
    scopeId: string,
    mediaId: string,
    actionId: string,
    conflict: EntryConflictRecord,
  ): Promise<void>;
  resolveEntryConflict(
    scopeId: string,
    mediaId: string,
    choice: ConflictResolutionChoice,
    actionId?: string,
  ): Promise<UserMediaEntry>;
  applyRemoteSnapshot(
    scopeId: string,
    entries: readonly UserMediaEntry[],
    unitProgress: readonly UnitProgressRecord[],
    manualMedia?: readonly ManualMediaRecord[],
  ): Promise<void>;
  getScopeSnapshot(scopeId: string): Promise<ScopeSnapshot>;
  exportScopeData(scopeId: string): Promise<ScopeExportData>;
  purgeScopeData(scopeId: string): Promise<void>;
}
