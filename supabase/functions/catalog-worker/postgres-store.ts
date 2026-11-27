import { z } from 'zod';
import {
  catalogMediaKindSchema,
  catalogProviderIdSchema,
  discoverSortSchema,
  type CanonicalMediaDetail,
  type CanonicalMediaItem,
  type CatalogProviderId,
  type DiscoverSort,
} from '../_shared/catalog/index.ts';
import type { SupabaseRestClient } from '../_shared/supabase-admin.ts';
import type {
  CatalogWorkerJob,
  CatalogWorkerStore,
  CheckpointFailureInput,
  DeadLetterJobInput,
  ProviderCheckpointRecord,
  PurgeExecutionSummary,
} from './worker.ts';

const checkpointRowSchema = z.object({
  provider: catalogProviderIdSchema,
  operation: z.string().min(1),
  locale: z.string().min(2),
  region: z.string().min(2),
  cursor_value: z.string().nullable().optional(),
  window_start: z.string().nullable().optional(),
  window_end: z.string().nullable().optional(),
  last_content_hash: z.string().nullable().optional(),
  policy_version: z.number().int().nonnegative(),
});

const claimedJobRowSchema = z.object({
  checkpointId: z.string().min(1),
  provider: catalogProviderIdSchema,
  operation: z.string().min(1),
  locale: z.string().min(2),
  region: z.string().min(2),
  cursorValue: z.string().nullable().optional(),
  windowStartIso: z.string().nullable().optional(),
  windowEndIso: z.string().nullable().optional(),
  lastContentHash: z.string().nullable().optional(),
  policyVersion: z.number().int().nonnegative(),
  retryCount: z.number().int().nonnegative().default(0),
});

const providerItemRowSchema = z.object({
  external_id: z.string().min(1),
  content_hash: z.string().optional(),
  media_id: z.string().min(1).optional(),
});

const rpcUpsertResultSchema = z.object({
  upsertedCount: z.number().int().nonnegative().default(0),
});

const idRowSchema = z.object({
  id: z.string().min(1),
});

function buildInFilter(values: readonly string[]): string {
  const escaped = values.map((v) => `"${v.replaceAll('"', '\\"')}"`).join(',');
  return `in.(${escaped})`;
}

function chunkArray<T>(items: readonly T[], chunkSize: number): readonly (readonly T[])[] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    chunks.push(items.slice(i, i + chunkSize));
  }
  return chunks;
}

export class PostgresCatalogWorkerStore implements CatalogWorkerStore {
  private readonly client: SupabaseRestClient;

  constructor(client: SupabaseRestClient) {
    this.client = client;
  }

  public async claimNextJob(
    workerId: string,
    provider?: CatalogProviderId,
  ): Promise<CatalogWorkerJob | null> {
    const res = await this.client.rpc('claim_catalog_worker_job', {
      p_worker_id: workerId,
      p_provider: provider ?? null,
    });
    if (!res.ok || res.data === null) {
      return null;
    }
    const parsed = claimedJobRowSchema.safeParse(res.data);
    if (!parsed.success) {
      return null;
    }
    const row = parsed.data;
    const parts = row.operation.split(':');
    const attempt = Math.max(1, row.retryCount + 1);

    if (parts[0] === 'discover_slice') {
      const kindParsed = catalogMediaKindSchema.safeParse(parts[1]);
      const sortParsed = discoverSortSchema.safeParse(parts[2] ?? 'popular');
      if (!kindParsed.success || !sortParsed.success) {
        return null;
      }
      const parsedPage = Number.parseInt(row.cursorValue ?? '1', 10);
      const page = Number.isSafeInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1;
      return {
        jobKey: `${row.provider}:${row.operation}:${row.locale}:${row.region}:${page}`,
        operation: 'discover_slice',
        provider: row.provider,
        kind: kindParsed.data,
        sort: sortParsed.data,
        locale: row.locale,
        region: row.region.toUpperCase(),
        page,
        safeMode: true,
        attempt,
        maxAttempts: 5,
      };
    }

    if (parts[0] === 'changes_sync') {
      const kindParsed = catalogMediaKindSchema.safeParse(parts[1]);
      if (!kindParsed.success) {
        return null;
      }
      return {
        jobKey: `${row.provider}:${row.operation}:${row.locale}:${row.region}`,
        operation: 'changes_sync',
        provider: row.provider,
        kind: kindParsed.data,
        locale: row.locale,
        region: row.region.toUpperCase(),
        overlapHours: 2,
        maxWindowDays: 14,
        maxPages: 5,
        maxItemsPerRun: 100,
        attempt,
        maxAttempts: 5,
      };
    }

    return null;
  }

