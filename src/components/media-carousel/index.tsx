import { Image } from 'expo-image';
import { useCallback, useEffect, useState, type ReactElement } from 'react';
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ListRenderItemInfo,
} from 'react-native';
import { useTranslation } from 'react-i18next';

import { Badge } from '@/components/ui';
import { formatLocalizedNumber } from '@/i18n';
import { useTheme } from '@/theme';
import type { MediaKind, MediaSourceRating, UiLanguage } from '@/types';

export interface MediaCarouselItem {
  readonly id: string;
  readonly title: string;
  readonly subtitle?: string | null;
  readonly kind: MediaKind;
  readonly imageUrl: string | null;
  readonly isPrototype?: boolean;
  readonly sourceRating?: MediaSourceRating | null;
}

export interface MediaCarouselProps {
  readonly items: readonly MediaCarouselItem[];
  readonly onSelectItem: (item: MediaCarouselItem) => void;
  readonly prefetchEnabled?: boolean;
  readonly testID?: string;
}

function resolveUiLanguage(language: string): UiLanguage {
  return language.startsWith('tr') ? 'tr' : 'en';
}

export function MediaCarousel({
  items,
  onSelectItem,
  prefetchEnabled = true,
  testID,
}: MediaCarouselProps): ReactElement | null {
  const { t, i18n } = useTranslation(['common', 'catalog']);
  const { colors, radii, spacing, typography, highContrast } = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const [activeIndex, setActiveIndex] = useState(0);
  const [failedIds, setFailedIds] = useState<Readonly<Record<string, boolean>>>({});

  const locale = resolveUiLanguage(i18n.language);
  const horizontalInset = spacing.md;
  const itemGap = spacing.sm;
  const cardWidth = Math.max(240, Math.min(windowWidth - horizontalInset * 2, 520));
  const cardHeight = Math.round(cardWidth * 0.58);
  const snapInterval = cardWidth + itemGap;

  useEffect(() => {
    if (!prefetchEnabled || items.length === 0) {
      return;
    }
    const candidates = [items[activeIndex], items[activeIndex + 1]];
    const urls = candidates
      .map((entry) => entry?.imageUrl ?? null)
      .filter((url): url is string => url !== null && url.length > 0);
    if (urls.length > 0) {
      void Image.prefetch(urls).catch(() => {
        return;
      });
    }
  }, [activeIndex, items, prefetchEnabled]);

  const handleScrollEnd = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const offsetX = event.nativeEvent.contentOffset.x;
      const computed = Math.round(offsetX / snapInterval);
      const clamped = Math.max(0, Math.min(items.length - 1, computed));
      setActiveIndex(clamped);
    },
    [items.length, snapInterval],
  );

  const handleImageError = useCallback((id: string) => {
    setFailedIds((prev) => ({ ...prev, [id]: true }));
  }, []);

  const renderItem = useCallback(
    ({ item, index }: ListRenderItemInfo<MediaCarouselItem>) => {
      const hasImage =
        item.imageUrl !== null && item.imageUrl.length > 0 && !failedIds[item.id];
      const kindLabel = t(`common:mediaKinds.${item.kind}`);
      const ratingLabel =
        item.sourceRating !== null && item.sourceRating !== undefined
          ? t('common:units.scoreOutOf', {
              score: formatLocalizedNumber(item.sourceRating.score, locale, {
                maximumFractionDigits: 1,
              }),
              scale: formatLocalizedNumber(item.sourceRating.scale, locale, {
                maximumFractionDigits: 0,
              }),
            })
          : null;

      return (
        <Pressable
          onPress={() => onSelectItem(item)}
          accessibilityRole="button"
          accessibilityLabel={t('catalog:carousel.itemPosition', {
            title: item.title,
            index: index + 1,
            total: items.length,
          })}
          style={[
            styles.slide,
            {
              width: cardWidth,
              height: cardHeight,
              borderRadius: radii.xl,
              backgroundColor: colors.surfaceOverlay,
              borderColor: colors.border,
              borderWidth: highContrast ? 2 : 1,
              marginRight: index === items.length - 1 ? 0 : itemGap,
            },
          ]}
        >
          {hasImage && item.imageUrl !== null ? (
            <Image
              source={{ uri: item.imageUrl }}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              transition={200}
              cachePolicy="memory-disk"
              onError={() => handleImageError(item.id)}
              accessibilityLabel={item.title}
            />
          ) : null}
          <View
            style={[
              styles.overlay,
              {
                backgroundColor: hasImage ? colors.scrim : colors.surfaceRaised,
                padding: spacing.md,
                gap: spacing.xs,
              },
            ]}
          >
            <View style={[styles.badgeRow, { gap: spacing.xs }]}>
              <Badge label={kindLabel} tone="neutral" />
              {item.isPrototype ? (
                <Badge label={t('common:badges.prototype')} tone="accent" />
              ) : null}
              {ratingLabel !== null ? (
                <Badge label={`★ ${ratingLabel}`} tone="neutral" />
              ) : null}
            </View>
            <Text
              style={{
                color: hasImage ? colors.onScrim : colors.text,
                fontSize: typography.title.fontSize,
                lineHeight: typography.title.lineHeight,
                fontWeight: typography.title.fontWeight,
              }}
              numberOfLines={2}
            >
              {item.title}
            </Text>
            {item.subtitle !== null && item.subtitle !== undefined && item.subtitle.length > 0 ? (
              <Text
                style={{
                  color: hasImage ? colors.onScrimMuted : colors.muted,
                  fontSize: typography.caption.fontSize,
                  lineHeight: typography.caption.lineHeight,
                }}
                numberOfLines={2}
              >
                {item.subtitle}
              </Text>
            ) : null}
          </View>
        </Pressable>
      );
    },
    [
      cardHeight,
      cardWidth,
      colors.border,
      colors.muted,
      colors.onScrim,
      colors.onScrimMuted,
      colors.scrim,
      colors.surfaceOverlay,
      colors.surfaceRaised,
      colors.text,
      failedIds,
      handleImageError,
      highContrast,
      itemGap,
      items.length,
      locale,
      onSelectItem,
      radii.xl,
      spacing.md,
      spacing.xs,
      t,
      typography.caption.fontSize,
      typography.caption.lineHeight,
      typography.title.fontSize,
      typography.title.lineHeight,
      typography.title.fontWeight,
    ],
  );

  if (items.length === 0) {
    return null;
  }

  return (
    <View
      testID={testID}
      accessibilityLabel={t('catalog:carousel.regionLabel')}
      style={{ gap: spacing.sm }}
    >
      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        horizontal
        showsHorizontalScrollIndicator={false}
        snapToInterval={snapInterval}
        snapToAlignment="start"
        decelerationRate="fast"
        disableIntervalMomentum
        onMomentumScrollEnd={handleScrollEnd}
        contentContainerStyle={{ paddingHorizontal: horizontalInset }}
      />
      {items.length > 1 ? (
        <View
          accessible
          accessibilityRole="text"
          accessibilityLabel={t('common:a11y.pageIndicator', {
            current: activeIndex + 1,
            total: items.length,
          })}
          style={[styles.indicatorRow, { gap: spacing.xs }]}
        >
          {items.map((item, idx) => {
            const active = idx === activeIndex;
            return (
              <View
                key={item.id}
                style={{
                  width: active ? 20 : 8,
                  height: 8,
                  borderRadius: radii.pill,
                  backgroundColor: active ? colors.accent : colors.border,
                }}
              />
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  slide: {
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  overlay: {
    width: '100%',
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
  },
  indicatorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
