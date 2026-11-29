import { z } from 'zod';
import {
  computeExpiresAtIso,
  DEFAULT_PROVIDER_POLICIES,
  filterMediaDetailByPolicy,
  filterMediaItemByPolicy,
  isKindAllowedByPolicy,
  isProviderEnabled,
  MANGAUPDATES_ATTRIBUTION_TEXT,
  type CatalogCacheSurface,
  type ProviderPolicy,
} from '../policy.ts';
import type { ProviderCircuitBreaker } from '../circuit-breaker.ts';
import type { ProviderRateLimiter, RateLimitLane } from '../rate-limiter.ts';
import type {
  CanonicalMediaDetail,
  CanonicalMediaItem,
  CatalogMediaKind,
  CatalogResult,
  DiscoverSort,
  ReleaseStatus,
  SourceRating,
} from '../types.ts';
import type {
  ProviderChangeEntry,
  ProviderChangesParams,
  ProviderDetailsParams,
  ProviderDiscoverParams,
  ProviderPageResult,
  ProviderPort,
  ProviderSearchParams,
} from './port.ts';

const API_BASE_URL = 'https://api.mangaupdates.com/v1';

const imageSchema = z.object({
  url: z
    .object({
      original: z.string().nullable().optional(),
      thumb: z.string().nullable().optional(),
    })
    .nullable()
    .optional(),
});

const recordSchema = z.object({
  series_id: z.number().int().safe().positive(),
  title: z.string().min(1),
  type: z.string().optional(),
  year: z.string().nullable().optional(),
  associated: z.array(z.object({ title: z.string().min(1) })).optional(),
  description: z.string().nullable().optional(),
  genres: z.array(z.object({ genre: z.string() })).optional(),
  completed: z.boolean().nullable().optional(),
  status: z.string().nullable().optional(),
  image: imageSchema.nullable().optional(),
  bayesian_rating: z.number().nullable().optional(),
  rating_votes: z.number().int().nonnegative().nullable().optional(),
  latest_chapter: z.number().int().nonnegative().nullable().optional(),
});

const searchResponseSchema = z.object({
  total_hits: z.number().int().nonnegative(),
  page: z.number().int().positive(),
  per_page: z.number().int().positive(),
  results: z.array(
    z.object({
      record: recordSchema,
      hit_title: z.string().optional(),
    }),
  ),
});

const detailsResponseSchema = recordSchema;
const sourceTypeSchema = z.enum(['Manga', 'Manhwa', 'Manhua']);
const httpUrlSchema = z.string().url();
const adultGenreNames = new Set(['adult', 'hentai', 'smut', 'erotica', 'mature']);
const DISCOVER_EXCLUDED_GENRES: readonly string[] = ['Hentai', 'Smut', 'Adult'];
const LATIN_LETTER_PATTERN = /[A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u00FF\u0100-\u017E]/;
const CJK_OR_HANGUL_PATTERN = /[\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F\u3040-\u30FF\u4E00-\u9FFF]/;

function isLatinScriptTitle(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return false;
  }
  return LATIN_LETTER_PATTERN.test(trimmed) && !CJK_OR_HANGUL_PATTERN.test(trimmed);
}

const kindBySourceType: Readonly<Record<string, CatalogMediaKind | undefined>> = {
  Manga: 'manga',
  Manhwa: 'manhwa',
  Manhua: 'manhua',
};

const sourceTypesByKind: Readonly<Partial<Record<CatalogMediaKind, readonly string[]>>> = {
  manga: ['Manga'],
  manhwa: ['Manhwa'],
  manhua: ['Manhua'],
};

const discoverTypeByKind: Readonly<Record<'manga' | 'manhwa' | 'manhua', string>> = {
  manga: 'Manga',
  manhwa: 'Manhwa',
  manhua: 'Manhua',
};

const discoverOrderBySort: Readonly<Record<DiscoverSort, string>> = {
  popular: 'week_pos',
  trending: 'week_pos',
  topRated: 'rating',
  releaseDate: 'year',
};

const NAMED_HTML_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  rsquo: "'",
  lsquo: "'",
  rdquo: '"',
  ldquo: '"',
  ndash: '-',
  mdash: '-',
  hellip: '...',
};

