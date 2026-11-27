import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';

import { useAuthStore } from '@/features/auth';
import { useCatalogRepository } from '@/features/catalog';
import { LibraryScreen } from '@/features/library';
import { useLanguagePreferencesStore } from '@/i18n';
import type { CatalogMediaDetail, MediaUnit } from '@/types';

import { parseLibraryRouteParams } from '../route-params';

const MAX_DETAIL_CACHE_ENTRIES = 50;

export default function LibraryTabRoute(): ReactElement {
  const router = useRouter();
  const rawParams = useLocalSearchParams();
  const parsed = parseLibraryRouteParams(rawParams);

  const activeScopeId = useAuthStore((state) => state.activeScopeId);
  const authStatus = useAuthStore((state) => state.status);
  const isGuest = authStatus !== 'authenticated';
  const isReauthRequired = authStatus === 'reauthRequired';

  const catalogRepository = useCatalogRepository();
  const contentLanguage = useLanguagePreferencesStore((state) => state.contentLanguage);
  const discoveryRegion = useLanguagePreferencesStore((state) => state.discoveryRegion);

  const [detailsByMediaId, setDetailsByMediaId] = useState<
    Readonly<Record<string, CatalogMediaDetail>>
  >({});
  const detailCacheRef = useRef<Map<string, CatalogMediaDetail>>(new Map());
  const inFlightDetailIdsRef = useRef<Set<string>>(new Set());
  const failedDetailIdsRef = useRef<Set<string>>(new Set());
  const noStoreDetailIdsRef = useRef<Set<string>>(new Set());
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      for (const noStoreId of noStoreDetailIdsRef.current) {
        detailCacheRef.current.delete(noStoreId);
      }
      noStoreDetailIdsRef.current.clear();
    };
  }, []);

  useEffect(() => {
    detailCacheRef.current.clear();
    inFlightDetailIdsRef.current.clear();
    failedDetailIdsRef.current.clear();
    noStoreDetailIdsRef.current.clear();
    setDetailsByMediaId({});
  }, [catalogRepository, contentLanguage, discoveryRegion]);

  const prefetchCatalogDetails = useCallback(
    (mediaIds: readonly string[]) => {
      const missingIds = mediaIds.filter(
        (id) =>
          !detailCacheRef.current.has(id) &&
          !inFlightDetailIdsRef.current.has(id) &&
          !failedDetailIdsRef.current.has(id),
      );
      if (missingIds.length === 0) {
        return;
      }

      const boundedIds = missingIds.slice(0, 12);
      for (const id of boundedIds) {
        inFlightDetailIdsRef.current.add(id);
      }

      void Promise.allSettled(
        boundedIds.map(async (id) => {
          try {
            const response = await catalogRepository.getMediaDetails({
              mediaId: id,
              contentLanguage,
              region: discoveryRegion,
            });
            if (response.freshness.noStore) {
              noStoreDetailIdsRef.current.add(id);
            }
            if (detailCacheRef.current.size >= MAX_DETAIL_CACHE_ENTRIES) {
              const oldestKey = detailCacheRef.current.keys().next().value;
              if (oldestKey !== undefined) {
                detailCacheRef.current.delete(oldestKey);
              }
            }
            detailCacheRef.current.set(id, response.item);
            return response.item;
          } catch {
            failedDetailIdsRef.current.add(id);
            return null;
          } finally {
            inFlightDetailIdsRef.current.delete(id);
          }
        }),
      ).then(() => {
        if (!mountedRef.current) {
          return;
        }
        const nextRecord: Record<string, CatalogMediaDetail> = {};
        for (const [id, detail] of detailCacheRef.current.entries()) {
          nextRecord[id] = detail;
        }
        setDetailsByMediaId(nextRecord);
      });
    },
    [catalogRepository, contentLanguage, discoveryRegion],
  );

  const getUnitsForMedia = useCallback(
    (mediaId: string): readonly MediaUnit[] => {
      return detailsByMediaId[mediaId]?.units ?? [];
    },
    [detailsByMediaId],
  );

  const getCatalogDetail = useCallback(
    (mediaId: string): CatalogMediaDetail | null => {
      return detailsByMediaId[mediaId] ?? null;
    },
    [detailsByMediaId],
  );

  const handleOpenMedia = useCallback(
    (mediaId: string) => {
      router.push({
        pathname: '/media/[id]',
        params: { id: mediaId },
      });
    },
    [router],
  );

  const handleOpenSearch = useCallback(() => {
    router.push('/search');
  }, [router]);

  const handleOpenDiscover = useCallback(() => {
    router.push('/discover');
  }, [router]);

  const handleOpenSignIn = useCallback(() => {
    router.push({
      pathname: '/auth/sign-in',
      params: { returnTo: '/library' },
    });
  }, [router]);

  const handleOpenTierLists = useCallback(() => {
    router.push('/tier-lists');
  }, [router]);

  return (
    <LibraryScreen
      scopeId={activeScopeId}
      isGuest={isGuest}
      isReauthRequired={isReauthRequired}
      {...(parsed.openManualAdd ? { initialOpenManualAdd: true } : {})}
      {...(parsed.manualTitle !== undefined ? { initialManualTitle: parsed.manualTitle } : {})}
      {...(parsed.manualNonce !== undefined ? { initialManualNonce: parsed.manualNonce } : {})}
      getUnitsForMedia={getUnitsForMedia}
      getCatalogDetail={getCatalogDetail}
      onPrefetchCatalogDetails={prefetchCatalogDetails}
      onOpenMedia={handleOpenMedia}
      onOpenDiscover={handleOpenDiscover}
      onOpenSearch={handleOpenSearch}
      onOpenSignIn={handleOpenSignIn}
      onOpenTierLists={handleOpenTierLists}
    />
  );
}
