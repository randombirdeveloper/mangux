import { z } from 'zod';
import {
  type CanonicalMediaDetail,
  type CanonicalMediaItem,
  type CanonicalMediaSeason,
  type CanonicalMediaUnit,
  type CatalogMediaKind,
  type CatalogResult,
  type ExternalIdRef,
  type ReleaseStatus,
} from '../types.ts';
import {
  computeExpiresAtIso,
  filterMediaDetailByPolicy,
  filterMediaItemByPolicy,
  isKindAllowedByPolicy,
  isProviderEnabled,
  TMDB_ATTRIBUTION_TEXT,
  type ProviderPolicy,
} from '../policy.ts';
import type { ProviderCircuitBreaker } from '../circuit-breaker.ts';
import type { ProviderRateLimiter, RateLimitLane } from '../rate-limiter.ts';
import type {
  ProviderChangeEntry,
  ProviderChangesParams,
  ProviderDetailsParams,
  ProviderDiscoverParams,
  ProviderPageResult,
  ProviderPort,
  ProviderSearchParams,
} from './port.ts';

const TMDB_BASE_URL = 'https://api.themoviedb.org/3';
const TMDB_POSTER_BASE = 'https://image.tmdb.org/t/p/w500';
const TMDB_BACKDROP_BASE = 'https://image.tmdb.org/t/p/w1280';

const tmdbGenreSchema = z.object({
  id: z.number().int(),
  name: z.string(),
});

const tmdbExternalIdsSchema = z.object({
  imdb_id: z.string().nullable().optional(),
});

const tmdbMovieSummarySchema = z.object({
  id: z.number().int(),
  title: z.string().nullable().optional(),
  original_title: z.string().nullable().optional(),
  overview: z.string().nullable().optional(),
  poster_path: z.string().nullable().optional(),
  backdrop_path: z.string().nullable().optional(),
  release_date: z.string().nullable().optional(),
  original_language: z.string().nullable().optional(),
  genre_ids: z.array(z.number().int()).nullable().optional(),
  vote_average: z.number().nullable().optional(),
  vote_count: z.number().int().nonnegative().nullable().optional(),
  adult: z.boolean().nullable().optional(),
});

const tmdbTvSummarySchema = z.object({
  id: z.number().int(),
  name: z.string().nullable().optional(),
  original_name: z.string().nullable().optional(),
  overview: z.string().nullable().optional(),
  poster_path: z.string().nullable().optional(),
  backdrop_path: z.string().nullable().optional(),
  first_air_date: z.string().nullable().optional(),
  origin_country: z.array(z.string()).nullable().optional(),
  original_language: z.string().nullable().optional(),
  genre_ids: z.array(z.number().int()).nullable().optional(),
  vote_average: z.number().nullable().optional(),
  vote_count: z.number().int().nonnegative().nullable().optional(),
  adult: z.boolean().nullable().optional(),
});

const tmdbMoviePageSchema = z.object({
  page: z.number().int().positive(),
  total_pages: z.number().int().nonnegative(),
  results: z.array(tmdbMovieSummarySchema),
});

const tmdbTvPageSchema = z.object({
  page: z.number().int().positive(),
  total_pages: z.number().int().nonnegative(),
  results: z.array(tmdbTvSummarySchema),
});

const tmdbMultiPageSchema = z.object({
  page: z.number().int().positive(),
  total_pages: z.number().int().nonnegative(),
  results: z.array(z.record(z.unknown())),
});

const tmdbMovieDetailSchema = tmdbMovieSummarySchema.extend({
  runtime: z.number().int().nonnegative().nullable().optional(),
  status: z.string().nullable().optional(),
  genres: z.array(tmdbGenreSchema).nullable().optional(),
  origin_country: z.array(z.string()).nullable().optional(),
  imdb_id: z.string().nullable().optional(),
  external_ids: tmdbExternalIdsSchema.nullable().optional(),
});

const tmdbSeasonSchema = z.object({
  id: z.number().int(),
  season_number: z.number().int().nonnegative(),
  name: z.string().nullable().optional(),
  episode_count: z.number().int().nonnegative().nullable().optional(),
});

const tmdbEpisodeSchema = z.object({
  id: z.number().int(),
  episode_number: z.number().int().nonnegative(),
  season_number: z.number().int().nonnegative(),
  name: z.string().nullable().optional(),
  overview: z.string().nullable().optional(),
  runtime: z.number().int().nonnegative().nullable().optional(),
  air_date: z.string().nullable().optional(),
});

