import {
  catalogMediaDetailSchema,
  createAppError,
  type CatalogMediaDetail,
  type CatalogMediaItem,
  type PrimaryMediaKind,
} from '@/types';
import type { AppConfig } from '@/lib/config';
import {
  setBetaTelemetryOptIn,
  setObservabilitySink,
} from '@/lib/observability';
import {
  MisconfiguredCatalogRepository,
  resolveAppErrorTranslation,
  resolveCatalogRepositoryForConfig,
} from './catalog-context';
import { isLatinScriptTitle } from './normalizer';
import { RemoteCatalogRepository } from './remote-catalog-repository';
import {
  PROTOTYPE_CATALOG_DETAILS,
  PROTOTYPE_CATALOG_ITEMS,
  TMDB_ATTRIBUTION,
  applyTombstoneToMediaDetail,
  createFallbackCatalogRepository,
  createHomeShelvesQueryKey,
  createLiveProviderCapabilities,
  createMediaDetailsQueryKey,
  createPrototypeCatalogRepository,
  createRemoteCatalogRepository,
  deduplicateCatalogItems,
  extractAppError,
  getCategoryAvailability,
  getProviderAttributions,
  normalizeCatalogText,
  parseRetryAfterHeader,
  resolveMediaOverview,
  resolveMediaTitle,
} from './core';

function createMockResponse(options: {
  readonly status: number;
  readonly body: unknown;
  readonly headers?: Readonly<Record<string, string>>;
}): Response {
  const headers = new Headers(options.headers);
  if (!headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }
  return new Response(JSON.stringify(options.body), {
    status: options.status,
    headers,
  });
}

describe('catalog prototype dataset and normalizer', () => {
  test('all prototype items satisfy Zod schema and cover all 6 primary categories', () => {
    expect(PROTOTYPE_CATALOG_DETAILS.length).toBeGreaterThanOrEqual(15);
    const categories = new Set<PrimaryMediaKind>();

    for (const detail of PROTOTYPE_CATALOG_DETAILS) {
      const parsed = catalogMediaDetailSchema.safeParse(detail);
      expect(parsed.success).toBe(true);
      expect(detail.isPrototype).toBe(true);
      expect(detail.provider).toBe('prototype');
      if (
        detail.kind === 'movie' ||
        detail.kind === 'series' ||
        detail.kind === 'anime' ||
        detail.kind === 'manga' ||
        detail.kind === 'manhwa' ||
        detail.kind === 'manhua'
      ) {
        categories.add(detail.kind);
      }
    }

    expect(Array.from(categories).sort()).toEqual([
      'anime',
      'manga',
      'manhua',
      'manhwa',
      'movie',
      'series',
    ]);
  });

  test('prototype dataset contains required tracking edge-case fixtures', () => {
    const movie100 = PROTOTYPE_CATALOG_DETAILS.find((item) => item.id === 'proto-movie-istanbul-100');
    expect(movie100?.runtimeMinutes).toBe(100);

    const singleCharMovie = PROTOTYPE_CATALOG_DETAILS.find((item) => item.titles.original === 'M');
    expect(singleCharMovie?.kind).toBe('movie');

    const animeMovie = PROTOTYPE_CATALOG_DETAILS.find(
      (item) => item.kind === 'anime' && item.trackingFormat === 'movie',
    );
    expect(animeMovie).toBeDefined();

    const galata = PROTOTYPE_CATALOG_DETAILS.find((item) => item.id === 'proto-series-galata');
    expect(galata?.releaseStatus).toBe('ongoing');
    expect(galata?.totalUnits).toBeNull();
    expect(galata?.seasons.length).toBeGreaterThanOrEqual(2);
    expect(galata?.units.some((unit) => unit.isSpecial)).toBe(true);
    expect(galata?.units.some((unit) => !unit.isReleased)).toBe(true);
    expect(galata?.units.some((unit) => unit.runtimeMinutes === null)).toBe(true);

    const inkBlade = PROTOTYPE_CATALOG_DETAILS.find((item) => item.id === 'proto-manga-ink-blade');
    const chapterLabels = (inkBlade?.units ?? [])
      .filter((unit) => unit.unitType === 'chapter')
      .map((unit) => unit.numberLabel);
    expect(chapterLabels).toEqual(['1', '2', '12', '12.5', '13', '13.5']);
    expect(inkBlade?.units.some((unit) => unit.unitType === 'volume')).toBe(true);

    const crimsonLedger = PROTOTYPE_CATALOG_DETAILS.find(
      (item) => item.id === 'proto-manhwa-crimson-ledger',
    );
    expect(crimsonLedger?.kind).toBe('manhwa');
    expect(crimsonLedger?.units).toEqual([]);
    expect(crimsonLedger?.totalUnits).toBeNull();
  });

  test('normalizes Turkish I/İ/ı/i, diacritics, and preserves Korean/Japanese scripts', () => {
    expect(normalizeCatalogText('  İSTANBUL   Işıkları ')).toBe('istanbul isiklari');
    expect(normalizeCatalogText('I\u0307stanbul')).toBe('istanbul');
    expect(normalizeCatalogText('Kızıl Yıldız: Étoile')).toBe('kizil yildiz: etoile');
    expect(normalizeCatalogText('Şehir Üçüncü Öykü Çığlık')).toBe('sehir ucuncu oyku ciglik');
    expect(normalizeCatalogText('紅の時計塔')).toBe('紅の時計塔');
    expect(normalizeCatalogText('흑요석의 탑')).toBe('흑요석의 탑');
  });

  test('resolves localized titles and overviews with contentLanguage fallback', () => {
    const titles = { tr: 'Galata Şifreleri', en: 'Ciphers of Galata', original: 'Galata Şifreleri' };
    expect(resolveMediaTitle(titles, 'tr')).toBe('Galata Şifreleri');
    expect(resolveMediaTitle(titles, 'en')).toBe('Ciphers of Galata');
    expect(resolveMediaTitle({ original: '紅の時計塔' }, 'tr')).toBe('紅の時計塔');
    expect(resolveMediaOverview({ en: 'English only' }, 'tr')).toBe('English only');
    expect(resolveMediaOverview({}, 'en')).toBeNull();
  });

  test('detects Latin script titles and avoids native CJK/Hangul for manga, manhwa, and manhua', () => {
    expect(isLatinScriptTitle('Solo Leveling')).toBe(true);
    expect(isLatinScriptTitle('Na Honjaman Lebel-eop')).toBe(true);
    expect(isLatinScriptTitle('Yalnız Seviyeleme')).toBe(true);
    expect(isLatinScriptTitle('나 혼자만 레벨업')).toBe(false);
    expect(isLatinScriptTitle('鬼滅の刃')).toBe(false);
    expect(isLatinScriptTitle('全职高手')).toBe(false);
    expect(isLatinScriptTitle('1984')).toBe(false);
    expect(isLatinScriptTitle('   ')).toBe(false);

    const manhwaTitles = { en: 'Solo Leveling', original: '나 혼자만 레벨업' };
    const manhwaAliases = ['나 혼자만 레벨업', 'Na Honjaman Lebel-eop', 'Solo Leveling'];
    expect(
      resolveMediaTitle(manhwaTitles, 'tr', { kind: 'manhwa', aliases: manhwaAliases }),
    ).toBe('Solo Leveling');
    expect(
      resolveMediaTitle(manhwaTitles, 'en', { kind: 'manhwa', aliases: manhwaAliases }),
    ).toBe('Solo Leveling');
    expect(
      resolveMediaTitle(manhwaTitles, 'original', { kind: 'manhwa', aliases: manhwaAliases }),
    ).toBe('Na Honjaman Lebel-eop');

    const mangaRomanizedOnly = { original: '鬼滅の刃' };
    expect(
      resolveMediaTitle(mangaRomanizedOnly, 'tr', {
        kind: 'manga',
        aliases: ['鬼滅の刃', 'Kimetsu no Yaiba'],
      }),
    ).toBe('Kimetsu no Yaiba');
    expect(
      resolveMediaTitle(mangaRomanizedOnly, 'original', {
        kind: 'manga',
        aliases: ['鬼滅の刃', 'Kimetsu no Yaiba'],
      }),
    ).toBe('Kimetsu no Yaiba');

    const manhuaWithTurkish = {
      tr: 'Kralın Avatarı',
      en: "The King's Avatar",
      original: '全职高手',
    };
    expect(
      resolveMediaTitle(manhuaWithTurkish, 'tr', {
        kind: 'manhua',
        aliases: ['全职高手', 'Quan Zhi Gao Shou'],
      }),
    ).toBe('Kralın Avatarı');
    expect(
      resolveMediaTitle(manhuaWithTurkish, 'en', {
        kind: 'manhua',
        aliases: ['全职高手', 'Quan Zhi Gao Shou'],
      }),
    ).toBe("The King's Avatar");
    expect(
      resolveMediaTitle(manhuaWithTurkish, 'original', {
        kind: 'manhua',
        aliases: ['全职高手', 'Quan Zhi Gao Shou'],
      }),
    ).toBe('Quan Zhi Gao Shou');

    expect(
      resolveMediaTitle({ en: 'Solo Leveling', original: '나 혼자만 레벨업' }, 'original', {
        kind: 'manhwa',
        aliases: ['나 혼자만 레벨업'],
      }),
    ).toBe('Solo Leveling');
    expect(
      resolveMediaTitle({ original: '나 혼자만 레벨업' }, 'tr', {
        kind: 'manhwa',
        aliases: [],
      }),
    ).toBe('나 혼자만 레벨업');
  });

  test('deduplicates catalog items preserving first occurrence', () => {
    const first = PROTOTYPE_CATALOG_ITEMS[0];
    const second = PROTOTYPE_CATALOG_ITEMS[1];
    expect(first).toBeDefined();
    expect(second).toBeDefined();
    if (first === undefined || second === undefined) {
      return;
    }
    const result = deduplicateCatalogItems([first, second, first, second]);
    expect(result.map((item) => item.id)).toEqual([first.id, second.id]);
  });
});

