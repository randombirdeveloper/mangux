import { z } from 'zod';
import {
  canPersistToIndex,
  catalogMediaKindSchema,
  catalogProviderIdSchema,
  discoverSortSchema,
  isKindAllowedByPolicy,
  isProviderEnabled,
  type CanonicalMediaDetail,
  type CanonicalMediaItem,
  type CatalogError,
  type CatalogMediaKind,
  type CatalogProviderId,
  type DiscoverSort,
  type ProviderPort,
} from '../_shared/catalog/index.ts';

const MAX_CHANGES_WINDOW_DAYS = 14;
const DEFAULT_OVERLAP_HOURS = 2;
const DEFAULT_MAX_ATTEMPTS = 5;
const BASE_BACKOFF_SECONDS = 5;
const MAX_BACKOFF_SECONDS = 300;
const DEFAULT_CHANGES_MAX_PAGES = 5;
const DEFAULT_CHANGES_MAX_ITEMS = 100;
const STRIPPED_HASH_FIELDS = new Set(['expiresAt', 'fetchedAt', 'lastCheckedAt']);

export const catalogWorkerJobSchema = z.discriminatedUnion('operation', [
  z.object({
    jobKey: z.string().min(1),
    operation: z.literal('discover_slice'),
    provider: catalogProviderIdSchema,
    kind: catalogMediaKindSchema,
    sort: discoverSortSchema,
    locale: z.string().min(2),
    region: z.string().length(2),
    page: z.number().int().positive(),
    safeMode: z.boolean().default(true),
    attempt: z.number().int().positive().default(1),
    maxAttempts: z.number().int().positive().default(DEFAULT_MAX_ATTEMPTS),
  }),
  z.object({
    jobKey: z.string().min(1),
    operation: z.literal('changes_sync'),
    provider: catalogProviderIdSchema,
    kind: catalogMediaKindSchema,
    locale: z.string().min(2),
    region: z.string().length(2),
    overlapHours: z.number().int().min(1).max(24).default(DEFAULT_OVERLAP_HOURS),
    maxWindowDays: z.number().int().min(1).max(MAX_CHANGES_WINDOW_DAYS).default(MAX_CHANGES_WINDOW_DAYS),
    maxPages: z.number().int().min(1).max(50).default(DEFAULT_CHANGES_MAX_PAGES),
    maxItemsPerRun: z.number().int().min(1).max(500).default(DEFAULT_CHANGES_MAX_ITEMS),
    attempt: z.number().int().positive().default(1),
    maxAttempts: z.number().int().positive().default(DEFAULT_MAX_ATTEMPTS),
  }),
  z.object({
    jobKey: z.string().min(1),
    operation: z.literal('policy_purge'),
    provider: catalogProviderIdSchema,
    minPolicyVersion: z.number().int().positive(),
  }),
]);

export type CatalogWorkerJob = z.infer<typeof catalogWorkerJobSchema>;

export interface ProviderCheckpointRecord {
  readonly provider: CatalogProviderId;
  readonly operation: string;
  readonly locale: string;
  readonly region: string;
  readonly cursorValue: string | null;
  readonly windowStartIso: string | null;
  readonly windowEndIso: string | null;
  readonly lastContentHash: string | null;
  readonly policyVersion: number;
}

export interface CheckpointFailureInput {
  readonly provider: CatalogProviderId;
  readonly operation: string;
  readonly locale: string;
  readonly region: string;
  readonly policyVersion: number;
  readonly retryCount: number;
  readonly nextRetryAtIso: string | null;
}

export interface DeadLetterJobInput {
  readonly jobKey: string;
  readonly provider: CatalogProviderId;
  readonly operation: string;
  readonly jobPayload: CatalogWorkerJob;
  readonly errorCode: string;
  readonly errorMessage: string;
  readonly attemptCount: number;
}

