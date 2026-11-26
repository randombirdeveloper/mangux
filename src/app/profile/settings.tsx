import { useRouter } from 'expo-router';
import { useCallback, type ReactElement } from 'react';

import { SettingsScreen } from '@/features/settings';

export default function SettingsRoute(): ReactElement {
  const router = useRouter();

  const handleNavigateProfile = useCallback(() => {
    router.replace('/profile');
  }, [router]);

  const handleNavigateSignIn = useCallback(() => {
    router.push({
      pathname: '/auth/sign-in',
      params: { returnTo: '/profile/settings' },
    });
  }, [router]);

  const handleSignedOut = useCallback(() => {
    router.replace('/profile');
  }, [router]);

  const handleAccountDeleted = useCallback(() => {
    router.replace('/');
  }, [router]);

  const handleBack = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/profile');
    }
  }, [router]);

  return (
    <SettingsScreen
      onNavigateProfile={handleNavigateProfile}
      onNavigateSignIn={handleNavigateSignIn}
      onSignedOut={handleSignedOut}
      onAccountDeleted={handleAccountDeleted}
      onBack={handleBack}
    />
  );
}
