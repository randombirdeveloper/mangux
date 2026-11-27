import { z } from 'zod';
import {
  applyTombstoneToDetail,
  buildCatalogCacheKey,
  canCacheSurface,
  canPersistToIndex,
  CatalogCacheStore,
  catalogMediaKindSchema,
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
const SPARSE_INDEX_TTL_SECONDS = 60;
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
  const normalizedKind: PrimaryMediaKind | null =
    rawKind === 'movie'
      ? 'movie'
      : rawKind === 'tv' || rawKind === 'series'
        ? 'series'
        : null;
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
): Promise<void> {
  if (
    !canPersistToIndex(policy) ||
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
  return 5;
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

function interleaveMediaItems(
  first: readonly CanonicalMediaItem[],
  second: readonly CanonicalMediaItem[],
): CanonicalMediaItem[] {
  const merged: CanonicalMediaItem[] = [];
  const maxLen = Math.max(first.length, second.length);
  for (let index = 0; index < maxLen; index += 1) {
    const a = first[index];
    if (a !== undefined) {
      merged.push(a);
    }
    const b = second[index];
    if (b !== undefined) {
      merged.push(b);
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
    seasons: liveDetail.seasons.map((season) => ({
      ...season,
      mediaId: indexDetail.id,
    })),
    units: liveDetail.units.map((unit) => ({
      ...unit,
      mediaId: indexDetail.id,
    })),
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
  if (!cached.hit || cached.value === null || cached.metadata === null) {
    return null;
  }
  if (!isRecord(cached.value)) {
    return null;
  }

  if (options?.isDetail === true) {
    const item = cached.value.item;
    if (!isRecord(item)) {
      return null;
    }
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

export async function handleCatalogRequest(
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
      { providers: computeCapabilitiesResponse(deps.policies) },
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

      const requests = candidateRequests.filter((candidate) => {
        const existingIndex = findMatchingHomeShelfIndex(filteredShelves, candidate);
        if (existingIndex === -1) {
          return true;
        }
        const existingShelf = filteredShelves[existingIndex];
        return existingShelf === undefined || existingShelf.items.length < HOME_MIN_SHELF_ITEMS;
      });

      if (requests.length > 0) {
        const timeoutMs = deps.liveFallbackTimeoutMs ?? DEFAULT_LIVE_FALLBACK_TIMEOUT_MS;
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
            { readonly policy: ProviderPolicy; readonly items: CanonicalMediaItem[] }
          >();
          let anyLiveSuccess = false;

          for (let index = 0; index < requests.length; index += 1) {
            const req = requests[index];
            const res = settled[index];
            if (req === undefined || res === undefined) {
              continue;
            }
            if (res.status !== 'fulfilled' || !res.value.ok) {
              partial = true;
              if (!failedShelfIds.includes(req.shelfId)) {
                failedShelfIds.push(req.shelfId);
              }
              continue;
            }
            const policy = req.provider.getPolicy();
            if (policy.noStore || !canCacheSurface(policy)) {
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
            } else {
              itemsByProvider.set(req.provider.providerId, {
                policy,
                items: [...liveItems],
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
      let result = await deps.indexRepository.discover(discoverIndexParams);

      if (
        cursorSnapshotVersion !== undefined &&
        cursorSnapshotVersion !== result.snapshotVersion
      ) {
        return staleCursorResponse();
      }

      let eligible = filterEligibleItems(result.items, deps.policies, nowMs);
      let freshnessSource: CatalogFreshness['source'] = 'index';
      let partial = result.partial === true;
      const failedProviders: CatalogProviderId[] = [];
      let totalEstimate = result.totalCount;
      let liveForcedNoStore = false;

      const liveProvider =
        offset === 0 && eligible.length < common.data.limit
          ? selectSingleLiveProvider(deps.liveProviders, common.data.kind)
          : null;

      if (liveProvider !== null) {
        const livePolicy = liveProvider.getPolicy();
        const timeoutMs = deps.liveFallbackTimeoutMs ?? DEFAULT_LIVE_FALLBACK_TIMEOUT_MS;
        const abortController = new AbortController();
        const timer = setTimeout(() => {
          abortController.abort();
        }, timeoutMs);

        try {
          const targetKinds: readonly CatalogMediaKind[] =
            common.data.kind !== undefined
              ? [common.data.kind]
              : livePolicy.allowedKinds.filter(
                  (allowedKind) => allowedKind === 'movie' || allowedKind === 'series',
                );

          if (targetKinds.length > 0) {
            const settled = await Promise.allSettled(
              targetKinds.map((targetKind) =>
                liveProvider.getDiscoverPage({
                  kind: targetKind,
                  sort: extraParsed.data.sort,
                  locale: common.data.locale,
                  region: common.data.region,
                  page: 1,
                  genre: extraParsed.data.genre,
                  year: extraParsed.data.year,
                  safeMode: common.data.safeMode,
                  signal: abortController.signal,
                }),
              ),
            );

            const collectedBuckets: CanonicalMediaItem[][] = [];
            let anySucceeded = false;
            let anyFailed = false;

            for (const outcome of settled) {
              if (outcome.status === 'fulfilled' && outcome.value.ok) {
                anySucceeded = true;
                collectedBuckets.push(
                  filterEligibleItems(outcome.value.data.items, deps.policies, nowMs),
                );
              } else {
                anyFailed = true;
              }
            }

            if (anyFailed) {
              partial = true;
              failedProviders.push(liveProvider.providerId);
            }

            if (anySucceeded) {
              const mergedLive =
                collectedBuckets.length === 1
                  ? (collectedBuckets[0] ?? [])
                  : interleaveMediaItems(collectedBuckets[0] ?? [], collectedBuckets[1] ?? []);
              freshnessSource = 'live';
              if (livePolicy.noStore || !canCacheSurface(livePolicy)) {
                liveForcedNoStore = true;
              }
              await persistLiveItemsSafely(deps.indexRepository, livePolicy, mergedLive);
              const refreshed = await deps.indexRepository.discover(discoverIndexParams);
              result = refreshed;
              const refreshedEligible = filterEligibleItems(refreshed.items, deps.policies, nowMs);
              eligible = deduplicateItems([...refreshedEligible, ...mergedLive]).slice(
                0,
                common.data.limit,
              );
              totalEstimate = Math.max(refreshed.totalCount, eligible.length);
            }
          }
        } catch {
          partial = true;
          failedProviders.push(liveProvider.providerId);
        } finally {
          clearTimeout(timer);
        }
      }

      const nextOffset = offset + result.items.length;
      const nextCursor =
        nextOffset < result.totalCount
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
      const localResult = await deps.indexRepository.search({
        query: extraParsed.data.q,
        kind: common.data.kind,
        locale: common.data.locale,
        region: common.data.region,
        safeMode: common.data.safeMode,
        offset,
        limit: common.data.limit,
      });

      if (
        cursorSnapshotVersion !== undefined &&
        cursorSnapshotVersion !== localResult.snapshotVersion
      ) {
        return staleCursorResponse();
      }

      let combinedItems = filterEligibleItems(localResult.items, deps.policies, nowMs);
      let freshnessSource: CatalogFreshness['source'] = 'index';
      let partial = localResult.partial === true;
      const failedProviders: CatalogProviderId[] = [];
      let liveForcedNoStore = false;
      let liveTtlCapSeconds = SEARCH_DEFAULT_TTL_SECONDS;

      const fallbackThreshold = deps.fallbackMinResults ?? DEFAULT_FALLBACK_MIN_RESULTS;
      const liveProvider =
        offset === 0 && combinedItems.length < fallbackThreshold
          ? selectSingleLiveProvider(deps.liveProviders, common.data.kind)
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
            query: extraParsed.data.q,
            kind: common.data.kind ?? null,
            locale: common.data.locale,
            region: common.data.region,
            page: 1,
            safeMode: common.data.safeMode,
            signal: abortController.signal,
          });

          if (liveResult.ok) {
            const eligibleLiveItems = filterEligibleItems(
              liveResult.data.items,
              deps.policies,
              nowMs,
            );
            combinedItems = deduplicateItems([...combinedItems, ...eligibleLiveItems]).slice(
              0,
              common.data.limit,
            );
            freshnessSource = 'live';
            if (livePolicy.noStore || !canCacheSurface(livePolicy)) {
              liveForcedNoStore = true;
              liveTtlCapSeconds = 0;
            } else {
              const liveTtl = computeEffectiveTtlSeconds(
                livePolicy,
                combinedItems.length === 0 ? 'empty' : 'shelf',
                liveResult.data.cacheMaxAgeSeconds,
              );
              liveTtlCapSeconds = Math.min(liveTtlCapSeconds, liveTtl);
              if (liveTtlCapSeconds <= 0) {
                liveForcedNoStore = true;
              }
            }
            await persistLiveItemsSafely(
              deps.indexRepository,
              livePolicy,
              eligibleLiveItems,
            );
          } else {
            partial = true;
            failedProviders.push(liveProvider.providerId);
          }
        } catch {
          partial = true;
          failedProviders.push(liveProvider.providerId);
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
              locale: common.data.locale.toLowerCase(),
              region: common.data.region.toUpperCase(),
              source: 'search',
              sort: 'relevance',
              snapshotVersion: localResult.snapshotVersion,
              policyVersion,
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
      let detail = await deps.indexRepository.getMediaById({
        id: mediaId,
        locale: common.data.locale,
        region: common.data.region,
        safeMode: common.data.safeMode,
      });
      let freshnessSource: CatalogFreshness['source'] = 'index';
      let liveDetailError: CatalogError | null = null;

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
              signal: abortController.signal,
            });
            if (liveDetailRes.ok) {
              detail = liveDetailRes.data;
              freshnessSource = 'live';
              await persistLiveItemsSafely(
                deps.indexRepository,
                liveProvider.getPolicy(),
                [detail],
              );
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
        ((detail.kind === 'movie' && detail.runtimeMinutes === null) ||
          (detail.kind === 'series' && detail.seasons.length === 0)) &&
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
              signal: abortController.signal,
            });
            if (liveDetailRes.ok) {
              detail = mergeLiveDetailWithIndex(detail, liveDetailRes.data);
              freshnessSource = 'live';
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

      const payload: CatalogDetailPayload = {
        item: policyFilteredDetail,
        freshness: buildFreshness(
          freshnessSource,
          nowMs,
          cacheDirective.ttlSeconds,
          cacheDirective.noStore,
        ),
        attributions: collectAttributions([policyFilteredDetail]),
        noStore: cacheDirective.noStore,
      };

      if (!cacheDirective.noStore && cacheDirective.ttlSeconds > 0 && deps.cache !== undefined) {
        deps.cache.set(cacheKey, payload, {
          provider: policyFilteredDetail.provider,
          policyVersion: policyFilteredDetail.policyVersion,
          ttlSeconds: cacheDirective.ttlSeconds,
          noStore: false,
        });
      }

      return jsonResponse(
        payload,
        200,
        cacheDirective.noStore ? 'no-store' : `public, max-age=${cacheDirective.ttlSeconds}`,
      );
    });
  }

  return jsonResponse(
    { error: { kind: 'notFound', message: 'ROUTE_NOT_FOUND' } },
    404,
    'no-store',
  );
}
