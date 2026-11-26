import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, type ReactElement } from 'react';

import { SignInScreen } from '@/features/auth';

import { parseReturnToParam, resolveSafeReturnHref } from '../route-params';

export default function SignInRoute(): ReactElement {
  const router = useRouter();
  const rawParams = useLocalSearchParams();
  const returnTo = parseReturnToParam(rawParams.returnTo);

  const handleAuthenticated = useCallback(
    (targetRoute: string | null) => {
      router.replace(resolveSafeReturnHref(targetRoute ?? returnTo));
    },
    [returnTo, router],
  );

  const handleNavigateSignUp = useCallback(() => {
    router.replace({
      pathname: '/auth/sign-up',
      ...(returnTo !== undefined ? { params: { returnTo } } : {}),
    });
  }, [returnTo, router]);

  const handleNavigateResetPassword = useCallback(() => {
    router.push('/auth/reset-password');
  }, [router]);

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
    <SignInScreen
      {...(returnTo !== undefined ? { returnTo } : {})}
      onAuthenticated={handleAuthenticated}
      onNavigateSignUp={handleNavigateSignUp}
      onNavigateResetPassword={handleNavigateResetPassword}
      onContinueAsGuest={handleContinueAsGuest}
      onBack={handleBack}
    />
  );
}
