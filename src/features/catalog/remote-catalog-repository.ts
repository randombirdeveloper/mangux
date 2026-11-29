import { z } from 'zod';
import { reportTechnicalHealthEvent } from '@/lib/observability';
import {
  primaryMediaKindSchema,
  providerCapabilityModeSchema,
  providerIdSchema,
  catalogMediaItemSchema,
  createAppError,
  type AppError,
  type CatalogMediaItem,
  type DiscoverSort,
  type PrimaryMediaKind,
  type ProviderId,
} from '@/types';
import {
  deduplicateCatalogItems,
  sanitizeCatalogMediaDetail,
  shouldStripProviderFields,
  type ContentLanguage,
} from './normalizer';
import {
  DEFAULT_LIVE_PROVIDER_CAPABILITIES,
  getEnabledDiscoveryCategories,
  getProviderAttributions,
  type CatalogMode,
  type ProviderAttribution,
  type ProviderCapabilityDescriptor,
} from './provider-registry';
import {
  CatalogRepositoryError,
  catalogFreshnessSchema,
  catalogPageResponseSchema,
  extractAppError,
  homeShelfSchema,
  isAbortError,
  mediaDetailResponseSchema,
  personDetailResponseSchema,
  type PersonDetailsRequest,
  type PersonDetailResponse,
  type CatalogFreshness,
  type CatalogPageResponse,
  type CatalogRepository,
  type DiscoverRequest,
  type HomeShelf,
  type HomeShelvesRequest,
  type HomeShelvesResponse,
  type MediaDetailResponse,
  type MediaDetailsRequest,
  type SearchRequest,
} from './repository';

export interface RemoteCatalogRepositoryConfig {
  readonly baseUrl: string;
  readonly apiKey?: string | undefined;
  readonly timeoutMs?: number | undefined;
  readonly fetchImpl?: typeof fetch | undefined;
  readonly capabilities?: readonly ProviderCapabilityDescriptor[] | undefined;
  readonly now?: (() => Date) | undefined;
}

const DEFAULT_TIMEOUT_MS = 8000;
const runtimeCapabilitiesSchema = z.object({
  providers: z.object({
    tmdb: providerCapabilityModeSchema,
    anilist: providerCapabilityModeSchema,
    kitsu: providerCapabilityModeSchema,
    mal: providerCapabilityModeSchema,
    mangaupdates: providerCapabilityModeSchema,
  }),
  operations: z.array(z.object({
    provider: providerIdSchema,
    searchKinds: z.array(primaryMediaKindSchema),
    discoveryKinds: z.array(primaryMediaKindSchema),
    detailKinds: z.array(primaryMediaKindSchema),
  })).optional(),
});
const NO_STORE_PATTERN = /\bno-store\b/i;
const HOME_MIN_SHELF_ITEMS = 6;
const HOME_MAX_SHELF_ITEMS = 12;
const HOME_MIN_FEATURED_ITEMS = 3;
const HOME_MAX_FEATURED_ITEMS = 5;

const REMOTE_CATEGORY_TITLE_KEYS: Readonly<Record<PrimaryMediaKind, string>> = {
  movie: 'catalog.shelves.movies',
  series: 'catalog.shelves.series',
  anime: 'catalog.shelves.anime',
  manga: 'catalog.shelves.manga',
  manhwa: 'catalog.shelves.manhwa',
  manhua: 'catalog.shelves.manhua',
};

interface SupplementalHomeSlot {
  readonly shelfId: string;
  readonly titleKey: string;
  readonly category: PrimaryMediaKind | null;
  readonly discoverCategory: PrimaryMediaKind | 'all';
  readonly sort: DiscoverSort;
  readonly timeWindow: 'day' | 'week' | 'season' | 'all' | null;
}

function buildSupplementalHomeSlots(
  enabledCategories: readonly PrimaryMediaKind[],
): readonly SupplementalHomeSlot[] {
  return [
    {
      shelfId: 'trending',
      titleKey: 'catalog.shelves.trending',
      category: null,
      discoverCategory: 'all',
      sort: 'trending',
      timeWindow: 'week',
    },
    ...enabledCategories.map(
      (category): SupplementalHomeSlot => ({
        shelfId: `discover:${category}:popular`,
        titleKey: REMOTE_CATEGORY_TITLE_KEYS[category],
        category,
        discoverCategory: category,
        sort: 'popular',
        timeWindow: null,
      }),
    ),
    {
      shelfId: 'top-rated',
      titleKey: 'catalog.shelves.topRated',
      category: null,
      discoverCategory: 'all',
      sort: 'topRated',
      timeWindow: 'all',
    },
  ];
}

