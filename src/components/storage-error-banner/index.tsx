import type { ReactElement } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ErrorBanner } from '@/components/ui';
import { useTheme } from '@/theme';

export interface StorageErrorBannerProps {
  readonly visible: boolean;
  readonly onRetry: () => void;
  readonly messageKey?: string;
}

export function StorageErrorBanner({
  visible,
  onRetry,
  messageKey,
}: StorageErrorBannerProps): ReactElement | null {
  const { t } = useTranslation(['errors', 'common']);
  const { spacing } = useTheme();
  const insets = useSafeAreaInsets();

  if (!visible) {
    return null;
  }

  const message =
    messageKey === 'errors:saveFailed'
      ? t('errors:saveFailed')
      : messageKey === 'errors:unknown'
        ? t('errors:unknown')
        : t('errors:storage');

  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.overlay,
        {
          top: insets.top + spacing.sm,
          paddingHorizontal: spacing.md,
        },
      ]}
    >
      <ErrorBanner
        testID="storage-error-banner"
        tone="danger"
        title={t('errors:storageInitTitle')}
        message={message}
        retryLabel={t('common:actions.retry')}
        onRetry={onRetry}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 100,
  },
});
