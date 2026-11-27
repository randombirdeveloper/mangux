import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState, type ReactElement } from 'react';

import { ProfileScreen } from '@/features/profile';
import type { TierBoardKind } from '@/features/tier-lists';
import { getIsOnline, subscribeConnectivity } from '@/lib/network';

function useNetworkStatus(): boolean {
  const [isOnline, setIsOnline] = useState<boolean>(() => getIsOnline());

  useEffect(() => {
    setIsOnline(getIsOnline());
    return subscribeConnectivity(setIsOnline);
  }, []);

  return isOnline;
}

export default function ProfileTabRoute(): ReactElement {
  const router = useRouter();
  const isOnline = useNetworkStatus();

  const handleNavigateSignIn = useCallback(() => {
    router.push({
      pathname: '/auth/sign-in',
      params: { returnTo: '/profile' },
    });
  }, [router]);

  const handleNavigateStatistics = useCallback(() => {
    router.push('/profile/statistics');
  }, [router]);

  const handleNavigateSettings = useCallback(() => {
    router.push('/profile/settings');
  }, [router]);

  const handleOpenMedia = useCallback(
    (mediaId: string) => {
      router.push({
        pathname: '/media/[id]',
        params: { id: mediaId },
      });
    },
    [router],
  );

  const handleOpenPublicTierBoard = useCallback(
    (kind: TierBoardKind, shareId: string) => {
      router.push({
        pathname: kind === 'list' ? '/t/[shareId]' : '/templates/[shareId]',
        params: { shareId },
      });
    },
    [router],
  );

  return (
    <ProfileScreen
      isOnline={isOnline}
      onNavigateSignIn={handleNavigateSignIn}
      onNavigateStatistics={handleNavigateStatistics}
      onNavigateSettings={handleNavigateSettings}
      onOpenMedia={handleOpenMedia}
      onOpenPublicTierBoard={handleOpenPublicTierBoard}
    />
  );
}
