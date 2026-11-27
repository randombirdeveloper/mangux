import { z } from 'zod';
import { appConfig } from '@/lib/config';
import { reportError } from '@/lib/observability';
import { getSupabaseClient, type TypedSupabaseClient } from '@/lib/supabase';
import { createAppError, primaryMediaKindSchema } from '@/types';
import type {
  PublicTierBlockResult,
  PublicTierBoardLookupResult,
  PublicTierBoardPort,
  PublicTierReportResult,
  RemoteCloneTemplateInput,
  RemoteDeleteTierBoardInput,
  RemoteImportGuestBoardsInput,
  RemotePreviewPublicationInput,
  RemotePublishTierBoardInput,
  RemoteSaveTierBoardInput,
  RemoteUnpublishTierBoardInput,
  TierListsRemotePort,
  TierRemoteBoardResult,
  TierRemoteCloneResult,
  TierRemoteDeleteResult,
  TierRemoteFailure,
  TierRemoteGuestImportResult,
  TierRemoteManifestResult,
  TierRemotePinsResult,
  TierRemotePreviewResult,
  TierRemotePublishResult,
  TierRemoteSaveResult,
  TierRemoteUnpublishResult,
} from './repository';
import {
  publicTierBoardDtoSchema,
  tierBoardKindSchema,
  tierBoardManifestEntrySchema,
  tierColorKeySchema,
  tierItemSchema,
  tierPublicationPreviewSchema,
  tierPublicationSummarySchema,
  tierRowSchema,
  tierSaveOutboxPayloadSchema,
  tierServerSnapshotSchema,
} from './schemas';
import type {
  PublicTierBoardDto,
  PublicTierCardDto,
  PublicTierRowDto,
  TierBoardKind,
  TierBoardManifestEntry,
  TierPublicationPreview,
  TierPublicationWarningCode,
  TierReportReasonCode,
  TierServerSnapshot,
} from './types';

const DEFAULT_HTTP_TIMEOUT_MS = 15_000;

export interface SupabaseTierRpcResponse {
  readonly data: unknown;
  readonly error: unknown;
}

export interface SupabaseTierRpcQuery extends PromiseLike<SupabaseTierRpcResponse> {
  abortSignal?: (signal: AbortSignal) => PromiseLike<SupabaseTierRpcResponse>;
}

export interface SupabaseTierListRpcClient {
  rpc(
    fn: string,
    params?: Record<string, unknown>,
  ): SupabaseTierRpcQuery | PromiseLike<SupabaseTierRpcResponse>;
}

const rpcErrorShapeSchema = z.object({
  message: z.string().optional(),
  code: z.string().optional(),
  details: z.string().nullable().optional(),
  hint: z.string().nullable().optional(),
  status: z.number().optional(),
  name: z.string().optional(),
  retryAfterSeconds: z.number().int().nonnegative().nullable().optional(),
});

const sqlManifestEntrySchema = z.object({
  boardId: z.string().min(1),
  kind: tierBoardKindSchema,
  revision: z.number().int().nonnegative(),
  draftRevision: z.number().int().nonnegative(),
  publication: tierPublicationSummarySchema.nullable(),
  updatedAt: z.string().min(1),
});

const manifestResponseSchema = z.object({
  schemaVersion: z.literal(1),
  boards: z.array(z.union([tierBoardManifestEntrySchema, sqlManifestEntrySchema])),
  isComplete: z.boolean().default(true),
});

const sqlOwnerBoardSchema = z.object({
  boardId: z.string().min(1),
  kind: tierBoardKindSchema,
  title: z.string().min(1),
  description: z.string(),
  revision: z.number().int().nonnegative(),
  draftRevision: z.number().int().positive(),
  updatedAt: z.string().min(1),
  tiers: z.array(tierRowSchema),
  items: z.array(tierItemSchema),
  publication: tierPublicationSummarySchema.nullable(),
});

const serverBoardUnionSchema = z.union([tierServerSnapshotSchema, sqlOwnerBoardSchema]);

function normalizeServerSnapshot(
  raw: z.infer<typeof serverBoardUnionSchema>,
): TierServerSnapshot {
  if ('document' in raw) {
    return raw;
  }
  return {
    document: {
      id: raw.boardId,
      kind: raw.kind,
      title: raw.title,
      description: raw.description,
      tiers: raw.tiers,
      items: raw.items,
      draftRevision: raw.draftRevision,
      updatedAt: raw.updatedAt,
    },
    revision: raw.revision,
    visibility: raw.publication !== null ? 'public' : 'private',
    publication: raw.publication,
  };
}

const getBoardResponseSchema = z.object({
  schemaVersion: z.literal(1),
  board: serverBoardUnionSchema,
});

const saveBoardResponseSchema = z.discriminatedUnion('status', [
  z.object({
    schemaVersion: z.literal(1),
    status: z.literal('applied'),
    board: serverBoardUnionSchema,
    idempotentReplay: z.boolean().default(false),
  }),
  z.object({
    schemaVersion: z.literal(1),
    status: z.literal('conflict'),
    reason: z.enum(['revisionConflict', 'deletedOnServer']).default('revisionConflict'),
    serverRevision: z.number().int().nonnegative(),
    serverBoard: serverBoardUnionSchema.nullable().optional(),
    board: serverBoardUnionSchema.nullable().optional(),
  }),
]);

const deleteBoardResponseSchema = z.discriminatedUnion('status', [
  z.object({
    schemaVersion: z.literal(1),
    status: z.literal('applied'),
    revision: z.number().int().nonnegative().optional(),
    appliedRevision: z.number().int().nonnegative().optional(),
    deletedAt: z.string().min(1).optional(),
    idempotentReplay: z.boolean().default(false),
  }),
  z.object({
    schemaVersion: z.literal(1),
    status: z.literal('alreadyDeleted'),
  }),
  z.object({
    schemaVersion: z.literal(1),
    status: z.literal('conflict'),
    serverRevision: z.number().int().nonnegative(),
    serverBoard: serverBoardUnionSchema.nullable().optional(),
  }),
]);

