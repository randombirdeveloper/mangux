import { z } from 'zod';
import {
  catalogPageResponseSchema,
  homeShelvesResponseSchema,
  mediaDetailResponseSchema,
} from '@/features/catalog/repository';
import {
  AniListProvider,
  applyTombstoneToDetail,
  CatalogCacheStore,
  DEFAULT_PROVIDER_POLICIES,
  filterMediaDetailByPolicy,
  KitsuProvider,
  MalProvider,
  MangaUpdatesProvider,
  parseRetryAfterHeader,
  ProviderCircuitBreaker,
  ProviderRateLimiter,
  SingleFlightGroup,
  TMDB_ATTRIBUTION_TEXT,
  TmdbProvider,
  type CanonicalMediaDetail,
  type CanonicalMediaItem,
  type FetchLike,
  type ProviderPolicy,
} from '../functions/_shared/catalog/index';
import { SupabaseRestClient } from '../functions/_shared/supabase-admin';
import { PostgresCatalogCache } from '../functions/_shared/catalog/persistent-cache';
import {
  handleCatalogRequest,
  type CatalogIndexRepository,
} from '../functions/catalog-api/handler';
import { createCatalogApiFetchHandler } from '../functions/catalog-api/index';
import { PostgresCatalogIndexRepository } from '../functions/catalog-api/postgres-repository';
import { createCatalogWorkerFetchHandler } from '../functions/catalog-worker/index';
import {
  computeCanonicalContentHash,
  runCatalogWorkerJob,
  type CatalogWorkerStore,
  type CheckpointFailureInput,
  type DeadLetterJobInput,
  type ProviderCheckpointRecord,
} from '../functions/catalog-worker/worker';

function makeEnabledTmdbPolicy(overrides: Partial<ProviderPolicy> = {}): ProviderPolicy {
  return {
    provider: 'tmdb',
    policyVersion: 2,
    killSwitch: false,
    defaultMode: 'index',
    fieldCapabilities: {
      core: 'index',
      titles: 'index',
      overview: 'index',
      artwork: 'index',
      ratings: 'index',
      units: 'index',
      external_ids: 'index',
    },
    allowedKinds: ['movie', 'series'],
    allowPublicProfile: true,
    allowClientStorage: true,
    allowImageCache: true,
    noStore: false,
    maxTtlSeconds: 86400,
    attributionText: TMDB_ATTRIBUTION_TEXT,
    ...overrides,
  };
}

function makeEnabledMangaUpdatesPolicy(): ProviderPolicy {
  return {
    ...DEFAULT_PROVIDER_POLICIES.mangaupdates,
    policyVersion: 2,
    killSwitch: false,
    defaultMode: 'live',
    fieldCapabilities: {
      core: 'live', titles: 'live', overview: 'live', artwork: 'disabled', ratings: 'disabled', units: 'disabled', external_ids: 'live',
    },
    allowedKinds: ['manga', 'manhwa', 'manhua'],
    noStore: true,
    attributionText: 'Metadata from MangaUpdates',
  };
}

function makeSampleMediaItem(id: string, overrides: Partial<CanonicalMediaItem> = {}): CanonicalMediaItem {
  return {
    id,
    kind: 'movie',
    trackingFormat: 'movie',
    titles: { tr: `Film ${id}`, en: `Movie ${id}`, original: `Movie ${id}` },
    aliases: [`Movie ${id}`],
    overview: { en: 'Overview text' },
    posterUrl: 'https://image.tmdb.org/t/p/w500/poster.jpg',
    backdropUrl: null,
    releaseYear: 2024,
    releaseStatus: 'completed',
    genres: ['scifi'],
    originCountry: 'US',
    originalLanguage: 'en',
    totalUnits: 1,
    totalVolumes: null,
    runtimeMinutes: 120,
    averageUnitRuntimeMinutes: null,
    sourceRating: { provider: 'tmdb', score: 8.1, scale: 10, voteCount: 1000 },
    externalIds: [{ namespace: 'tmdb', value: '550' }],
    provider: 'tmdb',
    providerExternalId: id,
    isPrototype: false,
    isManual: false,
    policyVersion: 2,
    expiresAt: null,
    attribution: TMDB_ATTRIBUTION_TEXT,
    isTombstoned: false,
    ...overrides,
  };
}

function makeSampleMediaDetail(
  id: string,
  overrides: Partial<CanonicalMediaDetail> = {},
): CanonicalMediaDetail {
  return {
    ...makeSampleMediaItem(id),
    seasons: [
      {
        id: `${id}-s1`,
        mediaId: id,
        seasonNumber: 1,
        providerSeasonId: '10',
        title: 'Season 1',
        isSpecial: false,
        unitCount: 1,
      },
    ],
    units: [
      {
        id: `${id}-u1`,
        mediaId: id,
        seasonId: `${id}-s1`,
        unitType: 'episode',
        providerUnitId: '100',
        numberLabel: 'S1E1',
        sortKey: 10001,
        title: 'Pilot',
        overview: 'Pilot overview',
        runtimeMinutes: 45,
        runtimeIsEstimate: false,
        isSpecial: false,
        isReleased: true,
        releaseDate: '2024-01-01',
      },
    ],
    ...overrides,
  };
}

describe('TMDB provider adapter and gated provider stubs', () => {
  it('blocks calls immediately when kill-switch is active', async () => {
    let fetchCalled = false;
    const fetchFn: FetchLike = async () => {
      fetchCalled = true;
      return new Response('{}', { status: 200 });
    };

    const provider = new TmdbProvider({
      bearerToken: 'secret-token',
      policy: DEFAULT_PROVIDER_POLICIES.tmdb,
      fetchFn,
    });

    const result = await provider.search({
      query: 'Dune',
      kind: 'movie',
      locale: 'tr',
      region: 'TR',
      page: 1,
      safeMode: true,
    });

    expect(fetchCalled).toBe(false);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.kind).toBe('providerDisabled');
    }
  });

  it('sends server-side Bearer auth, validates DTO via Zod, maps IMDb ID, filters policy fields, and stores zero raw payload', async () => {
    let capturedAuth: string | null = null;
    let capturedUrl = '';
    const fetchFn: FetchLike = async (input, init) => {
      capturedUrl = input;
      const headers = new Headers(init?.headers);
      capturedAuth = headers.get('Authorization');
      return new Response(
        JSON.stringify({
          id: 550,
          title: 'Fight Club',
          original_title: 'Fight Club',
          overview: 'Secret overview',
          poster_path: '/pB8BM7pdSp6B6Ih7QZ4DrQ3PmJK.jpg',
          backdrop_path: '/fCayJrkfRaCRCTh8GqN30f8oyQF.jpg',
          release_date: '1999-10-15',
          original_language: 'en',
          runtime: 139,
          status: 'Released',
          genres: [{ id: 18, name: 'Drama' }],
          vote_average: 8.43,
          vote_count: 29000,
          external_ids: { imdb_id: 'tt0137523' },
          unexpected_raw_blob: { shouldNeverPersist: true },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const restrictedPolicy = makeEnabledTmdbPolicy({
      fieldCapabilities: {
        core: 'index',
        titles: 'index',
        overview: 'disabled',
        artwork: 'disabled',
        ratings: 'index',
        units: 'index',
        external_ids: 'index',
      },
    });

    const provider = new TmdbProvider({
      bearerToken: 'tmdb-server-bearer',
      policy: restrictedPolicy,
      fetchFn,
    });

    const result = await provider.getDetails({
      externalId: '550',
      kind: 'movie',
      locale: 'en',
      region: 'US',
    });

    expect(capturedAuth).toBe('Bearer tmdb-server-bearer');
    expect(capturedUrl).toContain('/movie/550');
    expect(capturedUrl).toContain('append_to_response=external_ids');
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.runtimeMinutes).toBe(139);
      expect(result.data.isPrototype).toBe(false);
      expect(result.data.isManual).toBe(false);
      expect(result.data.externalIds).toEqual([
        { namespace: 'tmdb', value: '550' },
        { namespace: 'imdb', value: 'tt0137523' },
      ]);
      expect(result.data.overview).toEqual({});
      expect(result.data.posterUrl).toBeNull();
      expect(result.data.attribution).toBe(TMDB_ATTRIBUTION_TEXT);
      expect('unexpected_raw_blob' in result.data).toBe(false);
    }
  });

  it('passes with_genres on discover and uses /search/multi filtering movie and tv when kind is null', async () => {
    const capturedUrls: string[] = [];
    const fetchFn: FetchLike = async (input) => {
      capturedUrls.push(input);
      if (input.includes('/discover/movie')) {
        return new Response(
          JSON.stringify({
            page: 1,
            total_pages: 1,
            results: [{ id: 11, title: 'Star Wars', original_title: 'Star Wars', genre_ids: [28] }],
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          page: 1,
          total_pages: 1,
          results: [
            { media_type: 'person', id: 99, name: 'Director Person' },
            { media_type: 'movie', id: 550, title: 'Fight Club', original_title: 'Fight Club' },
            { media_type: 'tv', id: 1396, name: 'Breaking Bad', original_name: 'Breaking Bad' },
          ],
        }),
        { status: 200 },
      );
    };

    const provider = new TmdbProvider({
      bearerToken: 'token',
      policy: makeEnabledTmdbPolicy(),
      fetchFn,
    });

    const discoverRes = await provider.getDiscoverPage({
      kind: 'movie',
      sort: 'popular',
      genre: 'action',
      locale: 'en',
      region: 'US',
      page: 1,
      safeMode: true,
    });
    expect(discoverRes.ok).toBe(true);
    expect(capturedUrls[0]).toContain('/discover/movie');
    expect(capturedUrls[0]).toContain('with_genres=28');

    const multiRes = await provider.search({
      query: 'Fight',
      kind: null,
      locale: 'en',
      region: 'US',
      page: 1,
      safeMode: true,
    });
    expect(multiRes.ok).toBe(true);
    expect(capturedUrls[1]).toContain('/search/multi');
    if (multiRes.ok) {
      expect(multiRes.data.items).toHaveLength(2);
      expect(multiRes.data.items[0]?.kind).toBe('movie');
      expect(multiRes.data.items[1]?.kind).toBe('series');
    }
  });

  it('rejects malformed TMDB payloads with validation error', async () => {
    const fetchFn: FetchLike = async () =>
      new Response(JSON.stringify({ invalid: true }), { status: 200 });

    const provider = new TmdbProvider({
      bearerToken: 'token',
      policy: makeEnabledTmdbPolicy(),
      fetchFn,
    });

    const result = await provider.search({
      query: 'Matrix',
      kind: 'movie',
      locale: 'en',
      region: 'US',
      page: 1,
      safeMode: true,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.kind).toBe('validation');
    }
  });

  it('handles HTTP 429 and Retry-After and throttles subsequent requests via rate limiter', async () => {
    let nowMs = 1_700_000_000_000;
    const rateLimiter = new ProviderRateLimiter(
      { liveMaxRequests: 10, backgroundMaxRequests: 5, windowMs: 10000 },
      () => nowMs,
    );
    let callCount = 0;
    const fetchFn: FetchLike = async () => {
      callCount += 1;
      return new Response('Too Many Requests', {
        status: 429,
        headers: { 'Retry-After': '15' },
      });
    };

    const provider = new TmdbProvider({
      bearerToken: 'token',
      policy: makeEnabledTmdbPolicy(),
      fetchFn,
      rateLimiter,
      nowProvider: () => nowMs,
    });

    const first = await provider.search({
      query: 'Dune',
      kind: 'movie',
      locale: 'en',
      region: 'US',
      page: 1,
      safeMode: true,
    });
    expect(first.ok).toBe(false);
    if (!first.ok) {
      expect(first.error.kind).toBe('rateLimited');
      if (first.error.kind === 'rateLimited') {
        expect(first.error.retryAfterSeconds).toBe(15);
      }
    }

    const second = await provider.search({
      query: 'Dune',
      kind: 'movie',
      locale: 'en',
      region: 'US',
      page: 1,
      safeMode: true,
    });
    expect(callCount).toBe(1);
    expect(second.ok).toBe(false);
    if (!second.ok) {
      expect(second.error.kind).toBe('rateLimited');
    }

    expect(parseRetryAfterHeader('30', nowMs)).toBe(30);
    expect(parseRetryAfterHeader(new Date(nowMs + 45_000).toUTCString(), nowMs)).toBe(45);
    nowMs += 20_000;
    expect(rateLimiter.tryConsume('tmdb', 'live').allowed).toBe(true);
  });

  it('gates AniList, Kitsu, MAL, and MangaUpdates as disabled by default', async () => {
    const providers = [
      new AniListProvider(),
      new KitsuProvider(),
      new MalProvider(),
      new MangaUpdatesProvider(),
    ];

    for (const provider of providers) {
      const res = await provider.search({
        query: 'Solo Leveling',
        kind: 'manhwa',
        locale: 'en',
        region: 'US',
        page: 1,
        safeMode: true,
      });
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.error.kind).toBe('providerDisabled');
      }
    }

    const enabledAniList = new AniListProvider({
      ...DEFAULT_PROVIDER_POLICIES.anilist,
      killSwitch: false,
      defaultMode: 'live',
    });
    const enabledAniListRes = await enabledAniList.search({
      query: 'One Piece',
      kind: 'anime',
      locale: 'en',
      region: 'US',
      page: 1,
      safeMode: true,
    });
    expect(enabledAniListRes.ok).toBe(false);
    if (!enabledAniListRes.ok) {
      expect(enabledAniListRes.error.kind).toBe('unsupportedOperation');
    }

    const enabledMal = new MalProvider({
      ...DEFAULT_PROVIDER_POLICIES.mal,
      killSwitch: false,
      defaultMode: 'live',
    });
    const enabledMalRes = await enabledMal.search({
      query: 'One Piece',
      kind: 'manga',
      locale: 'en',
      region: 'US',
      page: 1,
      safeMode: true,
    });
    expect(enabledMalRes.ok).toBe(false);
    if (!enabledMalRes.ok) {
      expect(enabledMalRes.error.kind).toBe('unsupportedOperation');
    }
  });

  it('normalizes Kitsu anime, manga, manhwa, manhua search, details with categories and episodes, discover sorts/filters, safeMode, and 429', async () => {
    const kitsuPolicy: ProviderPolicy = {
      ...DEFAULT_PROVIDER_POLICIES.kitsu,
      policyVersion: 2,
      killSwitch: false,
      defaultMode: 'live',
      fieldCapabilities: {
        core: 'live',
        titles: 'live',
        overview: 'live',
        artwork: 'live',
        ratings: 'live',
        units: 'live',
        external_ids: 'live',
      },
      allowedKinds: ['anime', 'manga', 'manhwa', 'manhua'],
      noStore: true,
    };

    const capturedUrls: string[] = [];
    const kitsu = new KitsuProvider({
      policy: kitsuPolicy,
      nowProvider: () => Date.parse('2026-11-27T00:00:00.000Z'),
      fetchFn: async (url) => {
        capturedUrls.push(url);
        if (url.includes('/anime/42/episodes')) {
          return new Response(
            JSON.stringify({
              data: [
                {
                  id: 'ep-1',
                  type: 'episodes',
                  attributes: {
                    number: 1,
                    seasonNumber: 1,
                    canonicalTitle: 'Departure',
                    synopsis: 'First episode synopsis',
                    length: 24,
                    airdate: '2025-01-10',
                  },
                },
                {
                  id: 'ep-2',
                  type: 'episodes',
                  attributes: {
                    number: 2,
                    seasonNumber: 1,
                    titles: { en: 'Second Horizon' },
                    length: null,
                    airdate: '2027-01-10',
                  },
                },
              ],
            }),
            { status: 200, headers: { 'Cache-Control': 'no-store' } },
          );
        }
        if (url.includes('/anime/42')) {
          return new Response(
            JSON.stringify({
              data: {
                id: '42',
                type: 'anime',
                attributes: {
                  canonicalTitle: 'Clockwork Sky',
                  titles: { en: 'Clockwork Sky', ja_jp: '時計の空' },
                  synopsis: 'Airship adventures',
                  subtype: 'TV',
                  status: 'current',
                  startDate: '2025-01-10',
                  averageRating: '84.5',
                  userCount: 1500,
                  nsfw: false,
                  posterImage: { large: 'https://media.kitsu.app/anime/42/poster.jpg' },
                  coverImage: { large: 'https://media.kitsu.app/anime/42/cover.jpg' },
                  episodeCount: 12,
                  episodeLength: 23,
                },
                relationships: {
                  categories: { data: [{ id: 'cat-1', type: 'categories' }] },
                },
              },
              included: [
                { id: 'cat-1', type: 'categories', attributes: { title: 'Adventure' } },
                { id: 'cat-2', type: 'categories', attributes: { title: 'Unlinked Genre' } },
              ],
            }),
            { status: 200, headers: { 'Cache-Control': 'no-store' } },
          );
        }
        if (url.includes('/anime')) {
          return new Response(
            JSON.stringify({
              data: [
                {
                  id: '42',
                  type: 'anime',
                  attributes: {
                    canonicalTitle: 'Clockwork Sky',
                    titles: { en: 'Clockwork Sky', ja_jp: '時計の空' },
                    subtype: 'TV',
                    status: 'current',
                    startDate: '2025-01-10',
                    averageRating: '84.5',
                    userCount: 1500,
                    nsfw: false,
                    episodeCount: 12,
                    episodeLength: 23,
                  },
                },
                {
                  id: '43',
                  type: 'anime',
                  attributes: {
                    canonicalTitle: 'Restricted Show',
                    subtype: 'TV',
                    nsfw: true,
                  },
                },
              ],
              meta: { count: 2 },
            }),
            { status: 200, headers: { 'Cache-Control': 'no-store' } },
          );
        }
        if (url.includes('filter%5Bsubtype%5D=manhwa')) {
          return new Response(
            JSON.stringify({
              data: [
                {
                  id: '701',
                  type: 'manga',
                  attributes: {
                    canonicalTitle: 'Obsidian Peak',
                    titles: { en: 'Obsidian Peak', ko_kr: '흑요석' },
                    subtype: 'manhwa',
                    status: 'finished',
                    startDate: '2022-05-01',
                    averageRating: '81.0',
                    userCount: 900,
                    nsfw: false,
                    chapterCount: 110,
                    volumeCount: 10,
                  },
                },
              ],
              meta: { count: 1 },
            }),
            { status: 200, headers: { 'Cache-Control': 'no-store' } },
          );
        }
        if (url.includes('filter%5Bsubtype%5D=manhua')) {
          return new Response(
            JSON.stringify({
              data: [
                {
                  id: '801',
                  type: 'manga',
                  attributes: {
                    canonicalTitle: 'Cloud Sect',
                    titles: { en: 'Cloud Sect', zh_cn: '云宗' },
                    subtype: 'manhua',
                    status: 'current',
                    startDate: '2024-03-15',
                    averageRating: '78.2',
                    userCount: 640,
                    nsfw: false,
                    chapterCount: 85,
                    volumeCount: 8,
                  },
                },
              ],
              meta: { count: 1 },
            }),
            { status: 200, headers: { 'Cache-Control': 'no-store' } },
          );
        }
        return new Response(
          JSON.stringify({
            data: [
              {
                id: '501',
                type: 'manga',
                attributes: {
                  canonicalTitle: 'Ink Blade',
                  titles: { en: 'Ink Blade', ja_jp: '墨刃' },
                  subtype: 'manga',
                  status: 'finished',
                  startDate: '2020-02-01',
                  averageRating: '88.0',
                  userCount: 2200,
                  nsfw: false,
                  chapterCount: 64,
                  volumeCount: 7,
                },
              },
            ],
            meta: { count: 1 },
          }),
          { status: 200, headers: { 'Cache-Control': 'no-store' } },
        );
      },
    });

    const animeSearch = await kitsu.search({
      query: 'Clockwork',
      kind: 'anime',
      locale: 'en',
      region: 'US',
      page: 1,
      safeMode: true,
    });
    expect(animeSearch.ok).toBe(true);
    if (animeSearch.ok) {
      expect(animeSearch.data.items.map((item) => item.id)).toEqual(['kitsu:anime:42']);
      expect(animeSearch.data.items[0]?.trackingFormat).toBe('episode');
      expect(animeSearch.data.items[0]?.totalUnits).toBe(12);
      expect(animeSearch.data.items[0]?.sourceRating?.score).toBe(8.45);
    }

    const unsafeSearch = await kitsu.search({
      query: 'Clockwork',
      kind: 'anime',
      locale: 'en',
      region: 'US',
      page: 1,
      safeMode: false,
    });
    expect(unsafeSearch.ok).toBe(true);
    if (unsafeSearch.ok) {
      expect(unsafeSearch.data.items.map((item) => item.id)).toEqual([
        'kitsu:anime:42',
        'kitsu:anime:43',
      ]);
    }

    const mangaSearch = await kitsu.search({
      query: 'Ink',
      kind: 'manga',
      locale: 'en',
      region: 'US',
      page: 1,
      safeMode: true,
    });
    expect(mangaSearch.ok && mangaSearch.data.items[0]?.kind).toBe('manga');
    expect(capturedUrls.some((u) => u.includes('filter%5Bsubtype%5D=manga%2Coneshot%2Cdoujin%2Coel'))).toBe(true);

    const manhwaSearch = await kitsu.search({
      query: 'Obsidian',
      kind: 'manhwa',
      locale: 'en',
      region: 'US',
      page: 1,
      safeMode: true,
    });
    expect(manhwaSearch.ok && manhwaSearch.data.items[0]?.kind).toBe('manhwa');
    expect(manhwaSearch.ok && manhwaSearch.data.items[0]?.totalVolumes).toBe(10);

    const manhuaSearch = await kitsu.search({
      query: 'Cloud',
      kind: 'manhua',
      locale: 'en',
      region: 'US',
      page: 1,
      safeMode: true,
    });
    expect(manhuaSearch.ok && manhuaSearch.data.items[0]?.kind).toBe('manhua');
    expect(manhuaSearch.ok && manhuaSearch.data.items[0]?.totalUnits).toBe(85);

    const animeDetail = await kitsu.getDetails({
      externalId: '42',
      kind: 'anime',
      locale: 'en',
      region: 'US',
    });
    expect(animeDetail.ok).toBe(true);
    if (animeDetail.ok) {
      expect(animeDetail.data.genres).toEqual(['Adventure']);
      expect(animeDetail.data.units).toHaveLength(2);
      expect(animeDetail.data.units[0]?.numberLabel).toBe('E1');
      expect(animeDetail.data.units[0]?.isReleased).toBe(true);
      expect(animeDetail.data.units[1]?.runtimeMinutes).toBe(23);
      expect(animeDetail.data.units[1]?.runtimeIsEstimate).toBe(true);
      expect(animeDetail.data.units[1]?.isReleased).toBe(false);
    }

    const discoverTopRated = await kitsu.getDiscoverPage({
      kind: 'anime',
      sort: 'topRated',
      genre: 'Martial Arts',
      year: 2025,
      locale: 'en',
      region: 'US',
      page: 1,
      safeMode: true,
    });
    expect(discoverTopRated.ok).toBe(true);
    expect(
      capturedUrls.some(
        (u) =>
          u.includes('sort=-averageRating') &&
          u.includes('filter%5Bcategories%5D=martial+arts') &&
          u.includes('filter%5BseasonYear%5D=2025'),
      ),
    ).toBe(true);

    const discoverManhuaRelease = await kitsu.getDiscoverPage({
      kind: 'manhua',
      sort: 'releaseDate',
      year: 2024,
      locale: 'en',
      region: 'US',
      page: 1,
      safeMode: true,
    });
    expect(discoverManhuaRelease.ok && discoverManhuaRelease.data.items[0]?.kind).toBe('manhua');
    expect(
      capturedUrls.some(
        (u) =>
          u.includes('sort=-startDate') &&
          u.includes('filter%5Bsubtype%5D=manhua') &&
          u.includes('filter%5Byear%5D=2024'),
      ),
    ).toBe(true);

    const rateLimiter = new ProviderRateLimiter({
      liveMaxRequests: 5,
      backgroundMaxRequests: 5,
      windowMs: 1000,
    });
    const rateLimitedKitsu = new KitsuProvider({
      policy: kitsuPolicy,
      rateLimiter,
      nowProvider: () => 1_700_000_000_000,
      fetchFn: async () =>
        new Response('Rate limited', { status: 429, headers: { 'Retry-After': '17' } }),
    });
    const rateLimitedRes = await rateLimitedKitsu.search({
      query: 'Clockwork',
      kind: 'anime',
      locale: 'en',
      region: 'US',
      page: 1,
      safeMode: true,
    });
    expect(rateLimitedRes.ok).toBe(false);
    if (!rateLimitedRes.ok) {
      expect(rateLimitedRes.error).toEqual({
        kind: 'rateLimited',
        provider: 'kitsu',
        retryAfterSeconds: 17,
        retryable: true,
      });
    }
    expect(rateLimiter.tryConsume('kitsu', 'live').allowed).toBe(false);
  });

  it('normalizes verified MangaUpdates search hit titles, keeps chapter totals unknown, and validates details identity', async () => {
    const calls: { readonly url: string; readonly init: RequestInit | undefined }[] = [];
    const record = {
      series_id: 18965750918,
      title: 'The Superhuman Era',
      type: 'Manhwa',
      year: '2018',
      associated: [{ title: 'Era of Overman' }],
      completed: false,
      latest_chapter: 244,
      genres: [{ genre: 'Action' }],
    };
    const fetchFn: FetchLike = async (input, init) => {
      calls.push({ url: input, init });
      return new Response(JSON.stringify(calls.length === 1
        ? { total_hits: 1, page: 1, per_page: 20, results: [{ record, hit_title: 'Superhuman Era' }] }
        : record), { status: 200, headers: { 'Cache-Control': 'no-store' } });
    };
    const provider = new MangaUpdatesProvider({ policy: makeEnabledMangaUpdatesPolicy(), fetchFn });
    const search = await provider.search({ query: 'Superhuman era', kind: 'manhwa', locale: 'en', region: 'US', page: 1, safeMode: true });
    expect(search.ok).toBe(true);
    if (search.ok) {
      expect(search.data.items[0]?.aliases).toEqual(['Superhuman Era', 'Era of Overman']);
      expect(search.data.items[0]?.totalUnits).toBeNull();
      expect(search.data.items[0]?.expiresAt).toBeNull();
    }
    const requestBodyRaw: unknown = JSON.parse(String(calls[0]?.init?.body));
    const requestBody = z.object({ search: z.string(), page: z.number(), perpage: z.number(), type: z.array(z.string()), exclude_genre: z.array(z.string()) }).parse(requestBodyRaw);
    expect(calls[0]?.url).toContain('/series/search');
    expect(requestBody).toEqual({ search: 'Superhuman era', page: 1, perpage: 20, type: ['Manhwa'], exclude_genre: ['adult', 'hentai', 'smut', 'erotica', 'mature'] });
    const details = await provider.getDetails({ externalId: '18965750918', kind: 'manhwa', locale: 'en', region: 'US' });
    expect(details.ok).toBe(true);
    const wrongIdentity = await provider.getDetails({ externalId: '12', kind: 'manhwa', locale: 'en', region: 'US' });
    expect(wrongIdentity.ok).toBe(false);
  });

  it('normalizes the verified Mount Hua search hit without creating a title alias', async () => {
    const provider = new MangaUpdatesProvider({
      policy: makeEnabledMangaUpdatesPolicy(),
      fetchFn: async () => new Response(JSON.stringify({
        total_hits: 1,
        page: 1,
        per_page: 20,
        results: [{
          record: {
            series_id: 27507453126,
            title: 'Return of the Blossoming Blade',
            type: 'Manhwa',
            completed: false,
            genres: [{ genre: 'Action' }],
          },
          hit_title: 'Return of the Mount Hua Sect',
        }],
      }), { status: 200 }),
    });
    const result = await provider.search({
      query: 'the return of hua sect',
      kind: 'manhwa',
      locale: 'en',
      region: 'US',
      page: 1,
      safeMode: true,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.items[0]?.id).toBe('mangaupdates:manhwa:27507453126');
      expect(result.data.items[0]?.titles.original).toBe('Return of the Blossoming Blade');
      expect(result.data.items[0]?.aliases).toEqual(['Return of the Mount Hua Sect']);
    }
  });

  it('caps normalized MangaUpdates item expiry to a shorter upstream max-age', async () => {
    const policy: ProviderPolicy = {
      ...makeEnabledMangaUpdatesPolicy(),
      defaultMode: 'index',
      fieldCapabilities: {
        core: 'index', titles: 'index', overview: 'index', artwork: 'disabled', ratings: 'disabled', units: 'disabled', external_ids: 'index',
      },
      noStore: false,
      maxTtlSeconds: 3600,
    };
    const provider = new MangaUpdatesProvider({
      policy,
      nowProvider: () => 100_000,
      fetchFn: async () => new Response(JSON.stringify({
        total_hits: 1,
        page: 1,
        per_page: 20,
        results: [{ record: { series_id: 18965750918, title: 'The Superhuman Era', type: 'Manhwa', genres: [{ genre: 'Action' }] } }],
      }), { status: 200, headers: { 'Cache-Control': 'public, max-age=5' } }),
    });
    const result = await provider.search({ query: 'Superhuman era', kind: 'manhwa', locale: 'en', region: 'US', page: 1, safeMode: true });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.retention).toEqual({ cacheMaxAgeSeconds: 5, noStore: false });
      expect(result.data.items[0]?.expiresAt).toBe('1970-01-01T00:01:45.000Z');
    }
  });

  it('keeps max-age zero results visible without reusable item expiry', async () => {
    const policy: ProviderPolicy = {
      ...makeEnabledMangaUpdatesPolicy(),
      defaultMode: 'index',
      fieldCapabilities: {
        core: 'index', titles: 'index', overview: 'index', artwork: 'disabled', ratings: 'disabled', units: 'disabled', external_ids: 'index',
      },
      noStore: false,
      maxTtlSeconds: 3600,
    };
    const provider = new MangaUpdatesProvider({
      policy,
      nowProvider: () => 100_000,
      fetchFn: async () => new Response(JSON.stringify({
        total_hits: 1,
        page: 1,
        per_page: 20,
        results: [{ record: { series_id: 18965750918, title: 'The Superhuman Era', type: 'Manhwa', genres: [{ genre: 'Action' }] } }],
      }), { status: 200, headers: { 'Cache-Control': 'public, max-age=0' } }),
    });
    const result = await provider.search({ query: 'Superhuman era', kind: 'manhwa', locale: 'en', region: 'US', page: 1, safeMode: true });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.retention).toEqual({ cacheMaxAgeSeconds: 0, noStore: false });
      expect(result.data.items[0]?.id).toBe('mangaupdates:manhwa:18965750918');
      expect(result.data.items[0]?.expiresAt).not.toBe('1970-01-01T00:01:40.000Z');
    }
  });
});

