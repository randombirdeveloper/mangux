import { useCallback, useEffect, useState } from 'react';
import {
  useInfiniteQuery,
  useQueryClient,
  type InfiniteData,
  type UseInfiniteQueryResult,
} from '@tanstack/react-query';
import {
  resolveEffectiveSafeMode,
  useAgePolicyStore,
  useAuthStore,
} from '@/features/auth';
import type { AppError, CatalogMediaItem, DiscoverSort, PrimaryMediaKind, ProviderId } from '@/types';
import {
  deduplicateCatalogItems,
  extractAppError,
  getCategoryAvailability,
  getEnabledDiscoveryCategories,
  type CatalogFreshness,
  type CatalogPageResponse,
  type CatalogRepository,
  type CategoryAvailability,
  type ContentLanguage,
} from '@/features/catalog/core';
import {
  clearDiscoverFilters,
  createDiscoverQueryKey,
  createInitialDiscoverFilters,
  getActiveDiscoverFilters,
  getAvailableSortsForCategory,
  removeActiveDiscoverFilter,
  updateDiscoverFilters,
  type ActiveDiscoverFilter,
  type DiscoverCategoryFilter,
  type DiscoverFilters,
  type DiscoverFiltersPatch,
  type DiscoverQueryKey,
} from './types';

const DEFAULT_DISCOVER_STALE_TIME_MS = 5 * 60 * 1000;
const DEFAULT_DISCOVER_GC_TIME_MS = 5 * 60 * 1000;
const INITIAL_DISCOVER_CURSOR: string | null = null;

function readEffectiveSafeModeSnapshot(): boolean {
  const authStatus = useAuthStore.getState().status;
  const agePolicy = useAgePolicyStore.getState();
  return resolveEffectiveSafeMode({
    authStatus,
    guestShowAdultContent: agePolicy.guestShowAdultContent,
    accountSafeMode: agePolicy.accountSafeMode,
    accountSafeModeLocked: agePolicy.accountSafeModeLocked,
  });
}

export interface UseDiscoverCatalogOptions {
  readonly repository: CatalogRepository;
  readonly contentLanguage: ContentLanguage;
  readonly region: string;
  readonly safeMode?: boolean | undefined;
  readonly initialFilters?: DiscoverFiltersPatch | undefined;
  readonly pageSize?: number | undefined;
  readonly enabled?: boolean | undefined;
}

export interface UseDiscoverCatalogResult {
  readonly queryKey: DiscoverQueryKey;
  readonly filters: DiscoverFilters;
  readonly activeFilters: readonly ActiveDiscoverFilter[];
  readonly hasActiveFilters: boolean;
  readonly availableSorts: readonly DiscoverSort[];
  readonly enabledCategories: readonly PrimaryMediaKind[];
  readonly categoryAvailability: readonly CategoryAvailability[];
  readonly isSelectedCategoryAvailable: boolean;
  readonly items: readonly CatalogMediaItem[];
  readonly totalEstimate: number | null;
  readonly partial: boolean;
  readonly failedProviders: readonly ProviderId[];
  readonly freshness: CatalogFreshness | null;
  readonly isLoading: boolean;
  readonly isFetching: boolean;
  readonly isFetchingNextPage: boolean;
  readonly hasNextPage: boolean;
  readonly isError: boolean;
  readonly appError: AppError | null;
  readonly setCategory: (category: DiscoverCategoryFilter) => void;
  readonly setGenre: (genre: string | null) => void;
  readonly setYear: (year: number | null) => void;
  readonly setSort: (sort: DiscoverSort) => void;
  readonly applyFilters: (patch: DiscoverFiltersPatch) => void;
  readonly removeFilter: (kind: ActiveDiscoverFilter['kind']) => void;
  readonly clearAll: () => void;
  readonly fetchNextPage: UseInfiniteQueryResult<
    InfiniteData<CatalogPageResponse, string | null>
  >['fetchNextPage'];
  readonly refetch: UseInfiniteQueryResult<
    InfiniteData<CatalogPageResponse, string | null>
  >['refetch'];
}

