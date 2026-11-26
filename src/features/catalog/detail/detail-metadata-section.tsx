import type { ReactElement } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { formatDurationMinutes } from '@/i18n';
import { useTheme } from '@/theme';
import type { CatalogMediaDetail, UiLanguage } from '@/types';

export interface DetailMetadataSectionProps {
  readonly item: CatalogMediaDetail | null;
  readonly displayOverview: string | null;
  readonly uiLanguage: UiLanguage;
}

export function DetailMetadataSection({
  item,
  displayOverview,
  uiLanguage,
}: DetailMetadataSectionProps): ReactElement {
  const { t } = useTranslation(['common', 'catalog']);
  const { colors, radii, spacing, typography, highContrast } = useTheme();

  return (
    <View
      style={[
        styles.sectionCard,
        {
          backgroundColor: colors.surfaceRaised,
          borderColor: colors.border,
          borderWidth: highContrast ? 2 : 1,
          borderRadius: radii.lg,
          padding: spacing.md,
          gap: spacing.sm,
        },
      ]}
    >
      <Text
        accessibilityRole="header"
        style={{
          color: colors.text,
          fontSize: typography.subtitle.fontSize,
          lineHeight: typography.subtitle.lineHeight,
          fontWeight: typography.subtitle.fontWeight,
        }}
      >
        {t('catalog:detail.overview')}
      </Text>
      <Text
        style={{
          color: displayOverview !== null ? colors.text : colors.muted,
          fontSize: typography.body.fontSize,
          lineHeight: typography.body.lineHeight,
        }}
      >
        {displayOverview ?? t('catalog:detail.noOverview')}
      </Text>

      <View style={[styles.metaFacts, { gap: spacing.xs }]}>
        {item?.runtimeMinutes !== null && item?.runtimeMinutes !== undefined ? (
          <Text style={{ color: colors.muted, fontSize: typography.caption.fontSize }}>
            {t('catalog:detail.runtimeLabel')}:{' '}
            {formatDurationMinutes(item.runtimeMinutes, uiLanguage)}
          </Text>
        ) : item?.averageUnitRuntimeMinutes !== null &&
          item?.averageUnitRuntimeMinutes !== undefined ? (
          <Text style={{ color: colors.muted, fontSize: typography.caption.fontSize }}>
            {t('catalog:detail.runtimeLabel')}:{' '}
            {formatDurationMinutes(item.averageUnitRuntimeMinutes, uiLanguage)} (
            {t('common:states.estimated')})
          </Text>
        ) : null}

        {item?.originCountry !== null && item?.originCountry !== undefined ? (
          <Text style={{ color: colors.muted, fontSize: typography.caption.fontSize }}>
            {t('catalog:detail.originLabel')}: {item.originCountry}
          </Text>
        ) : null}

        {item?.attribution !== null && item?.attribution !== undefined ? (
          <Text style={{ color: colors.muted, fontSize: typography.caption.fontSize }}>
            {t('catalog:detail.providerLabel')}: {item.attribution}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  sectionCard: {
    width: '100%',
  },
  metaFacts: {
    width: '100%',
  },
});
