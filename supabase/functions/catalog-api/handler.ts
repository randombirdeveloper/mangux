import { z } from 'zod';
import {
  buildCatalogCacheKey,
  canCacheSurface,
  canPersistToIndex,
  CatalogCacheStore,
  catalogMediaKindSchema,
  computeEffectiveTtlSeconds,
  discoverSortSchema,
  isKindAllowedByPolicy,
  isProviderEnabled,
  SingleFlightGroup,
  type CanonicalMediaDetail,
  type CanonicalMediaItem,
  type CatalogFreshness,
  type CatalogMediaKind,
  type CatalogProviderId,
  type DiscoverSort,
  type ProviderPolicy,
  type ProviderPort,
} from '../_shared/catalog/index';

const MAX_PAGE_SIZE = 40;
const DEFAULT_PAGE_SIZE = 20;
const DEFAULT_FALLBACK_MIN_RESULTS = 5;
const DEFAULT_LIVE_FALLBACK_TIMEOUT_MS = 1200;

const localeSchema = z
  .string()
  .regex(/^[a-zA-Z]{2}(?:-[a-zA-Z]{2})?$/)
  .default('tr');

const regionSchema = z
  .string()
  .regex(/^[a-zA-Z]{2}$/)
  .default('TR');

const booleanQuerySchema = z
  .enum(['true', 'false', '1', '0'])
  .optional()
  .transform((value) => {
    if (value === undefined) {
      return true;
    }
    return value === 'true' || value === '1';
  });

const limitQuerySchema = z
  .string()
  .optional()
  .transform((value) => {
    if (value === undefined || value.trim().length === 0) {
      return DEFAULT_PAGE_SIZE;
    }
    const parsed = Number.parseInt(value, 10);
    return Number.isNaN(parsed) ? -1 : parsed;
  })
  .pipe(z.number().int().min(1).max(MAX_PAGE_SIZE));

const yearQuerySchema = z
  .string()
  .optional()
  .transform((value) => {
    if (value === undefined || value.trim().length === 0) {
      return undefined;
    }
    const parsed = Number.parseInt(value, 10);
    return Number.isNaN(parsed) ? -1 : parsed;
  })
  .pipe(z.number().int().min(1800).max(2200).optional());

const homeQuerySchema = z.object({
  locale: localeSchema,
  region: regionSchema,
  safeMode: booleanQuerySchema,
});

const discoverQuerySchema = z.object({
  kind: catalogMediaKindSchema.optional(),
  genre: z.string().min(1).max(40).optional(),
  year: yearQuerySchema,
  sort: discoverSortSchema.default('popular'),
  locale: localeSchema,
  region: regionSchema,
  safeMode: booleanQuerySchema,
  limit: limitQuerySchema,
  cursor: z.string().min(1).max(512).optional(),
});

const searchQuerySchema = z.object({
  q: z.string().trim().min(1).max(120),
  kind: catalogMediaKindSchema.optional(),
  locale: localeSchema,
  region: regionSchema,
  safeMode: booleanQuerySchema,
  limit: limitQuerySchema,
  cursor: z.string().min(1).max(512).optional(),
});

const detailQuerySchema = z.object({
  locale: localeSchema,
  region: regionSchema,
  safeMode: booleanQuerySchema,
});

const opaqueCursorSchema = z.object({
  v: z.literal(1),
  offset: z.number().int().nonnegative(),
  filterHash: z.string().min(1),
  source: z.string().min(1),
  sort: z.string().min(1),
  snapshotVersion: z.string().min(1),
});

export type OpaqueCursorPayload = z.infer<typeof opaqueCursorSchema>;

export interface CatalogHomeShelf {
  readonly shelfKey: string;
  readonly kind: CatalogMediaKind | null;
  readonly sort: DiscoverSort;
  readonly timeWindow: string | null;
  readonly items: readonly CanonicalMediaItem[];
  readonly partial: boolean;
}

export interface CatalogHomePayload {
  readonly featured: readonly CanonicalMediaItem[];
  readonly shelves: readonly CatalogHomeShelf[];
  readonly snapshotVersion: string;
  readonly freshness: CatalogFreshness;
  readonly partial: boolean;
  readonly attributions: readonly string[];
  readonly noStore: boolean;
}

