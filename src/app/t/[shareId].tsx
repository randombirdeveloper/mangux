import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, type ReactElement } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { HeadBar } from '@/components/head-bar';
import { EmptyState } from '@/components/ui';
import { useAuthStore } from '@/features/auth';
import { PublicTierBoardScreen } from '@/features/tier-lists';
import { useTheme } from '@/theme';

import { parseShareIdParam } from '../route-params';

export default function PublicTierListRoute(): ReactElement {
  const router = useRouter();
  const { t } = useTranslation(['tierLists', 'common']);
  const { colors, spacing } = useTheme();
  const rawParams = useLocalSearchParams();
  const activeScopeId = useAuthStore((state) => state.activeScopeId);
  const isAuthenticated = useAuthStore((state) => state.status === 'authenticated');

  const shareId = parseShareIdParam(rawParams.shareId);

  const handleBack = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/');
    }
  }, [router]);

  const handleOpenInApp = useCallback(() => {
    router.replace('/');
  }, [router]);

  const handleRequireSignIn = useCallback(
    (returnTo: string) => {
      router.push({
        pathname: '/auth/sign-in',
        params: { returnTo },
      });
    },
    [router],
  );

  if (shareId === null) {
    return (
      <View style={[styles.container, { backgroundColor: colors.surface }]}>
        <HeadBar title={t('tierLists:title')} showBack onBack={handleBack} />
        <View style={[styles.fallbackBody, { padding: spacing.md }]}>
          <EmptyState
            title={t('tierLists:publicView.unavailableTitle')}
            description={t('tierLists:publicView.unavailableBody')}
            primaryAction={{
              label: t('common:actions.back'),
              onPress: handleBack,
            }}
            testID="public-tier-list-unavailable"
          />
        </View>
      </View>
    );
  }

  return (
    <PublicTierBoardScreen
      kind="list"
      shareId={shareId}
      scopeId={activeScopeId}
      isAuthenticated={isAuthenticated}
      onBack={handleBack}
      onOpenInApp={handleOpenInApp}
      onRequireSignIn={handleRequireSignIn}
    />
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  fallbackBody: {
    flex: 1,
    justifyContent: 'center',
  },
});