function findMatchingRemoteShelfIndex(
  shelves: readonly HomeShelf[],
  slot: Pick<SupplementalHomeSlot, 'shelfId' | 'category' | 'sort'>,
): number {
  return shelves.findIndex(
    (shelf) =>
      shelf.id === slot.shelfId ||
      (shelf.category === slot.category && shelf.sort === slot.sort),
  );
}

function isFailedSupplementalSlot(
  slot: SupplementalHomeSlot,
  failedShelfIds: readonly string[],
): boolean {
  if (failedShelfIds.includes(slot.shelfId)) {
    return true;
  }
  if (slot.category === null) {
    return false;
  }
  const categoryToken = `:${slot.category}:`;
  return failedShelfIds.some(
    (id) =>
      id === slot.category ||
      id === `category-${slot.category}` ||
      id.includes(categoryToken),
  );
}

function getRemoteHomeShelfOrder(shelf: HomeShelf): number {
  if (shelf.id === 'trending' || (shelf.category === null && shelf.sort === 'trending')) {
    return 0;
  }
  if (shelf.id === 'popular' || (shelf.category === null && shelf.sort === 'popular')) {
    return 1;
  }
  switch (shelf.category) {
    case 'movie':
      return 2;
    case 'series':
      return 3;
    case 'anime':
      return 4;
    case 'manga':
      return 5;
    case 'manhwa':
      return 6;
    case 'manhua':
      return 7;
    case null:
      if (shelf.id === 'top-rated' || shelf.sort === 'topRated') {
        return 8;
      }
      return 9;
  }
}

function createAbortedRepositoryError(): CatalogRepositoryError {
  return new CatalogRepositoryError(
    createAppError({
      kind: 'aborted',
      messageKey: 'errors.requestAborted',
      retryable: false,
    }),
  );
}

const rawHomeEnvelopeSchema = z.object({
  featured: z.array(z.unknown()).default([]),
  shelves: z.array(z.unknown()).default([]),
  partial: z.boolean().default(false),
  failedShelfIds: z.array(z.string()).default([]),
  freshness: catalogFreshnessSchema,
});

const rawShelfIdProbeSchema = z.object({
  id: z.string().min(1),
});

const nestedErrorDetailSchema = z.object({
  kind: z.string().optional(),
  field: z.string().nullable().optional(),
  message: z.string().optional(),
  code: z.string().optional(),
  provider: z.string().optional(),
  operation: z.string().optional(),
});

const remoteErrorBodySchema = z.object({
  error: nestedErrorDetailSchema.optional(),
  code: z.string().optional(),
  kind: z.string().optional(),
  message: z.string().optional(),
  provider: z.string().optional(),
  operation: z.string().optional(),
  field: z.string().nullable().optional(),
});

interface ParsedRemoteErrorInfo {
  readonly kind: string | undefined;
  readonly code: string | undefined;
  readonly field: string | null;
  readonly message: string | undefined;
  readonly provider: string | undefined;
  readonly operation: string | undefined;
}

class StaleCursorConflictError extends CatalogRepositoryError {}

function extractRemoteErrorInfo(rawBody: unknown): ParsedRemoteErrorInfo | null {
  const parsed = remoteErrorBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return null;
  }
  const body = parsed.data;
  return {
    kind: body.error?.kind ?? body.kind,
    code: body.code ?? body.error?.code,
    field: body.error?.field ?? body.field ?? null,
    message: body.error?.message ?? body.message,
    provider: body.error?.provider ?? body.provider,
    operation: body.error?.operation ?? body.operation,
  };
}

function isStaleCursorSnapshot(info: ParsedRemoteErrorInfo | null): boolean {
  if (info === null) {
    return false;
  }
  const normalizedCode = (info.code ?? '').trim().toLowerCase();
  const normalizedMessage = (info.message ?? '').trim().toLowerCase();
  return normalizedCode === 'stale_cursor_snapshot' || normalizedMessage === 'stale_cursor_snapshot';
}

function appendLocaleQueryParams(query: URLSearchParams, contentLanguage: ContentLanguage): void {
  if (contentLanguage === 'original') {
    query.set('locale', 'en');
    query.set('titlePreference', 'original');
    return;
  }
  query.set('locale', contentLanguage);
}

export function parseRetryAfterHeader(headerValue: string | null, now: Date = new Date()): number | null {
  if (headerValue === null) {
    return null;
  }
  const trimmed = headerValue.trim();
  if (trimmed.length === 0) {
    return null;
  }
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number.parseInt(trimmed, 10);
    return Number.isFinite(seconds) && seconds >= 0 ? seconds : null;
  }
  const parsedDateMs = Date.parse(trimmed);
  if (Number.isNaN(parsedDateMs)) {
    return null;
  }
  const deltaSeconds = Math.ceil((parsedDateMs - now.getTime()) / 1000);
  return deltaSeconds > 0 ? deltaSeconds : 0;
}

