import { z } from 'zod';
import { handlePersonDetails } from './person-handler.ts';
import { canonicalMediaDetailSchema, getFieldCapability } from '../_shared/catalog/index.ts';
import { OmdbEpisodeRatings } from '../_shared/catalog/providers/omdb-ratings.ts';
import type { PostgresCatalogCache } from '../_shared/catalog/persistent-cache.ts';
import type { CacheLookupResult } from '../_shared/catalog/cache.ts';
import {
  applyTombstoneToDetail,
  buildCatalogCacheKey,
  canCacheSurface,
  canPersistToIndex,
  CatalogCacheStore,
  catalogMediaKindSchema,
  primaryMediaKindSchema,
  catalogProviderIdSchema,
  computeEffectiveTtlSeconds,
  DEFAULT_PROVIDER_POLICIES,
  DEFAULT_TTL_SECONDS,
  discoverSortSchema,
  filterMediaDetailByPolicy,
  filterMediaItemByPolicy,
  isKindAllowedByPolicy,
  isPolicyVersionValid,
  isProviderEnabled,
  resolveProviderPolicy,
  SingleFlightGroup,
  type CanonicalMediaDetail,
  type CanonicalMediaItem,
  type CatalogCacheSurface,
  type CatalogError,
  type CatalogFreshness,
  type CatalogMediaKind,
  type CatalogProviderId,
  type DiscoverSort,
  type PrimaryMediaKind,
  type ProviderPolicy,
  type ProviderPort,
} from '../_shared/catalog/index.ts';
import {
  CORS_HEADERS,
  createCorsPreflightResponse,
  stripMountPrefixes,
} from '../_shared/env.ts';

const MAX_PAGE_SIZE = 40;
const DEFAULT_PAGE_SIZE = 20;
const DEFAULT_FALLBACK_MIN_RESULTS = 5;
const DEFAULT_LIVE_FALLBACK_TIMEOUT_MS = 4500;
const HOME_SUPPLEMENT_TIMEOUT_MS = 2000;
const SPARSE_INDEX_TTL_SECONDS = 60;
const ADULT_GENRE_MARKERS = new Set(['adult', 'hentai', 'smut', 'erotica']);
const SEARCH_DEFAULT_TTL_SECONDS = 300;
const HOME_MIN_SHELF_ITEMS = 6;
const HOME_MIN_FEATURED_ITEMS = 3;
const HOME_MAX_SHELF_ITEMS = 12;
const HOME_MAX_FEATURED_ITEMS = 5;
const CATALOG_MOUNT_PREFIXES = ['/functions/v1/catalog-api', '/catalog-api'] as const;

const localeRegex = /^[a-zA-Z]{2}(?:-[a-zA-Z]{2})?$/;
const regionRegex = /^[a-zA-Z]{2}$/;
const contentLanguageSchema = z.enum(['tr', 'en', 'original']);
const legacyCategorySchema = z.union([z.literal('all'), catalogMediaKindSchema]);

const booleanQuerySchema = z
  .enum(['true', 'false', '1', '0'])
  .optional()
  .transform((value) => {
    if (value === undefined) {
      return true;
    }
    return value === 'true' || value === '1';
  });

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

const opaqueCursorSchema = z.object({
  v: z.literal(1),
  offset: z.number().int().nonnegative(),
  filterHash: z.string().min(1),
  locale: z.string().min(2),
  region: z.string().min(2),
  source: z.string().min(1),
  sort: z.string().min(1),
  snapshotVersion: z.string().min(1),
  policyVersion: z.number().int().nonnegative(),
  livePage: z.number().int().positive().optional(),
});

export type OpaqueCursorPayload = z.infer<typeof opaqueCursorSchema>;

export interface CatalogHomeShelf {
  readonly id: string;
  readonly titleKey: string;
  readonly category: PrimaryMediaKind | null;
  readonly sort: DiscoverSort;
  readonly provider: CatalogProviderId;
  readonly timeWindow: 'day' | 'week' | 'season' | 'all' | null;
  readonly items: readonly CanonicalMediaItem[];
  readonly partial: boolean;
}

export interface CatalogHomePayload {
  readonly featured: readonly CanonicalMediaItem[];
  readonly shelves: readonly CatalogHomeShelf[];
  readonly partial: boolean;
  readonly failedShelfIds: readonly string[];
  readonly freshness: CatalogFreshness;
  readonly snapshotVersion: string;
  readonly attributions: readonly string[];
  readonly noStore: boolean;
}

export interface CatalogListPayload {
  readonly items: readonly CanonicalMediaItem[];
  readonly nextCursor: string | null;
  readonly totalEstimate: number | null;
  readonly partial: boolean;
  readonly failedProviders: readonly CatalogProviderId[];
  readonly freshness: CatalogFreshness;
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
  readonly partial?: boolean | undefined;
}

export interface CatalogIndexRepository {
  getHomeShelves(params: {
    readonly locale: string;
    readonly region: string;
    readonly safeMode: boolean;
  }): Promise<{
    readonly featured: readonly CanonicalMediaItem[];
    readonly shelves: readonly CatalogHomeShelf[];
    readonly failedShelfIds?: readonly string[] | undefined;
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
  readonly persistentCache?: PostgresCatalogCache | undefined;
  readonly omdbRatings?: OmdbEpisodeRatings | undefined;
  readonly indexRepository: CatalogIndexRepository;
  readonly liveProviders?: readonly ProviderPort[] | undefined;
  readonly policies?: Readonly<Partial<Record<CatalogProviderId, ProviderPolicy>>> | undefined;
  readonly cache?: CatalogCacheStore<unknown> | undefined;
  readonly singleFlight?: SingleFlightGroup<Response> | undefined;
  readonly fallbackMinResults?: number | undefined;
  readonly liveFallbackTimeoutMs?: number | undefined;
  readonly nowProvider?: (() => number) | undefined;
}

type QueryParseResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly response: Response };

