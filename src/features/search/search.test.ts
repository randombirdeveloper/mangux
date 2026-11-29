import {
  CatalogRepositoryError,
  PROTOTYPE_CATALOG_DETAILS,
  PROTOTYPE_CATALOG_ITEMS,
  createPrototypeCatalogRepository,
  type CatalogPageResponse,
  type CatalogRepository,
  type SearchRequest,
} from '@/features/catalog/core';
import { createAppError, type CatalogMediaDetail } from '@/types';
import {
  createSearchNormalizedKey,
  isExternalIdQuery,
  normalizeSearchQuery,
  shouldTriggerSearch,
} from './normalize';
import { SearchController } from './use-catalog-search';

interface Deferred<T> {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
  readonly reject: (reason?: unknown) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolveFn: (value: T) => void = () => undefined;
  let rejectFn: (reason?: unknown) => void = () => undefined;
  const promise = new Promise<T>((resolve, reject) => {
    resolveFn = resolve;
    rejectFn = reject;
  });
  return {
    promise,
    resolve: resolveFn,
    reject: rejectFn,
  };
}

function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

describe('search normalization and trigger guards', () => {
  test('normalizes Turkish I/İ/ı/i, combining diacritics, and whitespace', () => {
    expect(normalizeSearchQuery('  İSTANBUL  IŞIKLARI  ')).toBe('istanbul isiklari');
    expect(normalizeSearchQuery('Iğdır')).toBe('igdir');
    expect(normalizeSearchQuery('Étoile   Rouge')).toBe('etoile rouge');
    expect(normalizeSearchQuery('  Mürekkep\tKılıcı  ')).toBe('murekkep kilici');
  });

  test('detects supported external IDs and single-character title exceptions', () => {
    expect(isExternalIdQuery('tt9000001')).toBe(true);
    expect(isExternalIdQuery('imdb:tt9000001')).toBe(true);
    expect(isExternalIdQuery('tmdb:900001')).toBe(true);
    expect(isExternalIdQuery('anilist:910001')).toBe(true);
    expect(isExternalIdQuery('kitsu:920001')).toBe(true);
    expect(isExternalIdQuery('mal:930001')).toBe(true);
    expect(isExternalIdQuery('mangaupdates:970001')).toBe(true);
    expect(isExternalIdQuery('tt')).toBe(false);
    expect(isExternalIdQuery('tmdb:abc')).toBe(false);

    expect(shouldTriggerSearch('M', false)).toBe(true);
    expect(shouldTriggerSearch('k', false)).toBe(true);
    expect(shouldTriggerSearch('a', false)).toBe(false);
    expect(shouldTriggerSearch('   ', false)).toBe(false);
    expect(shouldTriggerSearch('tt9000001', false)).toBe(true);
    expect(shouldTriggerSearch('Istanbul', true)).toBe(false);
    expect(shouldTriggerSearch('Istanbul', false)).toBe(true);
  });

  test('builds stable normalized keys from query, category, contentLanguage, and region', () => {
    const keyA = createSearchNormalizedKey({
      normalizedQuery: 'istanbul',
      category: 'movie',
      contentLanguage: 'tr',
      region: 'TR',
    });
    const keyB = createSearchNormalizedKey({
      normalizedQuery: 'istanbul',
      category: 'series',
      contentLanguage: 'tr',
      region: 'TR',
    });
    expect(keyA).toBe('["istanbul","movie","tr","TR"]');
    expect(keyA).not.toBe(keyB);
  });
});