const edgeTierRowSchema = z.object({
  position: z.number().int().nonnegative(),
  label: z.string().min(1),
  colorKey: tierColorKeySchema,
});

const edgeListCardSchema = z.object({
  mediaId: z.string().min(1),
  title: z.string().min(1),
  kind: primaryMediaKindSchema,
  posterUrl: z.string().url().nullable().optional(),
  releaseYear: z.number().int().nullable().optional(),
  tierPosition: z.number().int().nonnegative(),
  position: z.number().int().nonnegative(),
  attribution: z.string().nullable().optional(),
});

const edgePoolCardSchema = z.object({
  mediaId: z.string().min(1),
  title: z.string().min(1),
  kind: primaryMediaKindSchema,
  posterUrl: z.string().url().nullable().optional(),
  releaseYear: z.number().int().nullable().optional(),
  position: z.number().int().nonnegative(),
  attribution: z.string().nullable().optional(),
});

const sqlPreviewResponseSchema = z.object({
  schemaVersion: z.literal(1),
  boardId: z.string().min(1),
  kind: tierBoardKindSchema,
  revision: z.number().int().nonnegative(),
  draftRevision: z.number().int().nonnegative(),
  previewFingerprint: z.string().min(1),
  eligibleItemCount: z.number().int().nonnegative(),
  excludedManualCount: z.number().int().nonnegative(),
  excludedUnrankedCount: z.number().int().nonnegative(),
  excludedPolicyCount: z.number().int().nonnegative(),
  canPublish: z.boolean(),
  snapshot: z.object({
    title: z.string().min(1),
    description: z.string().default(''),
    tiers: z.array(edgeTierRowSchema),
    items: z.array(edgeListCardSchema).optional(),
    poolItems: z.array(edgePoolCardSchema).optional(),
    attributions: z.array(z.string()).optional(),
  }),
  attributions: z.array(z.string()).optional(),
});

function buildGroupedPublicTiers(
  rawTiers: ReadonlyArray<z.infer<typeof edgeTierRowSchema>>,
  rawListItems: ReadonlyArray<z.infer<typeof edgeListCardSchema>>,
): PublicTierRowDto[] {
  const sortedTiers = [...rawTiers].sort((left, right) => left.position - right.position);
  const grouped = new Map<number, PublicTierCardDto[]>();

  for (const item of rawListItems) {
    const bucket = grouped.get(item.tierPosition) ?? [];
    bucket.push({
      mediaId: item.mediaId,
      kind: item.kind,
      title: item.title,
      posterUrl: item.posterUrl ?? null,
      releaseYear: item.releaseYear ?? null,
      position: item.position,
      attribution: item.attribution ?? null,
    });
    grouped.set(item.tierPosition, bucket);
  }

  return sortedTiers.map((tier, index) => ({
    position: index,
    label: tier.label,
    colorKey: tier.colorKey,
    items: [...(grouped.get(tier.position) ?? [])].sort((a, b) => a.position - b.position),
  }));
}

function normalizeSqlPreview(
  raw: z.infer<typeof sqlPreviewResponseSchema>,
): TierPublicationPreview {
  const warnings: TierPublicationWarningCode[] = [];
  if (raw.excludedUnrankedCount > 0) {
    warnings.push('unrankedItemsExcluded');
  }
  if (raw.excludedManualCount > 0) {
    warnings.push('privateMediaExcluded');
  }
  if (raw.excludedPolicyCount > 0) {
    warnings.push('ineligibleMediaExcluded');
  }
  if (raw.kind === 'list' && raw.eligibleItemCount === 0) {
    warnings.push('noEligibleRankedItems');
  }
  if (raw.kind === 'template' && raw.eligibleItemCount === 0) {
    warnings.push('emptyPoolAllowed');
  }

  const tiers = buildGroupedPublicTiers(raw.snapshot.tiers, raw.snapshot.items ?? []);
  const poolItems: PublicTierCardDto[] = [...(raw.snapshot.poolItems ?? [])]
    .sort((a, b) => a.position - b.position)
    .map((item) => ({
      mediaId: item.mediaId,
      kind: item.kind,
      title: item.title,
      posterUrl: item.posterUrl ?? null,
      releaseYear: item.releaseYear ?? null,
      position: item.position,
      attribution: item.attribution ?? null,
    }));

  return {
    schemaVersion: 1,
    boardId: raw.boardId,
    kind: raw.kind,
    boardRevision: raw.revision,
    draftRevision: raw.draftRevision,
    previewFingerprint: raw.previewFingerprint,
    title: raw.snapshot.title,
    description: raw.snapshot.description,
    tiers,
    poolItems,
    warnings,
    excludedUnrankedCount: raw.excludedUnrankedCount,
    excludedIneligibleCount: raw.excludedManualCount + raw.excludedPolicyCount,
    canPublish: raw.canPublish,
  };
}

const publishBoardResponseSchema = z.discriminatedUnion('status', [
  z.object({
    schemaVersion: z.literal(1),
    status: z.literal('applied'),
    board: serverBoardUnionSchema.optional(),
    appliedRevision: z.number().int().nonnegative().optional(),
    boardId: z.string().min(1).optional(),
    publication: tierPublicationSummarySchema.nullable().optional(),
    idempotentReplay: z.boolean().default(false),
  }),
  z.object({
    schemaVersion: z.literal(1),
    status: z.literal('conflict'),
    code: z.enum(['REVISION_CONFLICT', 'PREVIEW_CHANGED']),
  }),
]);

const unpublishBoardResponseSchema = z.discriminatedUnion('status', [
  z.object({
    schemaVersion: z.literal(1),
    status: z.literal('applied'),
    board: serverBoardUnionSchema.optional(),
    appliedRevision: z.number().int().nonnegative().optional(),
    boardId: z.string().min(1).optional(),
    idempotentReplay: z.boolean().default(false),
  }),
  z.object({
    schemaVersion: z.literal(1),
    status: z.literal('conflict'),
  }),
]);

