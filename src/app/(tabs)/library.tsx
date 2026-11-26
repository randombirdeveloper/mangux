import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, type ReactElement } from 'react';

import { useAuthStore } from '@/features/auth';
import { LibraryScreen } from '@/features/library';

import { parseLibraryRouteParams } from '../route-params';

export default function LibraryTabRoute(): ReactElement {
  const router = useRouter();
  const rawParams = useLocalSearchParams();
  const parsed = parseLibraryRouteParams(rawParams);

  const activeScopeId = useAuthStore((state) => state.activeScopeId);
  const authStatus = useAuthStore((state) => state.status);
  const isGuest = authStatus !== 'authenticated';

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

  const handleOpenSignIn = useCallback(() => {
    router.push({
      pathname: '/auth/sign-in',
      params: { returnTo: '/library' },
    });
  }, [router]);

  return (
    <LibraryScreen
      scopeId={activeScopeId}
      isGuest={isGuest}
      {...(parsed.openManualAdd ? { initialOpenManualAdd: true } : {})}
      {...(parsed.manualTitle !== undefined ? { initialManualTitle: parsed.manualTitle } : {})}
      onOpenMedia={handleOpenMedia}
      onOpenSearch={handleOpenSearch}
      onOpenSignIn={handleOpenSignIn}
    />
  );
}