interface CommonQueryParams {
  readonly locale: string;
  readonly titlePreference: 'localized' | 'original';
  readonly region: string;
  readonly safeMode: boolean;
  readonly kind?: CatalogMediaKind | undefined;
  readonly limit: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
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
    readonly locale: string;
    readonly region: string;
    readonly source: string;
    readonly sort: string;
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
      cursor.locale !== expectedBinding.locale.toLowerCase() ||
      cursor.region !== expectedBinding.region.toUpperCase() ||
      cursor.source !== expectedBinding.source ||
      cursor.sort !== expectedBinding.sort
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
      ...CORS_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl,
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

function conflictParamResponse(field: string, message: string): Response {
  return jsonResponse(
    {
      code: 'conflicting_query_params',
      field,
      error: {
        kind: 'validation',
        field,
        message,
      },
    },
    400,
    'no-store',
  );
}

function validationErrorResponse(message: string, field?: string): Response {
  return jsonResponse(
    {
      code: 'validation_error',
      field: field ?? null,
      error: {
        kind: 'validation',
        field: field ?? null,
        message,
      },
    },
    400,
    'no-store',
  );
}

function staleCursorResponse(): Response {
  return jsonResponse(
    {
      code: 'stale_cursor_snapshot',
      error: {
        kind: 'conflict',
        message: 'STALE_CURSOR_SNAPSHOT',
      },
    },
    409,
    'no-store',
  );
}

function hasAdultGenreMarker(genres: readonly string[]): boolean {
  return genres.some((genre) => ADULT_GENRE_MARKERS.has(genre.trim().toLowerCase()));
}

function ageRestrictedResponse(): Response {
  return jsonResponse(
    {
      code: 'age_restricted',
      error: { kind: 'ageRestricted', message: 'AGE_RESTRICTED' },
    },
    403,
    'no-store',
  );
}

function resolveHomePersistentCacheTarget(
  items: readonly CanonicalMediaItem[],
  policies: Readonly<Partial<Record<CatalogProviderId, ProviderPolicy>>> | undefined,
): { readonly provider: CatalogProviderId; readonly policyVersion: number } | null {
  const effectivePolicies = policies ?? DEFAULT_PROVIDER_POLICIES;
  for (const item of items) {
    const policy = resolveProviderPolicy(item.provider, effectivePolicies);
    if (policy !== undefined && canCacheSurface(policy) && policy.maxTtlSeconds > 0) {
      return { provider: item.provider, policyVersion: policy.policyVersion };
    }
  }
  for (const policy of Object.values(effectivePolicies)) {
    if (policy !== undefined && canCacheSurface(policy) && policy.maxTtlSeconds > 0) {
      return { provider: policy.provider, policyVersion: policy.policyVersion };
    }
  }
  return null;
}

function isExpiredIso(expiresAt: string | null, nowMs: number): boolean {
  if (expiresAt === null) {
    return false;
  }
  const expiresMs = Date.parse(expiresAt);
  if (Number.isNaN(expiresMs)) {
    return true;
  }
  return expiresMs <= nowMs;
}

function filterEligibleItems(
  items: readonly CanonicalMediaItem[],
  policies: Readonly<Partial<Record<CatalogProviderId, ProviderPolicy>>> | undefined,
  nowMs: number,
): CanonicalMediaItem[] {
  const result: CanonicalMediaItem[] = [];
  for (const item of items) {
    if (item.isTombstoned || isExpiredIso(item.expiresAt, nowMs)) {
      continue;
    }
    const policy = resolveProviderPolicy(item.provider, policies);
    if (policy !== undefined) {
      if (
        !isProviderEnabled(policy) ||
        !isKindAllowedByPolicy(policy, item.kind) ||
        !isPolicyVersionValid(item.policyVersion, policy)
      ) {
        continue;
      }
      result.push(filterMediaItemByPolicy(item, policy));
      continue;
    }
    result.push(item);
  }
  return deduplicateItems(result);
}

function computeCacheDirective(
  items: readonly CanonicalMediaItem[],
  policies: Readonly<Partial<Record<CatalogProviderId, ProviderPolicy>>> | undefined,
  surface: CatalogCacheSurface,
  baseTtlSeconds: number,
): { readonly noStore: boolean; readonly ttlSeconds: number } {
  let noStore = false;
  let ttlSeconds = Math.max(0, baseTtlSeconds);

  if (policies === undefined) {
    return { noStore: ttlSeconds <= 0, ttlSeconds };
  }

  for (const item of items) {
    const policy = resolveProviderPolicy(item.provider, policies);
    if (policy === undefined) {
      continue;
    }
    if (policy.noStore || !canCacheSurface(policy)) {
      return { noStore: true, ttlSeconds: 0 };
    }
    const policyTtl = computeEffectiveTtlSeconds(policy, surface);
    ttlSeconds = Math.min(ttlSeconds, policyTtl);
    if (ttlSeconds <= 0) {
      noStore = true;
      break;
    }
  }

  return {
    noStore: noStore || ttlSeconds <= 0,
    ttlSeconds: noStore ? 0 : ttlSeconds,
  };
}

function buildFreshness(
  source: CatalogFreshness['source'],
  nowMs: number,
  ttlSeconds: number,
  noStore: boolean,
): CatalogFreshness {
  return {
    source,
    fetchedAt: new Date(nowMs).toISOString(),
    expiresAt:
      noStore || ttlSeconds <= 0 ? null : new Date(nowMs + ttlSeconds * 1000).toISOString(),
    stale: false,
    noStore,
  };
}

const ALL_PRIMARY_KINDS: readonly PrimaryMediaKind[] = [
  'movie',
  'series',
  'anime',
  'manga',
  'manhwa',
  'manhua',
];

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

function selectLiveProvidersForSearch(
  providers: readonly ProviderPort[] | undefined,
  kind: CatalogMediaKind | undefined,
  representedKinds: ReadonlySet<CatalogMediaKind>,
): ProviderPort[] {
  if (providers === undefined || providers.length === 0) {
    return [];
  }
  if (kind !== undefined) {
    const match = selectSingleLiveProvider(providers, kind);
    return match === null ? [] : [match];
  }

  const enabledProviders = providers.filter((provider) => isProviderEnabled(provider.getPolicy()));
  if (enabledProviders.length === 0) {
    return [];
  }

  const uncoveredKinds = new Set<PrimaryMediaKind>(
    ALL_PRIMARY_KINDS.filter((primaryKind) => !representedKinds.has(primaryKind)),
  );
  if (uncoveredKinds.size === 0) {
    return [];
  }

  const selected: ProviderPort[] = [];
  const usedIndices = new Set<number>();

  while (uncoveredKinds.size > 0) {
    let bestIndex = -1;
    let bestCovered: PrimaryMediaKind[] = [];

    for (let index = 0; index < enabledProviders.length; index += 1) {
      if (usedIndices.has(index)) {
        continue;
      }
      const candidate = enabledProviders[index];
      if (candidate === undefined) {
        continue;
      }
      const policy = candidate.getPolicy();
      const coveredByCandidate: PrimaryMediaKind[] = [];
      for (const uncovered of uncoveredKinds) {
        if (isKindAllowedByPolicy(policy, uncovered)) {
          coveredByCandidate.push(uncovered);
        }
      }
      if (coveredByCandidate.length > bestCovered.length) {
        bestIndex = index;
        bestCovered = coveredByCandidate;
      }
    }

    if (bestIndex === -1 || bestCovered.length === 0) {
      break;
    }

    const chosen = enabledProviders[bestIndex];
    if (chosen !== undefined) {
      selected.push(chosen);
    }
    usedIndices.add(bestIndex);
    for (const coveredKind of bestCovered) {
      uncoveredKinds.delete(coveredKind);
    }
  }

  return selected;
}

function findLiveProviderById(
  providers: readonly ProviderPort[] | undefined,
  providerId: CatalogProviderId,
): ProviderPort | null {
  if (providers === undefined) {
    return null;
  }
  for (const provider of providers) {
    if (provider.providerId === providerId && isProviderEnabled(provider.getPolicy())) {
      return provider;
    }
  }
  return null;
}

function parseLiveMediaRef(
  rawId: string,
): { readonly provider: CatalogProviderId; readonly kind: PrimaryMediaKind; readonly externalId: string } | null {
  let candidate = rawId.trim();
  if (candidate.includes('%')) {
    try {
      candidate = decodeURIComponent(candidate).trim();
    } catch {
      return null;
    }
  }
  const parts = candidate.split(':');
  if (parts.length !== 3) {
    return null;
  }
  const providerParsed = catalogProviderIdSchema.safeParse(parts[0]);
  const rawKind = parts[1];
  const rawExtId = parts[2];
  if (!providerParsed.success || rawKind === undefined || rawExtId === undefined) {
    return null;
  }
  const parsedKind = primaryMediaKindSchema.safeParse(rawKind === 'tv' ? 'series' : rawKind);
  const normalizedKind = parsedKind.success ? parsedKind.data : null;
  if (normalizedKind === null || !/^\d+$/.test(rawExtId)) {
    return null;
  }
  return {
    provider: providerParsed.data,
    kind: normalizedKind,
    externalId: rawExtId,
  };
}

async function persistLiveItemsSafely(
  indexRepository: CatalogIndexRepository,
  policy: ProviderPolicy,
  items: readonly CanonicalMediaItem[],
  upstreamMaxAgeSeconds?: number | null,
): Promise<void> {
  if (
    !canPersistToIndex(policy) ||
    upstreamMaxAgeSeconds === 0 ||
    indexRepository.upsertLiveItems === undefined ||
    items.length === 0
  ) {
    return;
  }
  try {
    await indexRepository.upsertLiveItems(items);
  } catch {
    return;
  }
}

interface LiveHomeShelfCandidate {
  readonly shelfId: string;
  readonly titleKey: string;
  readonly category: PrimaryMediaKind | null;
  readonly sort: DiscoverSort;
  readonly timeWindow: 'day' | 'week' | 'season' | 'all' | null;
  readonly provider: ProviderPort;
  readonly kind: PrimaryMediaKind;
}

function findMatchingHomeShelfIndex(
  shelves: readonly CatalogHomeShelf[],
  candidate: Pick<LiveHomeShelfCandidate, 'shelfId' | 'category' | 'sort'>,
): number {
  return shelves.findIndex(
    (shelf) =>
      shelf.id === candidate.shelfId ||
      (shelf.category === candidate.category && shelf.sort === candidate.sort),
  );
}

function getHomeShelfSortRank(shelf: CatalogHomeShelf): number {
  if (shelf.id === 'trending' || (shelf.category === null && shelf.sort === 'trending')) {
    return 0;
  }
  if (shelf.id === 'popular' || (shelf.category === null && shelf.sort === 'popular')) {
    return 1;
  }
  if (shelf.category === 'movie') {
    return 2;
  }
  if (shelf.category === 'series') {
    return 3;
  }
  if (shelf.id === 'top-rated' || (shelf.category === null && shelf.sort === 'topRated')) {
    return 4;
  }
  if (shelf.category === 'anime') {
    return 5;
  }
  if (shelf.category === 'manga') {
    return 6;
  }
  if (shelf.category === 'manhwa') {
    return 7;
  }
  if (shelf.category === 'manhua') {
    return 8;
  }
  return 9;
}

function backfillFeaturedItems(
  existing: readonly CanonicalMediaItem[],
  shelves: readonly CatalogHomeShelf[],
  maxCount: number,
): CanonicalMediaItem[] {
  const shelfItems = shelves.flatMap((shelf) => shelf.items);
  const withBackdrop = shelfItems.filter((item) => item.backdropUrl !== null);
  const withoutBackdrop = shelfItems.filter((item) => item.backdropUrl === null);
  return deduplicateItems([...existing, ...withBackdrop, ...withoutBackdrop]).slice(0, maxCount);
}

function interleaveMediaBuckets(
  buckets: readonly (readonly CanonicalMediaItem[])[],
): CanonicalMediaItem[] {
  const merged: CanonicalMediaItem[] = [];
  let maxLen = 0;
  for (const bucket of buckets) {
    if (bucket.length > maxLen) {
      maxLen = bucket.length;
    }
  }
  for (let index = 0; index < maxLen; index += 1) {
    for (const bucket of buckets) {
      const item = bucket[index];
      if (item !== undefined) {
        merged.push(item);
      }
    }
  }
  return deduplicateItems(merged);
}

function mergeLiveDetailWithIndex(
  indexDetail: CanonicalMediaDetail,
  liveDetail: CanonicalMediaDetail,
): CanonicalMediaDetail {
  return {
    ...liveDetail,
    id: indexDetail.id,
    providerExternalId: indexDetail.providerExternalId,
    titles: {
      original: liveDetail.titles.original || indexDetail.titles.original,
      ...(liveDetail.titles.tr !== undefined
        ? { tr: liveDetail.titles.tr }
        : indexDetail.titles.tr !== undefined
          ? { tr: indexDetail.titles.tr }
          : {}),
      ...(liveDetail.titles.en !== undefined
        ? { en: liveDetail.titles.en }
        : indexDetail.titles.en !== undefined
          ? { en: indexDetail.titles.en }
          : {}),
    },
    overview: {
      ...(indexDetail.overview.tr !== undefined ? { tr: indexDetail.overview.tr } : {}),
      ...(indexDetail.overview.en !== undefined ? { en: indexDetail.overview.en } : {}),
      ...(liveDetail.overview.tr !== undefined ? { tr: liveDetail.overview.tr } : {}),
      ...(liveDetail.overview.en !== undefined ? { en: liveDetail.overview.en } : {}),
    },
    seasons: (liveDetail.seasons.length > 0 ? liveDetail.seasons : indexDetail.seasons).map(
      (season) => ({
        ...season,
        mediaId: indexDetail.id,
      }),
    ),
    units: (liveDetail.units.length > 0 ? liveDetail.units : indexDetail.units).map((unit) => ({
      ...unit,
      mediaId: indexDetail.id,
    })),
    trailers:
      liveDetail.trailers !== undefined && liveDetail.trailers.length > 0
        ? liveDetail.trailers
        : (indexDetail.trailers ?? []),
    cast:
      liveDetail.cast !== undefined && liveDetail.cast.length > 0
        ? liveDetail.cast
        : (indexDetail.cast ?? []),
  };
}

function computeCapabilitiesResponse(
  policies: Readonly<Partial<Record<CatalogProviderId, ProviderPolicy>>> | undefined,
): Record<'tmdb' | 'anilist' | 'kitsu' | 'mal' | 'mangaupdates', string> {
  const providerIds = ['tmdb', 'anilist', 'kitsu', 'mal', 'mangaupdates'] as const;
  const tmdbPolicy = policies?.tmdb ?? DEFAULT_PROVIDER_POLICIES.tmdb;
  const anilistPolicy = policies?.anilist ?? DEFAULT_PROVIDER_POLICIES.anilist;
  const kitsuPolicy = policies?.kitsu ?? DEFAULT_PROVIDER_POLICIES.kitsu;
  const malPolicy = policies?.mal ?? DEFAULT_PROVIDER_POLICIES.mal;
  const mangaupdatesPolicy = policies?.mangaupdates ?? DEFAULT_PROVIDER_POLICIES.mangaupdates;
  const byId = {
    tmdb: tmdbPolicy,
    anilist: anilistPolicy,
    kitsu: kitsuPolicy,
    mal: malPolicy,
    mangaupdates: mangaupdatesPolicy,
  };
  return {
    tmdb: isProviderEnabled(byId[providerIds[0]]) ? byId[providerIds[0]].defaultMode : 'disabled',
    anilist: isProviderEnabled(byId[providerIds[1]]) ? byId[providerIds[1]].defaultMode : 'disabled',
    kitsu: isProviderEnabled(byId[providerIds[2]]) ? byId[providerIds[2]].defaultMode : 'disabled',
    mal: isProviderEnabled(byId[providerIds[3]]) ? byId[providerIds[3]].defaultMode : 'disabled',
    mangaupdates: isProviderEnabled(byId[providerIds[4]]) ? byId[providerIds[4]].defaultMode : 'disabled',
  };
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

function parsePositivePageLimit(
  rawValue: string | undefined,
  field: string,
): { readonly ok: true; readonly value: number | undefined } | { readonly ok: false; readonly response: Response } {
  if (rawValue === undefined || rawValue.trim().length === 0) {
    return { ok: true, value: undefined };
  }
  if (!/^\d+$/.test(rawValue.trim())) {
    return {
      ok: false,
      response: validationErrorResponse(`INVALID_${field.toUpperCase()}`, field),
    };
  }
  const parsed = Number.parseInt(rawValue.trim(), 10);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > MAX_PAGE_SIZE) {
    return {
      ok: false,
      response: validationErrorResponse(`INVALID_${field.toUpperCase()}`, field),
    };
  }
  return { ok: true, value: parsed };
}

function parseCommonQueryParams(
  queryRecord: Record<string, string>,
  options: { readonly allowKind: boolean; readonly allowLimit: boolean },
): QueryParseResult<CommonQueryParams> {
  const rawLocale = queryRecord.locale?.trim();
  const rawContentLanguage = queryRecord.contentLanguage?.trim();

  if (rawLocale !== undefined && rawLocale.length > 0 && !localeRegex.test(rawLocale)) {
    return { ok: false, response: validationErrorResponse('INVALID_LOCALE', 'locale') };
  }

  let parsedContentLanguage: z.infer<typeof contentLanguageSchema> | undefined;
  if (rawContentLanguage !== undefined && rawContentLanguage.length > 0) {
    const clResult = contentLanguageSchema.safeParse(rawContentLanguage);
    if (!clResult.success) {
      return {
        ok: false,
        response: validationErrorResponse('INVALID_CONTENT_LANGUAGE', 'contentLanguage'),
      };
    }
    parsedContentLanguage = clResult.data;
  }

  if (
    rawLocale !== undefined &&
    rawLocale.length > 0 &&
    parsedContentLanguage !== undefined
  ) {
    const expectedBase = parsedContentLanguage === 'tr' ? 'tr' : 'en';
    const actualBase = rawLocale.toLowerCase().split('-')[0];
    if (actualBase !== expectedBase) {
      return {
        ok: false,
        response: conflictParamResponse(
          'locale',
          'Conflicting locale and contentLanguage query parameters',
        ),
      };
    }
  }

  const locale =
    rawLocale !== undefined && rawLocale.length > 0
      ? rawLocale
      : parsedContentLanguage === 'tr'
        ? 'tr'
        : 'en';
  const titlePreference: 'localized' | 'original' =
    parsedContentLanguage === 'original' ? 'original' : 'localized';

  const rawRegion = queryRecord.region?.trim();
  if (rawRegion !== undefined && rawRegion.length > 0 && !regionRegex.test(rawRegion)) {
    return { ok: false, response: validationErrorResponse('INVALID_REGION', 'region') };
  }
  const region = rawRegion !== undefined && rawRegion.length > 0 ? rawRegion.toUpperCase() : 'TR';

  const safeModeParsed = booleanQuerySchema.safeParse(queryRecord.safeMode);
  if (!safeModeParsed.success) {
    return { ok: false, response: validationErrorResponse('INVALID_SAFE_MODE', 'safeMode') };
  }

  let kind: CatalogMediaKind | undefined;
  if (options.allowKind) {
    const rawKind = queryRecord.kind?.trim();
    const rawCategory = queryRecord.category?.trim();

    let parsedKind: CatalogMediaKind | undefined;
    if (rawKind !== undefined && rawKind.length > 0) {
      const kindResult = catalogMediaKindSchema.safeParse(rawKind);
      if (!kindResult.success) {
        return { ok: false, response: validationErrorResponse('INVALID_KIND', 'kind') };
      }
      parsedKind = kindResult.data;
    }

    let parsedCategory: CatalogMediaKind | 'all' | undefined;
    if (rawCategory !== undefined && rawCategory.length > 0) {
      const categoryResult = legacyCategorySchema.safeParse(rawCategory);
      if (!categoryResult.success) {
        return { ok: false, response: validationErrorResponse('INVALID_CATEGORY', 'category') };
      }
      parsedCategory = categoryResult.data;
    }

    if (parsedKind !== undefined && parsedCategory !== undefined) {
      if (parsedCategory === 'all' || parsedKind !== parsedCategory) {
        return {
          ok: false,
          response: conflictParamResponse(
            'kind',
            'Conflicting kind and category query parameters',
          ),
        };
      }
    }

    kind = parsedKind ?? (parsedCategory === 'all' ? undefined : parsedCategory);
  }

  let limit = DEFAULT_PAGE_SIZE;
  if (options.allowLimit) {
    const limitResult = parsePositivePageLimit(queryRecord.limit, 'limit');
    if (!limitResult.ok) {
      return limitResult;
    }
    const pageSizeResult = parsePositivePageLimit(queryRecord.pageSize, 'pageSize');
    if (!pageSizeResult.ok) {
      return pageSizeResult;
    }
    if (
      limitResult.value !== undefined &&
      pageSizeResult.value !== undefined &&
      limitResult.value !== pageSizeResult.value
    ) {
      return {
        ok: false,
        response: conflictParamResponse(
          'limit',
          'Conflicting limit and pageSize query parameters',
        ),
      };
    }
    limit = limitResult.value ?? pageSizeResult.value ?? DEFAULT_PAGE_SIZE;
  }

  return {
    ok: true,
    data: {
      locale,
      titlePreference,
      region,
      safeMode: safeModeParsed.data,
      kind,
      limit,
    },
  };
}

function tryServeCachedResponse(
  cache: CatalogCacheStore<unknown> | undefined,
  cacheKey: string,
  minPolicyVersion: number | undefined,
  policies: Readonly<Partial<Record<CatalogProviderId, ProviderPolicy>>> | undefined,
  nowMs: number,
  options?: { readonly isDetail?: boolean | undefined },
): Response | null {
  if (cache === undefined) {
    return null;
  }
  const cached = cache.get(cacheKey, minPolicyVersion);
  return serveCacheLookup(cached, policies, nowMs, options);
}

function serveCacheLookup(
  cached: CacheLookupResult<unknown>,
  policies: Readonly<Partial<Record<CatalogProviderId, ProviderPolicy>>> | undefined,
  nowMs: number,
  options?: { readonly isDetail?: boolean | undefined },
): Response | null {
  if (!cached.hit || cached.value === null || cached.metadata === null) {
    return null;
  }
  if (!isRecord(cached.value)) {
    return null;
  }

  if (options?.isDetail === true) {
    const parsedItem = canonicalMediaDetailSchema.safeParse(cached.value.item);
    if (!parsedItem.success || parsedItem.data.isTombstoned) {
      return null;
    }
    const item = parsedItem.data;
    const providerRaw = item.provider;
    const expiresRaw = item.expiresAt;
    if (typeof expiresRaw === 'string' && isExpiredIso(expiresRaw, nowMs)) {
      return null;
    }
    if (typeof providerRaw === 'string' && policies !== undefined) {
      const providerIdParsed = z
        .enum(['prototype', 'tmdb', 'anilist', 'kitsu', 'mal', 'mangaupdates'])
        .safeParse(providerRaw);
      if (providerIdParsed.success) {
        const policy = resolveProviderPolicy(providerIdParsed.data, policies);
        if (
          policy === undefined ||
          !isProviderEnabled(policy) ||
          !canCacheSurface(policy) ||
          !isKindAllowedByPolicy(policy, item.kind) ||
          !isPolicyVersionValid(cached.metadata.policyVersion, policy)
        ) {
          return null;
        }
      }
    }
  } else if (policies !== undefined) {
    const itemsToCheck: unknown[] = [];
    if (Array.isArray(cached.value.items)) {
      itemsToCheck.push(...cached.value.items);
    }
    if (Array.isArray(cached.value.featured)) {
      itemsToCheck.push(...cached.value.featured);
    }
    if (Array.isArray(cached.value.shelves)) {
      for (const shelf of cached.value.shelves) {
        if (isRecord(shelf) && Array.isArray(shelf.items)) {
          itemsToCheck.push(...shelf.items);
        }
      }
    }
    for (const rawItem of itemsToCheck) {
      if (!isRecord(rawItem)) {
        continue;
      }
      if (typeof rawItem.expiresAt === 'string' && isExpiredIso(rawItem.expiresAt, nowMs)) {
        return null;
      }
      if (typeof rawItem.provider === 'string') {
        const providerParsed = z
          .enum(['prototype', 'tmdb', 'anilist', 'kitsu', 'mal', 'mangaupdates'])
          .safeParse(rawItem.provider);
        if (providerParsed.success) {
          const policy = resolveProviderPolicy(providerParsed.data, policies);
          const itemPolicyVer = typeof rawItem.policyVersion === 'number' ? rawItem.policyVersion : 0;
          if (
            policy === undefined ||
            !isProviderEnabled(policy) ||
            !canCacheSurface(policy) ||
            !isPolicyVersionValid(itemPolicyVer, policy)
          ) {
            return null;
          }
        }
      }
    }
  }

  const remainingTtlSeconds = Math.max(
    0,
    Math.floor((cached.metadata.expiresAtMs - nowMs) / 1000),
  );
  const freshness: CatalogFreshness = {
    source: 'cache',
    fetchedAt: new Date(cached.metadata.cachedAtMs).toISOString(),
    expiresAt: new Date(cached.metadata.expiresAtMs).toISOString(),
    stale: false,
    noStore: false,
  };
  return jsonResponse(
    {
      ...cached.value,
      freshness,
    },
    200,
    `public, max-age=${remainingTtlSeconds}`,
  );
}

async function runWithSingleFlight(
  singleFlight: SingleFlightGroup<Response> | undefined,
  key: string,
  work: () => Promise<Response>,
): Promise<Response> {
  if (singleFlight === undefined) {
    return work();
  }
  const response = await singleFlight.run(key, work);
  return response.clone();
}

async function handleBaseCatalogRequest(
  request: Request,
  deps: CatalogApiDeps,
): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return createCorsPreflightResponse();
  }

  if (request.method !== 'GET') {
    return jsonResponse(
      { error: { kind: 'validation', message: 'METHOD_NOT_ALLOWED' } },
      405,
      'no-store',
    );
  }

  const nowMs = deps.nowProvider !== undefined ? deps.nowProvider() : Date.now();
  const url = new URL(request.url);
  const path = stripMountPrefixes(url.pathname, CATALOG_MOUNT_PREFIXES);
  const queryRecord = readQueryRecord(url);
  const policyVersion = computeAggregatePolicyVersion(deps.policies);

  if (path === '/v1/capabilities') {
    return jsonResponse(
      {
        providers: computeCapabilitiesResponse(deps.policies),
        operations: (['tmdb', 'anilist', 'kitsu', 'mal', 'mangaupdates'] as const).flatMap((providerId) => {
          const policy = deps.policies?.[providerId] ?? DEFAULT_PROVIDER_POLICIES[providerId];
          if (!isProviderEnabled(policy)) return [];
          const adapterKinds: Readonly<Record<typeof providerId, readonly PrimaryMediaKind[]>> = {
            tmdb: ['movie', 'series'],
            anilist: ['anime', 'manga', 'manhwa', 'manhua'],
            kitsu: ['anime', 'manga', 'manhwa', 'manhua'],
            mal: ['anime', 'manga', 'manhwa'],
            mangaupdates: ['manga', 'manhwa', 'manhua'],
          };
          const supportedKinds = policy.allowedKinds.flatMap((kind) => {
            const parsedKind = primaryMediaKindSchema.safeParse(kind);
            return parsedKind.success && adapterKinds[providerId].includes(parsedKind.data)
              ? [parsedKind.data]
              : [];
          });
          const hasLiveAdapter = (deps.liveProviders ?? []).some((provider) => provider.providerId === providerId);
          const indexSearchAllowed = canPersistToIndex(policy, 'titles');
          const supportsDiscover =
            providerId === 'tmdb' || providerId === 'kitsu' || providerId === 'mangaupdates';
          const searchKinds = indexSearchAllowed || hasLiveAdapter ? supportedKinds : [];
          const discoveryKinds =
            supportsDiscover && (indexSearchAllowed || hasLiveAdapter) ? supportedKinds : [];
          return [{
            provider: providerId,
            searchKinds,
            detailKinds: searchKinds,
            discoveryKinds,
          }];
        }),
      },
      200,
      'public, max-age=60',
    );
  }

  if (path === '/v1/home') {
    const common = parseCommonQueryParams(queryRecord, { allowKind: false, allowLimit: false });
    if (!common.ok) {
      return common.response;
    }

    const cacheKey = buildCatalogCacheKey({
      provider: 'index',
      endpoint: '/v1/home',
      locale: common.data.locale,
      region: common.data.region,
      params: {
        titlePreference: common.data.titlePreference === 'original' ? 'original' : undefined,
      },
      safeMode: common.data.safeMode,
      policyVersion,
    });

    const cachedResponse = tryServeCachedResponse(
      deps.cache,
      cacheKey,
      policyVersion,
      deps.policies,
      nowMs,
    );
    if (cachedResponse !== null) {
      return cachedResponse;
    }

    return runWithSingleFlight(deps.singleFlight, cacheKey, async () => {
      if (deps.persistentCache !== undefined) {
        const persisted = await deps.persistentCache.get(cacheKey, nowMs);
        const response = serveCacheLookup(persisted, deps.policies, nowMs);
        if (response !== null) {
          return response;
        }
      }

      const home = await deps.indexRepository.getHomeShelves({
        locale: common.data.locale,
        region: common.data.region,
        safeMode: common.data.safeMode,
      });

      let filteredFeatured = filterEligibleItems(home.featured, deps.policies, nowMs);
      let filteredShelves: CatalogHomeShelf[] = home.shelves.map((shelf) => ({
        ...shelf,
        items: filterEligibleItems(shelf.items, deps.policies, nowMs),
      }));
      const failedShelfIds = [...(home.failedShelfIds ?? [])];
      let partial = home.partial || failedShelfIds.length > 0;
      let freshnessSource: CatalogFreshness['source'] = 'index';
      let liveForcedNoStore = false;

      const movieProvider = selectSingleLiveProvider(deps.liveProviders, 'movie');
      const seriesProvider = selectSingleLiveProvider(deps.liveProviders, 'series');
      const animeProvider = selectSingleLiveProvider(deps.liveProviders, 'anime');
      const mangaProvider = selectSingleLiveProvider(deps.liveProviders, 'manga');
      const manhwaProvider = selectSingleLiveProvider(deps.liveProviders, 'manhwa');
      const manhuaProvider = selectSingleLiveProvider(deps.liveProviders, 'manhua');
      const candidateRequests: LiveHomeShelfCandidate[] = [];

      if (movieProvider !== null) {
        candidateRequests.push(
          {
            shelfId: 'trending',
            titleKey: 'catalog.shelves.trending',
            category: null,
            sort: 'trending',
            timeWindow: 'week',
            provider: movieProvider,
            kind: 'movie',
          },
          {
            shelfId: `${movieProvider.providerId}:movie:popular`,
            titleKey: 'catalog.shelves.movies',
            category: 'movie',
            sort: 'popular',
            timeWindow: null,
            provider: movieProvider,
            kind: 'movie',
          },
          {
            shelfId: 'top-rated',
            titleKey: 'catalog.shelves.topRated',
            category: null,
            sort: 'topRated',
            timeWindow: 'all',
            provider: movieProvider,
            kind: 'movie',
          },
        );
      }
      if (seriesProvider !== null) {
        candidateRequests.push({
          shelfId: `${seriesProvider.providerId}:series:popular`,
          titleKey: 'catalog.shelves.series',
          category: 'series',
          sort: 'popular',
          timeWindow: null,
          provider: seriesProvider,
          kind: 'series',
        });
      }
      if (animeProvider !== null) {
        candidateRequests.push({
          shelfId: `${animeProvider.providerId}:anime:popular`,
          titleKey: 'catalog.shelves.anime',
          category: 'anime',
          sort: 'popular',
          timeWindow: null,
          provider: animeProvider,
          kind: 'anime',
        });
      }
      if (mangaProvider !== null) {
        candidateRequests.push({
          shelfId: `${mangaProvider.providerId}:manga:popular`,
          titleKey: 'catalog.shelves.manga',
          category: 'manga',
          sort: 'popular',
          timeWindow: null,
          provider: mangaProvider,
          kind: 'manga',
        });
      }
      if (manhwaProvider !== null) {
        candidateRequests.push({
          shelfId: `${manhwaProvider.providerId}:manhwa:popular`,
          titleKey: 'catalog.shelves.manhwa',
          category: 'manhwa',
          sort: 'popular',
          timeWindow: null,
          provider: manhwaProvider,
          kind: 'manhwa',
        });
      }
      if (manhuaProvider !== null) {
        candidateRequests.push({
          shelfId: `${manhuaProvider.providerId}:manhua:popular`,
          titleKey: 'catalog.shelves.manhua',
          category: 'manhua',
          sort: 'popular',
          timeWindow: null,
          provider: manhuaProvider,
          kind: 'manhua',
        });
      }

      const requests = candidateRequests.filter((candidate) => {
        const existingIndex = findMatchingHomeShelfIndex(filteredShelves, candidate);
        if (existingIndex === -1) {
          return true;
        }
        const existingShelf = filteredShelves[existingIndex];
        return existingShelf === undefined || existingShelf.items.length < HOME_MIN_SHELF_ITEMS;
      });

      if (requests.length > 0) {
        const baseTimeoutMs = deps.liveFallbackTimeoutMs ?? DEFAULT_LIVE_FALLBACK_TIMEOUT_MS;
        const timeoutMs = filteredShelves.some((shelf) => shelf.items.length > 0)
          ? Math.min(baseTimeoutMs, HOME_SUPPLEMENT_TIMEOUT_MS)
          : baseTimeoutMs;
        const abortController = new AbortController();
        const timer = setTimeout(() => {
          abortController.abort();
        }, timeoutMs);

        try {
          const settled = await Promise.allSettled(
            requests.map((req) =>
              req.provider.getDiscoverPage({
                kind: req.kind,
                sort: req.sort,
                locale: common.data.locale,
                region: common.data.region,
                page: 1,
                safeMode: common.data.safeMode,
                signal: abortController.signal,
              }),
            ),
          );

          const mergedShelves: CatalogHomeShelf[] = [...filteredShelves];
          const itemsByProvider = new Map<
            CatalogProviderId,
            {
              readonly policy: ProviderPolicy;
              readonly items: CanonicalMediaItem[];
              upstreamMaxAgeSeconds: number | null;
            }
          >();
          let anyLiveSuccess = false;

          for (let index = 0; index < requests.length; index += 1) {
            const req = requests[index];
            const res = settled[index];
            if (req === undefined || res === undefined) {
              continue;
            }
            const policy = req.provider.getPolicy();
            if (policy.noStore || !canCacheSurface(policy)) {
              liveForcedNoStore = true;
            }
            if (res.status !== 'fulfilled' || !res.value.ok) {
              partial = true;
              if (!failedShelfIds.includes(req.shelfId)) {
                failedShelfIds.push(req.shelfId);
              }
              continue;
            }
            const upstreamMaxAge =
              res.value.retention?.noStore === true
                ? 0
                : res.value.retention?.cacheMaxAgeSeconds ?? res.value.data.cacheMaxAgeSeconds;
            if (upstreamMaxAge === 0) {
              liveForcedNoStore = true;
            }
            const liveItems = filterEligibleItems(res.value.data.items, deps.policies, nowMs).slice(
              0,
              HOME_MAX_SHELF_ITEMS,
            );
            if (liveItems.length === 0) {
              continue;
            }
            anyLiveSuccess = true;
            const existingBucket = itemsByProvider.get(req.provider.providerId);
            if (existingBucket !== undefined) {
              existingBucket.items.push(...liveItems);
              if (upstreamMaxAge !== null) {
                existingBucket.upstreamMaxAgeSeconds =
                  existingBucket.upstreamMaxAgeSeconds === null
                    ? upstreamMaxAge
                    : Math.min(existingBucket.upstreamMaxAgeSeconds, upstreamMaxAge);
              }
            } else {
              itemsByProvider.set(req.provider.providerId, {
                policy,
                items: [...liveItems],
                upstreamMaxAgeSeconds: upstreamMaxAge,
              });
            }

            const existingIndex = findMatchingHomeShelfIndex(mergedShelves, req);
            const existingShelf = existingIndex !== -1 ? mergedShelves[existingIndex] : undefined;
            if (existingShelf !== undefined) {
              const combinedItems = deduplicateItems([...existingShelf.items, ...liveItems]).slice(
                0,
                HOME_MAX_SHELF_ITEMS,
              );
              mergedShelves[existingIndex] = {
                ...existingShelf,
                provider:
                  existingShelf.items.length > 0 ? existingShelf.provider : req.provider.providerId,
                items: combinedItems,
                partial: false,
              };
            } else {
              mergedShelves.push({
                id: req.shelfId,
                titleKey: req.titleKey,
                category: req.category,
                sort: req.sort,
                provider: req.provider.providerId,
                timeWindow: req.timeWindow,
                items: liveItems,
                partial: false,
              });
            }
          }

          if (anyLiveSuccess) {
            freshnessSource = 'live';
            filteredShelves = mergedShelves
              .filter((shelf) => shelf.items.length > 0)
              .sort((left, right) => getHomeShelfSortRank(left) - getHomeShelfSortRank(right));
            for (const bucket of itemsByProvider.values()) {
              await persistLiveItemsSafely(
                deps.indexRepository,
                bucket.policy,
                deduplicateItems(bucket.items),
                bucket.upstreamMaxAgeSeconds,
              );
            }
          }
        } finally {
          clearTimeout(timer);
        }
      }

      if (filteredFeatured.length < HOME_MIN_FEATURED_ITEMS && filteredShelves.length > 0) {
        filteredFeatured = backfillFeaturedItems(
          filteredFeatured,
          filteredShelves,
          HOME_MAX_FEATURED_ITEMS,
        );
      }

      const allItems = [
        ...filteredFeatured,
        ...filteredShelves.flatMap((shelf) => shelf.items),
      ];
      const baseTtl =
        allItems.length === 0 ? DEFAULT_TTL_SECONDS.empty : DEFAULT_TTL_SECONDS.trending;
      const computedDirective = computeCacheDirective(
        allItems,
        deps.policies,
        allItems.length === 0 ? 'empty' : 'trending',
        baseTtl,
      );
      const noStore = liveForcedNoStore || computedDirective.noStore;
      const ttlSeconds = noStore ? 0 : computedDirective.ttlSeconds;

      const payload: CatalogHomePayload = {
        featured: filteredFeatured,
        shelves: filteredShelves,
        partial: partial || failedShelfIds.length > 0,
        failedShelfIds,
        freshness: buildFreshness(freshnessSource, nowMs, ttlSeconds, noStore),
        snapshotVersion: home.snapshotVersion,
        attributions: collectAttributions(allItems),
        noStore,
      };

      if (!noStore && ttlSeconds > 0 && deps.cache !== undefined) {
        deps.cache.set(cacheKey, payload, {
          provider: 'index',
          policyVersion,
          ttlSeconds,
          noStore: false,
        });
      }

      if (!noStore && ttlSeconds > 0 && deps.persistentCache !== undefined) {
        const cacheTarget = resolveHomePersistentCacheTarget(allItems, deps.policies);
        if (cacheTarget !== null) {
          await deps.persistentCache.set(cacheKey, payload, {
            provider: cacheTarget.provider,
            mediaId: 'home',
            policyVersion: cacheTarget.policyVersion,
            fetchedAtMs: nowMs,
            ttlSeconds,
          });
        }
      }

      return jsonResponse(
        payload,
        200,
        noStore || ttlSeconds <= 0 ? 'no-store' : `public, max-age=${ttlSeconds}`,
      );
    });
  }

  if (path === '/v1/discover') {
    const common = parseCommonQueryParams(queryRecord, { allowKind: true, allowLimit: true });
    if (!common.ok) {
      return common.response;
    }

    const discoverExtraSchema = z.object({
      genre: z.string().min(1).max(40).optional(),
      year: yearQuerySchema,
      sort: discoverSortSchema.default('popular'),
      cursor: z.string().min(1).max(512).optional(),
    });
    const extraParsed = discoverExtraSchema.safeParse({
      genre: queryRecord.genre,
      year: queryRecord.year,
      sort: queryRecord.sort,
      cursor: queryRecord.cursor,
    });
    if (!extraParsed.success) {
      return validationErrorResponse('INVALID_DISCOVER_QUERY');
    }

    const filterHash = buildFilterHash({
      kind: common.data.kind,
      genre: extraParsed.data.genre,
      year: extraParsed.data.year,
      locale: common.data.locale.toLowerCase(),
      region: common.data.region.toUpperCase(),
      safeMode: common.data.safeMode,
    });

    let offset = 0;
    let cursorSnapshotVersion: string | undefined;
    let cursorPolicyVersion: number | undefined;
    let cursorLivePage: number | undefined;
    if (extraParsed.data.cursor !== undefined) {
      const decodedCursor = decodeOpaqueCursor(extraParsed.data.cursor, {
        filterHash,
        locale: common.data.locale,
        region: common.data.region,
        source: 'index',
        sort: extraParsed.data.sort,
      });
      if (decodedCursor === null) {
        return validationErrorResponse('INVALID_CURSOR', 'cursor');
      }
      offset = decodedCursor.offset;
      cursorSnapshotVersion = decodedCursor.snapshotVersion;
      cursorPolicyVersion = decodedCursor.policyVersion;
      cursorLivePage = decodedCursor.livePage;
    }

    const cacheKey = buildCatalogCacheKey({
      provider: 'index',
      endpoint: '/v1/discover',
      locale: common.data.locale,
      region: common.data.region,
      params: {
        kind: common.data.kind,
        genre: extraParsed.data.genre,
        year: extraParsed.data.year,
        sort: extraParsed.data.sort,
        limit: common.data.limit,
        offset,
        livePage: cursorLivePage,
        titlePreference: common.data.titlePreference === 'original' ? 'original' : undefined,
      },
      safeMode: common.data.safeMode,
      policyVersion,
    });

    if (
      cursorPolicyVersion !== undefined &&
      cursorPolicyVersion !== policyVersion
    ) {
      return staleCursorResponse();
    }

    if (cursorSnapshotVersion === undefined) {
      const cachedResponse = tryServeCachedResponse(
        deps.cache,
        cacheKey,
        policyVersion,
        deps.policies,
        nowMs,
      );
      if (cachedResponse !== null) {
        return cachedResponse;
      }
    }

    return runWithSingleFlight(deps.singleFlight, cacheKey, async () => {
      const isLiveCursor = cursorLivePage !== undefined;
      const livePage = cursorLivePage ?? 1;
      const discoverIndexParams = {
        kind: common.data.kind,
        genre: extraParsed.data.genre,
        year: extraParsed.data.year,
        sort: extraParsed.data.sort,
        locale: common.data.locale,
        region: common.data.region,
        safeMode: common.data.safeMode,
        offset,
        limit: common.data.limit,
      };
      let result: CatalogIndexQueryResult = isLiveCursor
        ? {
            items: [],
            totalCount: 0,
            snapshotVersion: cursorSnapshotVersion ?? 'v0',
          }
        : await deps.indexRepository.discover(discoverIndexParams);

      if (
        !isLiveCursor &&
        cursorSnapshotVersion !== undefined &&
        cursorSnapshotVersion !== result.snapshotVersion
      ) {
        return staleCursorResponse();
      }

      let eligible = filterEligibleItems(result.items, deps.policies, nowMs);
      let freshnessSource: CatalogFreshness['source'] = isLiveCursor ? 'live' : 'index';
      let partial = result.partial === true;
      const failedProviders: CatalogProviderId[] = [];
      let totalEstimate = result.totalCount;
      let liveForcedNoStore = false;
      let maxLiveTotalPages = 0;

      const discoverTargets: { readonly provider: ProviderPort; readonly kind: CatalogMediaKind }[] = [];
      if (offset === 0 || isLiveCursor) {
        if (common.data.kind !== undefined) {
          if (isLiveCursor || eligible.length < common.data.limit) {
            const provider = selectSingleLiveProvider(deps.liveProviders, common.data.kind);
            if (provider !== null) {
              discoverTargets.push({ provider, kind: common.data.kind });
            }
          }
        } else {
          const representedKinds = new Set<CatalogMediaKind>(
            eligible.map((item) => item.kind),
          );
          const needsAllKinds = isLiveCursor || eligible.length < common.data.limit;
          for (const targetKind of ALL_PRIMARY_KINDS) {
            if (!needsAllKinds && representedKinds.has(targetKind)) {
              continue;
            }
            const provider = selectSingleLiveProvider(deps.liveProviders, targetKind);
            if (provider !== null) {
              discoverTargets.push({ provider, kind: targetKind });
            }
          }
        }
      }

      if (discoverTargets.length > 0) {
        const timeoutMs = deps.liveFallbackTimeoutMs ?? DEFAULT_LIVE_FALLBACK_TIMEOUT_MS;
        const abortController = new AbortController();
        const timer = setTimeout(() => {
          abortController.abort();
        }, timeoutMs);

        try {
          const settled = await Promise.allSettled(
            discoverTargets.map((target) =>
              target.provider.getDiscoverPage({
                kind: target.kind,
                sort: extraParsed.data.sort,
                locale: common.data.locale,
                region: common.data.region,
                page: livePage,
                genre: extraParsed.data.genre,
                year: extraParsed.data.year,
                safeMode: common.data.safeMode,
                signal: abortController.signal,
              }),
            ),
          );

          const collectedBuckets: CanonicalMediaItem[][] = [];
          const itemsByProvider = new Map<
            CatalogProviderId,
            {
              readonly policy: ProviderPolicy;
              readonly items: CanonicalMediaItem[];
              upstreamMaxAgeSeconds: number | null;
            }
          >();
          let anySucceeded = false;

          for (let index = 0; index < discoverTargets.length; index += 1) {
            const target = discoverTargets[index];
            const outcome = settled[index];
            if (target === undefined || outcome === undefined) {
              continue;
            }
            const livePolicy = target.provider.getPolicy();
            if (livePolicy.noStore || !canCacheSurface(livePolicy)) {
              liveForcedNoStore = true;
            }
            if (outcome.status !== 'fulfilled' || !outcome.value.ok) {
              partial = true;
              if (!failedProviders.includes(target.provider.providerId)) {
                failedProviders.push(target.provider.providerId);
              }
              continue;
            }
            anySucceeded = true;
            maxLiveTotalPages = Math.max(maxLiveTotalPages, outcome.value.data.totalPages);
            const upstreamMaxAge =
              outcome.value.retention?.noStore === true
                ? 0
                : outcome.value.retention?.cacheMaxAgeSeconds ??
                  outcome.value.data.cacheMaxAgeSeconds;
            if (upstreamMaxAge === 0) {
              liveForcedNoStore = true;
            }
            const bucketItems = filterEligibleItems(
              outcome.value.data.items,
              deps.policies,
              nowMs,
            );
            collectedBuckets.push(bucketItems);
            const existingBucket = itemsByProvider.get(target.provider.providerId);
            if (existingBucket !== undefined) {
              existingBucket.items.push(...bucketItems);
              if (upstreamMaxAge !== null) {
                existingBucket.upstreamMaxAgeSeconds =
                  existingBucket.upstreamMaxAgeSeconds === null
                    ? upstreamMaxAge
                    : Math.min(existingBucket.upstreamMaxAgeSeconds, upstreamMaxAge);
              }
            } else {
              itemsByProvider.set(target.provider.providerId, {
                policy: livePolicy,
                items: [...bucketItems],
                upstreamMaxAgeSeconds: upstreamMaxAge,
              });
            }
          }

          if (anySucceeded) {
            const mergedLive =
              collectedBuckets.length === 1
                ? (collectedBuckets[0] ?? [])
                : interleaveMediaBuckets(collectedBuckets);
            freshnessSource = 'live';
            if (isLiveCursor) {
              eligible = deduplicateItems(mergedLive).slice(0, common.data.limit);
              totalEstimate = eligible.length;
            } else {
              for (const bucket of itemsByProvider.values()) {
                await persistLiveItemsSafely(
                  deps.indexRepository,
                  bucket.policy,
                  deduplicateItems(bucket.items),
                  bucket.upstreamMaxAgeSeconds,
                );
              }
              const refreshed = await deps.indexRepository.discover(discoverIndexParams);
              result = refreshed;
              const refreshedEligible = filterEligibleItems(refreshed.items, deps.policies, nowMs);
              const combinedLiveDiscover =
                common.data.kind === undefined && refreshedEligible.length > 0
                  ? interleaveMediaBuckets([refreshedEligible, ...collectedBuckets])
                  : [...refreshedEligible, ...mergedLive];
              eligible = deduplicateItems(combinedLiveDiscover).slice(
                0,
                common.data.limit,
              );
              totalEstimate = Math.max(refreshed.totalCount, eligible.length);
            }
          }
        } catch {
          partial = true;
          for (const target of discoverTargets) {
            if (!failedProviders.includes(target.provider.providerId)) {
              failedProviders.push(target.provider.providerId);
            }
          }
        } finally {
          clearTimeout(timer);
        }
      }

      const nextOffset = offset + result.items.length;
      const hasMoreIndex = !isLiveCursor && nextOffset < result.totalCount;
      const hasMoreLive = maxLiveTotalPages > livePage;
      const nextCursor = hasMoreIndex
        ? encodeOpaqueCursor({
            v: 1,
            offset: nextOffset,
            filterHash,
            locale: common.data.locale.toLowerCase(),
            region: common.data.region.toUpperCase(),
            source: 'index',
            sort: extraParsed.data.sort,
            snapshotVersion: result.snapshotVersion,
            policyVersion,
          })
        : hasMoreLive
          ? encodeOpaqueCursor({
              v: 1,
              offset: 0,
              filterHash,
              locale: common.data.locale.toLowerCase(),
              region: common.data.region.toUpperCase(),
              source: 'index',
              sort: extraParsed.data.sort,
              snapshotVersion: result.snapshotVersion,
              policyVersion,
              livePage: livePage + 1,
            })
          : null;

      const surface: CatalogCacheSurface =
        eligible.length === 0
          ? 'empty'
          : extraParsed.data.sort === 'trending'
            ? 'trending'
            : 'shelf';
      const baseTtl = DEFAULT_TTL_SECONDS[surface];
      const cacheDirective = computeCacheDirective(
        eligible,
        deps.policies,
        surface,
        baseTtl,
      );
      const noStore = liveForcedNoStore || cacheDirective.noStore;
      const ttlSeconds = noStore
        ? 0
        : freshnessSource === 'live'
          ? Math.min(cacheDirective.ttlSeconds, SPARSE_INDEX_TTL_SECONDS)
          : cacheDirective.ttlSeconds;

      const payload: CatalogListPayload = {
        items: eligible,
        nextCursor,
        totalEstimate,
        partial,
        failedProviders,
        freshness: buildFreshness(freshnessSource, nowMs, ttlSeconds, noStore),
        snapshotVersion: result.snapshotVersion,
        attributions: collectAttributions(eligible),
        noStore,
      };

      if (!noStore && ttlSeconds > 0 && deps.cache !== undefined) {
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
        noStore || ttlSeconds <= 0 ? 'no-store' : `public, max-age=${ttlSeconds}`,
      );
    });
  }

  if (path === '/v1/search') {
    const common = parseCommonQueryParams(queryRecord, { allowKind: true, allowLimit: true });
    if (!common.ok) {
      return common.response;
    }

    const searchExtraSchema = z.object({
      q: z.string().trim().min(1).max(120),
      cursor: z.string().min(1).max(512).optional(),
    });
    const extraParsed = searchExtraSchema.safeParse({
      q: queryRecord.q,
      cursor: queryRecord.cursor,
    });
    if (!extraParsed.success) {
      return validationErrorResponse('INVALID_SEARCH_QUERY', 'q');
    }

    const normalizedQuery = extraParsed.data.q.trim().toLowerCase();
    const filterHash = buildFilterHash({
      q: normalizedQuery,
      kind: common.data.kind,
      locale: common.data.locale.toLowerCase(),
      region: common.data.region.toUpperCase(),
      safeMode: common.data.safeMode,
    });

    let offset = 0;
    let cursorSnapshotVersion: string | undefined;
    let cursorPolicyVersion: number | undefined;
    let cursorLivePage: number | undefined;
    if (extraParsed.data.cursor !== undefined) {
      const decodedCursor = decodeOpaqueCursor(extraParsed.data.cursor, {
        filterHash,
        locale: common.data.locale,
        region: common.data.region,
        source: 'search',
        sort: 'relevance',
      });
      if (decodedCursor === null) {
        return validationErrorResponse('INVALID_CURSOR', 'cursor');
      }
      offset = decodedCursor.offset;
      cursorSnapshotVersion = decodedCursor.snapshotVersion;
      cursorPolicyVersion = decodedCursor.policyVersion;
      cursorLivePage = decodedCursor.livePage;
    }

    if (
      cursorPolicyVersion !== undefined &&
      cursorPolicyVersion !== policyVersion
    ) {
      return staleCursorResponse();
    }

    const cacheKey = buildCatalogCacheKey({
      provider: 'index',
      endpoint: '/v1/search',
      locale: common.data.locale,
      region: common.data.region,
      params: {
        q: normalizedQuery,
        kind: common.data.kind,
        limit: common.data.limit,
        offset,
        livePage: cursorLivePage,
        titlePreference: common.data.titlePreference === 'original' ? 'original' : undefined,
      },
      safeMode: common.data.safeMode,
      policyVersion,
    });

    if (cursorSnapshotVersion === undefined) {
      const cachedResponse = tryServeCachedResponse(
        deps.cache,
        cacheKey,
        policyVersion,
        deps.policies,
        nowMs,
      );
      if (cachedResponse !== null) {
        return cachedResponse;
      }
    }

    return runWithSingleFlight(deps.singleFlight, cacheKey, async () => {
      const isLiveCursor = cursorLivePage !== undefined;
      const livePage = cursorLivePage ?? 1;
      const localResult: CatalogIndexQueryResult = isLiveCursor
        ? {
            items: [],
            totalCount: 0,
            snapshotVersion: cursorSnapshotVersion ?? 'v0',
          }
        : await deps.indexRepository.search({
            query: extraParsed.data.q,
            kind: common.data.kind,
            locale: common.data.locale,
            region: common.data.region,
            safeMode: common.data.safeMode,
            offset,
            limit: common.data.limit,
          });

      if (
        !isLiveCursor &&
        cursorSnapshotVersion !== undefined &&
        cursorSnapshotVersion !== localResult.snapshotVersion
      ) {
        return staleCursorResponse();
      }

      let combinedItems = filterEligibleItems(localResult.items, deps.policies, nowMs);
      let freshnessSource: CatalogFreshness['source'] = isLiveCursor ? 'live' : 'index';
      let partial = localResult.partial === true;
      const failedProviders: CatalogProviderId[] = [];
      let liveForcedNoStore = false;
      let liveTtlCapSeconds = SEARCH_DEFAULT_TTL_SECONDS;
      let maxLiveTotalPages = 0;

      const fallbackThreshold = deps.fallbackMinResults ?? DEFAULT_FALLBACK_MIN_RESULTS;
      let selectedProviders: ProviderPort[] = [];
      if (offset === 0 || isLiveCursor) {
        if (common.data.kind !== undefined) {
          if (isLiveCursor || combinedItems.length < fallbackThreshold) {
            selectedProviders = selectLiveProvidersForSearch(
              deps.liveProviders,
              common.data.kind,
              new Set(),
            );
          }
        } else {
          const representedKinds = new Set<CatalogMediaKind>(
            combinedItems.map((item) => item.kind),
          );
          selectedProviders = selectLiveProvidersForSearch(
            deps.liveProviders,
            undefined,
            isLiveCursor || combinedItems.length < fallbackThreshold
              ? new Set()
              : representedKinds,
          );
        }
      }

      if (selectedProviders.length > 0) {
        const timeoutMs = deps.liveFallbackTimeoutMs ?? DEFAULT_LIVE_FALLBACK_TIMEOUT_MS;
        const abortController = new AbortController();
        const timer = setTimeout(() => {
          abortController.abort();
        }, timeoutMs);

        try {
          const settled = await Promise.allSettled(
            selectedProviders.map((provider) =>
              provider.search({
                query: extraParsed.data.q,
                kind: common.data.kind ?? null,
                locale: common.data.locale,
                region: common.data.region,
                page: livePage,
                safeMode: common.data.safeMode,
                signal: abortController.signal,
              }),
            ),
          );

          const liveBuckets: CanonicalMediaItem[][] = [];
          const retentionEntries: {
            readonly policy: ProviderPolicy;
            readonly upstreamMaxAge: number | null;
          }[] = [];
          let anySucceeded = false;

          for (let index = 0; index < selectedProviders.length; index += 1) {
            const liveProvider = selectedProviders[index];
            const outcome = settled[index];
            if (liveProvider === undefined || outcome === undefined) {
              continue;
            }
            const livePolicy = liveProvider.getPolicy();
            if (livePolicy.noStore || !canCacheSurface(livePolicy)) {
              liveForcedNoStore = true;
              liveTtlCapSeconds = 0;
            }
            if (outcome.status === 'fulfilled' && outcome.value.ok) {
              anySucceeded = true;
              maxLiveTotalPages = Math.max(maxLiveTotalPages, outcome.value.data.totalPages);
              const eligibleLiveItems = filterEligibleItems(
                outcome.value.data.items,
                deps.policies,
                nowMs,
              );
              liveBuckets.push(eligibleLiveItems);
              const upstreamMaxAge =
                outcome.value.retention?.noStore === true
                  ? 0
                  : outcome.value.retention?.cacheMaxAgeSeconds ??
                    outcome.value.data.cacheMaxAgeSeconds;
              if (upstreamMaxAge === 0) {
                liveForcedNoStore = true;
                liveTtlCapSeconds = 0;
              } else {
                retentionEntries.push({ policy: livePolicy, upstreamMaxAge });
              }
              await persistLiveItemsSafely(
                deps.indexRepository,
                livePolicy,
                eligibleLiveItems,
                upstreamMaxAge,
              );
            } else {
              partial = true;
              if (!failedProviders.includes(liveProvider.providerId)) {
                failedProviders.push(liveProvider.providerId);
              }
            }
          }

          if (anySucceeded) {
            const mergedAll =
              common.data.kind === undefined && combinedItems.length > 0
                ? interleaveMediaBuckets([combinedItems, ...liveBuckets])
                : [
                    ...combinedItems,
                    ...(liveBuckets.length === 1
                      ? (liveBuckets[0] ?? [])
                      : interleaveMediaBuckets(liveBuckets)),
                  ];
            combinedItems = deduplicateItems(mergedAll).slice(
              0,
              common.data.limit,
            );
            freshnessSource = 'live';
            if (!liveForcedNoStore) {
              const liveSurface: CatalogCacheSurface =
                combinedItems.length === 0 ? 'empty' : 'shelf';
              for (const entry of retentionEntries) {
                const liveTtl = computeEffectiveTtlSeconds(
                  entry.policy,
                  liveSurface,
                  entry.upstreamMaxAge,
                );
                liveTtlCapSeconds = Math.min(liveTtlCapSeconds, liveTtl);
                if (liveTtlCapSeconds <= 0) {
                  liveForcedNoStore = true;
                  break;
                }
              }
            }
          }
        } catch {
          partial = true;
          for (const provider of selectedProviders) {
            if (!failedProviders.includes(provider.providerId)) {
              failedProviders.push(provider.providerId);
            }
          }
        } finally {
          clearTimeout(timer);
        }
      }

      const deduped = deduplicateItems(combinedItems);
      const nextOffset = offset + localResult.items.length;
      const hasMoreIndex = !isLiveCursor && nextOffset < localResult.totalCount;
      const hasMoreLive = maxLiveTotalPages > livePage;
      const nextCursor = hasMoreIndex
        ? encodeOpaqueCursor({
            v: 1,
            offset: nextOffset,
            filterHash,
            locale: common.data.locale.toLowerCase(),
            region: common.data.region.toUpperCase(),
            source: 'search',
            sort: 'relevance',
            snapshotVersion: localResult.snapshotVersion,
            policyVersion,
          })
        : hasMoreLive
          ? encodeOpaqueCursor({
              v: 1,
              offset: 0,
              filterHash,
              locale: common.data.locale.toLowerCase(),
              region: common.data.region.toUpperCase(),
              source: 'search',
              sort: 'relevance',
              snapshotVersion: localResult.snapshotVersion,
              policyVersion,
              livePage: livePage + 1,
            })
          : null;

      const baseTtl =
        deduped.length === 0 ? DEFAULT_TTL_SECONDS.empty : SEARCH_DEFAULT_TTL_SECONDS;
      const surface: CatalogCacheSurface = deduped.length === 0 ? 'empty' : 'shelf';
      const directive = computeCacheDirective(
        deduped,
        deps.policies,
        surface,
        Math.min(baseTtl, liveTtlCapSeconds),
      );
      const noStore = liveForcedNoStore || directive.noStore;
      const ttlSeconds = noStore ? 0 : directive.ttlSeconds;

      const payload: CatalogListPayload = {
        items: deduped,
        nextCursor,
        totalEstimate: Math.max(localResult.totalCount, deduped.length),
        partial,
        failedProviders,
        freshness: buildFreshness(freshnessSource, nowMs, ttlSeconds, noStore),
        snapshotVersion: localResult.snapshotVersion,
        attributions: collectAttributions(deduped),
        noStore,
      };

      if (!noStore && ttlSeconds > 0 && deps.cache !== undefined) {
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
        noStore || ttlSeconds <= 0 ? 'no-store' : `public, max-age=${ttlSeconds}`,
      );
    });
  }

  const personMatch = /^\/v1\/people\/([^/]+)\/([^/]+)$/.exec(path);
  if (personMatch?.[1] !== undefined && personMatch[2] !== undefined) {
    const common = parseCommonQueryParams(queryRecord, { allowKind: false, allowLimit: false });
    if (!common.ok) return common.response;
    return handlePersonDetails({
      provider: personMatch[1], personId: personMatch[2], page: queryRecord.page,
      locale: common.data.locale, region: common.data.region, safeMode: common.data.safeMode,
      signal: request.signal, providers: deps.liveProviders ?? [], policies: deps.policies,
      timeoutMs: deps.liveFallbackTimeoutMs ?? DEFAULT_LIVE_FALLBACK_TIMEOUT_MS,
    });
  }

  const mediaMatch = /^\/v1\/media\/([^/]+)$/.exec(path);
  if (mediaMatch !== null && mediaMatch[1] !== undefined) {
    const mediaId = decodeURIComponent(mediaMatch[1]);
    const common = parseCommonQueryParams(queryRecord, { allowKind: false, allowLimit: false });
    if (!common.ok) {
      return common.response;
    }
    if (mediaId.trim().length === 0) {
      return validationErrorResponse('INVALID_MEDIA_QUERY', 'mediaId');
    }

    const cacheKey = buildCatalogCacheKey({
      provider: 'index',
      endpoint: `/v1/media/${mediaId}`,
      locale: common.data.locale,
      region: common.data.region,
      params: {
        titlePreference: common.data.titlePreference === 'original' ? 'original' : undefined,
      },
      safeMode: common.data.safeMode,
      policyVersion: 0,
    });

    const cachedResponse = tryServeCachedResponse(
      deps.cache,
      cacheKey,
      undefined,
      deps.policies,
      nowMs,
      { isDetail: true },
    );
    if (cachedResponse !== null) {
      return cachedResponse;
    }

    return runWithSingleFlight(deps.singleFlight, cacheKey, async () => {
      if (deps.persistentCache !== undefined) {
        const persisted = await deps.persistentCache.get(cacheKey, nowMs);
        const response = serveCacheLookup(persisted, deps.policies, nowMs, { isDetail: true });
        if (response !== null) return response;
      }
      let detail = await deps.indexRepository.getMediaById({
        id: mediaId,
        locale: common.data.locale,
        region: common.data.region,
        safeMode: common.data.safeMode,
      });
      let freshnessSource: CatalogFreshness['source'] = 'index';
      let liveDetailError: CatalogError | null = null;
      let liveDetailMaxAgeSeconds: number | null = null;
      let liveDetailNoStore = false;

      if (detail === null) {
        const liveRef = parseLiveMediaRef(mediaId);
        const liveProvider =
          liveRef !== null ? findLiveProviderById(deps.liveProviders, liveRef.provider) : null;
        if (liveRef !== null && liveProvider !== null) {
          const timeoutMs = deps.liveFallbackTimeoutMs ?? DEFAULT_LIVE_FALLBACK_TIMEOUT_MS;
          const abortController = new AbortController();
          const timer = setTimeout(() => {
            abortController.abort();
          }, timeoutMs);
          try {
            const liveDetailRes = await liveProvider.getDetails({
              externalId: liveRef.externalId,
              kind: liveRef.kind,
              locale: common.data.locale,
              region: common.data.region,
              safeMode: common.data.safeMode,
              signal: abortController.signal,
            });
            if (liveDetailRes.ok) {
              if (common.data.safeMode && hasAdultGenreMarker(liveDetailRes.data.genres)) {
                liveDetailError = {
                  kind: 'ageRestricted',
                  resource: 'catalog-media',
                  retryable: false,
                };
              } else {
                detail = liveDetailRes.data;
                freshnessSource = 'live';
                liveDetailMaxAgeSeconds = liveDetailRes.retention?.cacheMaxAgeSeconds ?? null;
                liveDetailNoStore = liveDetailRes.retention?.noStore === true || liveDetailMaxAgeSeconds === 0;
                await persistLiveItemsSafely(
                  deps.indexRepository,
                  liveProvider.getPolicy(),
                  [detail],
                  liveDetailNoStore ? 0 : liveDetailMaxAgeSeconds,
                );
              }
            } else {
              liveDetailError = liveDetailRes.error;
            }
          } catch {
            liveDetailError = { kind: 'unknown', message: 'LIVE_DETAIL_THREW', retryable: true };
            detail = null;
          } finally {
            clearTimeout(timer);
          }
        }
      } else if (
        !detail.isTombstoned &&
        !isExpiredIso(detail.expiresAt, nowMs) &&
        common.data.safeMode &&
        hasAdultGenreMarker(detail.genres)
      ) {
        return ageRestrictedResponse();
      } else if (
        !detail.isTombstoned &&
        !isExpiredIso(detail.expiresAt, nowMs) &&
        ((detail.kind === 'movie' && detail.runtimeMinutes === null) ||
          (detail.kind === 'series' && detail.seasons.length === 0) ||
          ((detail.kind === 'movie' || detail.kind === 'series' || detail.kind === 'anime') &&
            (detail.trailers === undefined || detail.trailers.length === 0) &&
            (detail.cast === undefined || detail.cast.length === 0))) &&
        /^\d+$/.test(detail.providerExternalId)
      ) {
        const liveProvider = findLiveProviderById(deps.liveProviders, detail.provider);
        if (liveProvider !== null) {
          const timeoutMs = deps.liveFallbackTimeoutMs ?? DEFAULT_LIVE_FALLBACK_TIMEOUT_MS;
          const abortController = new AbortController();
          const timer = setTimeout(() => {
            abortController.abort();
          }, timeoutMs);
          try {
            const liveDetailRes = await liveProvider.getDetails({
              externalId: detail.providerExternalId,
              kind: detail.kind,
              locale: common.data.locale,
              region: common.data.region,
              safeMode: common.data.safeMode,
              signal: abortController.signal,
            });
            if (liveDetailRes.ok) {
              detail = mergeLiveDetailWithIndex(detail, liveDetailRes.data);
              freshnessSource = 'live';
              liveDetailMaxAgeSeconds = liveDetailRes.retention?.cacheMaxAgeSeconds ?? null;
              liveDetailNoStore =
                liveDetailRes.retention?.noStore === true || liveDetailMaxAgeSeconds === 0;
            } else if (liveDetailRes.error.kind === 'ageRestricted') {
              detail = null;
              liveDetailError = liveDetailRes.error;
            }
          } catch {
            freshnessSource = 'index';
          } finally {
            clearTimeout(timer);
          }
        }
      }

      if (detail === null) {
        if (liveDetailError !== null) {
          if (liveDetailError.kind === 'ageRestricted') {
            return ageRestrictedResponse();
          }
          if (liveDetailError.kind === 'rateLimited') {
            const headers: Record<string, string> = {
              ...CORS_HEADERS,
              'Content-Type': 'application/json; charset=utf-8',
              'Cache-Control': 'no-store',
              'X-Content-Type-Options': 'nosniff',
            };
            if (liveDetailError.retryAfterSeconds !== null) {
              headers['Retry-After'] = String(Math.max(1, liveDetailError.retryAfterSeconds));
            }
            return new Response(
              JSON.stringify({
                code: 'rate_limited',
                error: {
                  kind: 'rateLimited',
                  message: 'RATE_LIMITED',
                  retryAfterSeconds: liveDetailError.retryAfterSeconds,
                },
              }),
              { status: 429, headers },
            );
          }
          if (liveDetailError.kind === 'providerDisabled') {
            return jsonResponse(
              {
                code: 'provider_disabled',
                provider: liveDetailError.provider,
                error: { kind: 'providerDisabled', message: 'PROVIDER_DISABLED' },
              },
              503,
              'no-store',
            );
          }
          if (liveDetailError.kind !== 'notFound') {
            const message =
              liveDetailError.kind === 'validation' || liveDetailError.kind === 'unknown'
                ? liveDetailError.message
                : liveDetailError.kind.toUpperCase();
            return jsonResponse(
              {
                code: 'upstream_detail_error',
                error: { kind: liveDetailError.kind, message },
              },
              502,
              'no-store',
            );
          }
        }
        return jsonResponse(
          { error: { kind: 'notFound', message: 'MEDIA_NOT_FOUND' } },
          404,
          'no-store',
        );
      }

      if (detail.isTombstoned) {
        const tombstoned = applyTombstoneToDetail(detail);
        const payload: CatalogDetailPayload = {
          item: tombstoned,
          freshness: buildFreshness('index', nowMs, 0, true),
          attributions: [],
          noStore: true,
        };
        return jsonResponse(payload, 200, 'no-store');
      }

      if (isExpiredIso(detail.expiresAt, nowMs)) {
        return jsonResponse(
          { error: { kind: 'notFound', message: 'MEDIA_EXPIRED' } },
          404,
          'no-store',
        );
      }

      if (common.data.safeMode && hasAdultGenreMarker(detail.genres)) {
        return ageRestrictedResponse();
      }

      const providerPolicy = resolveProviderPolicy(detail.provider, deps.policies);
      if (providerPolicy !== undefined) {
        if (
          !isProviderEnabled(providerPolicy) ||
          !isKindAllowedByPolicy(providerPolicy, detail.kind) ||
          !isPolicyVersionValid(detail.policyVersion, providerPolicy)
        ) {
          return jsonResponse(
            {
              code: 'provider_disabled',
              provider: detail.provider,
              error: { kind: 'providerDisabled', message: 'PROVIDER_DISABLED' },
            },
            503,
            'no-store',
          );
        }
      }

      const policyFilteredDetail =
        providerPolicy !== undefined ? filterMediaDetailByPolicy(detail, providerPolicy) : detail;

      const cacheDirective = computeCacheDirective(
        [policyFilteredDetail],
        deps.policies,
        'detail',
        DEFAULT_TTL_SECONDS.detail,
      );
      const detailTtlSeconds = liveDetailMaxAgeSeconds === null
        ? cacheDirective.ttlSeconds
        : Math.min(cacheDirective.ttlSeconds, liveDetailMaxAgeSeconds);
      const detailNoStore = cacheDirective.noStore || liveDetailNoStore || detailTtlSeconds <= 0;

      const payload: CatalogDetailPayload = {
        item: policyFilteredDetail,
        freshness: buildFreshness(
          freshnessSource,
          nowMs,
          detailTtlSeconds,
          detailNoStore,
        ),
        attributions: collectAttributions([policyFilteredDetail]),
        noStore: detailNoStore,
      };

      if (!detailNoStore && detailTtlSeconds > 0 && deps.cache !== undefined) {
        deps.cache.set(cacheKey, payload, {
          provider: policyFilteredDetail.provider,
          policyVersion: policyFilteredDetail.policyVersion,
          ttlSeconds: detailTtlSeconds,
          noStore: false,
        });
      }

      if (!detailNoStore && deps.persistentCache !== undefined) {
        await deps.persistentCache.set(cacheKey, payload, {
          provider: policyFilteredDetail.provider,
          mediaId: policyFilteredDetail.id,
          policyVersion: policyFilteredDetail.policyVersion,
          fetchedAtMs: nowMs,
          ttlSeconds: detailTtlSeconds,
        });
      }

      return jsonResponse(
        payload,
        200,
        detailNoStore ? 'no-store' : `public, max-age=${detailTtlSeconds}`,
      );
    });
  }

  return jsonResponse(
    { error: { kind: 'notFound', message: 'ROUTE_NOT_FOUND' } },
    404,
    'no-store',
  );
}

