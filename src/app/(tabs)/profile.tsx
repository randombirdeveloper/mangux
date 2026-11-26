import { useRouter } from 'expo-router';
import { useCallback, type ReactElement } from 'react';

import { ProfileScreen } from '@/features/profile';

export default function ProfileTabRoute(): ReactElement {
  const router = useRouter();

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

  return (
    <ProfileScreen
      onNavigateSignIn={handleNavigateSignIn}
      onNavigateStatistics={handleNavigateStatistics}
      onNavigateSettings={handleNavigateSettings}
      onOpenMedia={handleOpenMedia}
    />
  );
}