function hasNoStoreDirective(cacheControl: string | null): boolean {
  if (cacheControl === null) {
    return false;
  }
  return NO_STORE_PATTERN.test(cacheControl);
}

function applyNoStoreToFreshness(
  freshness: CatalogFreshness,
  noStoreHeader: boolean,
): CatalogFreshness {
  if (!noStoreHeader && !freshness.noStore) {
    return freshness;
  }
  return {
    ...freshness,
    noStore: true,
    expiresAt: null,
  };
}

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, '');
}

function normalizeTelemetryEndpoint(path: string): string {
  if (path.startsWith('/v1/media/')) {
    return '/v1/media';
  }
  if (path.startsWith('/v1/people/')) {
    return '/v1/people';
  }
  return path;
}

function createValidationError(field: string | null): CatalogRepositoryError {
  return new CatalogRepositoryError(
    createAppError({
      kind: 'validation',
      messageKey: 'errors.invalidCatalogResponse',
      field,
      retryable: false,
    }),
  );
}

function invokeGlobalFetch(
  input: Parameters<typeof fetch>[0],
  init?: Parameters<typeof fetch>[1],
): ReturnType<typeof fetch> {
  return globalThis.fetch(input, init);
}

export class RemoteCatalogRepository implements CatalogRepository {
  readonly mode: CatalogMode = 'remote';
  private readonly baseUrl: string;
  private readonly apiKey: string | undefined;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private capabilities: readonly ProviderCapabilityDescriptor[];
  private readonly capabilityListeners = new Set<() => void>();
  private readonly now: () => Date;

  constructor(config: RemoteCatalogRepositoryConfig) {
    this.baseUrl = normalizeBaseUrl(config.baseUrl);
    this.apiKey = config.apiKey;
    this.timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.fetchImpl = config.fetchImpl ?? invokeGlobalFetch;
    this.capabilities = config.capabilities ?? DEFAULT_LIVE_PROVIDER_CAPABILITIES;
    this.now = config.now ?? (() => new Date());
  }

  getProviderCapabilities(): readonly ProviderCapabilityDescriptor[] {
    return this.capabilities;
  }

  subscribeProviderCapabilities(listener: () => void): () => void {
    this.capabilityListeners.add(listener);
    return () => this.capabilityListeners.delete(listener);
  }

  async refreshProviderCapabilities(): Promise<void> {
    try {
      const response = await this.requestJson('/v1/capabilities', new URLSearchParams());
      const parsed = runtimeCapabilitiesSchema.safeParse(response.data);
      if (!parsed.success) return;
      const modes = parsed.data.providers;
      const operations = parsed.data.operations ?? (modes.tmdb === 'disabled' ? [] : [{
        provider: 'tmdb' as const,
        searchKinds: ['movie', 'series'] as const,
        discoveryKinds: ['movie', 'series'] as const,
        detailKinds: ['movie', 'series'] as const,
      }]);
      const providerModes: Readonly<Record<ProviderId, keyof typeof modes | 'manual' | 'prototype'>> = {
        tmdb: 'tmdb', anilist: 'anilist', kitsu: 'kitsu', mal: 'mal', mangaupdates: 'mangaupdates', manual: 'manual', prototype: 'prototype',
      };
      this.capabilities = this.capabilities.map((capability) => {
        const modeKey = providerModes[capability.provider];
        if (modeKey === 'manual' || modeKey === 'prototype') return capability;
        const operation = operations.find((entry) => entry.provider === capability.provider);
        const searchKinds = operation?.searchKinds ?? [];
        const discoveryKinds = operation?.discoveryKinds ?? [];
        const detailKinds = operation?.detailKinds ?? [];
        return {
          ...capability,
          mode: modes[modeKey],
          categories: [...new Set([...searchKinds, ...discoveryKinds])],
          supportsSearch: searchKinds.length > 0,
          supportsLiveDiscovery: discoveryKinds.length > 0,
          supportsExternalIdLookup: detailKinds.length > 0,
          manualFallbackRecommended: searchKinds.length === 0,
        };
      });
      for (const listener of this.capabilityListeners) listener();
    } catch {
      return;
    }
  }

  getAttributions(): readonly ProviderAttribution[] {
    return getProviderAttributions(this.capabilities);
  }

