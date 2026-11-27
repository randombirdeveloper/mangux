import { z } from 'zod';
import {
  catalogPageResponseSchema,
  homeShelvesResponseSchema,
  mediaDetailResponseSchema,
} from '@/features/catalog/repository';
import {
  AniListProvider,
  CatalogCacheStore,
  DEFAULT_PROVIDER_POLICIES,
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

    const enabledKitsu = new KitsuProvider({
      ...DEFAULT_PROVIDER_POLICIES.kitsu,
      killSwitch: false,
      defaultMode: 'live',
    });
    const enabledRes = await enabledKitsu.search({
      query: 'One Piece',
      kind: 'manga',
      locale: 'en',
      region: 'US',
      page: 1,
      safeMode: true,
    });
    expect(enabledRes.ok).toBe(false);
    if (!enabledRes.ok) {
      expect(enabledRes.error.kind).toBe('unsupportedOperation');
    }
  });
});

describe('catalog-api handler and mobile contract parity', () => {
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

export type { CanonicalMediaDetail };
