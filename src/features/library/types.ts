import { z } from 'zod';
import {
  mediaKindSchema,
  mediaReleaseStatusSchema,
  primaryMediaKindSchema,
  trackingEventTypeSchema,
  trackingStatusSchema,
  trackingUnitTypeSchema,
  unitProgressRecordSchema,
  userMediaEntrySchema,
  type AppError,
  type EpisodeProgress,
  type MediaKind,
  type MediaReleaseStatus,
  type MediaSeason,
  type MediaUnit,
  type TrackingEventRecord,
  type TrackingStatus,
  type TrackingUnitType,
  type UnitProgressRecord,
  type UserMediaEntry,
} from '@/types';

export const GUEST_SCOPE_ID = 'guest';

export function createUserScopeId(userId: string): string {
  return `user:${userId}`;
}

export function isGuestScope(scopeId: string): boolean {
  return scopeId === GUEST_SCOPE_ID;
}

export const manualMediaInputSchema = z.object({
  kind: primaryMediaKindSchema,
  title: z.string().trim().min(1).max(200),
  totalUnits: z.number().int().positive().nullable().optional(),
  runtimeMinutes: z.number().positive().nullable().optional(),
  lastChapterLabel: z.string().trim().min(1).max(64).nullable().optional(),
  releaseStatus: mediaReleaseStatusSchema.optional(),
  initialStatus: trackingStatusSchema.optional(),
  initialSeasonNumber: z.number().int().nonnegative().nullable().optional(),
  initialEpisodeNumber: z.number().nonnegative().nullable().optional(),
  initialChapterCount: z.number().nonnegative().nullable().optional(),
  initialVolumeCount: z.number().int().nonnegative().nullable().optional(),
  initialMovieWatched: z.boolean().optional(),
});
export type ManualMediaInput = z.infer<typeof manualMediaInputSchema>;

