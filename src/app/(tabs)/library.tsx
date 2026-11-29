import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState, type ReactElement } from 'react';

import { useAuthStore } from '@/features/auth';
import { useBatchMediaDetails, useCatalogRepository } from '@/features/catalog';
import { LibraryScreen } from '@/features/library';
import { useLanguagePreferencesStore } from '@/i18n';

import { parseLibraryRouteParams } from '../route-params';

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

  const [requestedMediaIds, setRequestedMediaIds] = useState<readonly string[]>([]);

  const { getDetail: getCatalogDetail, getUnits: getUnitsForMedia } = useBatchMediaDetails({
    repository: catalogRepository,
    mediaIds: requestedMediaIds,
    contentLanguage,
    region: discoveryRegion,
  });

  const prefetchCatalogDetails = useCallback((mediaIds: readonly string[]) => {
    setRequestedMediaIds((prev) => {
      const seen = new Set<string>();
      const next: string[] = [];
      for (const rawId of mediaIds) {
        const trimmed = rawId.trim();
        if (trimmed.length === 0 || seen.has(trimmed)) {
          continue;
        }
        seen.add(trimmed);
        next.push(trimmed);
      }
      for (const existingId of prev) {
        if (!seen.has(existingId)) {
          seen.add(existingId);
          next.push(existingId);
        }
      }
      if (
        next.length === prev.length &&
        next.every((id, index) => id === prev[index])
      ) {
        return prev;
      }
      return next;
    });
  }, []);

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
      {...(parsed.manualKind !== undefined ? { initialManualKind: parsed.manualKind } : {})}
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
