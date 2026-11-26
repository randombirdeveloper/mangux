import { z } from 'zod';
import { reportError } from '@/lib/observability';
import { isValidUuid } from '@/lib/storage';
import { getSupabaseClient, type TypedSupabaseClient } from '@/lib/supabase';
import {
  createAppError,
  mediaKindSchema,
  trackingStatusSchema,
  trackingUnitTypeSchema,
  type AppError,
  type ChapterProgressMode,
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
  abortSignal?: (signal: AbortSignal) => PromiseLike<SupabasePullQueryResponse>;
}

export interface SupabaseLibraryPullClient {
  from(relation: 'user_media' | 'user_unit_progress'): {
    select(columns: '*'): SupabasePullQuery;
  };
}

function runQueryWithSignal(
  query: SupabasePullQuery,
  signal: AbortSignal | undefined,
): PromiseLike<SupabasePullQueryResponse> {
  if (signal !== undefined && typeof query.abortSignal === 'function') {
    return query.abortSignal(signal);
  }
  return query;
}

function isSignalAborted(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true;
}

export class SupabaseLibraryPullAdapter implements LibraryPullAdapter {
  constructor(private readonly client: SupabaseLibraryPullClient) {}

  async pullSnapshot(scopeId: string, signal?: AbortSignal): Promise<LibraryPullResult> {
    if (isSignalAborted(signal)) {
      return { status: 'aborted' };
    }

    let mediaResponse: { data: unknown; error: unknown };
    let unitsResponse: { data: unknown; error: unknown };

    try {
      [mediaResponse, unitsResponse] = await Promise.all([
        runQueryWithSignal(this.client.from('user_media').select('*'), signal),
        runQueryWithSignal(this.client.from('user_unit_progress').select('*'), signal),
      ]);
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
      if (classified.category === 'authError') {
        reportError('supabase-library-pull.queryAuthError', caught, { scopeId });
      }
      return { status: 'error', error: classified.appError };
    }

    if (isSignalAborted(signal)) {
      return { status: 'aborted' };
    }

    const queryError = mediaResponse.error ?? unitsResponse.error;
    if (queryError !== null && queryError !== undefined) {
      const classified = classifySupabaseSyncError(queryError, {
        field: 'pullSnapshot',
        serverRevision: 0,
      });
      if (classified.category === 'aborted') {
        return { status: 'aborted' };
      }
      if (classified.category === 'authError') {
        reportError('supabase-library-pull.queryAuthError', queryError, { scopeId });
      }
      return { status: 'error', error: classified.appError };
    }

    const parsedUnits = z
      .array(supabaseUnitProgressRowSchema)
      .safeParse(unitsResponse.data ?? []);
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
      .safeParse(mediaResponse.data ?? []);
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

    const unitProgress = parsedUnits.data.map((row) => mapSupabaseUnitProgressRow(row, scopeId));
    const entries = parsedEntries.data.map((row) =>
      mapSupabaseUserMediaRow(row, scopeId, unitProgress),
    );

    return {
      status: 'ok',
      entries,
      unitProgress,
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
    if (classified.category === 'authError') {
      return { status: 'authError', scopeId, error: classified.appError };
    }
    return { status: 'networkError', scopeId, error: classified.appError };
  }

  if (isSignalAborted(signal) || pullResult.status === 'aborted') {
    return { status: 'aborted', scopeId };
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

  const [pendingItems, conflictItems] = await Promise.all([
    repo.listOutbox(scopeId, 'pending'),
    repo.listOutbox(scopeId, 'conflict'),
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

  if (
    filteredEntries.length > 0 ||
    filteredUnits.length > 0 ||
    filteredManualMedia.length > 0
  ) {
    await repo.applyRemoteSnapshot(scopeId, filteredEntries, filteredUnits, filteredManualMedia);
  }

  return {
    status: 'applied',
    scopeId,
    appliedEntryCount: filteredEntries.length,
    skippedPendingMediaCount,
    appliedUnitCount: filteredUnits.length,
  };
}
