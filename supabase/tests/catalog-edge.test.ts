import { z } from 'zod';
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
  TMDB_ATTRIBUTION_TEXT,
  TmdbProvider,
  type CanonicalMediaDetail,
  type CanonicalMediaItem,
  type FetchLike,
  type ProviderPolicy,
} from '../functions/_shared/catalog/index';

const listResponseSchema = z.object({
  items: z.array(z.unknown()),
  nextCursor: z.string().nullable(),
  freshness: z.string(),
  partial: z.boolean(),
  noStore: z.boolean(),
});
import {
  handleCatalogRequest,
  type CatalogIndexRepository,
} from '../functions/catalog-api/handler';
import {
  computeCanonicalContentHash,
  runCatalogWorkerJob,
  type CatalogWorkerStore,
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
    policyVersion: 2,
    expiresAt: null,
    attribution: TMDB_ATTRIBUTION_TEXT,
    isTombstoned: false,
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

describe('catalog-api handler', () => {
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
    const parsedPage1 = listResponseSchema.parse(await page1Res.json());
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
  });

  it('performs single-provider live search fallback, enforces no-store policy, and degrades to partial on 429', async () => {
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
    const liveData = listResponseSchema.parse(await liveRes.json());
    expect(liveData.freshness).toBe('live');
    expect(liveData.noStore).toBe(true);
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
    const partialData = listResponseSchema.parse(await partialRes.json());
    expect(partialData.partial).toBe(true);
    expect(partialData.items).toHaveLength(1);
  });
});

describe('catalog-worker execution, retries, DLQ, and policy purge', () => {
  it('skips unchanged items via content hash and advances checkpoint atomically', async () => {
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
    const store: CatalogWorkerStore = {
      async getCheckpoint() {
        return null;
      },
      async getExistingContentHashes() {
        return { '101': firstItemHash };
      },
      async commitDiscoverBatchWithCheckpoint({ items, checkpoint }) {
        committedCheckpoints.push(checkpoint);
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
  });

  it('schedules retry on 429/transient errors, dead-letters permanent/exhausted errors, and executes policy purge', async () => {
    const deadLetters: DeadLetterJobInput[] = [];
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
        if (url.includes('/movie/changes')) {
          return new Response(
            JSON.stringify({ page: 1, total_pages: 1, results: [{ id: 550, adult: false }] }),
            { status: 200 },
          );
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
  });
});

export type { CanonicalMediaDetail };
