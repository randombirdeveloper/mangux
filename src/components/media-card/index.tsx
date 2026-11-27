import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { memo, useState, type ReactElement, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useTranslation } from 'react-i18next';

import { Badge, IconButton, ProgressBar, type BadgeTone } from '@/components/ui';
import { formatLocalizedNumber } from '@/i18n';
import { isPressableHovered, useTheme } from '@/theme';
import type { MediaKind, MediaSourceRating, UiLanguage } from '@/types';
import { resolveCatalogImageSource } from '@/lib/media/catalog-image-source';

export type MediaCardLayout = 'vertical' | 'horizontal' | 'resume';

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
  readonly progressPercent?: number;
  readonly subtitle?: string | null;
  readonly statusLabel?: string | null;
  readonly syncBadgeLabel?: string | null;
  readonly syncBadgeTone?: BadgeTone;
  readonly quickActionLabel?: string;
  readonly quickActionAccessibilityLabel?: string;
  readonly quickActionDisabled?: boolean;
  readonly quickActionLoading?: boolean;
  readonly actionStyle?: 'button' | 'icon';
  readonly compactPoster?: boolean;
  readonly showRatingBadge?: boolean;
  readonly gridMode?: boolean;
  readonly rightSlot?: ReactNode;
  readonly noStoreImage?: boolean;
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
  progressPercent,
  subtitle = null,
  statusLabel = null,
  syncBadgeLabel = null,
  syncBadgeTone = 'warning',
  quickActionLabel,
  quickActionAccessibilityLabel,
  quickActionDisabled = false,
  quickActionLoading = false,
  actionStyle = 'button',
  compactPoster = false,
  showRatingBadge = true,
  gridMode = false,
  rightSlot,
  noStoreImage = false,
  onQuickAction,
  onPress,
  layout = 'vertical',
  width,
  testID,
  style,
}: MediaCardProps): ReactElement {
  const { t, i18n } = useTranslation(['common', 'catalog']);
  const { colors, radii, spacing, typography, textScaleMultiplier, highContrast, reduceMotion } =
    useTheme();
  const [imageError, setImageError] = useState(false);

  const locale = resolveUiLanguage(i18n.language);
  const kindLabel = t(`common:mediaKinds.${kind}`);
  const hasPoster = posterUrl !== null && posterUrl.length > 0 && !imageError;

  const shortScore =
    sourceRating !== null
      ? formatLocalizedNumber(sourceRating.score, locale, {
          maximumFractionDigits: 1,
        })
      : null;

  const renderPoster = (aspectRatio: number, posterWidth?: number, radius = 10) => (
    <View
      style={[
        styles.posterFrame,
        {
          ...(posterWidth !== undefined ? { width: posterWidth } : { width: '100%' }),
          aspectRatio,
          borderRadius: radius,
          backgroundColor: colors.surfaceOverlay,
          borderColor: highContrast ? colors.border : colors.borderSubtle,
          borderWidth: highContrast ? 1.5 : 1,
        },
      ]}
    >
      {hasPoster ? (
        <Image
          source={resolveCatalogImageSource(posterUrl)}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          transition={reduceMotion ? 0 : 180}
          cachePolicy={noStoreImage ? 'none' : 'memory-disk'}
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
              padding: compactPoster ? 4 : spacing.xs,
              backgroundColor: colors.surfaceOverlay,
            },
          ]}
        >
          {!compactPoster && layout === 'vertical' ? (
            <>
              <Text
                style={{
                  color: colors.text,
                  fontSize: typography.micro.fontSize,
                  lineHeight: typography.micro.lineHeight,
                  fontWeight: '700',
                  textAlign: 'center',
                }}
                numberOfLines={3}
              >
                {title}
              </Text>
              <Text
                style={{
                  color: colors.muted,
                  fontSize: typography.eyebrow.fontSize,
                  lineHeight: typography.eyebrow.lineHeight,
                  marginTop: 2,
                }}
                numberOfLines={1}
              >
                {kindLabel}
              </Text>
            </>
          ) : (
            <Ionicons name="film-outline" size={compactPoster ? 16 : 20} color={colors.muted} />
          )}
        </View>
      )}
      {layout === 'vertical' && showRatingBadge && shortScore !== null ? (
        <View style={styles.topBadge}>
          <Badge label={`★ ${shortScore}`} tone="overlay" />
        </View>
      ) : layout === 'vertical' && isPrototype ? (
        <View style={styles.topBadge}>
          <Badge label={t('common:badges.prototype')} tone="overlay" />
        </View>
      ) : layout === 'vertical' && isManual ? (
        <View style={styles.topBadge}>
          <Badge label={t('common:badges.manual')} tone="overlay" />
        </View>
      ) : null}
    </View>
  );

  const renderTrailingAction = () => {
    if (rightSlot !== undefined) {
      return <View>{rightSlot}</View>;
    }
    if (onQuickAction !== undefined) {
      if (actionStyle === 'icon' || layout === 'resume' || quickActionLabel === undefined) {
        return (
          <IconButton
            iconName={quickActionLoading ? 'ellipsis-horizontal' : 'add'}
            variant="tinted"
            size={layout === 'resume' ? 'md' : 'sm'}
            onPress={onQuickAction}
            disabled={quickActionDisabled || quickActionLoading}
            accessibilityLabel={
              quickActionAccessibilityLabel ?? t('catalog:card.incrementA11y', { title })
            }
            {...(testID !== undefined ? { testID: `${testID}-quick-action` } : {})}
          />
        );
      }
      return (
        <Pressable
          onPress={onQuickAction}
          disabled={quickActionDisabled || quickActionLoading}
          accessibilityRole="button"
          accessibilityState={{
            disabled: quickActionDisabled || quickActionLoading,
            busy: quickActionLoading,
          }}
          accessibilityLabel={
            quickActionAccessibilityLabel ?? t('catalog:card.incrementA11y', { title })
          }
          testID={testID !== undefined ? `${testID}-quick-action` : undefined}
          style={(state) => {
            const hovered =
              !(quickActionDisabled || quickActionLoading) && isPressableHovered(state);
            return [
              styles.quickAction,
              {
                backgroundColor: colors.accent,
                borderRadius: radii.sm,
                paddingHorizontal: spacing.sm,
                minHeight: MIN_TOUCH_TARGET,
                minWidth: MIN_TOUCH_TARGET,
                opacity:
                  quickActionDisabled || quickActionLoading
                    ? 0.55
                    : state.pressed
                      ? 0.85
                      : hovered
                        ? 0.92
                        : 1,
                transform: reduceMotion ? undefined : [{ scale: hovered ? 1.03 : 1 }],
              },
            ];
          }}
        >
          {quickActionLoading ? (
            <ActivityIndicator size="small" color={colors.onAccent} />
          ) : (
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
          )}
        </Pressable>
      );
    }
    if (onPress !== undefined && layout === 'horizontal') {
      return <Ionicons name="chevron-forward" size={18} color={colors.muted} />;
    }
    return null;
  };

  if (layout === 'resume') {
    const resumeTitleSize = Math.round(14 * Math.min(textScaleMultiplier, 1.25));
    return (
      <View
        testID={testID}
        style={[
          styles.resumeCard,
          {
            backgroundColor: colors.surfaceRaised,
            borderColor: highContrast ? colors.border : colors.borderSubtle,
            borderWidth: highContrast ? 2 : 1,
          },
          style,
        ]}
      >
        <Pressable
          onPress={onPress}
          disabled={onPress === undefined}
          accessibilityRole={onPress !== undefined ? 'button' : 'summary'}
          accessibilityLabel={t('catalog:card.openMediaA11y', { title })}
          style={(state) => {
            const hovered = onPress !== undefined && isPressableHovered(state);
            return [
              styles.resumePressable,
              {
                opacity: state.pressed ? 0.86 : hovered ? 0.94 : 1,
              },
            ];
          }}
        >
          {renderPoster(2 / 3, 43, 9)}
          <View style={styles.meta}>
            <Text
              style={{
                color: colors.text,
                fontSize: resumeTitleSize,
                lineHeight: Math.round(resumeTitleSize * 1.24),
                fontWeight: '700',
              }}
              numberOfLines={1}
            >
              {title}
            </Text>
            {progressText !== null && progressText.length > 0 ? (
              <Text
                style={{
                  color: colors.muted,
                  fontSize: typography.micro.fontSize,
                  lineHeight: typography.micro.lineHeight,
                  marginTop: 2,
                }}
                numberOfLines={1}
              >
                {progressText}
              </Text>
            ) : subtitle !== null && subtitle.length > 0 ? (
              <Text
                style={{
                  color: colors.muted,
                  fontSize: typography.micro.fontSize,
                  lineHeight: typography.micro.lineHeight,
                  marginTop: 2,
                }}
                numberOfLines={1}
              >
                {subtitle}
              </Text>
            ) : null}
            {progressPercent !== undefined ? (
              <ProgressBar
                value={progressPercent}
                style={styles.resumeProgress}
              />
            ) : null}
          </View>
        </Pressable>
        {renderTrailingAction()}
      </View>
    );
  }

  if (layout === 'horizontal') {
    const rowTitleSize = Math.round(
      (compactPoster ? 13 : 15) * Math.min(textScaleMultiplier, 1.25),
    );
    const baseMeta =
      subtitle !== null && subtitle.length > 0
        ? subtitle
        : progressText !== null && progressText.length > 0
          ? `${kindLabel} · ${progressText}`
          : `${kindLabel}${releaseYear !== null ? ` · ${releaseYear}` : ''}`;

    return (
      <View
        testID={testID}
        style={[
          styles.horizontalRow,
          {
            borderBottomColor: colors.borderSubtle,
            borderBottomWidth: highContrast ? 1.5 : 1,
          },
          style,
        ]}
      >
        <Pressable
          onPress={onPress}
          disabled={onPress === undefined}
          accessibilityRole={onPress !== undefined ? 'button' : 'summary'}
          accessibilityLabel={t('catalog:card.openMediaA11y', { title })}
          style={(state) => {
            const hovered = onPress !== undefined && isPressableHovered(state);
            return [
              styles.horizontalPressable,
              {
                opacity: state.pressed ? 0.86 : hovered ? 0.94 : 1,
              },
            ];
          }}
        >
          {renderPoster(2 / 3, compactPoster ? 35 : 49, compactPoster ? 8 : 10)}
          <View style={styles.meta}>
            <Text
              style={{
                color: colors.text,
                fontSize: rowTitleSize,
                lineHeight: Math.round(rowTitleSize * 1.24),
                fontWeight: '700',
                letterSpacing: -0.2,
              }}
              numberOfLines={1}
            >
              {title}
            </Text>
            <View style={styles.subMetaRow}>
              <Text
                style={{
                  color: colors.muted,
                  fontSize: typography.micro.fontSize,
                  lineHeight: typography.micro.lineHeight,
                }}
                numberOfLines={1}
              >
                {baseMeta}
              </Text>
              {shortScore !== null && sourceRating !== null && subtitle === null && progressText === null ? (
                <Text
                  accessibilityLabel={t('catalog:card.ratingA11y', {
                    score: sourceRating.score,
                    scale: sourceRating.scale,
                  })}
                  style={{
                    color: colors.warning,
                    fontSize: typography.micro.fontSize,
                    lineHeight: typography.micro.lineHeight,
                    fontWeight: '600',
                  }}
                >
                  ★ {shortScore}
                </Text>
              ) : null}
            </View>
            {statusLabel !== null || syncBadgeLabel !== null ? (
              <View style={styles.badgeRow}>
                {statusLabel !== null ? (
                  <Text
                    style={{
                      color: colors.accentText,
                      fontSize: typography.eyebrow.fontSize,
                      lineHeight: typography.eyebrow.lineHeight,
                      fontWeight: '600',
                    }}
                    numberOfLines={1}
                  >
                    {statusLabel}
                  </Text>
                ) : null}
                {syncBadgeLabel !== null ? (
                  <Badge label={syncBadgeLabel} tone={syncBadgeTone} />
                ) : null}
              </View>
            ) : null}
            {progressPercent !== undefined ? (
              <ProgressBar value={progressPercent} style={styles.rowProgress} />
            ) : null}
          </View>
        </Pressable>
        {renderTrailingAction()}
      </View>
    );
  }

  const baseVerticalTitleSize = gridMode ? 15 : width !== undefined && width >= 136 ? 14 : 13;
  const verticalTitleSize = Math.round(
    baseVerticalTitleSize * Math.min(textScaleMultiplier, 1.25),
  );
  const verticalMeta =
    subtitle !== null && subtitle.length > 0
      ? subtitle
      : `${kindLabel}${releaseYear !== null ? ` · ${releaseYear}` : ''}`;

  return (
    <View
      testID={testID}
      style={[
        styles.verticalTile,
        gridMode ? styles.verticalGridTile : { width: width ?? 104 },
        style,
      ]}
    >
      <Pressable
        onPress={onPress}
        disabled={onPress === undefined}
        accessibilityRole={onPress !== undefined ? 'button' : 'summary'}
        accessibilityLabel={t('catalog:card.openMediaA11y', { title })}
        style={(state) => {
          const hovered = onPress !== undefined && isPressableHovered(state);
          return {
            opacity: state.pressed ? 0.86 : hovered ? 0.94 : 1,
            transform: reduceMotion
              ? undefined
              : [{ scale: state.pressed ? 0.985 : hovered ? 1.01 : 1 }],
          };
        }}
      >
        {renderPoster(gridMode ? 3 / 3.45 : compactPoster ? 3 / 3.7 : 2 / 3, undefined, 10)}
        <Text
          style={{
            color: colors.text,
            fontSize: verticalTitleSize,
            lineHeight: Math.round(verticalTitleSize * 1.22),
            fontWeight: '700',
            marginTop: 6,
          }}
          numberOfLines={2}
        >
          {title}
        </Text>
        <Text
          style={{
            color: colors.muted,
            fontSize: typography.eyebrow.fontSize,
            lineHeight: typography.eyebrow.lineHeight,
            marginTop: 3,
          }}
          numberOfLines={1}
        >
          {verticalMeta}
        </Text>
        {statusLabel !== null || syncBadgeLabel !== null ? (
          <View style={[styles.badgeRow, { marginTop: 4 }]}>
            {statusLabel !== null ? <Badge label={statusLabel} tone="softAccent" /> : null}
            {syncBadgeLabel !== null ? (
              <Badge label={syncBadgeLabel} tone={syncBadgeTone} />
            ) : null}
          </View>
        ) : null}
        {progressText !== null && progressText.length > 0 ? (
          <Text
            style={{
              color: colors.accentText,
              fontSize: typography.eyebrow.fontSize,
              lineHeight: typography.eyebrow.lineHeight,
              fontWeight: '600',
              marginTop: 3,
            }}
            numberOfLines={1}
          >
            {progressText}
          </Text>
        ) : null}
      </Pressable>
      {onQuickAction !== undefined && quickActionLabel !== undefined ? (
        <View style={{ marginTop: 6 }}>{renderTrailingAction()}</View>
      ) : null}
    </View>
  );
}

export const MediaCard = memo(MediaCardComponent);

const styles = StyleSheet.create({
  verticalTile: {
    flexShrink: 0,
  },
  verticalGridTile: {
    width: '100%',
  },
  horizontalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    paddingVertical: 8,
    gap: 11,
  },
  horizontalPressable: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  resumeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    borderRadius: 14,
    padding: 7,
    gap: 10,
  },
  resumePressable: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  posterFrame: {
    overflow: 'hidden',
    position: 'relative',
    flexShrink: 0,
  },
  fallbackPoster: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topBadge: {
    position: 'absolute',
    top: 6,
    left: 6,
  },
  meta: {
    flex: 1,
    minWidth: 0,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
  },
  subMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 3,
  },
  resumeProgress: {
    width: '92%',
    marginTop: 7,
  },
  rowProgress: {
    marginTop: 6,
  },
  quickAction: {
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
});
