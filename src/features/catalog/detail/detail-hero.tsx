import { Image } from 'expo-image';
import type { ReactElement } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Badge } from '@/components/ui';
import { formatLocalizedNumber } from '@/i18n';
import { useTheme } from '@/theme';
import type {
  CatalogMediaDetail,
  MediaKind,
  UiLanguage,
  UserMediaEntry,
} from '@/types';

export interface DetailHeroProps {
  readonly item: CatalogMediaDetail | null;
  readonly entry: UserMediaEntry | null;
  readonly displayTitle: string;
  readonly displayKind: MediaKind | null;
  readonly displayPoster: string | null;
  readonly posterFailed: boolean;
  readonly onPosterError: () => void;
  readonly uiLanguage: UiLanguage;
}

export function DetailHero({
  item,
  entry,
  displayTitle,
  displayKind,
  displayPoster,
  posterFailed,
  onPosterError,
  uiLanguage,
}: DetailHeroProps): ReactElement {
  const { t } = useTranslation(['common', 'catalog']);
  const { colors, radii, spacing, typography, highContrast } = useTheme();
  const hasPoster = displayPoster !== null && displayPoster.length > 0 && !posterFailed;

  return (
    <View style={[styles.heroRow, { gap: spacing.md }]}>
      <View
        style={[
          styles.posterBox,
          {
            borderRadius: radii.md,
            backgroundColor: colors.surfaceOverlay,
            borderColor: colors.border,
            borderWidth: highContrast ? 2 : 1,
          },
        ]}
      >
        {hasPoster && displayPoster !== null ? (
          <Image
            source={{ uri: displayPoster }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            cachePolicy="memory-disk"
            onError={onPosterError}
            accessibilityLabel={displayTitle}
          />
        ) : (
          <View
            accessible
            accessibilityLabel={t('catalog:card.posterFallbackA11y', {
              title: displayTitle,
            })}
            style={[styles.posterFallback, { padding: spacing.xs }]}
          >
            <Text
              style={{
                color: colors.text,
                fontSize: typography.caption.fontSize,
                fontWeight: '700',
                textAlign: 'center',
              }}
              numberOfLines={3}
            >
              {displayTitle}
            </Text>
          </View>
        )}
      </View>

      <View style={[styles.heroMeta, { gap: spacing.xs }]}>
        <View style={[styles.badgeRow, { gap: spacing.xs }]}>
          {displayKind !== null ? (
            <Badge label={t(`common:mediaKinds.${displayKind}`)} tone="neutral" />
          ) : null}
          {item?.isPrototype ? (
            <Badge label={t('common:badges.prototype')} tone="accent" />
          ) : null}
          {entry?.isManual || item?.isManual ? (
            <Badge label={t('common:badges.manual')} tone="neutral" />
          ) : null}
        </View>

        <Text
          accessibilityRole="header"
          style={{
            color: colors.text,
            fontSize: typography.title.fontSize,
            lineHeight: typography.title.lineHeight,
            fontWeight: typography.title.fontWeight,
          }}
        >
          {displayTitle}
        </Text>

        {item !== null && item.titles.original !== displayTitle ? (
          <Text
            style={{
              color: colors.muted,
              fontSize: typography.caption.fontSize,
              lineHeight: typography.caption.lineHeight,
            }}
          >
            {item.titles.original}
          </Text>
        ) : null}

        <View style={[styles.badgeRow, { gap: spacing.xs }]}>
          {item?.releaseYear !== null && item?.releaseYear !== undefined ? (
            <Badge label={String(item.releaseYear)} tone="neutral" />
          ) : null}
          {item !== null ? (
            <Badge
              label={t(`common:releaseStatuses.${item.releaseStatus}`)}
              tone="neutral"
            />
          ) : entry !== null ? (
            <Badge
              label={t(`common:releaseStatuses.${entry.snapshotReleaseStatus}`)}
              tone="neutral"
            />
          ) : null}
        </View>

        {item?.sourceRating !== null && item?.sourceRating !== undefined ? (
          <View style={{ gap: 2 }}>
            <Text
              style={{
                color: colors.accentText,
                fontSize: typography.bodyStrong.fontSize,
                fontWeight: typography.bodyStrong.fontWeight,
              }}
            >
              ★{' '}
              {t('common:units.scoreOutOf', {
                score: formatLocalizedNumber(item.sourceRating.score, uiLanguage, {
                  maximumFractionDigits: 1,
                }),
                scale: formatLocalizedNumber(item.sourceRating.scale, uiLanguage, {
                  maximumFractionDigits: 0,
                }),
              })}
            </Text>
            <Text
              style={{
                color: colors.muted,
                fontSize: typography.caption.fontSize,
              }}
            >
              {t('catalog:detail.sourceScore', {
                provider: item.sourceRating.provider.toUpperCase(),
              })}
              {item.sourceRating.voteCount !== null
                ? ` · ${t('catalog:detail.sourceVotes', {
                    count: item.sourceRating.voteCount,
                  })}`
                : ''}
            </Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  heroRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  posterBox: {
    width: 112,
    height: 164,
    overflow: 'hidden',
  },
  posterFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroMeta: {
    flex: 1,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
  },
});