export const manualMediaRecordSchema = z.object({
  id: z.string().min(1),
  scopeId: z.string().min(1),
  kind: primaryMediaKindSchema,
  trackingFormat: trackingUnitTypeSchema,
  title: z.string().min(1),
  totalUnits: z.number().int().positive().nullable(),
  runtimeMinutes: z.number().positive().nullable(),
  lastChapterLabel: z.string().nullable(),
  releaseStatus: mediaReleaseStatusSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ManualMediaRecord = z.infer<typeof manualMediaRecordSchema>;

export const trackableMediaSnapshotSchema = z.object({
  mediaId: z.string().min(1),
  mediaKind: mediaKindSchema,
  trackingFormat: trackingUnitTypeSchema,
  title: z.string().min(1),
  posterUrl: z.string().nullable(),
  totalUnits: z.number().int().nonnegative().nullable(),
  releaseStatus: mediaReleaseStatusSchema,
  runtimeMinutes: z.number().nonnegative().nullable(),
  isManual: z.boolean(),
});
export type TrackableMediaSnapshot = z.infer<typeof trackableMediaSnapshotSchema>;

export const outboxStatusSchema = z.enum(['pending', 'processing', 'failed', 'conflict']);
export type OutboxStatus = z.infer<typeof outboxStatusSchema>;

export const outboxItemSchema = z.object({
  id: z.number().int().positive(),
  actionId: z.string().min(1),
  scopeId: z.string().min(1),
  mediaId: z.string().min(1),
  eventType: trackingEventTypeSchema,
  payloadJson: z.string(),
  payloadHash: z.string().min(1),
  expectedRevision: z.number().int().nonnegative(),
  status: outboxStatusSchema,
  attemptCount: z.number().int().nonnegative(),
  lastError: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type OutboxItem = z.infer<typeof outboxItemSchema>;

export const conflictFieldSchema = z.enum([
  'status',
  'score',
  'privateNote',
  'unitProgress',
  'chapterProgress',
  'episodeProgress',
]);
export type ConflictField = z.infer<typeof conflictFieldSchema>;

export const fieldConflictSchema = z.object({
  field: conflictFieldSchema,
  localValue: z.unknown(),
  serverValue: z.unknown(),
  serverRevision: z.number().int().nonnegative(),
  unitId: z.string().optional(),
  runId: z.string().optional(),
});
export type FieldConflict = z.infer<typeof fieldConflictSchema>;

export const entryConflictRecordSchema = z.object({
  mediaId: z.string().min(1),
  serverRevision: z.number().int().nonnegative(),
  serverEntry: userMediaEntrySchema,
  serverUnits: z.array(unitProgressRecordSchema),
  conflicts: z.array(fieldConflictSchema),
  detectedAt: z.string(),
});
export type EntryConflictRecord = z.infer<typeof entryConflictRecordSchema>;

export const conflictResolutionChoiceSchema = z.enum(['keepLocal', 'keepServer']);
export type ConflictResolutionChoice = z.infer<typeof conflictResolutionChoiceSchema>;

export type LibraryListSortBy = 'updatedAt' | 'lastProgressAt' | 'title' | 'rating';

export type LibrarySmartFilter = 'none' | 'unfinished' | 'stale';

export interface LibraryListFilter {
  readonly status?: TrackingStatus;
  readonly mediaKind?: MediaKind;
  readonly searchQuery?: string;
  readonly tag?: string;
  readonly sortBy?: LibraryListSortBy;
  readonly smartFilter?: LibrarySmartFilter;
  readonly staleBeforeIso?: string;
  readonly limit?: number;
  readonly offset?: number;
}

export interface EntryTagRecord {
  readonly scopeId: string;
  readonly mediaId: string;
  readonly tagName: string;
  readonly normalizedTag: string;
  readonly createdAt: string;
}

export interface MonthlyGoalTargets {
  readonly scopeId: string;
  readonly moviesTarget: number | null;
  readonly episodesTarget: number | null;
  readonly chaptersTarget: number | null;
  readonly updatedAt: string;
}

export interface ReleaseReminderRecord {
  readonly scopeId: string;
  readonly mediaId: string;
  readonly enabled: boolean;
  readonly updatedAt: string;
}

export interface LibraryStatusSummary {
  readonly totalCount: number;
  readonly byStatus: Readonly<Record<TrackingStatus, number>>;
}

export interface EntryProgressSummary {
  readonly mediaId: string;
  readonly activeRunId: string;
  readonly activeRunCompletedCount: number;
  readonly activeRunCompletedUnitIds: readonly string[];
}

export interface OutboxSummary {
  readonly pendingCount: number;
  readonly failedCount: number;
  readonly conflictCount: number;
}

export interface TrackingEventsPageOptions {
  readonly mediaId?: string;
  readonly limit: number;
  readonly offset: number;
}

export interface TrackingEventsPage {
  readonly items: TrackingEventRecord[];
  readonly hasMore: boolean;
  readonly totalCount: number;
}

export interface ApplyRemoteSnapshotOptions {
  readonly reconcileDeletions?: boolean;
  readonly protectedMediaIds?: ReadonlySet<string>;
}

export interface AddEntryInput {
  readonly scopeId: string;
  readonly media: TrackableMediaSnapshot;
  readonly units?: readonly MediaUnit[];
  readonly lastChapterLabel?: string | null;
  readonly actionId?: string;
}

export interface AddEntryResult {
  readonly entry: UserMediaEntry;
  readonly created: boolean;
  readonly event: TrackingEventRecord | null;
}

export interface CreateManualMediaInput {
  readonly scopeId: string;
  readonly input: ManualMediaInput;
  readonly actionId?: string;
  readonly mediaId?: string;
}

export interface CreateManualMediaResult {
  readonly manualMedia: ManualMediaRecord;
  readonly entry: UserMediaEntry;
  readonly event: TrackingEventRecord;
}

export interface CompleteMovieInput {
  readonly scopeId: string;
  readonly mediaId: string;
  readonly runtimeMinutes?: number | null;
  readonly runtimeIsEstimate?: boolean;
  readonly confirmResume?: boolean;
  readonly actionId?: string;
}

export type CompleteMovieResult =
  | {
      readonly outcome: 'applied';
      readonly entry: UserMediaEntry;
      readonly unitProgress: UnitProgressRecord;
      readonly event: TrackingEventRecord;
      readonly alreadyCompletedInRun: boolean;
    }
  | {
      readonly outcome: 'requiresResumeConfirmation';
      readonly entry: UserMediaEntry;
      readonly currentStatus: 'paused' | 'dropped';
    };

export interface IncrementProgressInput {
  readonly scopeId: string;
  readonly mediaId: string;
  readonly units?: readonly MediaUnit[];
  readonly confirmResume?: boolean;
  readonly actionId?: string;
}

export type IncrementProgressResult =
  | {
      readonly outcome: 'applied';
      readonly entry: UserMediaEntry;
      readonly unitProgress: UnitProgressRecord | null;
      readonly event: TrackingEventRecord;
      readonly suggestCompletion: boolean;
    }
  | {
      readonly outcome: 'requiresResumeConfirmation';
      readonly entry: UserMediaEntry;
      readonly currentStatus: 'paused' | 'dropped';
    }
  | {
      readonly outcome: 'openEditor';
      readonly entry: UserMediaEntry;
    }
  | {
      readonly outcome: 'noEligibleUnit';
      readonly entry: UserMediaEntry;
      readonly reason: 'allCompleted' | 'onlySpecialOrUpcoming' | 'alreadyCompletedRun';
    };

export interface CompleteUnitInput {
  readonly scopeId: string;
  readonly mediaId: string;
  readonly unit: MediaUnit;
  readonly allUnits?: readonly MediaUnit[];
  readonly seasons?: readonly MediaSeason[];
  readonly confirmResume?: boolean;
  readonly actionId?: string;
}

export interface SetEpisodeProgressInput {
  readonly scopeId: string;
  readonly mediaId: string;
  readonly seasonNumber: number | null;
  readonly episodeNumber: number;
  readonly units?: readonly MediaUnit[];
  readonly seasons?: readonly MediaSeason[];
  readonly confirmResume?: boolean;
  readonly actionId?: string;
}

export interface SetChapterUnitsInput {
  readonly scopeId: string;
  readonly mediaId: string;
  readonly targetUnitId: string | null;
  readonly units: readonly MediaUnit[];
  readonly volumeCount?: number;
  readonly confirmResume?: boolean;
  readonly actionId?: string;
}

export type CompleteUnitResult =
  | {
      readonly outcome: 'applied';
      readonly entry: UserMediaEntry;
      readonly unitProgress: UnitProgressRecord;
      readonly event: TrackingEventRecord;
      readonly suggestCompletion: boolean;
      readonly alreadyCompletedInRun: boolean;
    }
  | {
      readonly outcome: 'requiresResumeConfirmation';
      readonly entry: UserMediaEntry;
      readonly currentStatus: 'paused' | 'dropped';
    };

export interface SetChapterCounterInput {
  readonly scopeId: string;
  readonly mediaId: string;
  readonly chapterCount: number;
  readonly volumeCount?: number;
  readonly confirmResume?: boolean;
  readonly actionId?: string;
}

export interface SetChapterLabelInput {
  readonly scopeId: string;
  readonly mediaId: string;
  readonly lastLabel: string;
  readonly volumeCount?: number;
  readonly confirmResume?: boolean;
  readonly actionId?: string;
}

export interface ConvertChapterModeInput {
  readonly scopeId: string;
  readonly mediaId: string;
  readonly completedUnitIds: readonly string[];
  readonly explicitUserConfirmation: boolean;
  readonly actionId?: string;
}

export interface UpdateStatusInput {
  readonly scopeId: string;
  readonly mediaId: string;
  readonly status: TrackingStatus;
  readonly actionId?: string;
}

export interface SetScoreInput {
  readonly scopeId: string;
  readonly mediaId: string;
  readonly uiScore: number | null;
  readonly actionId?: string;
}

export interface SetPrivateNoteInput {
  readonly scopeId: string;
  readonly mediaId: string;
  readonly privateNote: string | null;
  readonly actionId?: string;
}

export interface SetFavoriteInput {
  readonly scopeId: string;
  readonly mediaId: string;
  readonly isFavorite: boolean;
  readonly actionId?: string;
}

export interface SetShowcaseInput {
  readonly scopeId: string;
  readonly mediaId: string;
  readonly showInShowcase: boolean;
  readonly actionId?: string;
}

export interface StartRewatchInput {
  readonly scopeId: string;
  readonly mediaId: string;
  readonly actionId?: string;
}

export interface UndoActionInput {
  readonly scopeId: string;
  readonly actionId: string;
  readonly undoActionId?: string;
}

export interface DeleteEntryInput {
  readonly scopeId: string;
  readonly mediaId: string;
  readonly actionId?: string;
}

export type MutationResult =
  | {
      readonly outcome: 'applied';
      readonly entry: UserMediaEntry;
      readonly event: TrackingEventRecord;
      readonly suggestCompletion: boolean;
    }
  | {
      readonly outcome: 'requiresResumeConfirmation';
      readonly entry: UserMediaEntry;
      readonly currentStatus: 'paused' | 'dropped';
    };

export type UndoActionResult =
  | {
      readonly outcome: 'undone';
      readonly entry: UserMediaEntry;
      readonly undoneActionId: string;
      readonly event: TrackingEventRecord;
    }
  | {
      readonly outcome: 'conflict';
      readonly error: AppError;
      readonly supersedingActionId: string;
    }
  | {
      readonly outcome: 'notFound';
      readonly error: AppError;
    };

export interface ScopeSnapshot {
  readonly scopeId: string;
  readonly entries: readonly UserMediaEntry[];
  readonly unitProgress: readonly UnitProgressRecord[];
  readonly manualMedia: readonly ManualMediaRecord[];
  readonly events: readonly TrackingEventRecord[];
  readonly outbox: readonly OutboxItem[];
}

export interface ScopeExportData {
  readonly exportedAt: string;
  readonly scopeId: string;
  readonly entries: ReadonlyArray<{
    readonly mediaId: string;
    readonly mediaKind: MediaKind;
    readonly trackingFormat: TrackingUnitType;
    readonly title: string;
    readonly status: TrackingStatus;
    readonly score: number | null;
    readonly isFavorite: boolean;
    readonly privateNote: string | null;
    readonly showInShowcase: boolean;
    readonly runCount: number;
    readonly chapterProgress: UserMediaEntry['chapterProgress'];
    readonly episodeProgress?: EpisodeProgress | null;
    readonly isManual: boolean;
    readonly updatedAt: string;
  }>;
  readonly unitProgress: ReadonlyArray<{
    readonly mediaId: string;
    readonly unitId: string;
    readonly runId: string;
    readonly unitType: UnitProgressRecord['unitType'];
    readonly runtimeMinutes: number | null;
    readonly runtimeIsEstimate: boolean;
    readonly completedAt: string;
    readonly undoneAt: string | null;
  }>;
  readonly manualMedia: ReadonlyArray<{
    readonly id: string;
    readonly kind: ManualMediaRecord['kind'];
    readonly title: string;
    readonly totalUnits: number | null;
    readonly runtimeMinutes: number | null;
    readonly lastChapterLabel: string | null;
    readonly releaseStatus: MediaReleaseStatus;
  }>;
  readonly entryTags?: ReadonlyArray<{
    readonly mediaId: string;
    readonly tagName: string;
    readonly createdAt: string;
  }>;
  readonly monthlyGoals?: {
    readonly moviesTarget: number | null;
    readonly episodesTarget: number | null;
    readonly chaptersTarget: number | null;
    readonly updatedAt: string;
  } | null;
  readonly releaseReminders?: ReadonlyArray<{
    readonly mediaId: string;
    readonly enabled: boolean;
    readonly updatedAt: string;
  }>;
}

export interface GuestMergeMatch {
  readonly mediaId: string;
  readonly guestEntry: UserMediaEntry;
  readonly accountEntry: UserMediaEntry;
  readonly mergedUnits: readonly UnitProgressRecord[];
  readonly filledFields: readonly string[];
}

export interface GuestMergeConflict {
  readonly mediaId: string;
  readonly guestEntry: UserMediaEntry;
  readonly accountEntry: UserMediaEntry;
  readonly mergedUnits: readonly UnitProgressRecord[];
  readonly conflicts: readonly FieldConflict[];
}

export interface GuestMergePreview {
  readonly newEntries: readonly UserMediaEntry[];
  readonly autoMergeableMatches: readonly GuestMergeMatch[];
  readonly conflicts: readonly GuestMergeConflict[];
  readonly manualEntries: readonly UserMediaEntry[];
}

export type GuestConflictChoice = 'keepGuest' | 'keepAccount';

export interface GuestMergeResolutions {
  readonly conflictChoices: Readonly<Record<string, GuestConflictChoice>>;
  readonly includeManualMediaIds: readonly string[];
}

export { trackingStatusSchema };