function decodeHtmlEntities(input: string): string {
  return input.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (fullMatch, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const codePoint = Number.parseInt(entity.slice(2), 16);
      if (Number.isInteger(codePoint) && codePoint > 0 && codePoint <= 0x10ffff) {
        return String.fromCodePoint(codePoint);
      }
      return fullMatch;
    }
    if (entity.startsWith('#')) {
      const codePoint = Number.parseInt(entity.slice(1), 10);
      if (Number.isInteger(codePoint) && codePoint > 0 && codePoint <= 0x10ffff) {
        return String.fromCodePoint(codePoint);
      }
      return fullMatch;
    }
    return NAMED_HTML_ENTITIES[entity.toLowerCase()] ?? fullMatch;
  });
}

function cleanMarkupText(raw: string | null | undefined): string {
  if (raw === undefined || raw === null) {
    return '';
  }
  const withLineBreaks = raw
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/\s*p\s*>/gi, '\n');
  const strippedHtml = withLineBreaks.replace(/<\/?[a-zA-Z][^>]*>/g, '');
  const strippedBbCode = strippedHtml.replace(
    /\[\/?(?:b|i|u|s|url|spoiler|quote|list|\*|color|size|img|code|center|hr)(?:=[^\]]*)?\]/gi,
    '',
  );
  const decoded = decodeHtmlEntities(strippedBbCode);
  return decoded
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function normalizeHttpUrl(raw: string | null | undefined): string | null {
  if (raw === undefined || raw === null) {
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const parsed = httpUrlSchema.safeParse(trimmed);
  return parsed.success ? parsed.data : null;
}

function mapReleaseStatus(
  completed: boolean | null | undefined,
  status: string | null | undefined,
): ReleaseStatus {
  if (completed === true) {
    return 'completed';
  }
  if (completed === false) {
    return 'ongoing';
  }
  if (status !== undefined && status !== null) {
    const normalized = status.trim().toLowerCase();
    if (normalized.includes('hiatus')) {
      return 'hiatus';
    }
    if (normalized.includes('complete') || normalized.includes('finished')) {
      return 'completed';
    }
    if (normalized.includes('ongoing')) {
      return 'ongoing';
    }
  }
  return 'unknown';
}

function mapSourceRating(
  bayesianRating: number | null | undefined,
  ratingVotes: number | null | undefined,
): SourceRating | null {
  if (
    bayesianRating === undefined ||
    bayesianRating === null ||
    !Number.isFinite(bayesianRating) ||
    bayesianRating < 0
  ) {
    return null;
  }
  return {
    provider: 'mangaupdates',
    score: Math.round(bayesianRating * 100) / 100,
    scale: 10,
    voteCount: ratingVotes ?? null,
  };
}

function parseReleaseYear(rawYear: string | null | undefined): number | null {
  if (rawYear === undefined || rawYear === null) {
    return null;
  }
  const trimmed = rawYear.trim();
  if (trimmed.length < 4) {
    return null;
  }
  const yearPart = trimmed.slice(0, 4);
  if (!/^\d{4}$/.test(yearPart)) {
    return null;
  }
  return Number.parseInt(yearPart, 10);
}

export interface MangaUpdatesProviderConfig {
  readonly policy: ProviderPolicy;
  readonly fetchFn?: typeof fetch | undefined;
  readonly fetchImpl?: typeof fetch | undefined;
  readonly baseUrl?: string | undefined;
  readonly timeoutMs?: number | undefined;
  readonly rateLimiter?: ProviderRateLimiter | undefined;
  readonly circuitBreaker?: ProviderCircuitBreaker | undefined;
  readonly lane?: RateLimitLane | undefined;
  readonly nowProvider?: (() => number) | undefined;
}

export class MangaUpdatesProvider implements ProviderPort {
  readonly providerId = 'mangaupdates' as const;
  private readonly policy: ProviderPolicy;
  private readonly fetchFn: typeof fetch;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly rateLimiter: ProviderRateLimiter | undefined;
  private readonly circuitBreaker: ProviderCircuitBreaker | undefined;
  private readonly lane: RateLimitLane;
  private readonly nowProvider: () => number;

  constructor(
    config: MangaUpdatesProviderConfig = { policy: DEFAULT_PROVIDER_POLICIES.mangaupdates },
  ) {
    this.policy = config.policy;
    this.fetchFn = config.fetchImpl ?? config.fetchFn ?? fetch;
    this.baseUrl = (config.baseUrl ?? API_BASE_URL).replace(/\/+$/, '');
    this.timeoutMs = config.timeoutMs ?? 5000;
    this.rateLimiter = config.rateLimiter;
    this.circuitBreaker = config.circuitBreaker;
    this.lane = config.lane ?? 'live';
    this.nowProvider = config.nowProvider ?? (() => Date.now());
  }

  getPolicy(): ProviderPolicy {
    return this.policy;
  }

  async search(
    params: ProviderSearchParams,
  ): Promise<CatalogResult<ProviderPageResult<CanonicalMediaItem>>> {
    if (!isProviderEnabled(this.policy)) {
      return {
        ok: false,
        error: { kind: 'providerDisabled', provider: this.providerId, retryable: false },
      };
    }
    const kinds: readonly CatalogMediaKind[] =
      params.kind === null ? ['manga', 'manhwa', 'manhua'] : [params.kind];
    const allowedKinds = kinds.filter((kind) => isKindAllowedByPolicy(this.policy, kind));
    if (allowedKinds.length === 0) {
      return {
        ok: false,
        error: {
          kind: 'unsupportedOperation',
          provider: this.providerId,
          operation: 'search',
          retryable: false,
        },
      };
    }
    const result = await this.request(
      '/series/search',
      {
        search: params.query,
        page: Math.max(1, params.page),
        perpage: 20,
        type: allowedKinds.flatMap((kind) => sourceTypesByKind[kind] ?? []),
        ...(params.safeMode ? { exclude_genre: [...adultGenreNames] } : {}),
      },
      'POST',
      params.signal,
    );
    if (!result.ok) {
      return result;
    }
    const parsed = searchResponseSchema.safeParse(result.data.payload);
    if (!parsed.success) {
      return {
        ok: false,
        error: { kind: 'validation', message: 'INVALID_MANGAUPDATES_SEARCH_DTO', retryable: false },
      };
    }
    const items = parsed.data.results.flatMap(({ record, hit_title }) => {
      const sourceType = sourceTypeSchema.safeParse(record.type);
      const kind = sourceType.success ? kindBySourceType[sourceType.data] : undefined;
      if (
        kind === undefined ||
        !allowedKinds.includes(kind) ||
        (params.safeMode && !isSafeGenreSet(record.genres))
      ) {
        return [];
      }
      const responseMaxAge = result.retention?.cacheMaxAgeSeconds ?? null;
      const retentionCap =
        result.retention?.noStore === true || responseMaxAge === 0 ? null : responseMaxAge;
      return [
        filterMediaItemByPolicy(
          this.toItem(record, kind, hit_title === undefined ? [] : [hit_title], retentionCap, 'shelf'),
          this.policy,
        ),
      ];
    });
    return {
      ok: true,
      data: {
        items,
        page: parsed.data.page,
        totalPages: Math.max(1, Math.ceil(parsed.data.total_hits / parsed.data.per_page)),
        cacheMaxAgeSeconds: result.data.cacheMaxAgeSeconds,
      },
      retention: result.retention,
    };
  }

  async getDetails(params: ProviderDetailsParams): Promise<CatalogResult<CanonicalMediaDetail>> {
    if (!isProviderEnabled(this.policy)) {
      return {
        ok: false,
        error: { kind: 'providerDisabled', provider: this.providerId, retryable: false },
      };
    }
    if (
      !/^\d+$/.test(params.externalId) ||
      !isKindAllowedByPolicy(this.policy, params.kind) ||
      sourceTypesByKind[params.kind] === undefined
    ) {
      return {
        ok: false,
        error: {
          kind: 'unsupportedOperation',
          provider: this.providerId,
          operation: `details:${params.kind}`,
          retryable: false,
        },
      };
    }
    const result = await this.request(`/series/${params.externalId}`, {}, 'GET', params.signal);
    if (!result.ok) {
      return result;
    }
    const parsed = detailsResponseSchema.safeParse(result.data.payload);
    if (!parsed.success) {
      return {
        ok: false,
        error: {
          kind: 'validation',
          message: 'INVALID_MANGAUPDATES_DETAILS_DTO',
          retryable: false,
        },
      };
    }
    const sourceType = sourceTypeSchema.safeParse(parsed.data.type);
    const kind = sourceType.success ? kindBySourceType[sourceType.data] : undefined;
    if (kind !== params.kind || parsed.data.series_id !== Number(params.externalId)) {
      return {
        ok: false,
        error: { kind: 'notFound', resource: 'mangaupdates-series', retryable: false },
      };
    }
    if (params.safeMode !== false && hasAdultGenre(parsed.data.genres)) {
      return {
        ok: false,
        error: { kind: 'ageRestricted', resource: 'mangaupdates-series', retryable: false },
      };
    }
    const responseMaxAge = result.retention?.cacheMaxAgeSeconds ?? null;
    const retentionCap =
      result.retention?.noStore === true || responseMaxAge === 0 ? null : responseMaxAge;
    const baseItem = this.toItem(
      parsed.data,
      kind,
      parsed.data.associated?.map((entry) => entry.title) ?? [],
      retentionCap,
      'detail',
    );
    const latestChapter = parsed.data.latest_chapter;
    const totalUnits =
      typeof latestChapter === 'number' && Number.isInteger(latestChapter) && latestChapter > 0
        ? latestChapter
        : null;
    const detail: CanonicalMediaDetail = {
      ...baseItem,
      totalUnits,
      seasons: [],
      units: [],
      trailers: [],
      cast: [],
    };
    return {
      ok: true,
      data: filterMediaDetailByPolicy(detail, this.policy),
      retention: result.retention,
    };
  }

  async getDiscoverPage(
    params: ProviderDiscoverParams,
  ): Promise<CatalogResult<ProviderPageResult<CanonicalMediaItem>>> {
    if (!isProviderEnabled(this.policy)) {
      return {
        ok: false,
        error: { kind: 'providerDisabled', provider: this.providerId, retryable: false },
      };
    }
    if (
      (params.kind !== 'manga' && params.kind !== 'manhwa' && params.kind !== 'manhua') ||
      !isKindAllowedByPolicy(this.policy, params.kind)
    ) {
      return {
        ok: false,
        error: {
          kind: 'unsupportedOperation',
          provider: this.providerId,
          operation: `discover:${params.kind}`,
          retryable: false,
        },
      };
    }

    const typeLabel = discoverTypeByKind[params.kind];
    const orderby = discoverOrderBySort[params.sort];
    const genreFilter =
      params.genre !== undefined && params.genre.trim().length > 0 ? params.genre.trim() : undefined;
    const page = Math.max(1, params.page);

    const body: Record<string, string | number | readonly string[]> = {
      type: [typeLabel],
      orderby,
      page,
      perpage: 20,
      ...(genreFilter !== undefined ? { genre: [genreFilter] } : {}),
      ...(params.year !== undefined ? { year: String(params.year) } : {}),
      ...(params.safeMode ? { exclude_genre: DISCOVER_EXCLUDED_GENRES } : {}),
    };

    const result = await this.request('/series/search', body, 'POST', params.signal);
    if (!result.ok) {
      return result;
    }

    const parsed = searchResponseSchema.safeParse(result.data.payload);
    if (!parsed.success) {
      return {
        ok: false,
        error: {
          kind: 'validation',
          message: 'INVALID_MANGAUPDATES_DISCOVER_DTO',
          retryable: false,
        },
      };
    }

    const responseMaxAge = result.retention?.cacheMaxAgeSeconds ?? null;
    const retentionCap =
      result.retention?.noStore === true || responseMaxAge === 0 ? null : responseMaxAge;
    const surface: CatalogCacheSurface = params.sort === 'trending' ? 'trending' : 'shelf';

    const items = parsed.data.results.flatMap(({ record, hit_title }) => {
      const sourceType = sourceTypeSchema.safeParse(record.type);
      const kind = sourceType.success ? kindBySourceType[sourceType.data] : undefined;
      if (kind !== params.kind || (params.safeMode && hasAdultGenre(record.genres))) {
        return [];
      }
      return [
        filterMediaItemByPolicy(
          this.toItem(record, kind, hit_title === undefined ? [] : [hit_title], retentionCap, surface),
          this.policy,
        ),
      ];
    });

    return {
      ok: true,
      data: {
        items,
        page: parsed.data.page,
        totalPages: Math.max(1, Math.ceil(parsed.data.total_hits / parsed.data.per_page)),
        cacheMaxAgeSeconds: result.data.cacheMaxAgeSeconds,
      },
      retention: result.retention,
    };
  }

  getChanges(
    _params: ProviderChangesParams,
  ): Promise<CatalogResult<ProviderPageResult<ProviderChangeEntry>>> {
    return Promise.resolve({
      ok: false,
      error: {
        kind: 'unsupportedOperation',
        provider: this.providerId,
        operation: 'getChanges',
        retryable: false,
      },
    });
  }

  private toItem(
    record: z.infer<typeof recordSchema>,
    kind: CatalogMediaKind,
    aliases: readonly string[],
    upstreamMaxAgeSeconds: number | null,
    surface: CatalogCacheSurface,
  ): CanonicalMediaItem {
    const cleanedTitle = cleanMarkupText(record.title) || record.title.trim() || 'Untitled';
    const cleanedDescription = cleanMarkupText(record.description);
    const genres =
      record.genres
        ?.map((entry) => entry.genre.trim())
        .filter((genre) => genre.length > 0) ?? [];
    const cleanedAliases = [...aliases, ...(record.associated?.map((entry) => entry.title) ?? [])]
      .map((title) => cleanMarkupText(title))
      .filter((title) => title.length > 0 && title !== cleanedTitle);
    const titleAliases = [...new Set(cleanedAliases)];
    const latinTitle = isLatinScriptTitle(cleanedTitle)
      ? cleanedTitle
      : (record.associated
          ?.map((entry) => cleanMarkupText(entry.title))
          .find((title) => title.length > 0 && isLatinScriptTitle(title)) ??
        titleAliases.find((title) => isLatinScriptTitle(title)));
    const isShelfSurface = surface === 'shelf' || surface === 'trending';
    const posterUrl = normalizeHttpUrl(
      isShelfSurface
        ? (record.image?.url?.thumb ?? record.image?.url?.original ?? null)
        : (record.image?.url?.original ?? record.image?.url?.thumb ?? null),
    );

    return {
      id: `mangaupdates:${kind}:${record.series_id}`,
      kind,
      trackingFormat: 'chapter',
      titles: {
        ...(latinTitle !== undefined ? { en: latinTitle } : {}),
        original: cleanedTitle,
      },
      aliases: titleAliases,
      overview: cleanedDescription.length > 0 ? { en: cleanedDescription } : {},
      posterUrl,
      backdropUrl: null,
      releaseYear: parseReleaseYear(record.year),
      releaseStatus: mapReleaseStatus(record.completed, record.status),
      genres,
      originCountry: null,
      originalLanguage: null,
      totalUnits: null,
      totalVolumes: null,
      runtimeMinutes: null,
      averageUnitRuntimeMinutes: null,
      sourceRating: mapSourceRating(record.bayesian_rating, record.rating_votes),
      externalIds: [{ namespace: 'mangaupdates', value: String(record.series_id) }],
      provider: this.providerId,
      providerExternalId: String(record.series_id),
      isPrototype: false,
      isManual: false,
      policyVersion: this.policy.policyVersion,
      expiresAt: this.computeItemExpiry(surface, upstreamMaxAgeSeconds),
      attribution: this.policy.attributionText ?? MANGAUPDATES_ATTRIBUTION_TEXT,
      isTombstoned: false,
    };
  }

  private computeItemExpiry(
    surface: CatalogCacheSurface,
    upstreamMaxAgeSeconds: number | null,
  ): string | null {
    const now = this.nowProvider();
    const policyExpiry = computeExpiresAtIso(this.policy, surface, now);
    if (upstreamMaxAgeSeconds === null || policyExpiry === null) {
      return policyExpiry;
    }
    const upstreamExpiry = new Date(now + Math.max(0, upstreamMaxAgeSeconds) * 1000).toISOString();
    return Date.parse(policyExpiry) <= Date.parse(upstreamExpiry) ? policyExpiry : upstreamExpiry;
  }

  private async request(
    path: string,
    body: Record<string, string | number | readonly string[]>,
    method: 'GET' | 'POST',
    signal?: AbortSignal,
  ): Promise<
    CatalogResult<{ readonly payload: unknown; readonly cacheMaxAgeSeconds: number | null }>
  > {
    if (this.circuitBreaker !== undefined && !this.circuitBreaker.canExecute(this.providerId)) {
      return {
        ok: false,
        error: { kind: 'circuitOpen', provider: this.providerId, retryable: true },
      };
    }
    const rate = this.rateLimiter?.tryConsume(this.providerId, this.lane);
    if (rate !== undefined && !rate.allowed) {
      return {
        ok: false,
        error: {
          kind: 'rateLimited',
          provider: this.providerId,
          retryAfterSeconds: rate.retryAfterSeconds,
          retryable: true,
        },
      };
    }
    if (signal?.aborted) {
      return {
        ok: false,
        error: { kind: 'aborted', provider: this.providerId, retryable: false },
      };
    }
    const controller = new AbortController();
    let timedOut = false;
    const abort = (): void => controller.abort();
    signal?.addEventListener('abort', abort, { once: true });
    const timeout = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this.timeoutMs);
    try {
      const response = await this.fetchFn(`${this.baseUrl}${path}`, {
        method,
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        ...(method === 'POST' ? { body: JSON.stringify(body) } : {}),
        signal: controller.signal,
      });
      if (response.status === 429) {
        const retryAfter = parseRetryAfter(response.headers.get('Retry-After'), this.nowProvider());
        if (retryAfter !== null) {
          this.rateLimiter?.applyRetryAfter(this.providerId, retryAfter);
        }
        return {
          ok: false,
          error: {
            kind: 'rateLimited',
            provider: this.providerId,
            retryAfterSeconds: retryAfter,
            retryable: true,
          },
        };
      }
      if (response.status === 404) {
        return { ok: false, error: { kind: 'notFound', resource: path, retryable: false } };
      }
      if (!response.ok) {
        this.circuitBreaker?.recordFailure(this.providerId);
        return {
          ok: false,
          error: {
            kind: 'network',
            provider: this.providerId,
            statusCode: response.status,
            retryable: response.status >= 500,
          },
        };
      }
      const payload: unknown = await response.json();
      const cacheControl = response.headers.get('Cache-Control') ?? '';
      const maxAge = /(?:^|,)\s*max-age=(\d+)/i.exec(cacheControl)?.[1];
      const noStore = /(?:^|,)\s*no-store(?:,|$)/i.test(cacheControl);
      this.circuitBreaker?.recordSuccess(this.providerId);
      const cacheMaxAgeSeconds = noStore ? 0 : maxAge === undefined ? null : Number(maxAge);
      return {
        ok: true,
        data: { payload, cacheMaxAgeSeconds },
        retention: { cacheMaxAgeSeconds, noStore },
      };
    } catch {
      if (signal?.aborted) {
        return {
          ok: false,
          error: { kind: 'aborted', provider: this.providerId, retryable: false },
        };
      }
      if (timedOut) {
        return {
          ok: false,
          error: { kind: 'timeout', provider: this.providerId, retryable: true },
        };
      }
      this.circuitBreaker?.recordFailure(this.providerId);
      return {
        ok: false,
        error: { kind: 'network', provider: this.providerId, statusCode: null, retryable: true },
      };
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', abort);
    }
  }
}

function hasAdultGenre(genres: readonly { readonly genre: string }[] | undefined): boolean {
  return genres?.some((entry) => adultGenreNames.has(entry.genre.trim().toLowerCase())) ?? false;
}

function isSafeGenreSet(genres: readonly { readonly genre: string }[] | undefined): boolean {
  return genres !== undefined && !hasAdultGenre(genres);
}

function parseRetryAfter(value: string | null, nowMs: number): number | null {
  if (value === null) {
    return null;
  }
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.max(1, Math.ceil(seconds));
  }
  const dateMs = Date.parse(value);
  return Number.isNaN(dateMs) ? null : Math.max(1, Math.ceil((dateMs - nowMs) / 1000));
}