const cloneTemplateResponseSchema = z.object({
  schemaVersion: z.literal(1),
  status: z.literal('applied'),
  board: serverBoardUnionSchema,
  idempotentReplay: z.boolean().default(false),
});

const importGuestBoardsResponseSchema = z.union([
  z.object({
    schemaVersion: z.literal(1),
    importedBoards: z.array(serverBoardUnionSchema),
    failedBoardIds: z.array(z.string()).default([]),
    idempotentReplay: z.boolean().default(false),
  }),
  z.object({
    schemaVersion: z.literal(1),
    status: z.literal('applied'),
    importedBoardIds: z.array(z.string()),
    skippedBoards: z
      .array(
        z.object({
          boardId: z.string(),
          reason: z.string(),
        }),
      )
      .default([]),
    idempotentReplay: z.boolean().default(false),
  }),
]);

const setPinsResponseSchema = z.object({
  schemaVersion: z.literal(1),
  pinnedBoardIds: z.array(z.string()),
});

const edgePublicBoardSchema = z.union([
  publicTierBoardDtoSchema,
  z.object({
    schemaVersion: z.literal(1),
    shareId: z.string().min(1),
    kind: z.literal('list'),
    version: z.number().int().positive(),
    title: z.string().min(1),
    description: z.string().default(''),
    tiers: z.array(edgeTierRowSchema).min(1),
    items: z.array(edgeListCardSchema).default([]),
    attributions: z.array(z.string()).default([]),
    publishedAt: z.string().min(1),
  }),
  z.object({
    schemaVersion: z.literal(1),
    shareId: z.string().min(1),
    kind: z.literal('template'),
    version: z.number().int().positive(),
    copyVersion: z.string().min(1),
    title: z.string().min(1),
    description: z.string().default(''),
    tiers: z.array(edgeTierRowSchema).min(1),
    poolItems: z.array(edgePoolCardSchema).default([]),
    attributions: z.array(z.string()).default([]),
    publishedAt: z.string().min(1),
  }),
]);

function normalizePublicTierBoardDto(
  raw: z.infer<typeof edgePublicBoardSchema>,
): PublicTierBoardDto {
  if ('poolItems' in raw && 'copyVersion' in raw && raw.kind === 'template') {
    const firstTier = raw.tiers[0];
    if (firstTier !== undefined && 'items' in firstTier) {
      return publicTierBoardDtoSchema.parse(raw);
    }
    return {
      schemaVersion: 1,
      shareId: raw.shareId,
      kind: 'template',
      version: raw.version,
      title: raw.title,
      description: raw.description,
      tiers: [...raw.tiers]
        .sort((a, b) => a.position - b.position)
        .map((tier, index) => ({
          position: index,
          label: tier.label,
          colorKey: tier.colorKey,
          items: [],
        })),
      poolItems: [...raw.poolItems]
        .sort((a, b) => a.position - b.position)
        .map((item) => ({
          mediaId: item.mediaId,
          kind: item.kind,
          title: item.title,
          posterUrl: item.posterUrl ?? null,
          releaseYear: item.releaseYear ?? null,
          position: item.position,
          attribution: item.attribution ?? null,
        })),
      copyVersion: raw.copyVersion,
      attributions: raw.attributions,
      publishedAt: raw.publishedAt,
    };
  }

  if ('items' in raw && raw.kind === 'list') {
    return {
      schemaVersion: 1,
      shareId: raw.shareId,
      kind: 'list',
      version: raw.version,
      title: raw.title,
      description: raw.description,
      tiers: buildGroupedPublicTiers(raw.tiers, raw.items),
      poolItems: [],
      copyVersion: null,
      attributions: raw.attributions,
      publishedAt: raw.publishedAt,
    };
  }

  return publicTierBoardDtoSchema.parse(raw);
}

export function parseRetryAfterSeconds(headerValue: string | null): number | null {
  if (headerValue === null) {
    return null;
  }
  const trimmed = headerValue.trim();
  if (/^\d+$/.test(trimmed)) {
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  }
  const targetMs = Date.parse(trimmed);
  if (Number.isNaN(targetMs)) {
    return null;
  }
  return Math.max(0, Math.ceil((targetMs - Date.now()) / 1000));
}

function isSignalAborted(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true;
}

function runRpcWithSignal(
  query: SupabaseTierRpcQuery | PromiseLike<SupabaseTierRpcResponse>,
  signal: AbortSignal | undefined,
): PromiseLike<SupabaseTierRpcResponse> {
  if (signal !== undefined && 'abortSignal' in query && typeof query.abortSignal === 'function') {
    return query.abortSignal(signal);
  }
  return query;
}

