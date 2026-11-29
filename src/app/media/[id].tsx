import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState, type ReactElement } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { HeadBar } from '@/components/head-bar';
import { EmptyState } from '@/components/ui';
import { useAuthStore } from '@/features/auth';
import { MediaDetailScreen } from '@/features/catalog';
import { AddToTierListSheet } from '@/features/tier-lists';
import { useTheme } from '@/theme';

import { parseMediaIdParam } from '../route-params';

export default function MediaDetailRoute(): ReactElement {
  const router = useRouter();
  const { t } = useTranslation(['common', 'errors', 'navigation']);
  const { colors, spacing } = useTheme();
  const rawParams = useLocalSearchParams();
  const activeScopeId = useAuthStore((state) => state.activeScopeId);

  const mediaId = parseMediaIdParam(rawParams.id);
  const [tierSheetOpen, setTierSheetOpen] = useState(false);
  const [tierSheetTitle, setTierSheetTitle] = useState('');

  const handleBack = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/');
    }
  }, [router]);

  const handleOpenAddToTierList = useCallback((_targetMediaId: string, title: string) => {
    setTierSheetTitle(title);
    setTierSheetOpen(true);
  }, []);

  if (mediaId === null) {
    return (
      <View style={[styles.container, { backgroundColor: colors.surface }]}>
        <HeadBar title={t('navigation:screens.mediaDetail')} showBack onBack={handleBack} />
        <View style={[styles.fallbackBody, { padding: spacing.md }]}>
          <EmptyState
            title={t('errors:notFound')}
            description={t('errors:validation')}
            primaryAction={{
              label: t('common:actions.back'),
              onPress: handleBack,
            }}
            testID="media-invalid-param"
          />
        </View>
      </View>
    );
  }

  return (
    <>
      <MediaDetailScreen
        mediaId={mediaId}
        scopeId={activeScopeId}
        onBack={handleBack}
        onOpenAddToTierList={handleOpenAddToTierList}
        onOpenPerson={(provider, personId) => router.push({ pathname: '/people/[provider]/[id]', params: { provider, id: personId } })}
      />
      <AddToTierListSheet
        visible={tierSheetOpen}
        scopeId={activeScopeId}
        mediaId={mediaId}
        mediaTitle={tierSheetTitle}
        onClose={() => setTierSheetOpen(false)}
        onCreateNewBoard={() => {
          setTierSheetOpen(false);
          router.push('/tier-lists/new');
        }}
      />
    </>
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