describe('PrototypeCatalogRepository', () => {
  test('deduplicates items inside shelves and isolates partial shelf failures', async () => {
    const duplicateItem = PROTOTYPE_CATALOG_DETAILS[0];
    expect(duplicateItem).toBeDefined();
    const extraDetails: readonly CatalogMediaDetail[] =
      duplicateItem !== undefined ? [duplicateItem] : [];

    const repo = createPrototypeCatalogRepository({
      failShelfIds: ['trending', 'category-manga'],
      extraDetails,
    });

    const response = await repo.getHomeShelves({
      contentLanguage: 'tr',
      region: 'TR',
    });

    expect(response.partial).toBe(true);
    expect(response.failedShelfIds).toEqual(['trending', 'category-manga']);
    expect(response.shelves.some((shelf) => shelf.id === 'popular')).toBe(true);
    expect(response.shelves.some((shelf) => shelf.id === 'top-rated')).toBe(true);
    expect(response.shelves.some((shelf) => shelf.id === 'category-movie')).toBe(true);
    expect(response.shelves.some((shelf) => shelf.id === 'trending')).toBe(false);

    const popularIdx = response.shelves.findIndex((shelf) => shelf.id === 'popular');
    const topRatedIdx = response.shelves.findIndex((shelf) => shelf.id === 'top-rated');
    expect(topRatedIdx).toBe(popularIdx + 1);
    const topRatedShelf = response.shelves[topRatedIdx];
    expect(topRatedShelf?.titleKey).toBe('catalog.shelves.topRated');
    expect(topRatedShelf?.sort).toBe('topRated');
    expect(topRatedShelf?.category).toBeNull();
    expect(topRatedShelf?.timeWindow).toBe('all');

    for (const shelf of response.shelves) {
      const ids = shelf.items.map((item) => item.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  test('handles source takedown tombstones and expired items cleanly', async () => {
    const repo = createPrototypeCatalogRepository({
      tombstonedMediaIds: ['proto-movie-istanbul-100'],
      expiredMediaIds: ['proto-series-galata'],
    });

    const home = await repo.getHomeShelves({ contentLanguage: 'tr', region: 'TR' });
    const allHomeIds = [
      ...home.featured.map((item) => item.id),
      ...home.shelves.flatMap((shelf) => shelf.items.map((item) => item.id)),
    ];
    expect(allHomeIds).not.toContain('proto-movie-istanbul-100');
    expect(allHomeIds).not.toContain('proto-series-galata');

    const searchRes = await repo.search({
      query: 'Istanbul',
      category: 'all',
      cursor: null,
      contentLanguage: 'tr',
      region: 'TR',
    });
    expect(searchRes.items.map((item) => item.id)).not.toContain('proto-movie-istanbul-100');

    const tombstonedDetail = await repo.getMediaDetails({
      mediaId: 'proto-movie-istanbul-100',
      contentLanguage: 'tr',
      region: 'TR',
    });
    expect(tombstonedDetail.item.isTombstoned).toBe(true);
    expect(tombstonedDetail.item.posterUrl).toBeNull();
    expect(tombstonedDetail.item.backdropUrl).toBeNull();
    expect(tombstonedDetail.item.overview).toEqual({});
    expect(tombstonedDetail.item.sourceRating).toBeNull();
    expect(tombstonedDetail.item.externalIds).toEqual([]);
    expect(tombstonedDetail.item.attribution).toBeNull();
    expect(tombstonedDetail.item.id).toBe('proto-movie-istanbul-100');

    const expiredDetail = await repo.getMediaDetails({
      mediaId: 'proto-series-galata',
      contentLanguage: 'tr',
      region: 'TR',
    });
    expect(expiredDetail.item.isTombstoned).toBe(true);
    expect(expiredDetail.item.posterUrl).toBeNull();
    expect(expiredDetail.item.units.every((unit) => unit.overview === null && unit.title === null)).toBe(
      true,
    );
  });

  test('supports AbortSignal cancellation, 429 rate limits, and offline faults', async () => {
    const slowRepo = createPrototypeCatalogRepository({ delayMs: 200 });
    const controller = new AbortController();
    const promise = slowRepo.search({
      query: 'Galata',
      category: 'all',
      cursor: null,
      contentLanguage: 'tr',
      region: 'TR',
      signal: controller.signal,
    });
    controller.abort();

    await expect(promise).rejects.toMatchObject({
      appError: { kind: 'aborted', retryable: false },
    });

    const rateLimitedRepo = createPrototypeCatalogRepository({
      rateLimitError: { retryAfterSeconds: 45 },
    });
    await expect(
      rateLimitedRepo.getHomeShelves({ contentLanguage: 'en', region: 'US' }),
    ).rejects.toMatchObject({
      appError: { kind: 'rateLimited', retryAfterSeconds: 45, retryable: true },
    });

    const offlineRepo = createPrototypeCatalogRepository({ offline: true });
    await expect(
      offlineRepo.getHomeShelves({ contentLanguage: 'en', region: 'US' }),
    ).rejects.toMatchObject({
      appError: { kind: 'network', retryable: true },
    });
  });

  test('applyTombstoneToMediaDetail strips unit descriptions while keeping unit IDs', () => {
    const galata = PROTOTYPE_CATALOG_DETAILS.find((item) => item.id === 'proto-series-galata');
    expect(galata).toBeDefined();
    if (galata === undefined) {
      return;
    }
    const stripped = applyTombstoneToMediaDetail(galata);
    expect(stripped.isTombstoned).toBe(true);
    expect(stripped.units.length).toBe(galata.units.length);
    expect(stripped.units.every((unit) => unit.providerUnitId === null && unit.overview === null)).toBe(
      true,
    );
  });
});

describe('RemoteCatalogRepository and FallbackCatalogRepository', () => {
  test('parses valid shelves while isolating malformed shelves and enforcing no-store header', async () => {
    const sampleItem = PROTOTYPE_CATALOG_ITEMS[0];
    expect(sampleItem).toBeDefined();
    if (sampleItem === undefined) {
      return;
    }

    const fetchMock: typeof fetch = async () =>
      createMockResponse({
        status: 200,
        headers: { 'Cache-Control': 'private, no-store' },
        body: {
          featured: [sampleItem, sampleItem],
          shelves: [
            {
              id: 'popular',
              titleKey: 'catalog.shelves.popular',
              category: null,
              sort: 'popular',
              items: [sampleItem, sampleItem],
              partial: false,
              provider: 'tmdb',
              timeWindow: 'all',
            },
            {
              id: 'corrupted-anime',
              items: 'not-an-array',
            },
          ],
          partial: false,
          failedShelfIds: [],
          freshness: {
            source: 'live',
            fetchedAt: '2026-11-25T10:00:00.000Z',
            expiresAt: '2026-11-25T11:00:00.000Z',
            stale: false,
            noStore: false,
          },
        },
      });

    const repo = createRemoteCatalogRepository({
      baseUrl: 'https://api.mangux.invalid/',
      fetchImpl: fetchMock,
    });

    const response = await repo.getHomeShelves({ contentLanguage: 'en', region: 'US' });
    expect(response.partial).toBe(true);
    expect(response.failedShelfIds).toEqual(['corrupted-anime']);
    expect(response.featured).toHaveLength(1);
    expect(response.shelves).toHaveLength(1);
    expect(response.shelves[0]?.items).toHaveLength(1);
    expect(response.freshness.noStore).toBe(true);
    expect(response.freshness.expiresAt).toBeNull();
  });

  test('hydrates sparse remote home shelves via /v1/discover, deduplicates items, backfills backdrop featured items, and propagates noStore', async () => {
    const baseItem = PROTOTYPE_CATALOG_ITEMS[0];
    expect(baseItem).toBeDefined();
    if (baseItem === undefined) {
      return;
    }

    const makeRemoteItem = (
      id: string,
      kind: 'movie' | 'series',
      backdropUrl: string | null,
    ): CatalogMediaItem => ({
      ...baseItem,
      id,
      kind,
      trackingFormat: kind === 'movie' ? 'movie' : 'episode',
      provider: 'tmdb',
      isPrototype: false,
      backdropUrl,
      titles: { tr: `Başlık ${id}`, en: `Title ${id}`, original: `Title ${id}` },
    });

    const movie1 = makeRemoteItem('tmdb:movie:1', 'movie', null);
    const movie2 = makeRemoteItem('tmdb:movie:2', 'movie', 'https://image.tmdb.org/t/p/w780/m2.jpg');
    const movie3 = makeRemoteItem('tmdb:movie:3', 'movie', 'https://image.tmdb.org/t/p/w780/m3.jpg');
    const movie4 = makeRemoteItem('tmdb:movie:4', 'movie', null);
    const series1 = makeRemoteItem('tmdb:tv:1', 'series', 'https://image.tmdb.org/t/p/w780/s1.jpg');
    const series2 = makeRemoteItem('tmdb:tv:2', 'series', 'https://image.tmdb.org/t/p/w780/s2.jpg');
    const top1 = makeRemoteItem('tmdb:movie:99', 'movie', 'https://image.tmdb.org/t/p/w780/top1.jpg');

    const requestedUrls: string[] = [];
    const fetchMock: typeof fetch = async (input) => {
      const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      requestedUrls.push(urlStr);
      const url = new URL(urlStr);

      if (url.pathname === '/v1/home') {
        return createMockResponse({
          status: 200,
          body: {
            featured: [movie1],
            shelves: [
              {
                id: 'index:movie:popular',
                titleKey: 'catalog.shelves.movies',
                category: 'movie',
                sort: 'popular',
                items: [movie1, movie2],
                partial: false,
                provider: 'tmdb',
                timeWindow: null,
              },
            ],
            partial: false,
            failedShelfIds: [],
            freshness: {
              source: 'index',
              fetchedAt: '2026-11-25T10:00:00.000Z',
              expiresAt: '2026-11-25T11:00:00.000Z',
              stale: false,
              noStore: false,
            },
          },
        });
      }

      const sort = url.searchParams.get('sort');
      const kind = url.searchParams.get('kind');
      if (url.pathname === '/v1/discover' && sort === 'trending' && kind === null) {
        return createMockResponse({
          status: 200,
          body: {
            items: [movie2, series1],
            nextCursor: null,
            totalEstimate: 2,
            partial: false,
            failedProviders: [],
            freshness: {
              source: 'live',
              fetchedAt: '2026-11-25T10:00:00.000Z',
              expiresAt: '2026-11-25T11:00:00.000Z',
              stale: false,
              noStore: false,
            },
          },
        });
      }
      if (url.pathname === '/v1/discover' && kind === 'movie' && sort === 'popular') {
        return createMockResponse({
          status: 200,
          body: {
            items: [movie2, movie3, movie4],
            nextCursor: null,
            totalEstimate: 3,
            partial: false,
            failedProviders: [],
            freshness: {
              source: 'live',
              fetchedAt: '2026-11-25T10:00:00.000Z',
              expiresAt: '2026-11-25T11:00:00.000Z',
              stale: false,
              noStore: false,
            },
          },
        });
      }
      if (url.pathname === '/v1/discover' && kind === 'series' && sort === 'popular') {
        return createMockResponse({
          status: 200,
          headers: { 'Cache-Control': 'no-store' },
          body: {
            items: [series1, series2],
            nextCursor: null,
            totalEstimate: 2,
            partial: false,
            failedProviders: [],
            freshness: {
              source: 'live',
              fetchedAt: '2026-11-25T10:00:00.000Z',
              expiresAt: null,
              stale: false,
              noStore: true,
            },
          },
        });
      }
      if (url.pathname === '/v1/discover' && sort === 'topRated' && kind === null) {
        return createMockResponse({
          status: 200,
          body: {
            items: [top1],
            nextCursor: null,
            totalEstimate: 1,
            partial: false,
            failedProviders: [],
            freshness: {
              source: 'live',
              fetchedAt: '2026-11-25T10:00:00.000Z',
              expiresAt: '2026-11-25T11:00:00.000Z',
              stale: false,
              noStore: false,
            },
          },
        });
      }
      return createMockResponse({ status: 404, body: { code: 'not_found' } });
    };

    const repo = createRemoteCatalogRepository({
      baseUrl: 'https://api.mangux.invalid',
      capabilities: createLiveProviderCapabilities({ tmdbMode: 'index' }),
      fetchImpl: fetchMock,
    });

    const response = await repo.getHomeShelves({ contentLanguage: 'tr', region: 'TR' });

    expect(requestedUrls.some((entry) => entry.includes('/v1/discover'))).toBe(true);
    expect(response.shelves.map((shelf) => shelf.id)).toEqual([
      'trending',
      'index:movie:popular',
      'discover:series:popular',
      'top-rated',
    ]);
    const movieShelf = response.shelves.find((shelf) => shelf.id === 'index:movie:popular');
    expect(movieShelf?.items.map((item) => item.id)).toEqual([
      'tmdb:movie:1',
      'tmdb:movie:2',
      'tmdb:movie:3',
      'tmdb:movie:4',
    ]);
    expect(response.featured).toHaveLength(5);
    expect(response.featured[0]?.id).toBe('tmdb:movie:1');
    expect(
      response.featured.slice(1).every((item) => item.backdropUrl !== null),
    ).toBe(true);
    expect(response.freshness.noStore).toBe(true);
    expect(response.freshness.expiresAt).toBeNull();
  });

  test('skips supplemental /v1/discover when remote home is already populated and tolerates partial discover failures', async () => {
    const baseItem = PROTOTYPE_CATALOG_ITEMS[0];
    expect(baseItem).toBeDefined();
    if (baseItem === undefined) {
      return;
    }

    const buildSix = (prefix: string, kind: 'movie' | 'series'): CatalogMediaItem[] =>
      Array.from({ length: 6 }, (_, index): CatalogMediaItem => ({
        ...baseItem,
        id: `${prefix}:${index + 1}`,
        kind,
        trackingFormat: kind === 'movie' ? 'movie' : 'episode',
        provider: 'tmdb',
        isPrototype: false,
      }));

    const fullRequests: string[] = [];
    const fullRepo = createRemoteCatalogRepository({
      baseUrl: 'https://api.mangux.invalid',
      capabilities: createLiveProviderCapabilities({ tmdbMode: 'index' }),
      fetchImpl: async (input) => {
        const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        fullRequests.push(urlStr);
        return createMockResponse({
          status: 200,
          body: {
            featured: buildSix('feat', 'movie').slice(0, 3),
            shelves: [
              {
                id: 'trending',
                titleKey: 'catalog.shelves.trending',
                category: null,
                sort: 'trending',
                items: buildSix('tr', 'movie'),
                partial: false,
                provider: 'tmdb',
                timeWindow: 'week',
              },
              {
                id: 'index:movie:popular',
                titleKey: 'catalog.shelves.movies',
                category: 'movie',
                sort: 'popular',
                items: buildSix('mv', 'movie'),
                partial: false,
                provider: 'tmdb',
                timeWindow: null,
              },
              {
                id: 'index:series:popular',
                titleKey: 'catalog.shelves.series',
                category: 'series',
                sort: 'popular',
                items: buildSix('tv', 'series'),
                partial: false,
                provider: 'tmdb',
                timeWindow: null,
              },
              {
                id: 'top-rated',
                titleKey: 'catalog.shelves.topRated',
                category: null,
                sort: 'topRated',
                items: buildSix('top', 'movie'),
                partial: false,
                provider: 'tmdb',
                timeWindow: 'all',
              },
            ],
            partial: false,
            failedShelfIds: [],
            freshness: {
              source: 'index',
              fetchedAt: '2026-11-25T10:00:00.000Z',
              expiresAt: '2026-11-25T11:00:00.000Z',
              stale: false,
              noStore: false,
            },
          },
        });
      },
    });

    const fullHome = await fullRepo.getHomeShelves({ contentLanguage: 'en', region: 'US' });
    expect(fullRequests).toHaveLength(1);
    expect(fullHome.shelves).toHaveLength(4);

    const degradedRepo = createRemoteCatalogRepository({
      baseUrl: 'https://api.mangux.invalid',
      capabilities: createLiveProviderCapabilities({ tmdbMode: 'index' }),
      fetchImpl: async (input) => {
        const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        if (urlStr.includes('/v1/home')) {
          return createMockResponse({
            status: 200,
            body: {
              featured: [],
              shelves: [
                {
                  id: 'index:movie:popular',
                  titleKey: 'catalog.shelves.movies',
                  category: 'movie',
                  sort: 'popular',
                  items: [baseItem],
                  partial: false,
                  provider: 'tmdb',
                  timeWindow: null,
                },
              ],
              partial: false,
              failedShelfIds: [],
              freshness: {
                source: 'index',
                fetchedAt: '2026-11-25T10:00:00.000Z',
                expiresAt: '2026-11-25T11:00:00.000Z',
                stale: false,
                noStore: false,
              },
            },
          });
        }
        return createMockResponse({ status: 500, body: { code: 'upstream_error' } });
      },
    });

    const degradedHome = await degradedRepo.getHomeShelves({ contentLanguage: 'en', region: 'US' });
    expect(degradedHome.shelves).toHaveLength(1);
    expect(degradedHome.shelves[0]?.id).toBe('index:movie:popular');
    expect(degradedHome.featured).toHaveLength(1);
  });

  test('maps 429 Retry-After, timeout, and provider_disabled responses to typed AppError', async () => {
    const now = new Date('2026-11-25T12:00:00.000Z');
    expect(parseRetryAfterHeader('30', now)).toBe(30);
    expect(parseRetryAfterHeader('Wed, 25 Nov 2026 12:01:00 GMT', now)).toBe(60);
    expect(parseRetryAfterHeader(null, now)).toBeNull();

    const rateLimitedRepo = createRemoteCatalogRepository({
      baseUrl: 'https://api.mangux.invalid',
      now: () => now,
      fetchImpl: async () =>
        createMockResponse({
          status: 429,
          headers: { 'Retry-After': '120' },
          body: { code: 'rate_limited' },
        }),
    });

    await expect(
      rateLimitedRepo.search({
        query: 'Galata',
        category: 'all',
        cursor: null,
        contentLanguage: 'tr',
        region: 'TR',
      }),
    ).rejects.toMatchObject({
      appError: { kind: 'rateLimited', retryAfterSeconds: 120, retryable: true },
    });

    const disabledRepo = createRemoteCatalogRepository({
      baseUrl: 'https://api.mangux.invalid',
      fetchImpl: async () =>
        createMockResponse({
          status: 503,
          body: { code: 'provider_disabled', provider: 'tmdb' },
        }),
    });

    await expect(
      disabledRepo.getMediaDetails({
        mediaId: 'proto-movie-istanbul-100',
        contentLanguage: 'tr',
        region: 'TR',
      }),
    ).rejects.toMatchObject({
      appError: { kind: 'providerDisabled', provider: 'tmdb', retryable: false },
    });

    const timeoutRepo = createRemoteCatalogRepository({
      baseUrl: 'https://api.mangux.invalid',
      timeoutMs: 25,
      fetchImpl: (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new Error('Aborted by timeout'));
          });
        }),
    });

    await expect(
      timeoutRepo.getHomeShelves({ contentLanguage: 'tr', region: 'TR' }),
    ).rejects.toMatchObject({
      appError: { kind: 'timeout', retryable: true },
    });
  });

  test('FallbackCatalogRepository falls back on network failure but propagates aborts', async () => {
    const primary = createRemoteCatalogRepository({
      baseUrl: 'https://api.mangux.invalid',
      fetchImpl: async () => {
        throw new Error('offline');
      },
    });
    const fallback = createPrototypeCatalogRepository();
    const resilient = createFallbackCatalogRepository({ primary, fallback });

    const home = await resilient.getHomeShelves({ contentLanguage: 'tr', region: 'TR' });
    expect(home.freshness.source).toBe('prototype');
    expect(home.shelves.length).toBeGreaterThan(0);

    const abortController = new AbortController();
    abortController.abort();
    try {
      await resilient.getHomeShelves({
        contentLanguage: 'tr',
        region: 'TR',
        signal: abortController.signal,
      });
      throw new Error('Expected abort error');
    } catch (error) {
      expect(extractAppError(error).kind).toBe('aborted');
    }
  });

  test('sends canonical Edge v1 params, Authorization Bearer header, and apikey header', async () => {
    const sampleItem = PROTOTYPE_CATALOG_ITEMS[0];
    expect(sampleItem).toBeDefined();
    if (sampleItem === undefined) {
      return;
    }

    const capturedRequests: Array<{ url: string; headers: Headers }> = [];
    const fetchMock: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      capturedRequests.push({
        url,
        headers: new Headers(init?.headers),
      });
      if (url.includes('/v1/home')) {
        return createMockResponse({
          status: 200,
          body: {
            featured: [],
            shelves: [],
            partial: false,
            failedShelfIds: [],
            freshness: {
              source: 'live',
              fetchedAt: '2026-11-25T10:00:00.000Z',
              expiresAt: '2026-11-25T11:00:00.000Z',
              stale: false,
              noStore: false,
            },
          },
        });
      }
      return createMockResponse({
        status: 200,
        body: {
          items: [sampleItem],
          nextCursor: null,
          totalEstimate: 1,
          partial: false,
          failedProviders: [],
          freshness: {
            source: 'live',
            fetchedAt: '2026-11-25T10:00:00.000Z',
            expiresAt: '2026-11-25T11:00:00.000Z',
            stale: false,
            noStore: false,
          },
        },
      });
    };

    const repo = createRemoteCatalogRepository({
      baseUrl: 'https://api.mangux.invalid',
      apiKey: 'sb_publishable_test_key',
      fetchImpl: fetchMock,
    });

    await repo.getDiscoverPage({
      category: 'all',
      genre: null,
      year: null,
      sort: 'popular',
      cursor: null,
      pageSize: 24,
      contentLanguage: 'original',
      region: 'TR',
    });

    await repo.search({
      query: 'Galata',
      category: 'series',
      cursor: null,
      pageSize: 15,
      contentLanguage: 'tr',
      region: 'TR',
    });

    await repo.getHomeShelves({
      contentLanguage: 'en',
      region: 'US',
    });

    expect(capturedRequests).toHaveLength(3);

    const discoverUrl = new URL(capturedRequests[0]?.url ?? '');
    expect(discoverUrl.pathname).toBe('/v1/discover');
    expect(discoverUrl.searchParams.get('locale')).toBe('en');
    expect(discoverUrl.searchParams.get('titlePreference')).toBe('original');
    expect(discoverUrl.searchParams.has('kind')).toBe(false);
    expect(discoverUrl.searchParams.has('category')).toBe(false);
    expect(discoverUrl.searchParams.get('limit')).toBe('24');
    expect(discoverUrl.searchParams.has('pageSize')).toBe(false);
    expect(capturedRequests[0]?.headers.get('apikey')).toBe('sb_publishable_test_key');
    expect(capturedRequests[0]?.headers.get('authorization')).toBe('Bearer sb_publishable_test_key');

    const searchUrl = new URL(capturedRequests[1]?.url ?? '');
    expect(searchUrl.pathname).toBe('/v1/search');
    expect(searchUrl.searchParams.get('kind')).toBe('series');
    expect(searchUrl.searchParams.get('locale')).toBe('tr');
    expect(searchUrl.searchParams.has('titlePreference')).toBe(false);
    expect(searchUrl.searchParams.get('limit')).toBe('15');

    const homeUrl = new URL(capturedRequests[2]?.url ?? '');
    expect(homeUrl.pathname).toBe('/v1/home');
    expect(homeUrl.searchParams.get('locale')).toBe('en');
    expect(homeUrl.searchParams.get('region')).toBe('US');
  });

  test('parses both nested and flat remote error payloads', async () => {
    const nestedValidationRepo = createRemoteCatalogRepository({
      baseUrl: 'https://api.mangux.invalid',
      fetchImpl: async () =>
        createMockResponse({
          status: 400,
          body: {
            error: {
              kind: 'validation',
              field: 'q',
              message: 'INVALID_SEARCH_QUERY',
            },
            code: 'invalid_query',
          },
        }),
    });

    await expect(
      nestedValidationRepo.search({
        query: 'x',
        category: 'all',
        cursor: null,
        contentLanguage: 'tr',
        region: 'TR',
      }),
    ).rejects.toMatchObject({
      appError: { kind: 'validation', field: 'q', retryable: false },
    });

    const flatUnsupportedRepo = createRemoteCatalogRepository({
      baseUrl: 'https://api.mangux.invalid',
      fetchImpl: async () =>
        createMockResponse({
          status: 501,
          body: {
            code: 'unsupported_operation',
            provider: 'anilist',
            operation: 'live_search',
            field: null,
          },
        }),
    });

    await expect(
      flatUnsupportedRepo.search({
        query: 'x',
        category: 'anime',
        cursor: null,
        contentLanguage: 'en',
        region: 'US',
      }),
    ).rejects.toMatchObject({
      appError: {
        kind: 'unsupportedOperation',
        provider: 'anilist',
        operation: 'live_search',
        retryable: false,
      },
    });
  });

  test('retries once with cursor=null on 409 stale_cursor_snapshot and returns conflict if it persists', async () => {
    const sampleItem = PROTOTYPE_CATALOG_ITEMS[0];
    expect(sampleItem).toBeDefined();
    if (sampleItem === undefined) {
      return;
    }

    const discoverCursors: Array<string | null> = [];
    const discoverRepo = createRemoteCatalogRepository({
      baseUrl: 'https://api.mangux.invalid',
      fetchImpl: async (input) => {
        const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url);
        const cursor = url.searchParams.get('cursor');
        discoverCursors.push(cursor);
        if (cursor !== null) {
          return createMockResponse({
            status: 409,
            body: { error: { kind: 'validation', message: 'STALE_CURSOR_SNAPSHOT' } },
          });
        }
        return createMockResponse({
          status: 200,
          headers: { 'Cache-Control': 'no-store' },
          body: {
            items: [sampleItem],
            nextCursor: 'next-1',
            totalEstimate: 10,
            partial: false,
            failedProviders: [],
            freshness: {
              source: 'index',
              fetchedAt: '2026-11-25T10:00:00.000Z',
              expiresAt: '2026-11-25T11:00:00.000Z',
              stale: false,
              noStore: false,
            },
          },
        });
      },
    });

    const recovered = await discoverRepo.getDiscoverPage({
      category: 'movie',
      genre: null,
      year: null,
      sort: 'popular',
      cursor: 'stale-cursor-1',
      contentLanguage: 'tr',
      region: 'TR',
    });

    expect(discoverCursors).toEqual(['stale-cursor-1', null]);
    expect(recovered.items).toHaveLength(1);
    expect(recovered.freshness.noStore).toBe(true);
    expect(recovered.freshness.expiresAt).toBeNull();

    let searchAttempts = 0;
    const persistentConflictRepo = createRemoteCatalogRepository({
      baseUrl: 'https://api.mangux.invalid',
      fetchImpl: async () => {
        searchAttempts += 1;
        return createMockResponse({
          status: 409,
          body: { code: 'stale_cursor_snapshot', field: 'cursor' },
        });
      },
    });

    await expect(
      persistentConflictRepo.search({
        query: 'Galata',
        category: 'all',
        cursor: 'stale-cursor-2',
        contentLanguage: 'tr',
        region: 'TR',
      }),
    ).rejects.toMatchObject({
      appError: { kind: 'conflict', field: 'cursor', retryable: false },
    });
    expect(searchAttempts).toBe(2);
  });

  test('resolves MisconfiguredCatalogRepository in staging/production when remote URL missing or prototype set', async () => {
    const baseConfig: AppConfig = {
      appEnv: 'development',
      catalogMode: 'prototype',
      appScheme: 'mangux-dev',
      supabaseUrl: null,
      supabasePublishableKey: null,
      catalogApiUrl: null,
      publicProfileBaseUrl: 'https://mangux.app',
      accountDeletionUrl: 'https://mangux.app/delete-account',
    };

    const devProto = resolveCatalogRepositoryForConfig(baseConfig);
    expect(devProto.mode).toBe('prototype');

    const prodRemote = resolveCatalogRepositoryForConfig({
      ...baseConfig,
      appEnv: 'production',
      catalogMode: 'remote',
      tmdbMode: 'index',
      catalogApiUrl: 'https://catalog.mangux.app',
    });
    expect(prodRemote.mode).toBe('remote');
    expect(prodRemote).not.toBeInstanceOf(MisconfiguredCatalogRepository);
    const prodAvailability = new Map(
      getCategoryAvailability(prodRemote.getProviderCapabilities()).map((entry) => [
        entry.category,
        entry,
      ]),
    );
    expect(prodAvailability.get('movie')?.liveDiscoveryEnabled).toBe(true);
    expect(prodAvailability.get('series')?.liveDiscoveryEnabled).toBe(true);
    expect(prodAvailability.get('anime')?.liveDiscoveryEnabled).toBe(false);
    expect(prodRemote.getAttributions()).toContainEqual(TMDB_ATTRIBUTION);

    const misconfiguredCases: readonly AppConfig[] = [
      { ...baseConfig, appEnv: 'staging', catalogMode: 'prototype', catalogApiUrl: null },
      { ...baseConfig, appEnv: 'production', catalogMode: 'prototype', catalogApiUrl: null },
      { ...baseConfig, appEnv: 'staging', catalogMode: 'remote', catalogApiUrl: null },
      { ...baseConfig, appEnv: 'production', catalogMode: 'remote', catalogApiUrl: null },
    ];

    for (const cfg of misconfiguredCases) {
      const repo = resolveCatalogRepositoryForConfig(cfg);
      expect(repo).toBeInstanceOf(MisconfiguredCatalogRepository);
      await expect(
        repo.getHomeShelves({ contentLanguage: 'tr', region: 'TR' }),
      ).rejects.toMatchObject({
        appError: {
          kind: 'network',
          messageKey: 'errors.catalogUnavailable',
          retryable: true,
        },
      });
    }

    const unavailableError = createAppError({
      kind: 'network',
      messageKey: 'errors.catalogUnavailable',
      retryable: true,
    });
    expect(resolveAppErrorTranslation(unavailableError)).toEqual({ key: 'catalogUnavailable' });
    expect(
      resolveAppErrorTranslation(
        createAppError({ kind: 'network', messageKey: 'errors.networkUnavailable', retryable: true }),
      ),
    ).toEqual({ key: 'network' });
  });
});

