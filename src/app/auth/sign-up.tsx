import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, type ReactElement } from 'react';

import { SignUpScreen, useAuth } from '@/features/auth';

import {
  buildAuthCallbackRedirectUrl,
  parseReturnToParam,
  resolveSafeReturnHref,
} from '../route-params';

export default function SignUpRoute(): ReactElement {
  const router = useRouter();
  const rawParams = useLocalSearchParams();
  const { setPendingReturnRoute } = useAuth();
  const returnTo = parseReturnToParam(rawParams.returnTo);
  const redirectTo = buildAuthCallbackRedirectUrl(returnTo);

  useEffect(() => {
    if (returnTo !== undefined) {
      setPendingReturnRoute(returnTo);
    }
  }, [returnTo, setPendingReturnRoute]);

  const handleAuthenticated = useCallback(
    (targetRoute: string | null) => {
      router.replace(resolveSafeReturnHref(targetRoute ?? returnTo));
    },
    [returnTo, router],
  );

  const handleNavigateSignIn = useCallback(() => {
    router.replace({
      pathname: '/auth/sign-in',
      ...(returnTo !== undefined ? { params: { returnTo } } : {}),
    });
  }, [returnTo, router]);

  const handleContinueAsGuest = useCallback(() => {
    router.replace(resolveSafeReturnHref(returnTo));
  }, [returnTo, router]);

  const handleBack = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace(resolveSafeReturnHref(returnTo));
    }
  }, [returnTo, router]);

  return (
    <SignUpScreen
      redirectTo={redirectTo}
      onAuthenticated={handleAuthenticated}
      onNavigateSignIn={handleNavigateSignIn}
      onContinueAsGuest={handleContinueAsGuest}
      onBack={handleBack}
    />
  );
}