export interface PurgeExecutionSummary {
  readonly provider: CatalogProviderId;
  readonly minPolicyVersion: number;
  readonly tombstonedMediaCount: number;
  readonly removedShelfCount: number;
  readonly removedSearchCount: number;
  readonly removedHighlightCount: number;
}

export interface CatalogWorkerStore {
  getCheckpoint(params: {
    readonly provider: CatalogProviderId;
    readonly operation: string;
    readonly locale: string;
    readonly region: string;
  }): Promise<ProviderCheckpointRecord | null>;
  getExistingContentHashes(
    provider: CatalogProviderId,
    externalIds: readonly string[],
  ): Promise<Readonly<Record<string, string>>>;
  commitDiscoverBatchWithCheckpoint(params: {
    readonly items: readonly { readonly item: CanonicalMediaItem; readonly contentHash: string }[];
    readonly orderedItems?: readonly {
      readonly item: CanonicalMediaItem;
      readonly contentHash: string;
    }[] | undefined;
    readonly shelfMediaIds?: readonly string[] | undefined;
    readonly shelfKey: string;
    readonly sort: DiscoverSort;
    readonly checkpoint: ProviderCheckpointRecord;
  }): Promise<{ readonly upsertedCount: number }>;
  commitDetailBatchWithCheckpoint(params: {
    readonly details: readonly { readonly detail: CanonicalMediaDetail; readonly contentHash: string }[];
    readonly checkpoint: ProviderCheckpointRecord;
  }): Promise<{ readonly upsertedCount: number }>;
  enqueueDeadLetter(input: DeadLetterJobInput): Promise<void>;
  recordCheckpointFailure?(input: CheckpointFailureInput): Promise<void>;
  purgeProviderContent(
    provider: CatalogProviderId,
    minPolicyVersion: number,
  ): Promise<PurgeExecutionSummary>;
}

export interface CatalogWorkerDeps {
  readonly providers: Readonly<Partial<Record<CatalogProviderId, ProviderPort>>>;
  readonly store: CatalogWorkerStore;
  readonly nowProvider?: (() => number) | undefined;
  readonly randomProvider?: (() => number) | undefined;
}

export type CatalogWorkerResult =
  | {
      readonly status: 'completed';
      readonly jobKey: string;
      readonly upsertedCount: number;
      readonly skippedUnchangedCount: number;
      readonly failedItemCount?: number | undefined;
      readonly revalidationTriggered: boolean;
    }
  | {
      readonly status: 'skipped_disabled';
      readonly jobKey: string;
      readonly provider: CatalogProviderId;
    }
  | {
      readonly status: 'retry_scheduled';
      readonly jobKey: string;
      readonly retryAfterSeconds: number;
      readonly nextAttempt: number;
      readonly errorKind: CatalogError['kind'];
    }
  | {
      readonly status: 'dead_lettered';
      readonly jobKey: string;
      readonly errorKind: CatalogError['kind'];
    }
  | {
      readonly status: 'purged';
      readonly jobKey: string;
      readonly summary: PurgeExecutionSummary;
    };

function canonicalizeForHash(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((entry) => canonicalizeForHash(entry));
  }
  if (typeof value === 'object' && value !== null) {
    const sorted: Record<string, unknown> = {};
    const keys = Object.keys(value).sort((a, b) => a.localeCompare(b));
    for (const key of keys) {
      if (STRIPPED_HASH_FIELDS.has(key)) {
        continue;
      }
      const propVal: unknown = Reflect.get(value, key);
      if (propVal === undefined) {
        continue;
      }
      sorted[key] = canonicalizeForHash(propVal);
    }
    return sorted;
  }
  return value;
}