describe('SearchController behavior, cancellation, and late page-2 rejection', () => {
  test('matches Turkish queries, single-character titles, and external IDs via PrototypeCatalogRepository', async () => {
    const repo = createPrototypeCatalogRepository();
    const controller = new SearchController({
      repository: repo,
      contentLanguage: 'tr',
      region: 'TR',
      debounceMs: 0,
    });

    controller.setQuery('ISTANBUL');
    await controller.submit();
    expect(controller.getState().status).toBe('results');
    expect(controller.getState().items[0]?.id).toBe('proto-movie-istanbul-100');

    controller.setQuery('M');
    await controller.submit();
    expect(controller.getState().status).toBe('results');
    expect(controller.getState().items[0]?.id).toBe('proto-movie-m');

    controller.setQuery('tt9000001');
    await controller.submit();
    expect(controller.getState().status).toBe('results');
    expect(controller.getState().items[0]?.id).toBe('proto-movie-istanbul-100');

    controller.setQuery('tmdb:900101');
    await controller.submit();
    expect(controller.getState().items[0]?.id).toBe('proto-series-galata');

    controller.dispose();
  });

  test('updates rawQuery immediately, debounces rapid typing, and respects IME composition guard', async () => {
    jest.useFakeTimers();
    const baseRepo = createPrototypeCatalogRepository();
    const searchSpy = jest.fn((request: SearchRequest) => baseRepo.search(request));
    const spyRepo: CatalogRepository = {
      ...baseRepo,
      mode: baseRepo.mode,
      getHomeShelves: (req) => baseRepo.getHomeShelves(req),
      getDiscoverPage: (req) => baseRepo.getDiscoverPage(req),
      search: searchSpy,
      getMediaDetails: (req) => baseRepo.getMediaDetails(req),
      getPersonDetails: (req) => baseRepo.getPersonDetails(req),
      getProviderCapabilities: () => baseRepo.getProviderCapabilities(),
      getAttributions: () => baseRepo.getAttributions(),
    };

    const controller = new SearchController({
      repository: spyRepo,
      contentLanguage: 'tr',
      region: 'TR',
      debounceMs: 300,
    });

    controller.setComposing(true);
    controller.setQuery('Is');
    controller.setQuery('Ist');
    expect(controller.getState().rawQuery).toBe('Ist');
    jest.advanceTimersByTime(500);
    expect(searchSpy).not.toHaveBeenCalled();

    controller.setComposing(false);
    expect(searchSpy).toHaveBeenCalledTimes(1);

    controller.setQuery('Ga');
    controller.setQuery('Gal');
    controller.setQuery('Galata');
    expect(controller.getState().rawQuery).toBe('Galata');
    jest.advanceTimersByTime(250);
    expect(searchSpy).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(60);
    expect(searchSpy).toHaveBeenCalledTimes(2);
    expect(searchSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ query: 'Galata' }),
    );

    controller.dispose();
    jest.useRealTimers();
  });

  test('invalidates old query pages immediately when the normalized key changes', async () => {
    const item = PROTOTYPE_CATALOG_ITEMS[0];
    expect(item).toBeDefined();
    if (item === undefined) {
      return;
    }

    const baseRepo = createPrototypeCatalogRepository();
    const firstPage = createDeferred<CatalogPageResponse>();
    const secondPage = createDeferred<CatalogPageResponse>();
    const signals: (AbortSignal | undefined)[] = [];
    const search = jest.fn((request: SearchRequest): Promise<CatalogPageResponse> => {
      signals.push(request.signal);
      return request.cursor === null ? firstPage.promise : secondPage.promise;
    });
    const repository: CatalogRepository = {
      mode: baseRepo.mode,
      getHomeShelves: (request) => baseRepo.getHomeShelves(request),
      getDiscoverPage: (request) => baseRepo.getDiscoverPage(request),
      getMediaDetails: (request) => baseRepo.getMediaDetails(request),
      getPersonDetails: (request) => baseRepo.getPersonDetails(request),
      getProviderCapabilities: () => baseRepo.getProviderCapabilities(),
      getAttributions: () => baseRepo.getAttributions(),
      search,
    };
    const controller = new SearchController({
      repository,
      contentLanguage: 'tr',
      region: 'TR',
      debounceMs: 300,
    });

    controller.setQuery('istanbul');
    const firstRequest = controller.submit();
    firstPage.resolve({
      items: [item],
      nextCursor: 'old-cursor',
      totalEstimate: 2,
      partial: false,
      failedProviders: [],
      freshness: {
        source: 'prototype',
        fetchedAt: '2026-11-25T12:00:00.000Z',
        expiresAt: null,
        stale: false,
        noStore: false,
      },
    });
    await firstRequest;

    const loadMore = controller.loadMore();
    controller.setQuery('galata');
    expect(signals[1]?.aborted).toBe(true);
    expect(controller.getState().items).toEqual([]);
    expect(controller.getState().nextCursor).toBeNull();
    expect(controller.getState().status).toBe('idle');
    await controller.loadMore();
    expect(search).toHaveBeenCalledTimes(2);
    secondPage.resolve({
      items: [item],
      nextCursor: null,
      totalEstimate: 2,
      partial: false,
      failedProviders: [],
      freshness: {
        source: 'prototype',
        fetchedAt: '2026-11-25T12:00:01.000Z',
        expiresAt: null,
        stale: false,
        noStore: false,
      },
    });
    await loadMore;
    controller.dispose();
  });

  test('cancels in-flight requests via AbortController and rejects late page-2 responses after filter change', async () => {
    const itemA1 = PROTOTYPE_CATALOG_ITEMS[0];
    const itemA2 = PROTOTYPE_CATALOG_ITEMS[1];
    const itemB1 = PROTOTYPE_CATALOG_ITEMS[3];
    expect(itemA1).toBeDefined();
    expect(itemA2).toBeDefined();
    expect(itemB1).toBeDefined();
    if (itemA1 === undefined || itemA2 === undefined || itemB1 === undefined) {
      return;
    }

    const baseRepo = createPrototypeCatalogRepository();
    const page1Deferred = createDeferred<CatalogPageResponse>();
    const latePage2Deferred = createDeferred<CatalogPageResponse>();
    const newFilterDeferred = createDeferred<CatalogPageResponse>();
    const capturedSignals: (AbortSignal | undefined)[] = [];

    const mockRepo: CatalogRepository = {
      mode: 'prototype',
      getHomeShelves: (req) => baseRepo.getHomeShelves(req),
      getDiscoverPage: (req) => baseRepo.getDiscoverPage(req),
      getMediaDetails: (req) => baseRepo.getMediaDetails(req),
      getPersonDetails: (req) => baseRepo.getPersonDetails(req),
      getProviderCapabilities: () => baseRepo.getProviderCapabilities(),
      getAttributions: () => baseRepo.getAttributions(),
      search: (request: SearchRequest): Promise<CatalogPageResponse> => {
        capturedSignals.push(request.signal);
        if (request.category === 'all' && request.cursor === null) {
          return page1Deferred.promise;
        }
        if (request.category === 'all' && request.cursor === 'cursor-page-2') {
          return latePage2Deferred.promise;
        }
        return newFilterDeferred.promise;
      },
    };

    const controller = new SearchController({
      repository: mockRepo,
      contentLanguage: 'tr',
      region: 'TR',
      debounceMs: 300,
    });

    controller.setQuery('Kizil');
    const submitPromise = controller.submit();

    page1Deferred.resolve({
      items: [itemA1],
      nextCursor: 'cursor-page-2',
      totalEstimate: 2,
      partial: false,
      failedProviders: [],
      freshness: {
        source: 'prototype',
        fetchedAt: '2026-11-25T12:00:00.000Z',
        expiresAt: null,
        stale: false,
        noStore: false,
      },
    });
    await submitPromise;
    expect(controller.getState().items.map((item) => item.id)).toEqual([itemA1.id]);

    const loadMorePromise = controller.loadMore();
    expect(controller.getState().isLoadingMore).toBe(true);
    expect(capturedSignals).toHaveLength(2);
    const page2Signal = capturedSignals[1];
    expect(page2Signal?.aborted).toBe(false);

    controller.setCategory('series');
    expect(page2Signal?.aborted).toBe(true);

    newFilterDeferred.resolve({
      items: [itemB1, itemB1],
      nextCursor: null,
      totalEstimate: 1,
      partial: false,
      failedProviders: [],
      freshness: {
        source: 'prototype',
        fetchedAt: '2026-11-25T12:00:01.000Z',
        expiresAt: null,
        stale: false,
        noStore: false,
      },
    });
    await flushMicrotasks();

    latePage2Deferred.resolve({
      items: [itemA2],
      nextCursor: null,
      totalEstimate: 2,
      partial: false,
      failedProviders: [],
      freshness: {
        source: 'prototype',
        fetchedAt: '2026-11-25T12:00:02.000Z',
        expiresAt: null,
        stale: false,
        noStore: false,
      },
    });
    await loadMorePromise;
    await flushMicrotasks();

    const finalState = controller.getState();
    expect(finalState.category).toBe('series');
    expect(finalState.status).toBe('results');
    expect(finalState.items.map((item) => item.id)).toEqual([itemB1.id]);
    expect(finalState.items.map((item) => item.id)).not.toContain(itemA2.id);

    controller.dispose();
  });

  test('deduplicates paginated items across pages', async () => {
    const item1 = PROTOTYPE_CATALOG_ITEMS[0];
    const item2 = PROTOTYPE_CATALOG_ITEMS[1];
    expect(item1).toBeDefined();
    expect(item2).toBeDefined();
    if (item1 === undefined || item2 === undefined) {
      return;
    }

    const baseRepo = createPrototypeCatalogRepository();
    const mockRepo: CatalogRepository = {
      mode: 'prototype',
      getHomeShelves: (req) => baseRepo.getHomeShelves(req),
      getDiscoverPage: (req) => baseRepo.getDiscoverPage(req),
      getMediaDetails: (req) => baseRepo.getMediaDetails(req),
      getPersonDetails: (req) => baseRepo.getPersonDetails(req),
      getProviderCapabilities: () => baseRepo.getProviderCapabilities(),
      getAttributions: () => baseRepo.getAttributions(),
      search: async (request: SearchRequest): Promise<CatalogPageResponse> => ({
        items: request.cursor === null ? [item1] : [item1, item2],
        nextCursor: request.cursor === null ? 'p2' : null,
        totalEstimate: 2,
        partial: false,
        failedProviders: [],
        freshness: {
          source: 'prototype',
          fetchedAt: '2026-11-25T12:00:00.000Z',
          expiresAt: null,
          stale: false,
          noStore: request.cursor !== null,
        },
      }),
    };

    const controller = new SearchController({
      repository: mockRepo,
      contentLanguage: 'en',
      region: 'US',
      debounceMs: 0,
    });

    controller.setQuery('Lights');
    await controller.submit();
    await controller.loadMore();

    expect(controller.getState().items.map((item) => item.id)).toEqual([item1.id, item2.id]);
    expect(controller.getState().freshness?.noStore).toBe(true);
    controller.dispose();
  });

  test('distinguishes idle, partial, empty, offline, and error states cleanly', async () => {
    const repo = createPrototypeCatalogRepository();
    const controller = new SearchController({
      repository: repo,
      contentLanguage: 'tr',
      region: 'TR',
      debounceMs: 0,
    });

    expect(controller.getState().status).toBe('idle');

    controller.setQuery('zzzz-nonexistent-title');
    await controller.submit();
    expect(controller.getState().status).toBe('empty');
    expect(controller.getState().canOfferManualAdd).toBe(true);

    repo.setFaultConfig({ partialSearchProviders: ['anilist'] });
    controller.setQuery('Galata');
    await controller.submit();
    expect(controller.getState().status).toBe('partial');
    expect(controller.getState().partial).toBe(true);
    expect(controller.getState().failedProviders).toEqual(['anilist']);
    expect(controller.getState().items.length).toBeGreaterThan(0);

    repo.setFaultConfig({ offline: true });
    await controller.retry();
    expect(controller.getState().status).toBe('offline');
    expect(controller.getState().error?.kind).toBe('network');
    expect(controller.getState().canOfferManualAdd).toBe(true);

    repo.setFaultConfig({ rateLimitError: { retryAfterSeconds: 60 } });
    await controller.retry();
    expect(controller.getState().status).toBe('error');
    expect(controller.getState().error?.kind).toBe('rateLimited');
    expect(controller.getState().canOfferManualAdd).toBe(true);

    controller.clear();
    expect(controller.getState().status).toBe('idle');
    expect(controller.getState().rawQuery).toBe('');

    controller.dispose();
  });

  test('preserves loaded items and surfaces loadMoreError with retry', async () => {
    const item1 = PROTOTYPE_CATALOG_ITEMS[0];
    const item2 = PROTOTYPE_CATALOG_ITEMS[1];
    expect(item1).toBeDefined();
    expect(item2).toBeDefined();
    if (item1 === undefined || item2 === undefined) {
      return;
    }

    const baseRepo = createPrototypeCatalogRepository();
    let failPage2 = true;
    const mockRepo: CatalogRepository = {
      mode: 'prototype',
      getHomeShelves: (req) => baseRepo.getHomeShelves(req),
      getDiscoverPage: (req) => baseRepo.getDiscoverPage(req),
      getMediaDetails: (req) => baseRepo.getMediaDetails(req),
      getPersonDetails: (req) => baseRepo.getPersonDetails(req),
      getProviderCapabilities: () => baseRepo.getProviderCapabilities(),
      getAttributions: () => baseRepo.getAttributions(),
      search: async (request: SearchRequest): Promise<CatalogPageResponse> => {
        if (request.cursor === 'page-2' && failPage2) {
          throw new CatalogRepositoryError(
            createAppError({
              kind: 'timeout',
              messageKey: 'errors.timeout',
              retryable: true,
            }),
          );
        }
        return {
          items: request.cursor === null ? [item1] : [item2],
          nextCursor: request.cursor === null ? 'page-2' : null,
          totalEstimate: 2,
          partial: false,
          failedProviders: [],
          freshness: {
            source: 'prototype',
            fetchedAt: '2026-11-25T12:00:00.000Z',
            expiresAt: null,
            stale: false,
            noStore: false,
          },
        };
      },
    };

    const controller = new SearchController({
      repository: mockRepo,
      contentLanguage: 'en',
      region: 'US',
      debounceMs: 0,
    });

    controller.setQuery('Lights');
    await controller.submit();
    expect(controller.getState().status).toBe('results');
    expect(controller.getState().canOfferManualAdd).toBe(true);
    expect(controller.getState().items.map((item) => item.id)).toEqual([item1.id]);

    await controller.loadMore();
    expect(controller.getState().status).toBe('results');
    expect(controller.getState().items.map((item) => item.id)).toEqual([item1.id]);
    expect(controller.getState().loadMoreError?.kind).toBe('timeout');
    expect(controller.getState().nextCursor).toBe('page-2');

    failPage2 = false;
    await controller.loadMore();
    expect(controller.getState().loadMoreError).toBeNull();
    expect(controller.getState().items.map((item) => item.id)).toEqual([item1.id, item2.id]);
    expect(controller.getState().nextCursor).toBeNull();

    controller.dispose();
  });
});

