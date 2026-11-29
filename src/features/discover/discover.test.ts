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

interface DiscoverMockElement {
  readonly type: unknown;
  readonly props: Record<string, unknown>;
}

function isDiscoverMockElement(node: unknown): node is DiscoverMockElement {
  return typeof node === 'object' && node !== null && 'type' in node && 'props' in node;
}

function findDiscoverElements(
  root: unknown,
  predicate: (el: DiscoverMockElement) => boolean,
): DiscoverMockElement[] {
  const matches: DiscoverMockElement[] = [];
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const child of node) {
        visit(child);
      }
      return;
    }
    if (!isDiscoverMockElement(node)) {
      return;
    }
    if (predicate(node)) {
      matches.push(node);
    }
    for (const key of ['children', 'ListHeaderComponent', 'ListEmptyComponent', 'footer']) {
      if (key in node.props) {
        visit(node.props[key]);
      }
    }
  };
  visit(root);
  return matches;
}

function readDiscoverPropFn(
  el: DiscoverMockElement | undefined,
  propName: string,
): ((...args: readonly unknown[]) => unknown) | undefined {
  if (el === undefined) {
    return undefined;
  }
  const fn = el.props[propName];
  if (typeof fn !== 'function') {
    return undefined;
  }
  return (...args: readonly unknown[]) => Reflect.apply(fn, undefined, args);
}

