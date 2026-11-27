import { z } from 'zod';
import { reportError } from '@/lib/observability';
import { getSupabaseClient, type Json, type TypedSupabaseClient } from '@/lib/supabase';
import {
  chapterProgressModeSchema,
  createAppError,
  episodeProgressSchema,
  mediaKindSchema,
  mediaReleaseStatusSchema,
  primaryMediaKindSchema,
  trackingStatusSchema,
  trackingUnitTypeSchema,
  type EpisodeProgress,
  type UnitProgressRecord,
  type UserMediaEntry,
} from '@/types';
import type { OutboxPushResult, OutboxSyncAdapter } from './outbox';
import { defaultTrackingFormatForKind } from './rules';
import {
  buildChapterProgressFromColumns,
  classifySupabaseSyncError,
  mapSupabaseUnitProgressRow,
  nullableNonNegativeNumericSchema,
  supabaseUnitProgressRowSchema,
  toSupabaseUuid,
} from './supabase-library-pull';
import type { OutboxItem } from './types';

const outboxPayloadSchema = z.record(z.unknown());

const authoritativeStateSchema = z.object({
  id: z.string().min(1).optional(),
  scopeId: z.string().min(1).optional(),
  mediaId: z.string().min(1),
  mediaKind: mediaKindSchema.optional(),
  trackingFormat: trackingUnitTypeSchema.optional(),
  status: trackingStatusSchema,
  score: z.number().int().min(0).max(100).nullable(),
  isFavorite: z.boolean(),
  privateNote: z.string().nullable(),
  showInShowcase: z.boolean(),
  activeRunId: z.string().min(1),
  runCount: z.number().int().positive(),
  chapterProgressMode: z.enum(['units', 'counter', 'label']).optional(),
  chapterCounter: z.coerce.number().nonnegative().optional(),
  chapterLastLabel: z.string().nullable().optional(),
  volumeCount: z.number().int().nonnegative().optional(),
  chapterProgress: chapterProgressModeSchema.optional(),
  episodeSeasonNumber: z.number().int().nonnegative().nullable().optional(),
  episodeNumber: nullableNonNegativeNumericSchema,
  episodeProgress: episodeProgressSchema.nullable().optional(),
  revision: z.number().int().nonnegative(),
  updatedAt: z.string(),
  isManual: z.boolean().optional(),
  snapshotTitle: z.string().optional(),
  snapshotPosterUrl: z.string().nullable().optional(),
  snapshotTotalUnits: z.number().int().nonnegative().nullable().optional(),
  snapshotReleaseStatus: mediaReleaseStatusSchema.optional(),
  snapshotRuntimeMinutes: z.number().nonnegative().nullable().optional(),
});

const applyTrackingActionResponseSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('applied'),
    idempotentReplay: z.boolean().default(false),
    revision: z.number().int().nonnegative(),
    mediaId: z.string().min(1).optional(),
    eventType: z.string().optional(),
  }),
  z.object({
    status: z.literal('conflict'),
    idempotentReplay: z.boolean().default(false),
    field: z.string().optional(),
    serverRevision: z.number().int().nonnegative(),
    authoritativeState: authoritativeStateSchema,
  }),
]);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toJsonValue(value: unknown): Json | undefined {
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean'
  ) {
    return value;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (Array.isArray(value)) {
    const items: Json[] = [];
    for (const element of value) {
      const normalized = toJsonValue(element);
      items.push(normalized === undefined ? null : normalized);
    }
    return items;
  }
  if (isPlainRecord(value)) {
    const objectValue: { [key: string]: Json | undefined } = {};
    for (const [key, prop] of Object.entries(value)) {
      const normalized = toJsonValue(prop);
      if (normalized !== undefined) {
        objectValue[key] = normalized;
      }
    }
    return objectValue;
  }
  return undefined;
}

