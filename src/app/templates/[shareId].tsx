import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, type ReactElement } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { HeadBar } from '@/components/head-bar';
import { EmptyState } from '@/components/ui';
import { useAuthStore } from '@/features/auth';
import { PublicTierBoardScreen, type TierBoardRecord } from '@/features/tier-lists';
import { useTheme } from '@/theme';

import { parseShareIdParam } from '../route-params';

export default function PublicTierTemplateRoute(): ReactElement {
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

  const handleTemplateCloned = useCallback(
    (board: TierBoardRecord) => {
      router.replace({
        pathname: '/tier-lists/[id]/edit',
        params: { id: board.boardId },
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
            title={t('tierLists:publicView.templateUnavailableTitle')}
            description={t('tierLists:publicView.templateUnavailableBody')}
            primaryAction={{
              label: t('common:actions.back'),
              onPress: handleBack,
            }}
            testID="public-tier-template-unavailable"
          />
        </View>
      </View>
    );
  }

  return (
    <PublicTierBoardScreen
      kind="template"
      shareId={shareId}
      scopeId={activeScopeId}
      isAuthenticated={isAuthenticated}
      onBack={handleBack}
      onOpenInApp={handleOpenInApp}
      onRequireSignIn={handleRequireSignIn}
      onTemplateCloned={handleTemplateCloned}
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