export async function handleCatalogRequest(request: Request, deps: CatalogApiDeps): Promise<Response> {
  const response = await handleBaseCatalogRequest(request, deps);
  if (response.status !== 200 ||
    new URL(request.url).searchParams.get('episodeRatings') !== 'imdb' ||
    !/\/v1\/media\/[^/]+$/.test(new URL(request.url).pathname)) return response;
  const parsed = z.object({ item: canonicalMediaDetailSchema }).safeParse(await response.clone().json());
  if (!parsed.success) return response;
  const detail = parsed.data.item;
  if (detail.provider !== 'tmdb' || detail.kind !== 'series' || detail.isTombstoned) return response;
  const policy = resolveProviderPolicy(detail.provider, deps.policies);
  if (policy === undefined || getFieldCapability(policy, 'ratings') === 'disabled' ||
    getFieldCapability(policy, 'units') === 'disabled' || getFieldCapability(policy, 'external_ids') === 'disabled') return response;
  const item = await (deps.omdbRatings ?? new OmdbEpisodeRatings({})).enrich(detail, request.signal);
  const payload: CatalogDetailPayload = {
    item,
    freshness: buildFreshness('live', deps.nowProvider?.() ?? Date.now(), 0, true),
    attributions: [...collectAttributions([detail]), item.episodeRatings?.attribution ?? ''],
    noStore: true,
  };
  return jsonResponse(payload, 200, 'no-store');
}
