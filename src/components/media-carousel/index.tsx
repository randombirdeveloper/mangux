import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type ListRenderItemInfo,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useTranslation } from 'react-i18next';

import { Badge, IconButton, ScrimGradient } from '@/components/ui';
import { formatLocalizedNumber } from '@/i18n';
import { resolveCatalogImageSource } from '@/lib/media/catalog-image-source';
import { isPressableHovered, useTheme } from '@/theme';
import type { MediaKind, MediaSourceRating, UiLanguage } from '@/types';
import { resolveCarouselImagePolicy } from './policy';

export interface MediaCarouselItem {
  readonly id: string;
  readonly title: string;
  readonly subtitle?: string | null | undefined;
  readonly overview?: string | null | undefined;
  readonly genres?: readonly string[] | undefined;
  readonly posterUrl?: string | null | undefined;
  readonly kind: MediaKind;
  readonly imageUrl: string | null;
  readonly releaseYear?: number | null | undefined;
  readonly badgeLabel?: string | undefined;
  readonly isPrototype?: boolean | undefined;
  readonly sourceRating?: MediaSourceRating | null | undefined;
}

export interface MediaCarouselProps {
  readonly items: readonly MediaCarouselItem[];
  readonly onSelectItem: (item: MediaCarouselItem) => void;
  readonly inspectLabel?: string | undefined;
  readonly secondaryActionLabel?: string | undefined;
  readonly onSecondaryAction?: ((item: MediaCarouselItem) => void) | undefined;
  readonly containerWidth?: number | undefined;
  readonly horizontalInset?: number | undefined;
  readonly height?: number | undefined;
  readonly prefetchEnabled?: boolean | undefined;
  readonly noStore?: boolean | undefined;
  readonly compact?: boolean | undefined;
  readonly testID?: string | undefined;
}

function resolveUiLanguage(language: string): UiLanguage {
  return language.startsWith('tr') ? 'tr' : 'en';
}

