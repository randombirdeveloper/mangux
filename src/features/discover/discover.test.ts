import {
  PROTOTYPE_PROVIDER_CAPABILITIES,
  createLiveProviderCapabilities,
  createPrototypeCatalogRepository,
} from '@/features/catalog/core';
import {
  DEFAULT_DISCOVER_FILTERS,
  clearDiscoverFilters,
  createDiscoverQueryKey,
  createInitialDiscoverFilters,
  getActiveDiscoverFilters,
  getAvailableSortsForCategory,
  removeActiveDiscoverFilter,
  updateDiscoverFilters,
} from './types';

describe('discover sort capability gating', () => {
  test('prototype capabilities unlock all sorts for all 5 categories', () => {
    expect(getAvailableSortsForCategory('all', PROTOTYPE_PROVIDER_CAPABILITIES)).toEqual([
      'popular',
      'trending',
      'releaseDate',
      'topRated',
    ]);
    expect(getAvailableSortsForCategory('manhwa', PROTOTYPE_PROVIDER_CAPABILITIES)).toEqual([
      'popular',
      'trending',
      'releaseDate',
      'topRated',
    ]);
  });

  test('live capabilities restrict sorts and categories to approved providers', () => {
    const tmdbOnly = createLiveProviderCapabilities({ tmdbMode: 'cache' });
    expect(getAvailableSortsForCategory('movie', tmdbOnly)).toEqual([
      'popular',
      'trending',
      'releaseDate',
      'topRated',
    ]);
    expect(getAvailableSortsForCategory('series', tmdbOnly)).toEqual([
      'popular',
      'trending',
      'releaseDate',
      'topRated',
    ]);
    expect(getAvailableSortsForCategory('anime', tmdbOnly)).toEqual([]);
    expect(getAvailableSortsForCategory('manga', tmdbOnly)).toEqual([]);
    expect(getAvailableSortsForCategory('manhwa', tmdbOnly)).toEqual([]);

    const malOnly = createLiveProviderCapabilities({ malMode: 'cache' });
    expect(getAvailableSortsForCategory('anime', malOnly)).toEqual(['popular', 'topRated']);
    expect(getAvailableSortsForCategory('movie', malOnly)).toEqual([]);
  });

  test('reconciles unsupported sort when switching to a restricted category', () => {
    const mixedCapabilities = createLiveProviderCapabilities({
      tmdbMode: 'cache',
      malMode: 'cache',
    });

    const initial = createInitialDiscoverFilters(
      { category: 'movie', sort: 'trending' },
      mixedCapabilities,
    );
    expect(initial.sort).toBe('trending');

    const switchedToAnime = updateDiscoverFilters(
      initial,
      { category: 'anime' },
      mixedCapabilities,
    );
    expect(switchedToAnime.category).toBe('anime');
    expect(switchedToAnime.sort).toBe('popular');
  });
});

describe('discover filter state and pagination reset', () => {
  test('tracks active filters, removes individually, and clears all', () => {
    const configured = updateDiscoverFilters(
      DEFAULT_DISCOVER_FILTERS,
      { category: 'anime', genre: 'Fantasy', year: 2025, sort: 'topRated' },
      PROTOTYPE_PROVIDER_CAPABILITIES,
    );

    expect(getActiveDiscoverFilters(configured)).toEqual([
      { kind: 'category', value: 'anime' },
      { kind: 'genre', value: 'Fantasy' },
      { kind: 'year', value: 2025 },
    ]);

    const withoutGenre = removeActiveDiscoverFilter(
      configured,
      'genre',
      PROTOTYPE_PROVIDER_CAPABILITIES,
    );
    expect(withoutGenre.genre).toBeNull();
    expect(withoutGenre.category).toBe('anime');

    const cleared = clearDiscoverFilters(PROTOTYPE_PROVIDER_CAPABILITIES);
    expect(cleared).toEqual(DEFAULT_DISCOVER_FILTERS);
    expect(getActiveDiscoverFilters(cleared)).toEqual([]);
  });

  test('produces distinct query keys and resets cursor pagination when filters or sort change', async () => {
    const repo = createPrototypeCatalogRepository();
    const baseFilters = DEFAULT_DISCOVER_FILTERS;
    const sortedFilters = updateDiscoverFilters(
      baseFilters,
      { sort: 'topRated' },
      PROTOTYPE_PROVIDER_CAPABILITIES,
    );

    const keyPopular = createDiscoverQueryKey({
      catalogMode: 'prototype',
      filters: baseFilters,
      contentLanguage: 'tr',
      region: 'TR',
    });
    const keyTopRated = createDiscoverQueryKey({
      catalogMode: 'prototype',
      filters: sortedFilters,
      contentLanguage: 'tr',
      region: 'TR',
    });
    expect(keyPopular).not.toEqual(keyTopRated);

    const page1 = await repo.getDiscoverPage({
      ...baseFilters,
      cursor: null,
      pageSize: 5,
      contentLanguage: 'tr',
      region: 'TR',
    });
    expect(page1.items).toHaveLength(5);
    expect(page1.nextCursor).not.toBeNull();

    const page2 = await repo.getDiscoverPage({
      ...baseFilters,
      cursor: page1.nextCursor,
      pageSize: 5,
      contentLanguage: 'tr',
      region: 'TR',
    });
    expect(page2.items.length).toBeGreaterThan(0);
    const overlap = page2.items.filter((item) =>
      page1.items.some((existing) => existing.id === item.id),
    );
    expect(overlap).toHaveLength(0);

    await expect(
      repo.getDiscoverPage({
        ...sortedFilters,
        cursor: page1.nextCursor,
        pageSize: 5,
        contentLanguage: 'tr',
        region: 'TR',
      }),
    ).rejects.toMatchObject({
      appError: { kind: 'validation', field: 'cursor' },
    });

    const resetPage = await repo.getDiscoverPage({
      ...sortedFilters,
      cursor: null,
      pageSize: 5,
      contentLanguage: 'tr',
      region: 'TR',
    });
    expect(resetPage.items).toHaveLength(5);
    const firstScore = resetPage.items[0]?.sourceRating?.score ?? 0;
    const lastScore = resetPage.items[4]?.sourceRating?.score ?? 0;
    expect(firstScore).toBeGreaterThanOrEqual(lastScore);
  });
});