function classifyTierRpcError(error: unknown, defaultRevision = 0): TierRemoteFailure {
  const parsed = rpcErrorShapeSchema.safeParse(error);
  const message =
    parsed.success && parsed.data.message !== undefined
      ? parsed.data.message
      : error instanceof Error
        ? error.message
        : typeof error === 'string'
          ? error
          : '';
  const code = parsed.success ? (parsed.data.code ?? '') : '';
  const details = parsed.success ? (parsed.data.details ?? '') : '';
  const status = parsed.success ? parsed.data.status : undefined;
  const name =
    parsed.success && parsed.data.name !== undefined
      ? parsed.data.name
      : error instanceof Error
        ? error.name
        : '';
  const retryAfterSeconds = parsed.success ? (parsed.data.retryAfterSeconds ?? null) : null;
  const haystack = `${message} ${code} ${details}`.toUpperCase();

  if (name === 'AbortError' || haystack.includes('ABORTERROR')) {
    return { status: 'aborted' };
  }

  if (haystack.includes('ACCOUNT_DELETED')) {
    return { status: 'accountDeleted' };
  }

  if (
    status === 401 ||
    code === 'PGRST301' ||
    haystack.includes('AUTH_REQUIRED') ||
    haystack.includes('UNAUTHORIZED') ||
    haystack.includes('JWT EXPIRED') ||
    haystack.includes('NOT AUTHENTICATED')
  ) {
    return {
      status: 'authError',
      error: createAppError({
        kind: 'reauthRequired',
        messageKey: 'errors:reauthRequired',
        retryable: false,
      }),
    };
  }

  if (status === 429 || haystack.includes('RATE_LIMITED')) {
    return {
      status: 'rateLimited',
      error: createAppError({
        kind: 'rateLimited',
        messageKey: 'errors:rateLimited',
        retryAfterSeconds,
        retryable: true,
      }),
      retryAfterSeconds,
    };
  }

  if (haystack.includes('IDEMPOTENCY_MISMATCH')) {
    return {
      status: 'rejected',
      code: 'IDEMPOTENCY_MISMATCH',
      error: createAppError({
        kind: 'conflict',
        messageKey: 'tierLists:errors.idempotencyMismatch',
        field: 'operationId',
        serverRevision: defaultRevision,
        retryable: false,
      }),
    };
  }

  if (haystack.includes('LIMIT_REACHED')) {
    return {
      status: 'rejected',
      code: 'LIMIT_REACHED',
      error: createAppError({
        kind: 'validation',
        messageKey: 'tierLists:errors.limitReached',
        field: 'board',
        retryable: false,
      }),
    };
  }

  if (haystack.includes('INELIGIBLE_MEDIA')) {
    return {
      status: 'rejected',
      code: 'INELIGIBLE_MEDIA',
      error: createAppError({
        kind: 'validation',
        messageKey: 'tierLists:errors.ineligibleMedia',
        field: 'items',
        retryable: false,
      }),
    };
  }

  if (haystack.includes('PREVIEW_CHANGED')) {
    return {
      status: 'rejected',
      code: 'PREVIEW_CHANGED',
      error: createAppError({
        kind: 'conflict',
        messageKey: 'tierLists:errors.previewChanged',
        field: 'previewFingerprint',
        serverRevision: defaultRevision,
        retryable: false,
      }),
    };
  }

  if (haystack.includes('NOT_FOUND') || status === 404) {
    return {
      status: 'rejected',
      code: 'NOT_FOUND',
      error: createAppError({
        kind: 'notFound',
        messageKey: 'tierLists:errors.boardNotFound',
        retryable: false,
      }),
    };
  }

  if (haystack.includes('INVALID_INPUT') || status === 400 || status === 422) {
    return {
      status: 'rejected',
      code: 'INVALID_INPUT',
      error: createAppError({
        kind: 'validation',
        messageKey: 'tierLists:errors.invalidInput',
        field: null,
        retryable: false,
      }),
    };
  }

  if (name === 'TimeoutError' || haystack.includes('TIMEOUT')) {
    return {
      status: 'retryableError',
      error: createAppError({
        kind: 'timeout',
        messageKey: 'errors:timeout',
        retryable: true,
      }),
    };
  }

  return {
    status: 'retryableError',
    error: createAppError({
      kind: 'network',
      messageKey: 'errors:network',
      retryable: true,
    }),
  };
}

function makeInvalidPayloadFailure(context: string, detail: unknown): TierRemoteFailure {
  reportError(context, detail);
  return {
    status: 'retryableError',
    error: createAppError({
      kind: 'network',
      messageKey: 'errors:network',
      retryable: true,
    }),
  };
}

export class SupabaseTierListAdapter implements TierListsRemotePort {
  private readonly client: SupabaseTierListRpcClient;

  constructor(client: SupabaseTierListRpcClient) {
    this.client = client;
  }

  private async invokeRpc(
    fn: string,
    params: Record<string, unknown>,
    signal?: AbortSignal,
    defaultRevision = 0,
  ): Promise<{ readonly ok: true; readonly data: unknown } | { readonly ok: false; readonly failure: TierRemoteFailure }> {
    if (isSignalAborted(signal)) {
      return { ok: false, failure: { status: 'aborted' } };
    }

    let response: SupabaseTierRpcResponse;
    try {
      response = await runRpcWithSignal(this.client.rpc(fn, params), signal);
    } catch (caught) {
      if (isSignalAborted(signal)) {
        return { ok: false, failure: { status: 'aborted' } };
      }
      return { ok: false, failure: classifyTierRpcError(caught, defaultRevision) };
    }

    if (isSignalAborted(signal)) {
      return { ok: false, failure: { status: 'aborted' } };
    }

    if (response.error !== null && response.error !== undefined) {
      return { ok: false, failure: classifyTierRpcError(response.error, defaultRevision) };
    }

    return { ok: true, data: response.data };
  }

  async getManifest(
    _scopeId: string,
    signal?: AbortSignal,
  ): Promise<TierRemoteManifestResult> {
    const rpc = await this.invokeRpc('get_tier_board_manifest', {}, signal);
    if (!rpc.ok) {
      return rpc.failure;
    }

    const parsed = manifestResponseSchema.safeParse(rpc.data);
    if (!parsed.success) {
      return makeInvalidPayloadFailure('tier-lists.invalidManifest', parsed.error);
    }

    const boards: TierBoardManifestEntry[] = parsed.data.boards.map((entry) => {
      if ('visibility' in entry) {
        return entry;
      }
      return {
        boardId: entry.boardId,
        kind: entry.kind,
        revision: entry.revision,
        draftRevision: entry.draftRevision,
        visibility: entry.publication !== null ? 'public' : 'private',
        publication: entry.publication,
        updatedAt: entry.updatedAt,
      };
    });

    return {
      status: 'ok',
      boards,
      isComplete: parsed.data.isComplete,
    };
  }

  async getBoard(
    _scopeId: string,
    boardId: string,
    signal?: AbortSignal,
  ): Promise<TierRemoteBoardResult> {
    const rpc = await this.invokeRpc('get_tier_board', { p_board_id: boardId }, signal);
    if (!rpc.ok) {
      return rpc.failure;
    }

    const parsed = getBoardResponseSchema.safeParse(rpc.data);
    if (!parsed.success) {
      return makeInvalidPayloadFailure('tier-lists.invalidBoardDetail', parsed.error);
    }
    return {
      status: 'ok',
      board: normalizeServerSnapshot(parsed.data.board),
    };
  }

