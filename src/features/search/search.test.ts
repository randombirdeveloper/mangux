import {
  PROTOTYPE_CATALOG_ITEMS,
  createPrototypeCatalogRepository,
  type CatalogPageResponse,
  type CatalogRepository,
  type SearchRequest,
} from '@/features/catalog/core';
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
          noStore: false,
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
});
