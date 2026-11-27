import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import type { AppError, CatalogMediaDetail } from '@/types';
import type { ContentLanguage } from './normalizer';
import type { CatalogMode } from './provider-registry';
import {
  extractAppError,
  type CatalogFreshness,
  type CatalogRepository,
  type MediaDetailResponse,
} from './repository';

const DEFAULT_DETAIL_STALE_TIME_MS = 15 * 60 * 1000;
const DEFAULT_DETAIL_GC_TIME_MS = 15 * 60 * 1000;

export type MediaDetailsQueryKey = readonly [
  'catalog',
  'media',
  CatalogMode,
  string,
  ContentLanguage,
  string,
];

export interface MediaDetailsQueryKeyParams {
  readonly catalogMode: CatalogMode;
  readonly mediaId: string;
  readonly contentLanguage: ContentLanguage;
  readonly region: string;
}

export function createMediaDetailsQueryKey(
  params: MediaDetailsQueryKeyParams,
): MediaDetailsQueryKey {
  return [
    'catalog',
    'media',
    params.catalogMode,
    params.mediaId,
    params.contentLanguage,
    params.region,
  ];
}

export interface UseMediaDetailsOptions {
  readonly repository: CatalogRepository;
  readonly mediaId: string;
  readonly contentLanguage: ContentLanguage;
  readonly region: string;
  readonly enabled?: boolean | undefined;
}

export interface UseMediaDetailsResult {
  readonly queryKey: MediaDetailsQueryKey;
  readonly data: MediaDetailResponse | undefined;
  readonly item: CatalogMediaDetail | null;
  readonly freshness: CatalogFreshness | null;
  readonly isTombstoned: boolean;
  readonly isNoStore: boolean;
  readonly isLoading: boolean;
  readonly isFetching: boolean;
  readonly isError: boolean;
  readonly appError: AppError | null;
  readonly refetch: UseQueryResult<MediaDetailResponse>['refetch'];
}

export function useMediaDetails(options: UseMediaDetailsOptions): UseMediaDetailsResult {
  const { repository, mediaId, contentLanguage, region, enabled = true } = options;
  const queryClient = useQueryClient();
  const trimmedMediaId = mediaId.trim();
  const queryKey = createMediaDetailsQueryKey({
    catalogMode: repository.mode,
    mediaId: trimmedMediaId,
    contentLanguage,
    region,
  });
  const cachedData = queryClient.getQueryData<MediaDetailResponse>(queryKey);
  const isKnownNoStore = cachedData?.freshness.noStore === true;

  const query = useQuery<MediaDetailResponse, Error, MediaDetailResponse, MediaDetailsQueryKey>({
    queryKey,
    enabled: enabled && trimmedMediaId.length > 0,
    staleTime: (currentQuery) =>
      currentQuery.state.data?.freshness.noStore === true ? 0 : DEFAULT_DETAIL_STALE_TIME_MS,
    gcTime: isKnownNoStore ? 0 : DEFAULT_DETAIL_GC_TIME_MS,
    queryFn: ({ signal }) =>
      repository.getMediaDetails({
        mediaId: trimmedMediaId,
        contentLanguage,
        region,
        signal,
      }),
  });

  const response = query.data;
  const item = response?.item ?? null;
  const appError = query.error !== null ? extractAppError(query.error) : null;

  return {
    queryKey,
    data: response,
    item,
    freshness: response?.freshness ?? null,
    isTombstoned: item?.isTombstoned ?? false,
    isNoStore: response?.freshness.noStore ?? false,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isError: query.isError,
    appError,
    refetch: query.refetch,
  };
}
