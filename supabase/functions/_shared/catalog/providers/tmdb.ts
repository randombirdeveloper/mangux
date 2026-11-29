import { z } from 'zod';
import {
  type CanonicalMediaCastMember,
  type CanonicalMediaDetail,
  type CanonicalMediaItem,
  type CanonicalPerson,
  type CanonicalPersonCredit,
  type CanonicalMediaSeason,
  type CanonicalMediaUnit,
  type CanonicalMediaVideo,
  type CanonicalMediaVideoSite,
  type CanonicalMediaVideoType,
  type CatalogMediaKind,
  type CatalogResult,
  type ExternalIdRef,
  type ReleaseStatus,
  type SourceRating,
} from '../types.ts';
import {
  computeExpiresAtIso,
  filterMediaDetailByPolicy,
  filterMediaItemByPolicy,
  filterPersonByPolicy,
  getFieldCapability,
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
  ProviderPersonParams,
  ProviderDiscoverParams,
  ProviderPageResult,
  ProviderPort,
  ProviderSearchParams,
} from './port.ts';

const TMDB_BASE_URL = 'https://api.themoviedb.org/3';
const TMDB_POSTER_BASE = 'https://image.tmdb.org/t/p/w500';
const TMDB_BACKDROP_BASE = 'https://image.tmdb.org/t/p/w1280';
const TMDB_PROFILE_BASE = 'https://image.tmdb.org/t/p/w185';
const YOUTUBE_THUMBNAIL_BASE = 'https://i.ytimg.com/vi';
const YOUTUBE_KEY_PATTERN = /^[A-Za-z0-9_-]{11}$/;
const VIMEO_KEY_PATTERN = /^\d+$/;
const MAX_TMDB_TRAILERS = 8;
const MAX_TMDB_CAST = 25;
const MAX_TMDB_SEASON_FETCHES = 15;
const TMDB_SEASON_FETCH_CONCURRENCY = 4;

const VIDEO_TYPE_PRIORITY: Readonly<Record<CanonicalMediaVideoType, number>> = {
  trailer: 0,
  teaser: 1,
  clip: 2,
  opening: 3,
  ending: 4,
};

const tmdbGenreSchema = z.object({
  id: z.number().int(),
  name: z.string(),
});

const tmdbExternalIdsSchema = z.object({
  imdb_id: z.string().nullable().optional(),
});

const tmdbVideoSchema = z.object({
  id: z.string(),
  key: z.string(),
  name: z.string(),
  site: z.string(),
  type: z.string(),
  official: z.boolean().nullable().optional(),
  iso_639_1: z.string().nullable().optional(),
  published_at: z.string().nullable().optional(),
});

const tmdbVideosEnvelopeSchema = z.object({
  results: z.array(tmdbVideoSchema).nullable().optional(),
});

const tmdbMovieCastSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  character: z.string().nullable().optional(),
  profile_path: z.string().nullable().optional(),
  order: z.number().int().nullable().optional(),
});

const tmdbMovieCreditsEnvelopeSchema = z.object({
  cast: z.array(tmdbMovieCastSchema).nullable().optional(),
});

const tmdbAggregateCastRoleSchema = z.object({
  character: z.string().nullable().optional(),
  episode_count: z.number().int().nullable().optional(),
});

const tmdbAggregateCastSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  profile_path: z.string().nullable().optional(),
  order: z.number().int().nullable().optional(),
  total_episode_count: z.number().int().nullable().optional(),
  roles: z.array(tmdbAggregateCastRoleSchema).nullable().optional(),
});

