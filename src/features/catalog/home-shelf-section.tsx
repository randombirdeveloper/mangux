import Ionicons from '@expo/vector-icons/Ionicons';
import { useCallback, useRef, useState, type ReactElement } from 'react';
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ListRenderItemInfo,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useTranslation } from 'react-i18next';

import { MediaCard } from '@/components/media-card';
import {
  IconButton,
  SectionHeader,
  SymbolBlock,
  type IoniconName,
} from '@/components/ui';
import { isPressableHovered, useTheme } from '@/theme';
import type { CatalogMediaItem } from '@/types';
import { resolveMediaTitle, type ContentLanguage } from './normalizer';

export interface HomeShelfSectionProps {
  readonly title: string;
  readonly items: readonly CatalogMediaItem[];
  readonly contentLanguage: ContentLanguage;
  readonly cardWidth: number;
  readonly horizontalInset: number;
  readonly contentWidth: number;
  readonly isWide: boolean;
  readonly isTrending: boolean;
  readonly isNoStore: boolean;
  readonly isFirstShelf?: boolean | undefined;
  readonly onOpenMedia: (mediaId: string) => void;
  readonly onSeeAll: () => void;
}

const CHEVRON_FORWARD_ICON: IoniconName = 'chevron-forward';
const SCROLL_EPSILON = 4;