  public async getCheckpoint(params: {
    readonly provider: CatalogProviderId;
    readonly operation: string;
    readonly locale: string;
    readonly region: string;
  }): Promise<ProviderCheckpointRecord | null> {
    const query = [
      'select=provider,operation,locale,region,cursor_value,window_start,window_end,last_content_hash,policy_version',
      `provider=eq.${encodeURIComponent(params.provider)}`,
      `operation=eq.${encodeURIComponent(params.operation)}`,
      `locale=eq.${encodeURIComponent(params.locale.toLowerCase())}`,
      `region=eq.${encodeURIComponent(params.region.toUpperCase())}`,
      'limit=1',
    ].join('&');

    const res = await this.client.select('provider_checkpoints', query);
    if (!res.ok || !Array.isArray(res.data) || res.data.length === 0) {
      return null;
    }
    const parsed = checkpointRowSchema.safeParse(res.data[0]);
    if (!parsed.success) {
      return null;
    }
    const row = parsed.data;
    return {
      provider: row.provider,
      operation: row.operation,
      locale: row.locale,
      region: row.region,
      cursorValue: row.cursor_value ?? null,
      windowStartIso: row.window_start ?? null,
      windowEndIso: row.window_end ?? null,
      lastContentHash: row.last_content_hash ?? null,
      policyVersion: row.policy_version,
    };
  }

  public async getExistingContentHashes(
    provider: CatalogProviderId,
    externalIds: readonly string[],
  ): Promise<Readonly<Record<string, string>>> {
    const map: Record<string, string> = {};
    if (externalIds.length === 0) {
      return map;
    }
    const uniqueIds = Array.from(new Set(externalIds));
    for (const chunk of chunkArray(uniqueIds, 50)) {
      const query = [
        'select=external_id,content_hash',
        `provider=eq.${encodeURIComponent(provider)}`,
        `external_id=${encodeURIComponent(buildInFilter(chunk))}`,
      ].join('&');
      const res = await this.client.select('provider_items', query);
      if (!res.ok || !Array.isArray(res.data)) {
        continue;
      }
      for (const rawRow of res.data) {
        const parsed = providerItemRowSchema.safeParse(rawRow);
        if (parsed.success && parsed.data.content_hash !== undefined) {
          map[parsed.data.external_id] = parsed.data.content_hash;
        }
      }
    }
    return map;
  }