  async saveBoard(
    input: RemoteSaveTierBoardInput,
    signal?: AbortSignal,
  ): Promise<TierRemoteSaveResult> {
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(input.payloadJson);
    } catch {
      return {
        status: 'rejected',
        code: 'INVALID_INPUT',
        error: createAppError({
          kind: 'validation',
          messageKey: 'tierLists:errors.invalidInput',
          field: 'payloadJson',
          retryable: false,
        }),
      };
    }

    const parsedPayload = tierSaveOutboxPayloadSchema.safeParse(parsedJson);
    if (!parsedPayload.success) {
      return {
        status: 'rejected',
        code: 'INVALID_INPUT',
        error: createAppError({
          kind: 'validation',
          messageKey: 'tierLists:errors.invalidInput',
          field: 'payloadJson',
          retryable: false,
        }),
      };
    }

    const sanitizedItems = parsedPayload.data.items.map((item) => ({
      id: item.id,
      mediaId: item.mediaId,
      tierId: item.tierId,
      position: item.position,
    }));

    const rpc = await this.invokeRpc(
      'save_tier_board',
      {
        p_payload: {
          schemaVersion: 1,
          operationId: input.operationId,
          boardId: input.boardId,
          expectedRevision: input.expectedRevision,
          kind: parsedPayload.data.kind,
          title: parsedPayload.data.title,
          description: parsedPayload.data.description,
          tiers: parsedPayload.data.tiers,
          items: sanitizedItems,
          draftRevision: parsedPayload.data.draftRevision,
        },
      },
      signal,
      input.expectedRevision,
    );

    if (!rpc.ok) {
      return rpc.failure;
    }

    const parsedResponse = saveBoardResponseSchema.safeParse(rpc.data);
    if (!parsedResponse.success) {
      return makeInvalidPayloadFailure('tier-lists.invalidSaveResponse', parsedResponse.error);
    }

    if (parsedResponse.data.status === 'applied') {
      return {
        status: 'applied',
        board: normalizeServerSnapshot(parsedResponse.data.board),
        idempotentReplay: parsedResponse.data.idempotentReplay,
      };
    }

