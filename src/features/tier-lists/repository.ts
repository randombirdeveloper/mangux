import type { AppError } from '@/types';
import type {
  GuestTierImportPreview,
  PublicTierBoardDto,
  TierBoardDocument,
  TierBoardKind,
  TierBoardManifestEntry,
  TierBoardRecord,
  TierConflictRecord,
  TierConflictResolutionChoice,
  TierOutboxEntry,
  TierOutboxState,
  TierOutboxSummary,
  TierPublicationPreview,
  TierReportReasonCode,
  TierScopeExportData,
  TierServerSnapshot,
} from './types';

export type TierScopeChangeSource = 'local' | 'sync';

export type TierScopeChangeListener = (scopeId: string, source: TierScopeChangeSource) => void;

export interface ListTierBoardsFilter {
  readonly kind?: TierBoardKind;
  readonly includeDeleted?: boolean;
}

export interface SaveTierBoardDraftInput {
  readonly scopeId: string;
  readonly document: TierBoardDocument;
  readonly operationId?: string;
}

export interface DeleteTierBoardInput {
  readonly scopeId: string;
  readonly boardId: string;
  readonly operationId?: string;
}

export interface ListTierOutboxOptions {
  readonly boardId?: string;
  readonly state?: TierOutboxState;
}

export type TierOutboxSuccessApply =
  | {
      readonly kind: 'save';
      readonly snapshot: TierServerSnapshot;
    }
  | {
      readonly kind: 'delete';
      readonly deletedAt: string;
    };

export interface ResolveTierConflictOptions {
  readonly newBoardId?: string;
  readonly newTitle?: string;
  readonly editedDocument?: TierBoardDocument;
  readonly operationId?: string;
}

export interface ReconcileTierManifestResult {
  readonly boardsToFetch: readonly string[];
  readonly deletedBoardIds: readonly string[];
}

export interface TierListsRepository {
  initialize(): Promise<void>;
  subscribeScope(listener: TierScopeChangeListener): () => void;
  notifyScopeChanged(scopeId: string, source?: TierScopeChangeSource): void;
  listBoards(
    scopeId: string,
    filter?: ListTierBoardsFilter,
  ): Promise<readonly TierBoardRecord[]>;
  getBoard(scopeId: string, boardId: string): Promise<TierBoardRecord | null>;
  saveBoardDraft(input: SaveTierBoardDraftInput): Promise<TierBoardRecord>;
  deleteBoard(input: DeleteTierBoardInput): Promise<void>;
  listOutbox(
    scopeId: string,
    options?: ListTierOutboxOptions,
  ): Promise<readonly TierOutboxEntry[]>;
  getOutboxSummary(scopeId: string): Promise<TierOutboxSummary>;
  markOutboxInFlight(scopeId: string, operationId: string): Promise<TierOutboxEntry | null>;
  markOutboxOperationSucceeded(
    scopeId: string,
    operationId: string,
    result: TierOutboxSuccessApply,
  ): Promise<TierBoardRecord | null>;
  markOutboxOperationRetry(
    scopeId: string,
    operationId: string,
    errorMessage: string,
    nextAttemptAt: string | null,
  ): Promise<void>;
  markOutboxOperationFailed(
    scopeId: string,
    operationId: string,
    errorMessage: string,
  ): Promise<void>;
  markBoardConflict(
    scopeId: string,
    operationId: string,
    conflict: TierConflictRecord,
  ): Promise<TierBoardRecord | null>;
  resolveConflict(
    scopeId: string,
    boardId: string,
    choice: TierConflictResolutionChoice,
    options?: ResolveTierConflictOptions,
  ): Promise<TierBoardRecord | null>;
  applyServerBoardDetail(scopeId: string, snapshot: TierServerSnapshot): Promise<TierBoardRecord>;
  applyPublicationChange(
    scopeId: string,
    boardId: string,
    snapshot: TierServerSnapshot,
  ): Promise<TierBoardRecord | null>;
  reconcileManifest(
    scopeId: string,
    manifest: readonly TierBoardManifestEntry[],
    isCompleteManifest: boolean,
  ): Promise<ReconcileTierManifestResult>;
  getGuestImportPreview(
    targetScopeId: string,
    mappedManualMediaIds?: ReadonlySet<string>,
  ): Promise<GuestTierImportPreview>;
  markGuestBoardImported(boardId: string): Promise<void>;
  exportScopeData(scopeId: string): Promise<TierScopeExportData>;
  purgeScopeData(scopeId: string): Promise<void>;
}