function buildActionJsonPayload(
  item: OutboxItem,
  payload: Record<string, unknown>,
): { [key: string]: Json | undefined } {
  const actionObject: { [key: string]: Json | undefined } = {};

  for (const [key, value] of Object.entries(payload)) {
    const jsonVal = toJsonValue(value);
    if (jsonVal !== undefined) {
      actionObject[key] = jsonVal;
    }
  }

  actionObject.mediaId = toSupabaseUuid(item.mediaId);
  actionObject.eventType = item.eventType;

  if (typeof payload.runId === 'string' && payload.runId.length > 0) {
    actionObject.runId = toSupabaseUuid(payload.runId);
  }
  if (typeof payload.nextRunId === 'string' && payload.nextRunId.length > 0) {
    actionObject.nextRunId = toSupabaseUuid(payload.nextRunId);
  }

  if (item.eventType === 'add') {
    const parsedKind = primaryMediaKindSchema.safeParse(payload.kind);
    if (actionObject.mediaKind === undefined && parsedKind.success) {
      actionObject.mediaKind = parsedKind.data;
      if (actionObject.trackingFormat === undefined) {
        actionObject.trackingFormat = defaultTrackingFormatForKind(parsedKind.data);
      }
      if (actionObject.isManual === undefined) {
        actionObject.isManual = true;
      }
    }
    if (actionObject.snapshotTitle === undefined && typeof payload.title === 'string') {
      actionObject.snapshotTitle = payload.title;
    }
  } else if (item.eventType === 'status_change') {
    if (actionObject.status === undefined && typeof payload.nextStatus === 'string') {
      actionObject.status = payload.nextStatus;
    }
  } else if (item.eventType === 'set_score') {
    if (actionObject.score === undefined && 'nextScore' in payload) {
      const scoreVal = toJsonValue(payload.nextScore);
      if (scoreVal !== undefined) {
        actionObject.score = scoreVal;
      }
    }
  } else if (item.eventType === 'set_note') {
    if (actionObject.privateNote === undefined && 'nextNote' in payload) {
      const noteVal = toJsonValue(payload.nextNote);
      if (noteVal !== undefined) {
        actionObject.privateNote = noteVal;
      }
    }
  } else if (item.eventType === 'set_favorite') {
    if (actionObject.isFavorite === undefined && typeof payload.nextFavorite === 'boolean') {
      actionObject.isFavorite = payload.nextFavorite;
    }
  } else if (item.eventType === 'set_showcase') {
    if (actionObject.showInShowcase === undefined && typeof payload.nextShowcase === 'boolean') {
      actionObject.showInShowcase = payload.nextShowcase;
    }
  } else if (item.eventType === 'set_counter' || item.eventType === 'set_label') {
    const nextChapter = payload.nextChapterProgress;
    if (isPlainRecord(nextChapter)) {
      if (actionObject.chapterCount === undefined && typeof nextChapter.chapterCount === 'number') {
        actionObject.chapterCount = nextChapter.chapterCount;
      }
      if (actionObject.lastLabel === undefined && typeof nextChapter.lastLabel === 'string') {
        actionObject.lastLabel = nextChapter.lastLabel;
      }
      if (actionObject.volumeCount === undefined && typeof nextChapter.volumeCount === 'number') {
        actionObject.volumeCount = nextChapter.volumeCount;
      }
    }
  } else if (item.eventType === 'set_episode_progress') {
    const nextEpisode = payload.nextEpisodeProgress;
    if (nextEpisode === null) {
      if (actionObject.episodeSeasonNumber === undefined) {
        actionObject.episodeSeasonNumber = null;
      }
      if (actionObject.episodeNumber === undefined) {
        actionObject.episodeNumber = null;
      }
    } else if (isPlainRecord(nextEpisode)) {
      if (actionObject.episodeSeasonNumber === undefined && 'seasonNumber' in nextEpisode) {
        const seasonVal = toJsonValue(nextEpisode.seasonNumber);
        if (seasonVal !== undefined) {
          actionObject.episodeSeasonNumber = seasonVal;
        }
      }
      if (actionObject.episodeNumber === undefined && typeof nextEpisode.episodeNumber === 'number') {
        actionObject.episodeNumber = nextEpisode.episodeNumber;
      }
    }
    if (
      !Array.isArray(payload.completedUnitPayloads) &&
      Array.isArray(payload.completedUnits)
    ) {
      const synthesized: Json[] = [];
      for (const unitId of payload.completedUnits) {
        if (typeof unitId === 'string' && unitId.length > 0) {
          synthesized.push({
            unitId,
            unitType: 'episode',
            runtimeMinutes: null,
            runtimeIsEstimate: false,
          });
        }
      }
      actionObject.completedUnitPayloads = synthesized;
    }
  } else if (item.eventType === 'set_chapter_units') {
    const nextChapter = payload.nextChapterProgress;
    if (isPlainRecord(nextChapter)) {
      if (actionObject.volumeCount === undefined && typeof nextChapter.volumeCount === 'number') {
        actionObject.volumeCount = nextChapter.volumeCount;
      }
    }
  } else if (item.eventType === 'resolve_conflict') {
    if (typeof payload.activeRunId === 'string' && payload.activeRunId.length > 0) {
      actionObject.activeRunId = toSupabaseUuid(payload.activeRunId);
    }
    const resolvedChapter = payload.chapterProgress;
    if (isPlainRecord(resolvedChapter)) {
      if (typeof resolvedChapter.mode === 'string') {
        actionObject.chapterProgressMode = resolvedChapter.mode;
      }
      if (typeof resolvedChapter.chapterCount === 'number') {
        actionObject.chapterCounter = resolvedChapter.chapterCount;
      }
      if (typeof resolvedChapter.lastLabel === 'string') {
        actionObject.chapterLastLabel = resolvedChapter.lastLabel;
      } else if (resolvedChapter.mode !== 'label') {
        actionObject.chapterLastLabel = null;
      }
      if (typeof resolvedChapter.volumeCount === 'number') {
        actionObject.volumeCount = resolvedChapter.volumeCount;
      }
    }
    if ('episodeProgress' in payload) {
      if (payload.episodeProgress === null) {
        if (actionObject.episodeSeasonNumber === undefined) {
          actionObject.episodeSeasonNumber = null;
        }
        if (actionObject.episodeNumber === undefined) {
          actionObject.episodeNumber = null;
        }
      } else if (isPlainRecord(payload.episodeProgress)) {
        if (
          actionObject.episodeSeasonNumber === undefined &&
          'seasonNumber' in payload.episodeProgress
        ) {
          const seasonVal = toJsonValue(payload.episodeProgress.seasonNumber);
          if (seasonVal !== undefined) {
            actionObject.episodeSeasonNumber = seasonVal;
          }
        }
        if (
          actionObject.episodeNumber === undefined &&
          typeof payload.episodeProgress.episodeNumber === 'number'
        ) {
          actionObject.episodeNumber = payload.episodeProgress.episodeNumber;
        }
      }
    }
  }

  return actionObject;
}

