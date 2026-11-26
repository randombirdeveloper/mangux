export {
  GUEST_SCOPE_ID,
  conflictFieldSchema,
  conflictResolutionChoiceSchema,
  createUserScopeId,
  entryConflictRecordSchema,
  fieldConflictSchema,
  isGuestScope,
  manualMediaInputSchema,
  manualMediaRecordSchema,
  outboxItemSchema,
  outboxStatusSchema,
  trackableMediaSnapshotSchema,
} from './types';
export type {
  AddEntryInput,
  AddEntryResult,
  CompleteMovieInput,
  CompleteMovieResult,
  CompleteUnitInput,
  CompleteUnitResult,
  ConflictField,
  ConflictResolutionChoice,
  ConvertChapterModeInput,
  CreateManualMediaInput,
  CreateManualMediaResult,
  DeleteEntryInput,
  EntryConflictRecord,
  FieldConflict,
  GuestConflictChoice,
  GuestMergeConflict,
  GuestMergeMatch,
  GuestMergePreview,
  GuestMergeResolutions,
  IncrementProgressInput,
  IncrementProgressResult,
  LibraryListFilter,
  ManualMediaInput,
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
  TrackableMediaSnapshot,
  UndoActionInput,
  UndoActionResult,
  UpdateStatusInput,
} from './types';
export {
  buildManualMediaArtifacts,
  canTransitionChapterModeToUnits,
  canonicalizeJson,
  checkUndoSuperseding,
  computeActionPayloadHash,
  createNextRunId,
  defaultTrackingFormatForKind,
  determineInitialChapterProgress,
  internalScoreToUi,
  resolveStatusOnProgress,
  selectNextNormalReleasedUnit,
  shouldSuggestCompletion,
  uiScoreToInternal,
} from './rules';
export type { ProgressStatusResolution, UndoSupersedingCheck } from './rules';
export type { LibraryRepository } from './repository';
export { LibraryDomainError, SqliteLibraryRepository } from './sqlite-library-repository';
export type { SqliteLibraryRepositoryOptions } from './sqlite-library-repository';
export {
  applyConflictResolution,
  detectEntryConflicts,
  mergeUnitProgressLists,
} from './conflict-resolver';
export type {
  EntryConflictDetectionOptions,
  EntryConflictDetectionResult,
  MergeUnitProgressResult,
  ResolvedConflictOutcome,
} from './conflict-resolver';
export { flushOutbox } from './outbox';
export type {
  FlushOutboxOptions,
  FlushOutboxResult,
  OutboxPushResult,
  OutboxSyncAdapter,
} from './outbox';
export { executeGuestMerge, previewGuestMerge } from './guest-merge';
export type {
  ExecuteGuestMergeOptions,
  ExecuteGuestMergeResult,
  GuestMergeCommitPayload,
  GuestMergeCommitResult,
  GuestMergeRemoteAdapter,
} from './guest-merge';
export {
  LibraryRepositoryProvider,
  getDefaultLibraryRepository,
  notifyLibraryScopeChanged,
  setDefaultLibraryRepository,
  subscribeLibraryScope,
  useLibrary,
  useLibraryRepository,
} from './use-library';
export type { LibraryRepositoryProviderProps, UseLibraryState } from './use-library';
export { useTrackProgress } from './use-track-progress';
export type { UseTrackProgressActions } from './use-track-progress';
export { useGuestMerge } from './use-guest-merge';
export type { UseGuestMergeState } from './use-guest-merge';
export { ManualMediaModal } from './manual-media-modal';
export type { ManualMediaModalProps } from './manual-media-modal';
export { ConflictResolutionModal } from './conflict-resolution-modal';
export type { ConflictResolutionModalProps } from './conflict-resolution-modal';
export { TrackingEditorSheet } from './tracking-editor-sheet';
export type { TrackingEditorSheetProps } from './tracking-editor-sheet';
export { LibraryScreen } from './library-screen';
export type { LibraryScreenProps } from './library-screen';
