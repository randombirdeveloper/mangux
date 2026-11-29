import type { DiscoverSort, PrimaryMediaKind } from '@/types';
import {
  getSupportedSortsForCategory,
  type CatalogMode,
  type ContentLanguage,
  type ProviderCapabilityDescriptor,
} from '@/features/catalog/core';

export type DiscoverCategoryFilter = PrimaryMediaKind | 'all';

export interface DiscoverFilters {
  readonly category: DiscoverCategoryFilter;
  readonly genre: string | null;
  readonly year: number | null;
  readonly sort: DiscoverSort;
}

export interface DiscoverFiltersPatch {
  readonly category?: DiscoverCategoryFilter | undefined;
  readonly genre?: string | null | undefined;
  readonly year?: number | null | undefined;
  readonly sort?: DiscoverSort | undefined;
}

export type ActiveDiscoverFilter =
  | { readonly kind: 'category'; readonly value: PrimaryMediaKind }
  | { readonly kind: 'genre'; readonly value: string }
  | { readonly kind: 'year'; readonly value: number };

export type DiscoverQueryKey = readonly [
  'catalog',
  'discover',
  CatalogMode,
  DiscoverCategoryFilter,
  string | null,
  number | null,
  DiscoverSort,
  ContentLanguage,
  string,
  boolean,
];

export const DEFAULT_DISCOVER_FILTERS: DiscoverFilters = {
  category: 'all',
  genre: null,
  year: null,
  sort: 'popular',
};

export function getAvailableSortsForCategory(
  category: DiscoverCategoryFilter,
  capabilities: readonly ProviderCapabilityDescriptor[],
): readonly DiscoverSort[] {
  return getSupportedSortsForCategory(category, capabilities);
}

export function resolveDiscoverSortForCategory(
  requestedSort: DiscoverSort,
  category: DiscoverCategoryFilter,
  capabilities: readonly ProviderCapabilityDescriptor[],
): DiscoverSort {
  const availableSorts = getAvailableSortsForCategory(category, capabilities);
  if (availableSorts.includes(requestedSort)) {
    return requestedSort;
  }
  const firstSupported = availableSorts[0];
  return firstSupported !== undefined ? firstSupported : 'popular';
}

export function createInitialDiscoverFilters(
  initial: DiscoverFiltersPatch | undefined,
  capabilities: readonly ProviderCapabilityDescriptor[],
): DiscoverFilters {
  const category = initial?.category ?? DEFAULT_DISCOVER_FILTERS.category;
  const rawGenre = initial?.genre ?? DEFAULT_DISCOVER_FILTERS.genre;
  const genre = rawGenre !== null && rawGenre.trim().length > 0 ? rawGenre.trim() : null;
  const year = initial?.year ?? DEFAULT_DISCOVER_FILTERS.year;
  const requestedSort = initial?.sort ?? DEFAULT_DISCOVER_FILTERS.sort;
  const sort = resolveDiscoverSortForCategory(requestedSort, category, capabilities);

  return {
    category,
    genre,
    year,
    sort,
  };
}

export function updateDiscoverFilters(
  current: DiscoverFilters,
  patch: DiscoverFiltersPatch,
  capabilities: readonly ProviderCapabilityDescriptor[],
): DiscoverFilters {
  const nextCategory = patch.category !== undefined ? patch.category : current.category;
  const rawGenre = patch.genre !== undefined ? patch.genre : current.genre;
  const nextGenre = rawGenre !== null && rawGenre.trim().length > 0 ? rawGenre.trim() : null;
  const nextYear = patch.year !== undefined ? patch.year : current.year;
  const requestedSort = patch.sort !== undefined ? patch.sort : current.sort;
  const nextSort = resolveDiscoverSortForCategory(requestedSort, nextCategory, capabilities);

  return {
    category: nextCategory,
    genre: nextGenre,
    year: nextYear,
    sort: nextSort,
  };
}

export function removeActiveDiscoverFilter(
  current: DiscoverFilters,
  kind: ActiveDiscoverFilter['kind'],
  capabilities: readonly ProviderCapabilityDescriptor[],
): DiscoverFilters {
  switch (kind) {
    case 'category':
      return updateDiscoverFilters(current, { category: 'all' }, capabilities);
    case 'genre':
      return updateDiscoverFilters(current, { genre: null }, capabilities);
    case 'year':
      return updateDiscoverFilters(current, { year: null }, capabilities);
  }
}

export function clearDiscoverFilters(
  capabilities: readonly ProviderCapabilityDescriptor[],
): DiscoverFilters {
  return createInitialDiscoverFilters(undefined, capabilities);
}

export function getActiveDiscoverFilters(
  filters: DiscoverFilters,
): readonly ActiveDiscoverFilter[] {
  const active: ActiveDiscoverFilter[] = [];
  if (filters.category !== 'all') {
    active.push({ kind: 'category', value: filters.category });
  }
  if (filters.genre !== null && filters.genre.trim().length > 0) {
    active.push({ kind: 'genre', value: filters.genre });
  }
  if (filters.year !== null) {
    active.push({ kind: 'year', value: filters.year });
  }
  return active;
}

export function createDiscoverQueryKey(params: {
  readonly catalogMode: CatalogMode;
  readonly filters: DiscoverFilters;
  readonly contentLanguage: ContentLanguage;
  readonly region: string;
  readonly safeMode?: boolean | undefined;
}): DiscoverQueryKey {
  return [
    'catalog',
    'discover',
    params.catalogMode,
    params.filters.category,
    params.filters.genre,
    params.filters.year,
    params.filters.sort,
    params.contentLanguage,
    params.region,
    params.safeMode ?? true,
  ];
}