export interface CatalogListPayload {
  readonly items: readonly CanonicalMediaItem[];
  readonly nextCursor: string | null;
  readonly freshness: CatalogFreshness;
  readonly partial: boolean;
  readonly snapshotVersion: string;
  readonly attributions: readonly string[];
  readonly noStore: boolean;
}

export interface CatalogDetailPayload {
  readonly item: CanonicalMediaDetail;
  readonly freshness: CatalogFreshness;
  readonly attributions: readonly string[];
  readonly noStore: boolean;
}

export interface CatalogIndexQueryResult {
  readonly items: readonly CanonicalMediaItem[];
  readonly totalCount: number;
  readonly snapshotVersion: string;
  readonly partial?: boolean;
}

export interface CatalogIndexRepository {
  getHomeShelves(params: {
    readonly locale: string;
    readonly region: string;
    readonly safeMode: boolean;
  }): Promise<{
    readonly featured: readonly CanonicalMediaItem[];
    readonly shelves: readonly CatalogHomeShelf[];
    readonly snapshotVersion: string;
    readonly partial: boolean;
  }>;
  discover(params: {
    readonly kind?: CatalogMediaKind | undefined;
    readonly genre?: string | undefined;
    readonly year?: number | undefined;
    readonly sort: DiscoverSort;
    readonly locale: string;
    readonly region: string;
    readonly safeMode: boolean;
    readonly offset: number;
    readonly limit: number;
  }): Promise<CatalogIndexQueryResult>;
  search(params: {
    readonly query: string;
    readonly kind?: CatalogMediaKind | undefined;
    readonly locale: string;
    readonly region: string;
    readonly safeMode: boolean;
    readonly offset: number;
    readonly limit: number;
  }): Promise<CatalogIndexQueryResult>;
  getMediaById(params: {
    readonly id: string;
    readonly locale: string;
    readonly region: string;
    readonly safeMode: boolean;
  }): Promise<CanonicalMediaDetail | null>;
  upsertLiveItems?(items: readonly CanonicalMediaItem[]): Promise<void>;
}

export interface CatalogApiDeps {
  readonly indexRepository: CatalogIndexRepository;
  readonly liveProviders?: readonly ProviderPort[] | undefined;
  readonly policies?: Readonly<Partial<Record<CatalogProviderId, ProviderPolicy>>> | undefined;
  readonly cache?: CatalogCacheStore<unknown> | undefined;
  readonly singleFlight?: SingleFlightGroup<Response> | undefined;
  readonly fallbackMinResults?: number | undefined;
  readonly liveFallbackTimeoutMs?: number | undefined;
  readonly nowProvider?: (() => number) | undefined;
}

function encodeBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  const base64 =
    typeof btoa === 'function' ? btoa(binary) : Buffer.from(bytes).toString('base64');
  return base64.replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function decodeBase64Url(input: string): string | null {
  if (!/^[A-Za-z0-9_-]+$/.test(input)) {
    return null;
  }
  try {
    const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), '=');
    if (typeof atob === 'function') {
      const binary = atob(padded);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
      return new TextDecoder().decode(bytes);
    }
    return Buffer.from(padded, 'base64').toString('utf8');
  } catch {
    return null;
  }
}

export function encodeOpaqueCursor(payload: OpaqueCursorPayload): string {
  return encodeBase64Url(JSON.stringify(payload));
}

export function decodeOpaqueCursor(
  raw: string,
  expectedBinding: {
    readonly filterHash: string;
    readonly source: string;
    readonly sort: string;
    readonly snapshotVersion?: string | undefined;
  },
): OpaqueCursorPayload | null {
  const decoded = decodeBase64Url(raw);
  if (decoded === null) {
    return null;
  }
  try {
    const parsedJson: unknown = JSON.parse(decoded);
    const parsed = opaqueCursorSchema.safeParse(parsedJson);
    if (!parsed.success) {
      return null;
    }
    const cursor = parsed.data;
    if (
      cursor.filterHash !== expectedBinding.filterHash ||
      cursor.source !== expectedBinding.source ||
      cursor.sort !== expectedBinding.sort
    ) {
      return null;
    }
    if (
      expectedBinding.snapshotVersion !== undefined &&
      cursor.snapshotVersion !== expectedBinding.snapshotVersion
    ) {
      return null;
    }
    return cursor;
  } catch {
    return null;
  }
}

