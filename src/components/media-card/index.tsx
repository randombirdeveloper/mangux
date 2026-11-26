import { Image } from 'expo-image';
import { memo, useState, type ReactElement } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useTranslation } from 'react-i18next';

import { Badge, type BadgeTone } from '@/components/ui';
import { formatLocalizedNumber } from '@/i18n';
import { useTheme } from '@/theme';
import type { MediaKind, MediaSourceRating, UiLanguage } from '@/types';

export type MediaCardLayout = 'vertical' | 'horizontal';

export interface MediaCardProps {
  readonly id: string;
  readonly title: string;
  readonly kind: MediaKind;
  readonly posterUrl: string | null;
  readonly releaseYear?: number | null;
  readonly isPrototype?: boolean;
  readonly isManual?: boolean;
  readonly sourceRating?: MediaSourceRating | null;
  readonly progressText?: string | null;
  readonly statusLabel?: string | null;
  readonly syncBadgeLabel?: string | null;
  readonly syncBadgeTone?: BadgeTone;
  readonly quickActionLabel?: string;
  readonly quickActionAccessibilityLabel?: string;
  readonly onQuickAction?: () => void;
  readonly onPress?: () => void;
  readonly layout?: MediaCardLayout;
  readonly width?: number;
  readonly testID?: string;
  readonly style?: StyleProp<ViewStyle>;
}

const MIN_TOUCH_TARGET = 44;

function resolveUiLanguage(language: string): UiLanguage {
  return language.startsWith('tr') ? 'tr' : 'en';
}

