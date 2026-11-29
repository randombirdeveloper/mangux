import { z } from 'zod';
import { reportError } from '@/lib/observability';
import { getSupabaseClient, type Json, type TypedSupabaseClient } from '@/lib/supabase';
import { createAppError } from '@/types';
import type {
  GuestMergeCommitPayload,
  GuestMergeCommitResult,
  GuestMergeRemoteAdapter,
} from './guest-merge';
import { classifySupabaseSyncError, toSupabaseUuid } from './supabase-library-pull';

const mergeGuestBatchResponseSchema = z.object({
  batchId: z.string().min(1),
  mergedCount: z.number().int().nonnegative(),
  conflictCount: z.number().int().nonnegative(),
  conflicts: z.array(z.unknown()),
  idempotentReplay: z.boolean().default(false),
});

function buildMergeBatchRpcPayload(payload: GuestMergeCommitPayload): Json {
  const entries: Json[] = payload.entries.map((entry) => {
    const resolution = payload.entryResolutions?.[entry.mediaId] ?? 'keep_guest';
    return {
      mediaId: toSupabaseUuid(entry.mediaId),
      mediaKind: entry.mediaKind,
      trackingFormat: entry.trackingFormat,
      status: entry.status,
      score: entry.score,
      isFavorite: entry.isFavorite,
      privateNote: entry.privateNote,
      showInShowcase: entry.showInShowcase,
      activeRunId: toSupabaseUuid(entry.activeRunId),
      runCount: entry.runCount,
      chapterProgressMode: entry.chapterProgress.mode,
      chapterCounter:
        entry.chapterProgress.mode === 'counter' ? entry.chapterProgress.chapterCount : 0,
      chapterLastLabel:
        entry.chapterProgress.mode === 'label' ? entry.chapterProgress.lastLabel : null,
      volumeCount: entry.chapterProgress.volumeCount,
      episodeSeasonNumber: entry.episodeProgress?.seasonNumber ?? null,
      episodeNumber: entry.episodeProgress?.episodeNumber ?? null,
      isManual: entry.isManual,
      snapshotTitle: entry.snapshotTitle,
      snapshotPosterUrl: entry.snapshotPosterUrl,
      externalRef: entry.mediaId,
      resolution,
    };
  });

  const unitProgress: Json[] = payload.unitProgress.map((unit) => ({
    mediaId: toSupabaseUuid(unit.mediaId),
    unitId: unit.unitId,
    runId: toSupabaseUuid(unit.runId),
    unitType: unit.unitType,
    runtimeMinutes: unit.runtimeMinutes,
    runtimeIsEstimate: unit.runtimeIsEstimate,
    completedAt: unit.completedAt,
    undoneAt: unit.undoneAt,
    actionId: toSupabaseUuid(unit.actionId),
  }));

  const manualMedia: Json[] = payload.manualMedia.map((manual) => ({
    id: toSupabaseUuid(manual.id),
    mediaId: toSupabaseUuid(manual.id),
    kind: manual.kind,
    trackingFormat: manual.trackingFormat,
    title: manual.title,
    totalUnits: manual.totalUnits,
    runtimeMinutes: manual.runtimeMinutes,
    lastChapterLabel: manual.lastChapterLabel,
    releaseStatus: manual.releaseStatus,
  }));

  return {
    entries,
    unitProgress,
    manualMedia,
  };
}

export interface SupabaseGuestMergeRpcResponse {
  readonly data: unknown;
  readonly error: unknown;
}

export interface SupabaseGuestMergeRpcClient {
  rpc(
    fn: 'merge_guest_batch',
    params: { readonly p_batch_id: string; readonly p_payload: Json },
  ): PromiseLike<SupabaseGuestMergeRpcResponse>;
}

export class SupabaseGuestMergeAdapter implements GuestMergeRemoteAdapter {
  constructor(private readonly client: SupabaseGuestMergeRpcClient) {}

  async commitBatch(payload: GuestMergeCommitPayload): Promise<GuestMergeCommitResult> {
    const pBatchId = toSupabaseUuid(payload.batchId);
    const pPayload = buildMergeBatchRpcPayload(payload);

    let rpcResult: { data: unknown; error: unknown };
    try {
      rpcResult = await this.client.rpc('merge_guest_batch', {
        p_batch_id: pBatchId,
        p_payload: pPayload,
      });
    } catch (caught) {
      const classified = classifySupabaseSyncError(caught, {
        field: 'batchId',
        serverRevision: 0,
      });
      if (classified.category === 'authError' || classified.category === 'payloadMismatch') {
        reportError('supabase-guest-merge-adapter.rpcThrow', caught, {
          batchId: payload.batchId,
          category: classified.category,
        });
      }
      return {
        status: 'failed',
        error: classified.appError,
      };
    }

    if (rpcResult.error !== null && rpcResult.error !== undefined) {
      const classified = classifySupabaseSyncError(rpcResult.error, {
        field: 'batchId',
        serverRevision: 0,
      });
      if (classified.category === 'authError' || classified.category === 'payloadMismatch') {
        reportError('supabase-guest-merge-adapter.rpcError', rpcResult.error, {
          batchId: payload.batchId,
          category: classified.category,
        });
      }
      return {
        status: 'failed',
        error: classified.appError,
      };
    }

    const parsed = mergeGuestBatchResponseSchema.safeParse(rpcResult.data);
    if (!parsed.success) {
      reportError('supabase-guest-merge-adapter.invalidResponse', parsed.error, {
        batchId: payload.batchId,
      });
      return {
        status: 'failed',
        error: createAppError({
          kind: 'network',
          messageKey: 'errors:network',
          retryable: true,
        }),
      };
    }

    if (parsed.data.conflictCount > 0) {
      reportError('supabase-guest-merge-adapter.conflicts', parsed.data.conflicts, {
        batchId: payload.batchId,
        conflictCount: parsed.data.conflictCount,
      });
      return {
        status: 'failed',
        error: createAppError({
          kind: 'conflict',
          messageKey: 'errors:conflict',
          field: 'guestMerge',
          serverRevision: 0,
          retryable: false,
        }),
      };
    }

    return {
      status: 'committed',
      batchId: payload.batchId,
      alreadyApplied: parsed.data.idempotentReplay,
      committedEntries: payload.entries,
      committedUnits: payload.unitProgress,
      committedManualMedia: payload.manualMedia,
    };
  }
}

export function createDefaultGuestMergeRemoteAdapter(
  client?: TypedSupabaseClient | null,
): GuestMergeRemoteAdapter | null {
  if (client !== undefined) {
    return client === null ? null : new SupabaseGuestMergeAdapter(client);
  }
  const resolved = getSupabaseClient();
  return resolved === null ? null : new SupabaseGuestMergeAdapter(resolved);
}