const tmdbTvDetailSchema = tmdbTvSummarySchema.extend({
  number_of_episodes: z.number().int().nonnegative().nullable().optional(),
  episode_run_time: z.array(z.number().int().nonnegative()).nullable().optional(),
  status: z.string().nullable().optional(),
  genres: z.array(tmdbGenreSchema).nullable().optional(),
  seasons: z.array(tmdbSeasonSchema).nullable().optional(),
  episodes: z.array(tmdbEpisodeSchema).nullable().optional(),
  external_ids: tmdbExternalIdsSchema.nullable().optional(),
});

const tmdbChangesPageSchema = z.object({
  page: z.number().int().positive(),
  total_pages: z.number().int().nonnegative(),
  results: z.array(
    z.object({
      id: z.number().int(),
      adult: z.boolean().nullable().optional(),
    }),
  ),
});

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface TmdbProviderConfig {
  readonly bearerToken: string;
  readonly policy: ProviderPolicy;
  readonly fetchFn?: FetchLike | undefined;
  readonly baseUrl?: string | undefined;
  readonly timeoutMs?: number | undefined;
  readonly rateLimiter?: ProviderRateLimiter | undefined;
  readonly circuitBreaker?: ProviderCircuitBreaker | undefined;
  readonly lane?: RateLimitLane | undefined;
  readonly nowProvider?: (() => number) | undefined;
}

const TMDB_GENRE_NAMES: Readonly<Record<number, string>> = {
  28: 'action',
  12: 'adventure',
  16: 'animation',
  35: 'comedy',
  80: 'crime',
  99: 'documentary',
  18: 'drama',
  10751: 'family',
  14: 'fantasy',
  36: 'history',
  27: 'horror',
  10402: 'music',
  9648: 'mystery',
  10749: 'romance',
  878: 'scifi',
  10770: 'tv-movie',
  53: 'thriller',
  10752: 'war',
  37: 'western',
  10759: 'action',
  10762: 'kids',
  10765: 'scifi',
};

const MOVIE_GENRE_IDS_BY_NAME: Readonly<Record<string, string>> = {
  action: '28',
  adventure: '12',
  animation: '16',
  comedy: '35',
  crime: '80',
  documentary: '99',
  drama: '18',
  family: '10751',
  fantasy: '14',
  history: '36',
  horror: '27',
  music: '10402',
  mystery: '9648',
  romance: '10749',
  scifi: '878',
  'sci-fi': '878',
  'tv-movie': '10770',
  thriller: '53',
  war: '10752',
  western: '37',
};

const TV_GENRE_IDS_BY_NAME: Readonly<Record<string, string>> = {
  action: '10759',
  adventure: '10759',
  animation: '16',
  comedy: '35',
  crime: '80',
  documentary: '99',
  drama: '18',
  family: '10751',
  kids: '10762',
  mystery: '9648',
  scifi: '10765',
  'sci-fi': '10765',
  fantasy: '10765',
  western: '37',
};

function resolveTmdbGenreParam(genre: string, kind: 'movie' | 'series'): string {
  const trimmed = genre.trim();
  if (/^\d+(,\d+)*$/.test(trimmed)) {
    return trimmed;
  }
  const map = kind === 'movie' ? MOVIE_GENRE_IDS_BY_NAME : TV_GENRE_IDS_BY_NAME;
  const parts = trimmed
    .split(',')
    .map((part) => {
      const normalized = part.trim().toLowerCase();
      return map[normalized] ?? part.trim();
    })
    .filter((part) => part.length > 0);
  return parts.join(',');
}

export function parseRetryAfterHeader(headerValue: string | null, nowMs: number = Date.now()): number | null {
  if (headerValue === null) {
    return null;
  }
  const trimmed = headerValue.trim();
  if (trimmed.length === 0) {
    return null;
  }
  if (/^\d+$/.test(trimmed)) {
    const parsed = Number.parseInt(trimmed, 10);
    return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
  }
  const parsedDateMs = Date.parse(trimmed);
  if (Number.isNaN(parsedDateMs)) {
    return null;
  }
  return Math.max(0, Math.ceil((parsedDateMs - nowMs) / 1000));
}