function buildFilterHash(parts: Readonly<Record<string, string | number | boolean | undefined>>): string {
  const sorted = Object.entries(parts)
    .filter((entry) => entry[1] !== undefined)
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([key, value]) => `${key}=${String(value)}`)
    .join('&');
  return encodeBase64Url(sorted || 'none');
}

function collectAttributions(items: readonly CanonicalMediaItem[]): string[] {
  const set = new Set<string>();
  for (const item of items) {
    if (item.attribution !== null && item.attribution.trim().length > 0) {
      set.add(item.attribution);
    }
  }
  return Array.from(set);
}

function deduplicateItems(items: readonly CanonicalMediaItem[]): CanonicalMediaItem[] {
  const seenIds = new Set<string>();
  const seenExternal = new Set<string>();
  const result: CanonicalMediaItem[] = [];
  for (const item of items) {
    const extKey = `${item.provider}:${item.providerExternalId}`;
    if (seenIds.has(item.id) || seenExternal.has(extKey)) {
      continue;
    }
    seenIds.add(item.id);
    seenExternal.add(extKey);
    result.push(item);
  }
  return result;
}

function jsonResponse(
  body: unknown,
  status: number,
  cacheControl: string,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl,
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

function resolveAnyNoStore(
  items: readonly CanonicalMediaItem[],
  policies: Readonly<Partial<Record<CatalogProviderId, ProviderPolicy>>> | undefined,
): boolean {
  if (policies === undefined) {
    return false;
  }
  for (const item of items) {
    const policy = policies[item.provider];
    if (policy !== undefined && policy.noStore) {
      return true;
    }
  }
  return false;
}

function selectSingleLiveProvider(
  providers: readonly ProviderPort[] | undefined,
  kind: CatalogMediaKind | undefined,
): ProviderPort | null {
  if (providers === undefined) {
    return null;
  }
  for (const provider of providers) {
    const policy = provider.getPolicy();
    if (!isProviderEnabled(policy)) {
      continue;
    }
    if (kind === undefined) {
      return provider;
    }
    if (isKindAllowedByPolicy(policy, kind)) {
      return provider;
    }
  }
  return null;
}

function computeAggregatePolicyVersion(
  policies: Readonly<Partial<Record<CatalogProviderId, ProviderPolicy>>> | undefined,
): number {
  if (policies === undefined) {
    return 1;
  }
  let maxVersion = 1;
  for (const policy of Object.values(policies)) {
    if (policy !== undefined && policy.policyVersion > maxVersion) {
      maxVersion = policy.policyVersion;
    }
  }
  return maxVersion;
}

function readQueryRecord(url: URL): Record<string, string> {
  const record: Record<string, string> = {};
  url.searchParams.forEach((value, key) => {
    record[key] = value;
  });
  return record;
}

export async function handleCatalogRequest(
  request: Request,
  deps: CatalogApiDeps,
): Promise<Response> {
  if (request.method !== 'GET') {
    return jsonResponse(
      { error: { kind: 'validation', message: 'METHOD_NOT_ALLOWED' } },
      405,
      'no-store',
    );
  }

  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '');
  const queryRecord = readQueryRecord(url);
  const policyVersion = computeAggregatePolicyVersion(deps.policies);

  if (path === '/v1/home') {
    const parsed = homeQuerySchema.safeParse(queryRecord);
    if (!parsed.success) {
      return jsonResponse(
        { error: { kind: 'validation', message: 'INVALID_HOME_QUERY' } },
        400,
        'no-store',
      );
    }

    const cacheKey = buildCatalogCacheKey({
      provider: 'index',
      endpoint: '/v1/home',
      locale: parsed.data.locale,
      region: parsed.data.region,
      params: {},
      safeMode: parsed.data.safeMode,
      policyVersion,
    });

    const cached = deps.cache?.get(cacheKey, policyVersion);
    if (cached !== undefined && cached.hit && cached.value !== null) {
      return jsonResponse(cached.value, 200, 'public, max-age=900');
    }

    const executeHome = async (): Promise<Response> => {
      const home = await deps.indexRepository.getHomeShelves({
        locale: parsed.data.locale,
        region: parsed.data.region,
        safeMode: parsed.data.safeMode,
      });
      const allItems = [
        ...home.featured,
        ...home.shelves.flatMap((shelf) => shelf.items),
      ];
      const noStore = resolveAnyNoStore(allItems, deps.policies);
      const payload: CatalogHomePayload = {
        featured: deduplicateItems(home.featured),
        shelves: home.shelves.map((shelf) => ({
          ...shelf,
          items: deduplicateItems(shelf.items),
        })),
        snapshotVersion: home.snapshotVersion,
        freshness: 'fresh',
        partial: home.partial,
        attributions: collectAttributions(allItems),
        noStore,
      };
      if (!noStore && deps.cache !== undefined) {
        deps.cache.set(cacheKey, payload, {
          provider: 'index',
          policyVersion,
          ttlSeconds: 900,
          noStore: false,
        });
      }
      return jsonResponse(payload, 200, noStore ? 'no-store' : 'public, max-age=900');
    };

    if (deps.singleFlight !== undefined) {
      const response = await deps.singleFlight.run(cacheKey, executeHome);
      return response.clone();
    }
    return executeHome();
  }

  if (path === '/v1/discover') {
    const parsed = discoverQuerySchema.safeParse(queryRecord);
    if (!parsed.success) {
      return jsonResponse(
        { error: { kind: 'validation', message: 'INVALID_DISCOVER_QUERY' } },
        400,
        'no-store',
      );
    }

    const filterHash = buildFilterHash({
      kind: parsed.data.kind,
      genre: parsed.data.genre,
      year: parsed.data.year,
      locale: parsed.data.locale.toLowerCase(),
      region: parsed.data.region.toUpperCase(),
      safeMode: parsed.data.safeMode,
    });

    let offset = 0;
    let cursorSnapshotVersion: string | undefined;
    if (parsed.data.cursor !== undefined) {
      const decodedCursor = decodeOpaqueCursor(parsed.data.cursor, {
        filterHash,
        source: 'index',
        sort: parsed.data.sort,
      });
      if (decodedCursor === null) {
        return jsonResponse(
          { error: { kind: 'validation', message: 'INVALID_CURSOR' } },
          400,
          'no-store',
        );
      }
      offset = decodedCursor.offset;
      cursorSnapshotVersion = decodedCursor.snapshotVersion;
    }

    const cacheKey = buildCatalogCacheKey({
      provider: 'index',
      endpoint: '/v1/discover',
      locale: parsed.data.locale,
      region: parsed.data.region,
      params: {
        kind: parsed.data.kind,
        genre: parsed.data.genre,
        year: parsed.data.year,
        sort: parsed.data.sort,
        limit: parsed.data.limit,
        offset,
      },
      safeMode: parsed.data.safeMode,
      policyVersion,
    });

    const cached = deps.cache?.get(cacheKey, policyVersion);
    if (cached !== undefined && cached.hit && cached.value !== null) {
      return jsonResponse(cached.value, 200, 'public, max-age=3600');
    }

    const result = await deps.indexRepository.discover({
      kind: parsed.data.kind,
      genre: parsed.data.genre,
      year: parsed.data.year,
      sort: parsed.data.sort,
      locale: parsed.data.locale,
      region: parsed.data.region,
      safeMode: parsed.data.safeMode,
      offset,
      limit: parsed.data.limit,
    });

    if (
      cursorSnapshotVersion !== undefined &&
      cursorSnapshotVersion !== result.snapshotVersion
    ) {
      return jsonResponse(
        { error: { kind: 'validation', message: 'STALE_CURSOR_SNAPSHOT' } },
        409,
        'no-store',
      );
    }

    const deduped = deduplicateItems(result.items);
    const nextOffset = offset + deduped.length;
    const nextCursor =
      nextOffset < result.totalCount
        ? encodeOpaqueCursor({
            v: 1,
            offset: nextOffset,
            filterHash,
            source: 'index',
            sort: parsed.data.sort,
            snapshotVersion: result.snapshotVersion,
          })
        : null;

    const noStore = resolveAnyNoStore(deduped, deps.policies);
    const ttlSeconds = deduped.length === 0 ? 60 : parsed.data.sort === 'trending' ? 900 : 3600;
    const payload: CatalogListPayload = {
      items: deduped,
      nextCursor,
      freshness: 'fresh',
      partial: result.partial === true,
      snapshotVersion: result.snapshotVersion,
      attributions: collectAttributions(deduped),
      noStore,
    };

    if (!noStore && deps.cache !== undefined) {
      deps.cache.set(cacheKey, payload, {
        provider: 'index',
        policyVersion,
        ttlSeconds,
        noStore: false,
      });
    }

    return jsonResponse(
      payload,
      200,
      noStore ? 'no-store' : `public, max-age=${ttlSeconds}`,
    );
  }

  if (path === '/v1/search') {
    const parsed = searchQuerySchema.safeParse(queryRecord);
    if (!parsed.success) {
      return jsonResponse(
        { error: { kind: 'validation', message: 'INVALID_SEARCH_QUERY' } },
        400,
        'no-store',
      );
    }

    const normalizedQuery = parsed.data.q.trim().toLowerCase();
    const filterHash = buildFilterHash({
      q: normalizedQuery,
      kind: parsed.data.kind,
      locale: parsed.data.locale.toLowerCase(),
      region: parsed.data.region.toUpperCase(),
      safeMode: parsed.data.safeMode,
    });

    let offset = 0;
    let cursorSnapshotVersion: string | undefined;
    if (parsed.data.cursor !== undefined) {
      const decodedCursor = decodeOpaqueCursor(parsed.data.cursor, {
        filterHash,
        source: 'search',
        sort: 'relevance',
      });
      if (decodedCursor === null) {
        return jsonResponse(
          { error: { kind: 'validation', message: 'INVALID_CURSOR' } },
          400,
          'no-store',
        );
      }
      offset = decodedCursor.offset;
      cursorSnapshotVersion = decodedCursor.snapshotVersion;
    }

    const cacheKey = buildCatalogCacheKey({
      provider: 'index',
      endpoint: '/v1/search',
      locale: parsed.data.locale,
      region: parsed.data.region,
      params: {
        q: normalizedQuery,
        kind: parsed.data.kind,
        limit: parsed.data.limit,
        offset,
      },
      safeMode: parsed.data.safeMode,
      policyVersion,
    });

    const cached = deps.cache?.get(cacheKey, policyVersion);
    if (cached !== undefined && cached.hit && cached.value !== null) {
      return jsonResponse(cached.value, 200, 'public, max-age=300');
    }

    const localResult = await deps.indexRepository.search({
      query: parsed.data.q,
      kind: parsed.data.kind,
      locale: parsed.data.locale,
      region: parsed.data.region,
      safeMode: parsed.data.safeMode,
      offset,
      limit: parsed.data.limit,
    });

    if (
      cursorSnapshotVersion !== undefined &&
      cursorSnapshotVersion !== localResult.snapshotVersion
    ) {
      return jsonResponse(
        { error: { kind: 'validation', message: 'STALE_CURSOR_SNAPSHOT' } },
        409,
        'no-store',
      );
    }

    let combinedItems: CanonicalMediaItem[] = [...localResult.items];
    let freshness: CatalogFreshness = 'fresh';
    let partial = localResult.partial === true;
    let noStore = resolveAnyNoStore(combinedItems, deps.policies);
    let cacheTtlSeconds = combinedItems.length === 0 ? 60 : 300;

    const fallbackThreshold = deps.fallbackMinResults ?? DEFAULT_FALLBACK_MIN_RESULTS;
    const liveProvider =
      offset === 0 && combinedItems.length < fallbackThreshold
        ? selectSingleLiveProvider(deps.liveProviders, parsed.data.kind)
        : null;

    if (liveProvider !== null) {
      const livePolicy = liveProvider.getPolicy();
      const timeoutMs = deps.liveFallbackTimeoutMs ?? DEFAULT_LIVE_FALLBACK_TIMEOUT_MS;
      const abortController = new AbortController();
      const timer = setTimeout(() => {
        abortController.abort();
      }, timeoutMs);

      try {
        const liveResult = await liveProvider.search({
          query: parsed.data.q,
          kind: parsed.data.kind ?? null,
          locale: parsed.data.locale,
          region: parsed.data.region,
          page: 1,
          safeMode: parsed.data.safeMode,
          signal: abortController.signal,
        });

        if (liveResult.ok) {
          combinedItems = deduplicateItems([...combinedItems, ...liveResult.data.items]).slice(
            0,
            parsed.data.limit,
          );
          freshness = 'live';
          if (livePolicy.noStore || !canCacheSurface(livePolicy)) {
            noStore = true;
            cacheTtlSeconds = 0;
          } else {
            const liveTtl = computeEffectiveTtlSeconds(
              livePolicy,
              combinedItems.length === 0 ? 'empty' : 'shelf',
              liveResult.data.cacheMaxAgeSeconds,
            );
            cacheTtlSeconds = Math.min(cacheTtlSeconds, liveTtl);
          }
          if (
            canPersistToIndex(livePolicy) &&
            deps.indexRepository.upsertLiveItems !== undefined &&
            liveResult.data.items.length > 0
          ) {
            await deps.indexRepository.upsertLiveItems(liveResult.data.items);
          }
        } else {
          partial = true;
        }
      } finally {
        clearTimeout(timer);
      }
    }

    const deduped = deduplicateItems(combinedItems);
    const nextOffset = offset + localResult.items.length;
    const nextCursor =
      nextOffset < localResult.totalCount
        ? encodeOpaqueCursor({
            v: 1,
            offset: nextOffset,
            filterHash,
            source: 'search',
            sort: 'relevance',
            snapshotVersion: localResult.snapshotVersion,
          })
        : null;

    const payload: CatalogListPayload = {
      items: deduped,
      nextCursor,
      freshness,
      partial,
      snapshotVersion: localResult.snapshotVersion,
      attributions: collectAttributions(deduped),
      noStore,
    };

    if (!noStore && cacheTtlSeconds > 0 && deps.cache !== undefined) {
      deps.cache.set(cacheKey, payload, {
        provider: 'index',
        policyVersion,
        ttlSeconds: cacheTtlSeconds,
        noStore: false,
      });
    }

    return jsonResponse(
      payload,
      200,
      noStore || cacheTtlSeconds <= 0 ? 'no-store' : `public, max-age=${cacheTtlSeconds}`,
    );
  }

  const mediaMatch = /^\/v1\/media\/([^/]+)$/.exec(path);
  if (mediaMatch !== null && mediaMatch[1] !== undefined) {
    const mediaId = decodeURIComponent(mediaMatch[1]);
    const parsed = detailQuerySchema.safeParse(queryRecord);
    if (!parsed.success || mediaId.trim().length === 0) {
      return jsonResponse(
        { error: { kind: 'validation', message: 'INVALID_MEDIA_QUERY' } },
        400,
        'no-store',
      );
    }

    const cacheKey = buildCatalogCacheKey({
      provider: 'index',
      endpoint: `/v1/media/${mediaId}`,
      locale: parsed.data.locale,
      region: parsed.data.region,
      params: {},
      safeMode: parsed.data.safeMode,
      policyVersion,
    });

    const cached = deps.cache?.get(cacheKey, policyVersion);
    if (cached !== undefined && cached.hit && cached.value !== null) {
      return jsonResponse(cached.value, 200, 'public, max-age=86400');
    }

    const detail = await deps.indexRepository.getMediaById({
      id: mediaId,
      locale: parsed.data.locale,
      region: parsed.data.region,
      safeMode: parsed.data.safeMode,
    });

    if (detail === null || detail.isTombstoned) {
      return jsonResponse(
        { error: { kind: 'notFound', message: 'MEDIA_NOT_FOUND' } },
        404,
        'no-store',
      );
    }

    const providerPolicy = deps.policies?.[detail.provider];
    const noStore = providerPolicy?.noStore === true;
    const ttlSeconds =
      providerPolicy !== undefined
        ? computeEffectiveTtlSeconds(providerPolicy, 'detail')
        : 86400;

    const payload: CatalogDetailPayload = {
      item: detail,
      freshness: 'fresh',
      attributions: collectAttributions([detail]),
      noStore,
    };

    if (!noStore && ttlSeconds > 0 && deps.cache !== undefined) {
      deps.cache.set(cacheKey, payload, {
        provider: detail.provider,
        policyVersion: detail.policyVersion,
        ttlSeconds,
        noStore: false,
      });
    }

    return jsonResponse(
      payload,
      200,
      noStore || ttlSeconds <= 0 ? 'no-store' : `public, max-age=${ttlSeconds}`,
    );
  }

  return jsonResponse(
    { error: { kind: 'notFound', message: 'ROUTE_NOT_FOUND' } },
    404,
    'no-store',
  );
}
