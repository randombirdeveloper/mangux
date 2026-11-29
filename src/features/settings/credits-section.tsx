import { useEffect, useState, type ReactElement } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Badge } from '@/components/ui';
import { getProviderAttributions, useCatalogRepository } from '@/features/catalog';
import { useTheme } from '@/theme';

export interface CreditsSectionProps {
  readonly testID?: string;
}

export function CreditsSection({ testID }: CreditsSectionProps): ReactElement {
  const { t } = useTranslation(['credits', 'legal', 'common']);
  const { colors, spacing, typography, highContrast } = useTheme();
  const repository = useCatalogRepository();
  const [capabilities, setCapabilities] = useState(() => repository.getProviderCapabilities());

  useEffect(() => {
    setCapabilities(repository.getProviderCapabilities());
    const unsubscribe = repository.subscribeProviderCapabilities?.(() => {
      setCapabilities(repository.getProviderCapabilities());
    });
    void repository.refreshProviderCapabilities?.();
    return unsubscribe;
  }, [repository]);

  const activeAttributions = getProviderAttributions(capabilities);
  const isPrototypeMode =
    repository.mode === 'prototype' ||
    capabilities.some((cap) => cap.provider === 'prototype' && cap.mode !== 'disabled');
  const externalAttributions = activeAttributions.filter(
    (item) => item.provider !== 'prototype' && item.provider !== 'manual',
  );

  const cardStyle = [
    styles.card,
    {
      backgroundColor: colors.surfaceRaised,
      borderColor: highContrast ? colors.border : colors.borderSubtle,
      borderWidth: highContrast ? 2 : 1,
      borderRadius: 15,
      padding: 13,
      gap: spacing.xs,
    },
  ];

  return (
    <View style={{ gap: 10 }} testID={testID ?? 'settings-credits-section'}>
      <Text
        style={{
          color: colors.muted,
          fontSize: typography.micro.fontSize,
          lineHeight: typography.micro.lineHeight,
        }}
      >
        {t('credits:intro')}
      </Text>

      {isPrototypeMode ? (
        <View style={cardStyle}>
          <View style={styles.titleRow}>
            <Text
              style={{
                color: colors.text,
                fontSize: typography.caption.fontSize + 1,
                fontWeight: '700',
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
              fontSize: typography.micro.fontSize,
              lineHeight: typography.micro.lineHeight,
            }}
          >
            {t('credits:prototype.notice')}
          </Text>
        </View>
      ) : null}

      {externalAttributions.map((attribution) => {
        const providerKey = attribution.provider;
        const localizedName =
          providerKey === 'tmdb' ||
          providerKey === 'mangaupdates' ||
          providerKey === 'kitsu' ||
          providerKey === 'anilist' ||
          providerKey === 'mal'
            ? t(`credits:${providerKey}.name`, { defaultValue: attribution.name })
            : attribution.name;
        const localizedNotice =
          providerKey === 'tmdb' ||
          providerKey === 'mangaupdates' ||
          providerKey === 'kitsu' ||
          providerKey === 'anilist' ||
          providerKey === 'mal'
            ? t(`credits:${providerKey}.notice`, { defaultValue: attribution.legalNotice })
            : attribution.legalNotice;

        return (
          <View
            key={attribution.provider}
            style={cardStyle}
            testID={`credits-${attribution.provider}-card`}
          >
            <View style={styles.titleRow}>
              <Text
                style={{
                  color: colors.text,
                  fontSize: typography.caption.fontSize + 1,
                  fontWeight: '700',
                  flex: 1,
                }}
              >
                {localizedName}
              </Text>
              <Badge label={attribution.name} tone="neutral" />
            </View>
            <Text
              style={{
                color: colors.muted,
                fontSize: typography.micro.fontSize,
                lineHeight: typography.micro.lineHeight,
              }}
            >
              {localizedNotice}
            </Text>
          </View>
        );
      })}

      <View style={cardStyle}>
        <View style={styles.titleRow}>
          <Text
            style={{
              color: colors.text,
              fontSize: typography.caption.fontSize + 1,
              fontWeight: '700',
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
            fontSize: typography.micro.fontSize,
            lineHeight: typography.micro.lineHeight,
          }}
        >
          {t('credits:manual.notice')}
        </Text>
      </View>

      <View style={cardStyle}>
        <Text
          style={{
            color: colors.text,
            fontSize: typography.caption.fontSize + 1,
            fontWeight: '700',
          }}
        >
          {t('legal:privacyTitle')}
        </Text>
        <Text
          style={{
            color: colors.muted,
            fontSize: typography.micro.fontSize,
            lineHeight: typography.micro.lineHeight,
          }}
        >
          {t('legal:privacyBody')}
        </Text>
        <Text
          style={{
            color: colors.text,
            fontSize: typography.caption.fontSize + 1,
            fontWeight: '700',
            marginTop: spacing.xxs,
          }}
        >
          {t('legal:termsTitle')}
        </Text>
        <Text
          style={{
            color: colors.muted,
            fontSize: typography.micro.fontSize,
            lineHeight: typography.micro.lineHeight,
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