export function HomeShelfSection({
  title,
  items,
  contentLanguage,
  cardWidth,
  horizontalInset,
  contentWidth,
  isWide,
  isTrending,
  isNoStore,
  isFirstShelf = false,
  onOpenMedia,
  onSeeAll,
}: HomeShelfSectionProps): ReactElement {
  const { t } = useTranslation(['common', 'catalog']);
  const { colors, spacing, typography, highContrast, reduceMotion } = useTheme();
  const listRef = useRef<FlatList<CatalogMediaItem> | null>(null);
  const [scrollOffset, setScrollOffset] = useState(0);

  const cardGap = isWide ? 14 : 10;
  const trackViewportWidth = Math.max(1, contentWidth - horizontalInset * 2);
  const visibleSlots = Math.max(
    2,
    Math.floor((trackViewportWidth + cardGap) / (cardWidth + cardGap)),
  );
  const showScrollControls = isWide && items.length > visibleSlots;
  const showExploreFooter = isWide && items.length < visibleSlots;

  const totalContentWidth =
    items.length * cardWidth + Math.max(0, items.length - 1) * cardGap + horizontalInset * 2;
  const maxScrollOffset = Math.max(0, totalContentWidth - contentWidth);
  const scrollStep = Math.max(cardWidth * 2, Math.floor(trackViewportWidth * 0.7));
  const canScrollPrev = scrollOffset > SCROLL_EPSILON;
  const canScrollNext = scrollOffset < maxScrollOffset - SCROLL_EPSILON;

  const handleScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    setScrollOffset(Math.max(0, event.nativeEvent.contentOffset.x));
  }, []);

  const handleScrollBy = useCallback(
    (delta: number) => {
      const nextOffset = Math.min(maxScrollOffset, Math.max(0, scrollOffset + delta));
      listRef.current?.scrollToOffset({
        offset: nextOffset,
        animated: !reduceMotion,
      });
      setScrollOffset(nextOffset);
    },
    [maxScrollOffset, reduceMotion, scrollOffset],
  );

  const renderItem = useCallback(
    ({ item }: ListRenderItemInfo<CatalogMediaItem>): ReactElement => {
      const resolvedTitle = resolveMediaTitle(item.titles, contentLanguage);
      return (
        <MediaCard
          id={item.id}
          title={resolvedTitle}
          kind={item.kind}
          posterUrl={item.posterUrl}
          releaseYear={item.releaseYear}
          isPrototype={item.isPrototype}
          isManual={item.isManual}
          sourceRating={item.sourceRating}
          noStoreImage={isNoStore}
          imagePriority={isFirstShelf ? 'high' : 'normal'}
          layout="vertical"
          width={cardWidth}
          compactPoster={isTrending && !isWide}
          showRatingBadge
          onPress={() => onOpenMedia(item.id)}
        />
      );
    },
    [cardWidth, contentLanguage, isFirstShelf, isNoStore, isTrending, isWide, onOpenMedia],
  );

  const rightControls = showScrollControls ? (
    <View style={styles.headerControls}>
      <View style={styles.scrollButtons}>
        <IconButton
          iconName="chevron-back"
          size="sm"
          variant="default"
          disabled={!canScrollPrev}
          onPress={() => handleScrollBy(-scrollStep)}
          accessibilityLabel={t('catalog:home.scrollShelfPrevA11y', { shelf: title })}
        />
        <IconButton
          iconName="chevron-forward"
          size="sm"
          variant="default"
          disabled={!canScrollNext}
          onPress={() => handleScrollBy(scrollStep)}
          accessibilityLabel={t('catalog:home.scrollShelfNextA11y', { shelf: title })}
        />
      </View>
      <Pressable
        onPress={onSeeAll}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={t('common:actions.seeAll')}
        style={(state) => {
          const hovered = isPressableHovered(state);
          return [
            styles.seeAllLink,
            {
              opacity: state.pressed ? 0.72 : hovered ? 0.85 : 1,
            },
          ];
        }}
      >
        <Text
          style={{
            color: colors.accentText,
            fontSize: typography.micro.fontSize,
            lineHeight: typography.micro.lineHeight,
            fontWeight: '700',
          }}
          numberOfLines={1}
        >
          {t('common:actions.seeAll')}
        </Text>
        {isTrending ? (
          <Ionicons name={CHEVRON_FORWARD_ICON} size={16} color={colors.accentText} />
        ) : null}
      </Pressable>
    </View>
  ) : undefined;

  const exploreFooter = showExploreFooter ? (
    <Pressable
      onPress={onSeeAll}
      accessibilityRole="button"
      accessibilityLabel={t('catalog:home.browseMoreShelfA11y', { shelf: title })}
      style={(state) => {
        const hovered = isPressableHovered(state);
        return [
          styles.exploreCard,
          {
            width: cardWidth,
            backgroundColor: hovered ? colors.surfaceOverlay : colors.surfaceRaised,
            borderColor: highContrast
              ? colors.border
              : hovered
                ? colors.borderHover
                : colors.accentSoftBorder,
            borderWidth: highContrast ? 2 : 1,
            paddingHorizontal: spacing.sm,
            gap: spacing.sm,
            opacity: state.pressed ? 0.86 : 1,
            transform: reduceMotion
              ? undefined
              : [{ scale: state.pressed ? 0.985 : hovered ? 1.01 : 1 }],
          },
        ];
      }}
    >
      <SymbolBlock iconName="compass-outline" size="md" tone="accent" />
      <Text
        style={{
          color: colors.text,
          fontSize: typography.caption.fontSize,
          lineHeight: typography.caption.lineHeight,
          fontWeight: '700',
          textAlign: 'center',
        }}
        numberOfLines={2}
      >
        {t('catalog:home.browseMoreShelf')}
      </Text>
    </Pressable>
  ) : null;

  return (
    <View style={styles.section}>
      <SectionHeader
        title={title}
        {...(rightControls !== undefined
          ? { rightSlot: rightControls }
          : {
              actionLabel: t('common:actions.seeAll'),
              onAction: onSeeAll,
              ...(isTrending ? { actionIconName: CHEVRON_FORWARD_ICON } : {}),
            })}
        style={{ paddingHorizontal: horizontalInset }}
      />
      <FlatList
        ref={listRef}
        data={items}
        keyExtractor={(media) => media.id}
        renderItem={renderItem}
        horizontal
        showsHorizontalScrollIndicator={false}
        initialNumToRender={4}
        maxToRenderPerBatch={4}
        windowSize={5}
        onScroll={handleScroll}
        scrollEventThrottle={32}
        ListFooterComponent={exploreFooter}
        contentContainerStyle={{
          paddingHorizontal: horizontalInset,
          gap: cardGap,
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: 11,
  },
  headerControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  scrollButtons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  seeAllLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 44,
    minWidth: 44,
    flexShrink: 0,
  },
  exploreCard: {
    aspectRatio: 2 / 3,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
});
