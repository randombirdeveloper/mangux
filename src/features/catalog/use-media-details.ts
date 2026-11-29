import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  useQueries,
  useQuery,
  useQueryClient,
  type UseQueryResult,
} from '@tanstack/react-query';
import type { AppError, CatalogMediaDetail, MediaUnit } from '@/types';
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
const DEFAULT_BATCH_MAX_ITEMS = 12;
const EMPTY_MEDIA_UNITS: readonly MediaUnit[] = [];

interface AuthSafeModeBridge {
  readonly readSafeMode: () => boolean;
  readonly subscribe: (listener: () => void) => () => void;
}

function isContainerValue(value: unknown): value is object {
  return (typeof value === 'object' && value !== null) || typeof value === 'function';
}

function readAuthSafeModeBridge(): AuthSafeModeBridge | null {
  try {
    const mod: unknown = require('@/features/auth');
    if (!isContainerValue(mod)) {
      return null;
    }
    const authStore: unknown = Reflect.get(mod, 'useAuthStore');
    const agePolicyStore: unknown = Reflect.get(mod, 'useAgePolicyStore');
    const resolveFn: unknown = Reflect.get(mod, 'resolveEffectiveSafeMode');
    if (
      isContainerValue(authStore) &&
      isContainerValue(agePolicyStore) &&
      typeof resolveFn === 'function'
    ) {
      const getAuthState: unknown = Reflect.get(authStore, 'getState');
      const subscribeAuth: unknown = Reflect.get(authStore, 'subscribe');
      const getAgeState: unknown = Reflect.get(agePolicyStore, 'getState');
      const subscribeAge: unknown = Reflect.get(agePolicyStore, 'subscribe');
      if (
        typeof getAuthState === 'function' &&
        typeof subscribeAuth === 'function' &&
        typeof getAgeState === 'function' &&
        typeof subscribeAge === 'function'
      ) {
        return {
          readSafeMode: () => {
            const authState: unknown = Reflect.apply(getAuthState, authStore, []);
            const ageState: unknown = Reflect.apply(getAgeState, agePolicyStore, []);
            if (!isContainerValue(authState) || !isContainerValue(ageState)) {
              return true;
            }
            const resolved: unknown = Reflect.apply(resolveFn, undefined, [
              {
                authStatus: Reflect.get(authState, 'status'),
                guestShowAdultContent: Reflect.get(ageState, 'guestShowAdultContent'),
                accountSafeMode: Reflect.get(ageState, 'accountSafeMode'),
                accountSafeModeLocked: Reflect.get(ageState, 'accountSafeModeLocked'),
              },
            ]);
            return typeof resolved === 'boolean' ? resolved : true;
          },
          subscribe: (listener: () => void) => {
            const unsubAuth: unknown = Reflect.apply(subscribeAuth, authStore, [listener]);
            const unsubAge: unknown = Reflect.apply(subscribeAge, agePolicyStore, [listener]);
            return () => {
              if (typeof unsubAuth === 'function') {
                Reflect.apply(unsubAuth, undefined, []);
              }
              if (typeof unsubAge === 'function') {
                Reflect.apply(unsubAge, undefined, []);
              }
            };
          },
        };
      }
    }
    const useEffectiveFn: unknown = Reflect.get(mod, 'useEffectiveSafeMode');
    if (typeof useEffectiveFn === 'function') {
      return {
        readSafeMode: () => {
          const resolved: unknown = Reflect.apply(useEffectiveFn, undefined, []);
          return typeof resolved === 'boolean' ? resolved : true;
        },
        subscribe: () => () => undefined,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function useEffectiveSafeModePreference(override?: boolean | undefined): boolean {
  const [effectiveSafeMode, setEffectiveSafeMode] = useState<boolean>(() => {
    if (override !== undefined) {
      return override;
    }
    const bridge = readAuthSafeModeBridge();
    return bridge !== null ? bridge.readSafeMode() : true;
  });

  useEffect(() => {
    if (override !== undefined) {
      return;
    }
    const bridge = readAuthSafeModeBridge();
    if (bridge === null) {
      return;
    }
    const sync = (): void => {
      setEffectiveSafeMode(bridge.readSafeMode());
    };
    sync();
    return bridge.subscribe(sync);
  }, [override]);

  return override ?? effectiveSafeMode;
}

export type MediaDetailsEpisodeRatingsVariant = 'base' | 'imdb';

export type MediaDetailsQueryKey = readonly [
  'catalog',
  'media',
  CatalogMode,
  string,
  ContentLanguage,
  string,
  boolean,
  MediaDetailsEpisodeRatingsVariant,
];

export interface MediaDetailsQueryKeyParams {
  readonly catalogMode: CatalogMode;
  readonly mediaId: string;
  readonly contentLanguage: ContentLanguage;
  readonly region: string;
  readonly safeMode?: boolean | undefined;
  readonly episodeRatings?: MediaDetailsEpisodeRatingsVariant | undefined;
}

export function createMediaDetailsQueryKey(
  params: MediaDetailsQueryKeyParams,
): MediaDetailsQueryKey {
  const variant: MediaDetailsEpisodeRatingsVariant =
    params.episodeRatings === 'imdb' ? 'imdb' : 'base';
  return [
    'catalog',
    'media',
    params.catalogMode,
    params.mediaId,
    params.contentLanguage,
    params.region,
    params.safeMode ?? true,
    variant,
  ];
}

export interface UseMediaDetailsOptions {
  readonly repository: CatalogRepository;
  readonly mediaId: string;
  readonly contentLanguage: ContentLanguage;
  readonly region: string;
  readonly safeMode?: boolean | undefined;
  readonly episodeRatings?: 'imdb' | undefined;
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
  const {
    repository,
    mediaId,
    contentLanguage,
    region,
    episodeRatings,
    enabled = true,
  } = options;
  const safeMode = useEffectiveSafeModePreference(options.safeMode);
  const queryClient = useQueryClient();
  const trimmedMediaId = mediaId.trim();
  const variant: MediaDetailsEpisodeRatingsVariant =
    episodeRatings === 'imdb' ? 'imdb' : 'base';

  const queryKey = useMemo(
    () =>
      createMediaDetailsQueryKey({
        catalogMode: repository.mode,
        mediaId: trimmedMediaId,
        contentLanguage,
        region,
        safeMode,
        episodeRatings: variant,
      }),
    [contentLanguage, region, repository.mode, safeMode, trimmedMediaId, variant],
  );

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
        safeMode,
        ...(episodeRatings === 'imdb' ? { episodeRatings: 'imdb' } : {}),
        signal,
      }),
  });

  const response = query.data;
  const item = response?.item ?? null;
  const isNoStoreResponse = response?.freshness.noStore === true || isKnownNoStore;

  useEffect(() => {
    if (!enabled && isNoStoreResponse) {
      queryClient.removeQueries({ queryKey, exact: true });
      return;
    }
    if (!isNoStoreResponse) {
      return;
    }
    return () => {
      queryClient.removeQueries({ queryKey, exact: true });
    };
  }, [enabled, isNoStoreResponse, queryClient, queryKey]);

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

export interface UseBatchMediaDetailsOptions {
  readonly repository: CatalogRepository;
  readonly mediaIds: readonly string[];
  readonly contentLanguage: ContentLanguage;
  readonly region: string;
  readonly safeMode?: boolean | undefined;
  readonly maxItems?: number | undefined;
  readonly enabled?: boolean | undefined;
}

export interface UseBatchMediaDetailsResult {
  readonly detailsByMediaId: Readonly<Record<string, CatalogMediaDetail>>;
  readonly getDetail: (mediaId: string) => CatalogMediaDetail | null;
  readonly getUnits: (mediaId: string) => readonly MediaUnit[];
}

export function useBatchMediaDetails(
  options: UseBatchMediaDetailsOptions,
): UseBatchMediaDetailsResult {
  const {
    repository,
    mediaIds,
    contentLanguage,
    region,
    maxItems = DEFAULT_BATCH_MAX_ITEMS,
    enabled = true,
  } = options;
  const safeMode = useEffectiveSafeModePreference(options.safeMode);
  const queryClient = useQueryClient();

  const normalizedMediaIds = useMemo(() => {
    const limit = Math.max(0, maxItems);
    if (limit === 0) {
      return [];
    }
    const seen = new Set<string>();
    const result: string[] = [];
    for (const rawId of mediaIds) {
      const trimmed = rawId.trim();
      if (trimmed.length === 0 || seen.has(trimmed)) {
        continue;
      }
      seen.add(trimmed);
      result.push(trimmed);
      if (result.length >= limit) {
        break;
      }
    }
    return result;
  }, [maxItems, mediaIds]);

  const queryEntries = useMemo(
    () =>
      normalizedMediaIds.map((mediaId) => {
        const queryKey = createMediaDetailsQueryKey({
          catalogMode: repository.mode,
          mediaId,
          contentLanguage,
          region,
          safeMode,
          episodeRatings: 'base',
        });
        const cachedData = queryClient.getQueryData<MediaDetailResponse>(queryKey);
        return {
          mediaId,
          queryKey,
          isKnownNoStore: cachedData?.freshness.noStore === true,
        };
      }),
    [contentLanguage, normalizedMediaIds, queryClient, region, repository.mode, safeMode],
  );

  const results = useQueries({
    queries: queryEntries.map((entry) => ({
      queryKey: entry.queryKey,
      enabled,
      staleTime: (currentQuery: { readonly state: { readonly data?: MediaDetailResponse | undefined } }) =>
        currentQuery.state.data?.freshness.noStore === true ? 0 : DEFAULT_DETAIL_STALE_TIME_MS,
      gcTime: entry.isKnownNoStore ? 0 : DEFAULT_DETAIL_GC_TIME_MS,
      queryFn: ({ signal }: { readonly signal: AbortSignal }) =>
        repository.getMediaDetails({
          mediaId: entry.mediaId,
          contentLanguage,
          region,
          safeMode,
          signal,
        }),
    })),
  });

  const noStoreKeysRef = useRef<Map<string, MediaDetailsQueryKey>>(new Map());

  useEffect(() => {
    const activeKeys = new Set<string>();
    for (let index = 0; index < queryEntries.length; index += 1) {
      const entry = queryEntries[index];
      const result = results[index];
      if (entry === undefined) {
        continue;
      }
      const serializedKey = JSON.stringify(entry.queryKey);
      activeKeys.add(serializedKey);
      if (result?.data?.freshness.noStore === true) {
        noStoreKeysRef.current.set(serializedKey, entry.queryKey);
      }
    }

    for (const [serializedKey, queryKey] of noStoreKeysRef.current.entries()) {
      if (!activeKeys.has(serializedKey)) {
        queryClient.removeQueries({ queryKey, exact: true });
        noStoreKeysRef.current.delete(serializedKey);
      }
    }
  }, [queryClient, queryEntries, results]);

  useEffect(() => {
    const noStoreKeys = noStoreKeysRef.current;
    return () => {
      for (const queryKey of noStoreKeys.values()) {
        queryClient.removeQueries({ queryKey, exact: true });
      }
      noStoreKeys.clear();
    };
  }, [queryClient]);

  const prevDetailsRef = useRef<Readonly<Record<string, CatalogMediaDetail>>>({});
  const detailsByMediaId = useMemo(() => {
    const next: Record<string, CatalogMediaDetail> = {};
    for (let index = 0; index < queryEntries.length; index += 1) {
      const entry = queryEntries[index];
      const result = results[index];
      if (entry !== undefined && result?.data !== undefined) {
        next[entry.mediaId] = result.data.item;
      }
    }
    const prev = prevDetailsRef.current;
    const prevKeys = Object.keys(prev);
    const nextKeys = Object.keys(next);
    if (
      prevKeys.length === nextKeys.length &&
      nextKeys.every((key) => prev[key] === next[key])
    ) {
      return prev;
    }
    prevDetailsRef.current = next;
    return next;
  }, [queryEntries, results]);

  const getDetail = useCallback(
    (mediaId: string): CatalogMediaDetail | null => detailsByMediaId[mediaId] ?? null,
    [detailsByMediaId],
  );

  const getUnits = useCallback(
    (mediaId: string): readonly MediaUnit[] => detailsByMediaId[mediaId]?.units ?? EMPTY_MEDIA_UNITS,
    [detailsByMediaId],
  );

  return {
    detailsByMediaId,
    getDetail,
    getUnits,
  };
}