export interface RemoteSaveTierBoardInput {
  readonly scopeId: string;
  readonly operationId: string;
  readonly boardId: string;
  readonly expectedRevision: number;
  readonly payloadJson: string;
}

export interface RemoteDeleteTierBoardInput {
  readonly scopeId: string;
  readonly operationId: string;
  readonly boardId: string;
  readonly expectedRevision: number;
}

export interface RemotePreviewPublicationInput {
  readonly scopeId: string;
  readonly boardId: string;
}

export interface RemotePublishTierBoardInput {
  readonly scopeId: string;
  readonly operationId: string;
  readonly boardId: string;
  readonly expectedRevision: number;
  readonly previewFingerprint: string;
}

export interface RemoteUnpublishTierBoardInput {
  readonly scopeId: string;
  readonly operationId: string;
  readonly boardId: string;
  readonly expectedShareId: string;
}

export interface RemoteCloneTemplateInput {
  readonly scopeId: string;
  readonly operationId: string;
  readonly shareId: string;
  readonly copyVersion: string;
  readonly newBoardId: string;
}

export interface RemoteImportGuestBoardsInput {
  readonly scopeId: string;
  readonly operationId: string;
  readonly boards: readonly TierBoardDocument[];
  readonly manualMediaIdMap?: Readonly<Record<string, string>>;
}

export type TierRemotePinsResult =
  | {
      readonly status: 'applied';
      readonly pinnedBoardIds: readonly string[];
    }
  | TierRemoteFailure;

export type PublicTierReportResult =
  | {
      readonly status: 'submitted';
      readonly reportId: string | null;
      readonly idempotentReplay: boolean;
    }
  | {
      readonly status: 'notFound';
    }
  | {
      readonly status: 'rateLimited';
      readonly error: AppError;
      readonly retryAfterSeconds: number | null;
    }
  | {
      readonly status: 'error';
      readonly error: AppError;
    };

export type PublicTierBlockResult =
  | {
      readonly status: 'blocked';
    }
  | {
      readonly status: 'notFound';
    }
  | {
      readonly status: 'authRequired';
      readonly error: AppError;
    }
  | {
      readonly status: 'rateLimited';
      readonly error: AppError;
      readonly retryAfterSeconds: number | null;
    }
  | {
      readonly status: 'error';
      readonly error: AppError;
    };

export type TierRemoteFailure =
  | { readonly status: 'aborted' }
  | { readonly status: 'authError'; readonly error: AppError }
  | { readonly status: 'accountDeleted' }
  | {
      readonly status: 'rateLimited';
      readonly error: AppError;
      readonly retryAfterSeconds: number | null;
    }
  | { readonly status: 'retryableError'; readonly error: AppError }
  | {
      readonly status: 'rejected';
      readonly code:
        | 'INVALID_INPUT'
        | 'LIMIT_REACHED'
        | 'INELIGIBLE_MEDIA'
        | 'IDEMPOTENCY_MISMATCH'
        | 'NOT_FOUND'
        | 'PREVIEW_CHANGED';
      readonly error: AppError;
    };

export type TierRemoteManifestResult =
  | {
      readonly status: 'ok';
      readonly boards: readonly TierBoardManifestEntry[];
      readonly isComplete: boolean;
    }
  | TierRemoteFailure;

export type TierRemoteBoardResult =
  | {
      readonly status: 'ok';
      readonly board: TierServerSnapshot;
    }
  | TierRemoteFailure;

export type TierRemoteSaveResult =
  | {
      readonly status: 'applied';
      readonly board: TierServerSnapshot;
      readonly idempotentReplay: boolean;
    }
  | {
      readonly status: 'conflict';
      readonly reason: 'revisionConflict' | 'deletedOnServer';
      readonly serverRevision: number;
      readonly serverBoard: TierServerSnapshot | null;
    }
  | TierRemoteFailure;

