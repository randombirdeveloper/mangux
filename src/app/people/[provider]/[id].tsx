import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState, type ReactElement } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { HeadBar } from '@/components/head-bar';
import { EmptyState } from '@/components/ui';
import { PersonDetailScreen } from '@/features/catalog';
import { useTheme } from '@/theme';
import { parsePersonRouteParams } from '../../route-params';

export default function PersonDetailRoute(): ReactElement {
  const router = useRouter();
  const raw = useLocalSearchParams();
  const params = parsePersonRouteParams(raw);
  const { t } = useTranslation(['catalog', 'errors']);
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  useFocusEffect(useCallback(() => {
    setFocused(true);
    return () => setFocused(false);
  }, []));
  const onBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };
  if (params === null) {
    return (
      <View style={[styles.root, { backgroundColor: colors.surface }]}>
        <HeadBar title={t('catalog:person.title')} showBack onBack={onBack} />
        <EmptyState
          title={t('errors:notFound')}
          description={t('errors:validation')}
          testID="person-invalid-param"
        />
      </View>
    );
  }
  if (!focused) return <View style={[styles.root, { backgroundColor: colors.surface }]} />;
  return (
    <PersonDetailScreen
      key={`${params.provider}:${params.personId}`}
      {...params}
      onBack={onBack}
      onOpenMedia={(mediaId) => router.push({ pathname: '/media/[id]', params: { id: mediaId } })}
    />
  );
}

const styles = StyleSheet.create({ root: { flex: 1 } });