describe('catalog-api handler and mobile contract parity', () => {
  it('routes manhwa search and canonical details to the enabled MangaUpdates adapter', async () => {
    const policy: ProviderPolicy = {
      ...makeEnabledMangaUpdatesPolicy(),
      defaultMode: 'index',
      fieldCapabilities: {
        core: 'index', titles: 'index', overview: 'index', artwork: 'disabled', ratings: 'disabled', units: 'disabled', external_ids: 'index',
      },
      noStore: false,
      maxTtlSeconds: 3600,
    };
    const record = {
      series_id: 18965750918,
      title: 'The Superhuman Era',
      type: 'Manhwa',
      associated: [{ title: 'Era of Overman' }],
      completed: false,
      genres: [{ genre: 'Action' }],
    };
    let upstreamCalls = 0;
    let indexWrites = 0;
    const provider = new MangaUpdatesProvider({
      policy,
      fetchFn: async (input) => {
        upstreamCalls += 1;
        const payload: unknown = input.endsWith('/series/search')
          ? { total_hits: 1, page: 1, per_page: 20, results: [{ record, hit_title: 'Superhuman Era' }] }
          : record;
        return new Response(JSON.stringify(payload), { status: 200, headers: { 'Cache-Control': 'no-store' } });
      },
    });
    const indexRepository: CatalogIndexRepository = {
      async getHomeShelves() { return { featured: [], shelves: [], failedShelfIds: [], snapshotVersion: 'empty', partial: false }; },
      async discover() { return { items: [], totalCount: 0, snapshotVersion: 'empty' }; },
      async search() { return { items: [], totalCount: 0, snapshotVersion: 'empty' }; },
      async getMediaById() { return null; },
      async upsertLiveItems() { indexWrites += 1; },
    };
    const deps = {
      indexRepository,
      liveProviders: [provider],
      policies: { mangaupdates: policy },
      cache: new CatalogCacheStore<unknown>(),
      singleFlight: new SingleFlightGroup<Response>(),
    };
    const searchResponse = await handleCatalogRequest(
      new Request('https://api.mangux.app/v1/search?q=Superhuman%20era&kind=manhwa'),
      deps,
    );
    expect(searchResponse.status).toBe(200);
    const searchPage = catalogPageResponseSchema.parse(await searchResponse.json());
    expect(searchPage.items[0]?.id).toBe('mangaupdates:manhwa:18965750918');
    expect(searchPage.items[0]?.aliases).toContain('Superhuman Era');
    expect(searchResponse.headers.get('Cache-Control')).toContain('no-store');
    expect(indexWrites).toBe(0);
    const repeatedSearchResponse = await handleCatalogRequest(
      new Request('https://api.mangux.app/v1/search?q=Superhuman%20era&kind=manhwa'),
      deps,
    );
    expect(repeatedSearchResponse.status).toBe(200);
    const repeatedPage = catalogPageResponseSchema.parse(await repeatedSearchResponse.json());
    expect(repeatedPage.items[0]?.id).toBe('mangaupdates:manhwa:18965750918');
    expect(repeatedSearchResponse.headers.get('Cache-Control')).toContain('no-store');
    expect(upstreamCalls).toBe(2);
    const detailResponse = await handleCatalogRequest(
      new Request('https://api.mangux.app/v1/media/mangaupdates%3Amanhwa%3A18965750918'),
      deps,
    );
    expect(detailResponse.status).toBe(200);
    const mediaDetail = mediaDetailResponseSchema.parse(await detailResponse.json());
    expect(mediaDetail.item.kind).toBe('manhwa');
    expect(mediaDetail.item.titles.original).toBe('The Superhuman Era');
    expect(detailResponse.headers.get('Cache-Control')).toBe('no-store');
    expect(indexWrites).toBe(0);
    expect(upstreamCalls).toBe(3);
  });

  it('validates /v1/home, /v1/discover, /v1/search, /v1/media/:id with mobile Zod schemas, mount prefixes, and legacy params', async () => {
    const items = [makeSampleMediaItem('m1'), makeSampleMediaItem('m2'), makeSampleMediaItem('m3')];
    const detail = makeSampleMediaDetail('m1');

    const repo: CatalogIndexRepository = {
      async getHomeShelves() {
        return {
          featured: [items[0] ?? makeSampleMediaItem('m1')],
          shelves: [
            {
              id: 'tmdb:movie:popular',
              titleKey: 'catalog.shelves.movies',
              category: 'movie',
              sort: 'popular',
              provider: 'tmdb',
              timeWindow: 'week',
              items,
              partial: false,
            },
          ],
          failedShelfIds: [],
          snapshotVersion: 'snap-home-1',
          partial: false,
        };
      },
      async discover({ offset, limit }) {
        return {
          items: items.slice(offset, offset + limit),
          totalCount: items.length,
          snapshotVersion: 'snap-disc-1',
        };
      },
      async search({ offset, limit }) {
        return {
          items: items.slice(offset, offset + limit),
          totalCount: items.length,
          snapshotVersion: 'snap-search-1',
        };
      },
      async getMediaById() {
        return detail;
      },
    };

    const policies = { tmdb: makeEnabledTmdbPolicy() };
    const cache = new CatalogCacheStore<unknown>();
    const singleFlight = new SingleFlightGroup<Response>();

    const homeRes = await handleCatalogRequest(
      new Request(
        'https://api.mangux.app/functions/v1/catalog-api/v1/home?contentLanguage=original&region=TR',
      ),
      { indexRepository: repo, policies, cache, singleFlight },
    );
    expect(homeRes.status).toBe(200);
    const parsedHome = homeShelvesResponseSchema.safeParse(await homeRes.json());
    expect(parsedHome.success).toBe(true);

    const discoverRes = await handleCatalogRequest(
      new Request(
        'https://api.mangux.app/catalog-api/v1/discover?category=all&contentLanguage=tr&pageSize=2&region=TR',
      ),
      { indexRepository: repo, policies, cache, singleFlight },
    );
    expect(discoverRes.status).toBe(200);
    const parsedDiscover = catalogPageResponseSchema.safeParse(await discoverRes.json());
    expect(parsedDiscover.success).toBe(true);

    const searchRes = await handleCatalogRequest(
      new Request(
        'https://api.mangux.app/v1/search?q=Movie&category=movie&contentLanguage=en&pageSize=2&region=US',
      ),
      { indexRepository: repo, policies, cache, singleFlight },
    );
    expect(searchRes.status).toBe(200);
    const parsedSearch = catalogPageResponseSchema.safeParse(await searchRes.json());
    expect(parsedSearch.success).toBe(true);

    const detailRes = await handleCatalogRequest(
      new Request('https://api.mangux.app/v1/media/m1?contentLanguage=tr&region=TR'),
      { indexRepository: repo, policies, cache, singleFlight },
    );
    expect(detailRes.status).toBe(200);
    expect(detailRes.headers.get('Access-Control-Allow-Origin')).toBe('*');
    const parsedDetail = mediaDetailResponseSchema.safeParse(await detailRes.json());
    expect(parsedDetail.success).toBe(true);

    const preflightRes = await handleCatalogRequest(
      new Request('https://api.mangux.app/v1/home', { method: 'OPTIONS' }),
      { indexRepository: repo, policies, cache, singleFlight },
    );
    expect(preflightRes.status).toBe(204);
    expect(preflightRes.headers.get('Access-Control-Allow-Origin')).toBe('*');

    const capsRes = await handleCatalogRequest(
      new Request('https://api.mangux.app/v1/capabilities'),
      { indexRepository: repo, policies, cache, singleFlight },
    );
    expect(capsRes.status).toBe(200);
    expect(capsRes.headers.get('Access-Control-Allow-Origin')).toBe('*');
    const capsBody: unknown = await capsRes.json();
    expect(capsBody).toEqual({
      providers: {
        tmdb: 'index',
        anilist: 'disabled',
        kitsu: 'disabled',
        mal: 'disabled',
        mangaupdates: 'disabled',
      },
      operations: [{
        provider: 'tmdb',
        searchKinds: ['movie', 'series'],
        discoveryKinds: ['movie', 'series'],
        detailKinds: ['movie', 'series'],
      }],
    });
  });

  it('serves live TMDB fallback on /v1/home, /v1/discover, and /v1/media/:id when index is empty', async () => {
    const emptyRepo: CatalogIndexRepository = {
      async getHomeShelves() {
        return { featured: [], shelves: [], snapshotVersion: 'v0', partial: false };
      },
      async discover() {
        return { items: [], totalCount: 0, snapshotVersion: 'v0' };
      },
      async search() {
        return { items: [], totalCount: 0, snapshotVersion: 'v0' };
      },
      async getMediaById() {
        return null;
      },
    };

    const enabledPolicy = makeEnabledTmdbPolicy();
    const tmdb = new TmdbProvider({
      bearerToken: 'token',
      policy: enabledPolicy,
      fetchFn: async (input) => {
        if (input.includes('/trending/movie/week') || input.includes('/discover/movie')) {
          return new Response(
            JSON.stringify({
              page: 1,
              total_pages: 1,
              results: [
                {
                  id: 550,
                  title: 'Fight Club',
                  original_title: 'Fight Club',
                  overview: 'Movie overview',
                  poster_path: '/poster550.jpg',
                  release_date: '1999-10-15',
                  genre_ids: [18],
                  vote_average: 8.4,
                  vote_count: 29000,
                },
              ],
            }),
            { status: 200 },
          );
        }
        if (input.includes('/discover/tv')) {
          return new Response(
            JSON.stringify({
              page: 1,
              total_pages: 1,
              results: [
                {
                  id: 1396,
                  name: 'Breaking Bad',
                  original_name: 'Breaking Bad',
                  overview: 'Series overview',
                  poster_path: '/poster1396.jpg',
                  first_air_date: '2008-01-20',
                  genre_ids: [18],
                  vote_average: 8.9,
                  vote_count: 14000,
                },
              ],
            }),
            { status: 200 },
          );
        }
        if (input.includes('/movie/550')) {
          return new Response(
            JSON.stringify({
              id: 550,
              title: 'Fight Club',
              original_title: 'Fight Club',
              overview: 'Detailed overview',
              poster_path: '/poster550.jpg',
              release_date: '1999-10-15',
              runtime: 139,
              status: 'Released',
              genres: [{ id: 18, name: 'Drama' }],
              vote_average: 8.4,
              vote_count: 29000,
              external_ids: { imdb_id: 'tt0137523' },
            }),
            { status: 200 },
          );
        }
        return new Response('Not Found', { status: 404 });
      },
    });

    const policies = { tmdb: enabledPolicy };
    const cache = new CatalogCacheStore<unknown>();

    const homeRes = await handleCatalogRequest(
      new Request('https://api.mangux.app/v1/home?locale=tr&region=TR'),
      { indexRepository: emptyRepo, liveProviders: [tmdb], policies, cache },
    );
    expect(homeRes.status).toBe(200);
    const homeData = homeShelvesResponseSchema.parse(await homeRes.json());
    expect(homeData.freshness.source).toBe('live');
    expect(homeData.featured.length).toBeGreaterThan(0);
    expect(homeData.shelves.some((s) => s.id === 'trending')).toBe(true);
    expect(homeData.shelves.some((s) => s.category === 'movie')).toBe(true);
    expect(homeData.shelves.some((s) => s.category === 'series')).toBe(true);
    expect(homeData.shelves.some((s) => s.id === 'top-rated')).toBe(true);

    const discoverRes = await handleCatalogRequest(
      new Request('https://api.mangux.app/v1/discover?sort=popular&locale=tr&region=TR'),
      { indexRepository: emptyRepo, liveProviders: [tmdb], policies, cache },
    );
    expect(discoverRes.status).toBe(200);
    const discoverData = catalogPageResponseSchema.parse(await discoverRes.json());
    expect(discoverData.freshness.source).toBe('live');
    expect(discoverData.items.some((item) => item.kind === 'movie')).toBe(true);
    expect(discoverData.items.some((item) => item.kind === 'series')).toBe(true);

    const detailRes = await handleCatalogRequest(
      new Request('https://api.mangux.app/v1/media/tmdb%3Amovie%3A550?locale=tr&region=TR'),
      { indexRepository: emptyRepo, liveProviders: [tmdb], policies, cache },
    );
    expect(detailRes.status).toBe(200);
    const detailData = mediaDetailResponseSchema.parse(await detailRes.json());
    expect(detailData.freshness.source).toBe('live');
    expect(detailData.item.runtimeMinutes).toBe(139);
    expect(detailData.item.id).toBe('tmdb:movie:550');

    const badUpstreamTmdb = new TmdbProvider({
      bearerToken: 'token',
      policy: enabledPolicy,
      fetchFn: async () => new Response('Server Error', { status: 500 }),
    });
    const upstreamErrRes = await handleCatalogRequest(
      new Request('https://api.mangux.app/v1/media/tmdb%3Amovie%3A999?locale=tr&region=TR'),
      {
        indexRepository: emptyRepo,
        liveProviders: [badUpstreamTmdb],
        policies,
        cache: new CatalogCacheStore<unknown>(),
      },
    );
    expect(upstreamErrRes.status).toBe(502);
    const upstreamErrBody: unknown = await upstreamErrRes.json();
    expect(upstreamErrBody).toMatchObject({ code: 'upstream_detail_error' });

    const rateLimitedTmdb = new TmdbProvider({
      bearerToken: 'token',
      policy: enabledPolicy,
      fetchFn: async () =>
        new Response('Too Many Requests', { status: 429, headers: { 'Retry-After': '12' } }),
    });
    const rateLimitedRes = await handleCatalogRequest(
      new Request('https://api.mangux.app/v1/media/tmdb%3Amovie%3A999?locale=tr&region=TR'),
      {
        indexRepository: emptyRepo,
        liveProviders: [rateLimitedTmdb],
        policies,
        cache: new CatalogCacheStore<unknown>(),
      },
    );
    expect(rateLimitedRes.status).toBe(429);
    expect(rateLimitedRes.headers.get('Retry-After')).toBe('12');
    expect(rateLimitedRes.headers.get('Access-Control-Allow-Origin')).toBe('*');
  });

  it('hydrates sparse /v1/home index with live slices, preserves index shelves on partial failures, skips live calls when rich, and propagates noStore', async () => {
    const existingMovie1 = makeSampleMediaItem('tmdb:movie:550', {
      providerExternalId: '550',
      backdropUrl: null,
    });
    const existingMovie2 = makeSampleMediaItem('tmdb:movie:551', {
      providerExternalId: '551',
      backdropUrl: 'https://image.tmdb.org/t/p/w780/existing551.jpg',
    });

    const persistedBatches: CanonicalMediaItem[][] = [];
    const sparseRepo: CatalogIndexRepository = {
      async getHomeShelves() {
        return {
          featured: [existingMovie1],
          shelves: [
            {
              id: 'index:movie:popular',
              titleKey: 'catalog.shelves.movies',
              category: 'movie',
              sort: 'popular',
              provider: 'tmdb',
              timeWindow: null,
              items: [existingMovie1, existingMovie2],
              partial: false,
            },
          ],
          snapshotVersion: 'v-sparse-1',
          partial: false,
        };
      },
      async discover() {
        return { items: [], totalCount: 0, snapshotVersion: 'v-sparse-1' };
      },
      async search() {
        return { items: [], totalCount: 0, snapshotVersion: 'v-sparse-1' };
      },
      async getMediaById() {
        return null;
      },
      async upsertLiveItems(items) {
        persistedBatches.push([...items]);
      },
    };

    const enabledPolicy = makeEnabledTmdbPolicy();
    const liveTmdb = new TmdbProvider({
      bearerToken: 'token',
      policy: enabledPolicy,
      fetchFn: async (input) => {
        if (input.includes('/trending/movie/week')) {
          return new Response(
            JSON.stringify({
              page: 1,
              total_pages: 1,
              results: [
                {
                  id: 700,
                  title: 'Trending Movie',
                  original_title: 'Trending Movie',
                  backdrop_path: '/trend700.jpg',
                  poster_path: '/p700.jpg',
                },
              ],
            }),
            { status: 200 },
          );
        }
        if (input.includes('/discover/movie') && input.includes('vote_average.desc')) {
          return new Response(
            JSON.stringify({
              page: 1,
              total_pages: 1,
              results: [
                {
                  id: 800,
                  title: 'Top Rated Movie',
                  original_title: 'Top Rated Movie',
                  backdrop_path: '/top800.jpg',
                  poster_path: '/p800.jpg',
                },
              ],
            }),
            { status: 200 },
          );
        }
        if (input.includes('/discover/movie')) {
          return new Response(
            JSON.stringify({
              page: 1,
              total_pages: 1,
              results: [
                {
                  id: 550,
                  title: 'Duplicate Fight Club',
                  original_title: 'Duplicate Fight Club',
                  poster_path: '/p550.jpg',
                },
                {
                  id: 552,
                  title: 'Fresh Popular Movie',
                  original_title: 'Fresh Popular Movie',
                  backdrop_path: '/pop552.jpg',
                  poster_path: '/p552.jpg',
                },
              ],
            }),
            { status: 200 },
          );
        }
        if (input.includes('/discover/tv')) {
          return new Response(
            JSON.stringify({
              page: 1,
              total_pages: 1,
              results: [
                {
                  id: 1396,
                  name: 'Breaking Bad',
                  original_name: 'Breaking Bad',
                  backdrop_path: '/tv1396.jpg',
                  poster_path: '/p1396.jpg',
                },
              ],
            }),
            { status: 200 },
          );
        }
        return new Response('Not Found', { status: 404 });
      },
    });

    const hydratedRes = await handleCatalogRequest(
      new Request('https://api.mangux.app/v1/home?locale=en&region=US'),
      {
        indexRepository: sparseRepo,
        liveProviders: [liveTmdb],
        policies: { tmdb: enabledPolicy },
        cache: new CatalogCacheStore<unknown>(),
      },
    );
    expect(hydratedRes.status).toBe(200);
    const hydrated = homeShelvesResponseSchema.parse(await hydratedRes.json());
    expect(hydrated.freshness.source).toBe('live');
    expect(hydrated.shelves.map((shelf) => shelf.id)).toEqual([
      'trending',
      'index:movie:popular',
      'tmdb:series:popular',
      'top-rated',
    ]);
    const mergedMovieShelf = hydrated.shelves.find((shelf) => shelf.id === 'index:movie:popular');
    expect(mergedMovieShelf?.items.map((item) => item.id)).toEqual([
      'tmdb:movie:550',
      'tmdb:movie:551',
      'tmdb:movie:552',
    ]);
    expect(hydrated.featured).toHaveLength(5);
    expect(hydrated.featured[0]?.id).toBe('tmdb:movie:550');
    expect(hydrated.featured.slice(1).every((item) => item.backdropUrl !== null)).toBe(true);
    expect(persistedBatches.length).toBe(1);

    const partialFailTmdb = new TmdbProvider({
      bearerToken: 'token',
      policy: makeEnabledTmdbPolicy({ defaultMode: 'live', noStore: true, maxTtlSeconds: 0 }),
      fetchFn: async (input) => {
        if (input.includes('/discover/tv')) {
          return new Response('Upstream error', { status: 500 });
        }
        return new Response(
          JSON.stringify({
            page: 1,
            total_pages: 1,
            results: [{ id: 901, title: 'Live Only Film', original_title: 'Live Only Film' }],
          }),
          { status: 200 },
        );
      },
    });
    const noStoreCache = new CatalogCacheStore<unknown>();
    const partialRes = await handleCatalogRequest(
      new Request('https://api.mangux.app/v1/home?locale=en&region=US'),
      {
        indexRepository: sparseRepo,
        liveProviders: [partialFailTmdb],
        policies: {
          tmdb: makeEnabledTmdbPolicy({ defaultMode: 'live', noStore: true, maxTtlSeconds: 0 }),
        },
        cache: noStoreCache,
      },
    );
    expect(partialRes.status).toBe(200);
    expect(partialRes.headers.get('Cache-Control')).toBe('no-store');
    expect(noStoreCache.size()).toBe(0);
    const partialHome = homeShelvesResponseSchema.parse(await partialRes.json());
    expect(partialHome.partial).toBe(true);
    expect(partialHome.failedShelfIds).toContain('tmdb:series:popular');
    expect(partialHome.freshness.noStore).toBe(true);
    expect(partialHome.shelves.some((shelf) => shelf.id === 'index:movie:popular')).toBe(true);

    let liveFetchCount = 0;
    const countingTmdb = new TmdbProvider({
      bearerToken: 'token',
      policy: enabledPolicy,
      fetchFn: async () => {
        liveFetchCount += 1;
        return new Response(JSON.stringify({ page: 1, total_pages: 1, results: [] }), { status: 200 });
      },
    });
    const makeSix = (prefix: string, kind: 'movie' | 'series') =>
      Array.from({ length: 6 }, (_, index) =>
        makeSampleMediaItem(`${prefix}-${index + 1}`, {
          kind,
          trackingFormat: kind === 'movie' ? 'movie' : 'episode',
          providerExternalId: `${prefix}-${index + 1}`,
        }),
      );
    const richRepo: CatalogIndexRepository = {
      async getHomeShelves() {
        return {
          featured: makeSix('feat', 'movie').slice(0, 3),
          shelves: [
            {
              id: 'trending',
              titleKey: 'catalog.shelves.trending',
              category: null,
              sort: 'trending',
              provider: 'tmdb',
              timeWindow: 'week',
              items: makeSix('trend', 'movie'),
              partial: false,
            },
            {
              id: 'index:movie:popular',
              titleKey: 'catalog.shelves.movies',
              category: 'movie',
              sort: 'popular',
              provider: 'tmdb',
              timeWindow: null,
              items: makeSix('movie', 'movie'),
              partial: false,
            },
            {
              id: 'index:series:popular',
              titleKey: 'catalog.shelves.series',
              category: 'series',
              sort: 'popular',
              provider: 'tmdb',
              timeWindow: null,
              items: makeSix('series', 'series'),
              partial: false,
            },
            {
              id: 'top-rated',
              titleKey: 'catalog.shelves.topRated',
              category: null,
              sort: 'topRated',
              provider: 'tmdb',
              timeWindow: 'all',
              items: makeSix('top', 'movie'),
              partial: false,
            },
          ],
          snapshotVersion: 'v-rich-1',
          partial: false,
        };
      },
      async discover() {
        return { items: [], totalCount: 0, snapshotVersion: 'v-rich-1' };
      },
      async search() {
        return { items: [], totalCount: 0, snapshotVersion: 'v-rich-1' };
      },
      async getMediaById() {
        return null;
      },
    };
    const richRes = await handleCatalogRequest(
      new Request('https://api.mangux.app/v1/home?locale=en&region=US'),
      {
        indexRepository: richRepo,
        liveProviders: [countingTmdb],
        policies: { tmdb: enabledPolicy },
        cache: new CatalogCacheStore<unknown>(),
      },
    );
    expect(richRes.status).toBe(200);
    expect(liveFetchCount).toBe(0);
    const richHome = homeShelvesResponseSchema.parse(await richRes.json());
    expect(richHome.freshness.source).toBe('index');
  });

  it('returns 400 conflicting_query_params when canonical and legacy query params conflict', async () => {
    const repo: CatalogIndexRepository = {
      async getHomeShelves() {
        return { featured: [], shelves: [], snapshotVersion: 'v1', partial: false };
      },
      async discover() {
        return { items: [], totalCount: 0, snapshotVersion: 'v1' };
      },
      async search() {
        return { items: [], totalCount: 0, snapshotVersion: 'v1' };
      },
      async getMediaById() {
        return null;
      },
    };

    const localeConflict = await handleCatalogRequest(
      new Request('https://api.mangux.app/v1/home?locale=tr&contentLanguage=en'),
      { indexRepository: repo },
    );
    expect(localeConflict.status).toBe(400);
    const localeBody: unknown = await localeConflict.json();
    expect(localeBody).toMatchObject({ code: 'conflicting_query_params', field: 'locale' });

    const kindConflict = await handleCatalogRequest(
      new Request('https://api.mangux.app/v1/discover?kind=movie&category=all'),
      { indexRepository: repo },
    );
    expect(kindConflict.status).toBe(400);
    const kindBody: unknown = await kindConflict.json();
    expect(kindBody).toMatchObject({ code: 'conflicting_query_params', field: 'kind' });

    const limitConflict = await handleCatalogRequest(
      new Request('https://api.mangux.app/v1/discover?limit=10&pageSize=20'),
      { indexRepository: repo },
    );
    expect(limitConflict.status).toBe(400);
    const limitBody: unknown = await limitConflict.json();
    expect(limitBody).toMatchObject({ code: 'conflicting_query_params', field: 'limit' });
  });

  it('enforces LRU eviction, remaining TTL, per-provider media policyVersion, runtime filtering, and single-flight', async () => {
    let nowMs = 1_700_000_000_000;
    const cache = new CatalogCacheStore<unknown>(() => nowMs, 2);
    cache.set('k1', { a: 1 }, { provider: 'tmdb', policyVersion: 1, ttlSeconds: 60, noStore: false });
    cache.set('k2', { a: 2 }, { provider: 'tmdb', policyVersion: 1, ttlSeconds: 60, noStore: false });
    expect(cache.get('k1').hit).toBe(true);
    cache.set('k3', { a: 3 }, { provider: 'tmdb', policyVersion: 1, ttlSeconds: 60, noStore: false });
    expect(cache.size()).toBe(2);
    expect(cache.get('k2').hit).toBe(false);
    expect(cache.get('k1').hit).toBe(true);

    let detailCalls = 0;
    const tmdbDetail = makeSampleMediaDetail('m-tmdb', { policyVersion: 2 });
    const expiredItem = makeSampleMediaItem('m-exp', {
      expiresAt: '2020-01-01T00:00:00.000Z',
    });
    const staleItem = makeSampleMediaItem('m-stale', { policyVersion: 1 });
    const activeItem = makeSampleMediaItem('m-ok', { policyVersion: 2 });

    const repo: CatalogIndexRepository = {
      async getHomeShelves() {
        return {
          featured: [expiredItem, staleItem, activeItem],
          shelves: [],
          snapshotVersion: 'v1',
          partial: false,
        };
      },
      async discover() {
        return {
          items: [expiredItem, staleItem, activeItem],
          totalCount: 3,
          snapshotVersion: 'v1',
        };
      },
      async search() {
        return { items: [], totalCount: 0, snapshotVersion: 'v1' };
      },
      async getMediaById({ id }) {
        detailCalls += 1;
        await new Promise((resolve) => setTimeout(resolve, 15));
        if (id === 'tombstoned-1') {
          return makeSampleMediaDetail('tombstoned-1', { isTombstoned: true });
        }
        return tmdbDetail;
      },
    };

    const policies: Partial<Record<'tmdb' | 'anilist', ProviderPolicy>> = {
      tmdb: makeEnabledTmdbPolicy({ policyVersion: 2, maxTtlSeconds: 600 }),
      anilist: { ...DEFAULT_PROVIDER_POLICIES.anilist, policyVersion: 10 },
    };
    const apiCache = new CatalogCacheStore<unknown>(() => nowMs, 500);
    const singleFlight = new SingleFlightGroup<Response>();

    const [concurrent1, concurrent2] = await Promise.all([
      handleCatalogRequest(new Request('https://api.mangux.app/v1/media/m-tmdb?locale=en&region=US'), {
        indexRepository: repo,
        policies,
        cache: apiCache,
        singleFlight,
        nowProvider: () => nowMs,
      }),
      handleCatalogRequest(new Request('https://api.mangux.app/v1/media/m-tmdb?locale=en&region=US'), {
        indexRepository: repo,
        policies,
        cache: apiCache,
        singleFlight,
        nowProvider: () => nowMs,
      }),
    ]);
    expect(detailCalls).toBe(1);
    expect(concurrent1.status).toBe(200);
    expect(concurrent2.status).toBe(200);
    expect(concurrent1.headers.get('Cache-Control')).toBe('public, max-age=600');

    nowMs += 150_000;
    const cachedDetailRes = await handleCatalogRequest(
      new Request('https://api.mangux.app/v1/media/m-tmdb?locale=en&region=US'),
      {
        indexRepository: repo,
        policies,
        cache: apiCache,
        singleFlight,
        nowProvider: () => nowMs,
      },
    );
    expect(detailCalls).toBe(1);
    expect(cachedDetailRes.headers.get('Cache-Control')).toBe('public, max-age=450');
    const cachedDetailBody = mediaDetailResponseSchema.parse(await cachedDetailRes.json());
    expect(cachedDetailBody.freshness.source).toBe('cache');

    const tombRes = await handleCatalogRequest(
      new Request('https://api.mangux.app/v1/media/tombstoned-1?locale=en&region=US'),
      { indexRepository: repo, policies, cache: apiCache, nowProvider: () => nowMs },
    );
    expect(tombRes.status).toBe(200);
    expect(tombRes.headers.get('Cache-Control')).toBe('no-store');
    const tombBody = mediaDetailResponseSchema.parse(await tombRes.json());
    expect(tombBody.item.isTombstoned).toBe(true);
    expect(tombBody.item.posterUrl).toBeNull();
    expect(tombBody.item.overview).toEqual({});
    expect(tombBody.item.sourceRating).toBeNull();
    expect(tombBody.item.units).toEqual([]);
    expect(tombBody.item.seasons).toEqual([]);

    const filteredDiscoverRes = await handleCatalogRequest(
      new Request('https://api.mangux.app/v1/discover?sort=popular&locale=en&region=US'),
      { indexRepository: repo, policies, cache: apiCache, nowProvider: () => nowMs },
    );
    const filteredDiscover = catalogPageResponseSchema.parse(await filteredDiscoverRes.json());
    expect(filteredDiscover.items.map((item) => item.id)).toEqual(['m-ok']);
  });

  it('enforces opaque cursor binding, snapshot validation, and cache hits', async () => {
    let discoverCalls = 0;
    let currentSnapshot = 'snap-1';
    const items = [makeSampleMediaItem('m1'), makeSampleMediaItem('m2'), makeSampleMediaItem('m3')];

    const repo: CatalogIndexRepository = {
      async getHomeShelves() {
        return { featured: items, shelves: [], snapshotVersion: currentSnapshot, partial: false };
      },
      async discover({ offset, limit }) {
        discoverCalls += 1;
        return {
          items: items.slice(offset, offset + limit),
          totalCount: items.length,
          snapshotVersion: currentSnapshot,
        };
      },
      async search() {
        return { items: [], totalCount: 0, snapshotVersion: currentSnapshot };
      },
      async getMediaById() {
        return null;
      },
    };

    const cache = new CatalogCacheStore<unknown>();
    const policies = { tmdb: makeEnabledTmdbPolicy() };

    const page1Res = await handleCatalogRequest(
      new Request('https://api.mangux.app/v1/discover?kind=movie&sort=popular&limit=2&locale=tr&region=TR'),
      { indexRepository: repo, cache, policies },
    );
    expect(page1Res.status).toBe(200);
    const parsedPage1 = catalogPageResponseSchema.parse(await page1Res.json());
    expect(parsedPage1.items).toHaveLength(2);
    expect(parsedPage1.nextCursor).not.toBeNull();

    const cachedPage1 = await handleCatalogRequest(
      new Request('https://api.mangux.app/v1/discover?kind=movie&sort=popular&limit=2&locale=tr&region=TR'),
      { indexRepository: repo, cache, policies },
    );
    expect(cachedPage1.status).toBe(200);
    expect(discoverCalls).toBe(1);

    const mismatchedFilterRes = await handleCatalogRequest(
      new Request(
        `https://api.mangux.app/v1/discover?kind=series&sort=popular&limit=2&locale=tr&region=TR&cursor=${encodeURIComponent(parsedPage1.nextCursor ?? '')}`,
      ),
      { indexRepository: repo, cache, policies },
    );
    expect(mismatchedFilterRes.status).toBe(400);

    currentSnapshot = 'snap-2';
    const staleSnapshotRes = await handleCatalogRequest(
      new Request(
        `https://api.mangux.app/v1/discover?kind=movie&sort=popular&limit=2&locale=tr&region=TR&cursor=${encodeURIComponent(parsedPage1.nextCursor ?? '')}`,
      ),
      { indexRepository: repo, cache, policies },
    );
    expect(staleSnapshotRes.status).toBe(409);
    const staleBody: unknown = await staleSnapshotRes.json();
    expect(staleBody).toMatchObject({ code: 'stale_cursor_snapshot' });
  });

  it('performs single-provider live search fallback, enforces no-store policy, and degrades to partial on 429 or thrown error', async () => {
    const localItem = makeSampleMediaItem('local-1', { provider: 'prototype' });
    const cache = new CatalogCacheStore<unknown>();

    const repo: CatalogIndexRepository = {
      async getHomeShelves() {
        return { featured: [], shelves: [], snapshotVersion: 'v1', partial: false };
      },
      async discover() {
        return { items: [], totalCount: 0, snapshotVersion: 'v1' };
      },
      async search() {
        return { items: [localItem], totalCount: 1, snapshotVersion: 'v1' };
      },
      async getMediaById() {
        return null;
      },
    };

    const liveOnlyPolicy = makeEnabledTmdbPolicy({
      defaultMode: 'live',
      noStore: true,
      maxTtlSeconds: 0,
    });

    const liveTmdb = new TmdbProvider({
      bearerToken: 'token',
      policy: liveOnlyPolicy,
      fetchFn: async () =>
        new Response(
          JSON.stringify({
            page: 1,
            total_pages: 1,
            results: [{ id: 999, title: 'Live Movie', original_title: 'Live Movie' }],
          }),
          { status: 200 },
        ),
    });

    const liveRes = await handleCatalogRequest(
      new Request('https://api.mangux.app/v1/search?q=Live&kind=movie&locale=en&region=US'),
      {
        indexRepository: repo,
        liveProviders: [liveTmdb],
        policies: { tmdb: liveOnlyPolicy },
        cache,
      },
    );

    expect(liveRes.status).toBe(200);
    expect(liveRes.headers.get('Cache-Control')).toBe('no-store');
    expect(cache.size()).toBe(0);
    const liveData = catalogPageResponseSchema.parse(await liveRes.json());
    expect(liveData.freshness.source).toBe('live');
    expect(liveData.freshness.noStore).toBe(true);
    expect(liveData.items).toHaveLength(2);

    const rateLimitedTmdb = new TmdbProvider({
      bearerToken: 'token',
      policy: makeEnabledTmdbPolicy(),
      fetchFn: async () => new Response('Rate limited', { status: 429, headers: { 'Retry-After': '10' } }),
    });

    const partialRes = await handleCatalogRequest(
      new Request('https://api.mangux.app/v1/search?q=Fallback&kind=movie&locale=en&region=US'),
      {
        indexRepository: repo,
        liveProviders: [rateLimitedTmdb],
        policies: { tmdb: makeEnabledTmdbPolicy() },
        cache,
      },
    );

    expect(partialRes.status).toBe(200);
    const partialData = catalogPageResponseSchema.parse(await partialRes.json());
    expect(partialData.partial).toBe(true);
    expect(partialData.failedProviders).toEqual(['tmdb']);
    expect(partialData.items).toHaveLength(1);

    const throwingProvider: TmdbProvider = new TmdbProvider({
      bearerToken: 'token',
      policy: makeEnabledTmdbPolicy(),
    });
    throwingProvider.search = async () => {
      throw new Error('UNEXPECTED_LIVE_BOOM');
    };

    const thrownRes = await handleCatalogRequest(
      new Request('https://api.mangux.app/v1/search?q=Boom&kind=movie&locale=en&region=US'),
      {
        indexRepository: repo,
        liveProviders: [throwingProvider],
        policies: { tmdb: makeEnabledTmdbPolicy() },
        cache,
      },
    );
    expect(thrownRes.status).toBe(200);
    const thrownData = catalogPageResponseSchema.parse(await thrownRes.json());
    expect(thrownData.partial).toBe(true);
    expect(thrownData.failedProviders).toEqual(['tmdb']);
  });

  it('returns 503 service_misconfigured in staging/production when Supabase env is missing and queries RPCs when configured', async () => {
    const misconfiguredHandler = createCatalogApiFetchHandler(undefined, (key) => {
      if (key === 'MANGUX_ENV') {
        return 'production';
      }
      return undefined;
    });
    const res503 = await misconfiguredHandler(new Request('https://api.mangux.app/v1/home'));
    expect(res503.status).toBe(503);
    const body503: unknown = await res503.json();
    expect(body503).toMatchObject({ code: 'service_misconfigured' });

    const rpcCalls: string[] = [];
    const client = new SupabaseRestClient({
      supabaseUrl: 'https://example.supabase.co',
      serviceRoleKey: 'service-key',
      fetchFn: async (input) => {
        rpcCalls.push(input);
        if (input.includes('/rest/v1/rpc/get_catalog_media_detail')) {
          return new Response('null', { status: 200 });
        }
        if (input.includes('/rest/v1/media')) {
          return new Response(
            JSON.stringify([
              {
                id: '11111111-1111-4111-8111-111111111111',
                kind: 'movie',
                tracking_format: 'movie',
                original_title: 'Tombstoned Film',
                titles: { original: 'Tombstoned Film' },
                release_year: 2020,
                release_status: 'completed',
                origin_country: 'US',
                original_language: 'en',
                total_units: 1,
                total_volumes: null,
                runtime_minutes: 90,
                average_unit_runtime_minutes: null,
                provider: 'tmdb',
                policy_version: 1,
                is_tombstoned: true,
              },
            ]),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({ items: [], totalCount: 0, snapshotVersion: 'v1', partial: false }),
          { status: 200 },
        );
      },
    });
    const pgRepo = new PostgresCatalogIndexRepository(client);
    const tombDetail = await pgRepo.getMediaById({
      id: '11111111-1111-4111-8111-111111111111',
      locale: 'en',
      region: 'US',
      safeMode: true,
    });
    expect(tombDetail).not.toBeNull();
    expect(tombDetail?.isTombstoned).toBe(true);
    expect(rpcCalls.some((url) => url.includes('get_catalog_media_detail'))).toBe(true);

    let capturedUpsertBody: string | null = null;
    const upsertClient = new SupabaseRestClient({
      supabaseUrl: 'https://example.supabase.co',
      serviceRoleKey: 'service-key',
      fetchFn: async (input, init) => {
        if (input.includes('/rest/v1/rpc/commit_catalog_discover_batch')) {
          capturedUpsertBody = typeof init?.body === 'string' ? init.body : null;
        }
        return new Response(JSON.stringify({ upsertedCount: 1 }), { status: 200 });
      },
    });
    const upsertPgRepo = new PostgresCatalogIndexRepository(upsertClient);
    await upsertPgRepo.upsertLiveItems([makeSampleMediaItem('tmdb:movie:550')]);
    expect(capturedUpsertBody).not.toBeNull();
    const parsedUpsert = z
      .object({
        p_items: z.array(z.object({ contentHash: z.string().regex(/^[0-9a-f]{8,}$/) })).min(1),
      })
      .parse(JSON.parse(capturedUpsertBody ?? '{}'));
    expect(parsedUpsert.p_items[0]?.contentHash.length).toBeGreaterThanOrEqual(8);

    const capturedHomeRpcs: Array<{ p_kind: string | null; p_sort: string }> = [];
    const pgHomeClient = new SupabaseRestClient({
      supabaseUrl: 'https://example.supabase.co',
      serviceRoleKey: 'service-key',
      fetchFn: async (input, init) => {
        if (input.includes('/rest/v1/discovery_shelves')) {
          return new Response('[]', { status: 200 });
        }
        if (input.includes('/rest/v1/rpc/get_discovery_shelf_page')) {
          const parsedBody = z
            .object({
              p_kind: z.string().nullable(),
              p_sort: z.string(),
              p_limit: z.number(),
            })
            .parse(JSON.parse(typeof init?.body === 'string' ? init.body : '{}'));
          if (parsedBody.p_limit === 12) {
            capturedHomeRpcs.push({ p_kind: parsedBody.p_kind, p_sort: parsedBody.p_sort });
          }
          if (
            (parsedBody.p_kind === null && parsedBody.p_sort === 'trending') ||
            (parsedBody.p_kind === null && parsedBody.p_sort === 'topRated') ||
            (parsedBody.p_kind === 'movie' && parsedBody.p_sort === 'popular')
          ) {
            return new Response(
              JSON.stringify({
                items: [makeSampleMediaItem(`pg-${parsedBody.p_kind ?? 'all'}-${parsedBody.p_sort}`)],
                totalCount: 1,
                snapshotVersion: 'v2',
                partial: false,
              }),
              { status: 200 },
            );
          }
          return new Response(
            JSON.stringify({ items: [], totalCount: 0, snapshotVersion: 'v2', partial: false }),
            { status: 200 },
          );
        }
        return new Response('[]', { status: 200 });
      },
    });
    const pgHomeRepo = new PostgresCatalogIndexRepository(pgHomeClient);
    const pgHome = await pgHomeRepo.getHomeShelves({
      locale: 'en',
      region: 'US',
      safeMode: true,
    });
    expect(capturedHomeRpcs).toEqual([
      { p_kind: null, p_sort: 'trending' },
      { p_kind: null, p_sort: 'topRated' },
      { p_kind: 'movie', p_sort: 'popular' },
      { p_kind: 'series', p_sort: 'popular' },
      { p_kind: 'anime', p_sort: 'popular' },
      { p_kind: 'manga', p_sort: 'popular' },
      { p_kind: 'manhwa', p_sort: 'popular' },
      { p_kind: 'manhua', p_sort: 'popular' },
    ]);
    expect(pgHome.shelves.map((shelf) => shelf.id)).toEqual([
      'trending',
      'top-rated',
      'index:movie:popular',
    ]);
    expect(pgHome.snapshotVersion).toBe('v2');
    expect(pgHome.partial).toBe(false);
  });
});

describe('catalog-worker execution, retries, DLQ, policy purge, and auth', () => {
  it('computes canonical content hash ignoring volatile timestamps and key order', async () => {
    const hashA = await computeCanonicalContentHash({
      b: 2,
      a: 1,
      expiresAt: '2026-01-01T00:00:00Z',
      fetchedAt: '2026-01-01T00:00:00Z',
      lastCheckedAt: '2026-01-01T00:00:00Z',
      nested: { y: true, x: false, expiresAt: 'old' },
    });
    const hashB = await computeCanonicalContentHash({
      nested: { x: false, y: true, lastCheckedAt: 'new' },
      a: 1,
      b: 2,
      expiresAt: '2026-02-02T00:00:00Z',
    });
    expect(hashA).toBe(hashB);
  });

  it('skips unchanged items via content hash while preserving full shelf order and advancing checkpoint atomically', async () => {
    const policy = makeEnabledTmdbPolicy();
    const fetchFn: FetchLike = async () =>
      new Response(
        JSON.stringify({
          page: 1,
          total_pages: 1,
          results: [
            { id: 101, title: 'Alpha', original_title: 'Alpha' },
            { id: 102, title: 'Beta', original_title: 'Beta' },
          ],
        }),
        { status: 200 },
      );

    const nowMs = 1_700_000_000_000;
    const tmdb = new TmdbProvider({
      bearerToken: 'token',
      policy,
      fetchFn,
      nowProvider: () => nowMs,
    });

    const preview = await tmdb.getDiscoverPage({
      kind: 'movie',
      sort: 'popular',
      locale: 'en',
      region: 'US',
      page: 1,
      safeMode: true,
    });
    expect(preview.ok).toBe(true);
    const firstItemHash = preview.ok && preview.data.items[0] !== undefined
      ? await computeCanonicalContentHash(preview.data.items[0])
      : '';

    const committedCheckpoints: ProviderCheckpointRecord[] = [];
    const capturedShelfMediaIds: string[][] = [];
    const store: CatalogWorkerStore = {
      async getCheckpoint() {
        return null;
      },
      async getExistingContentHashes() {
        return { '101': firstItemHash };
      },
      async commitDiscoverBatchWithCheckpoint({ items, shelfMediaIds, checkpoint }) {
        committedCheckpoints.push(checkpoint);
        if (shelfMediaIds !== undefined) {
          capturedShelfMediaIds.push([...shelfMediaIds]);
        }
        return { upsertedCount: items.length };
      },
      async commitDetailBatchWithCheckpoint({ details }) {
        return { upsertedCount: details.length };
      },
      async enqueueDeadLetter() {
        return;
      },
      async purgeProviderContent(provider, minPolicyVersion) {
        return {
          provider,
          minPolicyVersion,
          tombstonedMediaCount: 3,
          removedShelfCount: 2,
          removedSearchCount: 3,
          removedHighlightCount: 1,
        };
      },
    };

    const result = await runCatalogWorkerJob(
      {
        jobKey: 'tmdb:discover:movie:popular:1',
        operation: 'discover_slice',
        provider: 'tmdb',
        kind: 'movie',
        sort: 'popular',
        locale: 'en',
        region: 'US',
        page: 1,
        safeMode: true,
        attempt: 1,
        maxAttempts: 5,
      },
      { providers: { tmdb }, store, nowProvider: () => nowMs },
    );

    expect(result.status).toBe('completed');
    if (result.status === 'completed') {
      expect(result.upsertedCount).toBe(1);
      expect(result.skippedUnchangedCount).toBe(1);
    }
    expect(committedCheckpoints).toHaveLength(1);
    expect(capturedShelfMediaIds[0]).toEqual(['101', '102']);
  });

  it('iterates multi-page changes_sync, tolerates individual item hydration failures, persists retry state, dead-letters exhausted jobs, and enforces worker auth', async () => {
    const deadLetters: DeadLetterJobInput[] = [];
    const checkpointFailures: CheckpointFailureInput[] = [];
    const breaker = new ProviderCircuitBreaker({ failureThreshold: 5, cooldownMs: 30000 });
    const store: CatalogWorkerStore = {
      async getCheckpoint() {
        return {
          provider: 'tmdb',
          operation: 'changes_sync:movie',
          locale: 'en',
          region: 'US',
          cursorValue: '2026-10-01',
          windowStartIso: '2026-09-30T00:00:00.000Z',
          windowEndIso: '2026-10-01T00:00:00.000Z',
          lastContentHash: 'abc',
          policyVersion: 2,
        };
      },
      async getExistingContentHashes() {
        return {};
      },
      async commitDiscoverBatchWithCheckpoint({ items }) {
        return { upsertedCount: items.length };
      },
      async commitDetailBatchWithCheckpoint({ details }) {
        return { upsertedCount: details.length };
      },
      async enqueueDeadLetter(input) {
        deadLetters.push(input);
      },
      async recordCheckpointFailure(input) {
        checkpointFailures.push(input);
      },
      async purgeProviderContent(provider, minPolicyVersion) {
        return {
          provider,
          minPolicyVersion,
          tombstonedMediaCount: 7,
          removedShelfCount: 4,
          removedSearchCount: 7,
          removedHighlightCount: 2,
        };
      },
    };

    const rateLimitedTmdb = new TmdbProvider({
      bearerToken: 'token',
      policy: makeEnabledTmdbPolicy(),
      circuitBreaker: breaker,
      fetchFn: async () => new Response('Rate limited', { status: 429, headers: { 'Retry-After': '42' } }),
    });

    const retryRes = await runCatalogWorkerJob(
      {
        jobKey: 'job-429',
        operation: 'discover_slice',
        provider: 'tmdb',
        kind: 'movie',
        sort: 'popular',
        locale: 'en',
        region: 'US',
        page: 1,
        safeMode: true,
        attempt: 1,
        maxAttempts: 5,
      },
      { providers: { tmdb: rateLimitedTmdb }, store, randomProvider: () => 0.5 },
    );

    expect(retryRes.status).toBe('retry_scheduled');
    if (retryRes.status === 'retry_scheduled') {
      expect(retryRes.retryAfterSeconds).toBe(42);
      expect(retryRes.nextAttempt).toBe(2);
    }
    expect(checkpointFailures).toHaveLength(1);
    expect(checkpointFailures[0]?.retryCount).toBe(1);
    expect(checkpointFailures[0]?.nextRetryAtIso).not.toBeNull();

    const badDtoTmdb = new TmdbProvider({
      bearerToken: 'token',
      policy: makeEnabledTmdbPolicy(),
      fetchFn: async () => new Response(JSON.stringify({ corrupt: true }), { status: 200 }),
    });

    const dlqRes = await runCatalogWorkerJob(
      {
        jobKey: 'job-corrupt',
        operation: 'discover_slice',
        provider: 'tmdb',
        kind: 'movie',
        sort: 'popular',
        locale: 'en',
        region: 'US',
        page: 1,
        safeMode: true,
        attempt: 1,
        maxAttempts: 5,
      },
      { providers: { tmdb: badDtoTmdb }, store },
    );

    expect(dlqRes.status).toBe('dead_lettered');
    expect(deadLetters).toHaveLength(1);
    expect(deadLetters[0]?.errorCode).toBe('VALIDATION');

    const changesTmdb = new TmdbProvider({
      bearerToken: 'token',
      policy: makeEnabledTmdbPolicy(),
      fetchFn: async (url) => {
        if (url.includes('/movie/changes') && url.includes('page=1')) {
          return new Response(
            JSON.stringify({ page: 1, total_pages: 2, results: [{ id: 550, adult: false }] }),
            { status: 200 },
          );
        }
        if (url.includes('/movie/changes') && url.includes('page=2')) {
          return new Response(
            JSON.stringify({ page: 2, total_pages: 2, results: [{ id: 999999, adult: false }] }),
            { status: 200 },
          );
        }
        if (url.includes('/movie/999999')) {
          return new Response('Server error', { status: 500 });
        }
        return new Response(
          JSON.stringify({
            id: 550,
            title: 'Fight Club',
            original_title: 'Fight Club',
            status: 'Released',
          }),
          { status: 200 },
        );
      },
    });

    const changesRes = await runCatalogWorkerJob(
      {
        jobKey: 'job-changes',
        operation: 'changes_sync',
        provider: 'tmdb',
        kind: 'movie',
        locale: 'en',
        region: 'US',
        overlapHours: 2,
        maxWindowDays: 14,
        maxPages: 5,
        maxItemsPerRun: 100,
        attempt: 1,
        maxAttempts: 5,
      },
      {
        providers: { tmdb: changesTmdb },
        store,
        nowProvider: () => Date.parse('2026-11-26T00:00:00.000Z'),
      },
    );

    expect(changesRes.status).toBe('completed');
    if (changesRes.status === 'completed') {
      expect(changesRes.revalidationTriggered).toBe(true);
      expect(changesRes.upsertedCount).toBe(1);
      expect(changesRes.failedItemCount).toBe(1);
    }

    const purgeRes = await runCatalogWorkerJob(
      {
        jobKey: 'job-purge',
        operation: 'policy_purge',
        provider: 'tmdb',
        minPolicyVersion: 3,
      },
      { providers: {}, store },
    );

    expect(purgeRes.status).toBe('purged');
    if (purgeRes.status === 'purged') {
      expect(purgeRes.summary.tombstonedMediaCount).toBe(7);
      expect(purgeRes.summary.removedHighlightCount).toBe(2);
    }

    const workerHandler = createCatalogWorkerFetchHandler({
      deps: { providers: {}, store },
      auth: { cronSecret: 'cron-secret-123' },
    });
    const unauthRes = await workerHandler(
      new Request('https://worker.mangux.app/', {
        method: 'POST',
        body: JSON.stringify({
          jobKey: 'job-purge',
          operation: 'policy_purge',
          provider: 'tmdb',
          minPolicyVersion: 3,
        }),
      }),
    );
    expect(unauthRes.status).toBe(401);

    const authRes = await workerHandler(
      new Request('https://worker.mangux.app/', {
        method: 'POST',
        headers: { 'X-Mangux-Cron-Secret': 'cron-secret-123' },
        body: JSON.stringify({
          jobKey: 'job-purge',
          operation: 'policy_purge',
          provider: 'tmdb',
          minPolicyVersion: 3,
        }),
      }),
    );
    expect(authRes.status).toBe(200);
  });
});

describe('Upgraded MangaUpdatesProvider and multi-provider catalog-api orchestration', () => {
  it('cleans MangaUpdates HTML/BBCode overview, maps posterUrl, sourceRating, getDetails latest_chapter totalUnits, and getDiscoverPage', async () => {
    const policy: ProviderPolicy = {
      ...makeEnabledMangaUpdatesPolicy(),
      fieldCapabilities: {
        core: 'live',
        titles: 'live',
        overview: 'live',
        artwork: 'live',
        ratings: 'live',
        units: 'disabled',
        external_ids: 'live',
      },
    };

    const discoverPayloads: unknown[] = [];
    const richRecord = {
      series_id: 9912345,
      title: 'Mount &amp; Blade Chronicles',
      type: 'Manhwa',
      year: '2024',
      description: '<p>A martial hero &amp; wanderer&#8217;s tale.<br/>[b]Season 2[/b] &mdash; ongoing&hellip;</p>',
      genres: [{ genre: 'Action' }, { genre: 'Martial Arts' }],
      completed: false,
      image: { url: { original: 'https://cdn.mangaupdates.com/image/orig.jpg', thumb: 'https://cdn.mangaupdates.com/image/thumb.jpg' } },
      bayesian_rating: 8.764,
      rating_votes: 420,
      latest_chapter: 148,
    };

    const mu = new MangaUpdatesProvider({
      policy,
      fetchFn: async (input, init) => {
        if (input.endsWith('/series/search')) {
          const parsedBody: unknown = JSON.parse(typeof init?.body === 'string' ? init.body : '{}');
          discoverPayloads.push(parsedBody);
          return new Response(
            JSON.stringify({
              total_hits: 1,
              page: 1,
              per_page: 20,
              results: [{ record: richRecord, hit_title: 'Mount Blade' }],
            }),
            { status: 200, headers: { 'Cache-Control': 'no-store' } },
          );
        }
        return new Response(JSON.stringify(richRecord), {
          status: 200,
          headers: { 'Cache-Control': 'no-store' },
        });
      },
    });

    const detailRes = await mu.getDetails({
      externalId: '9912345',
      kind: 'manhwa',
      locale: 'en',
      region: 'US',
    });
    expect(detailRes.ok).toBe(true);
    if (detailRes.ok) {
      expect(detailRes.data.titles.original).toBe('Mount & Blade Chronicles');
      expect(detailRes.data.overview.en).toBe("A martial hero & wanderer’s tale.\nSeason 2 - ongoing...");
      expect(detailRes.data.posterUrl).toBe('https://cdn.mangaupdates.com/image/orig.jpg');
      expect(detailRes.data.sourceRating).toEqual({
        provider: 'mangaupdates',
        score: 8.76,
        scale: 10,
        voteCount: 420,
      });
      expect(detailRes.data.totalUnits).toBe(148);
    }

    const discoverRes = await mu.getDiscoverPage({
      kind: 'manhwa',
      sort: 'topRated',
      genre: 'Martial Arts',
      year: 2024,
      locale: 'en',
      region: 'US',
      page: 1,
      safeMode: true,
    });
    expect(discoverRes.ok).toBe(true);
    if (discoverRes.ok) {
      expect(discoverRes.data.items).toHaveLength(1);
      expect(discoverRes.data.items[0]?.posterUrl).toBe('https://cdn.mangaupdates.com/image/thumb.jpg');
      expect(discoverRes.data.items[0]?.sourceRating?.score).toBe(8.76);
    }
    const discoverBody = z
      .object({
        type: z.array(z.string()),
        orderby: z.string(),
        genre: z.array(z.string()),
        year: z.string(),
        exclude_genre: z.array(z.string()),
      })
      .parse(discoverPayloads[0]);
    expect(discoverBody).toEqual({
      type: ['Manhwa'],
      orderby: 'rating',
      genre: ['Martial Arts'],
      year: '2024',
      exclude_genre: ['Hentai', 'Smut', 'Adult'],
    });
  });

  it('interleaves local index movies with live anime/manga/manhwa/manhua on /v1/search even when local index has >= limit movies', async () => {
    const kitsuPolicy: ProviderPolicy = {
      ...DEFAULT_PROVIDER_POLICIES.kitsu,
      policyVersion: 2,
      killSwitch: false,
      defaultMode: 'live',
      fieldCapabilities: {
        core: 'live',
        titles: 'live',
        overview: 'live',
        artwork: 'live',
        ratings: 'live',
        units: 'live',
        external_ids: 'live',
      },
      allowedKinds: ['anime', 'manga', 'manhwa', 'manhua'],
      noStore: true,
    };
    const tmdbPolicy = makeEnabledTmdbPolicy();

    const localMovies = Array.from({ length: 6 }, (_, index) =>
      makeSampleMediaItem(`tmdb:movie:${100 + index}`, {
        kind: 'movie',
        trackingFormat: 'movie',
        provider: 'tmdb',
        providerExternalId: `${100 + index}`,
        titles: { en: `Shadow Movie ${index + 1}`, original: `Shadow Movie ${index + 1}` },
      }),
    );

    const kitsu = new KitsuProvider({
      policy: kitsuPolicy,
      fetchFn: async (url) => {
        if (url.includes('/anime')) {
          return new Response(
            JSON.stringify({
              data: [
                {
                  id: '301',
                  type: 'anime',
                  attributes: { canonicalTitle: 'Shadow Anime', subtype: 'TV', nsfw: false },
                },
              ],
              meta: { count: 1 },
            }),
            { status: 200, headers: { 'Cache-Control': 'no-store' } },
          );
        }
        return new Response(
          JSON.stringify({
            data: [
              {
                id: '401',
                type: 'manga',
                attributes: { canonicalTitle: 'Shadow Manhwa', subtype: 'manhwa', nsfw: false },
              },
              {
                id: '402',
                type: 'manga',
                attributes: { canonicalTitle: 'Shadow Manhua', subtype: 'manhua', nsfw: false },
              },
            ],
            meta: { count: 2 },
          }),
          { status: 200, headers: { 'Cache-Control': 'no-store' } },
        );
      },
    });

    const repo: CatalogIndexRepository = {
      async getHomeShelves() {
        return { featured: [], shelves: [], snapshotVersion: 'v1', partial: false };
      },
      async discover() {
        return { items: [], totalCount: 0, snapshotVersion: 'v1' };
      },
      async search() {
        return { items: localMovies, totalCount: localMovies.length, snapshotVersion: 'v1' };
      },
      async getMediaById() {
        return null;
      },
    };

    const cache = new CatalogCacheStore<unknown>();
    const response = await handleCatalogRequest(
      new Request('https://api.mangux.app/v1/search?q=Shadow&limit=6'),
      {
        indexRepository: repo,
        liveProviders: [kitsu],
        policies: { tmdb: tmdbPolicy, kitsu: kitsuPolicy },
        cache,
      },
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(cache.size()).toBe(0);
    const page = catalogPageResponseSchema.parse(await response.json());
    expect(page.freshness.noStore).toBe(true);
    expect(page.items).toHaveLength(6);
    expect(page.items[0]?.kind).toBe('movie');
    expect(page.items.some((item) => item.kind === 'anime')).toBe(true);
    expect(page.items.some((item) => item.kind === 'manhwa')).toBe(true);
    expect(page.items.some((item) => item.kind === 'manhua')).toBe(true);
  });

  it('propagates partial failure and strict noStore when mixing index and live providers on /v1/search and /v1/discover', async () => {
    const tmdbPolicy = makeEnabledTmdbPolicy();
    const kitsuPolicy: ProviderPolicy = {
      ...DEFAULT_PROVIDER_POLICIES.kitsu,
      policyVersion: 2,
      killSwitch: false,
      defaultMode: 'live',
      fieldCapabilities: {
        core: 'live',
        titles: 'live',
        overview: 'live',
        artwork: 'live',
        ratings: 'live',
        units: 'live',
        external_ids: 'live',
      },
      allowedKinds: ['anime', 'manga', 'manhwa', 'manhua'],
      noStore: true,
    };
    const muPolicy = makeEnabledMangaUpdatesPolicy();

    const tmdb = new TmdbProvider({
      bearerToken: 'token',
      policy: tmdbPolicy,
      fetchFn: async () =>
        new Response(
          JSON.stringify({
            page: 1,
            total_pages: 1,
            results: [{ id: 11, title: 'Index Film', original_title: 'Index Film' }],
          }),
          { status: 200 },
        ),
    });

    const failingKitsu = new KitsuProvider({
      policy: kitsuPolicy,
      fetchFn: async () => new Response('Kitsu unavailable', { status: 503 }),
    });

    const liveMu = new MangaUpdatesProvider({
      policy: muPolicy,
      fetchFn: async () =>
        new Response(
          JSON.stringify({
            total_hits: 1,
            page: 1,
            per_page: 20,
            results: [
              {
                record: {
                  series_id: 777,
                  title: 'Live Manhwa',
                  type: 'Manhwa',
                  genres: [{ genre: 'Action' }],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Cache-Control': 'no-store' } },
        ),
    });

    const emptyRepo: CatalogIndexRepository = {
      async getHomeShelves() {
        return { featured: [], shelves: [], snapshotVersion: 'v1', partial: false };
      },
      async discover() {
        return { items: [], totalCount: 0, snapshotVersion: 'v1' };
      },
      async search() {
        return { items: [], totalCount: 0, snapshotVersion: 'v1' };
      },
      async getMediaById() {
        return null;
      },
    };

    const cache = new CatalogCacheStore<unknown>();
    const partialDiscoverRes = await handleCatalogRequest(
      new Request('https://api.mangux.app/v1/discover?sort=popular&limit=10'),
      {
        indexRepository: emptyRepo,
        liveProviders: [tmdb, liveMu, failingKitsu],
        policies: { tmdb: tmdbPolicy, kitsu: kitsuPolicy, mangaupdates: muPolicy },
        cache,
      },
    );

    expect(partialDiscoverRes.status).toBe(200);
    expect(partialDiscoverRes.headers.get('Cache-Control')).toBe('no-store');
    expect(cache.size()).toBe(0);
    const discoverBody = catalogPageResponseSchema.parse(await partialDiscoverRes.json());
    expect(discoverBody.partial).toBe(true);
    expect(discoverBody.failedProviders).toEqual(['kitsu']);
    expect(discoverBody.freshness.noStore).toBe(true);
    expect(discoverBody.items.some((item) => item.provider === 'tmdb')).toBe(true);
    expect(discoverBody.items.some((item) => item.kind === 'manhwa')).toBe(true);
  });

  it('serves /v1/discover for anime, manga, manhwa, manhua, and all, and exposes /v1/capabilities for tmdb, kitsu, and mangaupdates', async () => {
    const tmdbPolicy = makeEnabledTmdbPolicy();
    const kitsuPolicy: ProviderPolicy = {
      ...DEFAULT_PROVIDER_POLICIES.kitsu,
      policyVersion: 2,
      killSwitch: false,
      defaultMode: 'live',
      fieldCapabilities: {
        core: 'live',
        titles: 'live',
        overview: 'live',
        artwork: 'live',
        ratings: 'live',
        units: 'live',
        external_ids: 'live',
      },
      allowedKinds: ['anime', 'manga', 'manhwa', 'manhua'],
      noStore: true,
    };
    const muPolicy = makeEnabledMangaUpdatesPolicy();

    const tmdb = new TmdbProvider({
      bearerToken: 'token',
      policy: tmdbPolicy,
      fetchFn: async (url) => {
        if (url.includes('/discover/tv')) {
          return new Response(
            JSON.stringify({
              page: 1,
              total_pages: 1,
              results: [{ id: 202, name: 'Series One', original_name: 'Series One' }],
            }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            page: 1,
            total_pages: 1,
            results: [{ id: 101, title: 'Movie One', original_title: 'Movie One' }],
          }),
          { status: 200 },
        );
      },
    });

    const kitsu = new KitsuProvider({
      policy: kitsuPolicy,
      fetchFn: async (url) => {
        if (url.includes('/anime')) {
          return new Response(
            JSON.stringify({
              data: [{ id: '10', type: 'anime', attributes: { canonicalTitle: 'Anime Ten', subtype: 'TV', nsfw: false } }],
              meta: { count: 1 },
            }),
            { status: 200, headers: { 'Cache-Control': 'no-store' } },
          );
        }
        const subtypeMatch = /filter%5Bsubtype%5D=([^&]+)/.exec(url);
        const subtypeRaw = subtypeMatch?.[1] ?? 'manga';
        const resolvedSubtype = subtypeRaw === 'manhwa' || subtypeRaw === 'manhua' ? subtypeRaw : 'manga';
        return new Response(
          JSON.stringify({
            data: [
              {
                id: `k-${resolvedSubtype}`,
                type: 'manga',
                attributes: { canonicalTitle: `Kitsu ${resolvedSubtype}`, subtype: resolvedSubtype, nsfw: false },
              },
            ],
            meta: { count: 1 },
          }),
          { status: 200, headers: { 'Cache-Control': 'no-store' } },
        );
      },
    });

    const mu = new MangaUpdatesProvider({
      policy: muPolicy,
      fetchFn: async () =>
        new Response(
          JSON.stringify({ total_hits: 0, page: 1, per_page: 20, results: [] }),
          { status: 200, headers: { 'Cache-Control': 'no-store' } },
        ),
    });

    const emptyRepo: CatalogIndexRepository = {
      async getHomeShelves() {
        return { featured: [], shelves: [], snapshotVersion: 'v1', partial: false };
      },
      async discover() {
        return { items: [], totalCount: 0, snapshotVersion: 'v1' };
      },
      async search() {
        return { items: [], totalCount: 0, snapshotVersion: 'v1' };
      },
      async getMediaById() {
        return null;
      },
    };

    const deps = {
      indexRepository: emptyRepo,
      liveProviders: [tmdb, kitsu, mu],
      policies: { tmdb: tmdbPolicy, kitsu: kitsuPolicy, mangaupdates: muPolicy },
    };

    for (const kind of ['anime', 'manga', 'manhwa', 'manhua'] as const) {
      const res = await handleCatalogRequest(
        new Request(`https://api.mangux.app/v1/discover?kind=${kind}&sort=popular`),
        deps,
      );
      expect(res.status).toBe(200);
      expect(res.headers.get('Cache-Control')).toBe('no-store');
      const body = catalogPageResponseSchema.parse(await res.json());
      expect(body.items.length).toBeGreaterThanOrEqual(1);
      expect(body.items.every((item) => item.kind === kind)).toBe(true);
    }

    const allRes = await handleCatalogRequest(
      new Request('https://api.mangux.app/v1/discover?sort=popular&limit=12'),
      deps,
    );
    expect(allRes.status).toBe(200);
    const allBody = catalogPageResponseSchema.parse(await allRes.json());
    const allKinds = new Set(allBody.items.map((item) => item.kind));
    expect(allKinds.has('movie')).toBe(true);
    expect(allKinds.has('series')).toBe(true);
    expect(allKinds.has('anime')).toBe(true);
    expect(allKinds.has('manga')).toBe(true);
    expect(allKinds.has('manhwa')).toBe(true);
    expect(allKinds.has('manhua')).toBe(true);

    const capsRes = await handleCatalogRequest(
      new Request('https://api.mangux.app/v1/capabilities'),
      deps,
    );
    expect(capsRes.status).toBe(200);
    const capsJson: unknown = await capsRes.json();
    expect(capsJson).toEqual({
      providers: {
        tmdb: 'index',
        anilist: 'disabled',
        kitsu: 'live',
        mal: 'disabled',
        mangaupdates: 'live',
      },
      operations: [
        {
          provider: 'tmdb',
          searchKinds: ['movie', 'series'],
          detailKinds: ['movie', 'series'],
          discoveryKinds: ['movie', 'series'],
        },
        {
          provider: 'kitsu',
          searchKinds: ['anime', 'manga', 'manhwa', 'manhua'],
          detailKinds: ['anime', 'manga', 'manhwa', 'manhua'],
          discoveryKinds: ['anime', 'manga', 'manhwa', 'manhua'],
        },
        {
          provider: 'mangaupdates',
          searchKinds: ['manga', 'manhwa', 'manhua'],
          detailKinds: ['manga', 'manhwa', 'manhua'],
          discoveryKinds: ['manga', 'manhwa', 'manhua'],
        },
      ],
    });
  });
});

describe('Trailers, cast, episode ratings, and policy filtering (Wave 2)', () => {
  function makeFullTmdbPolicy(overrides: Partial<ProviderPolicy> = {}): ProviderPolicy {
    return makeEnabledTmdbPolicy({
      fieldCapabilities: {
        core: 'index',
        titles: 'index',
        overview: 'index',
        artwork: 'index',
        ratings: 'index',
        units: 'index',
        external_ids: 'index',
        videos: 'index',
        credits: 'index',
      },
      ...overrides,
    });
  }

  function makeFullKitsuPolicy(overrides: Partial<ProviderPolicy> = {}): ProviderPolicy {
    return {
      ...DEFAULT_PROVIDER_POLICIES.kitsu,
      policyVersion: 2,
      killSwitch: false,
      defaultMode: 'live',
      fieldCapabilities: {
        core: 'live',
        titles: 'live',
        overview: 'live',
        artwork: 'live',
        ratings: 'live',
        units: 'live',
        external_ids: 'live',
        videos: 'live',
        credits: 'live',
      },
      allowedKinds: ['anime', 'manga', 'manhwa', 'manhua'],
      noStore: true,
      ...overrides,
    };
  }

  it('normalizes TMDB movie trailers with official/type/locale sorting, rejects invalid video keys, and maps credits.cast', async () => {
    let capturedUrl = '';
    const tmdb = new TmdbProvider({
      bearerToken: 'tmdb-token',
      policy: makeFullTmdbPolicy(),
      fetchFn: async (input) => {
        capturedUrl = input;
        return new Response(
          JSON.stringify({
            id: 550,
            title: 'Dövüş Kulübü',
            original_title: 'Fight Club',
            overview: 'Film overview',
            poster_path: '/poster.jpg',
            backdrop_path: '/backdrop.jpg',
            release_date: '1999-10-15',
            original_language: 'en',
            runtime: 139,
            status: 'Released',
            genres: [{ id: 18, name: 'Drama' }],
            vote_average: 8.43,
            vote_count: 29000,
            external_ids: { imdb_id: 'tt0137523' },
            videos: {
              results: [
                {
                  id: 'v-unofficial-trailer',
                  key: 'abcDEF12345',
                  name: 'Fan Trailer',
                  site: 'YouTube',
                  type: 'Trailer',
                  official: false,
                  iso_639_1: 'tr',
                  published_at: '2025-06-01T00:00:00.000Z',
                },
                {
                  id: 'v-en-trailer',
                  key: 'YE7VzlLtp-4',
                  name: 'Official EN Trailer',
                  site: 'YouTube',
                  type: 'Trailer',
                  official: true,
                  iso_639_1: 'en',
                  published_at: '2025-05-01T00:00:00.000Z',
                },
                {
                  id: 'v-tr-trailer',
                  key: 'eRsGyueVLvQ',
                  name: 'Resmi TR Fragman',
                  site: 'YouTube',
                  type: 'Trailer',
                  official: true,
                  iso_639_1: 'tr',
                  published_at: '2025-04-01T00:00:00.000Z',
                },
                {
                  id: 'v-vimeo-teaser',
                  key: '123456789',
                  name: 'Vimeo Official Teaser',
                  site: 'Vimeo',
                  type: 'Teaser',
                  official: true,
                  iso_639_1: 'en',
                  published_at: '2025-03-01T00:00:00.000Z',
                },
                {
                  id: 'v-bad-youtube-key',
                  key: 'bad!key',
                  name: 'Broken Key',
                  site: 'YouTube',
                  type: 'Trailer',
                  official: true,
                  iso_639_1: 'tr',
                },
                {
                  id: 'v-bad-vimeo-key',
                  key: 'not-digits',
                  name: 'Broken Vimeo Key',
                  site: 'Vimeo',
                  type: 'Trailer',
                  official: true,
                },
                {
                  id: 'v-unsupported-type',
                  key: 'aqz-KE-bpKQ',
                  name: 'Featurette',
                  site: 'YouTube',
                  type: 'Featurette',
                  official: true,
                },
                {
                  id: 'v-unsupported-site',
                  key: 'WhWc3b3KhnY',
                  name: 'Other Host',
                  site: 'DailyMotion',
                  type: 'Trailer',
                  official: true,
                },
              ],
            },
            credits: {
              cast: [
                {
                  id: 202,
                  name: 'Brad Pitt',
                  character: 'Tyler Durden',
                  profile_path: '/brad.jpg',
                  order: 1,
                },
                {
                  id: 201,
                  name: 'Edward Norton',
                  character: 'The Narrator',
                  profile_path: '/edward.jpg',
                  order: 0,
                },
                {
                  id: 203,
                  name: 'Helena Bonham Carter',
                  character: 'Marla Singer',
                  profile_path: null,
                  order: 2,
                },
              ],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      },
    });

    const result = await tmdb.getDetails({
      externalId: '550',
      kind: 'movie',
      locale: 'tr',
      region: 'TR',
    });

    expect(capturedUrl).toContain('append_to_response=external_ids%2Cvideos%2Ccredits');
    expect(capturedUrl).toContain('include_video_language=tr%2Cen%2Cnull');
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }

    expect(result.data.trailers?.map((v) => v.id)).toEqual([
      'v-tr-trailer',
      'v-en-trailer',
      'v-vimeo-teaser',
      'v-unofficial-trailer',
    ]);
    expect(result.data.trailers?.[0]).toEqual({
      id: 'v-tr-trailer',
      site: 'youtube',
      key: 'eRsGyueVLvQ',
      videoType: 'trailer',
      title: 'Resmi TR Fragman',
      language: 'tr',
      isOfficial: true,
      publishedAt: '2025-04-01T00:00:00.000Z',
      thumbnailUrl: 'https://i.ytimg.com/vi/eRsGyueVLvQ/hqdefault.jpg',
    });
    expect(result.data.trailers?.[2]?.site).toBe('vimeo');
    expect(result.data.trailers?.[2]?.thumbnailUrl).toBeNull();

    expect(result.data.cast).toEqual([
      {
        id: 'tmdb-cast-201',
        personId: '201',
        personName: 'Edward Norton',
        characterName: 'The Narrator',
        roleKind: 'cast',
        billingOrder: 0,
        profileUrl: 'https://image.tmdb.org/t/p/w185/edward.jpg',
        voiceLanguage: null,
        episodeCount: null,
      },
      {
        id: 'tmdb-cast-202',
        personId: '202',
        personName: 'Brad Pitt',
        characterName: 'Tyler Durden',
        roleKind: 'cast',
        billingOrder: 1,
        profileUrl: 'https://image.tmdb.org/t/p/w185/brad.jpg',
        voiceLanguage: null,
        episodeCount: null,
      },
      {
        id: 'tmdb-cast-203',
        personId: '203',
        personName: 'Helena Bonham Carter',
        characterName: 'Marla Singer',
        roleKind: 'cast',
        billingOrder: 2,
        profileUrl: null,
        voiceLanguage: null,
        episodeCount: null,
      },
    ]);
  });

  it('normalizes TMDB TV aggregate_credits, fetches season episodes with ratings, and tolerates partial season errors', async () => {
    const requestedUrls: string[] = [];
    const tmdb = new TmdbProvider({
      bearerToken: 'tmdb-token',
      policy: makeFullTmdbPolicy(),
      nowProvider: () => Date.parse('2026-11-28T00:00:00.000Z'),
      fetchFn: async (input) => {
        requestedUrls.push(input);
        if (input.includes('/tv/1396/season/1')) {
          return new Response(
            JSON.stringify({
              id: 3572,
              season_number: 1,
              episodes: [
                {
                  id: 62085,
                  episode_number: 1,
                  season_number: 1,
                  name: 'Pilot',
                  overview: 'First episode',
                  runtime: 58,
                  air_date: '2008-01-20',
                  vote_average: 8.86,
                  vote_count: 540,
                },
                {
                  id: 62086,
                  episode_number: 2,
                  season_number: 1,
                  name: 'Unvoted Episode',
                  overview: 'No votes yet',
                  runtime: null,
                  air_date: '2027-05-01',
                  vote_average: 7.5,
                  vote_count: 0,
                },
              ],
            }),
            { status: 200 },
          );
        }
        if (input.includes('/tv/1396/season/2')) {
          return new Response('Upstream error', { status: 500 });
        }
        return new Response(
          JSON.stringify({
            id: 1396,
            name: 'Breaking Bad',
            original_name: 'Breaking Bad',
            overview: 'Series overview',
            first_air_date: '2008-01-20',
            status: 'Ended',
            number_of_episodes: 62,
            episode_run_time: [47],
            external_ids: { imdb_id: 'tt0903747' },
            seasons: [
              { id: 3571, season_number: 0, name: 'Specials', episode_count: 5 },
              { id: 3572, season_number: 1, name: 'Season 1', episode_count: 7 },
              { id: 3573, season_number: 2, name: 'Season 2', episode_count: 13 },
            ],
            videos: {
              results: [
                {
                  id: 'tv-op-1',
                  key: 'WhWc3b3KhnY',
                  name: 'Opening Sequence',
                  site: 'YouTube',
                  type: 'Opening Credits',
                  official: true,
                  iso_639_1: 'en',
                },
              ],
            },
            aggregate_credits: {
              cast: [
                {
                  id: 17419,
                  name: 'Bryan Cranston',
                  profile_path: '/cranston.jpg',
                  order: 0,
                  total_episode_count: 62,
                  roles: [{ character: 'Walter White', episode_count: 62 }],
                },
                {
                  id: 84497,
                  name: 'Aaron Paul',
                  profile_path: '/paul.jpg',
                  order: 1,
                  roles: [{ character: 'Jesse Pinkman', episode_count: 62 }],
                },
              ],
            },
          }),
          { status: 200 },
        );
      },
    });

    const result = await tmdb.getDetails({
      externalId: '1396',
      kind: 'series',
      locale: 'en',
      region: 'US',
    });

    expect(requestedUrls[0]).toContain('append_to_response=external_ids%2Cvideos%2Caggregate_credits');
    expect(requestedUrls.some((url) => url.includes('/tv/1396/season/0'))).toBe(false);
    expect(requestedUrls.some((url) => url.includes('/tv/1396/season/1'))).toBe(true);
    expect(requestedUrls.some((url) => url.includes('/tv/1396/season/2'))).toBe(true);
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }

    expect(result.data.trailers).toHaveLength(1);
    expect(result.data.trailers?.[0]?.videoType).toBe('opening');
    expect(result.data.cast).toEqual([
      {
        id: 'tmdb-cast-17419',
        personId: '17419',
        personName: 'Bryan Cranston',
        characterName: 'Walter White',
        roleKind: 'cast',
        billingOrder: 0,
        profileUrl: 'https://image.tmdb.org/t/p/w185/cranston.jpg',
        voiceLanguage: null,
        episodeCount: 62,
      },
      {
        id: 'tmdb-cast-84497',
        personId: '84497',
        personName: 'Aaron Paul',
        characterName: 'Jesse Pinkman',
        roleKind: 'cast',
        billingOrder: 1,
        profileUrl: 'https://image.tmdb.org/t/p/w185/paul.jpg',
        voiceLanguage: null,
        episodeCount: 62,
      },
    ]);
    expect(result.data.units).toHaveLength(2);
    expect(result.data.units[0]?.sourceRating).toEqual({
      provider: 'tmdb',
      score: 8.9,
      scale: 10,
      voteCount: 540,
    });
    expect(result.data.units[1]?.sourceRating).toBeNull();
    expect(result.data.units[1]?.isReleased).toBe(false);
  });

  it('normalizes Kitsu youtubeVideoId trailer and anime voice cast preferring ja_jp, with graceful fallback on cast error', async () => {
    const kitsu = new KitsuProvider({
      policy: makeFullKitsuPolicy(),
      nowProvider: () => Date.parse('2026-11-28T00:00:00.000Z'),
      fetchFn: async (url) => {
        if (url.includes('/anime/42/episodes')) {
          return new Response(
            JSON.stringify({
              data: [
                {
                  id: 'ep-1',
                  type: 'episodes',
                  attributes: { number: 1, canonicalTitle: 'Departure', length: 24, airdate: '2025-01-10' },
                },
              ],
            }),
            { status: 200, headers: { 'Cache-Control': 'no-store' } },
          );
        }
        if (url.includes('/anime/42/characters')) {
          return new Response(
            JSON.stringify({
              data: [
                {
                  id: 'mc-support',
                  type: 'mediaCharacters',
                  attributes: { role: 'supporting' },
                  relationships: {
                    character: { data: { id: 'char-2', type: 'characters' } },
                    voices: { data: [{ id: 'v-en-only', type: 'characterVoices' }] },
                  },
                },
                {
                  id: 'mc-main',
                  type: 'mediaCharacters',
                  attributes: { role: 'main' },
                  relationships: {
                    character: { data: { id: 'char-1', type: 'characters' } },
                    voices: {
                      data: [
                        { id: 'v-en-main', type: 'characterVoices' },
                        { id: 'v-ja-main', type: 'characterVoices' },
                      ],
                    },
                  },
                },
              ],
              included: [
                {
                  id: 'char-1',
                  type: 'characters',
                  attributes: {
                    canonicalName: 'Sora Kazama',
                    image: { original: 'https://media.kitsu.app/characters/1/orig.jpg' },
                  },
                },
                {
                  id: 'char-2',
                  type: 'characters',
                  attributes: {
                    name: 'Captain Jin',
                    image: { original: 'https://media.kitsu.app/characters/2/orig.jpg' },
                  },
                },
                {
                  id: 'v-en-main',
                  type: 'characterVoices',
                  attributes: { locale: 'en_us' },
                  relationships: { person: { data: { id: 'p-en-1', type: 'people' } } },
                },
                {
                  id: 'v-ja-main',
                  type: 'characterVoices',
                  attributes: { locale: 'ja_jp' },
                  relationships: { person: { data: { id: 'p-ja-1', type: 'people' } } },
                },
                {
                  id: 'v-en-only',
                  type: 'characterVoices',
                  attributes: { locale: 'en_us' },
                  relationships: { person: { data: { id: 'p-en-2', type: 'people' } } },
                },
                {
                  id: 'p-en-1',
                  type: 'people',
                  attributes: { name: 'English Actor' },
                },
                {
                  id: 'p-ja-1',
                  type: 'people',
                  attributes: {
                    name: 'Yuki Kaji',
                    image: { original: 'https://media.kitsu.app/people/1/orig.jpg' },
                  },
                },
                {
                  id: 'p-en-2',
                  type: 'people',
                  attributes: { name: 'Sam Voice' },
                },
              ],
            }),
            { status: 200, headers: { 'Cache-Control': 'no-store' } },
          );
        }
        return new Response(
          JSON.stringify({
            data: {
              id: '42',
              type: 'anime',
              attributes: {
                canonicalTitle: 'Clockwork Sky',
                titles: { en: 'Clockwork Sky', ja_jp: '時計の空' },
                subtype: 'TV',
                status: 'current',
                youtubeVideoId: 'YE7VzlLtp-4',
                episodeCount: 12,
                episodeLength: 24,
              },
            },
          }),
          { status: 200, headers: { 'Cache-Control': 'no-store' } },
        );
      },
    });

    const detail = await kitsu.getDetails({
      externalId: '42',
      kind: 'anime',
      locale: 'en',
      region: 'US',
    });
    expect(detail.ok).toBe(true);
    if (detail.ok) {
      expect(detail.data.trailers).toEqual([
        {
          id: 'kitsu-anime-42-trailer',
          site: 'youtube',
          key: 'YE7VzlLtp-4',
          videoType: 'trailer',
          title: 'Clockwork Sky',
          language: null,
          isOfficial: true,
          publishedAt: null,
          thumbnailUrl: 'https://i.ytimg.com/vi/YE7VzlLtp-4/hqdefault.jpg',
        },
      ]);
      expect(detail.data.cast).toEqual([
        {
          id: 'kitsu-cast-42-mc-main',
          personId: 'p-ja-1',
          personName: 'Yuki Kaji',
          characterName: 'Sora Kazama',
          roleKind: 'voice',
          billingOrder: 0,
          profileUrl: 'https://media.kitsu.app/people/1/orig.jpg',
          voiceLanguage: 'ja',
          episodeCount: null,
        },
        {
          id: 'kitsu-cast-42-mc-support',
          personId: 'p-en-2',
          personName: 'Sam Voice',
          characterName: 'Captain Jin',
          roleKind: 'voice',
          billingOrder: 1,
          profileUrl: 'https://media.kitsu.app/characters/2/orig.jpg',
          voiceLanguage: 'en',
          episodeCount: null,
        },
      ]);
      expect(detail.data.units[0]?.sourceRating).toBeNull();
    }

    const kitsuFailingCast = new KitsuProvider({
      policy: makeFullKitsuPolicy(),
      fetchFn: async (url) => {
        if (url.includes('/characters')) {
          return new Response('Not Found', { status: 404 });
        }
        if (url.includes('/episodes')) {
          return new Response(JSON.stringify({ data: [] }), { status: 200 });
        }
        return new Response(
          JSON.stringify({
            data: {
              id: '99',
              type: 'anime',
              attributes: {
                canonicalTitle: 'Silent Wind',
                subtype: 'TV',
                youtubeVideoId: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
              },
            },
          }),
          { status: 200, headers: { 'Cache-Control': 'no-store' } },
        );
      },
    });

    const fallbackDetail = await kitsuFailingCast.getDetails({
      externalId: '99',
      kind: 'anime',
      locale: 'en',
      region: 'US',
    });
    expect(fallbackDetail.ok).toBe(true);
    if (fallbackDetail.ok) {
      expect(fallbackDetail.data.cast).toEqual([]);
      expect(fallbackDetail.data.trailers?.[0]?.key).toBe('aqz-KE-bpKQ');
    }
  });

  it('enforces policy filtering for videos, credits, artwork, ratings, tombstones, and handler live enrichment', async () => {
    const richDetail: CanonicalMediaDetail = {
      ...makeSampleMediaDetail('tmdb:tv:1396', {
        kind: 'series',
        trackingFormat: 'episode',
        providerExternalId: '1396',
      }),
      units: [
        {
          id: 'tmdb:tv:1396-u1',
          mediaId: 'tmdb:tv:1396',
          seasonId: 'tmdb:tv:1396-s1',
          unitType: 'episode',
          providerUnitId: '100',
          numberLabel: 'S1E1',
          sortKey: 10001,
          title: 'Pilot',
          overview: 'Pilot overview',
          runtimeMinutes: 45,
          runtimeIsEstimate: false,
          isSpecial: false,
          isReleased: true,
          releaseDate: '2024-01-01',
          sourceRating: { provider: 'tmdb', score: 9.2, scale: 10, voteCount: 410 },
        },
      ],
      trailers: [
        {
          id: 't1',
          site: 'youtube',
          key: 'YE7VzlLtp-4',
          videoType: 'trailer',
          title: 'Official Trailer',
          language: 'en',
          isOfficial: true,
          publishedAt: '2024-01-01T00:00:00.000Z',
          thumbnailUrl: 'https://i.ytimg.com/vi/YE7VzlLtp-4/hqdefault.jpg',
        },
      ],
      cast: [
        {
          id: 'c1',
          personId: '1',
          personName: 'Actor One',
          characterName: 'Lead',
          roleKind: 'cast',
          billingOrder: 0,
          profileUrl: 'https://image.tmdb.org/t/p/w185/actor.jpg',
          voiceLanguage: null,
          episodeCount: 10,
        },
      ],
    };

    const noVideos = filterMediaDetailByPolicy(
      richDetail,
      makeFullTmdbPolicy({
        fieldCapabilities: {
          core: 'index',
          titles: 'index',
          overview: 'index',
          artwork: 'index',
          ratings: 'index',
          units: 'index',
          external_ids: 'index',
          videos: 'disabled',
          credits: 'index',
        },
      }),
    );
    expect(noVideos.trailers).toEqual([]);
    expect(noVideos.cast).toHaveLength(1);

    const noCredits = filterMediaDetailByPolicy(
      richDetail,
      makeFullTmdbPolicy({
        fieldCapabilities: {
          core: 'index',
          titles: 'index',
          overview: 'index',
          artwork: 'index',
          ratings: 'index',
          units: 'index',
          external_ids: 'index',
          videos: 'index',
          credits: 'disabled',
        },
      }),
    );
    expect(noCredits.cast).toEqual([]);
    expect(noCredits.trailers).toHaveLength(1);

    const noArtwork = filterMediaDetailByPolicy(
      richDetail,
      makeFullTmdbPolicy({
        fieldCapabilities: {
          core: 'index',
          titles: 'index',
          overview: 'index',
          artwork: 'disabled',
          ratings: 'index',
          units: 'index',
          external_ids: 'index',
          videos: 'index',
          credits: 'index',
        },
      }),
    );
    expect(noArtwork.trailers?.[0]?.title).toBe('Official Trailer');
    expect(noArtwork.trailers?.[0]?.thumbnailUrl).toBeNull();
    expect(noArtwork.cast?.[0]?.personName).toBe('Actor One');
    expect(noArtwork.cast?.[0]?.profileUrl).toBeNull();

    const noRatings = filterMediaDetailByPolicy(
      richDetail,
      makeFullTmdbPolicy({
        fieldCapabilities: {
          core: 'index',
          titles: 'index',
          overview: 'index',
          artwork: 'index',
          ratings: 'disabled',
          units: 'index',
          external_ids: 'index',
          videos: 'index',
          credits: 'index',
        },
      }),
    );
    expect(noRatings.sourceRating).toBeNull();
    expect(noRatings.units[0]?.sourceRating).toBeNull();

    const tombstoned = applyTombstoneToDetail(richDetail);
    expect(tombstoned.trailers).toEqual([]);
    expect(tombstoned.cast).toEqual([]);
    expect(tombstoned.units).toEqual([]);
    expect(tombstoned.seasons).toEqual([]);

    const indexMovieWithoutMedia = makeSampleMediaDetail('tmdb:movie:550', {
      kind: 'movie',
      trackingFormat: 'movie',
      provider: 'tmdb',
      providerExternalId: '550',
      runtimeMinutes: 139,
      seasons: [],
      units: [],
      trailers: [],
      cast: [],
    });
    const repo: CatalogIndexRepository = {
      async getHomeShelves() {
        return { featured: [], shelves: [], snapshotVersion: 'v1', partial: false };
      },
      async discover() {
        return { items: [], totalCount: 0, snapshotVersion: 'v1' };
      },
      async search() {
        return { items: [], totalCount: 0, snapshotVersion: 'v1' };
      },
      async getMediaById(id) {
        return id === 'tmdb:movie:550' ? indexMovieWithoutMedia : null;
      },
    };
    const fullPolicy = makeFullTmdbPolicy();
    const tmdb = new TmdbProvider({
      bearerToken: 'token',
      policy: fullPolicy,
      fetchFn: async () =>
        new Response(
          JSON.stringify({
            id: 550,
            title: 'Fight Club',
            original_title: 'Fight Club',
            runtime: 139,
            videos: {
              results: [
                {
                  id: 'enr-v1',
                  key: 'YE7VzlLtp-4',
                  name: 'Official Trailer',
                  site: 'YouTube',
                  type: 'Trailer',
                  official: true,
                  iso_639_1: 'en',
                },
              ],
            },
            credits: {
              cast: [{ id: 10, name: 'Edward Norton', character: 'Narrator', order: 0 }],
            },
          }),
          { status: 200 },
        ),
    });

    const enrichedRes = await handleCatalogRequest(
      new Request('https://api.mangux.app/v1/media/tmdb%3Amovie%3A550?locale=en&region=US'),
      {
        indexRepository: repo,
        liveProviders: [tmdb],
        policies: { tmdb: fullPolicy },
        cache: new CatalogCacheStore<unknown>(),
      },
    );
    expect(enrichedRes.status).toBe(200);
    const enrichedBody = mediaDetailResponseSchema.parse(await enrichedRes.json());
    expect(enrichedBody.freshness.source).toBe('live');
    expect(enrichedBody.item.trailers).toHaveLength(1);
    expect(enrichedBody.item.cast).toHaveLength(1);

    const mu = new MangaUpdatesProvider({
      policy: makeEnabledMangaUpdatesPolicy(),
      fetchFn: async () =>
        new Response(
          JSON.stringify({
            series_id: 12345,
            title: 'Sample Manga',
            type: 'Manga',
            completed: false,
            latest_chapter: 50,
          }),
          { status: 200, headers: { 'Cache-Control': 'no-store' } },
        ),
    });
    const muDetail = await mu.getDetails({
      externalId: '12345',
      kind: 'manga',
      locale: 'en',
      region: 'US',
    });
    expect(muDetail.ok).toBe(true);
    if (muDetail.ok) {
      expect(muDetail.data.trailers).toEqual([]);
      expect(muDetail.data.cast).toEqual([]);
    }
  });

  it('normalizes Kitsu and MangaUpdates English/Latin display titles, multi-script aliases, and shelf vs detail posters', async () => {
    const kitsuPolicy: ProviderPolicy = {
      ...DEFAULT_PROVIDER_POLICIES.kitsu,
      policyVersion: 2,
      killSwitch: false,
      defaultMode: 'live',
      fieldCapabilities: {
        core: 'live',
        titles: 'live',
        overview: 'live',
        artwork: 'live',
        ratings: 'live',
        units: 'live',
        external_ids: 'live',
      },
      allowedKinds: ['anime', 'manga', 'manhwa', 'manhua'],
      noStore: true,
    };

    const kitsu = new KitsuProvider({
      policy: kitsuPolicy,
      fetchFn: async (url) => {
        if (url.includes('/manga/901')) {
          return new Response(
            JSON.stringify({
              data: {
                id: '901',
                type: 'manga',
                attributes: {
                  canonicalTitle: '나 혼자만 레벨업',
                  titles: {
                    en: 'Solo Leveling',
                    en_kr: 'Na Honjaman Lebel-eop',
                    ko_kr: '나 혼자만 레벨업',
                    ja_jp: '俺だけレベルアップな件',
                  },
                  abbreviatedTitles: ['SL'],
                  subtype: 'manhwa',
                  status: 'finished',
                  nsfw: false,
                  posterImage: {
                    small: 'https://media.kitsu.app/manga/901/small.jpg',
                    medium: 'https://media.kitsu.app/manga/901/medium.jpg',
                    large: 'https://media.kitsu.app/manga/901/large.jpg',
                    original: 'https://media.kitsu.app/manga/901/original.jpg',
                  },
                },
              },
            }),
            { status: 200, headers: { 'Cache-Control': 'no-store' } },
          );
        }
        return new Response(
          JSON.stringify({
            data: [
              {
                id: '901',
                type: 'manga',
                attributes: {
                  canonicalTitle: '나 혼자만 레벨업',
                  titles: {
                    en: 'Solo Leveling',
                    en_kr: 'Na Honjaman Lebel-eop',
                    ko_kr: '나 혼자만 레벨업',
                    ja_jp: '俺だけレベルアップな件',
                  },
                  abbreviatedTitles: ['SL'],
                  subtype: 'manhwa',
                  status: 'finished',
                  nsfw: false,
                  posterImage: {
                    small: 'https://media.kitsu.app/manga/901/small.jpg',
                    medium: 'https://media.kitsu.app/manga/901/medium.jpg',
                    large: 'https://media.kitsu.app/manga/901/large.jpg',
                    original: 'https://media.kitsu.app/manga/901/original.jpg',
                  },
                },
              },
              {
                id: '902',
                type: 'manga',
                attributes: {
                  canonicalTitle: '全职高手',
                  titles: {
                    en_cn: 'Quan Zhi Gao Shou',
                    zh_cn: '全职高手',
                  },
                  subtype: 'manhua',
                  status: 'finished',
                  nsfw: false,
                },
              },
            ],
            meta: { count: 2 },
          }),
          { status: 200, headers: { 'Cache-Control': 'no-store' } },
        );
      },
    });

    const shelfRes = await kitsu.search({
      query: 'Solo Leveling',
      kind: 'manhwa',
      locale: 'en',
      region: 'US',
      page: 1,
      safeMode: true,
    });
    expect(shelfRes.ok).toBe(true);
    if (shelfRes.ok) {
      const solo = shelfRes.data.items[0];
      expect(solo?.titles).toEqual({ en: 'Solo Leveling', original: 'Na Honjaman Lebel-eop' });
      expect(solo?.aliases).toEqual(
        expect.arrayContaining([
          '나 혼자만 레벨업',
          'Solo Leveling',
          'Na Honjaman Lebel-eop',
          '俺だけレベルアップな件',
          'SL',
        ]),
      );
      expect(solo?.posterUrl).toBe('https://media.kitsu.app/manga/901/medium.jpg');
    }

    const manhuaRes = await kitsu.search({
      query: 'Quan Zhi Gao Shou',
      kind: 'manhua',
      locale: 'en',
      region: 'US',
      page: 1,
      safeMode: true,
    });
    expect(manhuaRes.ok).toBe(true);
    if (manhuaRes.ok) {
      const manhua = manhuaRes.data.items[0];
      expect(manhua?.titles).toEqual({ en: 'Quan Zhi Gao Shou', original: 'Quan Zhi Gao Shou' });
      expect(manhua?.aliases).toEqual(expect.arrayContaining(['全职高手', 'Quan Zhi Gao Shou']));
    }

    const detailRes = await kitsu.getDetails({
      externalId: '901',
      kind: 'manhwa',
      locale: 'en',
      region: 'US',
    });
    expect(detailRes.ok).toBe(true);
    if (detailRes.ok) {
      expect(detailRes.data.posterUrl).toBe('https://media.kitsu.app/manga/901/large.jpg');
    }

    const muPolicy: ProviderPolicy = {
      ...makeEnabledMangaUpdatesPolicy(),
      fieldCapabilities: {
        core: 'live',
        titles: 'live',
        overview: 'live',
        artwork: 'live',
        ratings: 'live',
        units: 'disabled',
        external_ids: 'live',
      },
    };
    const muRecord = {
      series_id: 551234,
      title: '나 혼자만 레벨업',
      type: 'Manhwa',
      associated: [
        { title: 'Na Honjaman Lebel-eop' },
        { title: 'Solo Leveling' },
        { title: '俺だけレベルアップな件' },
      ],
      image: {
        url: {
          original: 'https://cdn.mangaupdates.com/image/solo-orig.jpg',
          thumb: 'https://cdn.mangaupdates.com/image/solo-thumb.jpg',
        },
      },
      genres: [{ genre: 'Action' }],
    };
    const mu = new MangaUpdatesProvider({
      policy: muPolicy,
      fetchFn: async (input) =>
        new Response(
          JSON.stringify(
            input.endsWith('/series/search')
              ? { total_hits: 1, page: 1, per_page: 20, results: [{ record: muRecord, hit_title: 'Solo Leveling' }] }
              : muRecord,
          ),
          { status: 200, headers: { 'Cache-Control': 'no-store' } },
        ),
    });

    const muSearch = await mu.search({
      query: '나 혼자만 레벨업',
      kind: 'manhwa',
      locale: 'en',
      region: 'US',
      page: 1,
      safeMode: true,
    });
    expect(muSearch.ok).toBe(true);
    if (muSearch.ok) {
      expect(muSearch.data.items[0]?.titles).toEqual({
        en: 'Na Honjaman Lebel-eop',
        original: '나 혼자만 레벨업',
      });
      expect(muSearch.data.items[0]?.aliases).toEqual([
        'Solo Leveling',
        'Na Honjaman Lebel-eop',
        '俺だけレベルアップな件',
      ]);
      expect(muSearch.data.items[0]?.posterUrl).toBe(
        'https://cdn.mangaupdates.com/image/solo-thumb.jpg',
      );
    }

    const muDetailRes = await mu.getDetails({
      externalId: '551234',
      kind: 'manhwa',
      locale: 'en',
      region: 'US',
    });
    expect(muDetailRes.ok).toBe(true);
    if (muDetailRes.ok) {
      expect(muDetailRes.data.posterUrl).toBe('https://cdn.mangaupdates.com/image/solo-orig.jpg');
    }
  });
});

describe('Wave 2 Task 5: safeMode detail enforcement and /v1/home startup optimization', () => {
  it('blocks adult TMDB movie/series, R18/nsfw Kitsu, and adult-genre MangaUpdates details when safeMode is enabled and allows them when safeMode=false', async () => {
    const tmdb = new TmdbProvider({
      bearerToken: 'token',
      policy: makeEnabledTmdbPolicy(),
      fetchFn: async (input) => {
        if (input.includes('/movie/901')) {
          return new Response(
            JSON.stringify({ id: 901, title: 'Adult Movie', adult: true, runtime: 95 }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({ id: 902, name: 'Adult Series', adult: true, number_of_episodes: 10 }),
          { status: 200 },
        );
      },
    });

    const tmdbMovieBlocked = await tmdb.getDetails({
      externalId: '901',
      kind: 'movie',
      locale: 'en',
      region: 'US',
      safeMode: true,
    });
    expect(tmdbMovieBlocked).toEqual({
      ok: false,
      error: { kind: 'ageRestricted', resource: 'tmdb-media', retryable: false },
    });

    const tmdbSeriesBlocked = await tmdb.getDetails({
      externalId: '902',
      kind: 'series',
      locale: 'en',
      region: 'US',
    });
    expect(tmdbSeriesBlocked).toEqual({
      ok: false,
      error: { kind: 'ageRestricted', resource: 'tmdb-media', retryable: false },
    });

    const tmdbAllowed = await tmdb.getDetails({
      externalId: '901',
      kind: 'movie',
      locale: 'en',
      region: 'US',
      safeMode: false,
    });
    expect(tmdbAllowed.ok).toBe(true);

    const kitsuPolicy: ProviderPolicy = {
      ...DEFAULT_PROVIDER_POLICIES.kitsu,
      policyVersion: 2,
      killSwitch: false,
      defaultMode: 'live',
      fieldCapabilities: {
        core: 'live',
        titles: 'live',
        overview: 'live',
        artwork: 'live',
        ratings: 'live',
        units: 'disabled',
        external_ids: 'live',
      },
      allowedKinds: ['anime', 'manga', 'manhwa', 'manhua'],
      noStore: true,
    };
    const kitsu = new KitsuProvider({
      policy: kitsuPolicy,
      fetchFn: async (input) => {
        if (input.includes('/anime/401')) {
          return new Response(
            JSON.stringify({
              data: {
                id: '401',
                type: 'anime',
                attributes: { canonicalTitle: 'R18 Anime', ageRating: 'R18', nsfw: false },
              },
            }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            data: {
              id: '402',
              type: 'manga',
              attributes: { canonicalTitle: 'NSFW Manga', subtype: 'manga', ageRating: 'PG', nsfw: true },
            },
          }),
          { status: 200 },
        );
      },
    });

    expect(
      await kitsu.getDetails({
        externalId: '401',
        kind: 'anime',
        locale: 'en',
        region: 'US',
        safeMode: true,
      }),
    ).toEqual({
      ok: false,
      error: { kind: 'ageRestricted', resource: 'kitsu-media', retryable: false },
    });
    expect(
      await kitsu.getDetails({
        externalId: '402',
        kind: 'manga',
        locale: 'en',
        region: 'US',
        safeMode: true,
      }),
    ).toEqual({
      ok: false,
      error: { kind: 'ageRestricted', resource: 'kitsu-media', retryable: false },
    });
    expect(
      (
        await kitsu.getDetails({
          externalId: '401',
          kind: 'anime',
          locale: 'en',
          region: 'US',
          safeMode: false,
        })
      ).ok,
    ).toBe(true);

    const mu = new MangaUpdatesProvider({
      policy: makeEnabledMangaUpdatesPolicy(),
      fetchFn: async () =>
        new Response(
          JSON.stringify({
            series_id: 77777,
            title: 'Adult Manhwa',
            type: 'Manhwa',
            genres: [{ genre: 'Romance' }, { genre: 'Smut' }],
          }),
          { status: 200, headers: { 'Cache-Control': 'no-store' } },
        ),
    });

    expect(
      await mu.getDetails({
        externalId: '77777',
        kind: 'manhwa',
        locale: 'en',
        region: 'US',
        safeMode: true,
      }),
    ).toEqual({
      ok: false,
      error: { kind: 'ageRestricted', resource: 'mangaupdates-series', retryable: false },
    });
    expect(
      (
        await mu.getDetails({
          externalId: '77777',
          kind: 'manhwa',
          locale: 'en',
          region: 'US',
          safeMode: false,
        })
      ).ok,
    ).toBe(true);
  });

  it('returns 403 age_restricted on /v1/media/{id} when safeMode=true for both live and indexed adult media, and allows when safeMode=false', async () => {
    const tmdbPolicy = makeEnabledTmdbPolicy();
    const kitsuPolicy: ProviderPolicy = {
      ...DEFAULT_PROVIDER_POLICIES.kitsu,
      policyVersion: 2,
      killSwitch: false,
      defaultMode: 'live',
      fieldCapabilities: {
        core: 'live',
        titles: 'live',
        overview: 'live',
        artwork: 'live',
        ratings: 'live',
        units: 'disabled',
        external_ids: 'live',
      },
      allowedKinds: ['anime', 'manga', 'manhwa', 'manhua'],
      noStore: true,
    };
    const muPolicy = makeEnabledMangaUpdatesPolicy();

    const tmdb = new TmdbProvider({
      bearerToken: 'token',
      policy: tmdbPolicy,
      fetchFn: async () =>
        new Response(JSON.stringify({ id: 901, title: 'Adult Movie', adult: true, runtime: 95 }), {
          status: 200,
        }),
    });
    const kitsu = new KitsuProvider({
      policy: kitsuPolicy,
      fetchFn: async () =>
        new Response(
          JSON.stringify({
            data: {
              id: '401',
              type: 'anime',
              attributes: { canonicalTitle: 'R18 Anime', ageRating: 'R18', nsfw: true },
            },
          }),
          { status: 200 },
        ),
    });
    const mu = new MangaUpdatesProvider({
      policy: muPolicy,
      fetchFn: async () =>
        new Response(
          JSON.stringify({
            series_id: 77777,
            title: 'Adult Manhwa',
            type: 'Manhwa',
            genres: [{ genre: 'Hentai' }],
          }),
          { status: 200, headers: { 'Cache-Control': 'no-store' } },
        ),
    });

    const indexedAdult: CanonicalMediaDetail = {
      ...makeSampleMediaItem('idx-adult-1', {
        genres: ['Drama', 'Erotica'],
      }),
      seasons: [],
      units: [],
    };

    const indexRepository: CatalogIndexRepository = {
      async getHomeShelves() {
        return { featured: [], shelves: [], snapshotVersion: 'v1', partial: false };
      },
      async discover() {
        return { items: [], totalCount: 0, snapshotVersion: 'v1' };
      },
      async search() {
        return { items: [], totalCount: 0, snapshotVersion: 'v1' };
      },
      async getMediaById({ id }) {
        return id === 'idx-adult-1' ? indexedAdult : null;
      },
    };

    const deps = {
      indexRepository,
      liveProviders: [tmdb, kitsu, mu],
      policies: { tmdb: tmdbPolicy, kitsu: kitsuPolicy, mangaupdates: muPolicy },
    };

    for (const mediaId of ['tmdb:movie:901', 'kitsu:anime:401', 'mangaupdates:manhwa:77777', 'idx-adult-1']) {
      const blockedRes = await handleCatalogRequest(
        new Request(`https://catalog.invalid/v1/media/${mediaId}?locale=en&region=US&safeMode=true`),
        deps,
      );
      expect(blockedRes.status).toBe(403);
      expect(blockedRes.headers.get('Cache-Control')).toBe('no-store');
      expect(await blockedRes.json()).toEqual({
        code: 'age_restricted',
        error: { kind: 'ageRestricted', message: 'AGE_RESTRICTED' },
      });

      const allowedRes = await handleCatalogRequest(
        new Request(`https://catalog.invalid/v1/media/${mediaId}?locale=en&region=US&safeMode=false`),
        deps,
      );
      expect(allowedRes.status).toBe(200);
    }
  });

  it('caps /v1/home live supplement timeout at 2000ms when indexed shelves exist and uses persistentCache', async () => {
    jest.useFakeTimers();
    try {
      const tmdbPolicy = makeEnabledTmdbPolicy();
      const kitsuPolicy: ProviderPolicy = {
        ...DEFAULT_PROVIDER_POLICIES.kitsu,
        policyVersion: 2,
        killSwitch: false,
        defaultMode: 'live',
        fieldCapabilities: {
          core: 'live',
          titles: 'live',
          overview: 'live',
          artwork: 'live',
          ratings: 'live',
          units: 'disabled',
          external_ids: 'live',
        },
        allowedKinds: ['anime'],
        noStore: true,
      };
      const slowKitsu = new KitsuProvider({
        policy: kitsuPolicy,
        fetchFn: (_input, init) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              reject(new Error('Aborted'));
            });
          }),
      });

      const homeItems = Array.from({ length: 6 }, (_, index) =>
        makeSampleMediaItem(`movie-${index}`, { kind: 'movie', provider: 'tmdb' }),
      );
      const indexRepository: CatalogIndexRepository = {
        async getHomeShelves() {
          return {
            featured: homeItems.slice(0, 3),
            shelves: [
              {
                id: 'trending',
                titleKey: 'catalog.shelves.trending',
                category: null,
                sort: 'trending',
                provider: 'tmdb',
                timeWindow: 'week',
                items: homeItems,
                partial: false,
              },
            ],
            snapshotVersion: 'v1',
            partial: false,
          };
        },
        async discover() {
          return { items: [], totalCount: 0, snapshotVersion: 'v1' };
        },
        async search() {
          return { items: [], totalCount: 0, snapshotVersion: 'v1' };
        },
        async getMediaById() {
          return null;
        },
      };

      let resolved = false;
      const responsePromise = handleCatalogRequest(
        new Request('https://catalog.invalid/v1/home?locale=en&region=US'),
        {
          indexRepository,
          liveProviders: [slowKitsu],
          policies: { tmdb: tmdbPolicy, kitsu: kitsuPolicy },
          liveFallbackTimeoutMs: 4500,
        },
      ).then((res) => {
        resolved = true;
        return res;
      });

      await jest.advanceTimersByTimeAsync(1999);
      expect(resolved).toBe(false);
      await jest.advanceTimersByTimeAsync(1);
      expect(resolved).toBe(true);

      const response = await responsePromise;
      expect(response.status).toBe(200);
      const parsed = homeShelvesResponseSchema.parse(await response.json());
      expect(parsed.shelves).toHaveLength(1);
      expect(parsed.partial).toBe(true);
    } finally {
      jest.useRealTimers();
    }

    const tmdbPolicy = makeEnabledTmdbPolicy();
    const cacheRecords = new Map<string, Record<string, unknown>>();
    const rpcFetch = jest.fn(async (url: string, init?: RequestInit) => {
      const args: unknown = JSON.parse(String(init?.body));
      if (typeof args !== 'object' || args === null || !('p_cache_key' in args)) {
        throw new Error('Invalid RPC');
      }
      const key = String(args.p_cache_key);
      if (url.endsWith('/read_catalog_response_cache')) {
        return new Response(JSON.stringify(cacheRecords.get(key) ?? null));
      }
      if (
        !('p_payload' in args) ||
        !('p_provider' in args) ||
        !('p_policy_version' in args) ||
        !('p_fetched_at' in args) ||
        !('p_expires_at' in args)
      ) {
        throw new Error('Invalid write');
      }
      cacheRecords.set(key, {
        payload: args.p_payload,
        provider: args.p_provider,
        policy_version: args.p_policy_version,
        fetched_at: args.p_fetched_at,
        expires_at: args.p_expires_at,
      });
      return new Response('true');
    });
    const persistentCache = new PostgresCatalogCache(
      new SupabaseRestClient({
        supabaseUrl: 'https://db.invalid',
        serviceRoleKey: 'private-service-key',
        fetchFn: rpcFetch,
      }),
    );

    const homeItems = Array.from({ length: 6 }, (_, index) =>
      makeSampleMediaItem(`cached-movie-${index}`, { kind: 'movie', provider: 'tmdb' }),
    );
    const getHomeShelves = jest.fn(async () => ({
      featured: homeItems.slice(0, 3),
      shelves: [
        {
          id: 'trending',
          titleKey: 'catalog.shelves.trending',
          category: null,
          sort: 'trending' as const,
          provider: 'tmdb' as const,
          timeWindow: 'week' as const,
          items: homeItems,
          partial: false,
        },
      ],
      snapshotVersion: 'v1',
      partial: false,
    }));

    const repo: CatalogIndexRepository = {
      getHomeShelves,
      async discover() {
        return { items: [], totalCount: 0, snapshotVersion: 'v1' };
      },
      async search() {
        return { items: [], totalCount: 0, snapshotVersion: 'v1' };
      },
      async getMediaById() {
        return null;
      },
    };

    const firstHomeRes = await handleCatalogRequest(
      new Request('https://catalog.invalid/v1/home?locale=en&region=US'),
      {
        indexRepository: repo,
        policies: { tmdb: tmdbPolicy },
        persistentCache,
      },
    );
    expect(firstHomeRes.status).toBe(200);
    expect(getHomeShelves).toHaveBeenCalledTimes(1);
    expect(cacheRecords.size).toBe(1);

    const secondHomeRes = await handleCatalogRequest(
      new Request('https://catalog.invalid/v1/home?locale=en&region=US'),
      {
        indexRepository: repo,
        policies: { tmdb: tmdbPolicy },
        persistentCache,
      },
    );
    expect(secondHomeRes.status).toBe(200);
    expect(getHomeShelves).toHaveBeenCalledTimes(1);
    const secondHomeParsed = homeShelvesResponseSchema.parse(await secondHomeRes.json());
    expect(secondHomeParsed.freshness.source).toBe('cache');
  });
});

export type { CanonicalMediaDetail };