    const rawConflictBoard = parsedResponse.data.serverBoard ?? parsedResponse.data.board ?? null;
    return {
      status: 'conflict',
      reason: parsedResponse.data.reason,
      serverRevision: parsedResponse.data.serverRevision,
      serverBoard: rawConflictBoard !== null ? normalizeServerSnapshot(rawConflictBoard) : null,
    };
  }

  async deleteBoard(
    input: RemoteDeleteTierBoardInput,
    signal?: AbortSignal,
  ): Promise<TierRemoteDeleteResult> {
    const rpc = await this.invokeRpc(
      'delete_tier_board',
      {
        p_payload: {
          schemaVersion: 1,
          operationId: input.operationId,
          boardId: input.boardId,
          expectedRevision: input.expectedRevision,
        },
      },
      signal,
      input.expectedRevision,
    );

    if (!rpc.ok) {
      if (rpc.failure.status === 'rejected' && rpc.failure.code === 'NOT_FOUND') {
        return { status: 'alreadyDeleted' };
      }
      return rpc.failure;
    }

    const parsed = deleteBoardResponseSchema.safeParse(rpc.data);
    if (!parsed.success) {
      return makeInvalidPayloadFailure('tier-lists.invalidDeleteResponse', parsed.error);
    }
    if (parsed.data.status === 'applied') {
      return {
        status: 'applied',
        revision: parsed.data.revision ?? parsed.data.appliedRevision ?? input.expectedRevision + 1,
        deletedAt: parsed.data.deletedAt ?? new Date().toISOString(),
        idempotentReplay: parsed.data.idempotentReplay,
      };
    }
    if (parsed.data.status === 'alreadyDeleted') {
      return { status: 'alreadyDeleted' };
    }
    return {
      status: 'conflict',
      serverRevision: parsed.data.serverRevision,
      serverBoard:
        parsed.data.serverBoard !== undefined && parsed.data.serverBoard !== null
          ? normalizeServerSnapshot(parsed.data.serverBoard)
          : null,
    };
  }

  async previewPublication(
    input: RemotePreviewPublicationInput,
    signal?: AbortSignal,
  ): Promise<TierRemotePreviewResult> {
    const rpc = await this.invokeRpc(
      'preview_tier_publication',
      {
        p_board_id: input.boardId,
        p_locale: 'tr',
      },
      signal,
    );

    if (!rpc.ok) {
      return rpc.failure;
    }

    const directParsed = tierPublicationPreviewSchema.safeParse(rpc.data);
    if (directParsed.success) {
      return {
        status: 'ok',
        preview: directParsed.data,
      };
    }

    const sqlParsed = sqlPreviewResponseSchema.safeParse(rpc.data);
    if (!sqlParsed.success) {
      return makeInvalidPayloadFailure('tier-lists.invalidPreviewResponse', sqlParsed.error);
    }

    return {
      status: 'ok',
      preview: normalizeSqlPreview(sqlParsed.data),
    };
  }

  async publishBoard(
    input: RemotePublishTierBoardInput,
    signal?: AbortSignal,
  ): Promise<TierRemotePublishResult> {
    const rpc = await this.invokeRpc(
      'publish_tier_board',
      {
        p_payload: {
          schemaVersion: 1,
          operationId: input.operationId,
          boardId: input.boardId,
          expectedRevision: input.expectedRevision,
          previewFingerprint: input.previewFingerprint,
          acceptedTerms: true,
          locale: 'tr',
        },
      },
      signal,
      input.expectedRevision,
    );

    if (!rpc.ok) {
      return rpc.failure;
    }

    const parsed = publishBoardResponseSchema.safeParse(rpc.data);
    if (!parsed.success) {
      return makeInvalidPayloadFailure('tier-lists.invalidPublishResponse', parsed.error);
    }

    if (parsed.data.status === 'applied') {
      if (parsed.data.board !== undefined) {
        return {
          status: 'applied',
          board: normalizeServerSnapshot(parsed.data.board),
          idempotentReplay: parsed.data.idempotentReplay,
        };
      }
      const fetched = await this.getBoard(input.scopeId, input.boardId, signal);
      if (fetched.status !== 'ok') {
        return fetched;
      }
      return {
        status: 'applied',
        board: fetched.board,
        idempotentReplay: parsed.data.idempotentReplay,
      };
    }

    return {
      status: 'conflict',
      code: parsed.data.code,
      error: createAppError({
        kind: 'conflict',
        messageKey:
          parsed.data.code === 'PREVIEW_CHANGED'
            ? 'tierLists:errors.previewChanged'
            : 'tierLists:errors.revisionConflict',
        field: parsed.data.code === 'PREVIEW_CHANGED' ? 'previewFingerprint' : 'revision',
        serverRevision: input.expectedRevision,
        retryable: false,
      }),
    };
  }

  async unpublishBoard(
    input: RemoteUnpublishTierBoardInput,
    signal?: AbortSignal,
  ): Promise<TierRemoteUnpublishResult> {
    const rpc = await this.invokeRpc(
      'unpublish_tier_board',
      {
        p_payload: {
          schemaVersion: 1,
          operationId: input.operationId,
          boardId: input.boardId,
          expectedShareId: input.expectedShareId,
        },
      },
      signal,
    );

    if (!rpc.ok) {
      return rpc.failure;
    }

    const parsed = unpublishBoardResponseSchema.safeParse(rpc.data);
    if (!parsed.success) {
      return makeInvalidPayloadFailure('tier-lists.invalidUnpublishResponse', parsed.error);
    }

    if (parsed.data.status === 'applied') {
      if (parsed.data.board !== undefined) {
        return {
          status: 'applied',
          board: normalizeServerSnapshot(parsed.data.board),
          idempotentReplay: parsed.data.idempotentReplay,
        };
      }
      const fetched = await this.getBoard(input.scopeId, input.boardId, signal);
      if (fetched.status !== 'ok') {
        return fetched;
      }
      return {
        status: 'applied',
        board: fetched.board,
        idempotentReplay: parsed.data.idempotentReplay,
      };
    }

    return {
      status: 'conflict',
      error: createAppError({
        kind: 'conflict',
        messageKey: 'tierLists:errors.revisionConflict',
        field: 'shareId',
        serverRevision: 0,
        retryable: false,
      }),
    };
  }

  async clonePublicTemplate(
    input: RemoteCloneTemplateInput,
    signal?: AbortSignal,
  ): Promise<TierRemoteCloneResult> {
    const rpc = await this.invokeRpc(
      'clone_public_tier_template',
      {
        p_payload: {
          schemaVersion: 1,
          operationId: input.operationId,
          shareId: input.shareId,
          copyVersion: input.copyVersion,
          newBoardId: input.newBoardId,
        },
      },
      signal,
    );

    if (!rpc.ok) {
      return rpc.failure;
    }

    const parsed = cloneTemplateResponseSchema.safeParse(rpc.data);
    if (!parsed.success) {
      return makeInvalidPayloadFailure('tier-lists.invalidCloneResponse', parsed.error);
    }

    return {
      status: 'applied',
      board: normalizeServerSnapshot(parsed.data.board),
      idempotentReplay: parsed.data.idempotentReplay,
    };
  }

  async importGuestBoards(
    input: RemoteImportGuestBoardsInput,
    signal?: AbortSignal,
  ): Promise<TierRemoteGuestImportResult> {
    const rpc = await this.invokeRpc(
      'import_guest_tier_boards',
      {
        p_payload: {
          schemaVersion: 1,
          operationId: input.operationId,
          manualMediaIdMap: input.manualMediaIdMap ?? {},
          boards: input.boards.map((board) => ({
            boardId: board.id,
            kind: board.kind,
            title: board.title,
            description: board.description,
            tiers: board.tiers,
            items: board.items.map((item) => ({
              id: item.id,
              mediaId: item.mediaId,
              tierId: item.tierId,
              position: item.position,
            })),
          })),
        },
      },
      signal,
    );

    if (!rpc.ok) {
      return rpc.failure;
    }

    const parsed = importGuestBoardsResponseSchema.safeParse(rpc.data);
    if (!parsed.success) {
      return makeInvalidPayloadFailure('tier-lists.invalidGuestImportResponse', parsed.error);
    }

    if ('importedBoards' in parsed.data) {
      return {
        status: 'applied',
        importedBoards: parsed.data.importedBoards.map(normalizeServerSnapshot),
        failedBoardIds: parsed.data.failedBoardIds,
        idempotentReplay: parsed.data.idempotentReplay,
      };
    }

    const importedBoards: TierServerSnapshot[] = [];
    const failedBoardIds: string[] = parsed.data.skippedBoards.map((entry) => entry.boardId);
    for (const boardId of parsed.data.importedBoardIds) {
      const detail = await this.getBoard(input.scopeId, boardId, signal);
      if (detail.status === 'ok') {
        importedBoards.push(detail.board);
      } else {
        failedBoardIds.push(boardId);
      }
    }

    return {
      status: 'applied',
      importedBoards,
      failedBoardIds,
      idempotentReplay: parsed.data.idempotentReplay,
    };
  }

  async setProfileTierPins(
    boardIds: readonly string[],
    signal?: AbortSignal,
  ): Promise<TierRemotePinsResult> {
    const rpc = await this.invokeRpc(
      'set_profile_tier_pins',
      { p_board_ids: [...boardIds] },
      signal,
    );
    if (!rpc.ok) {
      return rpc.failure;
    }

    const parsed = setPinsResponseSchema.safeParse(rpc.data);
    if (!parsed.success) {
      return makeInvalidPayloadFailure('tier-lists.invalidPinsResponse', parsed.error);
    }

    return {
      status: 'applied',
      pinnedBoardIds: parsed.data.pinnedBoardIds,
    };
  }
}