  private async requestJson(
    path: string,
    query: URLSearchParams,
    signal?: AbortSignal,
  ): Promise<{ readonly data: unknown; readonly noStore: boolean }> {
    if (signal?.aborted) {
      throw new CatalogRepositoryError(
        createAppError({
          kind: 'aborted',
          messageKey: 'errors.requestAborted',
          retryable: false,
        }),
      );
    }

    const queryString = query.toString();
    const url = queryString.length > 0 ? `${this.baseUrl}${path}?${queryString}` : `${this.baseUrl}${path}`;
    const headers: Record<string, string> = {
      Accept: 'application/json',
    };
    if (this.apiKey !== undefined && this.apiKey.trim().length > 0) {
      const trimmedKey = this.apiKey.trim();
      headers.apikey = trimmedKey;
      headers.Authorization = `Bearer ${trimmedKey}`;
    }

    const controller = new AbortController();
    let timedOut = false;
    let callerAborted = false;

    const onCallerAbort = (): void => {
      callerAborted = true;
      controller.abort();
    };

    signal?.addEventListener('abort', onCallerAbort, { once: true });
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this.timeoutMs);

    const endpoint = normalizeTelemetryEndpoint(path);
    const startedAtMs = Date.now();

    let response: Response;
    try {
      const fetchFn = this.fetchImpl;
      response = await fetchFn(url, {
        method: 'GET',
        headers,
        signal: controller.signal,
      });
    } catch {
      if (callerAborted || signal?.aborted) {
        throw new CatalogRepositoryError(
          createAppError({
            kind: 'aborted',
            messageKey: 'errors.requestAborted',
            retryable: false,
          }),
        );
      }
      const durationMs = Math.max(0, Date.now() - startedAtMs);
      const errorKind = timedOut ? 'timeout' : 'network';
      reportTechnicalHealthEvent('catalog', 'api_latency', {
        endpoint,
        status: null,
        durationMs,
        ok: false,
      });
      reportTechnicalHealthEvent('catalog', 'api_error', {
        endpoint,
        status: null,
        durationMs,
        outcome: 'error',
        errorKind,
      });
      if (timedOut) {
        throw new CatalogRepositoryError(
          createAppError({
            kind: 'timeout',
            messageKey: 'errors.requestTimeout',
            retryable: true,
          }),
        );
      }
      throw new CatalogRepositoryError(
        createAppError({
          kind: 'network',
          messageKey: 'errors.networkUnavailable',
          retryable: true,
        }),
      );
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onCallerAbort);
    }

    const durationMs = Math.max(0, Date.now() - startedAtMs);

    if (!response.ok) {
      try {
        await this.throwHttpError(response);
      } catch (error) {
        const appError = extractAppError(error);
        reportTechnicalHealthEvent('catalog', 'api_latency', {
          endpoint,
          status: response.status,
          durationMs,
          ok: false,
        });
        reportTechnicalHealthEvent('catalog', 'api_error', {
          endpoint,
          status: response.status,
          durationMs,
          outcome: 'error',
          errorKind: appError.kind,
        });
        throw error;
      }
    }

    const noStore = hasNoStoreDirective(response.headers.get('cache-control'));

    let data: unknown;
    try {
      data = await response.json();
    } catch {
      reportTechnicalHealthEvent('catalog', 'api_latency', {
        endpoint,
        status: response.status,
        durationMs,
        ok: false,
      });
      reportTechnicalHealthEvent('catalog', 'api_error', {
        endpoint,
        status: response.status,
        durationMs,
        outcome: 'error',
        errorKind: 'validation',
      });
      throw createValidationError(null);
    }

    reportTechnicalHealthEvent('catalog', 'api_latency', {
      endpoint,
      status: response.status,
      durationMs,
      ok: true,
    });

    return { data, noStore };
  }

  private async throwHttpError(response: Response): Promise<never> {
    if (response.status === 429) {
      const retryAfterSeconds = parseRetryAfterHeader(
        response.headers.get('retry-after'),
        this.now(),
      );
      throw new CatalogRepositoryError(
        createAppError({
          kind: 'rateLimited',
          messageKey: 'errors.rateLimited',
          retryAfterSeconds,
          retryable: true,
        }),
      );
    }

    if (response.status === 401) {
      throw new CatalogRepositoryError(
        createAppError({
          kind: 'unauthorized',
          messageKey: 'errors.unauthorized',
          retryable: false,
        }),
      );
    }

    if (response.status === 404) {
      throw new CatalogRepositoryError(
        createAppError({
          kind: 'notFound',
          messageKey: 'errors.mediaNotFound',
          retryable: false,
        }),
      );
    }

    let rawErrorBody: unknown = null;
    try {
      rawErrorBody = await response.json();
    } catch {
      rawErrorBody = null;
    }
    const errorInfo = extractRemoteErrorInfo(rawErrorBody);

    if (response.status === 403) {
      if (
        errorInfo !== null &&
        (errorInfo.code === 'age_restricted' || errorInfo.kind === 'ageRestricted')
      ) {
        throw new CatalogRepositoryError(
          createAppError({
            kind: 'unauthorized',
            messageKey: 'errors:ageRestricted',
            retryable: false,
          }),
        );
      }
      throw new CatalogRepositoryError(
        createAppError({
          kind: 'unauthorized',
          messageKey: 'errors.unauthorized',
          retryable: false,
        }),
      );
    }

    if (response.status === 409) {
      const conflictError = createAppError({
        kind: 'conflict',
        messageKey: 'errors.conflict',
        field: errorInfo?.field ?? 'cursor',
        serverRevision: 0,
        retryable: false,
      });
      if (isStaleCursorSnapshot(errorInfo)) {
        throw new StaleCursorConflictError(conflictError, 'stale_cursor_snapshot');
      }
      throw new CatalogRepositoryError(conflictError);
    }

    if (response.status === 400 || response.status === 422) {
      throw new CatalogRepositoryError(
        createAppError({
          kind: 'validation',
          messageKey: 'errors.validationFailed',
          field: errorInfo?.field ?? null,
          retryable: false,
        }),
      );
    }

    if (
      response.status === 503 &&
      errorInfo !== null &&
      (errorInfo.code === 'provider_disabled' || errorInfo.kind === 'providerDisabled') &&
      errorInfo.provider !== undefined
    ) {
      throw new CatalogRepositoryError(
        createAppError({
          kind: 'providerDisabled',
          messageKey: 'errors.providerDisabled',
          provider: errorInfo.provider,
          retryable: false,
        }),
      );
    }

    if (
      response.status === 501 &&
      errorInfo !== null &&
      errorInfo.provider !== undefined &&
      errorInfo.operation !== undefined
    ) {
      throw new CatalogRepositoryError(
        createAppError({
          kind: 'unsupportedOperation',
          messageKey: 'errors.unsupportedOperation',
          provider: errorInfo.provider,
          operation: errorInfo.operation,
          retryable: false,
        }),
      );
    }

    if (response.status >= 500) {
      throw new CatalogRepositoryError(
        createAppError({
          kind: 'network',
          messageKey: 'errors.serverUnavailable',
          retryable: true,
        }),
      );
    }

    throw new CatalogRepositoryError(
      createAppError({
        kind: 'unknown',
        messageKey: 'errors.unexpected',
        retryable: false,
      }),
    );
  }

  private filterActiveItems(items: readonly CatalogMediaItem[]): CatalogMediaItem[] {
    const now = this.now();
    return deduplicateCatalogItems(
      items.filter((item) => !shouldStripProviderFields(item, { now })),
    );
  }

  async getHomeShelves(request: HomeShelvesRequest): Promise<HomeShelvesResponse> {
    const safeMode = request.safeMode ?? true;
    const query = new URLSearchParams();
    appendLocaleQueryParams(query, request.contentLanguage);
    query.set('region', request.region);
    query.set('safeMode', String(safeMode));

    const { data, noStore } = await this.requestJson('/v1/home', query, request.signal);
    const envelope = rawHomeEnvelopeSchema.safeParse(data);
    if (!envelope.success) {
      reportTechnicalHealthEvent('catalog', 'api_error', {
        endpoint: '/v1/home',
        outcome: 'error',
        errorKind: 'validation',
      });
      throw createValidationError('home');
    }

    const validFeatured: CatalogMediaItem[] = [];
    for (const rawItem of envelope.data.featured) {
      const parsedItem = catalogMediaItemSchema.safeParse(rawItem);
      if (parsedItem.success) {
        validFeatured.push(parsedItem.data);
      }
    }

    const failedShelfIds = [...envelope.data.failedShelfIds];
    const validShelves: HomeShelf[] = [];
    let partial = envelope.data.partial;

    for (let index = 0; index < envelope.data.shelves.length; index += 1) {
      const rawShelf = envelope.data.shelves[index];
      const parsedShelf = homeShelfSchema.safeParse(rawShelf);
      if (!parsedShelf.success) {
        const idProbe = rawShelfIdProbeSchema.safeParse(rawShelf);
        failedShelfIds.push(idProbe.success ? idProbe.data.id : `shelf-${index}`);
        partial = true;
        continue;
      }
      const activeItems = this.filterActiveItems(parsedShelf.data.items);
      if (activeItems.length === 0) {
        continue;
      }
      validShelves.push({
        ...parsedShelf.data,
        items: activeItems,
      });
    }

    let featured = this.filterActiveItems(validFeatured);
    let shelves = validShelves;
    let freshness = applyNoStoreToFreshness(envelope.data.freshness, noStore);

    const enabledCategories = getEnabledDiscoveryCategories(this.capabilities);
    if (enabledCategories.length > 0) {
      const candidateSlots = buildSupplementalHomeSlots(enabledCategories);
      const allowSparseBackfill = shelves.length === 0 || freshness.source === 'index';
      const missingOrSparseSlots = candidateSlots.filter((slot) => {
        if (isFailedSupplementalSlot(slot, failedShelfIds)) {
          return false;
        }
        const existingIndex = findMatchingRemoteShelfIndex(shelves, slot);
        if (existingIndex === -1) {
          return true;
        }
        if (!allowSparseBackfill) {
          return false;
        }
        const existingShelf = shelves[existingIndex];
        return existingShelf === undefined || existingShelf.items.length < HOME_MIN_SHELF_ITEMS;
      });

      if (missingOrSparseSlots.length > 0) {
        if (request.signal?.aborted) {
          throw createAbortedRepositoryError();
        }

        const settled = await Promise.allSettled(
          missingOrSparseSlots.map((slot) =>
            this.getDiscoverPage({
              category: slot.discoverCategory,
              genre: null,
              year: null,
              sort: slot.sort,
              cursor: null,
              pageSize: HOME_MAX_SHELF_ITEMS,
              contentLanguage: request.contentLanguage,
              region: request.region,
              safeMode,
              signal: request.signal,
            }),
          ),
        );

        if (request.signal?.aborted) {
          throw createAbortedRepositoryError();
        }

        const mergedShelves: HomeShelf[] = [...shelves];
        for (let index = 0; index < missingOrSparseSlots.length; index += 1) {
          const slot = missingOrSparseSlots[index];
          const outcome = settled[index];
          if (slot === undefined || outcome === undefined) {
            continue;
          }
          if (outcome.status === 'rejected') {
            if (isAbortError(outcome.reason)) {
              throw outcome.reason;
            }
            continue;
          }
          if (outcome.value.freshness.noStore) {
            freshness = applyNoStoreToFreshness(freshness, true);
          }

          const existingIndex = findMatchingRemoteShelfIndex(mergedShelves, slot);
          const existingShelf = existingIndex !== -1 ? mergedShelves[existingIndex] : undefined;
          const mergedItems = this.filterActiveItems([
            ...(existingShelf?.items ?? []),
            ...outcome.value.items,
          ]).slice(0, HOME_MAX_SHELF_ITEMS);
          const firstItem = mergedItems[0];
          if (firstItem === undefined) {
            continue;
          }

          if (existingShelf !== undefined) {
            mergedShelves[existingIndex] = {
              ...existingShelf,
              items: mergedItems,
              partial: existingShelf.partial || outcome.value.partial,
            };
          } else {
            mergedShelves.push({
              id: slot.shelfId,
              titleKey: slot.titleKey,
              category: slot.category,
              sort: slot.sort,
              items: mergedItems,
              partial: outcome.value.partial,
              provider: firstItem.provider,
              timeWindow: slot.timeWindow,
            });
          }
        }

        shelves = mergedShelves;
      }

      shelves = [...shelves].sort(
        (left, right) => getRemoteHomeShelfOrder(left) - getRemoteHomeShelfOrder(right),
      );

      if (featured.length < HOME_MIN_FEATURED_ITEMS && shelves.length > 0) {
        const shelfItems = shelves.flatMap((shelf) => shelf.items);
        const withBackdrop = shelfItems.filter((item) => item.backdropUrl !== null);
        const withoutBackdrop = shelfItems.filter((item) => item.backdropUrl === null);
        featured = this.filterActiveItems([...featured, ...withBackdrop, ...withoutBackdrop]).slice(
          0,
          HOME_MAX_FEATURED_ITEMS,
        );
      }
    }

    reportTechnicalHealthEvent('catalog', 'cache_usage', {
      endpoint: '/v1/home',
      source: freshness.source,
      noStore: freshness.noStore,
    });

    return {
      featured,
      shelves,
      partial: partial || failedShelfIds.length > 0,
      failedShelfIds,
      freshness,
    };
  }

  private async fetchDiscoverPage(request: DiscoverRequest): Promise<CatalogPageResponse> {
    const query = new URLSearchParams();
    if (request.category !== 'all') {
      query.set('kind', request.category);
    }
    query.set('sort', request.sort);
    appendLocaleQueryParams(query, request.contentLanguage);
    query.set('region', request.region);
    query.set('safeMode', String(request.safeMode ?? true));
    if (request.genre !== null && request.genre.trim().length > 0) {
      query.set('genre', request.genre);
    }
    if (request.year !== null) {
      query.set('year', String(request.year));
    }
    if (request.cursor !== null) {
      query.set('cursor', request.cursor);
    }
    if (request.pageSize !== undefined) {
      query.set('limit', String(request.pageSize));
    }

    const { data, noStore } = await this.requestJson('/v1/discover', query, request.signal);
    const parsed = catalogPageResponseSchema.safeParse(data);
    if (!parsed.success) {
      reportTechnicalHealthEvent('catalog', 'api_error', {
        endpoint: '/v1/discover',
        outcome: 'error',
        errorKind: 'validation',
      });
      throw createValidationError('discover');
    }

    const freshness = applyNoStoreToFreshness(parsed.data.freshness, noStore);
    reportTechnicalHealthEvent('catalog', 'cache_usage', {
      endpoint: '/v1/discover',
      source: freshness.source,
      noStore: freshness.noStore,
    });

    return {
      ...parsed.data,
      items: this.filterActiveItems(parsed.data.items),
      freshness,
    };
  }

  async getDiscoverPage(request: DiscoverRequest): Promise<CatalogPageResponse> {
    try {
      return await this.fetchDiscoverPage(request);
    } catch (error) {
      if (request.cursor !== null && error instanceof StaleCursorConflictError) {
        return this.fetchDiscoverPage({
          ...request,
          cursor: null,
        });
      }
      throw error;
    }
  }

  private async fetchSearchPage(request: SearchRequest): Promise<CatalogPageResponse> {
    const query = new URLSearchParams();
    query.set('q', request.query);
    if (request.category !== 'all') {
      query.set('kind', request.category);
    }
    appendLocaleQueryParams(query, request.contentLanguage);
    query.set('region', request.region);
    query.set('safeMode', String(request.safeMode ?? true));
    if (request.cursor !== null) {
      query.set('cursor', request.cursor);
    }
    if (request.pageSize !== undefined) {
      query.set('limit', String(request.pageSize));
    }

    const { data, noStore } = await this.requestJson('/v1/search', query, request.signal);
    const parsed = catalogPageResponseSchema.safeParse(data);
    if (!parsed.success) {
      reportTechnicalHealthEvent('catalog', 'api_error', {
        endpoint: '/v1/search',
        outcome: 'error',
        errorKind: 'validation',
      });
      throw createValidationError('search');
    }

    const freshness = applyNoStoreToFreshness(parsed.data.freshness, noStore);
    reportTechnicalHealthEvent('catalog', 'cache_usage', {
      endpoint: '/v1/search',
      source: freshness.source,
      noStore: freshness.noStore,
    });

    return {
      ...parsed.data,
      items: this.filterActiveItems(parsed.data.items),
      freshness,
    };
  }

  async search(request: SearchRequest): Promise<CatalogPageResponse> {
    try {
      return await this.fetchSearchPage(request);
    } catch (error) {
      if (request.cursor !== null && error instanceof StaleCursorConflictError) {
        return this.fetchSearchPage({
          ...request,
          cursor: null,
        });
      }
      throw error;
    }
  }

  async getPersonDetails(request: PersonDetailsRequest): Promise<PersonDetailResponse> {
    const query = new URLSearchParams({
      region: request.region,
      page: String(request.page ?? 1),
      safeMode: String(request.safeMode ?? true),
    });
    appendLocaleQueryParams(query, request.contentLanguage);
    const { data } = await this.requestJson(
      `/v1/people/${encodeURIComponent(request.provider)}/${encodeURIComponent(request.personId)}`,
      query, request.signal,
    );
    const parsed = personDetailResponseSchema.safeParse(data);
    if (!parsed.success || parsed.data.person.id !== request.personId || parsed.data.person.provider !== request.provider) {
      reportTechnicalHealthEvent('catalog', 'api_error', {
        endpoint: '/v1/people',
        outcome: 'error',
        errorKind: 'validation',
      });
      throw createValidationError('person');
    }
    return {
      person: {
        ...parsed.data.person,
        credits: parsed.data.person.credits.filter((credit) => !shouldStripProviderFields(credit.media, { now: this.now() })),
      },
    };
  }

  async getMediaDetails(request: MediaDetailsRequest): Promise<MediaDetailResponse> {
    const query = new URLSearchParams();
    appendLocaleQueryParams(query, request.contentLanguage);
    query.set('region', request.region);
    query.set('safeMode', String(request.safeMode ?? true));
    if (request.episodeRatings === 'imdb') {
      query.set('episodeRatings', 'imdb');
    }

    const encodedId = encodeURIComponent(request.mediaId);
    const { data, noStore } = await this.requestJson(
      `/v1/media/${encodedId}`,
      query,
      request.signal,
    );
    const parsed = mediaDetailResponseSchema.safeParse(data);
    if (!parsed.success) {
      reportTechnicalHealthEvent('catalog', 'api_error', {
        endpoint: '/v1/media',
        outcome: 'error',
        errorKind: 'validation',
      });
      throw createValidationError('media');
    }

    const freshness = applyNoStoreToFreshness(parsed.data.freshness, noStore);
    reportTechnicalHealthEvent('catalog', 'cache_usage', {
      endpoint: '/v1/media',
      source: freshness.source,
      noStore: freshness.noStore,
    });

    return {
      item: sanitizeCatalogMediaDetail(parsed.data.item, { now: this.now() }),
      freshness,
    };
  }
}