function parseCacheControlMaxAge(headerValue: string | null): number | null {
  if (headerValue === null) {
    return null;
  }
  if (headerValue.toLowerCase().includes('no-store')) {
    return 0;
  }
  const match = /max-age=(\d+)/i.exec(headerValue);
  if (match === null || match[1] === undefined) {
    return null;
  }
  const parsed = Number.parseInt(match[1], 10);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

function parseReleaseYear(dateStr: string | null | undefined): number | null {
  if (dateStr === undefined || dateStr === null || dateStr.length < 4) {
    return null;
  }
  const yearPart = dateStr.slice(0, 4);
  if (!/^\d{4}$/.test(yearPart)) {
    return null;
  }
  return Number.parseInt(yearPart, 10);
}

function mapTmdbStatus(status: string | null | undefined, kind: 'movie' | 'series'): ReleaseStatus {
  if (status === undefined || status === null) {
    return 'unknown';
  }
  const normalized = status.trim().toLowerCase();
  if (normalized === 'released' || normalized === 'ended' || normalized === 'canceled') {
    return 'completed';
  }
  if (normalized === 'returning series' || normalized === 'in production') {
    return 'ongoing';
  }
  if (normalized === 'planned' || normalized === 'post production' || normalized === 'rumored') {
    return 'upcoming';
  }
  return kind === 'movie' ? 'completed' : 'unknown';
}

function buildLocalizedTitles(
  locale: string,
  localizedTitle: string | null | undefined,
  originalTitle: string | null | undefined,
): { tr?: string; en?: string; original: string } {
  const original =
    originalTitle !== undefined && originalTitle !== null && originalTitle.trim().length > 0
      ? originalTitle.trim()
      : localizedTitle !== undefined && localizedTitle !== null && localizedTitle.trim().length > 0
        ? localizedTitle.trim()
        : 'Untitled';

  const result: { tr?: string; en?: string; original: string } = { original };
  if (localizedTitle !== undefined && localizedTitle !== null && localizedTitle.trim().length > 0) {
    if (locale.toLowerCase().startsWith('tr')) {
      result.tr = localizedTitle.trim();
    } else {
      result.en = localizedTitle.trim();
    }
  }
  return result;
}

function buildLocalizedOverview(
  locale: string,
  overview: string | null | undefined,
): { tr?: string; en?: string } {
  if (overview === undefined || overview === null || overview.trim().length === 0) {
    return {};
  }
  if (locale.toLowerCase().startsWith('tr')) {
    return { tr: overview.trim() };
  }
  return { en: overview.trim() };
}

function toTmdbLanguageParam(locale: string, region: string): string {
  if (locale.includes('-')) {
    return locale;
  }
  const normalizedLocale = locale.toLowerCase();
  if (normalizedLocale === 'tr') {
    return 'tr-TR';
  }
  const normalizedRegion = region.trim().toUpperCase();
  if (normalizedRegion.length === 2) {
    return `${normalizedLocale}-${normalizedRegion}`;
  }
  return 'en-US';
}

function normalizeImageUrl(base: string, pathValue: string | null | undefined): string | null {
  if (pathValue === undefined || pathValue === null || !pathValue.startsWith('/')) {
    return null;
  }
  return `${base}${pathValue}`;
}

function mapGenresFromIds(ids: readonly number[] | null | undefined): string[] {
  if (ids === undefined || ids === null) {
    return [];
  }
  const result: string[] = [];
  for (const id of ids) {
    const name = TMDB_GENRE_NAMES[id];
    if (name !== undefined && !result.includes(name)) {
      result.push(name);
    }
  }
  return result;
}

function buildExternalIds(
  tmdbNumericId: number,
  imdbId: string | null | undefined,
): ExternalIdRef[] {
  const refs: ExternalIdRef[] = [{ namespace: 'tmdb', value: String(tmdbNumericId) }];
  if (imdbId !== undefined && imdbId !== null && /^tt\d+$/.test(imdbId.trim())) {
    refs.push({ namespace: 'imdb', value: imdbId.trim() });
  }
  return refs;
}

export class TmdbProvider implements ProviderPort {
  public readonly providerId = 'tmdb';
  private readonly bearerToken: string;
  private readonly policy: ProviderPolicy;
  private readonly fetchFn: FetchLike;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly rateLimiter: ProviderRateLimiter | undefined;
  private readonly circuitBreaker: ProviderCircuitBreaker | undefined;
  private readonly lane: RateLimitLane;
  private readonly nowProvider: () => number;

  constructor(config: TmdbProviderConfig) {
    this.bearerToken = config.bearerToken;
    this.policy = config.policy;
    this.fetchFn = config.fetchFn ?? ((input, init) => fetch(input, init));
    this.baseUrl = (config.baseUrl ?? TMDB_BASE_URL).replace(/\/+$/, '');
    this.timeoutMs = config.timeoutMs ?? 4500;
    this.rateLimiter = config.rateLimiter;
    this.circuitBreaker = config.circuitBreaker;
    this.lane = config.lane ?? 'live';
    this.nowProvider = config.nowProvider ?? (() => Date.now());
  }

  public getPolicy(): ProviderPolicy {
    return this.policy;
  }

  public async search(
    params: ProviderSearchParams,
  ): Promise<CatalogResult<ProviderPageResult<CanonicalMediaItem>>> {
    if (!isProviderEnabled(this.policy)) {
      return {
        ok: false,
        error: { kind: 'providerDisabled', provider: 'tmdb', retryable: false },
      };
    }

    if (params.kind === null) {
      const allowMovie = isKindAllowedByPolicy(this.policy, 'movie');
      const allowSeries = isKindAllowedByPolicy(this.policy, 'series');
      if (!allowMovie && !allowSeries) {
        return {
          ok: false,
          error: {
            kind: 'unsupportedOperation',
            provider: 'tmdb',
            operation: 'search:all',
            retryable: false,
          },
        };
      }

      const queryParams = new URLSearchParams({
        query: params.query,
        language: toTmdbLanguageParam(params.locale, params.region),
        region: params.region.toUpperCase(),
        page: String(Math.max(1, params.page)),
        include_adult: params.safeMode ? 'false' : 'true',
      });

      const responseResult = await this.fetchJson('/search/multi', queryParams, params.signal);
      if (!responseResult.ok) {
        return responseResult;
      }

      const parsed = tmdbMultiPageSchema.safeParse(responseResult.data.payload);
      if (!parsed.success) {
        return {
          ok: false,
          error: { kind: 'validation', message: 'INVALID_TMDB_MULTI_SEARCH_DTO', retryable: false },
        };
      }

      const items: CanonicalMediaItem[] = [];
      for (const rawEntry of parsed.data.results) {
        const mediaType = rawEntry.media_type;
        if (mediaType === 'movie' && allowMovie) {
          const parsedMovie = tmdbMovieSummarySchema.safeParse(rawEntry);
          if (parsedMovie.success && !(params.safeMode && parsedMovie.data.adult === true)) {
            items.push(this.normalizeMovieSummary(parsedMovie.data, params.locale));
          }
        } else if (mediaType === 'tv' && allowSeries) {
          const parsedTv = tmdbTvSummarySchema.safeParse(rawEntry);
          if (parsedTv.success && !(params.safeMode && parsedTv.data.adult === true)) {
            items.push(this.normalizeTvSummary(parsedTv.data, params.locale));
          }
        }
      }

      return {
        ok: true,
        data: {
          items,
          page: parsed.data.page,
          totalPages: parsed.data.total_pages,
          cacheMaxAgeSeconds: responseResult.data.cacheMaxAgeSeconds,
        },
      };
    }

    const targetKind: 'movie' | 'series' | null =
      params.kind === 'movie' || params.kind === 'series' ? params.kind : null;

    if (targetKind === null || !isKindAllowedByPolicy(this.policy, targetKind)) {
      return {
        ok: false,
        error: {
          kind: 'unsupportedOperation',
          provider: 'tmdb',
          operation: `search:${params.kind}`,
          retryable: false,
        },
      };
    }

    const endpoint = targetKind === 'movie' ? '/search/movie' : '/search/tv';
    const queryParams = new URLSearchParams({
      query: params.query,
      language: toTmdbLanguageParam(params.locale, params.region),
      region: params.region.toUpperCase(),
      page: String(Math.max(1, params.page)),
      include_adult: params.safeMode ? 'false' : 'true',
    });

    const responseResult = await this.fetchJson(endpoint, queryParams, params.signal);
    if (!responseResult.ok) {
      return responseResult;
    }

    if (targetKind === 'movie') {
      const parsed = tmdbMoviePageSchema.safeParse(responseResult.data.payload);
      if (!parsed.success) {
        return {
          ok: false,
          error: { kind: 'validation', message: 'INVALID_TMDB_MOVIE_SEARCH_DTO', retryable: false },
        };
      }
      const items = parsed.data.results
        .filter((dto) => !(params.safeMode && dto.adult === true))
        .map((dto) => this.normalizeMovieSummary(dto, params.locale));
      return {
        ok: true,
        data: {
          items,
          page: parsed.data.page,
          totalPages: parsed.data.total_pages,
          cacheMaxAgeSeconds: responseResult.data.cacheMaxAgeSeconds,
        },
      };
    }

    const parsed = tmdbTvPageSchema.safeParse(responseResult.data.payload);
    if (!parsed.success) {
      return {
        ok: false,
        error: { kind: 'validation', message: 'INVALID_TMDB_TV_SEARCH_DTO', retryable: false },
      };
    }
    const items = parsed.data.results
      .filter((dto) => !(params.safeMode && dto.adult === true))
      .map((dto) => this.normalizeTvSummary(dto, params.locale));
    return {
      ok: true,
      data: {
        items,
        page: parsed.data.page,
        totalPages: parsed.data.total_pages,
        cacheMaxAgeSeconds: responseResult.data.cacheMaxAgeSeconds,
      },
    };
  }

  public async getDiscoverPage(
    params: ProviderDiscoverParams,
  ): Promise<CatalogResult<ProviderPageResult<CanonicalMediaItem>>> {
    if (!isProviderEnabled(this.policy)) {
      return {
        ok: false,
        error: { kind: 'providerDisabled', provider: 'tmdb', retryable: false },
      };
    }
    if (
      (params.kind !== 'movie' && params.kind !== 'series') ||
      !isKindAllowedByPolicy(this.policy, params.kind)
    ) {
      return {
        ok: false,
        error: {
          kind: 'unsupportedOperation',
          provider: 'tmdb',
          operation: `discover:${params.kind}`,
          retryable: false,
        },
      };
    }

    const isMovie = params.kind === 'movie';
    const endpoint =
      params.sort === 'trending'
        ? isMovie
          ? '/trending/movie/week'
          : '/trending/tv/week'
        : isMovie
          ? '/discover/movie'
          : '/discover/tv';

    const queryParams = new URLSearchParams({
      language: toTmdbLanguageParam(params.locale, params.region),
      region: params.region.toUpperCase(),
      page: String(Math.max(1, params.page)),
      include_adult: params.safeMode ? 'false' : 'true',
    });

    if (params.sort !== 'trending') {
      const sortByMap = isMovie
        ? {
            popular: 'popularity.desc',
            topRated: 'vote_average.desc',
            releaseDate: 'primary_release_date.desc',
          }
        : {
            popular: 'popularity.desc',
            topRated: 'vote_average.desc',
            releaseDate: 'first_air_date.desc',
          };
      queryParams.set('sort_by', sortByMap[params.sort]);
      if (params.sort === 'topRated') {
        queryParams.set('vote_count.gte', '200');
      }
      if (params.year !== undefined) {
        queryParams.set(isMovie ? 'primary_release_year' : 'first_air_date_year', String(params.year));
      }
      if (params.genre !== undefined && params.genre.trim().length > 0) {
        queryParams.set('with_genres', resolveTmdbGenreParam(params.genre, params.kind));
      }
    } else if (params.genre !== undefined && params.genre.trim().length > 0) {
      queryParams.set('with_genres', resolveTmdbGenreParam(params.genre, params.kind));
    }

    const responseResult = await this.fetchJson(endpoint, queryParams, params.signal);
    if (!responseResult.ok) {
      return responseResult;
    }

    if (isMovie) {
      const parsed = tmdbMoviePageSchema.safeParse(responseResult.data.payload);
      if (!parsed.success) {
        return {
          ok: false,
          error: { kind: 'validation', message: 'INVALID_TMDB_MOVIE_DISCOVER_DTO', retryable: false },
        };
      }
      const items = parsed.data.results
        .filter((dto) => !(params.safeMode && dto.adult === true))
        .map((dto) => this.normalizeMovieSummary(dto, params.locale));
      return {
        ok: true,
        data: {
          items,
          page: parsed.data.page,
          totalPages: parsed.data.total_pages,
          cacheMaxAgeSeconds: responseResult.data.cacheMaxAgeSeconds,
        },
      };
    }

    const parsed = tmdbTvPageSchema.safeParse(responseResult.data.payload);
    if (!parsed.success) {
      return {
        ok: false,
        error: { kind: 'validation', message: 'INVALID_TMDB_TV_DISCOVER_DTO', retryable: false },
      };
    }
    const items = parsed.data.results
      .filter((dto) => !(params.safeMode && dto.adult === true))
      .map((dto) => this.normalizeTvSummary(dto, params.locale));
    return {
      ok: true,
      data: {
        items,
        page: parsed.data.page,
        totalPages: parsed.data.total_pages,
        cacheMaxAgeSeconds: responseResult.data.cacheMaxAgeSeconds,
      },
    };
  }

  public async getDetails(
    params: ProviderDetailsParams,
  ): Promise<CatalogResult<CanonicalMediaDetail>> {
    if (!isProviderEnabled(this.policy)) {
      return {
        ok: false,
        error: { kind: 'providerDisabled', provider: 'tmdb', retryable: false },
      };
    }
    if (
      (params.kind !== 'movie' && params.kind !== 'series') ||
      !isKindAllowedByPolicy(this.policy, params.kind)
    ) {
      return {
        ok: false,
        error: {
          kind: 'unsupportedOperation',
          provider: 'tmdb',
          operation: `details:${params.kind}`,
          retryable: false,
        },
      };
    }
    if (!/^\d+$/.test(params.externalId)) {
      return {
        ok: false,
        error: { kind: 'validation', message: 'INVALID_TMDB_EXTERNAL_ID', retryable: false },
      };
    }

    const isMovie = params.kind === 'movie';
    const endpoint = isMovie ? `/movie/${params.externalId}` : `/tv/${params.externalId}`;
    const queryParams = new URLSearchParams({
      language: toTmdbLanguageParam(params.locale, params.region),
      append_to_response: 'external_ids',
    });

    const responseResult = await this.fetchJson(endpoint, queryParams, params.signal);
    if (!responseResult.ok) {
      return responseResult;
    }

    if (isMovie) {
      const parsed = tmdbMovieDetailSchema.safeParse(responseResult.data.payload);
      if (!parsed.success) {
        return {
          ok: false,
          error: { kind: 'validation', message: 'INVALID_TMDB_MOVIE_DETAIL_DTO', retryable: false },
        };
      }
      const dto = parsed.data;
      const base = this.normalizeMovieSummary(dto, params.locale);
      const imdbId = dto.external_ids?.imdb_id ?? dto.imdb_id;
      const genres =
        dto.genres !== undefined && dto.genres !== null
          ? dto.genres.map((genre) => genre.name.trim().toLowerCase())
          : base.genres;

      const detail: CanonicalMediaDetail = {
        ...base,
        genres,
        originCountry: dto.origin_country?.[0] ?? null,
        releaseStatus: mapTmdbStatus(dto.status, 'movie'),
        runtimeMinutes: dto.runtime ?? null,
        externalIds: buildExternalIds(dto.id, imdbId),
        expiresAt: computeExpiresAtIso(this.policy, 'detail', this.nowProvider()),
        seasons: [],
        units: [],
      };
      return { ok: true, data: filterMediaDetailByPolicy(detail, this.policy) };
    }

    const parsed = tmdbTvDetailSchema.safeParse(responseResult.data.payload);
    if (!parsed.success) {
      return {
        ok: false,
        error: { kind: 'validation', message: 'INVALID_TMDB_TV_DETAIL_DTO', retryable: false },
      };
    }
    const dto = parsed.data;
    const base = this.normalizeTvSummary(dto, params.locale);
    const mediaId = base.id;
    const genres =
      dto.genres !== undefined && dto.genres !== null
        ? dto.genres.map((genre) => genre.name.trim().toLowerCase())
        : base.genres;
    const avgRuntime =
      dto.episode_run_time !== undefined && dto.episode_run_time !== null && dto.episode_run_time.length > 0
        ? Math.round(
            dto.episode_run_time.reduce((sum, item) => sum + item, 0) / dto.episode_run_time.length,
          )
        : null;

    const seasons: CanonicalMediaSeason[] = (dto.seasons ?? []).map((season) => ({
      id: `tmdb-tv-${dto.id}-s${season.season_number}`,
      mediaId,
      seasonNumber: season.season_number,
      providerSeasonId: String(season.id),
      title: season.name ?? null,
      isSpecial: season.season_number === 0,
      unitCount: season.episode_count ?? null,
    }));

    const nowDateIso = new Date(this.nowProvider()).toISOString().slice(0, 10);
    const units: CanonicalMediaUnit[] = (dto.episodes ?? []).map((ep) => {
      const airDate = ep.air_date ?? null;
      const isReleased = airDate !== null && airDate <= nowDateIso;
      return {
        id: `tmdb-tv-${dto.id}-s${ep.season_number}-e${ep.episode_number}`,
        mediaId,
        seasonId: `tmdb-tv-${dto.id}-s${ep.season_number}`,
        unitType: 'episode',
        providerUnitId: String(ep.id),
        numberLabel: `S${ep.season_number}E${ep.episode_number}`,
        sortKey: ep.season_number * 10000 + ep.episode_number,
        title: ep.name ?? null,
        overview: ep.overview ?? null,
        runtimeMinutes: ep.runtime ?? avgRuntime,
        runtimeIsEstimate: ep.runtime === undefined || ep.runtime === null,
        isSpecial: ep.season_number === 0,
        isReleased,
        releaseDate: airDate,
      };
    });

    const detail: CanonicalMediaDetail = {
      ...base,
      genres,
      releaseStatus: mapTmdbStatus(dto.status, 'series'),
      totalUnits: dto.number_of_episodes ?? null,
      averageUnitRuntimeMinutes: avgRuntime,
      externalIds: buildExternalIds(dto.id, dto.external_ids?.imdb_id),
      expiresAt: computeExpiresAtIso(this.policy, 'detail', this.nowProvider()),
      seasons,
      units,
    };
    return { ok: true, data: filterMediaDetailByPolicy(detail, this.policy) };
  }

  public async getChanges(
    params: ProviderChangesParams,
  ): Promise<CatalogResult<ProviderPageResult<ProviderChangeEntry>>> {
    if (!isProviderEnabled(this.policy)) {
      return {
        ok: false,
        error: { kind: 'providerDisabled', provider: 'tmdb', retryable: false },
      };
    }
    if (
      (params.kind !== 'movie' && params.kind !== 'series') ||
      !isKindAllowedByPolicy(this.policy, params.kind)
    ) {
      return {
        ok: false,
        error: {
          kind: 'unsupportedOperation',
          provider: 'tmdb',
          operation: `changes:${params.kind}`,
          retryable: false,
        },
      };
    }

    const endpoint = params.kind === 'movie' ? '/movie/changes' : '/tv/changes';
    const queryParams = new URLSearchParams({
      start_date: params.startDate,
      end_date: params.endDate,
      page: String(Math.max(1, params.page)),
    });

    const responseResult = await this.fetchJson(endpoint, queryParams, params.signal);
    if (!responseResult.ok) {
      return responseResult;
    }

    const parsed = tmdbChangesPageSchema.safeParse(responseResult.data.payload);
    if (!parsed.success) {
      return {
        ok: false,
        error: { kind: 'validation', message: 'INVALID_TMDB_CHANGES_DTO', retryable: false },
      };
    }

    const changeKind: CatalogMediaKind = params.kind;
    const items: ProviderChangeEntry[] = parsed.data.results.map((entry) => ({
      externalId: String(entry.id),
      kind: changeKind,
      adult: entry.adult === true,
    }));

    return {
      ok: true,
      data: {
        items,
        page: parsed.data.page,
        totalPages: parsed.data.total_pages,
        cacheMaxAgeSeconds: responseResult.data.cacheMaxAgeSeconds,
      },
    };
  }

  private normalizeMovieSummary(
    dto: z.infer<typeof tmdbMovieSummarySchema>,
    locale: string,
  ): CanonicalMediaItem {
    const titles = buildLocalizedTitles(locale, dto.title, dto.original_title);
    const aliases =
      dto.title !== undefined &&
      dto.title !== null &&
      dto.original_title !== undefined &&
      dto.original_title !== null &&
      dto.title !== dto.original_title
        ? [dto.title, dto.original_title]
        : [titles.original];

    const item: CanonicalMediaItem = {
      id: `tmdb:movie:${dto.id}`,
      kind: 'movie',
      trackingFormat: 'movie',
      titles,
      aliases,
      overview: buildLocalizedOverview(locale, dto.overview),
      posterUrl: normalizeImageUrl(TMDB_POSTER_BASE, dto.poster_path),
      backdropUrl: normalizeImageUrl(TMDB_BACKDROP_BASE, dto.backdrop_path),
      releaseYear: parseReleaseYear(dto.release_date),
      releaseStatus: 'completed',
      genres: mapGenresFromIds(dto.genre_ids),
      originCountry: null,
      originalLanguage: dto.original_language ?? null,
      totalUnits: 1,
      totalVolumes: null,
      runtimeMinutes: null,
      averageUnitRuntimeMinutes: null,
      sourceRating:
        dto.vote_average !== undefined && dto.vote_average !== null
          ? {
              provider: 'tmdb',
              score: Math.round(dto.vote_average * 10) / 10,
              scale: 10,
              voteCount: dto.vote_count ?? null,
            }
          : null,
      externalIds: buildExternalIds(dto.id, undefined),
      provider: 'tmdb',
      providerExternalId: String(dto.id),
      isPrototype: false,
      isManual: false,
      policyVersion: this.policy.policyVersion,
      expiresAt: computeExpiresAtIso(this.policy, 'shelf', this.nowProvider()),
      attribution: this.policy.attributionText ?? TMDB_ATTRIBUTION_TEXT,
      isTombstoned: false,
    };

    return filterMediaItemByPolicy(item, this.policy);
  }

  private normalizeTvSummary(
    dto: z.infer<typeof tmdbTvSummarySchema>,
    locale: string,
  ): CanonicalMediaItem {
    const titles = buildLocalizedTitles(locale, dto.name, dto.original_name);
    const aliases =
      dto.name !== undefined &&
      dto.name !== null &&
      dto.original_name !== undefined &&
      dto.original_name !== null &&
      dto.name !== dto.original_name
        ? [dto.name, dto.original_name]
        : [titles.original];

    const item: CanonicalMediaItem = {
      id: `tmdb:tv:${dto.id}`,
      kind: 'series',
      trackingFormat: 'episode',
      titles,
      aliases,
      overview: buildLocalizedOverview(locale, dto.overview),
      posterUrl: normalizeImageUrl(TMDB_POSTER_BASE, dto.poster_path),
      backdropUrl: normalizeImageUrl(TMDB_BACKDROP_BASE, dto.backdrop_path),
      releaseYear: parseReleaseYear(dto.first_air_date),
      releaseStatus: 'unknown',
      genres: mapGenresFromIds(dto.genre_ids),
      originCountry: dto.origin_country?.[0] ?? null,
      originalLanguage: dto.original_language ?? null,
      totalUnits: null,
      totalVolumes: null,
      runtimeMinutes: null,
      averageUnitRuntimeMinutes: null,
      sourceRating:
        dto.vote_average !== undefined && dto.vote_average !== null
          ? {
              provider: 'tmdb',
              score: Math.round(dto.vote_average * 10) / 10,
              scale: 10,
              voteCount: dto.vote_count ?? null,
            }
          : null,
      externalIds: buildExternalIds(dto.id, undefined),
      provider: 'tmdb',
      providerExternalId: String(dto.id),
      isPrototype: false,
      isManual: false,
      policyVersion: this.policy.policyVersion,
      expiresAt: computeExpiresAtIso(this.policy, 'shelf', this.nowProvider()),
      attribution: this.policy.attributionText ?? TMDB_ATTRIBUTION_TEXT,
      isTombstoned: false,
    };

    return filterMediaItemByPolicy(item, this.policy);
  }

  private async fetchJson(
    endpoint: string,
    queryParams: URLSearchParams,
    callerSignal?: AbortSignal,
  ): Promise<CatalogResult<{ readonly payload: unknown; readonly cacheMaxAgeSeconds: number | null }>> {
    if (this.circuitBreaker !== undefined && !this.circuitBreaker.canExecute('tmdb')) {
      return {
        ok: false,
        error: { kind: 'circuitOpen', provider: 'tmdb', retryable: true },
      };
    }

    if (this.rateLimiter !== undefined) {
      const decision = this.rateLimiter.tryConsume('tmdb', this.lane);
      if (!decision.allowed) {
        return {
          ok: false,
          error: {
            kind: 'rateLimited',
            provider: 'tmdb',
            retryAfterSeconds: decision.retryAfterSeconds,
            retryable: true,
          },
        };
      }
    }

    if (callerSignal?.aborted === true) {
      return {
        ok: false,
        error: { kind: 'aborted', provider: 'tmdb', retryable: false },
      };
    }

    const controller = new AbortController();
    let timedOut = false;
    let abortedByCaller = false;

    const onCallerAbort = (): void => {
      abortedByCaller = true;
      controller.abort();
    };
    if (callerSignal !== undefined) {
      callerSignal.addEventListener('abort', onCallerAbort, { once: true });
    }

    const timeoutHandle = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this.timeoutMs);

    try {
      const url = `${this.baseUrl}${endpoint}?${queryParams.toString()}`;
      const response = await this.fetchFn(url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${this.bearerToken}`,
          Accept: 'application/json',
        },
        signal: controller.signal,
      });

      if (response.status === 429) {
        const retryAfter = parseRetryAfterHeader(
          response.headers.get('Retry-After'),
          this.nowProvider(),
        );
        if (this.rateLimiter !== undefined && retryAfter !== null) {
          this.rateLimiter.applyRetryAfter('tmdb', retryAfter);
        }
        return {
          ok: false,
          error: {
            kind: 'rateLimited',
            provider: 'tmdb',
            retryAfterSeconds: retryAfter,
            retryable: true,
          },
        };
      }

      if (response.status === 404) {
        return {
          ok: false,
          error: { kind: 'notFound', resource: endpoint, retryable: false },
        };
      }

      if (!response.ok) {
        this.circuitBreaker?.recordFailure('tmdb');
        return {
          ok: false,
          error: {
            kind: 'network',
            provider: 'tmdb',
            statusCode: response.status,
            retryable: response.status >= 500,
          },
        };
      }

      const payload: unknown = await response.json();
      const cacheMaxAgeSeconds = parseCacheControlMaxAge(response.headers.get('Cache-Control'));
      this.circuitBreaker?.recordSuccess('tmdb');

      return {
        ok: true,
        data: { payload, cacheMaxAgeSeconds },
      };
    } catch {
      if (timedOut) {
        this.circuitBreaker?.recordFailure('tmdb');
        return {
          ok: false,
          error: { kind: 'timeout', provider: 'tmdb', retryable: true },
        };
      }
      if (abortedByCaller) {
        return {
          ok: false,
          error: { kind: 'aborted', provider: 'tmdb', retryable: false },
        };
      }
      this.circuitBreaker?.recordFailure('tmdb');
      return {
        ok: false,
        error: { kind: 'network', provider: 'tmdb', statusCode: null, retryable: true },
      };
    } finally {
      clearTimeout(timeoutHandle);
      if (callerSignal !== undefined) {
        callerSignal.removeEventListener('abort', onCallerAbort);
      }
    }
  }
}
