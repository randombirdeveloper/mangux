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
  EntryProgressSummary,
  EntryTagRecord,
  FieldConflict,
  GuestConflictChoice,
  GuestMergeConflict,
  GuestMergeMatch,
  GuestMergePreview,
  GuestMergeResolutions,
  IncrementProgressInput,
  IncrementProgressResult,
  LibraryListFilter,
  LibrarySmartFilter,
  LibraryStatusSummary,
  ManualMediaInput,
  ManualMediaRecord,
  MonthlyGoalTargets,
  MutationResult,
  OutboxItem,
  OutboxStatus,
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
  TrackableMediaSnapshot,
  UndoActionInput,
  UndoActionResult,
  UpdateStatusInput,
} from './types';
export {
  buildManualEpisodeUnitsForEntry,
  buildManualMediaArtifacts,
  buildSeasonNumberMap,
  canTransitionChapterModeToUnits,
  canonicalizeJson,
  checkUndoSuperseding,
  computeActionPayloadHash,
  computeChapterUnitRangeChanges,
  computeEpisodeUnitRangeChanges,
  createNextRunId,
  defaultTrackingFormatForKind,
  determineInitialChapterProgress,
  internalScoreToUi,
  isEpisodePositionHigher,
  parseEpisodePositionFromUnit,
  resolveEpisodeProgressFromUnits,
  resolveStatusOnProgress,
  selectNextNormalReleasedUnit,
  shouldSuggestCompletion,
  uiScoreToInternal,
} from './rules';
export type {
  ChapterRangeChangesResult,
  EpisodeRangeChanges,
  ProgressStatusResolution,
  UndoSupersedingCheck,
} from './rules';
export {
  computeEntryProgressPercent,
  countActiveRunCompletedUnits,
  formatEntryProgressText,
} from './progress-summary';
export type {
  FormatEntryProgressOptions,
  ProgressSummaryKey,
  ProgressSummaryTranslator,
} from './progress-summary';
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
  useLibraryOutboxSummary,
  useLibraryRepository,
  useLibraryTags,
  useMonthlyGoals,
  usePaginatedLibrary,
  useReleaseReminders,
  useScopeTrackingEvents,
  useTrackingHistory,
} from './use-library';
export type {
  LibraryRepositoryProviderProps,
  UseLibraryState,
  UseLibraryTagsState,
  UseMonthlyGoalsState,
  UsePaginatedLibraryOptions,
  UsePaginatedLibraryState,
  UseReleaseRemindersState,
  UseScopeTrackingEventsState,
} from './use-library';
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
export { WhatNextSheet } from './what-next-sheet';
export type { WhatNextSheetProps } from './what-next-sheet';
export {
  classifyEntryDurationBucket,
  filterWhatNextCandidates,
  matchesWhatNextCategory,
  pickWhatNext,
} from './what-next';
export type {
  WhatNextCandidate,
  WhatNextCategoryFilter,
  WhatNextDurationBucket,
  WhatNextEntryBucket,
  WhatNextFilterOptions,
  WhatNextPick,
  WhatNextPickOptions,
} from './what-next';
export {
  CSV_IMPORT_LIMITS,
  CSV_MAPPED_FIELDS,
  createCsvTitleKey,
  createEmptyCsvColumnMapping,
  detectCsvColumnMapping,
  findDuplicateCsvRowNumbers,
  inspectCsvHeadersAndRows,
  normalizeCsvMediaId,
  normalizeCsvMediaKind,
  normalizeCsvScore,
  normalizeCsvTrackingStatus,
  parseCsvProgressValue,
  parseCsvTagsList,
  parseLibraryCsv,
  pickCsvFileContent,
} from './csv-import';
export type {
  CsvColumnMapping,
  CsvFilePickResult,
  CsvImportIssue,
  CsvImportIssueReason,
  CsvImportParseResult,
  CsvImportRow,
  CsvInspectionResult,
  CsvMappedField,
  ParseLibraryCsvOptions,
  ParsedCsvProgressValue,
  PickCsvFilePort,
} from './csv-import';
export { resolveEffectiveConflictAction, useCsvImport } from './use-csv-import';
export type {
  CsvConflictPolicy,
  CsvImportResult,
  CsvPreviewRow,
  CsvPreviewStatus,
  CsvRowResolution,
  UseCsvImportOptions,
} from './use-csv-import';
export { CsvImportSheet } from './csv-import-sheet';
export type { CsvImportSheetProps } from './csv-import-sheet';
export {
  SupabaseOutboxSyncAdapter,
  createDefaultOutboxSyncAdapter,
} from './supabase-outbox-adapter';
export type {
  SupabaseOutboxQueryResponse,
  SupabaseOutboxRpcClient,
} from './supabase-outbox-adapter';
export {
  SupabaseGuestMergeAdapter,
  createDefaultGuestMergeRemoteAdapter,
} from './supabase-guest-merge-adapter';
export type {
  SupabaseGuestMergeRpcClient,
  SupabaseGuestMergeRpcResponse,
} from './supabase-guest-merge-adapter';
export {
  SupabaseLibraryPullAdapter,
  createDefaultLibraryPullAdapter,
  pullAccountSnapshot,
} from './supabase-library-pull';
export type {
  LibraryPullAdapter,
  LibraryPullResult,
  PullAccountSnapshotResult,
  SupabaseLibraryPullClient,
  SupabasePullQuery,
  SupabasePullQueryResponse,
} from './supabase-library-pull';
export {
  LibrarySyncOrchestrator,
  computeSyncBackoffMs,
} from './sync-orchestrator';
export type {
  ComputeSyncBackoffOptions,
  LibrarySyncOrchestratorOptions,
  SyncCycleResult,
  SyncTriggerOptions,
} from './sync-orchestrator';
export { useLibrarySync } from './use-library-sync';
export type { UseLibrarySyncOptions } from './use-library-sync';
