import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, type ReactElement } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { HeadBar } from '@/components/head-bar';
import { EmptyState } from '@/components/ui';
import { PublicProfileScreen } from '@/features/profile';
import { useTheme } from '@/theme';

import { parseHandleParam } from '../route-params';

export default function PublicProfileRoute(): ReactElement {
  const router = useRouter();
  const { t } = useTranslation(['profile', 'navigation']);
  const { colors, spacing } = useTheme();
  const rawParams = useLocalSearchParams();

  const handle = parseHandleParam(rawParams.handle);

  const handleOpenInApp = useCallback(() => {
    router.replace('/');
  }, [router]);

  const handleBack = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/');
    }
  }, [router]);

  if (handle === null) {
    return (
      <View style={[styles.container, { backgroundColor: colors.surface }]}>
        <HeadBar title={t('navigation:screens.publicProfile')} showBack onBack={handleBack} />
        <View style={[styles.fallbackBody, { padding: spacing.md }]}>
          <EmptyState
            title={t('profile:publicView.unavailableTitle')}
            description={t('profile:publicView.unavailableBody')}
            primaryAction={{
              label: t('profile:publicView.openInApp'),
              onPress: handleOpenInApp,
            }}
            testID="public-profile-unavailable"
          />
        </View>
      </View>
    );
  }

  return (
    <PublicProfileScreen
      handle={handle}
      onOpenInApp={handleOpenInApp}
      onBack={handleBack}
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