  public async commitDiscoverBatchWithCheckpoint(params: {
    readonly items: readonly { readonly item: CanonicalMediaItem; readonly contentHash: string }[];
    readonly orderedItems?: readonly {
      readonly item: CanonicalMediaItem;
      readonly contentHash: string;
    }[] | undefined;
    readonly shelfMediaIds?: readonly string[] | undefined;
    readonly shelfKey: string;
    readonly sort: DiscoverSort;
    readonly checkpoint: ProviderCheckpointRecord;
  }): Promise<{ readonly upsertedCount: number }> {
    const rpcRes = await this.client.rpc('commit_catalog_discover_batch', {
      p_items: params.items,
      p_shelf_key: null,
      p_sort: params.sort,
      p_checkpoint: params.checkpoint,
    });
    if (!rpcRes.ok) {
      throw new Error(`COMMIT_DISCOVER_BATCH_FAILED:${rpcRes.error}`);
    }

    const orderedEntries = params.orderedItems ?? params.items;
    const orderedExternalIds =
      params.shelfMediaIds ?? orderedEntries.map((entry) => entry.item.providerExternalId);

    if (params.shelfKey.trim().length > 0 && orderedExternalIds.length > 0) {
      const mediaIdByExtId = await this.resolveMediaIdsByExternalId(
        params.checkpoint.provider,
        orderedExternalIds,
      );

      const entryByExtId = new Map<string, CanonicalMediaItem>();
      for (const entry of orderedEntries) {
        entryByExtId.set(entry.item.providerExternalId, entry.item);
      }

      const pageNum = Number.parseInt(params.checkpoint.cursorValue ?? '1', 10);
      const rankOffset =
        Number.isSafeInteger(pageNum) && pageNum > 1 ? (pageNum - 1) * orderedExternalIds.length : 0;
      const snapshotVersion =
        params.checkpoint.lastContentHash ??
        params.checkpoint.windowEndIso ??
        new Date().toISOString();

      const shelfRows: Record<string, unknown>[] = [];
      for (let index = 0; index < orderedExternalIds.length; index += 1) {
        const extId = orderedExternalIds[index];
        if (extId === undefined) {
          continue;
        }
        const mediaId = mediaIdByExtId.get(extId);
        if (mediaId === undefined) {
          continue;
        }
        const item = entryByExtId.get(extId);
        shelfRows.push({
          shelf_key: params.shelfKey,
          kind: item?.kind ?? null,
          locale: params.checkpoint.locale.toLowerCase(),
          region: params.checkpoint.region.toUpperCase(),
          sort_mode: params.sort,
          time_window: null,
          provider: item?.provider ?? params.checkpoint.provider,
          media_id: mediaId,
          rank_position: rankOffset + index,
          snapshot_version: snapshotVersion,
          policy_version: item?.policyVersion ?? params.checkpoint.policyVersion,
          expires_at: item?.expiresAt ?? null,
        });
      }

      if (shelfRows.length > 0) {
        const shelfUpsertRes = await this.client.insert('discovery_shelves', shelfRows, {
          upsert: true,
          onConflict: 'shelf_key,locale,region,media_id',
        });
        if (!shelfUpsertRes.ok) {
          throw new Error(`UPSERT_DISCOVERY_SHELVES_FAILED:${shelfUpsertRes.error}`);
        }
      }
    }

    const parsed = rpcUpsertResultSchema.safeParse(rpcRes.data);
    return {
      upsertedCount: parsed.success ? parsed.data.upsertedCount : params.items.length,
    };
  }

  public async commitDetailBatchWithCheckpoint(params: {
    readonly details: readonly { readonly detail: CanonicalMediaDetail; readonly contentHash: string }[];
    readonly checkpoint: ProviderCheckpointRecord;
  }): Promise<{ readonly upsertedCount: number }> {
    const rpcRes = await this.client.rpc('commit_catalog_detail_batch', {
      p_details: params.details,
      p_checkpoint: params.checkpoint,
    });
    if (!rpcRes.ok) {
      throw new Error(`COMMIT_DETAIL_BATCH_FAILED:${rpcRes.error}`);
    }
    const parsed = rpcUpsertResultSchema.safeParse(rpcRes.data);
    return {
      upsertedCount: parsed.success ? parsed.data.upsertedCount : params.details.length,
    };
  }

  public async enqueueDeadLetter(input: DeadLetterJobInput): Promise<void> {
    const existingRes = await this.client.select(
      'catalog_dead_letter_jobs',
      `select=id&job_key=eq.${encodeURIComponent(input.jobKey)}&resolved_at=is.null&limit=1`,
    );

    if (
      existingRes.ok &&
      Array.isArray(existingRes.data) &&
      existingRes.data.length > 0
    ) {
      const parsedId = idRowSchema.safeParse(existingRes.data[0]);
      if (parsedId.success) {
        await this.client.update(
          'catalog_dead_letter_jobs',
          `id=eq.${encodeURIComponent(parsedId.data.id)}`,
          {
            job_payload: input.jobPayload,
            error_code: input.errorCode,
            error_message: input.errorMessage,
            attempt_count: input.attemptCount,
            failed_at: new Date().toISOString(),
          },
        );
        return;
      }
    }

    await this.client.insert('catalog_dead_letter_jobs', {
      job_key: input.jobKey,
      provider: input.provider,
      operation: input.operation,
      job_payload: input.jobPayload,
      error_code: input.errorCode,
      error_message: input.errorMessage,
      attempt_count: input.attemptCount,
      failed_at: new Date().toISOString(),
    });
  }