const tmdbAggregateCreditsEnvelopeSchema = z.object({
  cast: z.array(tmdbAggregateCastSchema).nullable().optional(),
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

const tmdbPersonSchema = z.object({
  id: z.number().int().positive(),
  name: z.string().min(1),
  biography: z.string().nullable().optional(),
  birthday: z.string().date().nullable().optional(),
  deathday: z.string().date().nullable().optional(),
  place_of_birth: z.string().nullable().optional(),
  known_for_department: z.string().nullable().optional(),
  also_known_as: z.array(z.string()).optional(),
  profile_path: z.string().nullable().optional(),
  adult: z.boolean().optional(),
  combined_credits: z.object({ cast: z.array(z.unknown()) }).optional(),
});

const tmdbPersonCreditFields = {
  character: z.string().nullable().optional(),
  episode_count: z.number().int().nonnegative().nullable().optional(),
  popularity: z.number().nullable().optional(),
};

const tmdbPersonCreditSchema = z.discriminatedUnion('media_type', [
  tmdbMovieSummarySchema.extend({ media_type: z.literal('movie'), ...tmdbPersonCreditFields }),
  tmdbTvSummarySchema.extend({ media_type: z.literal('tv'), ...tmdbPersonCreditFields }),
]);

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
  videos: tmdbVideosEnvelopeSchema.nullable().optional(),
  credits: tmdbMovieCreditsEnvelopeSchema.nullable().optional(),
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
  vote_average: z.number().nullable().optional(),
  vote_count: z.number().int().nonnegative().nullable().optional(),
});

const tmdbSeasonDetailSchema = z.object({
  id: z.number().int().optional(),
  season_number: z.number().int().nonnegative(),
  episodes: z.array(tmdbEpisodeSchema),
});

