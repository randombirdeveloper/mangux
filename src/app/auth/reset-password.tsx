import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, type ReactElement } from 'react';

import { ResetPasswordScreen } from '@/features/auth';

import {
  buildAuthCallbackRedirectUrl,
  parseResetPasswordRouteParams,
} from '../route-params';

export default function ResetPasswordRoute(): ReactElement {
  const router = useRouter();
  const rawParams = useLocalSearchParams();
  const { mode } = parseResetPasswordRouteParams(rawParams);
  const redirectTo = buildAuthCallbackRedirectUrl();

  const handleBackToSignIn = useCallback(() => {
    router.replace('/auth/sign-in');
  }, [router]);

  const handlePasswordUpdated = useCallback(() => {
    router.replace('/profile');
  }, [router]);

  const handleBack = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/auth/sign-in');
    }
  }, [router]);

  return (
    <ResetPasswordScreen
      mode={mode}
      redirectTo={redirectTo}
      onBackToSignIn={handleBackToSignIn}
      onPasswordUpdated={handlePasswordUpdated}
      onBack={handleBack}
    />
  );
}