export async function computeCanonicalContentHash(input: unknown): Promise<string> {
  const serialized = JSON.stringify(canonicalizeForHash(input));
  const bytes = new TextEncoder().encode(serialized);
  if (typeof crypto !== 'undefined' && crypto.subtle !== undefined) {
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    const view = new Uint8Array(digest);
    return Array.from(view, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  let hash = 2166136261;
  for (const byte of bytes) {
    hash ^= byte;
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function computeBoundedBackoffSeconds(
  attempt: number,
  randomValue: number,
): number {
  const exponential = Math.min(
    MAX_BACKOFF_SECONDS,
    BASE_BACKOFF_SECONDS * Math.pow(2, Math.max(0, attempt - 1)),
  );
  const clampedRandom = Math.max(0, Math.min(1, randomValue));
  const jitterFactor = 0.75 + clampedRandom * 0.5;
  return Math.max(1, Math.min(MAX_BACKOFF_SECONDS, Math.round(exponential * jitterFactor)));
}

function formatDateYmd(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function resolveCheckpointOperation(
  job: Extract<CatalogWorkerJob, { operation: 'discover_slice' | 'changes_sync' }>,
): string {
  if (job.operation === 'discover_slice') {
    return `discover_slice:${job.kind}:${job.sort}`;
  }
  return `changes_sync:${job.kind}`;
}

async function handleProviderFailure(
  job: Extract<CatalogWorkerJob, { operation: 'discover_slice' | 'changes_sync' }>,
  error: CatalogError,
  policyVersion: number,
  nowMs: number,
  deps: CatalogWorkerDeps,
): Promise<CatalogWorkerResult> {
  if (error.kind === 'providerDisabled') {
    return {
      status: 'skipped_disabled',
      jobKey: job.jobKey,
      provider: job.provider,
    };
  }

  const checkpointOperation = resolveCheckpointOperation(job);

  if (error.kind === 'rateLimited') {
    if (job.attempt >= job.maxAttempts) {
      await deps.store.enqueueDeadLetter({
        jobKey: job.jobKey,
        provider: job.provider,
        operation: job.operation,
        jobPayload: job,
        errorCode: 'RATE_LIMIT_EXHAUSTED',
        errorMessage: 'Provider rate limit retries exhausted',
        attemptCount: job.attempt,
      });
      await deps.store.recordCheckpointFailure?.({
        provider: job.provider,
        operation: checkpointOperation,
        locale: job.locale,
        region: job.region,
        policyVersion,
        retryCount: job.attempt,
        nextRetryAtIso: null,
      });
      return {
        status: 'dead_lettered',
        jobKey: job.jobKey,
        errorKind: error.kind,
      };
    }
    const randomValue = deps.randomProvider !== undefined ? deps.randomProvider() : Math.random();
    const fallbackDelay = computeBoundedBackoffSeconds(job.attempt, randomValue);
    const retryAfterSeconds =
      error.retryAfterSeconds !== null
        ? Math.max(1, Math.min(3600, error.retryAfterSeconds))
        : fallbackDelay;

    await deps.store.recordCheckpointFailure?.({
      provider: job.provider,
      operation: checkpointOperation,
      locale: job.locale,
      region: job.region,
      policyVersion,
      retryCount: job.attempt,
      nextRetryAtIso: new Date(nowMs + retryAfterSeconds * 1000).toISOString(),
    });

    return {
      status: 'retry_scheduled',
      jobKey: job.jobKey,
      retryAfterSeconds,
      nextAttempt: job.attempt + 1,
      errorKind: error.kind,
    };
  }

  if (error.retryable && job.attempt < job.maxAttempts) {
    const randomValue = deps.randomProvider !== undefined ? deps.randomProvider() : Math.random();
    const retryAfterSeconds = computeBoundedBackoffSeconds(job.attempt, randomValue);
    await deps.store.recordCheckpointFailure?.({
      provider: job.provider,
      operation: checkpointOperation,
      locale: job.locale,
      region: job.region,
      policyVersion,
      retryCount: job.attempt,
      nextRetryAtIso: new Date(nowMs + retryAfterSeconds * 1000).toISOString(),
    });
    return {
      status: 'retry_scheduled',
      jobKey: job.jobKey,
      retryAfterSeconds,
      nextAttempt: job.attempt + 1,
      errorKind: error.kind,
    };
  }

  await deps.store.enqueueDeadLetter({
    jobKey: job.jobKey,
    provider: job.provider,
    operation: job.operation,
    jobPayload: job,
    errorCode: error.kind.toUpperCase(),
    errorMessage: `Permanent or exhausted failure: ${error.kind}`,
    attemptCount: job.attempt,
  });
  await deps.store.recordCheckpointFailure?.({
    provider: job.provider,
    operation: checkpointOperation,
    locale: job.locale,
    region: job.region,
    policyVersion,
    retryCount: job.attempt,
    nextRetryAtIso: null,
  });

  return {
    status: 'dead_lettered',
    jobKey: job.jobKey,
    errorKind: error.kind,
  };
}

export async function runCatalogWorkerJob(
  job: CatalogWorkerJob,
  deps: CatalogWorkerDeps,
): Promise<CatalogWorkerResult> {
  const nowMs = deps.nowProvider !== undefined ? deps.nowProvider() : Date.now();

  if (job.operation === 'policy_purge') {
    const summary = await deps.store.purgeProviderContent(job.provider, job.minPolicyVersion);
    return {
      status: 'purged',
      jobKey: job.jobKey,
      summary,
    };
  }

  const provider = deps.providers[job.provider];
  if (provider === undefined) {
    return {
      status: 'skipped_disabled',
      jobKey: job.jobKey,
      provider: job.provider,
    };
  }

  const policy = provider.getPolicy();
  if (!isProviderEnabled(policy) || !isKindAllowedByPolicy(policy, job.kind) || !canPersistToIndex(policy)) {
    return {
      status: 'skipped_disabled',
      jobKey: job.jobKey,
      provider: job.provider,
    };
  }

  if (job.operation === 'discover_slice') {
    const discoverResult = await provider.getDiscoverPage({
      kind: job.kind,
      sort: job.sort,
      locale: job.locale,
      region: job.region,
      page: job.page,
      safeMode: job.safeMode,
    });

    if (!discoverResult.ok) {
      return handleProviderFailure(job, discoverResult.error, policy.policyVersion, nowMs, deps);
    }

    const externalIds = discoverResult.data.items.map((item) => item.providerExternalId);
    const existingHashes = await deps.store.getExistingContentHashes(job.provider, externalIds);

    const changedEntries: { readonly item: CanonicalMediaItem; readonly contentHash: string }[] = [];
    const orderedEntries: { readonly item: CanonicalMediaItem; readonly contentHash: string }[] = [];
    let skippedUnchangedCount = 0;

    for (const item of discoverResult.data.items) {
      const contentHash = await computeCanonicalContentHash(item);
      orderedEntries.push({ item, contentHash });
      if (existingHashes[item.providerExternalId] === contentHash) {
        skippedUnchangedCount += 1;
        continue;
      }
      changedEntries.push({ item, contentHash });
    }

    const batchHash = await computeCanonicalContentHash(externalIds);

    const commit = await deps.store.commitDiscoverBatchWithCheckpoint({
      items: changedEntries,
      orderedItems: orderedEntries,
      shelfMediaIds: externalIds,
      shelfKey: `${job.provider}:${job.kind}:${job.sort}`,
      sort: job.sort,
      checkpoint: {
        provider: job.provider,
        operation: `discover_slice:${job.kind}:${job.sort}`,
        locale: job.locale,
        region: job.region,
        cursorValue: String(job.page),
        windowStartIso: null,
        windowEndIso: new Date(nowMs).toISOString(),
        lastContentHash: batchHash,
        policyVersion: policy.policyVersion,
      },
    });

    return {
      status: 'completed',
      jobKey: job.jobKey,
      upsertedCount: commit.upsertedCount,
      skippedUnchangedCount,
      revalidationTriggered: false,
    };
  }

  const checkpoint = await deps.store.getCheckpoint({
    provider: job.provider,
    operation: `changes_sync:${job.kind}`,
    locale: job.locale,
    region: job.region,
  });

  const maxWindowMs = job.maxWindowDays * 24 * 60 * 60 * 1000;
  const overlapMs = job.overlapHours * 60 * 60 * 1000;
  const prevEndMs =
    checkpoint?.windowEndIso !== null && checkpoint?.windowEndIso !== undefined
      ? Date.parse(checkpoint.windowEndIso)
      : Number.NaN;

  let revalidationTriggered = false;
  let windowStartMs = nowMs - 24 * 60 * 60 * 1000;
  if (!Number.isNaN(prevEndMs)) {
    if (nowMs - prevEndMs > maxWindowMs) {
      revalidationTriggered = true;
      windowStartMs = nowMs - maxWindowMs;
    } else {
      windowStartMs = Math.max(0, prevEndMs - overlapMs);
    }
  }

  const startDate = formatDateYmd(windowStartMs);
  const endDate = formatDateYmd(nowMs);
  const maxPages = job.maxPages ?? DEFAULT_CHANGES_MAX_PAGES;
  const maxItemsPerRun = job.maxItemsPerRun ?? DEFAULT_CHANGES_MAX_ITEMS;

  const changedIdsSet = new Set<string>();
  const changedIds: string[] = [];

  for (let page = 1; page <= maxPages; page += 1) {
    const changesResult = await provider.getChanges({
      kind: job.kind,
      startDate,
      endDate,
      page,
    });

    if (!changesResult.ok) {
      if (page === 1) {
        return handleProviderFailure(job, changesResult.error, policy.policyVersion, nowMs, deps);
      }
      break;
    }

    for (const entry of changesResult.data.items) {
      if (entry.adult || changedIdsSet.has(entry.externalId)) {
        continue;
      }
      changedIdsSet.add(entry.externalId);
      changedIds.push(entry.externalId);
      if (changedIds.length >= maxItemsPerRun) {
        break;
      }
    }

    if (page >= changesResult.data.totalPages || changedIds.length >= maxItemsPerRun) {
      break;
    }
  }

  const existingHashes = await deps.store.getExistingContentHashes(job.provider, changedIds);

  const hydratedDetails: { readonly detail: CanonicalMediaDetail; readonly contentHash: string }[] = [];
  let skippedUnchangedCount = 0;
  let failedItemCount = 0;

  for (const externalId of changedIds) {
    const detailKind: CatalogMediaKind = job.kind;
    try {
      const detailResult = await provider.getDetails({
        externalId,
        kind: detailKind,
        locale: job.locale,
        region: job.region,
      });
      if (!detailResult.ok) {
        if (detailResult.error.kind === 'providerDisabled') {
          return {
            status: 'skipped_disabled',
            jobKey: job.jobKey,
            provider: job.provider,
          };
        }
        failedItemCount += 1;
        continue;
      }
      const contentHash = await computeCanonicalContentHash(detailResult.data);
      if (existingHashes[externalId] === contentHash) {
        skippedUnchangedCount += 1;
        continue;
      }
      hydratedDetails.push({ detail: detailResult.data, contentHash });
    } catch {
      failedItemCount += 1;
    }
  }

  const batchHash = await computeCanonicalContentHash(changedIds);
  const commit = await deps.store.commitDetailBatchWithCheckpoint({
    details: hydratedDetails,
    checkpoint: {
      provider: job.provider,
      operation: `changes_sync:${job.kind}`,
      locale: job.locale,
      region: job.region,
      cursorValue: endDate,
      windowStartIso: new Date(windowStartMs).toISOString(),
      windowEndIso: new Date(nowMs).toISOString(),
      lastContentHash: batchHash,
      policyVersion: policy.policyVersion,
    },
  });

  return {
    status: 'completed',
    jobKey: job.jobKey,
    upsertedCount: commit.upsertedCount,
    skippedUnchangedCount,
    failedItemCount,
    revalidationTriggered,
  };
}