function clonePrototypeDetail(
  baseId: string,
  overrides: Partial<CatalogMediaDetail>,
): CatalogMediaDetail {
  const base = PROTOTYPE_CATALOG_DETAILS.find((detail) => detail.id === baseId);
  if (base === undefined) {
    throw new Error(`Missing prototype detail fixture: ${baseId}`);
  }
  return {
    ...base,
    ...overrides,
  };
}

describe('Search top-3 accuracy suite', () => {
  test('ranks TR I/İ/ı/i, diacritics, original titles, aliases, multi-word tokens, and external IDs in top 3', async () => {
    const repo = createPrototypeCatalogRepository();
    const cases: ReadonlyArray<{
      readonly query: string;
      readonly expectedId: string;
    }> = [
      { query: 'İSTANBUL IŞIKLARI', expectedId: 'proto-movie-istanbul-100' },
      { query: 'istanbul isiklari', expectedId: 'proto-movie-istanbul-100' },
      { query: 'IŞIKLARI', expectedId: 'proto-movie-istanbul-100' },
      { query: 'Etoile', expectedId: 'proto-movie-etoile' },
      { query: 'Étoile Rouge', expectedId: 'proto-movie-etoile' },
      { query: 'murekkep kilici', expectedId: 'proto-manga-ink-blade' },
      { query: 'Fırtına Arşivcisi', expectedId: 'proto-manga-storm-archivist' },
      { query: 'Jernfjord', expectedId: 'proto-series-iron-fjord' },
      { query: '紅の時計塔', expectedId: 'proto-anime-crimson-clockwork' },
      { query: '흑요석의 탑', expectedId: 'proto-manhwa-obsidian-tower' },
      { query: '서울의 일식', expectedId: 'proto-manhwa-seoul-eclipse' },
      { query: 'Bosphorus Dusk', expectedId: 'proto-movie-istanbul-100' },
      { query: 'Tower Ciphers', expectedId: 'proto-series-galata' },
      { query: 'Kurenai no Tokeitou', expectedId: 'proto-anime-crimson-clockwork' },
      { query: 'Tower of Obsidian', expectedId: 'proto-manhwa-obsidian-tower' },
      { query: 'ciphers galata', expectedId: 'proto-series-galata' },
      { query: 'blade ink', expectedId: 'proto-manga-ink-blade' },
      { query: 'harbor flight', expectedId: 'proto-anime-sky-harbor-film' },
      { query: 'tt9000001', expectedId: 'proto-movie-istanbul-100' },
      { query: 'imdb:tt9000101', expectedId: 'proto-series-galata' },
      { query: 'tmdb:900101', expectedId: 'proto-series-galata' },
      { query: 'anilist:910001', expectedId: 'proto-anime-crimson-clockwork' },
      { query: 'kitsu:920004', expectedId: 'proto-anime-ash-drifters' },
      { query: 'mal:950001', expectedId: 'proto-manga-ink-blade' },
      { query: 'mangaupdates:970001', expectedId: 'proto-manhwa-obsidian-tower' },
    ];

    for (const testCase of cases) {
      const response = await repo.search({
        query: testCase.query,
        category: 'all',
        cursor: null,
        pageSize: 10,
        contentLanguage: 'tr',
        region: 'TR',
      });
      const top3Ids = response.items.slice(0, 3).map((item) => item.id);
      expect(top3Ids).toContain(testCase.expectedId);
    }
  });

  test('ranks homonyms, remakes, and cross-medium adaptations within top 3', async () => {
    const extraDetails: readonly CatalogMediaDetail[] = [
      clonePrototypeDetail('proto-movie-m', {
        id: 'extra-homonym-movie-aurora',
        titles: { tr: 'Aurora', en: 'Aurora', original: 'Aurora' },
        aliases: ['Aurora Borealis'],
        releaseYear: 2019,
        externalIds: [{ namespace: 'imdb', value: 'tt9900001' }],
      }),
      clonePrototypeDetail('proto-series-galata', {
        id: 'extra-homonym-series-aurora',
        titles: { tr: 'Aurora', en: 'Aurora', original: 'Aurora' },
        aliases: ['Aurora Files'],
        releaseYear: 2024,
        externalIds: [{ namespace: 'tmdb', value: '990002' }],
      }),
      clonePrototypeDetail('proto-movie-etoile', {
        id: 'extra-remake-solaris-1972',
        titles: { tr: 'Solaris', en: 'Solaris', original: 'Solaris' },
        aliases: ['Solaris 1972'],
        releaseYear: 1972,
        externalIds: [{ namespace: 'imdb', value: 'tt9900003' }],
      }),
      clonePrototypeDetail('proto-movie-etoile', {
        id: 'extra-remake-solaris-2002',
        titles: { tr: 'Solaris', en: 'Solaris', original: 'Solaris' },
        aliases: ['Solaris Remake'],
        releaseYear: 2002,
        externalIds: [{ namespace: 'imdb', value: 'tt9900004' }],
      }),
      clonePrototypeDetail('proto-manga-ink-blade', {
        id: 'extra-adapt-iron-lotus-manga',
        titles: { tr: 'Demir Lotus', en: 'Iron Lotus', original: '鉄の蓮' },
        aliases: ['Tetsu no Hasu'],
        releaseYear: 2020,
        externalIds: [{ namespace: 'anilist', value: '990005' }],
      }),
      clonePrototypeDetail('proto-anime-k', {
        id: 'extra-adapt-iron-lotus-anime',
        titles: { tr: 'Demir Lotus', en: 'Iron Lotus', original: '鉄の蓮' },
        aliases: ['Iron Lotus Adaptation'],
        releaseYear: 2023,
        externalIds: [{ namespace: 'anilist', value: '990006' }],
      }),
    ];

    const repo = createPrototypeCatalogRepository({ extraDetails });

    const homonymRes = await repo.search({
      query: 'Aurora',
      category: 'all',
      cursor: null,
      pageSize: 10,
      contentLanguage: 'en',
      region: 'US',
    });
    const homonymTop3 = homonymRes.items.slice(0, 3).map((item) => item.id);
    expect(homonymTop3).toContain('extra-homonym-movie-aurora');
    expect(homonymTop3).toContain('extra-homonym-series-aurora');

    const remakeRes = await repo.search({
      query: 'Solaris',
      category: 'all',
      cursor: null,
      pageSize: 10,
      contentLanguage: 'en',
      region: 'US',
    });
    const remakeTop3 = remakeRes.items.slice(0, 3).map((item) => item.id);
    expect(remakeTop3).toContain('extra-remake-solaris-1972');
    expect(remakeTop3).toContain('extra-remake-solaris-2002');

    const adaptRes = await repo.search({
      query: 'Iron Lotus',
      category: 'all',
      cursor: null,
      pageSize: 10,
      contentLanguage: 'en',
      region: 'US',
    });
    const adaptTop3 = adaptRes.items.slice(0, 3).map((item) => item.id);
    expect(adaptTop3).toContain('extra-adapt-iron-lotus-manga');
    expect(adaptTop3).toContain('extra-adapt-iron-lotus-anime');
  });
});

