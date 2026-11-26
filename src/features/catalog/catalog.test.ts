import { catalogMediaDetailSchema, type CatalogMediaDetail, type PrimaryMediaKind } from '@/types';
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
  test('all prototype items satisfy Zod schema and cover all 5 primary categories', () => {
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
        detail.kind === 'manhwa'
      ) {
        categories.add(detail.kind);
      }
    }

    expect(Array.from(categories).sort()).toEqual([
      'anime',
      'manga',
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
    expect(response.shelves.some((shelf) => shelf.id === 'category-movie')).toBe(true);
    expect(response.shelves.some((shelf) => shelf.id === 'trending')).toBe(false);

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
});

describe('provider registry and query key scoping', () => {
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
    expect(detailKeyA).not.toEqual(detailKeyB);
  });
});