function createFetchBackedRpcClient(
  supabaseUrl: string,
  publishableKey: string,
  client: TypedSupabaseClient,
  timeoutMs: number,
): SupabaseTierListRpcClient {
  const normalizedBase = supabaseUrl.replace(/\/+$/, '');
  return {
    rpc: (fn, params = {}) => {
      let abortedSignal: AbortSignal | undefined;

      const execute = async (): Promise<SupabaseTierRpcResponse> => {
        const sessionResponse = await client.auth.getSession();
        const accessToken = sessionResponse.data.session?.access_token;
        if (accessToken === undefined || accessToken.length === 0) {
          return {
            data: null,
            error: { message: 'AUTH_REQUIRED', status: 401 },
          };
        }

        const controller = new AbortController();
        const timeoutId = setTimeout(() => {
          controller.abort();
        }, timeoutMs);

        const onExternalAbort = (): void => {
          controller.abort();
        };
        if (abortedSignal !== undefined) {
          if (abortedSignal.aborted) {
            clearTimeout(timeoutId);
            return { data: null, error: { name: 'AbortError', message: 'Aborted' } };
          }
          abortedSignal.addEventListener('abort', onExternalAbort, { once: true });
        }

        try {
          const response = await fetch(`${normalizedBase}/rest/v1/rpc/${encodeURIComponent(fn)}`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              apikey: publishableKey,
              Authorization: `Bearer ${accessToken}`,
            },
            body: JSON.stringify(params),
            signal: controller.signal,
          });

          const retryAfterSeconds = parseRetryAfterSeconds(response.headers.get('Retry-After'));
          const text = await response.text();
          let body: unknown = null;
          if (text.length > 0) {
            try {
              body = JSON.parse(text);
            } catch {
              body = { message: text };
            }
          }

          if (!response.ok) {
            const parsedBody = rpcErrorShapeSchema.safeParse(body);
            return {
              data: null,
              error: {
                status: response.status,
                message: parsedBody.success ? (parsedBody.data.message ?? response.statusText) : response.statusText,
                code: parsedBody.success ? parsedBody.data.code : undefined,
                details: parsedBody.success ? parsedBody.data.details : undefined,
                retryAfterSeconds,
              },
            };
          }

          return { data: body, error: null };
        } catch (caught) {
          if (abortedSignal?.aborted === true) {
            return { data: null, error: { name: 'AbortError', message: 'Aborted' } };
          }
          if (controller.signal.aborted) {
            return { data: null, error: { name: 'TimeoutError', message: 'TIMEOUT' } };
          }
          return { data: null, error: caught };
        } finally {
          clearTimeout(timeoutId);
          abortedSignal?.removeEventListener('abort', onExternalAbort);
        }
      };

      const query: SupabaseTierRpcQuery = {
        abortSignal: (signal) => {
          abortedSignal = signal;
          return execute();
        },
        then: (onfulfilled, onrejected) => execute().then(onfulfilled, onrejected),
      };
      return query;
    },
  };
}

const reportResponseSchema = z.object({
  schemaVersion: z.literal(1),
  reportId: z.string().optional(),
  idempotentReplay: z.boolean().default(false),
});

function invokeGlobalFetch(
  input: Parameters<typeof fetch>[0],
  init?: Parameters<typeof fetch>[1],
): ReturnType<typeof fetch> {
  return globalThis.fetch(input, init);
}

export class HttpPublicTierBoardAdapter implements PublicTierBoardPort {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly getAccessToken: (() => Promise<string | null>) | undefined;

  constructor(
    baseUrl: string = appConfig.publicTiersApiUrl ?? appConfig.publicProfileBaseUrl,
    options: {
      readonly fetchImpl?: typeof fetch;
      readonly timeoutMs?: number;
      readonly getAccessToken?: () => Promise<string | null>;
    } = {},
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.fetchImpl = options.fetchImpl ?? invokeGlobalFetch;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_HTTP_TIMEOUT_MS;
    this.getAccessToken = options.getAccessToken;
  }

  async fetchPublicBoard(
    kind: TierBoardKind,
    shareId: string,
    signal?: AbortSignal,
  ): Promise<PublicTierBoardLookupResult> {
    const segment = kind === 'list' ? 'public-tier-lists' : 'public-tier-templates';
    const url = `${this.baseUrl}/v1/${segment}/${encodeURIComponent(shareId)}`;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => {
      controller.abort();
    }, this.timeoutMs);

    const onExternalAbort = (): void => {
      controller.abort();
    };
    if (signal !== undefined) {
      if (signal.aborted) {
        clearTimeout(timeoutId);
        return {
          status: 'error',
          error: createAppError({
            kind: 'aborted',
            messageKey: 'errors:aborted',
            retryable: false,
          }),
        };
      }
      signal.addEventListener('abort', onExternalAbort, { once: true });
    }