export interface FallbackCatalogRepositoryConfig {
  readonly primary: CatalogRepository;
  readonly fallback: CatalogRepository;
  readonly fallbackErrorKinds?: readonly AppError['kind'][] | undefined;
}

const DEFAULT_FALLBACK_ERROR_KINDS: readonly AppError['kind'][] = [
  'network',
  'timeout',
  'providerDisabled',
];

export class FallbackCatalogRepository implements CatalogRepository {
  readonly mode: CatalogMode;

  getPersonDetails(request: PersonDetailsRequest): Promise<PersonDetailResponse> {
    return request.provider === 'prototype'
      ? this.fallback.getPersonDetails(request)
      : this.primary.getPersonDetails(request);
  }
  private readonly primary: CatalogRepository;
  private readonly fallback: CatalogRepository;
  private readonly fallbackKinds: ReadonlySet<AppError['kind']>;

  constructor(config: FallbackCatalogRepositoryConfig) {
    this.primary = config.primary;
    this.fallback = config.fallback;
    this.mode = config.primary.mode;
    this.fallbackKinds = new Set(config.fallbackErrorKinds ?? DEFAULT_FALLBACK_ERROR_KINDS);
  }

  private shouldFallback(error: unknown): boolean {
    const appError = extractAppError(error);
    if (appError.kind === 'aborted') {
      return false;
    }
    return this.fallbackKinds.has(appError.kind);
  }

