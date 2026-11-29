import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { useEffect, useState, type ReactElement } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Badge, ScrimGradient } from '@/components/ui';
import { formatDurationMinutes, formatLocalizedNumber } from '@/i18n';
import { isPressableHovered, useTheme } from '@/theme';
import type {
  CatalogMediaDetail,
  MediaKind,
  UiLanguage,
  UserMediaEntry,
} from '@/types';
import { resolveRuntimePresentation } from './runtime-presentation';
import { resolveCatalogImageSource } from '@/lib/media/catalog-image-source';

export interface DetailHeroProps {
  readonly item: CatalogMediaDetail | null;
  readonly entry: UserMediaEntry | null;
  readonly displayTitle: string;
  readonly displayKind: MediaKind | null;
  readonly displayPoster: string | null;
  readonly posterFailed: boolean;
  readonly onPosterError: () => void;
  readonly uiLanguage: UiLanguage;
  readonly noStore?: boolean;
  readonly hasTrailer?: boolean;
  readonly onWatchTrailer?: () => void;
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
  noStore = false,
  hasTrailer = false,
  onWatchTrailer,
}: DetailHeroProps): ReactElement {
  const { t } = useTranslation(['common', 'catalog', 'library']);
  const { colors, radii, spacing, typography, highContrast, reduceMotion } = useTheme();
  const [backdropFailed, setBackdropFailed] = useState(false);

  useEffect(() => {
    setBackdropFailed(false);
  }, [item?.id, item?.backdropUrl]);

  const backdropUrl = item?.backdropUrl ?? null;
  const canUseBackdrop = backdropUrl !== null && backdropUrl.length > 0 && !backdropFailed;
  const canUsePoster = displayPoster !== null && displayPoster.length > 0 && !posterFailed;
  const activeImageUrl = canUseBackdrop ? backdropUrl : canUsePoster ? displayPoster : null;

  const handleImageError = () => {
    if (canUseBackdrop) {
      setBackdropFailed(true);
      return;
    }
    onPosterError();
  };

  const mediaKind = item?.kind ?? entry?.mediaKind ?? displayKind;
  const runtime = resolveRuntimePresentation({
    mediaKind,
    runtimeMinutes:
      item?.runtimeMinutes ?? (item === null && mediaKind === 'movie' ? entry?.snapshotRuntimeMinutes : null),
    averageUnitRuntimeMinutes: item?.averageUnitRuntimeMinutes,
  });
  const runtimeText =
    runtime?.kind === 'episode'
      ? t('catalog:detail.perEpisode', { minutes: runtime.minutes })
      : runtime?.kind === 'total'
        ? formatDurationMinutes(runtime.minutes, uiLanguage)
        : null;

  const releaseStatus =
    item !== null
      ? t(`common:releaseStatuses.${item.releaseStatus}`)
      : entry !== null
        ? t(`common:releaseStatuses.${entry.snapshotReleaseStatus}`)
        : null;

  const microParts: string[] = [];
  if (item !== null && item.titles.original !== displayTitle) {
    microParts.push(item.titles.original);
  }
  if (releaseStatus !== null) {
    microParts.push(t('catalog:detail.releaseStatusLine', { status: releaseStatus }));
  }
  const trackingStatus = entry !== null ? t(`library:statuses.${entry.status}`) : null;

  return (
    <View style={[styles.heroContainer, { backgroundColor: colors.heroFallbackBg }]}>
      {activeImageUrl !== null ? (
        <Image
          source={resolveCatalogImageSource(activeImageUrl)}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          transition={reduceMotion ? 0 : 200}
          cachePolicy={noStore ? 'none' : 'memory-disk'}
          onError={handleImageError}
          accessibilityLabel={displayTitle}
        />
      ) : (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <View
            style={[
              styles.fallbackWarmGlow,
              { backgroundColor: colors.heroFallbackWarm },
            ]}
          />
          <View
            style={[
              styles.fallbackCoolGlow,
              { backgroundColor: colors.heroFallbackCool },
            ]}
          />
        </View>
      )}
      <ScrimGradient variant="detail" />

      <View
        style={[
          styles.heroContent,
          {
            paddingHorizontal: spacing.lg,
            paddingVertical: spacing.md,
            backgroundColor: colors.surface,
          },
        ]}
      >
        <View style={styles.metaRow}>
          {displayKind !== null ? (
            <Badge label={t(`common:mediaKinds.${displayKind}`)} tone="softAccent" />
          ) : null}
          {entry?.isManual || item?.isManual ? (
            <Badge label={t('common:badges.manual')} tone="neutral" />
          ) : null}
          {item?.releaseYear !== null && item?.releaseYear !== undefined ? (
            <Text
              style={{
                color: colors.text,
                fontSize: typography.micro.fontSize,
                lineHeight: typography.micro.lineHeight,
              }}
            >
              {item.releaseYear}
            </Text>
          ) : null}
          {runtimeText !== null ? (
            <>
              <Text style={{ color: colors.muted, fontSize: typography.micro.fontSize }}>·</Text>
              <Text
                style={{
                  color: colors.text,
                  fontSize: typography.micro.fontSize,
                  lineHeight: typography.micro.lineHeight,
                }}
              >
                {runtimeText}
              </Text>
            </>
          ) : null}
          {item?.sourceRating !== null && item?.sourceRating !== undefined ? (
            <>
              <Text style={{ color: colors.muted, fontSize: typography.micro.fontSize }}>·</Text>
              <View style={styles.scoreRow}>
                <Ionicons name="star" size={16} color={colors.warning} />
                <Text
                  accessibilityLabel={t('catalog:card.ratingA11y', {
                    score: item.sourceRating.score,
                    scale: item.sourceRating.scale,
                  })}
                  style={{
                    color: colors.text,
                    fontSize: typography.micro.fontSize,
                    lineHeight: typography.micro.lineHeight,
                    fontWeight: '700',
                  }}
                >
                  {formatLocalizedNumber(item.sourceRating.score, uiLanguage, {
                    maximumFractionDigits: 1,
                  })}
                </Text>
              </View>
            </>
          ) : null}
        </View>

        <Text
          accessibilityRole="header"
          style={{
            color: colors.text,
            fontSize: typography.headline.fontSize,
            lineHeight: typography.headline.lineHeight,
            fontWeight: typography.headline.fontWeight,
            letterSpacing: typography.headline.letterSpacing ?? -1.4,
            marginTop: 7,
          }}
        >
          {displayTitle}
        </Text>

        {microParts.length > 0 ? (
          <Text
            style={{
              color: colors.muted,
              fontSize: typography.micro.fontSize,
              lineHeight: typography.micro.lineHeight,
              marginTop: 5,
            }}
          >
            {microParts.join(' · ')}
          </Text>
        ) : null}
        {trackingStatus !== null ? (
          <Text
            style={{
              color: colors.accentText,
              fontSize: typography.micro.fontSize,
              lineHeight: typography.micro.lineHeight,
              marginTop: 4,
            }}
          >
            {t('catalog:detail.trackingStatusLine', { status: trackingStatus })}
          </Text>
        ) : null}
        {hasTrailer && onWatchTrailer !== undefined ? (
          <View style={styles.trailerActionRow}>
            <Pressable
              onPress={onWatchTrailer}
              accessibilityRole="button"
              accessibilityLabel={t('catalog:detail.watchTrailerA11y', {
                title: displayTitle,
              })}
              testID="detail-hero-watch-trailer"
              style={(state) => {
                const hovered = isPressableHovered(state);
                return [
                  styles.trailerButton,
                  {
                    backgroundColor: colors.heroActionBg,
                    borderColor: highContrast ? colors.focus : colors.borderSubtle,
                    borderWidth: highContrast ? 2 : 1,
                    borderRadius: radii.pill,
                    opacity: state.pressed ? 0.84 : hovered ? 0.92 : 1,
                    transform: reduceMotion
                      ? undefined
                      : [{ scale: state.pressed ? 0.97 : hovered ? 1.02 : 1 }],
                  },
                ];
              }}
            >
              <Ionicons name="play" size={16} color={colors.heroActionText} />
              <Text
                style={{
                  color: colors.heroActionText,
                  fontSize: typography.caption.fontSize,
                  lineHeight: typography.caption.lineHeight,
                  fontWeight: '700',
                }}
              >
                {t('catalog:detail.watchTrailer')}
              </Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  heroContainer: {
    width: '100%',
    minHeight: 288,
    paddingTop: 128,
    position: 'relative',
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  fallbackWarmGlow: {
    position: 'absolute',
    right: -30,
    top: -20,
    width: 240,
    height: 240,
    borderRadius: 120,
    opacity: 0.42,
  },
  fallbackCoolGlow: {
    position: 'absolute',
    left: -40,
    bottom: -30,
    width: 260,
    height: 220,
    borderRadius: 130,
    opacity: 0.55,
  },
  heroContent: {
    width: '100%',
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 7,
  },
  scoreRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  trailerActionRow: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
  },
  trailerButton: {
    minHeight: 44,
    paddingHorizontal: 14,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    alignSelf: 'flex-start',
  },
});