    try {
      const headers: Record<string, string> = {
        Accept: 'application/json',
        'Cache-Control': 'no-store',
      };
      const accessToken = this.getAccessToken !== undefined ? await this.getAccessToken() : null;
      if (accessToken !== null && accessToken.length > 0) {
        headers.Authorization = `Bearer ${accessToken}`;
      }

      const fetchFn = this.fetchImpl;
      const response = await fetchFn(url, {
        method: 'GET',
        headers,
        signal: controller.signal,
      });

      if (response.status === 404) {
        return { status: 'notFound' };
      }

      if (response.status === 429) {
        const retryAfterSeconds = parseRetryAfterSeconds(response.headers.get('Retry-After'));
        return {
          status: 'rateLimited',
          error: createAppError({
            kind: 'rateLimited',
            messageKey: 'errors:rateLimited',
            retryAfterSeconds,
            retryable: true,
          }),
          retryAfterSeconds,
        };
      }

      if (!response.ok) {
        return {
          status: 'error',
          error: createAppError({
            kind: 'network',
            messageKey: 'errors:network',
            retryable: true,
          }),
        };
      }

      const rawJson: unknown = await response.json();
      const parsed = edgePublicBoardSchema.safeParse(rawJson);
      if (!parsed.success) {
        reportError('public-tier-board.invalidDto', parsed.error, { kind, shareId });
        return {
          status: 'error',
          error: createAppError({
            kind: 'network',
            messageKey: 'errors:network',
            retryable: true,
          }),
        };
      }

      const normalized = normalizePublicTierBoardDto(parsed.data);
      if (normalized.kind !== kind) {
        return { status: 'notFound' };
      }

      return {
        status: 'found',
        board: normalized,
      };
    } catch {
      if (signal?.aborted === true) {
        return {
          status: 'error',
          error: createAppError({
            kind: 'aborted',
            messageKey: 'errors:aborted',
            retryable: false,
          }),
        };
      }
      if (controller.signal.aborted) {
        return {
          status: 'error',
          error: createAppError({
            kind: 'timeout',
            messageKey: 'errors:timeout',
            retryable: true,
          }),
        };
      }
      return {
        status: 'error',
        error: createAppError({
          kind: 'network',
          messageKey: 'errors:network',
          retryable: true,
        }),
      };
    } finally {
      clearTimeout(timeoutId);
      signal?.removeEventListener('abort', onExternalAbort);
    }
  }

  async reportPublicBoard(
    input: {
      readonly shareId: string;
      readonly reasonCode: TierReportReasonCode;
      readonly operationId: string;
    },
    signal?: AbortSignal,
  ): Promise<PublicTierReportResult> {
    const url = `${this.baseUrl}/v1/public-tier-reports`;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => {
      controller.abort();
    }, this.timeoutMs);

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };
      const accessToken = this.getAccessToken !== undefined ? await this.getAccessToken() : null;
      if (accessToken !== null && accessToken.length > 0) {
        headers.Authorization = `Bearer ${accessToken}`;
      }
      const fetchFn = this.fetchImpl;
      const response = await fetchFn(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(input),
        signal: signal ?? controller.signal,
      });

      if (response.status === 404) {
        return { status: 'notFound' };
      }
      if (response.status === 429) {
        const retryAfterSeconds = parseRetryAfterSeconds(response.headers.get('Retry-After'));
        return {
          status: 'rateLimited',
          error: createAppError({
            kind: 'rateLimited',
            messageKey: 'errors:rateLimited',
            retryAfterSeconds,
            retryable: true,
          }),
          retryAfterSeconds,
        };
      }
      if (!response.ok) {
        return {
          status: 'error',
          error: createAppError({
            kind: 'network',
            messageKey: 'errors:network',
            retryable: true,
          }),
        };
      }
      const rawJson: unknown = await response.json();
      const parsed = reportResponseSchema.safeParse(rawJson);
      if (!parsed.success) {
        return {
          status: 'error',
          error: createAppError({
            kind: 'network',
            messageKey: 'errors:network',
            retryable: true,
          }),
        };
      }
      return {
        status: 'submitted',
        reportId: parsed.data.reportId ?? null,
        idempotentReplay: parsed.data.idempotentReplay,
      };
    } catch {
      return {
        status: 'error',
        error: createAppError({
          kind: 'network',
          messageKey: 'errors:network',
          retryable: true,
        }),
      };
    } finally {
      clearTimeout(timeoutId);
    }
  }

  async blockAuthorByShare(
    shareId: string,
    signal?: AbortSignal,
  ): Promise<PublicTierBlockResult> {
    const accessToken = this.getAccessToken !== undefined ? await this.getAccessToken() : null;
    if (accessToken === null || accessToken.length === 0) {
      return {
        status: 'authRequired',
        error: createAppError({
          kind: 'reauthRequired',
          messageKey: 'errors:reauthRequired',
          retryable: false,
        }),
      };
    }
    const url = `${this.baseUrl}/v1/public-tier-blocks`;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => {
      controller.abort();
    }, this.timeoutMs);

    try {
      const fetchFn = this.fetchImpl;
      const response = await fetchFn(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ shareId }),
        signal: signal ?? controller.signal,
      });

      if (response.status === 401) {
        return {
          status: 'authRequired',
          error: createAppError({
            kind: 'reauthRequired',
            messageKey: 'errors:reauthRequired',
            retryable: false,
          }),
        };
      }
      if (response.status === 404) {
        return { status: 'notFound' };
      }
      if (response.status === 429) {
        const retryAfterSeconds = parseRetryAfterSeconds(response.headers.get('Retry-After'));
        return {
          status: 'rateLimited',
          error: createAppError({
            kind: 'rateLimited',
            messageKey: 'errors:rateLimited',
            retryAfterSeconds,
            retryable: true,
          }),
          retryAfterSeconds,
        };
      }
      if (!response.ok) {
        return {
          status: 'error',
          error: createAppError({
            kind: 'network',
            messageKey: 'errors:network',
            retryable: true,
          }),
        };
      }
      return { status: 'blocked' };
    } catch {
      return {
        status: 'error',
        error: createAppError({
          kind: 'network',
          messageKey: 'errors:network',
          retryable: true,
        }),
      };
    } finally {
      clearTimeout(timeoutId);
    }
  }
}

export function createDefaultTierListsRemotePort(
  client?: TypedSupabaseClient | null,
): TierListsRemotePort | null {
  const resolvedClient = client !== undefined ? client : getSupabaseClient();
  if (resolvedClient === null) {
    return null;
  }
  if (appConfig.supabaseUrl === null || appConfig.supabasePublishableKey === null) {
    return null;
  }
  const rpcClient = createFetchBackedRpcClient(
    appConfig.supabaseUrl,
    appConfig.supabasePublishableKey,
    resolvedClient,
    DEFAULT_HTTP_TIMEOUT_MS,
  );
  return new SupabaseTierListAdapter(rpcClient);
}

export function createDefaultPublicTierBoardPort(): PublicTierBoardPort {
  return new HttpPublicTierBoardAdapter(
    appConfig.publicTiersApiUrl ?? appConfig.publicProfileBaseUrl,
    {
      getAccessToken: async () => {
        const client = getSupabaseClient();
        if (client === null) {
          return null;
        }
        const sessionRes = await client.auth.getSession();
        return sessionRes.data.session?.access_token ?? null;
      },
    },
  );
}