export type TierRemoteDeleteResult =
  | {
      readonly status: 'applied';
      readonly revision: number;
      readonly deletedAt: string;
      readonly idempotentReplay: boolean;
    }
  | {
      readonly status: 'alreadyDeleted';
    }
  | {
      readonly status: 'conflict';
      readonly serverRevision: number;
      readonly serverBoard: TierServerSnapshot | null;
    }
  | TierRemoteFailure;

export type TierRemotePreviewResult =
  | {
      readonly status: 'ok';
      readonly preview: TierPublicationPreview;
    }
  | TierRemoteFailure;

export type TierRemotePublishResult =
  | {
      readonly status: 'applied';
      readonly board: TierServerSnapshot;
      readonly idempotentReplay: boolean;
    }
  | {
      readonly status: 'conflict';
      readonly code: 'REVISION_CONFLICT' | 'PREVIEW_CHANGED';
      readonly error: AppError;
    }
  | TierRemoteFailure;

export type TierRemoteUnpublishResult =
  | {
      readonly status: 'applied';
      readonly board: TierServerSnapshot;
      readonly idempotentReplay: boolean;
    }
  | {
      readonly status: 'conflict';
      readonly error: AppError;
    }
  | TierRemoteFailure;

export type TierRemoteCloneResult =
  | {
      readonly status: 'applied';
      readonly board: TierServerSnapshot;
      readonly idempotentReplay: boolean;
    }
  | TierRemoteFailure;

export type TierRemoteGuestImportResult =
  | {
      readonly status: 'applied';
      readonly importedBoards: readonly TierServerSnapshot[];
      readonly failedBoardIds: readonly string[];
      readonly idempotentReplay: boolean;
    }
  | TierRemoteFailure;

export interface TierListsRemotePort {
  getManifest(scopeId: string, signal?: AbortSignal): Promise<TierRemoteManifestResult>;
  getBoard(
    scopeId: string,
    boardId: string,
    signal?: AbortSignal,
  ): Promise<TierRemoteBoardResult>;
  saveBoard(
    input: RemoteSaveTierBoardInput,
    signal?: AbortSignal,
  ): Promise<TierRemoteSaveResult>;
  deleteBoard(
    input: RemoteDeleteTierBoardInput,
    signal?: AbortSignal,
  ): Promise<TierRemoteDeleteResult>;
  previewPublication(
    input: RemotePreviewPublicationInput,
    signal?: AbortSignal,
  ): Promise<TierRemotePreviewResult>;
  publishBoard(
    input: RemotePublishTierBoardInput,
    signal?: AbortSignal,
  ): Promise<TierRemotePublishResult>;
  unpublishBoard(
    input: RemoteUnpublishTierBoardInput,
    signal?: AbortSignal,
  ): Promise<TierRemoteUnpublishResult>;
  clonePublicTemplate(
    input: RemoteCloneTemplateInput,
    signal?: AbortSignal,
  ): Promise<TierRemoteCloneResult>;
  importGuestBoards(
    input: RemoteImportGuestBoardsInput,
    signal?: AbortSignal,
  ): Promise<TierRemoteGuestImportResult>;
  setProfileTierPins?(
    boardIds: readonly string[],
    signal?: AbortSignal,
  ): Promise<TierRemotePinsResult>;
}

export type PublicTierBoardLookupResult =
  | {
      readonly status: 'found';
      readonly board: PublicTierBoardDto;
    }
  | {
      readonly status: 'notFound';
    }
  | {
      readonly status: 'rateLimited';
      readonly error: AppError;
      readonly retryAfterSeconds: number | null;
    }
  | {
      readonly status: 'error';
      readonly error: AppError;
    };

export interface PublicTierBoardPort {
  fetchPublicBoard(
    kind: TierBoardKind,
    shareId: string,
    signal?: AbortSignal,
  ): Promise<PublicTierBoardLookupResult>;
  reportPublicBoard?(
    input: {
      readonly shareId: string;
      readonly reasonCode: TierReportReasonCode;
      readonly operationId: string;
    },
    signal?: AbortSignal,
  ): Promise<PublicTierReportResult>;
  blockAuthorByShare?(
    shareId: string,
    signal?: AbortSignal,
  ): Promise<PublicTierBlockResult>;
}