describe('provider registry and query key scoping', () => {
  test('runtime capabilities expose a search-only category and update subscribers', async () => {
    const repo = new RemoteCatalogRepository({
      baseUrl: 'https://api.mangux.app',
      capabilities: createLiveProviderCapabilities({ kitsuMode: 'index' }),
      fetchImpl: async () => new Response(JSON.stringify({
        providers: { tmdb: 'disabled', anilist: 'disabled', kitsu: 'index', mal: 'disabled', mangaupdates: 'disabled' },
        operations: [{ provider: 'kitsu', searchKinds: ['manga'], discoveryKinds: [], detailKinds: ['manga'] }],
      }), { status: 200 }),
    });
    let notificationCount = 0;
    repo.subscribeProviderCapabilities(() => { notificationCount += 1; });
    await repo.refreshProviderCapabilities();
    const manga = getCategoryAvailability(repo.getProviderCapabilities()).find((entry) => entry.category === 'manga');
    expect(notificationCount).toBe(1);
    expect(manga?.searchEnabled).toBe(true);
    expect(manga?.liveDiscoveryEnabled).toBe(false);
    expect(manga?.supportedSorts).toEqual([]);
  });

  test('legacy runtime capabilities keep the known TMDB-only scope', async () => {
    const repo = new RemoteCatalogRepository({
      baseUrl: 'https://api.mangux.app',
      capabilities: createLiveProviderCapabilities({ tmdbMode: 'index' }),
      fetchImpl: async () => new Response(JSON.stringify({
        providers: { tmdb: 'index', anilist: 'disabled', kitsu: 'disabled', mal: 'disabled', mangaupdates: 'disabled' },
      }), { status: 200 }),
    });
    await repo.refreshProviderCapabilities();
    const availability = new Map(getCategoryAvailability(repo.getProviderCapabilities()).map((entry) => [entry.category, entry]));
    expect(availability.get('movie')?.searchEnabled).toBe(true);
    expect(availability.get('series')?.searchEnabled).toBe(true);
    expect(availability.get('manga')?.searchEnabled).toBe(false);
    expect(availability.get('manhua')?.searchEnabled).toBe(false);
  });

  test('reflects TMDB attribution and manual-fallback flags for unapproved categories', () => {
    const capabilities = createLiveProviderCapabilities({ tmdbMode: 'cache' });
    const availability = getCategoryAvailability(capabilities);
    const byCategory = new Map(availability.map((entry) => [entry.category, entry]));

    expect(byCategory.get('movie')?.liveDiscoveryEnabled).toBe(true);
    expect(byCategory.get('series')?.liveDiscoveryEnabled).toBe(true);
    expect(byCategory.get('anime')?.liveDiscoveryEnabled).toBe(false);
    expect(byCategory.get('manga')?.liveDiscoveryEnabled).toBe(false);
    expect(byCategory.get('manhwa')?.liveDiscoveryEnabled).toBe(false);
    expect(byCategory.get('manhwa')?.manualAddSupported).toBe(true);

    const attributions = getProviderAttributions(capabilities);
    expect(attributions).toContainEqual(TMDB_ATTRIBUTION);
    expect(TMDB_ATTRIBUTION.legalNotice).toContain('not endorsed or certified by TMDB');
  });

  test('query keys isolate contentLanguage, region, and catalogMode independently of UI language', () => {
    const keyTr = createHomeShelvesQueryKey({
      catalogMode: 'prototype',
      contentLanguage: 'tr',
      region: 'TR',
    });
    const keyTrAgain = createHomeShelvesQueryKey({
      catalogMode: 'prototype',
      contentLanguage: 'tr',
      region: 'TR',
    });
    const keyEn = createHomeShelvesQueryKey({
      catalogMode: 'prototype',
      contentLanguage: 'en',
      region: 'TR',
    });
    const keyUs = createHomeShelvesQueryKey({
      catalogMode: 'prototype',
      contentLanguage: 'tr',
      region: 'US',
    });

    expect(keyTr).toEqual(keyTrAgain);
    expect(keyTr).not.toEqual(keyEn);
    expect(keyTr).not.toEqual(keyUs);

    const detailKeyA = createMediaDetailsQueryKey({
      catalogMode: 'remote',
      mediaId: 'proto-movie-istanbul-100',
      contentLanguage: 'tr',
      region: 'TR',
    });
    const detailKeyB = createMediaDetailsQueryKey({
      catalogMode: 'remote',
      mediaId: 'proto-movie-istanbul-100',
      contentLanguage: 'en',
      region: 'TR',
    });
    const detailKeyBase = createMediaDetailsQueryKey({
      catalogMode: 'remote',
      mediaId: 'proto-movie-istanbul-100',
      contentLanguage: 'tr',
      region: 'TR',
      episodeRatings: 'base',
    });
    const detailKeyImdb = createMediaDetailsQueryKey({
      catalogMode: 'remote',
      mediaId: 'proto-movie-istanbul-100',
      contentLanguage: 'tr',
      region: 'TR',
      episodeRatings: 'imdb',
    });
    expect(detailKeyA).not.toEqual(detailKeyB);
    expect(detailKeyA).toEqual(detailKeyBase);
    expect(detailKeyA[detailKeyA.length - 1]).toBe('base');
    expect(detailKeyImdb[detailKeyImdb.length - 1]).toBe('imdb');
    expect(detailKeyBase).not.toEqual(detailKeyImdb);
  });

  test('RemoteCatalogRepository.getMediaDetails omits episodeRatings by default and sends episodeRatings=imdb when requested', async () => {
    const sampleDetail = PROTOTYPE_CATALOG_DETAILS[0];
    expect(sampleDetail).toBeDefined();
    if (sampleDetail === undefined) {
      return;
    }

    const capturedUrls: URL[] = [];
    const repo = createRemoteCatalogRepository({
      baseUrl: 'https://api.mangux.invalid',
      fetchImpl: async (input) => {
        const rawUrl =
          typeof input === 'string'
            ? input
            : input instanceof URL
              ? input.toString()
              : input.url;
        capturedUrls.push(new URL(rawUrl));
        return createMockResponse({
          status: 200,
          body: {
            item: sampleDetail,
            freshness: {
              source: 'cache',
              fetchedAt: '2026-11-28T10:00:00.000Z',
              expiresAt: '2026-11-28T11:00:00.000Z',
              stale: false,
              noStore: false,
            },
          },
        });
      },
    });

    await repo.getMediaDetails({
      mediaId: 'tmdb:tv:1396',
      contentLanguage: 'en',
      region: 'US',
    });

    await repo.getMediaDetails({
      mediaId: 'tmdb:tv:1396',
      contentLanguage: 'en',
      region: 'US',
      episodeRatings: 'imdb',
    });

    expect(capturedUrls).toHaveLength(2);
    expect(capturedUrls[0]?.pathname).toBe('/v1/media/tmdb%3Atv%3A1396');
    expect(capturedUrls[0]?.searchParams.has('episodeRatings')).toBe(false);
    expect(capturedUrls[1]?.pathname).toBe('/v1/media/tmdb%3Atv%3A1396');
    expect(capturedUrls[1]?.searchParams.get('episodeRatings')).toBe('imdb');
  });

  test('RemoteCatalogRepository emits api_latency, cache_usage, and error telemetry without leaking query or title PII', async () => {
    const sampleDetail = PROTOTYPE_CATALOG_DETAILS[0];
    const sampleItem = PROTOTYPE_CATALOG_ITEMS[0];
    expect(sampleDetail).toBeDefined();
    expect(sampleItem).toBeDefined();
    if (sampleDetail === undefined || sampleItem === undefined) {
      return;
    }

    const capturedEvents: Array<{
      readonly name: string;
      readonly metadata: Record<string, unknown> | undefined;
    }> = [];

    setBetaTelemetryOptIn(true);
    setObservabilitySink({
      captureError: () => undefined,
      captureEvent: (name, metadata) => {
        capturedEvents.push({ name, metadata });
      },
    });

    try {
      const repo = createRemoteCatalogRepository({
        baseUrl: 'https://api.mangux.invalid',
        fetchImpl: async (input) => {
          const rawUrl =
            typeof input === 'string'
              ? input
              : input instanceof URL
                ? input.toString()
                : input.url;
          if (rawUrl.includes('/v1/search')) {
            return createMockResponse({
              status: 200,
              headers: { 'Cache-Control': 'no-store' },
              body: {
                items: [sampleItem],
                nextCursor: null,
                totalEstimate: 1,
                partial: false,
                failedProviders: [],
                freshness: {
                  source: 'live',
                  fetchedAt: '2026-11-28T10:00:00.000Z',
                  expiresAt: '2026-11-28T11:00:00.000Z',
                  stale: false,
                  noStore: false,
                },
              },
            });
          }
          if (rawUrl.includes('/v1/media/secret-fail')) {
            return createMockResponse({
              status: 503,
              body: {
                code: 'provider_disabled',
                provider: 'tmdb',
              },
            });
          }
          return createMockResponse({
            status: 200,
            body: {
              item: sampleDetail,
              freshness: {
                source: 'index',
                fetchedAt: '2026-11-28T10:00:00.000Z',
                expiresAt: '2026-11-28T11:00:00.000Z',
                stale: false,
                noStore: false,
              },
            },
          });
        },
      });

      await repo.search({
        query: 'Private User Search Term',
        category: 'all',
        cursor: null,
        contentLanguage: 'tr',
        region: 'TR',
      });

      await repo.getMediaDetails({
        mediaId: 'tmdb:tv:1396',
        contentLanguage: 'tr',
        region: 'TR',
      });

      await expect(
        repo.getMediaDetails({
          mediaId: 'secret-fail',
          contentLanguage: 'tr',
          region: 'TR',
        }),
      ).rejects.toMatchObject({
        appError: { kind: 'providerDisabled' },
      });

      const latencyEvents = capturedEvents.filter(
        (event) => event.name === 'health.catalog.api_latency',
      );
      const cacheEvents = capturedEvents.filter(
        (event) => event.name === 'health.catalog.cache_usage',
      );
      const errorEvents = capturedEvents.filter(
        (event) => event.name === 'health.catalog.api_error',
      );

      expect(latencyEvents).toHaveLength(3);
      expect(latencyEvents[0]?.metadata).toMatchObject({
        domain: 'catalog',
        endpoint: '/v1/search',
        status: 200,
        ok: true,
      });
      expect(typeof latencyEvents[0]?.metadata?.durationMs).toBe('number');
      expect(latencyEvents[1]?.metadata).toMatchObject({
        domain: 'catalog',
        endpoint: '/v1/media',
        status: 200,
        ok: true,
      });
      expect(latencyEvents[2]?.metadata).toMatchObject({
        domain: 'catalog',
        endpoint: '/v1/media',
        status: 503,
        ok: false,
      });

      expect(cacheEvents).toHaveLength(2);
      expect(cacheEvents[0]?.metadata).toMatchObject({
        domain: 'catalog',
        endpoint: '/v1/search',
        source: 'live',
        noStore: true,
      });
      expect(cacheEvents[1]?.metadata).toMatchObject({
        domain: 'catalog',
        endpoint: '/v1/media',
        source: 'index',
        noStore: false,
      });

      expect(errorEvents).toHaveLength(1);
      expect(errorEvents[0]?.metadata).toMatchObject({
        domain: 'catalog',
        endpoint: '/v1/media',
        status: 503,
        outcome: 'error',
        errorKind: 'providerDisabled',
      });

      const serialized = JSON.stringify(capturedEvents);
      expect(serialized).not.toContain('Private User Search Term');
      expect(serialized).not.toContain('tmdb:tv:1396');
      expect(serialized).not.toContain('secret-fail');
      expect(serialized).not.toContain(sampleDetail.titles.original);
    } finally {
      setBetaTelemetryOptIn(false);
      setObservabilitySink(null);
    }
  });

  test('invokes fetchImpl without binding this to the repository instance', async () => {
    async function strictReceiverFetch(
      this: unknown,
      _input: Parameters<typeof fetch>[0],
      _init?: Parameters<typeof fetch>[1],
    ): Promise<Response> {
      if (this instanceof RemoteCatalogRepository || this !== undefined) {
        throw new TypeError("Failed to execute 'fetch' on 'Window': Illegal invocation");
      }
      return createMockResponse({
        status: 200,
        body: {
          featured: [],
          shelves: [],
          partial: false,
          failedShelfIds: [],
          freshness: {
            source: 'live',
            fetchedAt: '2026-11-25T10:00:00.000Z',
            expiresAt: '2026-11-25T11:00:00.000Z',
            stale: false,
            noStore: false,
          },
        },
      });
    }

    const repo = createRemoteCatalogRepository({
      baseUrl: 'https://api.mangux.invalid',
      apiKey: 'sb_publishable_test_key',
      fetchImpl: strictReceiverFetch,
    });

    const home = await repo.getHomeShelves({
      contentLanguage: 'tr',
      region: 'TR',
    });

    expect(home.freshness.source).toBe('live');
    expect(home.shelves).toEqual([]);
  });
});
