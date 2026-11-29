import type { TrackingEventRecord, TrackingStatus, UnitProgressRecord, UserMediaEntry } from '@/types';
import type {
  AddEntryInput,
  AddEntryResult,
  ApplyRemoteSnapshotOptions,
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
  EntryProgressSummary,
  EntryTagRecord,
  IncrementProgressInput,
  IncrementProgressResult,
  LibraryListFilter,
  LibraryStatusSummary,
  ManualMediaRecord,
  MonthlyGoalTargets,
  MutationResult,
  OutboxItem,
  OutboxStatus,
  OutboxSummary,
  ReleaseReminderRecord,
  ScopeExportData,
  ScopeSnapshot,
  SetChapterCounterInput,
  SetChapterLabelInput,
  SetChapterUnitsInput,
  SetEpisodeProgressInput,
  SetFavoriteInput,
  SetPrivateNoteInput,
  SetScoreInput,
  SetShowcaseInput,
  StartRewatchInput,
  TrackingEventsPage,
  TrackingEventsPageOptions,
  UndoActionInput,
  UndoActionResult,
  UpdateStatusInput,
} from './types';

export interface LibraryRepository {
  initialize(): Promise<void>;
  listEntries(scopeId: string, filter?: LibraryListFilter): Promise<readonly UserMediaEntry[]>;
  getLibrarySummary?: (
    scopeId: string,
    filter?: LibraryListFilter,
  ) => Promise<LibraryStatusSummary>;
  listEntryProgressSummaries?: (
    scopeId: string,
    entries: readonly Pick<UserMediaEntry, 'mediaId' | 'activeRunId'>[],
  ) => Promise<Record<string, EntryProgressSummary>>;
  listOfflineSearchCandidates?: (
    scopeId: string,
    mediaKind: UserMediaEntry['mediaKind'] | undefined,
    limit: number,
    offset: number,
  ) => Promise<readonly OfflineSearchCandidate[]>;
  listContinueEntries(scopeId: string, limit?: number): Promise<UserMediaEntry[]>;
  getEntry(scopeId: string, mediaId: string): Promise<UserMediaEntry | null>;
  listUnitProgress(scopeId: string, mediaId?: string): Promise<readonly UnitProgressRecord[]>;
  listUnitProgressForMediaIds(
    scopeId: string,
    mediaIds: readonly string[],
  ): Promise<UnitProgressRecord[]>;
  listManualMedia(scopeId: string): Promise<readonly ManualMediaRecord[]>;
  listTrackingEvents(scopeId: string, mediaId?: string): Promise<readonly TrackingEventRecord[]>;
  listTrackingEventsPage(
    scopeId: string,
    options: TrackingEventsPageOptions,
  ): Promise<TrackingEventsPage>;
  listOutbox(scopeId: string, status?: OutboxStatus): Promise<readonly OutboxItem[]>;
  getOutboxSummary(scopeId: string): Promise<OutboxSummary>;
  getLocalMetaFlag(key: string): Promise<string | null>;
  setLocalMetaFlag(key: string, value: string): Promise<void>;
  getEntryConflict(scopeId: string, mediaId: string): Promise<EntryConflictRecord | null>;
  addOrGetEntry(input: AddEntryInput): Promise<AddEntryResult>;
  createManualMedia(input: CreateManualMediaInput): Promise<CreateManualMediaResult>;
  completeMovie(input: CompleteMovieInput): Promise<CompleteMovieResult>;
  incrementProgress(input: IncrementProgressInput): Promise<IncrementProgressResult>;
  completeUnit(input: CompleteUnitInput): Promise<CompleteUnitResult>;
  setEpisodeProgress(input: SetEpisodeProgressInput): Promise<MutationResult>;
  setChapterUnits(input: SetChapterUnitsInput): Promise<MutationResult>;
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
    options?: ApplyRemoteSnapshotOptions,
  ): Promise<void>;
  requeueMissingUnitCompletions(
    scopeId: string,
    mediaId: string,
    units: readonly UnitProgressRecord[],
  ): Promise<void>;
  getScopeSnapshot(scopeId: string): Promise<ScopeSnapshot>;
  exportScopeData(scopeId: string): Promise<ScopeExportData>;
  purgeScopeData(scopeId: string): Promise<void>;
  listEntryTags?: (scopeId: string, mediaId?: string) => Promise<readonly EntryTagRecord[]>;
  listEntryTagsForMediaIds?: (
    scopeId: string,
    mediaIds: readonly string[],
  ) => Promise<Record<string, readonly EntryTagRecord[]>>;
  listScopeTags?: (scopeId: string) => Promise<readonly string[]>;
  setEntryTags?: (
    scopeId: string,
    mediaId: string,
    tags: readonly string[],
  ) => Promise<readonly EntryTagRecord[]>;
  batchSetEntryTags?: (
    scopeId: string,
    mediaIds: readonly string[],
    addTags: readonly string[],
    removeTags?: readonly string[],
  ) => Promise<void>;
  batchUpdateStatus?: (
    scopeId: string,
    mediaIds: readonly string[],
    status: TrackingStatus,
  ) => Promise<void>;
  getMonthlyGoals?: (scopeId: string) => Promise<MonthlyGoalTargets | null>;
  setMonthlyGoals?: (
    scopeId: string,
    goals: {
      readonly moviesTarget: number | null;
      readonly episodesTarget: number | null;
      readonly chaptersTarget: number | null;
    },
  ) => Promise<MonthlyGoalTargets>;
  listReleaseReminders?: (scopeId: string) => Promise<readonly ReleaseReminderRecord[]>;
  setReleaseReminder?: (scopeId: string, mediaId: string, enabled: boolean) => Promise<void>;
}

export interface OfflineSearchCandidate {
  readonly id: string;
  readonly mediaId: string;
  readonly mediaKind: UserMediaEntry['mediaKind'];
  readonly snapshotTitle: string;
  readonly snapshotPosterUrl: string | null;
  readonly isManual: boolean;
  readonly status: UserMediaEntry['status'];
}