function buildServerEntryFromAuthoritativeState(
  state: z.infer<typeof authoritativeStateSchema>,
  item: OutboxItem,
  payload: Record<string, unknown>,
  serverUnits: readonly UnitProgressRecord[],
): UserMediaEntry {
  const supabaseMediaId = toSupabaseUuid(item.mediaId);
  const resolvedMediaId = state.mediaId === supabaseMediaId ? item.mediaId : state.mediaId;

  const completedChapterIds = serverUnits
    .filter(
      (unit) =>
        unit.mediaId === resolvedMediaId &&
        unit.runId === state.activeRunId &&
        unit.unitType === 'chapter' &&
        unit.undoneAt === null,
    )
    .map((unit) => unit.unitId);

  const chapterProgress =
    state.chapterProgress !== undefined
      ? state.chapterProgress
      : buildChapterProgressFromColumns(
          state.chapterProgressMode ?? 'units',
          state.chapterCounter ?? 0,
          state.chapterLastLabel ?? null,
          state.volumeCount ?? 0,
          completedChapterIds,
        );

  const parsedPayloadMediaKind = mediaKindSchema.safeParse(payload.mediaKind ?? payload.kind);
  const parsedPayloadTrackingFormat = trackingUnitTypeSchema.safeParse(payload.trackingFormat);
  const fallbackTrackingFormat = parsedPayloadTrackingFormat.success
    ? parsedPayloadTrackingFormat.data
    : parsedPayloadMediaKind.success
      ? defaultTrackingFormatForKind(parsedPayloadMediaKind.data)
      : 'movie';

  const resolvedTitle =
    state.snapshotTitle !== undefined && state.snapshotTitle.length > 0
      ? state.snapshotTitle
      : typeof payload.snapshotTitle === 'string' && payload.snapshotTitle.length > 0
        ? payload.snapshotTitle
        : typeof payload.title === 'string' && payload.title.length > 0
          ? payload.title
          : resolvedMediaId;

  const episodeProgress: EpisodeProgress | null =
    state.episodeProgress !== undefined
      ? state.episodeProgress
      : state.episodeNumber !== null && state.episodeNumber !== undefined
        ? {
            seasonNumber: state.episodeSeasonNumber ?? null,
            episodeNumber: state.episodeNumber,
          }
        : null;

  return {
    id: state.id ?? resolvedMediaId,
    scopeId: state.scopeId ?? item.scopeId,
    mediaId: resolvedMediaId,
    mediaKind: state.mediaKind ?? (parsedPayloadMediaKind.success ? parsedPayloadMediaKind.data : 'movie'),
    trackingFormat: state.trackingFormat ?? fallbackTrackingFormat,
    status: state.status,
    score: state.score,
    isFavorite: state.isFavorite,
    privateNote: state.privateNote,
    showInShowcase: state.showInShowcase,
    activeRunId: state.activeRunId,
    runCount: state.runCount,
    chapterProgress,
    episodeProgress,
    revision: state.revision,
    updatedAt: state.updatedAt,
    syncState: 'synced',
    isManual: state.isManual ?? (typeof payload.isManual === 'boolean' ? payload.isManual : false),
    snapshotTitle: resolvedTitle,
    snapshotPosterUrl: state.snapshotPosterUrl ?? null,
    snapshotTotalUnits: state.snapshotTotalUnits ?? null,
    snapshotReleaseStatus: state.snapshotReleaseStatus ?? 'unknown',
    snapshotRuntimeMinutes: state.snapshotRuntimeMinutes ?? null,
  };
}