const tmdbTvDetailSchema = tmdbTvSummarySchema.extend({
  number_of_episodes: z.number().int().nonnegative().nullable().optional(),
  episode_run_time: z.array(z.number().int().nonnegative()).nullable().optional(),
  status: z.string().nullable().optional(),
  genres: z.array(tmdbGenreSchema).nullable().optional(),
  seasons: z.array(tmdbSeasonSchema).nullable().optional(),
  episodes: z.array(tmdbEpisodeSchema).nullable().optional(),
  external_ids: tmdbExternalIdsSchema.nullable().optional(),
  videos: tmdbVideosEnvelopeSchema.nullable().optional(),
  aggregate_credits: tmdbAggregateCreditsEnvelopeSchema.nullable().optional(),
  credits: tmdbMovieCreditsEnvelopeSchema.nullable().optional(),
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

function extractPrimaryLanguage(locale: string): string {
  const normalized = locale.trim().toLowerCase().split(/[-_]/)[0];
  return normalized !== undefined && /^[a-z]{2}$/.test(normalized) ? normalized : 'en';
}

function buildIncludeVideoLanguage(locale: string): string {
  const preferred = extractPrimaryLanguage(locale);
  const langs: string[] = [preferred];
  if (!langs.includes('en')) {
    langs.push('en');
  }
  langs.push('null');
  return langs.join(',');
}

function mapTmdbVideoSite(rawSite: string): CanonicalMediaVideoSite | null {
  const normalized = rawSite.trim().toLowerCase();
  if (normalized === 'youtube') {
    return 'youtube';
  }
  if (normalized === 'vimeo') {
    return 'vimeo';
  }
  return null;
}

function mapTmdbVideoType(rawType: string): CanonicalMediaVideoType | null {
  const normalized = rawType.trim().toLowerCase();
  if (normalized === 'trailer') {
    return 'trailer';
  }
  if (normalized === 'teaser') {
    return 'teaser';
  }
  if (normalized === 'clip') {
    return 'clip';
  }
  if (normalized === 'opening credits') {
    return 'opening';
  }
  if (normalized === 'ending credits') {
    return 'ending';
  }
  return null;
}

function parsePublishedTimestamp(publishedAt: string | null): number {
  if (publishedAt === null) {
    return Number.NEGATIVE_INFINITY;
  }
  const parsed = Date.parse(publishedAt);
  return Number.isNaN(parsed) ? Number.NEGATIVE_INFINITY : parsed;
}

function normalizeTmdbVideos(
  rawVideos: readonly z.infer<typeof tmdbVideoSchema>[] | null | undefined,
  locale: string,
): CanonicalMediaVideo[] {
  if (rawVideos === undefined || rawVideos === null || rawVideos.length === 0) {
    return [];
  }

  const preferredLang = extractPrimaryLanguage(locale);
  const seenKeys = new Set<string>();
  const normalized: CanonicalMediaVideo[] = [];

  for (const video of rawVideos) {
    const site = mapTmdbVideoSite(video.site);
    if (site === null) {
      continue;
    }
    const key = video.key.trim();
    if (site === 'youtube' && !YOUTUBE_KEY_PATTERN.test(key)) {
      continue;
    }
    if (site === 'vimeo' && !VIMEO_KEY_PATTERN.test(key)) {
      continue;
    }
    const videoType = mapTmdbVideoType(video.type);
    if (videoType === null) {
      continue;
    }
    const dedupeKey = `${site}:${key}`;
    if (seenKeys.has(dedupeKey)) {
      continue;
    }
    seenKeys.add(dedupeKey);

    const id = video.id.trim().length > 0 ? video.id.trim() : `tmdb-${site}-${key}`;
    const title = video.name.trim().length > 0 ? video.name.trim() : 'Trailer';
    const rawLang = video.iso_639_1?.trim().toLowerCase() ?? '';
    const language = rawLang.length > 0 ? rawLang : null;
    const rawPublishedAt = video.published_at?.trim() ?? '';
    const publishedAt = rawPublishedAt.length > 0 ? rawPublishedAt : null;

    normalized.push({
      id,
      site,
      key,
      videoType,
      title,
      language,
      isOfficial: video.official === true,
      publishedAt,
      thumbnailUrl:
        site === 'youtube' ? YOUTUBE_THUMBNAIL_BASE + '/' + key + '/hqdefault.jpg' : null,
    });
  }

  normalized.sort((left, right) => {
    if (left.isOfficial !== right.isOfficial) {
      return left.isOfficial ? -1 : 1;
    }
    const leftPriority = VIDEO_TYPE_PRIORITY[left.videoType];
    const rightPriority = VIDEO_TYPE_PRIORITY[right.videoType];
    if (leftPriority !== rightPriority) {
      return leftPriority - rightPriority;
    }
    const leftMatchesLocale = left.language === preferredLang;
    const rightMatchesLocale = right.language === preferredLang;
    if (leftMatchesLocale !== rightMatchesLocale) {
      return leftMatchesLocale ? -1 : 1;
    }
    const leftPublished = parsePublishedTimestamp(left.publishedAt);
    const rightPublished = parsePublishedTimestamp(right.publishedAt);
    if (leftPublished !== rightPublished) {
      return rightPublished - leftPublished;
    }
    return left.id.localeCompare(right.id);
  });

  return normalized.slice(0, MAX_TMDB_TRAILERS);
}

function normalizeTmdbMovieCast(
  rawCast: readonly z.infer<typeof tmdbMovieCastSchema>[] | null | undefined,
): CanonicalMediaCastMember[] {
  if (rawCast === undefined || rawCast === null || rawCast.length === 0) {
    return [];
  }

  const indexed = rawCast
    .map((entry, originalIndex) => ({ entry, originalIndex }))
    .filter(({ entry }) => entry.name.trim().length > 0);

  indexed.sort((left, right) => {
    const leftOrder = left.entry.order ?? Number.MAX_SAFE_INTEGER;
    const rightOrder = right.entry.order ?? Number.MAX_SAFE_INTEGER;
    if (leftOrder !== rightOrder) {
      return leftOrder - rightOrder;
    }
    return left.originalIndex - right.originalIndex;
  });

  const seenIds = new Set<number>();
  const result: CanonicalMediaCastMember[] = [];
  for (const { entry } of indexed) {
    if (seenIds.has(entry.id)) {
      continue;
    }
    seenIds.add(entry.id);
    const trimmedCharacter = entry.character?.trim() ?? '';
    result.push({
      id: `tmdb-cast-${entry.id}`,
      personId: String(entry.id),
      personName: entry.name.trim(),
      characterName: trimmedCharacter.length > 0 ? trimmedCharacter : null,
      roleKind: 'cast',
      billingOrder:
        entry.order !== undefined && entry.order !== null && entry.order >= 0
          ? entry.order
          : result.length,
      profileUrl: normalizeImageUrl(TMDB_PROFILE_BASE, entry.profile_path),
      voiceLanguage: null,
      episodeCount: null,
    });
    if (result.length >= MAX_TMDB_CAST) {
      break;
    }
  }

  return result;
}

function normalizeTmdbAggregateCast(
  rawCast: readonly z.infer<typeof tmdbAggregateCastSchema>[] | null | undefined,
): CanonicalMediaCastMember[] {
  if (rawCast === undefined || rawCast === null || rawCast.length === 0) {
    return [];
  }

  const indexed = rawCast
    .map((entry, originalIndex) => ({ entry, originalIndex }))
    .filter(({ entry }) => entry.name.trim().length > 0);

  indexed.sort((left, right) => {
    const leftOrder = left.entry.order ?? Number.MAX_SAFE_INTEGER;
    const rightOrder = right.entry.order ?? Number.MAX_SAFE_INTEGER;
    if (leftOrder !== rightOrder) {
      return leftOrder - rightOrder;
    }
    return left.originalIndex - right.originalIndex;
  });

  const seenIds = new Set<number>();
  const result: CanonicalMediaCastMember[] = [];
  for (const { entry } of indexed) {
    if (seenIds.has(entry.id)) {
      continue;
    }
    seenIds.add(entry.id);
    const primaryRole = entry.roles?.[0];
    const trimmedCharacter = primaryRole?.character?.trim() ?? '';
    const rawEpisodeCount = entry.total_episode_count ?? primaryRole?.episode_count ?? null;
    const episodeCount =
      rawEpisodeCount !== null && rawEpisodeCount >= 0 ? rawEpisodeCount : null;

    result.push({
      id: `tmdb-cast-${entry.id}`,
      personId: String(entry.id),
      personName: entry.name.trim(),
      characterName: trimmedCharacter.length > 0 ? trimmedCharacter : null,
      roleKind: 'cast',
      billingOrder:
        entry.order !== undefined && entry.order !== null && entry.order >= 0
          ? entry.order
          : result.length,
      profileUrl: normalizeImageUrl(TMDB_PROFILE_BASE, entry.profile_path),
      voiceLanguage: null,
      episodeCount,
    });
    if (result.length >= MAX_TMDB_CAST) {
      break;
    }
  }

  return result;
}

function mapTmdbEpisodeRating(
  voteAverage: number | null | undefined,
  voteCount: number | null | undefined,
): SourceRating | null {
  if (
    voteAverage === undefined ||
    voteAverage === null ||
    !Number.isFinite(voteAverage) ||
    voteAverage <= 0
  ) {
    return null;
  }
  if (voteCount !== undefined && voteCount !== null && voteCount <= 0) {
    return null;
  }
  return {
    provider: 'tmdb',
    score: Math.round(voteAverage * 10) / 10,
    scale: 10,
    voteCount: voteCount ?? null,
  };
}

function mapTmdbEpisodeToUnit(
  tvId: number,
  mediaId: string,
  avgRuntime: number | null,
  nowDateIso: string,
  ep: z.infer<typeof tmdbEpisodeSchema>,
): CanonicalMediaUnit {
  const airDate = ep.air_date ?? null;
  const isReleased = airDate !== null && airDate <= nowDateIso;
  return {
    id: `tmdb-tv-${tvId}-s${ep.season_number}-e${ep.episode_number}`,
    mediaId,
    seasonId: `tmdb-tv-${tvId}-s${ep.season_number}`,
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
    sourceRating: mapTmdbEpisodeRating(ep.vote_average, ep.vote_count),
  };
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
      append_to_response: isMovie
        ? 'external_ids,videos,credits'
        : 'external_ids,videos,aggregate_credits',
      include_video_language: buildIncludeVideoLanguage(params.locale),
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
      if (params.safeMode !== false && dto.adult === true) {
        return {
          ok: false,
          error: { kind: 'ageRestricted', resource: 'tmdb-media', retryable: false },
        };
      }
      const base = this.normalizeMovieSummary(dto, params.locale);
      const imdbId = dto.external_ids?.imdb_id ?? dto.imdb_id;
      const genres =
        dto.genres !== undefined && dto.genres !== null
          ? dto.genres.map((genre) => genre.name.trim().toLowerCase())
          : base.genres;
      const trailers = normalizeTmdbVideos(dto.videos?.results, params.locale);
      const cast = normalizeTmdbMovieCast(dto.credits?.cast);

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
        trailers,
        cast,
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
    if (params.safeMode !== false && dto.adult === true) {
      return {
        ok: false,
        error: { kind: 'ageRestricted', resource: 'tmdb-media', retryable: false },
      };
    }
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
    let units: CanonicalMediaUnit[] = [];
    if (dto.episodes !== undefined && dto.episodes !== null && dto.episodes.length > 0) {
      units = dto.episodes.map((ep) =>
        mapTmdbEpisodeToUnit(dto.id, mediaId, avgRuntime, nowDateIso, ep),
      );
    } else if (
      seasons.some((season) => season.seasonNumber > 0) &&
      getFieldCapability(this.policy, 'units') !== 'disabled'
    ) {
      units = await this.fetchTvSeasonEpisodesBestEffort({
        externalId: params.externalId,
        tvId: dto.id,
        mediaId,
        seasons,
        avgRuntime,
        nowDateIso,
        locale: params.locale,
        region: params.region,
        signal: params.signal,
      });
    }

    const trailers = normalizeTmdbVideos(dto.videos?.results, params.locale);
    const aggregateCast = normalizeTmdbAggregateCast(dto.aggregate_credits?.cast);
    const cast =
      aggregateCast.length > 0 ? aggregateCast : normalizeTmdbMovieCast(dto.credits?.cast);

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
      trailers,
      cast,
    };
    return { ok: true, data: filterMediaDetailByPolicy(detail, this.policy) };
  }

  public async getPersonDetails(params: ProviderPersonParams): Promise<CatalogResult<CanonicalPerson>> {
    if (!isProviderEnabled(this.policy) || getFieldCapability(this.policy, 'credits') === 'disabled' ||
      getFieldCapability(this.policy, 'core') === 'disabled' || getFieldCapability(this.policy, 'titles') === 'disabled') {
      return { ok: false, error: { kind: 'providerDisabled', provider: 'tmdb', retryable: false } };
    }
    if (!/^[1-9]\d{0,14}$/.test(params.externalId) || params.page !== 1) {
      return { ok: false, error: { kind: 'validation', message: 'INVALID_PERSON_QUERY', retryable: false } };
    }
    const response = await this.fetchJson(`/person/${params.externalId}`, new URLSearchParams({
      language: toTmdbLanguageParam(params.locale, params.region),
      append_to_response: 'combined_credits',
    }), params.signal);
    if (!response.ok) return response;
    const parsed = tmdbPersonSchema.safeParse(response.data.payload);
    if (!parsed.success || String(parsed.data.id) !== params.externalId) {
      return { ok: false, error: { kind: 'validation', message: 'INVALID_TMDB_PERSON_DTO', retryable: false } };
    }
    const dto = parsed.data;
    if (params.safeMode && dto.adult === true) {
      return { ok: false, error: { kind: 'notFound', resource: 'person', retryable: false } };
    }
    let biography = dto.biography?.trim() || null;
    if (biography === null && !params.locale.toLowerCase().startsWith('en') &&
      getFieldCapability(this.policy, 'overview') !== 'disabled') {
      const fallback = await this.fetchJson(`/person/${params.externalId}`, new URLSearchParams({ language: 'en-US' }), params.signal);
      if (fallback.ok) {
        const english = tmdbPersonSchema.safeParse(fallback.data.payload);
        if (english.success && english.data.id === dto.id) biography = english.data.biography?.trim() || null;
      } else if (fallback.error.kind === 'aborted') {
        return fallback;
      }
    }
    const creditsById = new Map<string, CanonicalPersonCredit>();
    let partial = dto.combined_credits === undefined;
    const credits = (dto.combined_credits?.cast ?? []).flatMap((raw) => {
      const credit = tmdbPersonCreditSchema.safeParse(raw);
      if (!credit.success) {
        partial = true;
        return [];
      }
      return [credit.data];
    }).sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0));
    for (const credit of credits) {
      if (params.safeMode && credit.adult === true) continue;
      const kind = credit.media_type === 'movie' ? 'movie' : 'series';
      if (!isKindAllowedByPolicy(this.policy, kind)) continue;
      const media = credit.media_type === 'movie'
        ? this.normalizeMovieSummary(credit, params.locale)
        : this.normalizeTvSummary(credit, params.locale);
      const previous = creditsById.get(media.id);
      const characters = [...new Set([...(previous?.characters ?? []), ...(credit.character?.trim() ? [credit.character.trim()] : [])])];
      creditsById.set(media.id, {
        media,
        characters,
        episodeCount: credit.episode_count ?? previous?.episodeCount ?? null,
      });
    }
    return {
      ok: true,
      data: filterPersonByPolicy({
        id: String(dto.id), provider: 'tmdb', name: dto.name, biography,
        birthday: dto.birthday ?? null, deathday: dto.deathday ?? null,
        birthplace: dto.place_of_birth?.trim() || null,
        department: dto.known_for_department?.trim() || null,
        alsoKnownAs: dto.also_known_as ?? [],
        profileUrl: normalizeImageUrl(TMDB_PROFILE_BASE, dto.profile_path),
        credits: [...creditsById.values()], nextPage: null, partial,
        attribution: this.policy.attributionText ?? TMDB_ATTRIBUTION_TEXT,
      }, this.policy),
      retention: { noStore: true, cacheMaxAgeSeconds: 0 },
    };
  }

  private async fetchTvSeasonEpisodesBestEffort(params: {
    readonly externalId: string;
    readonly tvId: number;
    readonly mediaId: string;
    readonly seasons: readonly CanonicalMediaSeason[];
    readonly avgRuntime: number | null;
    readonly nowDateIso: string;
    readonly locale: string;
    readonly region: string;
    readonly signal?: AbortSignal | undefined;
  }): Promise<CanonicalMediaUnit[]> {
    const regularSeasons = params.seasons
      .filter((season) => season.seasonNumber > 0)
      .sort((left, right) => left.seasonNumber - right.seasonNumber)
      .slice(0, MAX_TMDB_SEASON_FETCHES);

    if (regularSeasons.length === 0) {
      return [];
    }

    const language = toTmdbLanguageParam(params.locale, params.region);
    const collectedUnits: CanonicalMediaUnit[] = [];

    for (let offset = 0; offset < regularSeasons.length; offset += TMDB_SEASON_FETCH_CONCURRENCY) {
      if (params.signal?.aborted === true) {
        break;
      }
      const batch = regularSeasons.slice(offset, offset + TMDB_SEASON_FETCH_CONCURRENCY);
      const batchResults = await Promise.all(
        batch.map(async (season) => {
          const responseResult = await this.fetchJson(
            `/tv/${params.externalId}/season/${season.seasonNumber}`,
            new URLSearchParams({ language }),
            params.signal,
          );
          if (!responseResult.ok) {
            return [];
          }
          const parsed = tmdbSeasonDetailSchema.safeParse(responseResult.data.payload);
          if (!parsed.success) {
            return [];
          }
          return parsed.data.episodes.map((ep) =>
            mapTmdbEpisodeToUnit(
              params.tvId,
              params.mediaId,
              params.avgRuntime,
              params.nowDateIso,
              ep,
            ),
          );
        }),
      );
      for (const seasonUnits of batchResults) {
        collectedUnits.push(...seasonUnits);
      }
    }

    return collectedUnits.sort((left, right) => left.sortKey - right.sortKey);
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
