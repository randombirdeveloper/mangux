import { useRouter } from 'expo-router';
import { useCallback, type ReactElement } from 'react';

import { useAuthStore } from '@/features/auth';
import { HomeScreen, type HomeDiscoverNavigationParams } from '@/features/catalog';

export default function HomeTabRoute(): ReactElement {
  const router = useRouter();
  const activeScopeId = useAuthStore((state) => state.activeScopeId);

  const handleOpenMedia = useCallback(
    (mediaId: string) => {
      router.push({
        pathname: '/media/[id]',
        params: { id: mediaId },
      });
    },
    [router],
  );

  const handleOpenDiscover = useCallback(
    (params: HomeDiscoverNavigationParams) => {
      router.push({
        pathname: '/discover',
        params: {
          ...(params.category !== undefined ? { category: params.category } : {}),
          ...(params.sort !== undefined ? { sort: params.sort } : {}),
        },
      });
    },
    [router],
  );

  const handleOpenSearch = useCallback(() => {
    router.push('/search');
  }, [router]);

  const handleOpenLibrary = useCallback(() => {
    router.push('/library');
  }, [router]);

  return (
    <HomeScreen
      scopeId={activeScopeId}
      onOpenMedia={handleOpenMedia}
      onOpenDiscover={handleOpenDiscover}
      onOpenSearch={handleOpenSearch}
      onOpenLibrary={handleOpenLibrary}
    />
  );
}