const USER_UNIT_PROGRESS_CONFLICT_COLUMNS =
  'id, user_id, media_id, unit_id, run_id, unit_type, runtime_minutes, runtime_is_estimate, completed_at, undone_at, last_action_id';

export interface SupabaseOutboxQueryResponse {
  readonly data: unknown;
  readonly error: unknown;
}

export interface SupabaseOutboxQuery extends PromiseLike<SupabaseOutboxQueryResponse> {
  abortSignal?: (signal: AbortSignal) => PromiseLike<SupabaseOutboxQueryResponse>;
}

export interface SupabaseOutboxRpcClient {
  rpc(
    fn: 'apply_tracking_action',
    params: {
      readonly p_action_id: string;
      readonly p_payload_hash: string;
      readonly p_expected_revision: number;
      readonly p_action: Json;
    },
  ): SupabaseOutboxQuery | PromiseLike<SupabaseOutboxQueryResponse>;
  from(relation: 'user_unit_progress'): {
    select(columns: string): {
      eq(
        column: 'media_id',
        value: string,
      ): SupabaseOutboxQuery | PromiseLike<SupabaseOutboxQueryResponse>;
    };
  };
}

function runOutboxQueryWithSignal(
  query: SupabaseOutboxQuery | PromiseLike<SupabaseOutboxQueryResponse>,
  signal: AbortSignal | undefined,
): PromiseLike<SupabaseOutboxQueryResponse> {
  if (signal !== undefined && 'abortSignal' in query && typeof query.abortSignal === 'function') {
    return query.abortSignal(signal);
  }
  return query;
}

function isSignalAborted(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true;
}

export class SupabaseOutboxSyncAdapter implements OutboxSyncAdapter {
  private readonly client: SupabaseOutboxRpcClient;

  constructor(client: SupabaseOutboxRpcClient | TypedSupabaseClient) {
    this.client = 'auth' in client ? adaptTypedOutboxClient(client) : client;
  }