interface MockReactElement {
  readonly type: unknown;
  readonly props: Record<string, unknown>;
  readonly key?: string | number | null | undefined;
}

function isMockReactElement(node: unknown): node is MockReactElement {
  return typeof node === 'object' && node !== null && 'props' in node && 'type' in node;
}

function findElements(
  root: unknown,
  predicate: (el: MockReactElement) => boolean,
): MockReactElement[] {
  const matches: MockReactElement[] = [];
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const child of node) {
        visit(child);
      }
      return;
    }
    if (!isMockReactElement(node)) {
      return;
    }
    if (predicate(node)) {
      matches.push(node);
    }
    if ('children' in node.props) {
      visit(node.props.children);
    }
    for (const key of ['ListHeaderComponent', 'ListEmptyComponent', 'ListFooterComponent', 'footer']) {
      if (key in node.props) {
        visit(node.props[key]);
      }
    }
  };
  visit(root);
  return matches;
}

function readPropFn(
  element: MockReactElement | undefined,
  propName: string,
): ((...args: readonly unknown[]) => unknown) | undefined {
  if (element === undefined) {
    return undefined;
  }
  const candidate = element.props[propName];
  if (typeof candidate !== 'function') {
    return undefined;
  }
  return (...args: readonly unknown[]) => Reflect.apply(candidate, undefined, args);
}

