import type { ReactElement } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Badge } from '@/components/ui';
import {
  getCapabilitiesForCatalogMode,
  getProviderAttributions,
  TMDB_ATTRIBUTION,
} from '@/features/catalog';
import { appConfig } from '@/lib/config';
import { useTheme } from '@/theme';

export interface CreditsSectionProps {
  readonly testID?: string;
}

export function CreditsSection({ testID }: CreditsSectionProps): ReactElement {
  const { t } = useTranslation(['credits', 'legal', 'common']);
  const { colors, radii, spacing, typography, highContrast } = useTheme();

  const capabilities = getCapabilitiesForCatalogMode(appConfig.catalogMode);
  const activeAttributions = getProviderAttributions(capabilities);
  const isPrototypeMode = appConfig.catalogMode === 'prototype';
  const hasActiveTmdb = activeAttributions.some((item) => item.provider === TMDB_ATTRIBUTION.provider);

  return (
    <View style={{ gap: spacing.sm }} testID={testID ?? 'settings-credits-section'}>
      <Text
        style={{
          color: colors.muted,
          fontSize: typography.body.fontSize,
          lineHeight: typography.body.lineHeight,
        }}
      >
        {t('credits:intro')}
      </Text>

      {isPrototypeMode ? (
        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.surfaceRaised,
              borderColor: colors.border,
              borderWidth: highContrast ? 2 : 1,
              borderRadius: radii.md,
              padding: spacing.md,
              gap: spacing.xs,
            },
          ]}
        >
          <View style={styles.titleRow}>
            <Text
              style={{
                color: colors.text,
                fontSize: typography.bodyStrong.fontSize,
                fontWeight: typography.bodyStrong.fontWeight,
                flex: 1,
              }}
            >
              {t('credits:prototype.name')}
            </Text>
            <Badge label={t('common:badges.prototype')} tone="accent" />
          </View>
          <Text
            style={{
              color: colors.muted,
              fontSize: typography.caption.fontSize,
              lineHeight: typography.caption.lineHeight,
            }}
          >
            {t('credits:prototype.notice')}
          </Text>
        </View>
      ) : null}

      <View
        style={[
          styles.card,
          {
            backgroundColor: colors.surfaceRaised,
            borderColor: colors.border,
            borderWidth: highContrast ? 2 : 1,
            borderRadius: radii.md,
            padding: spacing.md,
            gap: spacing.xs,
          },
        ]}
        testID="credits-tmdb-card"
      >
        <View style={styles.titleRow}>
          <Text
            style={{
              color: colors.text,
              fontSize: typography.bodyStrong.fontSize,
              fontWeight: typography.bodyStrong.fontWeight,
              flex: 1,
            }}
          >
            {t('credits:tmdb.name')}
          </Text>
          {hasActiveTmdb ? <Badge label={TMDB_ATTRIBUTION.name} tone="neutral" /> : null}
        </View>
        <Text
          style={{
            color: colors.muted,
            fontSize: typography.caption.fontSize,
            lineHeight: typography.caption.lineHeight,
          }}
        >
          {t('credits:tmdb.notice')}
        </Text>
      </View>

      <View
        style={[
          styles.card,
          {
            backgroundColor: colors.surfaceRaised,
            borderColor: colors.border,
            borderWidth: highContrast ? 2 : 1,
            borderRadius: radii.md,
            padding: spacing.md,
            gap: spacing.xs,
          },
        ]}
      >
        <View style={styles.titleRow}>
          <Text
            style={{
              color: colors.text,
              fontSize: typography.bodyStrong.fontSize,
              fontWeight: typography.bodyStrong.fontWeight,
              flex: 1,
            }}
          >
            {t('credits:manual.name')}
          </Text>
          <Badge label={t('common:badges.manual')} tone="neutral" />
        </View>
        <Text
          style={{
            color: colors.muted,
            fontSize: typography.caption.fontSize,
            lineHeight: typography.caption.lineHeight,
          }}
        >
          {t('credits:manual.notice')}
        </Text>
      </View>

      <View
        style={[
          styles.card,
          {
            backgroundColor: colors.surfaceRaised,
            borderColor: colors.border,
            borderWidth: highContrast ? 2 : 1,
            borderRadius: radii.md,
            padding: spacing.md,
            gap: spacing.xs,
          },
        ]}
      >
        <Text
          style={{
            color: colors.text,
            fontSize: typography.bodyStrong.fontSize,
            fontWeight: typography.bodyStrong.fontWeight,
          }}
        >
          {t('legal:privacyTitle')}
        </Text>
        <Text
          style={{
            color: colors.muted,
            fontSize: typography.caption.fontSize,
            lineHeight: typography.caption.lineHeight,
          }}
        >
          {t('legal:privacyBody')}
        </Text>
        <Text
          style={{
            color: colors.text,
            fontSize: typography.bodyStrong.fontSize,
            fontWeight: typography.bodyStrong.fontWeight,
            marginTop: spacing.xs,
          }}
        >
          {t('legal:termsTitle')}
        </Text>
        <Text
          style={{
            color: colors.muted,
            fontSize: typography.caption.fontSize,
            lineHeight: typography.caption.lineHeight,
          }}
        >
          {t('legal:termsBody')}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: '100%',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
});
