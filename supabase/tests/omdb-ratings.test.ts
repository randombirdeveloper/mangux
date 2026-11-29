import { mediaDetailResponseSchema } from '@/features/catalog/repository';
import { buildEpisodeRatingMatrix } from '@/features/catalog/detail/episode-rating-matrix';
import { OmdbEpisodeRatings } from '../functions/_shared/catalog/providers/omdb-ratings';
import { PostgresCatalogCache } from '../functions/_shared/catalog/persistent-cache';
import { SupabaseRestClient } from '../functions/_shared/supabase-admin';
import {
  DEFAULT_PROVIDER_POLICIES,
  CatalogCacheStore,
  type CanonicalMediaDetail,
  type FetchLike,
} from '../functions/_shared/catalog/index';
import { handleCatalogRequest, type CatalogApiDeps } from '../functions/catalog-api/handler';

function detail(): CanonicalMediaDetail {
  return {
    id: 'show-1',
    provider: 'tmdb',
    providerExternalId: '1396',
    kind: 'series',
    trackingFormat: 'episode',
    titles: { original: 'Breaking Bad' },
    overview: {},
    aliases: [],
    genres: [],
    posterUrl: null,
    backdropUrl: null,
    releaseYear: 2008,
    releaseStatus: 'completed',
    originCountry: 'US',
    originalLanguage: 'en',
    totalUnits: 4,
    totalVolumes: null,
    runtimeMinutes: null,
    averageUnitRuntimeMinutes: 47,
    sourceRating: { provider: 'tmdb', score: 9, scale: 10, voteCount: 1000 },
    externalIds: [{ namespace: 'imdb', value: 'tt0903747' }],
    isPrototype: false,
    isManual: false,
    policyVersion: 1,
    expiresAt: null,
    attribution: 'TMDB',
    isTombstoned: false,
    trailers: [],
    cast: [],
    seasons: [1, 5].map((number) => ({
      id: `s${number}`,
      mediaId: 'show-1',
      seasonNumber: number,
      providerSeasonId: String(number),
      title: `Season ${number}`,
      isSpecial: false,
      unitCount: 2,
    })),
    units: [
      { season: 5, episode: 14 },
      { season: 1, episode: 2 },
      { season: 1, episode: 1 },
      { season: 5, episode: 16 },
    ].map(({ season, episode }) => ({
      id: `s${season}e${episode}`,
      mediaId: 'show-1',
      seasonId: `s${season}`,
      unitType: 'episode',
      providerUnitId: `${season}${episode}`,
      numberLabel: `S${season}E${episode}`,
      sortKey: season * 100 + episode,
      title: 'Episode',
      overview: null,
      runtimeMinutes: 47,
      runtimeIsEstimate: false,
      isSpecial: false,
      isReleased: true,
      releaseDate: '2013-01-01',
      sourceRating: { provider: 'tmdb', score: 8.5, scale: 10, voteCount: 585 },
    })),
  };
}

const season1 = {
  Response: 'True',
  Season: '1',
  Episodes: [
    { Episode: '2', imdbID: 'tt1054724', imdbRating: '8.6' },
    { Episode: '1', imdbID: 'tt0959621', imdbRating: '9.1', imdbVotes: '88,000' },
  ],
};
const season5 = {
  Response: 'True',
  Season: '5',
  Episodes: [
    { Episode: '16', imdbID: 'tt2301455', imdbRating: '9.9' },
    { Episode: '14', imdbID: 'tt2301451', imdbRating: '10.0' },
  ],
};

const fetchSeasons: FetchLike = async (url) =>
  new Response(JSON.stringify(new URL(url).searchParams.get('Season') === '1' ? season1 : season5));

function dependencies(ratings?: OmdbEpisodeRatings): CatalogApiDeps {
  const policy = {
    ...DEFAULT_PROVIDER_POLICIES.prototype,
    provider: 'tmdb' as const,
    allowedKinds: ['series'] as const,
  };
  return {
    omdbRatings: ratings,
    policies: { tmdb: policy },
    indexRepository: {
      getHomeShelves: async () => ({
        featured: [],
        shelves: [],
        snapshotVersion: '1',
        partial: false,
      }),
      discover: async () => ({ items: [], totalCount: 0, snapshotVersion: '1' }),
      search: async () => ({ items: [], totalCount: 0, snapshotVersion: '1' }),
      getMediaById: async () => detail(),
    },
    cache: new CatalogCacheStore(),
  };
}

