import type { AppError, PrimaryMediaKind } from '@/types';

export const TIER_BOARD_KINDS = ['list', 'template'] as const;
export type TierBoardKind = (typeof TIER_BOARD_KINDS)[number];

export const TIER_VISIBILITIES = ['private', 'public'] as const;
export type TierVisibility = (typeof TIER_VISIBILITIES)[number];

export const TIER_COLOR_KEYS = [
  'crimson',
  'coral',
  'amber',
  'emerald',
  'sky',
  'indigo',
  'violet',
  'slate',
] as const;
export type TierColorKey = (typeof TIER_COLOR_KEYS)[number];

export const TIER_SYNC_STATUSES = ['local', 'pending', 'synced', 'conflict'] as const;
export type TierSyncStatus = (typeof TIER_SYNC_STATUSES)[number];

export const TIER_OUTBOX_OPERATION_KINDS = ['save', 'delete'] as const;
export type TierOutboxOperationKind = (typeof TIER_OUTBOX_OPERATION_KINDS)[number];

export const TIER_OUTBOX_STATES = ['pending', 'failed', 'conflict'] as const;
export type TierOutboxState = (typeof TIER_OUTBOX_STATES)[number];

export const TIER_BOARD_ERROR_CODES = [
  'INVALID_INPUT',
  'LIMIT_REACHED',
  'INELIGIBLE_MEDIA',
  'REVISION_CONFLICT',
  'PREVIEW_CHANGED',
  'AUTH_REQUIRED',
  'NOT_FOUND',
  'IDEMPOTENCY_MISMATCH',
  'UNAVAILABLE',
] as const;
export type TierBoardErrorCode = (typeof TIER_BOARD_ERROR_CODES)[number];

export const TIER_CONFLICT_RESOLUTION_CHOICES = [
  'useServer',
  'saveLocalAsNewPrivate',
  'keepEditingOnServer',
] as const;
export type TierConflictResolutionChoice = (typeof TIER_CONFLICT_RESOLUTION_CHOICES)[number];

export const TIER_REPORT_REASON_CODES = [
  'spam',
  'harassment',
  'hate',
  'nsfw',
  'impersonation',
  'copyright',
  'other',
] as const;
export type TierReportReasonCode = (typeof TIER_REPORT_REASON_CODES)[number];

export const TIER_BOARD_TITLE_MIN_LENGTH = 1;
export const TIER_BOARD_TITLE_MAX_LENGTH = 80;
export const TIER_BOARD_DESCRIPTION_MAX_LENGTH = 500;
export const TIER_ROW_LABEL_MIN_LENGTH = 1;
export const TIER_ROW_LABEL_MAX_LENGTH = 24;
export const TIER_BOARD_MIN_TIERS = 1;
export const TIER_BOARD_MAX_TIERS = 20;
export const TIER_BOARD_MAX_ITEMS = 150;
export const MAX_ACTIVE_TIER_LISTS = 50;
export const MAX_ACTIVE_TIER_TEMPLATES = 20;
export const MAX_TIER_MANIFEST_ENTRIES = 70;
export const MAX_TIER_PAYLOAD_BYTES = 65_536;

export const DEFAULT_TIER_DEFINITIONS: ReadonlyArray<{
  readonly label: string;
  readonly colorKey: TierColorKey;
}> = [
  { label: 'S', colorKey: 'crimson' },
  { label: 'A', colorKey: 'coral' },
  { label: 'B', colorKey: 'amber' },
  { label: 'C', colorKey: 'emerald' },
  { label: 'D', colorKey: 'sky' },
];

export interface TierRow {
  readonly id: string;
  readonly label: string;
  readonly colorKey: TierColorKey;
  readonly position: number;
}

export interface TierItem {
  readonly id: string;
  readonly mediaId: string | null;
  readonly tierId: string | null;
  readonly position: number;
}

export interface TierBoardDocument {
  readonly id: string;
  readonly kind: TierBoardKind;
  readonly title: string;
  readonly description: string;
  readonly tiers: readonly TierRow[];
  readonly items: readonly TierItem[];
  readonly draftRevision: number;
  readonly updatedAt: string;
}

export interface TierPublicationSummary {
  readonly shareId: string;
  readonly version: number;
  readonly draftRevision: number;
  readonly publishedAt: string;
}

export interface TierServerSnapshot {
  readonly document: TierBoardDocument;
  readonly revision: number;
  readonly visibility: TierVisibility;
  readonly publication: TierPublicationSummary | null;
}

export interface TierConflictRecord {
  readonly boardId: string;
  readonly reason: 'revisionConflict' | 'deletedOnServer';
  readonly serverRevision: number;
  readonly serverSnapshot: TierServerSnapshot | null;
  readonly localDraft: TierBoardDocument | null;
  readonly operationId: string;
  readonly detectedAt: string;
}

