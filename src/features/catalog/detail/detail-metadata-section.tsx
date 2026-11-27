import type { ReactElement } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { SectionHeader } from '@/components/ui';
import { useTheme } from '@/theme';
import type { CatalogMediaDetail, UiLanguage } from '@/types';

export interface DetailMetadataSectionProps {
  readonly item: CatalogMediaDetail | null;
  readonly displayOverview: string | null;
  readonly uiLanguage: UiLanguage;
}

export function DetailMetadataSection({
  displayOverview,
}: DetailMetadataSectionProps): ReactElement {
  const { t } = useTranslation(['catalog']);
  const { colors, typography } = useTheme();

  return (
    <View style={styles.section}>
      <SectionHeader title={t('catalog:detail.overview')} />
      <Text
        style={{
          color: colors.muted,
          fontSize: typography.body.fontSize - 1,
          lineHeight: typography.body.lineHeight,
        }}
      >
        {displayOverview ?? t('catalog:detail.noOverview')}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    width: '100%',
    gap: 11,
  },
});