  public async recordCheckpointFailure(input: CheckpointFailureInput): Promise<void> {
    await this.client.insert(
      'provider_checkpoints',
      {
        provider: input.provider,
        operation: input.operation,
        locale: input.locale.toLowerCase(),
        region: input.region.toUpperCase(),
        policy_version: input.policyVersion,
        status: 'failed',
        retry_count: input.retryCount,
        next_retry_at: input.nextRetryAtIso,
      },
      {
        upsert: true,
        onConflict: 'provider,operation,locale,region',
      },
    );
  }

  public async purgeProviderContent(
    provider: CatalogProviderId,
    minPolicyVersion: number,
  ): Promise<PurgeExecutionSummary> {
    const nowIso = new Date().toISOString();
    const mediaPatchRes = await this.client.update(
      'media',
      `provider=eq.${encodeURIComponent(provider)}&is_manual=eq.false&is_tombstoned=eq.false&policy_version=lt.${minPolicyVersion}`,
      {
        is_tombstoned: true,
        tombstoned_at: nowIso,
      },
      { returning: true },
    );
    const tombstonedMediaCount =
      mediaPatchRes.ok && Array.isArray(mediaPatchRes.data) ? mediaPatchRes.data.length : 0;

    const shelfDeleteRes = await this.client.delete(
      'discovery_shelves',
      `provider=eq.${encodeURIComponent(provider)}&policy_version=lt.${minPolicyVersion}`,
      { returning: true },
    );
    const removedShelfCount =
      shelfDeleteRes.ok && Array.isArray(shelfDeleteRes.data) ? shelfDeleteRes.data.length : 0;

    const searchDeleteRes = await this.client.delete(
      'catalog_search',
      `provider=eq.${encodeURIComponent(provider)}&policy_version=lt.${minPolicyVersion}`,
      { returning: true },
    );
    const removedSearchCount =
      searchDeleteRes.ok && Array.isArray(searchDeleteRes.data) ? searchDeleteRes.data.length : 0;

    let removedHighlightCount = 0;
    const tombstonedMediaRes = await this.client.select(
      'media',
      `select=id&provider=eq.${encodeURIComponent(provider)}&is_manual=eq.false&is_tombstoned=eq.true`,
    );
    if (tombstonedMediaRes.ok && Array.isArray(tombstonedMediaRes.data)) {
      const ids: string[] = [];
      for (const raw of tombstonedMediaRes.data) {
        const parsed = idRowSchema.safeParse(raw);
        if (parsed.success) {
          ids.push(parsed.data.id);
        }
      }
      for (const chunk of chunkArray(ids, 50)) {
        const hlRes = await this.client.delete(
          'profile_highlights',
          `media_id=${encodeURIComponent(buildInFilter(chunk))}`,
          { returning: true },
        );
        if (hlRes.ok && Array.isArray(hlRes.data)) {
          removedHighlightCount += hlRes.data.length;
        }
      }
    }

    return {
      provider,
      minPolicyVersion,
      tombstonedMediaCount,
      removedShelfCount,
      removedSearchCount,
      removedHighlightCount,
    };
  }

  private async resolveMediaIdsByExternalId(
    provider: CatalogProviderId,
    externalIds: readonly string[],
  ): Promise<ReadonlyMap<string, string>> {
    const map = new Map<string, string>();
    const uniqueIds = Array.from(new Set(externalIds));
    for (const chunk of chunkArray(uniqueIds, 50)) {
      const query = [
        'select=external_id,media_id',
        `provider=eq.${encodeURIComponent(provider)}`,
        `external_id=${encodeURIComponent(buildInFilter(chunk))}`,
      ].join('&');
      const res = await this.client.select('provider_items', query);
      if (!res.ok || !Array.isArray(res.data)) {
        continue;
      }
      for (const rawRow of res.data) {
        const parsed = providerItemRowSchema.safeParse(rawRow);
        if (parsed.success && parsed.data.media_id !== undefined) {
          map.set(parsed.data.external_id, parsed.data.media_id);
        }
      }
    }
    return map;
  }
}