export function useDiscoverCatalog(options: UseDiscoverCatalogOptions): UseDiscoverCatalogResult {
  const {
    repository,
    contentLanguage,
    region,
    initialFilters,
    pageSize,
    enabled = true,
  } = options;

  const [capabilities, setCapabilities] = useState(() => repository.getProviderCapabilities());
  const [effectiveSafeMode, setEffectiveSafeMode] = useState<boolean>(readEffectiveSafeModeSnapshot);
  const safeMode = options.safeMode ?? effectiveSafeMode;

  useEffect(() => {
    const syncSafeMode = (): void => {
      setEffectiveSafeMode(readEffectiveSafeModeSnapshot());
    };
    syncSafeMode();
    const unsubscribeAuth = useAuthStore.subscribe(syncSafeMode);
    const unsubscribeAgePolicy = useAgePolicyStore.subscribe(syncSafeMode);
    return () => {
      unsubscribeAuth();
      unsubscribeAgePolicy();
    };
  }, []);

  useEffect(() => {
    setCapabilities(repository.getProviderCapabilities());
    const unsubscribe = repository.subscribeProviderCapabilities?.(() => {
      setCapabilities(repository.getProviderCapabilities());
    });
    return unsubscribe;
  }, [repository]);

  const [filters, setFilters] = useState<DiscoverFilters>(() =>
    createInitialDiscoverFilters(initialFilters, capabilities),
  );

  const availableSorts = getAvailableSortsForCategory(filters.category, capabilities);
  const categoryAvailability = getCategoryAvailability(capabilities);
  const enabledCategories = getEnabledDiscoveryCategories(capabilities);
  const isSelectedCategoryAvailable = availableSorts.length > 0;
  const activeFilters = getActiveDiscoverFilters(filters);

  const queryClient = useQueryClient();
  const queryKey = createDiscoverQueryKey({
    catalogMode: repository.mode,
    filters,
    contentLanguage,
    region,
    safeMode,
  });
  const cachedData =
    queryClient.getQueryData<InfiniteData<CatalogPageResponse, string | null>>(queryKey);
  const isKnownNoStore =
    cachedData?.pages.some((page) => page.freshness.noStore) ?? false;

  const query = useInfiniteQuery<
    CatalogPageResponse,
    Error,
    InfiniteData<CatalogPageResponse, string | null>,
    DiscoverQueryKey,
    string | null
  >({
    queryKey,
    enabled: enabled && isSelectedCategoryAvailable,
    initialPageParam: INITIAL_DISCOVER_CURSOR,
    staleTime: (currentQuery) => {
      const pages = currentQuery.state.data?.pages;
      const hasNoStore = pages?.some((page) => page.freshness.noStore) ?? false;
      return hasNoStore ? 0 : DEFAULT_DISCOVER_STALE_TIME_MS;
    },
    gcTime: isKnownNoStore ? 0 : DEFAULT_DISCOVER_GC_TIME_MS,
    queryFn: ({ pageParam, signal }) =>
      repository.getDiscoverPage({
        category: filters.category,
        genre: filters.genre,
        year: filters.year,
        sort: filters.sort,
        cursor: pageParam,
        pageSize,
        contentLanguage,
        region,
        safeMode,
        signal,
      }),
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });

  const setCategory = useCallback(
    (category: DiscoverCategoryFilter) => {
      setFilters((current) => updateDiscoverFilters(current, { category }, capabilities));
    },
    [capabilities],
  );

  const setGenre = useCallback(
    (genre: string | null) => {
      setFilters((current) => updateDiscoverFilters(current, { genre }, capabilities));
    },
    [capabilities],
  );

  const setYear = useCallback(
    (year: number | null) => {
      setFilters((current) => updateDiscoverFilters(current, { year }, capabilities));
    },
    [capabilities],
  );

  const setSort = useCallback(
    (sort: DiscoverSort) => {
      setFilters((current) => updateDiscoverFilters(current, { sort }, capabilities));
    },
    [capabilities],
  );

  const applyFilters = useCallback(
    (patch: DiscoverFiltersPatch) => {
      setFilters((current) => updateDiscoverFilters(current, patch, capabilities));
    },
    [capabilities],
  );

  const removeFilter = useCallback(
    (kind: ActiveDiscoverFilter['kind']) => {
      setFilters((current) => removeActiveDiscoverFilter(current, kind, capabilities));
    },
    [capabilities],
  );

  const clearAll = useCallback(() => {
    setFilters(clearDiscoverFilters(capabilities));
  }, [capabilities]);

  const pages = query.data?.pages ?? [];
  const items = deduplicateCatalogItems(pages.flatMap((page) => page.items));
  const latestPage = pages.length > 0 ? pages[pages.length - 1] : undefined;
  const partial = pages.some((page) => page.partial);
  const failedProviders = Array.from(
    new Set(pages.flatMap((page) => page.failedProviders)),
  );
  const appError = query.error !== null ? extractAppError(query.error) : null;

  return {
    queryKey,
    filters,
    activeFilters,
    hasActiveFilters: activeFilters.length > 0,
    availableSorts,
    enabledCategories,
    categoryAvailability,
    isSelectedCategoryAvailable,
    items,
    totalEstimate: latestPage?.totalEstimate ?? null,
    partial,
    failedProviders,
    freshness: latestPage?.freshness ?? null,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isFetchingNextPage: query.isFetchingNextPage,
    hasNextPage: query.hasNextPage,
    isError: query.isError,
    appError,
    setCategory,
    setGenre,
    setYear,
    setSort,
    applyFilters,
    removeFilter,
    clearAll,
    fetchNextPage: query.fetchNextPage,
    refetch: query.refetch,
  };
}