function MediaCardComponent({
  title,
  kind,
  posterUrl,
  releaseYear = null,
  isPrototype = false,
  isManual = false,
  sourceRating = null,
  progressText = null,
  statusLabel = null,
  syncBadgeLabel = null,
  syncBadgeTone = 'warning',
  quickActionLabel,
  quickActionAccessibilityLabel,
  onQuickAction,
  onPress,
  layout = 'vertical',
  width,
  testID,
  style,
}: MediaCardProps): ReactElement {
  const { t, i18n } = useTranslation(['common', 'catalog']);
  const { colors, radii, spacing, typography, highContrast } = useTheme();
  const [imageError, setImageError] = useState(false);

  const locale = resolveUiLanguage(i18n.language);
  const kindLabel = t(`common:mediaKinds.${kind}`);
  const hasPoster = posterUrl !== null && posterUrl.length > 0 && !imageError;

  const formattedRating =
    sourceRating !== null
      ? t('common:units.scoreOutOf', {
          score: formatLocalizedNumber(sourceRating.score, locale, {
            maximumFractionDigits: 1,
          }),
          scale: formatLocalizedNumber(sourceRating.scale, locale, {
            maximumFractionDigits: 0,
          }),
        })
      : null;

  const isHorizontal = layout === 'horizontal';
  const posterWidth = isHorizontal ? 86 : width ?? 148;
  const posterHeight = isHorizontal ? 124 : Math.round(posterWidth * 1.45);

  const posterElement = (
    <View
      style={[
        styles.posterFrame,
        {
          width: isHorizontal ? posterWidth : '100%',
          height: posterHeight,
          borderRadius: radii.md,
          backgroundColor: colors.surfaceOverlay,
          borderColor: colors.border,
          borderWidth: highContrast ? 1.5 : 1,
        },
      ]}
    >
      {hasPoster ? (
        <Image
          source={{ uri: posterUrl }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          transition={180}
          cachePolicy="memory-disk"
          onError={() => setImageError(true)}
          accessibilityLabel={title}
        />
      ) : (
        <View
          accessible
          accessibilityLabel={t('catalog:card.posterFallbackA11y', { title })}
          style={[
            styles.fallbackPoster,
            {
              padding: spacing.sm,
              backgroundColor: colors.surfaceOverlay,
            },
          ]}
        >
          <Text
            style={{
              color: colors.text,
              fontSize: typography.bodyStrong.fontSize,
              lineHeight: typography.bodyStrong.lineHeight,
              fontWeight: typography.bodyStrong.fontWeight,
              textAlign: 'center',
            }}
            numberOfLines={3}
          >
            {title}
          </Text>
          <Text
            style={{
              color: colors.muted,
              fontSize: typography.label.fontSize,
              lineHeight: typography.label.lineHeight,
              fontWeight: typography.label.fontWeight,
              marginTop: spacing.xxs,
            }}
            numberOfLines={1}
          >
            {kindLabel}
          </Text>
        </View>
      )}
      {isPrototype ? (
        <View style={[styles.topBadge, { top: spacing.xs, left: spacing.xs }]}>
          <Badge label={t('common:badges.prototype')} tone="accent" />
        </View>
      ) : isManual ? (
        <View style={[styles.topBadge, { top: spacing.xs, left: spacing.xs }]}>
          <Badge label={t('common:badges.manual')} tone="neutral" />
        </View>
      ) : null}
    </View>
  );

  return (
    <View
      testID={testID}
      style={[
        styles.card,
        {
          backgroundColor: colors.surfaceRaised,
          borderColor: colors.border,
          borderWidth: highContrast ? 2 : 1,
          borderRadius: radii.lg,
          padding: spacing.xs,
          width: !isHorizontal && width !== undefined ? width : undefined,
        },
        isHorizontal ? styles.horizontalCard : styles.verticalCard,
        style,
      ]}
    >
      <Pressable
        onPress={onPress}
        disabled={onPress === undefined}
        accessibilityRole={onPress !== undefined ? 'button' : 'summary'}
        accessibilityLabel={t('catalog:card.openMediaA11y', { title })}
        style={[
          isHorizontal ? styles.horizontalPressable : styles.verticalPressable,
          { gap: spacing.sm },
        ]}
      >
        {posterElement}
        <View style={[styles.meta, { gap: spacing.xxs }]}>
          <View style={[styles.badgeRow, { gap: spacing.xxs }]}>
            <Badge label={kindLabel} tone="neutral" />
            {statusLabel !== null ? <Badge label={statusLabel} tone="accent" /> : null}
            {syncBadgeLabel !== null ? (
              <Badge label={syncBadgeLabel} tone={syncBadgeTone} />
            ) : null}
          </View>
          <Text
            style={{
              color: colors.text,
              fontSize: typography.bodyStrong.fontSize,
              lineHeight: typography.bodyStrong.lineHeight,
              fontWeight: typography.bodyStrong.fontWeight,
            }}
            numberOfLines={2}
          >
            {title}
          </Text>
          <View style={[styles.subMetaRow, { gap: spacing.xs }]}>
            {releaseYear !== null ? (
              <Text
                style={{
                  color: colors.muted,
                  fontSize: typography.caption.fontSize,
                  lineHeight: typography.caption.lineHeight,
                }}
              >
                {releaseYear}
              </Text>
            ) : null}
            {formattedRating !== null && sourceRating !== null ? (
              <Text
                accessibilityLabel={t('catalog:card.ratingA11y', {
                  score: sourceRating.score,
                  scale: sourceRating.scale,
                })}
                style={{
                  color: colors.accentText,
                  fontSize: typography.caption.fontSize,
                  lineHeight: typography.caption.lineHeight,
                  fontWeight: '600',
                }}
              >
                ★ {formattedRating}
              </Text>
            ) : null}
          </View>
          {progressText !== null && progressText.length > 0 ? (
            <Text
              style={{
                color: colors.text,
                fontSize: typography.caption.fontSize,
                lineHeight: typography.caption.lineHeight,
                fontWeight: '600',
              }}
              numberOfLines={1}
            >
              {progressText}
            </Text>
          ) : null}
        </View>
      </Pressable>
      {onQuickAction !== undefined && quickActionLabel !== undefined ? (
        <Pressable
          onPress={onQuickAction}
          accessibilityRole="button"
          accessibilityLabel={
            quickActionAccessibilityLabel ??
            t('catalog:card.incrementA11y', { title })
          }
          style={[
            styles.quickAction,
            {
              backgroundColor: colors.accent,
              borderRadius: radii.md,
              marginTop: isHorizontal ? 0 : spacing.xs,
              marginLeft: isHorizontal ? spacing.xs : 0,
              paddingHorizontal: spacing.sm,
              minHeight: MIN_TOUCH_TARGET,
              minWidth: MIN_TOUCH_TARGET,
            },
          ]}
        >
          <Text
            style={{
              color: colors.onAccent,
              fontSize: typography.label.fontSize,
              lineHeight: typography.label.lineHeight,
              fontWeight: '700',
            }}
            numberOfLines={1}
          >
            {quickActionLabel}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export const MediaCard = memo(MediaCardComponent);

const styles = StyleSheet.create({
  card: {
    overflow: 'hidden',
  },
  verticalCard: {
    flexDirection: 'column',
  },
  horizontalCard: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
  },
  verticalPressable: {
    flexDirection: 'column',
  },
  horizontalPressable: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  posterFrame: {
    overflow: 'hidden',
    position: 'relative',
  },
  fallbackPoster: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topBadge: {
    position: 'absolute',
  },
  meta: {
    flex: 1,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
  },
  subMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
  },
  quickAction: {
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
});
