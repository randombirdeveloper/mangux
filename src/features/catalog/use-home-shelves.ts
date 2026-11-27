import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import type { AppError, CatalogMediaItem } from '@/types';
import type { ContentLanguage } from './normalizer';
import type { CatalogMode } from './provider-registry';
import {
  extractAppError,
  type CatalogFreshness,
  type CatalogRepository,
  type HomeShelf,
  type HomeShelvesResponse,
} from './repository';

const DEFAULT_HOME_STALE_TIME_MS = 5 * 60 * 1000;
const DEFAULT_HOME_GC_TIME_MS = 5 * 60 * 1000;

export type HomeShelvesQueryKey = readonly [
  'catalog',
  'home',
  CatalogMode,
  ContentLanguage,
  string,
];

export interface HomeShelvesQueryKeyParams {
  readonly catalogMode: CatalogMode;
  readonly contentLanguage: ContentLanguage;
  readonly region: string;
}

export function createHomeShelvesQueryKey(
  params: HomeShelvesQueryKeyParams,
): HomeShelvesQueryKey {
  return ['catalog', 'home', params.catalogMode, params.contentLanguage, params.region];
}

export interface UseHomeShelvesOptions {
  readonly repository: CatalogRepository;
  readonly contentLanguage: ContentLanguage;
  readonly region: string;
  readonly enabled?: boolean | undefined;
}

export interface UseHomeShelvesResult {
  readonly queryKey: HomeShelvesQueryKey;
  readonly data: HomeShelvesResponse | undefined;
  readonly featured: readonly CatalogMediaItem[];
  readonly shelves: readonly HomeShelf[];
  readonly partial: boolean;
  readonly failedShelfIds: readonly string[];
  readonly freshness: CatalogFreshness | null;
  readonly isNoStore: boolean;
  readonly isLoading: boolean;
  readonly isFetching: boolean;
  readonly isError: boolean;
  readonly appError: AppError | null;
  readonly refetch: UseQueryResult<HomeShelvesResponse>['refetch'];
}

export function useHomeShelves(options: UseHomeShelvesOptions): UseHomeShelvesResult {
  const { repository, contentLanguage, region, enabled = true } = options;
  const queryClient = useQueryClient();
  const queryKey = createHomeShelvesQueryKey({
    catalogMode: repository.mode,
    contentLanguage,
    region,
  });
  const cachedData = queryClient.getQueryData<HomeShelvesResponse>(queryKey);
  const isKnownNoStore = cachedData?.freshness.noStore === true;

  const query = useQuery<HomeShelvesResponse, Error, HomeShelvesResponse, HomeShelvesQueryKey>({
    queryKey,
    enabled,
    staleTime: (currentQuery) =>
      currentQuery.state.data?.freshness.noStore === true ? 0 : DEFAULT_HOME_STALE_TIME_MS,
    gcTime: isKnownNoStore ? 0 : DEFAULT_HOME_GC_TIME_MS,
    queryFn: ({ signal }) =>
      repository.getHomeShelves({
        contentLanguage,
        region,
        signal,
      }),
  });

  const response = query.data;
  const appError = query.error !== null ? extractAppError(query.error) : null;

  return {
    queryKey,
    data: response,
    featured: response?.featured ?? [],
    shelves: response?.shelves ?? [],
    partial: response?.partial ?? false,
    failedShelfIds: response?.failedShelfIds ?? [],
    freshness: response?.freshness ?? null,
    isNoStore: response?.freshness.noStore ?? false,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isError: query.isError,
    appError,
    refetch: query.refetch,
  };
}
