import { z } from 'zod';
import { reportError } from '@/lib/observability';
import { isValidUuid } from '@/lib/storage';
import { getSupabaseClient, type TypedSupabaseClient } from '@/lib/supabase';
import {
  createAppError,
  mediaKindSchema,
  mediaReleaseStatusSchema,
  primaryMediaKindSchema,
  trackingStatusSchema,
  trackingUnitTypeSchema,
  type AppError,
  type ChapterProgressMode,
  type EpisodeProgress,
  type UnitProgressRecord,
  type UserMediaEntry,
} from '@/types';
import type { LibraryRepository } from './repository';
import { isGuestScope, type ManualMediaRecord } from './types';

function fnv1a32(input: string, seed: number): number {
  let hash = seed >>> 0;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

function writeUint32BE(target: Uint8Array, offset: number, value: number): void {
  target[offset] = (value >>> 24) & 0xff;
  target[offset + 1] = (value >>> 16) & 0xff;
  target[offset + 2] = (value >>> 8) & 0xff;
  target[offset + 3] = value & 0xff;
}

export function toSupabaseUuid(rawId: string): string {
  if (isValidUuid(rawId)) {
    return rawId;
  }

  const bytes = new Uint8Array(16);
  writeUint32BE(bytes, 0, fnv1a32(`0:${rawId}`, 0x811c9dc5));
  writeUint32BE(bytes, 4, fnv1a32(`1:${rawId}`, 0x9e3779b9));
  writeUint32BE(bytes, 8, fnv1a32(`2:${rawId}`, 0x85ebca6b));
  writeUint32BE(bytes, 12, fnv1a32(`3:${rawId}`, 0xc2b2ae35));

  const byte6 = bytes[6] ?? 0;
  const byte8 = bytes[8] ?? 0;
  bytes[6] = (byte6 & 0x0f) | 0x50;
  bytes[8] = (byte8 & 0x3f) | 0x80;

  const hex: string[] = [];
  for (let index = 0; index < 16; index += 1) {
    const byte = bytes[index] ?? 0;
    hex.push(byte.toString(16).padStart(2, '0'));
  }

  return `${hex.slice(0, 4).join('')}-${hex.slice(4, 6).join('')}-${hex.slice(6, 8).join('')}-${hex.slice(8, 10).join('')}-${hex.slice(10, 16).join('')}`;
}

const supabaseErrorShapeSchema = z.object({
  message: z.string().optional(),
  code: z.string().optional(),
  details: z.string().nullable().optional(),
  hint: z.string().nullable().optional(),
  status: z.number().optional(),
  name: z.string().optional(),
});

export type ClassifiedSyncError =
  | { readonly category: 'authError'; readonly appError: AppError }
  | { readonly category: 'accountDeleted'; readonly appError: AppError }
  | { readonly category: 'payloadMismatch'; readonly appError: AppError }
  | { readonly category: 'aborted'; readonly appError: AppError }
  | { readonly category: 'retryableError'; readonly appError: AppError };

export function classifySupabaseSyncError(
  error: unknown,
  conflictMeta: { readonly field: string; readonly serverRevision: number },
): ClassifiedSyncError {
  const parsed = supabaseErrorShapeSchema.safeParse(error);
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

  const haystack = `${message} ${code} ${details}`.toLowerCase();

  if (name === 'AbortError' || haystack.includes('aborterror')) {
    return {
      category: 'aborted',
      appError: createAppError({
        kind: 'aborted',
        messageKey: 'errors:aborted',
        retryable: false,
      }),
    };
  }

  if (haystack.includes('account_deleted')) {
    return {
      category: 'accountDeleted',
      appError: createAppError({
        kind: 'reauthRequired',
        messageKey: 'errors:reauthRequired',
        retryable: false,
      }),
    };
  }

  if (
    status === 401 ||
    code === 'PGRST301' ||
    haystack.includes('unauthorized') ||
    haystack.includes('jwt expired') ||
    haystack.includes('invalid jwt') ||
    haystack.includes('not authenticated')
  ) {
    return {
      category: 'authError',
      appError: createAppError({
        kind: 'reauthRequired',
        messageKey: 'errors:reauthRequired',
        retryable: false,
      }),
    };
  }

  if (
    haystack.includes('action_id_payload_mismatch') ||
    haystack.includes('batch_id_payload_mismatch')
  ) {
    return {
      category: 'payloadMismatch',
      appError: createAppError({
        kind: 'conflict',
        messageKey: 'errors:conflict',
        field: conflictMeta.field,
        serverRevision: conflictMeta.serverRevision,
        retryable: false,
      }),
    };
  }

  return {
    category: 'retryableError',
    appError: createAppError({
      kind: 'network',
      messageKey: 'errors:network',
      retryable: true,
    }),
  };
}

export const nullableNonNegativeNumericSchema = z
  .union([
    z.number().nonnegative(),
    z
      .string()
      .trim()
      .min(1)
      .transform((val) => Number(val))
      .pipe(z.number().nonnegative()),
    z.null(),
  ])
  .optional();

export const supabaseUserMediaRowSchema = z.object({
  id: z.string().min(1),
  user_id: z.string().min(1).optional(),
  media_id: z.string().min(1),
  media_kind: mediaKindSchema,
  tracking_format: trackingUnitTypeSchema,
  status: trackingStatusSchema,
  score: z.number().int().min(0).max(100).nullable(),
  is_favorite: z.boolean(),
  private_note: z.string().nullable(),
  show_in_showcase: z.boolean(),
  active_run_id: z.string().min(1),
  run_count: z.number().int().positive(),
  chapter_progress_mode: z.enum(['units', 'counter', 'label']),
  chapter_counter: z.coerce.number().nonnegative(),
  chapter_last_label: z.string().nullable(),
  volume_count: z.number().int().nonnegative(),
  episode_season_number: z.number().int().nonnegative().nullable().optional(),
  episode_number: nullableNonNegativeNumericSchema,
  is_manual: z.boolean(),
  snapshot_title: z.string(),
  snapshot_poster_url: z.string().nullable(),
  revision: z.number().int().nonnegative(),
  updated_at: z.string(),
});
export type SupabaseUserMediaRow = z.infer<typeof supabaseUserMediaRowSchema>;

export const supabaseUnitProgressRowSchema = z.object({
  id: z.string().min(1),
  user_id: z.string().min(1).optional(),
  media_id: z.string().min(1),
  unit_id: z.string().min(1),
  run_id: z.string().min(1),
  unit_type: z.enum(['movie', 'episode', 'chapter', 'volume']),
  runtime_minutes: z.number().nonnegative().nullable(),
  runtime_is_estimate: z.boolean(),
  completed_at: z.string(),
  undone_at: z.string().nullable(),
  last_action_id: z.string().min(1),
});
export type SupabaseUnitProgressRow = z.infer<typeof supabaseUnitProgressRowSchema>;

export function mapSupabaseUnitProgressRow(
  row: SupabaseUnitProgressRow,
  scopeId: string,
  overrideMediaId?: string,
): UnitProgressRecord {
  return {
    id: row.id,
    scopeId,
    mediaId: overrideMediaId ?? row.media_id,
    unitId: row.unit_id,
    runId: row.run_id,
    unitType: row.unit_type,
    runtimeMinutes: row.runtime_minutes,
    runtimeIsEstimate: row.runtime_is_estimate,
    completedAt: row.completed_at,
    undoneAt: row.undone_at,
    actionId: row.last_action_id,
  };
}

export function buildChapterProgressFromColumns(
  mode: 'units' | 'counter' | 'label',
  chapterCounter: number,
  chapterLastLabel: string | null,
  volumeCount: number,
  completedUnitIds: readonly string[],
): ChapterProgressMode {
  if (mode === 'counter') {
    return {
      mode: 'counter',
      chapterCount: chapterCounter,
      volumeCount,
    };
  }
  if (mode === 'label') {
    return {
      mode: 'label',
      lastLabel: chapterLastLabel ?? '',
      volumeCount,
    };
  }
  return {
    mode: 'units',
    completedUnitIds: Array.from(new Set(completedUnitIds)).sort(),
    volumeCount,
  };
}

export function mapSupabaseUserMediaRow(
  row: SupabaseUserMediaRow,
  scopeId: string,
  units: readonly UnitProgressRecord[],
): UserMediaEntry {
  const completedUnitIds = units
    .filter(
      (unit) =>
        unit.mediaId === row.media_id &&
        unit.runId === row.active_run_id &&
        unit.unitType === 'chapter' &&
        unit.undoneAt === null,
    )
    .map((unit) => unit.unitId);

  const chapterProgress = buildChapterProgressFromColumns(
    row.chapter_progress_mode,
    row.chapter_counter,
    row.chapter_last_label,
    row.volume_count,
    completedUnitIds,
  );

  const episodeProgress: EpisodeProgress | null =
    row.episode_number !== null && row.episode_number !== undefined
      ? {
          seasonNumber: row.episode_season_number ?? null,
          episodeNumber: row.episode_number,
        }
      : null;

  return {
    id: row.id,
    scopeId,
    mediaId: row.media_id,
    mediaKind: row.media_kind,
    trackingFormat: row.tracking_format,
    status: row.status,
    score: row.score,
    isFavorite: row.is_favorite,
    privateNote: row.private_note,
    showInShowcase: row.show_in_showcase,
    activeRunId: row.active_run_id,
    runCount: row.run_count,
    chapterProgress,
    episodeProgress,
    revision: row.revision,
    updatedAt: row.updated_at,
    syncState: 'synced',
    isManual: row.is_manual,
    snapshotTitle: row.snapshot_title.length > 0 ? row.snapshot_title : row.media_id,
    snapshotPosterUrl: row.snapshot_poster_url,
    snapshotTotalUnits: null,
    snapshotReleaseStatus: 'unknown',
    snapshotRuntimeMinutes: null,
  };
}

export const syncSnapshotMetaSchema = z.object({
  isDeleted: z.boolean(),
  serverEpoch: z.coerce.number().int().nonnegative(),
  maxRevision: z.coerce.number().int().nonnegative(),
  entryCount: z.coerce.number().int().nonnegative(),
  unitProgressCount: z.coerce.number().int().nonnegative(),
});
export type SyncSnapshotMeta = z.infer<typeof syncSnapshotMetaSchema>;

export const supabaseManualMediaRowSchema = z.object({
  id: z.string().min(1),
  kind: z.union([primaryMediaKindSchema, z.literal('manhua')]),
  tracking_format: trackingUnitTypeSchema,
  original_title: z.string(),
  total_units: z.number().int().nullable(),
  runtime_minutes: z.number().nullable(),
  release_status: mediaReleaseStatusSchema,
  created_at: z.string(),
  updated_at: z.string(),
});
export type SupabaseManualMediaRow = z.infer<typeof supabaseManualMediaRowSchema>;

export function mapSupabaseManualMediaRow(
  row: SupabaseManualMediaRow,
  scopeId: string,
): ManualMediaRecord {
  return {
    id: row.id,
    scopeId,
    kind: row.kind === 'manhua' ? 'manga' : row.kind,
    trackingFormat: row.tracking_format,
    title: row.original_title,
    totalUnits: row.total_units !== null && row.total_units > 0 ? row.total_units : null,
    runtimeMinutes:
      row.runtime_minutes !== null && row.runtime_minutes > 0 ? row.runtime_minutes : null,
    lastChapterLabel: null,
    releaseStatus: row.release_status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export type LibraryPullResult =
  | {
      readonly status: 'ok';
      readonly entries: readonly UserMediaEntry[];
      readonly unitProgress: readonly UnitProgressRecord[];
      readonly manualMedia?: readonly ManualMediaRecord[];
    }
  | {
      readonly status: 'aborted';
    }
  | {
      readonly status: 'accountDeleted';
      readonly kind: 'accountDeleted';
    }
  | {
      readonly status: 'error';
      readonly error: AppError;
    };

export interface LibraryPullAdapter {
  pullSnapshot(scopeId: string, signal?: AbortSignal): Promise<LibraryPullResult>;
}

export interface SupabasePullQueryResponse {
  readonly data: unknown;
  readonly error: unknown;
}

export interface SupabasePullQuery extends PromiseLike<SupabasePullQueryResponse> {
  eq?: (column: string, value: string | boolean) => SupabasePullQuery;
  order?: (column: string, options?: { readonly ascending?: boolean }) => SupabasePullQuery;
  range?: (from: number, to: number) => SupabasePullQuery;
  abortSignal?: (signal: AbortSignal) => PromiseLike<SupabasePullQueryResponse>;
}

export interface SupabaseLibraryPullClient {
  rpc?: (
    fn: 'get_account_sync_snapshot_meta',
  ) => SupabasePullQuery | PromiseLike<SupabasePullQueryResponse>;
  from(relation: 'user_media' | 'user_unit_progress' | 'media'): {
    select(columns: string): SupabasePullQuery;
  };
}

const USER_MEDIA_PULL_COLUMNS =
  'id, user_id, media_id, media_kind, tracking_format, status, score, is_favorite, private_note, show_in_showcase, active_run_id, run_count, chapter_progress_mode, chapter_counter, chapter_last_label, volume_count, episode_season_number, episode_number, is_manual, snapshot_title, snapshot_poster_url, revision, updated_at';

const USER_UNIT_PROGRESS_PULL_COLUMNS =
  'id, user_id, media_id, unit_id, run_id, unit_type, runtime_minutes, runtime_is_estimate, completed_at, undone_at, last_action_id';

const MANUAL_MEDIA_PULL_COLUMNS =
  'id, kind, tracking_format, original_title, total_units, runtime_minutes, release_status, created_at, updated_at';

const DEFAULT_PULL_PAGE_SIZE = 500;
const DEFAULT_MAX_CONSISTENCY_ATTEMPTS = 3;

function runQueryWithSignal(
  query: SupabasePullQuery | PromiseLike<SupabasePullQueryResponse>,
  signal: AbortSignal | undefined,
): PromiseLike<SupabasePullQueryResponse> {
  if (signal !== undefined && 'abortSignal' in query && typeof query.abortSignal === 'function') {
    return query.abortSignal(signal);
  }
  return query;
}

function isSignalAborted(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true;
}

function extractUserIdFromScope(scopeId: string): string {
  return scopeId.startsWith('user:') ? scopeId.slice('user:'.length) : scopeId;
}

function adaptTypedPullClient(client: TypedSupabaseClient): SupabaseLibraryPullClient {
  return {
    rpc: (fn) => client.rpc(fn),
    from: (relation) => ({
      select: (columns) => {
        if (relation === 'media') {
          let isManualFilter: boolean | undefined;
          let ownerUserIdFilter: string | undefined;
          let orderAsc = true;
          let rangeBounds: readonly [number, number] | undefined;

          const buildMediaQuery = () => {
            let query = client.from('media').select(columns);
            if (isManualFilter !== undefined) {
              query = query.eq('is_manual', isManualFilter);
            }
            if (ownerUserIdFilter !== undefined) {
              query = query.eq('owner_user_id', ownerUserIdFilter);
            }
            query = query.order('id', { ascending: orderAsc });
            if (rangeBounds !== undefined) {
              query = query.range(rangeBounds[0], rangeBounds[1]);
            }
            return query;
          };

          const wrapper: SupabasePullQuery = {
            eq: (col, val) => {
              if (col === 'is_manual' && typeof val === 'boolean') {
                isManualFilter = val;
              } else if (col === 'owner_user_id' && typeof val === 'string') {
                ownerUserIdFilter = val;
              }
              return wrapper;
            },
            order: (_col, opts) => {
              orderAsc = opts?.ascending ?? true;
              return wrapper;
            },
            range: (from, to) => {
              rangeBounds = [from, to];
              return wrapper;
            },
            abortSignal: (signal) => buildMediaQuery().abortSignal(signal),
            then: (onfulfilled, onrejected) => buildMediaQuery().then(onfulfilled, onrejected),
          };
          return wrapper;
        }

        let orderAsc = true;
        let rangeBounds: readonly [number, number] | undefined;

        const buildUserScopedQuery = () => {
          let query = client.from(relation).select(columns).order('id', { ascending: orderAsc });
          if (rangeBounds !== undefined) {
            query = query.range(rangeBounds[0], rangeBounds[1]);
          }
          return query;
        };

        const wrapper: SupabasePullQuery = {
          order: (_col, opts) => {
            orderAsc = opts?.ascending ?? true;
            return wrapper;
          },
          range: (from, to) => {
            rangeBounds = [from, to];
            return wrapper;
          },
          abortSignal: (signal) => buildUserScopedQuery().abortSignal(signal),
          then: (onfulfilled, onrejected) => buildUserScopedQuery().then(onfulfilled, onrejected),
        };
        return wrapper;
      },
    }),
  };
}

export interface SupabaseLibraryPullAdapterOptions {
  readonly pageSize?: number;
  readonly maxConsistencyAttempts?: number;
}

type FetchMetaOutcome =
  | { readonly status: 'ok'; readonly meta: SyncSnapshotMeta }
  | { readonly status: 'aborted' }
  | { readonly status: 'accountDeleted' }
  | { readonly status: 'error'; readonly error: AppError };

type FetchPagesOutcome =
  | { readonly status: 'ok'; readonly rows: readonly unknown[] }
  | { readonly status: 'aborted' }
  | { readonly status: 'accountDeleted' }
  | { readonly status: 'error'; readonly error: AppError };

export class SupabaseLibraryPullAdapter implements LibraryPullAdapter {
  private readonly client: SupabaseLibraryPullClient;
  private readonly pageSize: number;
  private readonly maxConsistencyAttempts: number;

  constructor(
    client: SupabaseLibraryPullClient | TypedSupabaseClient,
    options: SupabaseLibraryPullAdapterOptions = {},
  ) {
    this.client = 'auth' in client ? adaptTypedPullClient(client) : client;
    this.pageSize = Math.max(1, options.pageSize ?? DEFAULT_PULL_PAGE_SIZE);
    this.maxConsistencyAttempts = Math.max(
      1,
      options.maxConsistencyAttempts ?? DEFAULT_MAX_CONSISTENCY_ATTEMPTS,
    );
  }

  private async fetchSnapshotMeta(
    scopeId: string,
    signal: AbortSignal | undefined,
  ): Promise<FetchMetaOutcome> {
    if (isSignalAborted(signal)) {
      return { status: 'aborted' };
    }
    if (this.client.rpc === undefined) {
      return {
        status: 'error',
        error: createAppError({
          kind: 'network',
          messageKey: 'errors:network',
          retryable: true,
        }),
      };
    }

    let response: SupabasePullQueryResponse;
    try {
      response = await runQueryWithSignal(
        this.client.rpc('get_account_sync_snapshot_meta'),
        signal,
      );
    } catch (caught) {
      if (isSignalAborted(signal)) {
        return { status: 'aborted' };
      }
      const classified = classifySupabaseSyncError(caught, {
        field: 'pullSnapshot',
        serverRevision: 0,
      });
      if (classified.category === 'aborted') {
        return { status: 'aborted' };
      }
      if (classified.category === 'accountDeleted') {
        return { status: 'accountDeleted' };
      }
      if (classified.category === 'authError') {
        reportError('supabase-library-pull.metaAuthError', caught, { scopeId });
      }
      return { status: 'error', error: classified.appError };
    }

    if (isSignalAborted(signal)) {
      return { status: 'aborted' };
    }

    if (response.error !== null && response.error !== undefined) {
      const classified = classifySupabaseSyncError(response.error, {
        field: 'pullSnapshot',
        serverRevision: 0,
      });
      if (classified.category === 'aborted') {
        return { status: 'aborted' };
      }
      if (classified.category === 'accountDeleted') {
        return { status: 'accountDeleted' };
      }
      if (classified.category === 'authError') {
        reportError('supabase-library-pull.metaAuthError', response.error, { scopeId });
      }
      return { status: 'error', error: classified.appError };
    }

    const parsedMeta = syncSnapshotMetaSchema.safeParse(response.data);
    if (!parsedMeta.success) {
      reportError('supabase-library-pull.invalidSnapshotMeta', parsedMeta.error, { scopeId });
      return {
        status: 'error',
        error: createAppError({
          kind: 'network',
          messageKey: 'errors:network',
          retryable: true,
        }),
      };
    }

    if (parsedMeta.data.isDeleted) {
      return { status: 'accountDeleted' };
    }

    return { status: 'ok', meta: parsedMeta.data };
  }

  private async fetchPaginatedRows(
    scopeId: string,
    buildQuery: () => SupabasePullQuery,
    signal: AbortSignal | undefined,
  ): Promise<FetchPagesOutcome> {
    const collected: unknown[] = [];
    let pageIndex = 0;

    while (true) {
      if (isSignalAborted(signal)) {
        return { status: 'aborted' };
      }

      const from = pageIndex * this.pageSize;
      const to = from + this.pageSize - 1;
      let query = buildQuery();
      if (typeof query.order === 'function') {
        query = query.order('id', { ascending: true });
      }
      if (typeof query.range === 'function') {
        query = query.range(from, to);
      }

      let response: SupabasePullQueryResponse;
      try {
        response = await runQueryWithSignal(query, signal);
      } catch (caught) {
        if (isSignalAborted(signal)) {
          return { status: 'aborted' };
        }
        const classified = classifySupabaseSyncError(caught, {
          field: 'pullSnapshot',
          serverRevision: 0,
        });
        if (classified.category === 'aborted') {
          return { status: 'aborted' };
        }
        if (classified.category === 'accountDeleted') {
          return { status: 'accountDeleted' };
        }
        if (classified.category === 'authError') {
          reportError('supabase-library-pull.queryAuthError', caught, { scopeId });
        }
        return { status: 'error', error: classified.appError };
      }

      if (isSignalAborted(signal)) {
        return { status: 'aborted' };
      }

      if (response.error !== null && response.error !== undefined) {
        const classified = classifySupabaseSyncError(response.error, {
          field: 'pullSnapshot',
          serverRevision: 0,
        });
        if (classified.category === 'aborted') {
          return { status: 'aborted' };
        }
        if (classified.category === 'accountDeleted') {
          return { status: 'accountDeleted' };
        }
        if (classified.category === 'authError') {
          reportError('supabase-library-pull.queryAuthError', response.error, { scopeId });
        }
        return { status: 'error', error: classified.appError };
      }

      const pageRows = Array.isArray(response.data) ? response.data : [];
      collected.push(...pageRows);

      if (pageRows.length < this.pageSize) {
        break;
      }
      pageIndex += 1;
    }

    return { status: 'ok', rows: collected };
  }

  async pullSnapshot(scopeId: string, signal?: AbortSignal): Promise<LibraryPullResult> {
    if (isSignalAborted(signal)) {
      return { status: 'aborted' };
    }

    const userId = extractUserIdFromScope(scopeId);

    for (let attempt = 1; attempt <= this.maxConsistencyAttempts; attempt += 1) {
      const metaBefore = await this.fetchSnapshotMeta(scopeId, signal);
      if (metaBefore.status === 'aborted') {
        return { status: 'aborted' };
      }
      if (metaBefore.status === 'accountDeleted') {
        return { status: 'accountDeleted', kind: 'accountDeleted' };
      }
      if (metaBefore.status === 'error') {
        return { status: 'error', error: metaBefore.error };
      }

      const [mediaOutcome, unitsOutcome, manualOutcome] = await Promise.all([
        this.fetchPaginatedRows(
          scopeId,
          () => this.client.from('user_media').select(USER_MEDIA_PULL_COLUMNS),
          signal,
        ),
        this.fetchPaginatedRows(
          scopeId,
          () => this.client.from('user_unit_progress').select(USER_UNIT_PROGRESS_PULL_COLUMNS),
          signal,
        ),
        this.fetchPaginatedRows(
          scopeId,
          () => {
            let query = this.client.from('media').select(MANUAL_MEDIA_PULL_COLUMNS);
            if (typeof query.eq === 'function') {
              query = query.eq('is_manual', true);
            }
            if (typeof query.eq === 'function') {
              query = query.eq('owner_user_id', userId);
            }
            return query;
          },
          signal,
        ),
      ]);

      for (const outcome of [mediaOutcome, unitsOutcome, manualOutcome]) {
        if (outcome.status === 'aborted') {
          return { status: 'aborted' };
        }
        if (outcome.status === 'accountDeleted') {
          return { status: 'accountDeleted', kind: 'accountDeleted' };
        }
        if (outcome.status === 'error') {
          return { status: 'error', error: outcome.error };
        }
      }

      const metaAfter = await this.fetchSnapshotMeta(scopeId, signal);
      if (metaAfter.status === 'aborted') {
        return { status: 'aborted' };
      }
      if (metaAfter.status === 'accountDeleted') {
        return { status: 'accountDeleted', kind: 'accountDeleted' };
      }
      if (metaAfter.status === 'error') {
        return { status: 'error', error: metaAfter.error };
      }

      if (
        metaAfter.meta.maxRevision !== metaBefore.meta.maxRevision ||
        metaAfter.meta.serverEpoch !== metaBefore.meta.serverEpoch
      ) {
        if (attempt < this.maxConsistencyAttempts) {
          continue;
        }
        return {
          status: 'error',
          error: createAppError({
            kind: 'network',
            messageKey: 'errors:network',
            retryable: true,
          }),
        };
      }

      if (
        mediaOutcome.status !== 'ok' ||
        unitsOutcome.status !== 'ok' ||
        manualOutcome.status !== 'ok'
      ) {
        return {
          status: 'error',
          error: createAppError({
            kind: 'network',
            messageKey: 'errors:network',
            retryable: true,
          }),
        };
      }

      const parsedUnits = z
        .array(supabaseUnitProgressRowSchema)
        .safeParse(unitsOutcome.rows);
      if (!parsedUnits.success) {
        reportError('supabase-library-pull.invalidUnitRows', parsedUnits.error, { scopeId });
        return {
          status: 'error',
          error: createAppError({
            kind: 'network',
            messageKey: 'errors:network',
            retryable: true,
          }),
        };
      }

      const parsedEntries = z
        .array(supabaseUserMediaRowSchema)
        .safeParse(mediaOutcome.rows);
      if (!parsedEntries.success) {
        reportError('supabase-library-pull.invalidMediaRows', parsedEntries.error, { scopeId });
        return {
          status: 'error',
          error: createAppError({
            kind: 'network',
            messageKey: 'errors:network',
            retryable: true,
          }),
        };
      }

      const parsedManuals = z
        .array(supabaseManualMediaRowSchema)
        .safeParse(manualOutcome.rows);
      if (!parsedManuals.success) {
        reportError('supabase-library-pull.invalidManualRows', parsedManuals.error, { scopeId });
        return {
          status: 'error',
          error: createAppError({
            kind: 'network',
            messageKey: 'errors:network',
            retryable: true,
          }),
        };
      }

      const unitProgress = parsedUnits.data.map((row) => mapSupabaseUnitProgressRow(row, scopeId));
      const entries = parsedEntries.data.map((row) =>
        mapSupabaseUserMediaRow(row, scopeId, unitProgress),
      );
      const manualMedia = parsedManuals.data.map((row) =>
        mapSupabaseManualMediaRow(row, scopeId),
      );

      return {
        status: 'ok',
        entries,
        unitProgress,
        manualMedia,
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
  }
}

export function createDefaultLibraryPullAdapter(
  client?: TypedSupabaseClient | null,
): LibraryPullAdapter | null {
  if (client !== undefined) {
    return client === null ? null : new SupabaseLibraryPullAdapter(client);
  }
  const resolved = getSupabaseClient();
  return resolved === null ? null : new SupabaseLibraryPullAdapter(resolved);
}

export type PullAccountSnapshotResult =
  | {
      readonly status: 'applied';
      readonly scopeId: string;
      readonly appliedEntryCount: number;
      readonly skippedPendingMediaCount: number;
      readonly appliedUnitCount: number;
      readonly deletedEntryCount?: number;
    }
  | {
      readonly status: 'guestScope';
      readonly scopeId: string;
    }
  | {
      readonly status: 'aborted';
      readonly scopeId: string;
    }
  | {
      readonly status: 'accountDeleted';
      readonly kind: 'accountDeleted';
      readonly scopeId: string;
    }
  | {
      readonly status: 'authError';
      readonly scopeId: string;
      readonly error: AppError;
    }
  | {
      readonly status: 'networkError';
      readonly scopeId: string;
      readonly error: AppError;
    };

export async function pullAccountSnapshot(
  repo: LibraryRepository,
  scopeId: string,
  pullAdapter: LibraryPullAdapter,
  signal?: AbortSignal,
): Promise<PullAccountSnapshotResult> {
  if (isGuestScope(scopeId)) {
    return { status: 'guestScope', scopeId };
  }
  if (isSignalAborted(signal)) {
    return { status: 'aborted', scopeId };
  }

  let pullResult: LibraryPullResult;
  try {
    pullResult = await pullAdapter.pullSnapshot(scopeId, signal);
  } catch (caught) {
    if (isSignalAborted(signal)) {
      return { status: 'aborted', scopeId };
    }
    const classified = classifySupabaseSyncError(caught, {
      field: 'pullSnapshot',
      serverRevision: 0,
    });
    if (classified.category === 'aborted') {
      return { status: 'aborted', scopeId };
    }
    if (classified.category === 'accountDeleted') {
      return { status: 'accountDeleted', kind: 'accountDeleted', scopeId };
    }
    if (classified.category === 'authError') {
      return { status: 'authError', scopeId, error: classified.appError };
    }
    return { status: 'networkError', scopeId, error: classified.appError };
  }

  if (isSignalAborted(signal) || pullResult.status === 'aborted') {
    return { status: 'aborted', scopeId };
  }

  if (pullResult.status === 'accountDeleted') {
    return { status: 'accountDeleted', kind: 'accountDeleted', scopeId };
  }

  if (pullResult.status === 'error') {
    if (
      pullResult.error.kind === 'reauthRequired' ||
      pullResult.error.kind === 'unauthorized'
    ) {
      return { status: 'authError', scopeId, error: pullResult.error };
    }
    return { status: 'networkError', scopeId, error: pullResult.error };
  }

  const [pendingItems, conflictItems, beforeEntries] = await Promise.all([
    repo.listOutbox(scopeId, 'pending'),
    repo.listOutbox(scopeId, 'conflict'),
    repo.listEntries(scopeId),
  ]);

  if (isSignalAborted(signal)) {
    return { status: 'aborted', scopeId };
  }

  const protectedMediaIds = new Set<string>();
  for (const item of pendingItems) {
    protectedMediaIds.add(item.mediaId);
    protectedMediaIds.add(toSupabaseUuid(item.mediaId));
  }
  for (const item of conflictItems) {
    protectedMediaIds.add(item.mediaId);
    protectedMediaIds.add(toSupabaseUuid(item.mediaId));
  }

  const filteredEntries = pullResult.entries.filter(
    (entry) => !protectedMediaIds.has(entry.mediaId),
  );
  const filteredUnits = pullResult.unitProgress.filter(
    (unit) => !protectedMediaIds.has(unit.mediaId),
  );
  const filteredManualMedia = (pullResult.manualMedia ?? []).filter(
    (manual) => !protectedMediaIds.has(manual.id),
  );
  const skippedPendingMediaCount = pullResult.entries.length - filteredEntries.length;

  await repo.applyRemoteSnapshot(scopeId, filteredEntries, filteredUnits, filteredManualMedia, {
    reconcileDeletions: true,
    protectedMediaIds,
  });

  const remoteMediaIds = new Set(filteredEntries.map((entry) => entry.mediaId));
  const deletedEntryCount = beforeEntries.filter(
    (entry) =>
      entry.syncState === 'synced' &&
      !protectedMediaIds.has(entry.mediaId) &&
      !remoteMediaIds.has(entry.mediaId),
  ).length;

  return {
    status: 'applied',
    scopeId,
    appliedEntryCount: filteredEntries.length,
    skippedPendingMediaCount,
    appliedUnitCount: filteredUnits.length,
    deletedEntryCount,
  };
}