export function MediaCarousel({
  items,
  onSelectItem,
  inspectLabel,
  secondaryActionLabel,
  onSecondaryAction,
  containerWidth,
  horizontalInset,
  height,
  prefetchEnabled = true,
  noStore = false,
  compact = false,
  testID,
}: MediaCarouselProps): ReactElement | null {
  const { t, i18n } = useTranslation(['common', 'catalog']);
  const { colors, radii, spacing, typography, highContrast, reduceMotion } = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const listRef = useRef<FlatList<MediaCarouselItem> | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [failedIds, setFailedIds] = useState<Readonly<Record<string, boolean>>>({});
  const [failedPosterIds, setFailedPosterIds] = useState<Readonly<Record<string, boolean>>>({});

  const locale = resolveUiLanguage(i18n.language);
  const effectiveContainerWidth = containerWidth ?? Math.min(windowWidth, 1200);
  const effectiveInset = horizontalInset ?? spacing.lg;
  const itemGap = spacing.sm;
  const cardWidth = Math.max(1, effectiveContainerWidth - effectiveInset * 2);
  const cardHeight = height ?? (compact ? 224 : 288);
  const snapInterval = cardWidth + itemGap;
  const isSpotlight = cardWidth >= 680;
  const imagePolicy = resolveCarouselImagePolicy(noStore);

  useEffect(() => {
    if (items.length === 0) {
      setActiveIndex(0);
      return;
    }
    setActiveIndex((prev) => Math.min(prev, items.length - 1));
  }, [items.length]);

  useEffect(() => {
    if (!prefetchEnabled || !imagePolicy.prefetchEnabled || items.length === 0) {
      return;
    }
    const candidates = [items[activeIndex], items[activeIndex + 1], items[activeIndex + 2]];
    const urls = candidates
      .flatMap((entry) => [entry?.imageUrl ?? null, entry?.posterUrl ?? null])
      .filter((url): url is string => url !== null && url.length > 0)
      .filter((url) => typeof resolveCatalogImageSource(url) !== 'number');
    if (urls.length > 0) {
      void Image.prefetch(urls).catch(() => {
        return;
      });
    }
  }, [activeIndex, imagePolicy.prefetchEnabled, items, prefetchEnabled]);

  const handleScrollEnd = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const offsetX = event.nativeEvent.contentOffset.x;
      const computed = Math.round(offsetX / snapInterval);
      const clamped = Math.max(0, Math.min(items.length - 1, computed));
      setActiveIndex(clamped);
    },
    [items.length, snapInterval],
  );

  const getItemLayout = useCallback(
    (_: ArrayLike<MediaCarouselItem> | null | undefined, index: number) => ({
      length: snapInterval,
      offset: snapInterval * index,
      index,
    }),
    [snapInterval],
  );

  const scrollToSlide = useCallback(
    (nextIndex: number) => {
      if (items.length === 0) {
        return;
      }
      const clamped = Math.max(0, Math.min(items.length - 1, nextIndex));
      setActiveIndex(clamped);
      listRef.current?.scrollToIndex({
        index: clamped,
        animated: !reduceMotion,
      });
    },
    [items.length, reduceMotion],
  );

  const handleImageError = useCallback((id: string) => {
    setFailedIds((prev) => ({ ...prev, [id]: true }));
  }, []);

  const handlePosterError = useCallback((id: string) => {
    setFailedPosterIds((prev) => ({ ...prev, [id]: true }));
  }, []);

  const renderItem = useCallback(
    ({ item, index }: ListRenderItemInfo<MediaCarouselItem>) => {
      const hasImage =
        item.imageUrl !== null && item.imageUrl.length > 0 && !failedIds[item.id];
      const hasPoster =
        item.posterUrl !== null &&
        item.posterUrl !== undefined &&
        item.posterUrl.length > 0 &&
        !failedPosterIds[item.id];
      const kindLabel = t(`common:mediaKinds.${item.kind}`);
      const shortScore =
        item.sourceRating !== null && item.sourceRating !== undefined
          ? formatLocalizedNumber(item.sourceRating.score, locale, {
              maximumFractionDigits: 1,
            })
          : null;

      const metaParts: string[] = [kindLabel];
      if (item.releaseYear !== undefined && item.releaseYear !== null) {
        metaParts.push(String(item.releaseYear));
      }
      if (item.subtitle !== null && item.subtitle !== undefined && item.subtitle.length > 0) {
        metaParts.push(item.subtitle);
      }

      const spotlightMetaParts: string[] = [];
      if (item.releaseYear !== undefined && item.releaseYear !== null) {
        spotlightMetaParts.push(String(item.releaseYear));
      }
      if (item.genres !== undefined && item.genres.length > 0) {
        spotlightMetaParts.push(...item.genres.slice(0, 3));
      } else if (
        item.subtitle !== null &&
        item.subtitle !== undefined &&
        item.subtitle.length > 0
      ) {
        spotlightMetaParts.push(item.subtitle);
      }
      const spotlightMetaText =
        spotlightMetaParts.length > 0 ? spotlightMetaParts.join(' · ') : metaParts.join(' · ');

      const trimmedOverview =
        item.overview !== null && item.overview !== undefined ? item.overview.trim() : '';
      const topBadgeLabel = item.badgeLabel ?? t('catalog:home.featuredTitle');
      const actionText = inspectLabel ?? t('common:actions.open');

      const backdropMedia =
        hasImage && item.imageUrl !== null ? (
          <Image
            source={resolveCatalogImageSource(item.imageUrl)}
            recyclingKey={item.id}
            priority={index === 0 ? 'high' : 'normal'}
            style={[StyleSheet.absoluteFill, { backgroundColor: colors.surfaceOverlay }]}
            contentFit="cover"
            transition={reduceMotion ? 0 : 100}
            cachePolicy={imagePolicy.cachePolicy}
            onError={() => handleImageError(item.id)}
            accessibilityLabel={item.title}
          />
        ) : (
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            <View
              style={[
                styles.fallbackWarmGlow,
                { backgroundColor: colors.accent, opacity: 0.26 },
              ]}
            />
            <View
              style={[
                styles.fallbackCoolGlow,
                { backgroundColor: colors.accentSoft, opacity: 0.72 },
              ]}
            />
          </View>
        );

      if (isSpotlight) {
        return (
          <View
            style={[
              styles.slide,
              {
                width: cardWidth,
                minHeight: cardHeight,
                borderRadius: radii.lg,
                backgroundColor: colors.surfaceOverlay,
                borderColor: highContrast ? colors.focus : colors.accentSoftBorder,
                borderWidth: highContrast ? 2 : 1,
                marginRight: index === items.length - 1 ? 0 : itemGap,
              },
            ]}
          >
            {backdropMedia}
            <ScrimGradient variant="spotlight" />
            <Pressable
              onPress={() => onSelectItem(item)}
              accessibilityRole="button"
              accessibilityLabel={t('catalog:carousel.itemPosition', {
                title: item.title,
                index: index + 1,
                total: items.length,
              })}
              style={(state) => ({
                ...StyleSheet.absoluteFillObject,
                backgroundColor: isPressableHovered(state) ? colors.surfaceHover : 'transparent',
              })}
            />
            <View
              pointerEvents="box-none"
              style={[styles.spotlightContent, { padding: spacing.xl, gap: spacing.xl }]}
            >
              <View pointerEvents="box-none" style={[styles.spotlightEditorial, { gap: spacing.sm }]}>
                <View pointerEvents="none" style={[styles.spotlightPillRow, { gap: spacing.xs }]}>
                  <Badge label={topBadgeLabel} tone="accent" iconName="sparkles" />
                  <Badge label={kindLabel} tone="overlay" />
                  {shortScore !== null ? (
                    <Badge label={`★ ${shortScore}`} tone="overlay" />
                  ) : null}
                </View>
                <Text
                  pointerEvents="none"
                  style={{
                    color: colors.onScrim,
                    fontSize: typography.headline.fontSize,
                    lineHeight: typography.headline.lineHeight,
                    fontWeight: typography.headline.fontWeight,
                    letterSpacing: -1.1,
                  }}
                  numberOfLines={2}
                >
                  {item.title}
                </Text>
                <Text
                  pointerEvents="none"
                  style={{
                    color: colors.onScrimMuted,
                    fontSize: typography.caption.fontSize,
                    lineHeight: typography.caption.lineHeight,
                    fontWeight: typography.caption.fontWeight,
                  }}
                  numberOfLines={1}
                >
                  {spotlightMetaText}
                </Text>
                {trimmedOverview.length > 0 ? (
                  <Text
                    pointerEvents="none"
                    style={{
                      color: colors.onScrimMuted,
                      fontSize: typography.body.fontSize,
                      lineHeight: typography.body.lineHeight,
                      fontWeight: typography.body.fontWeight,
                    }}
                    numberOfLines={3}
                  >
                    {trimmedOverview}
                  </Text>
                ) : null}
                <View
                  pointerEvents="box-none"
                  style={[
                    styles.spotlightActionRow,
                    { gap: spacing.sm, marginTop: spacing.xs },
                  ]}
                >
                  <Pressable
                    onPress={() => onSelectItem(item)}
                    accessibilityRole="button"
                    accessibilityLabel={`${actionText}: ${item.title}`}
                    style={(buttonState) => {
                      const buttonHovered = isPressableHovered(buttonState);
                      return [
                        styles.heroAction,
                        {
                          backgroundColor: colors.scrimActionBg,
                          borderRadius: radii.sm,
                          paddingHorizontal: spacing.md,
                          opacity: buttonState.pressed ? 0.84 : buttonHovered ? 0.94 : 1,
                          transform: reduceMotion
                            ? undefined
                            : [{ scale: buttonState.pressed ? 0.98 : 1 }],
                        },
                      ];
                    }}
                  >
                    <Text
                      style={{
                        color: colors.scrimActionText,
                        fontSize: typography.label.fontSize,
                        lineHeight: typography.label.lineHeight,
                        fontWeight: '700',
                      }}
                    >
                      {actionText}
                    </Text>
                    <Ionicons name="open-outline" size={17} color={colors.scrimActionText} />
                  </Pressable>
                  {secondaryActionLabel !== undefined && onSecondaryAction !== undefined ? (
                    <Pressable
                      onPress={() => onSecondaryAction(item)}
                      accessibilityRole="button"
                      accessibilityLabel={secondaryActionLabel}
                      style={(buttonState) => {
                        const buttonHovered = isPressableHovered(buttonState);
                        return [
                          styles.secondaryAction,
                          {
                            backgroundColor: colors.pillOverlayBg,
                            borderRadius: radii.sm,
                            paddingHorizontal: spacing.md,
                            borderWidth: highContrast ? 1.5 : 1,
                            borderColor:
                              buttonHovered || highContrast
                                ? colors.onScrim
                                : colors.borderHover,
                            opacity: buttonState.pressed ? 0.82 : 1,
                          },
                        ];
                      }}
                    >
                      <Ionicons name="compass-outline" size={17} color={colors.onScrim} />
                      <Text
                        style={{
                          color: colors.onScrim,
                          fontSize: typography.label.fontSize,
                          lineHeight: typography.label.lineHeight,
                          fontWeight: '700',
                        }}
                      >
                        {secondaryActionLabel}
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>

              {hasPoster && item.posterUrl !== null && item.posterUrl !== undefined ? (
                <View
                  pointerEvents="none"
                  style={[
                    styles.spotlightPosterFrame,
                    {
                      width: cardWidth >= 960 ? 168 : 144,
                      borderRadius: radii.md,
                      borderColor: highContrast ? colors.onScrim : colors.borderHover,
                      backgroundColor: colors.surfaceOverlay,
                    },
                  ]}
                >
                  <Image
                    source={resolveCatalogImageSource(item.posterUrl)}
                    recyclingKey={item.id}
                    priority={index === 0 ? 'high' : 'normal'}
                    style={[StyleSheet.absoluteFill, { backgroundColor: colors.surfaceOverlay }]}
                    contentFit="cover"
                    cachePolicy={imagePolicy.cachePolicy}
                    transition={reduceMotion ? 0 : 100}
                    onError={() => handlePosterError(item.id)}
                    accessibilityLabel={item.title}
                  />
                </View>
              ) : null}
            </View>
          </View>
        );
      }

      return (
        <Pressable
          onPress={() => onSelectItem(item)}
          accessibilityRole="button"
          accessibilityLabel={t('catalog:carousel.itemPosition', {
            title: item.title,
            index: index + 1,
            total: items.length,
          })}
          style={(state) => {
            const hovered = isPressableHovered(state);
            return [
              styles.slide,
              {
                width: cardWidth,
                minHeight: cardHeight,
                justifyContent: 'space-between',
                borderRadius: radii.lg,
                backgroundColor: colors.surfaceOverlay,
                borderColor: hovered
                  ? colors.borderHover
                  : highContrast
                    ? colors.focus
                    : colors.accentSoftBorder,
                borderWidth: highContrast ? 2 : 1,
                marginRight: index === items.length - 1 ? 0 : itemGap,
                transform: reduceMotion
                  ? undefined
                  : [{ scale: state.pressed ? 0.99 : hovered ? 1.005 : 1 }],
              },
            ];
          }}
        >
          {backdropMedia}
          <ScrimGradient variant="hero" />
          <View style={styles.heroTop}>
            <Badge label={topBadgeLabel} tone="overlay" iconName="sparkles" />
            {shortScore !== null ? (
              <Badge label={`★ ${shortScore}`} tone="overlay" />
            ) : null}
          </View>
          <View style={styles.heroBottom}>
            <Text
              style={{
                color: colors.onScrimMuted,
                fontSize: typography.micro.fontSize,
                lineHeight: typography.micro.lineHeight,
              }}
              numberOfLines={1}
            >
              {metaParts.join(' · ')}
            </Text>
            <Text
              style={{
                color: colors.onScrim,
                fontSize: typography.headline.fontSize,
                lineHeight: typography.headline.lineHeight,
                fontWeight: typography.headline.fontWeight,
                letterSpacing: typography.headline.letterSpacing ?? -1.4,
              }}
              numberOfLines={2}
            >
              {item.title}
            </Text>
            {!compact && trimmedOverview.length > 0 ? (
              <Text
                style={{
                  color: colors.onScrimMuted,
                  fontSize: typography.caption.fontSize,
                  lineHeight: typography.caption.lineHeight,
                }}
                numberOfLines={2}
              >
                {trimmedOverview}
              </Text>
            ) : null}
            <View pointerEvents="none" accessible={false} style={styles.actionRow}>
              <View
                style={[
                  styles.heroAction,
                  {
                    backgroundColor: colors.scrimActionBg,
                    borderRadius: radii.sm,
                    paddingHorizontal: spacing.md,
                  },
                ]}
              >
                <Text
                  style={{
                    color: colors.scrimActionText,
                    fontSize: typography.label.fontSize,
                    lineHeight: typography.label.lineHeight,
                    fontWeight: '700',
                  }}
                >
                  {actionText}
                </Text>
                <Ionicons name="open-outline" size={17} color={colors.scrimActionText} />
              </View>
            </View>
          </View>
        </Pressable>
      );
    },
    [
      cardHeight,
      cardWidth,
      colors.accent,
      colors.accentSoft,
      colors.accentSoftBorder,
      colors.borderHover,
      colors.focus,
      colors.onScrim,
      colors.onScrimMuted,
      colors.pillOverlayBg,
      colors.scrimActionBg,
      colors.scrimActionText,
      colors.surfaceHover,
      colors.surfaceOverlay,
      compact,
      failedIds,
      failedPosterIds,
      handleImageError,
      handlePosterError,
      highContrast,
      imagePolicy.cachePolicy,
      inspectLabel,
      isSpotlight,
      itemGap,
      items.length,
      locale,
      onSecondaryAction,
      onSelectItem,
      radii.lg,
      radii.md,
      radii.sm,
      reduceMotion,
      secondaryActionLabel,
      spacing.md,
      spacing.sm,
      spacing.xl,
      spacing.xs,
      t,
      typography.body.fontSize,
      typography.body.fontWeight,
      typography.body.lineHeight,
      typography.caption.fontSize,
      typography.caption.fontWeight,
      typography.caption.lineHeight,
      typography.headline.fontSize,
      typography.headline.fontWeight,
      typography.headline.letterSpacing,
      typography.headline.lineHeight,
      typography.label.fontSize,
      typography.label.lineHeight,
      typography.micro.fontSize,
      typography.micro.lineHeight,
    ],
  );

  if (items.length === 0) {
    return null;
  }

  return (
    <View
      testID={testID}
      accessibilityLabel={t('catalog:carousel.regionLabel')}
      style={styles.wrapper}
    >
      <FlatList
        ref={listRef}
        data={items}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        getItemLayout={getItemLayout}
        onScrollToIndexFailed={(info) => {
          listRef.current?.scrollToOffset({
            offset: info.index * snapInterval,
            animated: !reduceMotion,
          });
        }}
        horizontal
        showsHorizontalScrollIndicator={false}
        snapToInterval={snapInterval}
        snapToAlignment="start"
        decelerationRate="fast"
        disableIntervalMomentum
        onMomentumScrollEnd={handleScrollEnd}
        contentContainerStyle={{ paddingHorizontal: effectiveInset }}
      />
      {items.length > 1 ? (
        <View
          style={[
            styles.footerRow,
            {
              paddingHorizontal: effectiveInset,
              gap: spacing.sm,
            },
          ]}
        >
          {isSpotlight ? (
            <IconButton
              iconName="chevron-back"
              variant="default"
              size="sm"
              disabled={activeIndex <= 0}
              onPress={() => scrollToSlide(activeIndex - 1)}
              accessibilityLabel={t('catalog:carousel.prevSlideA11y')}
            />
          ) : null}
          <View
            accessibilityLabel={t('common:a11y.pageIndicator', {
              current: activeIndex + 1,
              total: items.length,
            })}
            style={styles.indicatorRow}
          >
            {items.map((item, idx) => {
              const active = idx === activeIndex;
              return (
                <Pressable
                  key={item.id}
                  onPress={() => scrollToSlide(idx)}
                  accessibilityRole="button"
                  accessibilityLabel={t('catalog:carousel.goToSlideA11y', {
                    index: idx + 1,
                    total: items.length,
                  })}
                  accessibilityState={{ selected: active }}
                  style={styles.dotButton}
                >
                  <View
                    style={{
                      width: active ? 20 : 6,
                      height: 6,
                      borderRadius: radii.pill,
                      backgroundColor: active ? colors.accentText : colors.borderSubtle,
                    }}
                  />
                </Pressable>
              );
            })}
          </View>
          {isSpotlight ? (
            <IconButton
              iconName="chevron-forward"
              variant="default"
              size="sm"
              disabled={activeIndex >= items.length - 1}
              onPress={() => scrollToSlide(activeIndex + 1)}
              accessibilityLabel={t('catalog:carousel.nextSlideA11y')}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    gap: 8,
  },
  slide: {
    overflow: 'hidden',
    justifyContent: 'flex-end',
    position: 'relative',
  },
  fallbackWarmGlow: {
    position: 'absolute',
    right: -30,
    top: -20,
    width: 240,
    height: 240,
    borderRadius: 120,
  },
  fallbackCoolGlow: {
    position: 'absolute',
    left: -40,
    bottom: -30,
    width: 260,
    height: 220,
    borderRadius: 130,
  },
  spotlightContent: {
    flexGrow: 1,
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
  },
  spotlightEditorial: {
    flex: 1,
    maxWidth: '62%',
  },
  spotlightPillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
  },
  spotlightActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
  },
  spotlightPosterFrame: {
    aspectRatio: 2 / 3,
    overflow: 'hidden',
    borderWidth: 1,
    flexShrink: 0,
  },
  heroTop: {
    paddingTop: 12,
    paddingHorizontal: 12,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  heroBottom: {
    padding: 16,
    gap: 8,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
  },
  heroAction: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  secondaryAction: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  indicatorRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  dotButton: {
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