  async getHomeShelves(request: HomeShelvesRequest): Promise<HomeShelvesResponse> {
    try {
      return await this.primary.getHomeShelves(request);
    } catch (error) {
      if (this.shouldFallback(error)) {
        return this.fallback.getHomeShelves(request);
      }
      throw error;
    }
  }

  async getDiscoverPage(request: DiscoverRequest): Promise<CatalogPageResponse> {
    try {
      return await this.primary.getDiscoverPage(request);
    } catch (error) {
      if (this.shouldFallback(error)) {
        return this.fallback.getDiscoverPage(request);
      }
      throw error;
    }
  }

  async search(request: SearchRequest): Promise<CatalogPageResponse> {
    try {
      return await this.primary.search(request);
    } catch (error) {
      if (this.shouldFallback(error)) {
        return this.fallback.search(request);
      }
      throw error;
    }
  }

  async getMediaDetails(request: MediaDetailsRequest): Promise<MediaDetailResponse> {
    try {
      return await this.primary.getMediaDetails(request);
    } catch (error) {
      if (this.shouldFallback(error)) {
        return this.fallback.getMediaDetails(request);
      }
      throw error;
    }
  }

  getProviderCapabilities(): readonly ProviderCapabilityDescriptor[] {
    const primaryCapabilities = this.primary.getProviderCapabilities();
    const hasActivePrimary = primaryCapabilities.some(
      (capability) => capability.mode !== 'disabled' && capability.supportsLiveDiscovery,
    );
    return hasActivePrimary ? primaryCapabilities : this.fallback.getProviderCapabilities();
  }

  getAttributions(): readonly ProviderAttribution[] {
    const primaryAttributions = this.primary.getAttributions();
    return primaryAttributions.length > 0 ? primaryAttributions : this.fallback.getAttributions();
  }
}

export function createRemoteCatalogRepository(
  config: RemoteCatalogRepositoryConfig,
): RemoteCatalogRepository {
  return new RemoteCatalogRepository(config);
}

export function createFallbackCatalogRepository(
  config: FallbackCatalogRepositoryConfig,
): FallbackCatalogRepository {
  return new FallbackCatalogRepository(config);
}