describe('IMDb episode ratings via OMDb', () => {
  test('reuses persisted seasons across worker restarts and backs off after an upstream failure', async () => {
    let now = Date.now();
    const rows = new Map<string, unknown>();
    const dbFetch = jest.fn(async (_url: string, init?: RequestInit) => {
      const args: unknown = JSON.parse(String(init?.body));
      if (typeof args !== 'object' || args === null || !('p_cache_key' in args)) throw new Error('Invalid RPC');
      const key = String(args.p_cache_key);
      if (!('p_payload' in args)) return new Response(JSON.stringify(rows.get(key) ?? null));
      if (!('p_fetched_at' in args) || !('p_expires_at' in args)) throw new Error('Invalid write');
      rows.set(key, { provider: 'omdb', policy_version: 1, fetched_at: args.p_fetched_at, expires_at: args.p_expires_at, payload: args.p_payload });
      return new Response('true');
    });
    const fetchFn = jest.fn<ReturnType<FetchLike>, Parameters<FetchLike>>(async (url, init) =>
      new URL(url).searchParams.get('Season') === '5' ? new Response('{}', { status: 500 }) : fetchSeasons(url, init),
    );
    const create = () => new OmdbEpisodeRatings({
      apiKey: 'key', fetchFn, now: () => now,
      persistentCache: new PostgresCatalogCache(new SupabaseRestClient({ supabaseUrl: 'https://db.invalid', serviceRoleKey: 'secret', fetchFn: dbFetch })),
    });
    const first = await create().enrich(detail());
    expect(first.episodeRatings?.status).toBe('partial');
    expect(fetchFn).toHaveBeenCalledTimes(2);
    const second = await create().enrich(detail());
    expect(second.units).toEqual(first.units);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    now += 60_001;
    await create().enrich(detail());
    expect(fetchFn).toHaveBeenCalledTimes(3);
    now += 3600_001;
    await create().enrich(detail());
    expect(fetchFn).toHaveBeenCalledTimes(5);
  });

  test('keeps the existing detail contract for older clients that do not request IMDb episode ratings', async () => {
    const fetchFn = jest.fn<ReturnType<FetchLike>, Parameters<FetchLike>>(fetchSeasons);
    const response = await handleCatalogRequest(new Request('https://catalog.invalid/v1/media/show-1'), dependencies(new OmdbEpisodeRatings({ apiKey: 'private-key', fetchFn })));
    const parsed = mediaDetailResponseSchema.parse(await response.json());
    expect(parsed.item.episodeRatings).toBeUndefined();
    expect(parsed.item.units[0]?.sourceRating?.provider).toBe('tmdb');
    expect(fetchFn).not.toHaveBeenCalled();
  });

  test('returns unavailable after an upstream timeout', async () => {
    jest.useFakeTimers();
    try {
      const ratings = new OmdbEpisodeRatings({ apiKey: 'private-key', fetchFn: (_url, init) => new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('Request aborted')), { once: true });
      }) });
      const result = ratings.enrich(detail());
      await jest.advanceTimersByTimeAsync(3501);
      expect((await result).episodeRatings?.status).toBe('unavailable');
    } finally {
      jest.useRealTimers();
    }
  });
  test('maps episodes by series IMDb ID, season and episode rather than array order or titles', async () => {
    const fetchFn = jest.fn<ReturnType<FetchLike>, Parameters<FetchLike>>(fetchSeasons);
    const ratings = new OmdbEpisodeRatings({ apiKey: 'private-key', fetchFn });
    const original = detail();
    const result = await ratings.enrich(original);
    expect(result.episodeRatings?.status).toBe('ready');
    expect(result.units.map((unit) => unit.id)).toEqual(original.units.map((unit) => unit.id));
    expect(original.units[0]?.sourceRating?.provider).toBe('tmdb');
    const matrix = buildEpisodeRatingMatrix(result.seasons, result.units);
    expect(matrix.columns[0]?.cellsByEpisodeNumber[1]?.scoreOutOfTen).toBe(9.1);
    expect(matrix.columns[0]?.cellsByEpisodeNumber[1]?.voteCount).toBe(88000);
    expect(matrix.columns[1]?.cellsByEpisodeNumber[14]?.scoreOutOfTen).toBe(10);
    expect(matrix.columns[1]?.cellsByEpisodeNumber[16]?.scoreOutOfTen).toBe(9.9);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    for (const [url] of fetchFn.mock.calls)
      expect(new URL(url).searchParams.get('i')).toBe('tt0903747');
    expect(JSON.stringify(result)).not.toContain('private-key');
  });

  test('reuses bounded season cache and deduplicates simultaneous requests without writing IMDb data into the catalog cache', async () => {
    let now = Date.parse('2026-11-28T09:00:00Z');
    const fetchFn = jest.fn<ReturnType<FetchLike>, Parameters<FetchLike>>(fetchSeasons);
    const ratings = new OmdbEpisodeRatings({ apiKey: 'private-key', fetchFn, now: () => now });
    const deps = dependencies(ratings);
    const request = () => new Request('https://catalog.invalid/v1/media/show-1?episodeRatings=imdb');
    const responses = await Promise.all([
      handleCatalogRequest(request(), deps),
      handleCatalogRequest(request(), deps),
    ]);
    for (const response of responses) {
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      const parsed = mediaDetailResponseSchema.parse(await response.json());
      expect(parsed.freshness.noStore).toBe(true);
      expect(parsed.item.episodeRatings?.source).toBe('imdb');
    }
    expect(fetchFn).toHaveBeenCalledTimes(2);
    const metadataOnly = await handleCatalogRequest(new Request('https://catalog.invalid/v1/media/show-1'), { ...deps, omdbRatings: undefined });
    const parsed = mediaDetailResponseSchema.parse(await metadataOnly.json());
    expect(parsed.item.units.every((unit) => unit.sourceRating?.provider === 'tmdb')).toBe(true);
    await ratings.enrich(detail());
    expect(fetchFn).toHaveBeenCalledTimes(2);
    now += 3600_001;
    await ratings.enrich(detail());
    expect(fetchFn).toHaveBeenCalledTimes(4);
  });

  test('falls back to TMDB without changing cached metadata when OMDb is not configured', async () => {
    const deps = dependencies();
    const metadataResponse = await handleCatalogRequest(
      new Request('https://catalog.invalid/v1/media/show-1'), deps,
    );
    const metadata = mediaDetailResponseSchema.parse(await metadataResponse.json());
    expect(metadata.item.units.every((unit) => unit.sourceRating?.provider === 'tmdb')).toBe(true);

    const response = await handleCatalogRequest(
      new Request('https://catalog.invalid/v1/media/show-1?episodeRatings=imdb'), deps,
    );
    const parsed = mediaDetailResponseSchema.parse(await response.json());
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(parsed.freshness.noStore).toBe(true);
    expect(parsed.item.episodeRatings).toMatchObject({ source: 'imdb', via: 'omdb', status: 'unavailable' });
    expect(parsed.item.units.every((unit) => unit.sourceRating?.provider === 'tmdb')).toBe(true);
    expect(parsed.item.sourceRating).toEqual(metadata.item.sourceRating);
    expect(parsed.item.units.map((unit) => unit.id)).toEqual(metadata.item.units.map((unit) => unit.id));

    const legacyResponse = await handleCatalogRequest(
      new Request('https://catalog.invalid/v1/media/show-1'), deps,
    );
    const legacy = mediaDetailResponseSchema.parse(await legacyResponse.json());
    expect(legacy.item.episodeRatings).toBeUndefined();
    expect(legacy.item.units).toEqual(metadata.item.units);
  });

  test.each([429, 500])(
    'uses TMDB for failed seasons and keeps IMDb for available seasons for HTTP %i',
    async (status) => {
      const ratings = new OmdbEpisodeRatings({
        apiKey: 'private-key',
        fetchFn: async (url, init) =>
          new URL(url).searchParams.get('Season') === '5'
            ? new Response('{}', { status })
            : fetchSeasons(url, init),
      });
      const result = await ratings.enrich(detail());
      expect(result.episodeRatings?.status).toBe('partial');
      expect(
        result.units
          .filter((unit) => unit.seasonId === 's5')
          .every((unit) => unit.sourceRating?.provider === 'tmdb'),
      ).toBe(true);
      expect(
        result.units
          .filter((unit) => unit.seasonId === 's1')
          .every((unit) => unit.sourceRating?.provider === 'imdb'),
      ).toBe(true);
    },
  );

  test.each([{}, { apiKey: '' }, { apiKey: '   ' }])('does not call OMDb without a usable key: %j', async (config) => {
    const fetchFn = jest.fn<ReturnType<FetchLike>, Parameters<FetchLike>>(fetchSeasons);
    const result = await new OmdbEpisodeRatings({ ...config, fetchFn }).enrich(detail());
    expect(result.episodeRatings?.status).toBe('unavailable');
    expect(result.units.every((unit) => unit.sourceRating?.provider === 'tmdb')).toBe(true);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  test.each([
    { Response: 'False', Error: 'Invalid API key! private-key' },
    { ...season1, Season: '2' },
    { ...season1, Episodes: [{ Episode: '1', imdbID: 'tt0959621', imdbRating: '12' }] },
  ])(
    'rejects invalid upstream data without exposing provider errors and falls back to TMDB',
    async (body) => {
      const result = await new OmdbEpisodeRatings({
        apiKey: 'private-key',
        fetchFn: async () => new Response(JSON.stringify(body)),
      }).enrich(detail());
      expect(result.episodeRatings?.status).not.toBe('ready');
      expect(JSON.stringify(result)).not.toContain('private-key');
    },
  );

  test('represents N/A as unrated and refuses duplicate episode identities', async () => {
    const noRatings = {
      ...season1,
      Episodes: season1.Episodes.map((episode) => ({ ...episode, imdbRating: 'N/A' })),
    };
    const result = await new OmdbEpisodeRatings({
      apiKey: 'private-key',
      fetchFn: async () => new Response(JSON.stringify(noRatings)),
    }).enrich(detail());
    expect(
      result.units
        .filter((unit) => unit.seasonId === 's1')
        .every((unit) => unit.sourceRating === null),
    ).toBe(true);
    const duplicate = { ...season1, Episodes: [season1.Episodes[0], season1.Episodes[0]] };
    const rejected = await new OmdbEpisodeRatings({
      apiKey: 'private-key',
      fetchFn: async () => new Response(JSON.stringify(duplicate)),
    }).enrich(detail());
    expect(rejected.episodeRatings?.status).toBe('unavailable');
  });

  test('skips requests without a valid IMDb series ID or when cancelled', async () => {
    const fetchFn = jest.fn<ReturnType<FetchLike>, Parameters<FetchLike>>(fetchSeasons);
    const ratings = new OmdbEpisodeRatings({ apiKey: 'private-key', fetchFn });
    const result = await ratings.enrich({ ...detail(), externalIds: [] });
    expect(result.episodeRatings?.status).toBe('unavailable');
    expect(result.units.every((unit) => unit.sourceRating?.provider === 'tmdb')).toBe(true);
    const controller = new AbortController();
    controller.abort();
    await ratings.enrich(detail(), controller.signal);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  test('respects disabled rating policy before sending requests to OMDb', async () => {
    const fetchFn = jest.fn<ReturnType<FetchLike>, Parameters<FetchLike>>(fetchSeasons);
    const deps = dependencies(new OmdbEpisodeRatings({ apiKey: 'private-key', fetchFn }));
    const base = DEFAULT_PROVIDER_POLICIES.prototype;
    const response = await handleCatalogRequest(
      new Request('https://catalog.invalid/v1/media/show-1?episodeRatings=imdb'),
      {
        ...deps,
        policies: {
          tmdb: {
            ...base,
            provider: 'tmdb',
            fieldCapabilities: { ...base.fieldCapabilities, ratings: 'disabled' },
          },
        },
      },
    );
    expect(response.status).toBe(200);
    expect(fetchFn).not.toHaveBeenCalled();
  });
});