function readFlatListIds(element: MockReactElement | undefined): readonly string[] {
  if (element === undefined || !Array.isArray(element.props.data)) {
    return [];
  }
  const ids: string[] = [];
  for (const item of element.props.data) {
    if (typeof item === 'object' && item !== null && 'id' in item) {
      const idVal: unknown = Reflect.get(item, 'id');
      if (typeof idVal === 'string') {
        ids.push(idVal);
      }
    }
  }
  return ids;
}

describe('Multi-category search, SearchScreen refinements, prefillKind, and offline manhwa/manhua search', () => {
  test('searches across all 6 categories including anime, manga, manhwa, and manhua', async () => {
    const repo = createPrototypeCatalogRepository();
    const controller = new SearchController({
      repository: repo,
      contentLanguage: 'en',
      region: 'US',
      debounceMs: 0,
    });

    const cases: ReadonlyArray<{
      readonly category: 'all' | 'movie' | 'series' | 'anime' | 'manga' | 'manhwa' | 'manhua';
      readonly query: string;
      readonly expectedId: string;
    }> = [
      { category: 'all', query: 'Cloud River', expectedId: 'proto-manhua-cloud-river' },
      { category: 'movie', query: 'Istanbul', expectedId: 'proto-movie-istanbul-100' },
      { category: 'series', query: 'Galata', expectedId: 'proto-series-galata' },
      { category: 'anime', query: 'Clockwork', expectedId: 'proto-anime-crimson-clockwork' },
      { category: 'manga', query: 'Ink Blade', expectedId: 'proto-manga-ink-blade' },
      { category: 'manhwa', query: 'Obsidian', expectedId: 'proto-manhwa-obsidian-tower' },
      { category: 'manhua', query: 'Jade Pavilion', expectedId: 'proto-manhua-jade-pavilion' },
    ];

    for (const testCase of cases) {
      controller.setCategory(testCase.category);
      controller.setQuery(testCase.query);
      await controller.submit();
      const state = controller.getState();
      expect(state.status).toBe('results');
      expect(state.items.some((item) => item.id === testCase.expectedId)).toBe(true);
      if (testCase.category !== 'all') {
        expect(state.items.every((item) => item.kind === testCase.category)).toBe(true);
      }
    }

    controller.dispose();
  });

  test('runs SearchScreen refinement filters, Clear Filters CTA on filtered-empty state, prefillKind forwarding, and offline manhwa/manhua search', async () => {
    await jest.isolateModulesAsync(async () => {
      const states: unknown[] = [];
      const refs: Array<{ current: unknown }> = [];
      const effects: Array<{
        readonly deps: readonly unknown[] | undefined;
        cleanup?: (() => void) | void;
      }> = [];
      const pendingEffects: Array<{ readonly index: number; readonly fn: () => void | (() => void) }> = [];
      let stateCursor = 0;
      let refCursor = 0;
      let effectCursor = 0;
      let stateChanged = false;

      const makeElement = (
        type: unknown,
        rawProps: Record<string, unknown> | null,
        ...children: unknown[]
      ): MockReactElement => {
        const props = rawProps === null ? {} : { ...rawProps };
        if (children.length === 1) {
          props.children = children[0];
        } else if (children.length > 1) {
          props.children = children;
        }
        return { type, props };
      };

      const reactMock = {
        Fragment: 'Fragment',
        createElement: makeElement,
        useState: (initial: unknown): [unknown, (next: unknown) => void] => {
          const index = stateCursor;
          stateCursor += 1;
          if (!(index in states)) {
            states[index] = typeof initial === 'function' ? Reflect.apply(initial, undefined, []) : initial;
          }
          const setState = (next: unknown): void => {
            const prev = states[index];
            const nextVal = typeof next === 'function' ? Reflect.apply(next, undefined, [prev]) : next;
            if (!Object.is(prev, nextVal)) {
              states[index] = nextVal;
              stateChanged = true;
            }
          };
          return [states[index], setState];
        },
        useRef: (initial: unknown): { current: unknown } => {
          const index = refCursor;
          refCursor += 1;
          const existing = refs[index];
          if (existing === undefined) {
            const created = { current: initial };
            refs[index] = created;
            return created;
          }
          return existing;
        },
        useEffect: (fn: () => void | (() => void), deps?: readonly unknown[]): void => {
          const index = effectCursor;
          effectCursor += 1;
          const prev = effects[index];
          const changed =
            prev === undefined ||
            deps === undefined ||
            prev.deps === undefined ||
            deps.length !== prev.deps.length ||
            deps.some((dep, i) => !Object.is(dep, prev.deps?.[i]));
          if (changed) {
            effects[index] = { deps, cleanup: prev?.cleanup };
            pendingEffects.push({ index, fn });
          }
        },
        useCallback: <T extends (...args: never[]) => unknown>(fn: T): T => fn,
        useMemo: <T,>(factory: () => T): T => factory(),
        useSyncExternalStore: (
          subscribe: (onStoreChange: () => void) => () => void,
          getSnapshot: () => unknown,
        ): unknown => {
          const index = effectCursor;
          effectCursor += 1;
          if (effects[index] === undefined) {
            effects[index] = { deps: undefined };
            pendingEffects.push({
              index,
              fn: () =>
                subscribe(() => {
                  stateChanged = true;
                }),
            });
          }
          return getSnapshot();
        },
        createContext: <T,>(defaultValue: T) => ({
          Provider: 'Provider',
          Consumer: 'Consumer',
          _currentValue: defaultValue,
        }),
        useContext: <T,>(ctx: { readonly _currentValue: T }): T => ctx._currentValue,
      };

      jest.doMock('react', () => reactMock);
      jest.doMock('react/jsx-runtime', () => ({
        Fragment: 'Fragment',
        jsx: (type: unknown, props: Record<string, unknown>) => ({ type, props }),
        jsxs: (type: unknown, props: Record<string, unknown>) => ({ type, props }),
      }));
      jest.doMock('expo-image', () => ({ Image: 'Image' }));
      jest.doMock('expo-secure-store', () => ({
        getItemAsync: jest.fn(async () => null),
        setItemAsync: jest.fn(async () => undefined),
        deleteItemAsync: jest.fn(async () => undefined),
      }));
      jest.doMock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: 'Ionicons' }));
      jest.doMock('react-native', () => ({
        FlatList: 'FlatList',
        ScrollView: 'ScrollView',
        StyleSheet: { create: <T,>(styles: T): T => styles },
        Text: 'Text',
        View: 'View',
      }));
      jest.doMock('react-i18next', () => ({
        useTranslation: () => ({
          t: (key: string, vars?: Record<string, unknown>) =>
            vars === undefined ? key : `${key}:${JSON.stringify(vars)}`,
        }),
      }));
      jest.doMock('@/theme', () => ({
        useTheme: () => ({
          colors: {
            surface: '#000',
            text: '#fff',
            muted: '#888',
          },
          radii: { md: 8 },
          spacing: { sm: 8, md: 12, lg: 16, xxl: 32 },
          typography: {
            headline: { fontSize: 28, lineHeight: 32, fontWeight: '700' },
            body: { fontSize: 14, lineHeight: 20 },
            caption: { fontSize: 12, lineHeight: 16 },
            label: { fontSize: 13, lineHeight: 18 },
          },
        }),
      }));
      jest.doMock('@/components/head-bar', () => ({ HeadBar: 'HeadBar' }));
      jest.doMock('@/components/media-card', () => ({ MediaCard: 'MediaCard' }));
      jest.doMock('@/components/ui', () => ({
        useResponsiveLayout: (textScale = 1) =>
          jest.requireActual<typeof import('@/components/ui/responsive-layout')>(
            '@/components/ui/responsive-layout',
          ).computeResponsiveLayout(390, textScale),
        ActionCard: 'ActionCard',
        Badge: 'Badge',
        Button: 'Button',
        Chip: 'Chip',
        ChipRow: 'ChipRow',
        EmptyState: 'EmptyState',
        ErrorBanner: 'ErrorBanner',
        SectionHeader: 'SectionHeader',
        Sheet: 'Sheet',
        Skeleton: 'Skeleton',
        TextInput: 'TextInput',
      }));
      jest.doMock('@/i18n', () => ({
        useLanguagePreferencesStore: (selector: (s: { contentLanguage: 'en'; discoveryRegion: 'US' }) => unknown) =>
          selector({ contentLanguage: 'en', discoveryRegion: 'US' }),
      }));

      const { MemorySqliteDriver } = await import('@/lib/storage');
      const { SqliteLibraryRepository } = await import('@/features/library/sqlite-library-repository');
      const { GUEST_SCOPE_ID } = await import('@/features/library/types');
      const sqliteRepo = new SqliteLibraryRepository(new MemorySqliteDriver(), {
        now: () => '2026-11-27T00:00:00.000Z',
      });
      await sqliteRepo.initialize();
      await sqliteRepo.addOrGetEntry({
        scopeId: GUEST_SCOPE_ID,
        media: {
          mediaId: 'local-manhwa-1',
          mediaKind: 'manhwa',
          trackingFormat: 'chapter',
          title: 'Cloud Blade Manhwa',
          posterUrl: null,
          totalUnits: 50,
          releaseStatus: 'ongoing',
          runtimeMinutes: null,
          isManual: false,
        },
      });
      await sqliteRepo.addOrGetEntry({
        scopeId: GUEST_SCOPE_ID,
        media: {
          mediaId: 'local-manhua-1',
          mediaKind: 'manhua',
          trackingFormat: 'chapter',
          title: 'Cloud River Manhua',
          posterUrl: null,
          totalUnits: 120,
          releaseStatus: 'ongoing',
          runtimeMinutes: null,
          isManual: false,
        },
      });

      const libraryListeners = new Set<(scopeId: string) => void>();
      jest.doMock('@/features/library', () => ({
        subscribeLibraryScope: (listener: (scopeId: string) => void) => {
          libraryListeners.add(listener);
          return () => libraryListeners.delete(listener);
        },
        useLibraryRepository: () => sqliteRepo,
      }));

      const catalogCore = await import('@/features/catalog/core');
      jest.doMock('@/features/catalog', () => ({
        ...catalogCore,
        useCatalogRepository: () => createPrototypeCatalogRepository(),
      }));

      const { SearchScreen } = await import('./search-screen');
      const { useOfflineLibrarySearch } = await import('./use-offline-library-search');

      const baseRepo = createPrototypeCatalogRepository();
      const cloudManhua = PROTOTYPE_CATALOG_ITEMS.find((i) => i.id === 'proto-manhua-cloud-river');
      const jadeManhua = PROTOTYPE_CATALOG_ITEMS.find((i) => i.id === 'proto-manhua-jade-pavilion');
      const mMovie = PROTOTYPE_CATALOG_ITEMS.find((i) => i.id === 'proto-movie-m');
      expect(cloudManhua).toBeDefined();
      expect(jadeManhua).toBeDefined();
      expect(mMovie).toBeDefined();
      if (cloudManhua === undefined || jadeManhua === undefined || mMovie === undefined) {
        return;
      }

      const customRepo: CatalogRepository = {
        mode: 'prototype',
        getHomeShelves: (req) => baseRepo.getHomeShelves(req),
        getDiscoverPage: (req) => baseRepo.getDiscoverPage(req),
        getMediaDetails: (req) => baseRepo.getMediaDetails(req),
        getPersonDetails: (req) => baseRepo.getPersonDetails(req),
        getProviderCapabilities: () => baseRepo.getProviderCapabilities(),
        getAttributions: () => baseRepo.getAttributions(),
        search: async (req) => {
          if (req.query.includes('missing')) {
            return {
              items: [],
              nextCursor: null,
              totalEstimate: 0,
              partial: false,
              failedProviders: [],
              freshness: {
                source: 'prototype',
                fetchedAt: '2026-11-27T00:00:00.000Z',
                expiresAt: null,
                stale: false,
                noStore: false,
              },
            };
          }
          const fixtures: typeof cloudManhua[] = [
            {
              ...jadeManhua,
              releaseYear: 2021,
              releaseStatus: 'completed',
              sourceRating: { provider: 'prototype', score: 9.4, scale: 10, voteCount: 100 },
            },
            {
              ...cloudManhua,
              releaseYear: 2025,
              releaseStatus: 'ongoing',
              sourceRating: { provider: 'prototype', score: 8.1, scale: 10, voteCount: 500 },
            },
            {
              ...mMovie,
              releaseYear: 2019,
              releaseStatus: 'completed',
              sourceRating: { provider: 'prototype', score: 7.5, scale: 10, voteCount: 200 },
            },
          ];
          const items =
            req.category === 'all'
              ? fixtures
              : fixtures.filter((item) => item.kind === req.category);
          return {
            items,
            nextCursor: null,
            totalEstimate: items.length,
            partial: false,
            failedProviders: [],
            freshness: {
              source: 'prototype',
              fetchedAt: '2026-11-27T00:00:00.000Z',
              expiresAt: null,
              stale: false,
              noStore: false,
            },
          };
        },
      };

      const onOpenMedia = jest.fn();
      const onOpenManualAdd = jest.fn();
      let tree: MockReactElement = { type: 'View', props: {} };
      const flushEffects = (): void => {
        const batch = pendingEffects.splice(0, pendingEffects.length);
        for (const effect of batch) {
          const slot = effects[effect.index];
          if (slot !== undefined && typeof slot.cleanup === 'function') {
            slot.cleanup();
          }
          const nextCleanup = effect.fn();
          if (slot !== undefined) {
            slot.cleanup = nextCleanup;
          }
        }
      };
      const renderScreen = (): MockReactElement => {
        for (let pass = 0; pass < 10; pass += 1) {
          stateCursor = 0;
          refCursor = 0;
          effectCursor = 0;
          stateChanged = false;
          const rendered: unknown = SearchScreen({
            scopeId: GUEST_SCOPE_ID,
            onOpenMedia,
            onOpenManualAdd,
            repository: customRepo,
          });
          if (isMockReactElement(rendered)) {
            tree = rendered;
          }
          flushEffects();
          if (!stateChanged && pendingEffects.length === 0) {
            break;
          }
        }
        return tree;
      };

      renderScreen();
      await flushMicrotasks();

      const categoryChips = findElements(
        tree,
        (el) =>
          el.type === 'Chip' &&
          typeof el.props.label === 'string' &&
          el.props.label.startsWith('common:mediaKinds.'),
      );
      expect(categoryChips.map((chip) => chip.props.label)).toEqual([
        'common:mediaKinds.all',
        'common:mediaKinds.movie',
        'common:mediaKinds.series',
        'common:mediaKinds.anime',
        'common:mediaKinds.manga',
        'common:mediaKinds.manhwa',
        'common:mediaKinds.manhua',
      ]);

      const manhuaChip = categoryChips.find(
        (chip) => chip.props.label === 'common:mediaKinds.manhua',
      );
      expect(manhuaChip).toBeDefined();
      readPropFn(manhuaChip, 'onPress')?.();
      renderScreen();

      const textInput = findElements(tree, (el) => el.type === 'TextInput')[0];
      expect(textInput).toBeDefined();
      readPropFn(textInput, 'onChangeText')?.('Missing Chronicle');
      renderScreen();

      const idleManualBtn = findElements(
        tree,
        (el) => el.props.testID === 'search-idle-manual-add-button',
      )[0];
      readPropFn(idleManualBtn, 'onPress')?.();
      expect(onOpenManualAdd).toHaveBeenLastCalledWith('Missing Chronicle', 'manhua');

      const submitInput = findElements(tree, (el) => el.type === 'TextInput')[0];
      await readPropFn(submitInput, 'onSubmitEditing')?.();
      await flushMicrotasks();
      renderScreen();

      const emptyManualBtn = findElements(
        tree,
        (el) => el.props.testID === 'search-empty-manual-add-button',
      )[0];
      readPropFn(emptyManualBtn, 'onPress')?.();
      expect(onOpenManualAdd).toHaveBeenLastCalledWith('Missing Chronicle', 'manhua');

      const allChip = findElements(
        tree,
        (el) => el.type === 'Chip' && el.props.label === 'common:mediaKinds.all',
      )[0];
      readPropFn(allChip, 'onPress')?.();
      renderScreen();

      const queryInput = findElements(tree, (el) => el.type === 'TextInput')[0];
      readPropFn(queryInput, 'onChangeText')?.('Cloud');
      renderScreen();
      const queryInputAfter = findElements(tree, (el) => el.type === 'TextInput')[0];
      await readPropFn(queryInputAfter, 'onSubmitEditing')?.();
      await flushMicrotasks();
      renderScreen();

      const sortNewestChip = findElements(
        tree,
        (el) => el.props.testID === 'search-sort-option-newest',
      )[0];
      readPropFn(sortNewestChip, 'onPress')?.();
      renderScreen();
      const flatListNewest = findElements(tree, (el) => el.type === 'FlatList')[0];
      expect(readFlatListIds(flatListNewest)).toEqual([
        'proto-manhua-cloud-river',
        'proto-manhua-jade-pavilion',
        'proto-movie-m',
      ]);

      const sortTopRatedChip = findElements(
        tree,
        (el) => el.props.testID === 'search-sort-option-topRated',
      )[0];
      readPropFn(sortTopRatedChip, 'onPress')?.();
      renderScreen();
      const flatListTopRated = findElements(tree, (el) => el.type === 'FlatList')[0];
      expect(readFlatListIds(flatListTopRated)).toEqual([
        'proto-manhua-jade-pavilion',
        'proto-manhua-cloud-river',
        'proto-movie-m',
      ]);

      const completedStatusChip = findElements(
        tree,
        (el) => el.props.testID === 'search-status-filter-completed',
      )[0];
      readPropFn(completedStatusChip, 'onPress')?.();
      renderScreen();
      const flatListCompleted = findElements(tree, (el) => el.type === 'FlatList')[0];
      expect(readFlatListIds(flatListCompleted)).toEqual([
        'proto-manhua-jade-pavilion',
        'proto-movie-m',
      ]);

      const hiatusStatusChip = findElements(
        tree,
        (el) => el.props.testID === 'search-status-filter-hiatus',
      )[0];
      readPropFn(hiatusStatusChip, 'onPress')?.();
      renderScreen();
      const flatListEmpty = findElements(tree, (el) => el.type === 'FlatList')[0];
      expect(flatListEmpty?.props.data).toEqual([]);
      const filteredEmptyState = findElements(
        flatListEmpty?.props.ListEmptyComponent,
        (el) => el.props.testID === 'search-filtered-empty-state',
      )[0];
      expect(filteredEmptyState).toBeDefined();
      const clearAction = filteredEmptyState?.props.primaryAction;
      expect(typeof clearAction === 'object' && clearAction !== null).toBe(true);
      if (
        typeof clearAction === 'object' &&
        clearAction !== null &&
        'label' in clearAction &&
        'onPress' in clearAction &&
        typeof clearAction.onPress === 'function'
      ) {
        expect(clearAction.label).toBe('search:clearFilters');
        Reflect.apply(clearAction.onPress, undefined, []);
      }
      renderScreen();

      const flatListRestored = findElements(tree, (el) => el.type === 'FlatList')[0];
      expect(readFlatListIds(flatListRestored)).toHaveLength(3);

      states.length = 0;
      refs.length = 0;
      effects.length = 0;
      pendingEffects.length = 0;

      let offlineMatches: readonly { readonly mediaId: string; readonly mediaKind: string }[] = [];
      const runOfflineHook = (category: 'all' | 'manhwa' | 'manhua'): void => {
        stateCursor = 0;
        refCursor = 0;
        effectCursor = 0;
        offlineMatches = useOfflineLibrarySearch(GUEST_SCOPE_ID, true, 'cloud', category);
        flushEffects();
      };

      runOfflineHook('manhwa');
      await flushMicrotasks();
      runOfflineHook('manhwa');
      expect(offlineMatches.map((m) => [m.mediaKind, m.mediaId])).toEqual([
        ['manhwa', 'local-manhwa-1'],
      ]);

      runOfflineHook('manhua');
      await flushMicrotasks();
      runOfflineHook('manhua');
      expect(offlineMatches.map((m) => [m.mediaKind, m.mediaId])).toEqual([
        ['manhua', 'local-manhua-1'],
      ]);

      runOfflineHook('all');
      await flushMicrotasks();
      runOfflineHook('all');
      expect(offlineMatches.map((m) => m.mediaKind).sort()).toEqual(['manhua', 'manhwa']);
    });
  });
});