export interface TierBoardRecord {
  readonly scopeId: string;
  readonly boardId: string;
  readonly document: TierBoardDocument | null;
  readonly serverSnapshot: TierServerSnapshot | null;
  readonly conflict: TierConflictRecord | null;
  readonly serverRevision: number;
  readonly localRevision: number;
  readonly visibility: TierVisibility;
  readonly publication: TierPublicationSummary | null;
  readonly hasUnpublishedChanges: boolean;
  readonly isDeleted: boolean;
  readonly deletedAt: string | null;
  readonly updatedAt: string;
  readonly syncStatus: TierSyncStatus;
}

export interface TierBoardManifestEntry {
  readonly boardId: string;
  readonly kind: TierBoardKind;
  readonly revision: number;
  readonly draftRevision: number;
  readonly visibility: TierVisibility;
  readonly publication: TierPublicationSummary | null;
  readonly updatedAt: string;
}

export interface TierOutboxEntry {
  readonly scopeId: string;
  readonly operationId: string;
  readonly boardId: string;
  readonly sequence: number;
  readonly operationKind: TierOutboxOperationKind;
  readonly expectedRevision: number;
  readonly payloadJson: string;
  readonly state: TierOutboxState;
  readonly attemptCount: number;
  readonly nextAttemptAt: string | null;
  readonly firstSentAt: string | null;
  readonly lastError: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface TierOutboxSummary {
  readonly pendingCount: number;
  readonly failedCount: number;
  readonly conflictCount: number;
}

export interface TierBoardError {
  readonly code: TierBoardErrorCode;
  readonly messageKey: string;
  readonly field: string | null;
  readonly retryable: boolean;
  readonly serverRevision?: number | undefined;
  readonly retryAfterSeconds?: number | null | undefined;
}

export class TierDomainError extends Error {
  readonly code: TierBoardErrorCode;
  readonly appError: AppError;
  readonly field: string | null;
  readonly serverRevision: number | undefined;

  constructor(details: TierBoardError, appError: AppError) {
    super(details.messageKey);
    this.name = 'TierDomainError';
    this.code = details.code;
    this.appError = appError;
    this.field = details.field;
    this.serverRevision = details.serverRevision;
  }
}

export interface PublicTierCardDto {
  readonly mediaId: string;
  readonly kind: PrimaryMediaKind;
  readonly title: string;
  readonly posterUrl: string | null;
  readonly releaseYear: number | null;
  readonly position: number;
  readonly attribution: string | null;
}

export interface PublicTierRowDto {
  readonly position: number;
  readonly label: string;
  readonly colorKey: TierColorKey;
  readonly items: readonly PublicTierCardDto[];
}

export interface PublicTierBoardDto {
  readonly schemaVersion: 1;
  readonly shareId: string;
  readonly kind: TierBoardKind;
  readonly version: number;
  readonly title: string;
  readonly description: string;
  readonly tiers: readonly PublicTierRowDto[];
  readonly poolItems: readonly PublicTierCardDto[];
  readonly copyVersion: string | null;
  readonly attributions: readonly string[];
  readonly publishedAt: string;
}

export type TierPublicationWarningCode =
  | 'unrankedItemsExcluded'
  | 'ineligibleMediaExcluded'
  | 'privateMediaExcluded'
  | 'noEligibleRankedItems'
  | 'emptyPoolAllowed';

export interface TierPublicationPreview {
  readonly schemaVersion: 1;
  readonly boardId: string;
  readonly kind: TierBoardKind;
  readonly boardRevision: number;
  readonly draftRevision: number;
  readonly previewFingerprint: string;
  readonly title: string;
  readonly description: string;
  readonly tiers: readonly PublicTierRowDto[];
  readonly poolItems: readonly PublicTierCardDto[];
  readonly warnings: readonly TierPublicationWarningCode[];
  readonly excludedUnrankedCount: number;
  readonly excludedIneligibleCount: number;
  readonly canPublish: boolean;
}

export interface GuestTierBoardImportCandidate {
  readonly boardId: string;
  readonly kind: TierBoardKind;
  readonly title: string;
  readonly tierCount: number;
  readonly itemCount: number;
  readonly missingManualMediaIds: readonly string[];
  readonly eligibleForImport: boolean;
}

export interface GuestTierImportPreview {
  readonly targetScopeId: string;
  readonly candidates: readonly GuestTierBoardImportCandidate[];
  readonly importableBoardIds: readonly string[];
  readonly blockedBoardIds: readonly string[];
}

export interface TierUndoSnapshot {
  readonly expectedDraftRevision: number;
  readonly previousDocument: TierBoardDocument;
}

export interface TierScopeExportData {
  readonly exportedAt: string;
  readonly scopeId: string;
  readonly boards: ReadonlyArray<{
    readonly boardId: string;
    readonly kind: TierBoardKind;
    readonly title: string;
    readonly description: string;
    readonly visibility: TierVisibility;
    readonly syncStatus: TierSyncStatus;
    readonly localRevision: number;
    readonly serverRevision: number;
    readonly hasPendingEdits: boolean;
    readonly tiers: readonly TierRow[];
    readonly items: readonly TierItem[];
    readonly publication: TierPublicationSummary | null;
    readonly updatedAt: string;
  }>;
}