  async pushAction(item: OutboxItem, signal?: AbortSignal): Promise<OutboxPushResult> {
    if (isSignalAborted(signal)) {
      return {
        status: 'retryableError',
        error: createAppError({
          kind: 'aborted',
          messageKey: 'errors:aborted',
          retryable: false,
        }),
      };
    }

    let rawPayload: unknown;
    try {
      rawPayload = JSON.parse(item.payloadJson);
    } catch (caught) {
      reportError('supabase-outbox-adapter.parsePayloadJson', caught, {
        actionId: item.actionId,
        eventType: item.eventType,
      });
      return {
        status: 'payloadMismatch',
        error: createAppError({
          kind: 'conflict',
          messageKey: 'errors:conflict',
          field: 'payloadJson',
          serverRevision: item.expectedRevision,
          retryable: false,
        }),
      };
    }

    const parsedPayload = outboxPayloadSchema.safeParse(rawPayload);
    if (!parsedPayload.success) {
      reportError('supabase-outbox-adapter.validatePayload', parsedPayload.error, {
        actionId: item.actionId,
        eventType: item.eventType,
      });
      return {
        status: 'payloadMismatch',
        error: createAppError({
          kind: 'conflict',
          messageKey: 'errors:conflict',
          field: 'payloadJson',
          serverRevision: item.expectedRevision,
          retryable: false,
        }),
      };
    }

    const pAction = buildActionJsonPayload(item, parsedPayload.data);

    let rpcResult: { data: unknown; error: unknown };
    try {
      rpcResult = await runOutboxQueryWithSignal(
        this.client.rpc('apply_tracking_action', {
          p_action_id: toSupabaseUuid(item.actionId),
          p_payload_hash: item.payloadHash,
          p_expected_revision: item.expectedRevision,
          p_action: pAction,
        }),
        signal,
      );
    } catch (caught) {
      if (isSignalAborted(signal)) {
        return {
          status: 'retryableError',
          error: createAppError({
            kind: 'aborted',
            messageKey: 'errors:aborted',
            retryable: false,
          }),
        };
      }
      const classified = classifySupabaseSyncError(caught, {
        field: 'actionId',
        serverRevision: item.expectedRevision,
      });
      if (classified.category === 'accountDeleted') {
        return { status: 'accountDeleted' };
      }
      if (classified.category === 'aborted') {
        return { status: 'retryableError', error: classified.appError };
      }
      if (classified.category === 'authError') {
        reportError('supabase-outbox-adapter.rpcAuthThrow', caught, {
          actionId: item.actionId,
          eventType: item.eventType,
        });
        return { status: 'authError', error: classified.appError };
      }
      if (classified.category === 'payloadMismatch') {
        reportError('supabase-outbox-adapter.rpcPayloadMismatchThrow', caught, {
          actionId: item.actionId,
          eventType: item.eventType,
        });
        return { status: 'payloadMismatch', error: classified.appError };
      }
      return { status: 'retryableError', error: classified.appError };
    }

    if (rpcResult.error !== null && rpcResult.error !== undefined) {
      const classified = classifySupabaseSyncError(rpcResult.error, {
        field: 'actionId',
        serverRevision: item.expectedRevision,
      });
      if (classified.category === 'accountDeleted') {
        return { status: 'accountDeleted' };
      }
      if (classified.category === 'aborted') {
        return { status: 'retryableError', error: classified.appError };
      }
      if (classified.category === 'authError') {
        reportError('supabase-outbox-adapter.rpcAuthError', rpcResult.error, {
          actionId: item.actionId,
          eventType: item.eventType,
        });
        return { status: 'authError', error: classified.appError };
      }
      if (classified.category === 'payloadMismatch') {
        reportError('supabase-outbox-adapter.rpcPayloadMismatch', rpcResult.error, {
          actionId: item.actionId,
          eventType: item.eventType,
        });
        return { status: 'payloadMismatch', error: classified.appError };
      }
      return { status: 'retryableError', error: classified.appError };
    }

    const parsedResponse = applyTrackingActionResponseSchema.safeParse(rpcResult.data);
    if (!parsedResponse.success) {
      reportError('supabase-outbox-adapter.invalidRpcResponse', parsedResponse.error, {
        actionId: item.actionId,
        eventType: item.eventType,
      });
      return {
        status: 'retryableError',
        error: createAppError({
          kind: 'network',
          messageKey: 'errors:network',
          retryable: true,
        }),
      };
    }

    if (parsedResponse.data.status === 'applied') {
      return {
        status: 'accepted',
        serverRevision: parsedResponse.data.revision,
        alreadyApplied: parsedResponse.data.idempotentReplay,
      };
    }

    const supabaseMediaId = toSupabaseUuid(item.mediaId);
    let unitsResponse: { data: unknown; error: unknown };
    try {
      unitsResponse = await runOutboxQueryWithSignal(
        this.client
          .from('user_unit_progress')
          .select(USER_UNIT_PROGRESS_CONFLICT_COLUMNS)
          .eq('media_id', supabaseMediaId),
        signal,
      );
    } catch (caught) {
      if (isSignalAborted(signal)) {
        return {
          status: 'retryableError',
          error: createAppError({
            kind: 'aborted',
            messageKey: 'errors:aborted',
            retryable: false,
          }),
        };
      }
      const classified = classifySupabaseSyncError(caught, {
        field: 'unitProgress',
        serverRevision: parsedResponse.data.serverRevision,
      });
      if (classified.category === 'accountDeleted') {
        return { status: 'accountDeleted' };
      }
      if (classified.category === 'aborted') {
        return { status: 'retryableError', error: classified.appError };
      }
      if (classified.category === 'authError') {
        reportError('supabase-outbox-adapter.conflictUnitsAuthThrow', caught, {
          actionId: item.actionId,
        });
        return { status: 'authError', error: classified.appError };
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

    if (unitsResponse.error !== null && unitsResponse.error !== undefined) {
      const classified = classifySupabaseSyncError(unitsResponse.error, {
        field: 'unitProgress',
        serverRevision: parsedResponse.data.serverRevision,
      });
      if (classified.category === 'accountDeleted') {
        return { status: 'accountDeleted' };
      }
      if (classified.category === 'aborted') {
        return { status: 'retryableError', error: classified.appError };
      }
      if (classified.category === 'authError') {
        reportError('supabase-outbox-adapter.conflictUnitsAuthError', unitsResponse.error, {
          actionId: item.actionId,
        });
        return { status: 'authError', error: classified.appError };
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

    const parsedUnits = z
      .array(supabaseUnitProgressRowSchema)
      .safeParse(unitsResponse.data ?? []);
    if (!parsedUnits.success) {
      reportError('supabase-outbox-adapter.invalidConflictUnits', parsedUnits.error, {
        actionId: item.actionId,
      });
      return {
        status: 'retryableError',
        error: createAppError({
          kind: 'network',
          messageKey: 'errors:network',
          retryable: true,
        }),
      };
    }

    const serverUnits = parsedUnits.data.map((row) =>
      mapSupabaseUnitProgressRow(
        row,
        item.scopeId,
        row.media_id === supabaseMediaId ? item.mediaId : row.media_id,
      ),
    );

    const serverEntry = buildServerEntryFromAuthoritativeState(
      parsedResponse.data.authoritativeState,
      item,
      parsedPayload.data,
      serverUnits,
    );

    return {
      status: 'conflict',
      serverRevision: parsedResponse.data.serverRevision,
      serverEntry,
      serverUnits,
    };
  }
}

function adaptTypedOutboxClient(client: TypedSupabaseClient): SupabaseOutboxRpcClient {
  return {
    rpc: (fn, params) => client.rpc(fn, params),
    from: (relation) => ({
      select: (columns) => ({
        eq: (column, value) => client.from(relation).select(columns).eq(column, value),
      }),
    }),
  };
}

export function createDefaultOutboxSyncAdapter(
  client?: TypedSupabaseClient | null,
): OutboxSyncAdapter | null {
  if (client !== undefined) {
    return client === null ? null : new SupabaseOutboxSyncAdapter(client);
  }
  const resolved = getSupabaseClient();
  return resolved === null ? null : new SupabaseOutboxSyncAdapter(resolved);
}