describe('Reactive capabilities, 6-category unlock, and expanded genre filtering in Discover', () => {
  test('unlocks all 6 categories reactively via refreshProviderCapabilities and filters anime, manhwa, manhua, and Martial Arts', async () => {
    const { RemoteCatalogRepository, getEnabledDiscoveryCategories } = await import(
      '@/features/catalog/core'
    );

    const remoteRepo = new RemoteCatalogRepository({
      baseUrl: 'https://api.mangux.app',
      fetchImpl: async (input) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        if (url.includes('/v1/capabilities')) {
          return new Response(
            JSON.stringify({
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
                  discoveryKinds: ['movie', 'series'],
                  detailKinds: ['movie', 'series'],
                },
                {
                  provider: 'kitsu',
                  searchKinds: ['anime', 'manga', 'manhwa', 'manhua'],
                  discoveryKinds: ['anime', 'manga', 'manhwa', 'manhua'],
                  detailKinds: ['anime', 'manga', 'manhwa', 'manhua'],
                },
                {
                  provider: 'mangaupdates',
                  searchKinds: ['manga', 'manhwa', 'manhua'],
                  discoveryKinds: ['manga', 'manhwa', 'manhua'],
                  detailKinds: ['manga', 'manhwa', 'manhua'],
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(JSON.stringify({}), { status: 404 });
      },
    });

    expect(getEnabledDiscoveryCategories(remoteRepo.getProviderCapabilities())).toEqual([]);
    let listenerCalls = 0;
    const unsubscribe = remoteRepo.subscribeProviderCapabilities(() => {
      listenerCalls += 1;
    });
    await remoteRepo.refreshProviderCapabilities();
    unsubscribe();

    expect(listenerCalls).toBe(1);
    expect(getEnabledDiscoveryCategories(remoteRepo.getProviderCapabilities())).toEqual([
      'movie',
      'series',
      'anime',
      'manga',
      'manhwa',
      'manhua',
    ]);

    const protoRepo = createPrototypeCatalogRepository();
    const manhuaMartial = await protoRepo.getDiscoverPage({
      category: 'manhua',
      genre: 'Martial Arts',
      year: null,
      sort: 'popular',
      cursor: null,
      pageSize: 10,
      contentLanguage: 'en',
      region: 'US',
    });
    expect(manhuaMartial.items.map((item) => item.id)).toContain('proto-manhua-cloud-river');
    expect(manhuaMartial.items.every((item) => item.kind === 'manhua')).toBe(true);

    const manhwaPage = await protoRepo.getDiscoverPage({
      category: 'manhwa',
      genre: null,
      year: null,
      sort: 'popular',
      cursor: null,
      pageSize: 10,
      contentLanguage: 'en',
      region: 'US',
    });
    expect(manhwaPage.items.length).toBeGreaterThanOrEqual(2);
    expect(manhwaPage.items.every((item) => item.kind === 'manhwa')).toBe(true);

    const animePage = await protoRepo.getDiscoverPage({
      category: 'anime',
      genre: null,
      year: null,
      sort: 'popular',
      cursor: null,
      pageSize: 10,
      contentLanguage: 'en',
      region: 'US',
    });
    expect(animePage.items.length).toBeGreaterThanOrEqual(1);
    expect(animePage.items.every((item) => item.kind === 'anime')).toBe(true);
  });

  test('DiscoverScreen subscribes to capability refresh, exposes all 6 category chips, Martial Arts genre, and filters manhwa/manhua/anime', async () => {
    await jest.isolateModulesAsync(async () => {
      const states: unknown[] = [];
      const effects: Array<{
        readonly deps: readonly unknown[] | undefined;
        cleanup?: (() => void) | void;
      }> = [];
      const pendingEffects: Array<{ readonly index: number; readonly fn: () => void | (() => void) }> = [];
      let stateCursor = 0;
      let effectCursor = 0;
      let stateChanged = false;

      const makeElement = (
        type: unknown,
        rawProps: Record<string, unknown> | null,
        ...children: unknown[]
      ): DiscoverMockElement => {
        const props = rawProps === null ? {} : { ...rawProps };
        if (children.length === 1) {
          props.children = children[0];
        } else if (children.length > 1) {
          props.children = children;
        }
        return { type, props };
      };

      jest.doMock('react', () => ({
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
        createContext: <T,>(defaultValue: T) => ({
          Provider: 'Provider',
          Consumer: 'Consumer',
          _currentValue: defaultValue,
        }),
        useContext: <T,>(ctx: { readonly _currentValue: T }): T => ctx._currentValue,
      }));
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
      jest.doMock('react-native-reanimated', () => ({
        __esModule: true,
        default: { View: 'View' },
        useAnimatedStyle: jest.fn(() => ({})),
        useSharedValue: jest.fn((v: number) => ({ value: v })),
        withTiming: jest.fn((v: unknown) => v),
      }));
      jest.doMock('react-native-safe-area-context', () => ({
        useSafeAreaInsets: jest.fn(() => ({ top: 0, right: 0, bottom: 0, left: 0 })),
      }));
      jest.doMock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: 'Ionicons' }));
      jest.doMock('react-native', () => ({
        FlatList: 'FlatList',
        RefreshControl: 'RefreshControl',
        StyleSheet: { create: <T,>(styles: T): T => styles },
        Text: 'Text',
        View: 'View',
        useWindowDimensions: () => ({ width: 420, height: 840 }),
      }));
      jest.doMock('react-i18next', () => ({
        useTranslation: () => ({ t: (key: string) => key }),
      }));
      jest.doMock('@/theme', () => ({
        useTheme: () => ({
          colors: {
            surface: '#000',
            text: '#fff',
            muted: '#888',
            accent: '#e11d48',
            onAccent: '#fff',
          },
          radii: { md: 8 },
          spacing: { md: 12, lg: 16, xxl: 32 },
          typography: {
            headline: { fontSize: 28, lineHeight: 32, fontWeight: '700' },
            sectionTitle: { fontSize: 20, lineHeight: 24, fontWeight: '700' },
            body: { fontSize: 15, lineHeight: 20 },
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
        Button: 'Button',
        Chip: 'Chip',
        ChipRow: 'ChipRow',
        EmptyState: 'EmptyState',
        ErrorBanner: 'ErrorBanner',
        SegmentedControl: 'SegmentedControl',
        Sheet: 'Sheet',
        Skeleton: 'Skeleton',
      }));
      jest.doMock('@/i18n', () => ({
        useLanguagePreferencesStore: (
          selector: (s: { contentLanguage: 'en'; discoveryRegion: 'US' }) => unknown,
        ) => selector({ contentLanguage: 'en', discoveryRegion: 'US' }),
      }));

      const recordedRequests: Array<{
        readonly category: string;
        readonly genre: string | null;
      }> = [];
      let currentCapabilities = createLiveProviderCapabilities();
      const listeners = new Set<() => void>();
      const protoRepo = createPrototypeCatalogRepository();

      const reactiveRepo = {
        mode: 'remote' as const,
        getHomeShelves: (req: Parameters<typeof protoRepo.getHomeShelves>[0]) =>
          protoRepo.getHomeShelves(req),
        getDiscoverPage: async (req: Parameters<typeof protoRepo.getDiscoverPage>[0]) => {
          recordedRequests.push({ category: req.category, genre: req.genre });
          return protoRepo.getDiscoverPage(req);
        },
        search: (req: Parameters<typeof protoRepo.search>[0]) => protoRepo.search(req),
        getMediaDetails: (req: Parameters<typeof protoRepo.getMediaDetails>[0]) =>
          protoRepo.getMediaDetails(req),
        getPersonDetails: (req: Parameters<typeof protoRepo.getPersonDetails>[0]) => protoRepo.getPersonDetails(req),
        getProviderCapabilities: () => currentCapabilities,
        subscribeProviderCapabilities: (listener: () => void) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        refreshProviderCapabilities: async () => {
          currentCapabilities = createLiveProviderCapabilities({
            tmdbMode: 'index',
            kitsuMode: 'live',
            mangaupdatesMode: 'live',
          });
          for (const listener of listeners) {
            listener();
          }
        },
        getAttributions: () => [],
      };

      const catalogCore = await import('@/features/catalog/core');
      jest.doMock('@/features/catalog', () => ({
        ...catalogCore,
        useCatalogRepository: () => reactiveRepo,
      }));
      jest.doMock('@tanstack/react-query', () => ({
        QueryClient: class {},
        useQueryClient: () => ({
          getQueryData: () => undefined,
        }),
        useInfiniteQuery: (options: {
          readonly enabled?: boolean;
          readonly queryFn: (ctx: { pageParam: string | null; signal: AbortSignal }) => Promise<{
            readonly items: readonly unknown[];
            readonly nextCursor: string | null;
            readonly totalEstimate: number | null;
            readonly partial: boolean;
            readonly failedProviders: readonly [];
            readonly freshness: {
              readonly source: 'live';
              readonly fetchedAt: string;
              readonly expiresAt: null;
              readonly stale: boolean;
              readonly noStore: boolean;
            };
          }>;
        }) => {
          if (options.enabled !== false) {
            void options.queryFn({
              pageParam: null,
              signal: new AbortController().signal,
            });
          }
          return {
            data: undefined,
            isLoading: false,
            isFetching: false,
            isFetchingNextPage: false,
            hasNextPage: false,
            isError: false,
            error: null,
            fetchNextPage: jest.fn(),
            refetch: jest.fn(),
          };
        },
      }));

      const { DiscoverScreen } = await import('./discover-screen');

      let tree: DiscoverMockElement = { type: 'View', props: {} };
      const onOpenMedia = jest.fn();
      const onOpenSearch = jest.fn();
      const renderScreen = (): DiscoverMockElement => {
        for (let pass = 0; pass < 10; pass += 1) {
          stateCursor = 0;
          effectCursor = 0;
          stateChanged = false;
          const rendered: unknown = DiscoverScreen({
            onOpenMedia,
            onOpenSearch,
            repository: reactiveRepo,
          });
          if (isDiscoverMockElement(rendered)) {
            tree = rendered;
          }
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
          if (!stateChanged && pendingEffects.length === 0) {
            break;
          }
        }
        return tree;
      };

      renderScreen();
      await Promise.resolve();
      await Promise.resolve();
      renderScreen();

      const headerChips = findDiscoverElements(
        tree,
        (el) =>
          el.type === 'Chip' &&
          typeof el.props.label === 'string' &&
          el.props.label.startsWith('common:mediaKinds.'),
      );
      const uniqueCategoryLabels = Array.from(
        new Set(headerChips.map((chip) => String(chip.props.label))),
      );
      expect(uniqueCategoryLabels).toEqual([
        'common:mediaKinds.all',
        'common:mediaKinds.movie',
        'common:mediaKinds.series',
        'common:mediaKinds.anime',
        'common:mediaKinds.manga',
        'common:mediaKinds.manhwa',
        'common:mediaKinds.manhua',
      ]);

      const martialArtsChip = findDiscoverElements(
        tree,
        (el) => el.type === 'Chip' && el.props.label === 'Martial Arts',
      )[0];
      expect(martialArtsChip).toBeDefined();

      const manhwaChip = headerChips.find((el) => el.props.label === 'common:mediaKinds.manhwa');
      readDiscoverPropFn(manhwaChip, 'onPress')?.();
      renderScreen();

      const manhuaChip = headerChips.find((el) => el.props.label === 'common:mediaKinds.manhua');
      readDiscoverPropFn(manhuaChip, 'onPress')?.();
      renderScreen();

      const animeChip = headerChips.find((el) => el.props.label === 'common:mediaKinds.anime');
      readDiscoverPropFn(animeChip, 'onPress')?.();
      renderScreen();

      const openFiltersChip = findDiscoverElements(
        tree,
        (el) => el.type === 'Chip' && el.props.label === 'catalog:discover.filters',
      )[0];
      readDiscoverPropFn(openFiltersChip, 'onPress')?.();
      renderScreen();

      const draftMartialArts = findDiscoverElements(
        tree,
        (el) => el.type === 'Chip' && el.props.label === 'Martial Arts',
      )[0];
      readDiscoverPropFn(draftMartialArts, 'onPress')?.();
      renderScreen();
      const applyBtn = findDiscoverElements(
        tree,
        (el) => el.type === 'Button' && el.props.label === 'catalog:discover.applyFilters',
      )[0];
      readDiscoverPropFn(applyBtn, 'onPress')?.();
      renderScreen();

      expect(recordedRequests.some((r) => r.category === 'manhwa')).toBe(true);
      expect(recordedRequests.some((r) => r.category === 'manhua')).toBe(true);
      expect(recordedRequests.some((r) => r.category === 'anime' && r.genre === 'Martial Arts')).toBe(true);
    });
  });
});
