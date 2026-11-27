import * as Linking from 'expo-linking';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useMemo, type ReactElement } from 'react';

import {
  AuthCallbackScreen,
  type AuthCallbackType,
  type VerifyCallbackOutcome,
} from '@/features/auth';

import {
  buildAuthCallbackRedirectUrl,
  firstParam,
  parseAuthCallbackRouteParams,
  resolveSafeReturnHref,
} from '../route-params';

export default function AuthCallbackRoute(): ReactElement {
  const router = useRouter();
  const rawParams = useLocalSearchParams();
  const linkingUrl = Linking.useURL();

  const typeParam = firstParam(rawParams.type);
  const codeParam = firstParam(rawParams.code);
  const tokenHashParam = firstParam(rawParams.token_hash);
  const accessTokenParam = firstParam(rawParams.access_token);
  const refreshTokenParam = firstParam(rawParams.refresh_token);
  const errorParam = firstParam(rawParams.error);
  const errorCodeParam = firstParam(rawParams.error_code);
  const errorDescriptionParam = firstParam(rawParams.error_description);
  const returnToParam = firstParam(rawParams.returnTo);

  const validatedParams = useMemo(
    () =>
      parseAuthCallbackRouteParams({
        type: typeParam,
        code: codeParam,
        token_hash: tokenHashParam,
        access_token: accessTokenParam,
        refresh_token: refreshTokenParam,
        error: errorParam,
        error_code: errorCodeParam,
        error_description: errorDescriptionParam,
        returnTo: returnToParam,
      }),
    [
      accessTokenParam,
      codeParam,
      errorCodeParam,
      errorDescriptionParam,
      errorParam,
      refreshTokenParam,
      returnToParam,
      tokenHashParam,
      typeParam,
    ],
  );

  const rawDeepLinkUrl =
    linkingUrl !== null &&
    linkingUrl.includes('/auth/callback') &&
    (linkingUrl.includes('?') || linkingUrl.includes('#'))
      ? linkingUrl
      : undefined;

  const handleSuccess = useCallback(
    (outcome: VerifyCallbackOutcome, returnRoute: string | null) => {
      if (outcome.requiresPasswordUpdate || outcome.type === 'recovery') {
        router.replace({
          pathname: '/auth/reset-password',
          params: { mode: 'update' },
        });
        return;
      }
      router.replace(resolveSafeReturnHref(returnRoute));
    },
    [router],
  );

  const handleNavigateSignIn = useCallback(() => {
    router.replace('/auth/sign-in');
  }, [router]);

  const handleNavigateResetPassword = useCallback(
    (callbackType: AuthCallbackType | null) => {
      if (callbackType === 'recovery') {
        router.replace('/auth/reset-password');
        return;
      }
      router.replace('/auth/sign-in');
    },
    [router],
  );

  const handleBack = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/');
    }
  }, [router]);

  const redirectTo = buildAuthCallbackRedirectUrl(validatedParams.returnTo);

  return (
    <AuthCallbackScreen
      {...(rawDeepLinkUrl !== undefined
        ? { rawUrl: rawDeepLinkUrl }
        : { params: validatedParams })}
      redirectTo={redirectTo}
      onSuccess={handleSuccess}
      onNavigateSignIn={handleNavigateSignIn}
      onNavigateResetPassword={handleNavigateResetPassword}
      onBack={handleBack}
    />
  );
}
