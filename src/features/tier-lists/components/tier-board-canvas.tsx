import Ionicons from '@expo/vector-icons/Ionicons';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from 'react';
import {
  AppState,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  scrollTo,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  type SharedValue,
} from 'react-native-reanimated';
import { useTranslation } from 'react-i18next';

import { IconButton, SectionHeader } from '@/components/ui';
import { resolveMediaTitle, useCatalogRepository } from '@/features/catalog';
import { useLibrary } from '@/features/library';
import { useLanguagePreferencesStore } from '@/i18n';
import { resolveCatalogImageSource } from '@/lib/media/catalog-image-source';
import { isPressableHovered, useTheme } from '@/theme';
import type { CatalogMediaDetail, MediaKind } from '@/types';
import type { TierBoardDocument, TierItem, TierRow } from '../types';

interface TierItemCardProps {
  readonly item: TierItem;
  readonly meta: HydratedTierCardMeta;
  readonly compact: boolean;
  readonly readOnly: boolean;
  readonly isTemplate: boolean;
  readonly reduceMotion: boolean;
  readonly activeDragItemIdSV: SharedValue<string | null>;
  readonly dragStartXSV: SharedValue<number>;
  readonly dragStartYSV: SharedValue<number>;
  readonly dragCardWidthSV: SharedValue<number>;
  readonly dragCardHeightSV: SharedValue<number>;
  readonly dragTranslationXSV: SharedValue<number>;
  readonly dragTranslationYSV: SharedValue<number>;
  readonly hoveredGroupKeySV: SharedValue<string | null>;
  readonly scrollOffsetYSV: SharedValue<number>;
  readonly viewportHeightSV: SharedValue<number>;
  readonly contentHeightSV: SharedValue<number>;
  readonly cardRectsSV: SharedValue<Readonly<Record<string, LayoutRect>>>;
  readonly groupRectsSV: SharedValue<Readonly<Record<string, LayoutRect>>>;
  readonly groupOrderSV: SharedValue<readonly string[]>;
  readonly groupItemsSV: SharedValue<Readonly<Record<string, readonly CardCenterEntry[]>>>;
  readonly scrollRef: ReturnType<typeof useAnimatedRef<Animated.ScrollView>>;
  readonly onCardLayout: (itemId: string, rect: LayoutRect) => void;
  readonly onDragStartJs: (itemId: string) => void;
  readonly onDragEndMoveJs: (
    itemId: string,
    targetTierId: string | null,
    beforeItemId: string | null,
  ) => void;
  readonly onPressCardDetail?: (mediaId: string) => void;
  readonly onPressCardMenu?: (item: TierItem) => void;
}

export interface HydratedTierCardMeta {
  readonly mediaId: string | null;
  readonly title: string;
  readonly posterUrl: string | null;
  readonly kind: MediaKind;
  readonly releaseYear: number | null;
  readonly isManual: boolean;
  readonly isTombstoned: boolean;
  readonly isMissing: boolean;
  readonly noStoreImage: boolean;
}

interface LayoutRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface CardCenterEntry {
  readonly itemId: string;
  readonly cx: number;
  readonly cy: number;
}

const MAX_HYDRATED_CACHE_ENTRIES = 150;
const CARD_WIDTH = 40;
const CARD_HEIGHT = 60;
const POOL_CARD_WIDTH = 32;
const POOL_CARD_HEIGHT = 48;
const EDGE_SCROLL_ZONE_PX = 72;
const EDGE_SCROLL_MAX_STEP = 16;
const POOL_GROUP_KEY = '__pool__';

function triggerLightHaptic(): void {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
}

export function useHydratedTierCards(
  items: readonly TierItem[],
  scopeId: string,
): ReadonlyMap<string, HydratedTierCardMeta> {
  const { t } = useTranslation('common');
  const catalogRepository = useCatalogRepository();
  const contentLanguage = useLanguagePreferencesStore((state) => state.contentLanguage);
  const discoveryRegion = useLanguagePreferencesStore((state) => state.discoveryRegion);
  const library = useLibrary(scopeId);

  const [detailsSnapshot, setDetailsSnapshot] = useState<
    Readonly<Record<string, CatalogMediaDetail>>
  >({});
  const [noStoreIdsSnapshot, setNoStoreIdsSnapshot] = useState<ReadonlySet<string>>(
    () => new Set(),
  );

  const detailCacheRef = useRef<Map<string, CatalogMediaDetail>>(new Map());
  const inFlightRef = useRef<Set<string>>(new Set());
  const failedRef = useRef<Set<string>>(new Set());
  const noStoreRef = useRef<Set<string>>(new Set());
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      for (const noStoreId of noStoreRef.current) {
        detailCacheRef.current.delete(noStoreId);
      }
      noStoreRef.current.clear();
    };
  }, []);

  useEffect(() => {
    detailCacheRef.current.clear();
    inFlightRef.current.clear();
    failedRef.current.clear();
    noStoreRef.current.clear();
    setDetailsSnapshot({});
    setNoStoreIdsSnapshot(new Set());
  }, [catalogRepository, contentLanguage, discoveryRegion]);

  const libraryMap = useMemo(() => {
    const map = new Map<string, (typeof library.entries)[number]>();
    for (const entry of library.entries) {
      map.set(entry.mediaId, entry);
    }
    return map;
  }, [library.entries]);

  const missingMediaIds = useMemo(() => {
    const ids: string[] = [];
    const seen = new Set<string>();
    for (const item of items) {
      if (item.mediaId === null || seen.has(item.mediaId)) {
        continue;
      }
      seen.add(item.mediaId);
      const libEntry = libraryMap.get(item.mediaId);
      if (libEntry !== undefined && libEntry.isManual) {
        continue;
      }
      if (
        !detailCacheRef.current.has(item.mediaId) &&
        !inFlightRef.current.has(item.mediaId) &&
        !failedRef.current.has(item.mediaId)
      ) {
        ids.push(item.mediaId);
      }
    }
    return ids;
  }, [items, libraryMap]);

  useEffect(() => {
    if (missingMediaIds.length === 0) {
      return;
    }

    const controller = new AbortController();
    const batch = missingMediaIds.slice(0, 16);
    for (const id of batch) {
      inFlightRef.current.add(id);
    }

    void Promise.allSettled(
      batch.map(async (mediaId) => {
        try {
          const response = await catalogRepository.getMediaDetails({
            mediaId,
            contentLanguage,
            region: discoveryRegion,
            signal: controller.signal,
          });
          if (controller.signal.aborted) {
            return;
          }
          if (response.freshness.noStore) {
            noStoreRef.current.add(mediaId);
          }
          if (detailCacheRef.current.size >= MAX_HYDRATED_CACHE_ENTRIES) {
            const oldestKey = detailCacheRef.current.keys().next().value;
            if (oldestKey !== undefined) {
              detailCacheRef.current.delete(oldestKey);
            }
          }
          detailCacheRef.current.set(mediaId, response.item);
        } catch {
          if (!controller.signal.aborted) {
            failedRef.current.add(mediaId);
          }
        } finally {
          inFlightRef.current.delete(mediaId);
        }
      }),
    ).then(() => {
      if (!mountedRef.current || controller.signal.aborted) {
        return;
      }
      const nextDetails: Record<string, CatalogMediaDetail> = {};
      for (const [key, detail] of detailCacheRef.current.entries()) {
        nextDetails[key] = detail;
      }
      setDetailsSnapshot(nextDetails);
      setNoStoreIdsSnapshot(new Set(noStoreRef.current));
    });

    return () => {
      controller.abort();
      for (const id of batch) {
        inFlightRef.current.delete(id);
      }
    };
  }, [catalogRepository, contentLanguage, discoveryRegion, missingMediaIds]);

  return useMemo(() => {
    const resolved = new Map<string, HydratedTierCardMeta>();
    for (const item of items) {
      if (item.mediaId === null) {
        resolved.set(item.id, {
          mediaId: null,
          title: t('states.unknown'),
          posterUrl: null,
          kind: 'movie',
          releaseYear: null,
          isManual: false,
          isTombstoned: true,
          isMissing: true,
          noStoreImage: false,
        });
        continue;
      }

      const libEntry = libraryMap.get(item.mediaId);
      const catalogDetail = detailsSnapshot[item.mediaId];

      if (catalogDetail !== undefined) {
        if (catalogDetail.isTombstoned) {
          resolved.set(item.id, {
            mediaId: item.mediaId,
            title: t('states.unknown'),
            posterUrl: null,
            kind: catalogDetail.kind,
            releaseYear: null,
            isManual: catalogDetail.isManual,
            isTombstoned: true,
            isMissing: true,
            noStoreImage: false,
          });
          continue;
        }
        resolved.set(item.id, {
          mediaId: item.mediaId,
          title: resolveMediaTitle(catalogDetail.titles, contentLanguage, {
            kind: catalogDetail.kind,
            aliases: catalogDetail.aliases,
          }),
          posterUrl: catalogDetail.posterUrl,
          kind: catalogDetail.kind,
          releaseYear: catalogDetail.releaseYear,
          isManual: catalogDetail.isManual,
          isTombstoned: false,
          isMissing: false,
          noStoreImage: noStoreIdsSnapshot.has(item.mediaId),
        });
        continue;
      }

      if (libEntry !== undefined) {
        resolved.set(item.id, {
          mediaId: item.mediaId,
          title: libEntry.snapshotTitle,
          posterUrl: libEntry.snapshotPosterUrl,
          kind: libEntry.mediaKind,
          releaseYear: null,
          isManual: libEntry.isManual,
          isTombstoned: false,
          isMissing: false,
          noStoreImage: false,
        });
        continue;
      }

      resolved.set(item.id, {
        mediaId: item.mediaId,
        title: item.mediaId,
        posterUrl: null,
        kind: 'movie',
        releaseYear: null,
        isManual: false,
        isTombstoned: false,
        isMissing: true,
        noStoreImage: false,
      });
    }
    return resolved;
  }, [contentLanguage, detailsSnapshot, items, libraryMap, noStoreIdsSnapshot, t]);
}

function findDropTargetWorklet(
  dropContentX: number,
  dropContentY: number,
  groupOrder: readonly string[],
  groupRects: Readonly<Record<string, LayoutRect>>,
): string | null {
  'worklet';
  for (let i = 0; i < groupOrder.length; i += 1) {
    const key = groupOrder[i];
    if (key === undefined) {
      continue;
    }
    const rect = groupRects[key];
    if (rect === undefined) {
      continue;
    }
    if (
      dropContentX >= rect.x - 16 &&
      dropContentX <= rect.x + rect.width + 16 &&
      dropContentY >= rect.y - 8 &&
      dropContentY <= rect.y + rect.height + 8
    ) {
      return key;
    }
  }
  return null;
}

function findBeforeItemIdWorklet(
  dropContentX: number,
  dropContentY: number,
  draggedItemId: string,
  candidates: readonly CardCenterEntry[],
): string | null {
  'worklet';
  const rowTolerance = 32;
  for (let i = 0; i < candidates.length; i += 1) {
    const candidate = candidates[i];
    if (candidate === undefined || candidate.itemId === draggedItemId) {
      continue;
    }
    if (dropContentY < candidate.cy - rowTolerance) {
      return candidate.itemId;
    }
    if (Math.abs(dropContentY - candidate.cy) <= rowTolerance && dropContentX < candidate.cx) {
      return candidate.itemId;
    }
  }
  return null;
}

function getMediaKindIconName(
  kind: MediaKind | null,
): 'film-outline' | 'tv-outline' | 'sparkles-outline' | 'book-outline' | 'layers-outline' {
  switch (kind) {
    case 'movie':
      return 'film-outline';
    case 'series':
      return 'tv-outline';
    case 'anime':
      return 'sparkles-outline';
    case 'manga':
      return 'book-outline';
    case 'manhwa':
    case 'manhua':
      return 'layers-outline';
    default:
      return 'sparkles-outline';
  }
}

function TierPosterTileBody({
  meta,
  posterFailed,
  onPosterError,
}: {
  readonly meta: HydratedTierCardMeta;
  readonly posterFailed: boolean;
  readonly onPosterError: () => void;
}): ReactElement {
  const { colors } = useTheme();
  const hasPoster = meta.posterUrl !== null && meta.posterUrl.length > 0 && !posterFailed;

  if (hasPoster && meta.posterUrl !== null) {
    return (
      <Image
        source={resolveCatalogImageSource(meta.posterUrl)}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        cachePolicy={meta.noStoreImage ? 'none' : 'memory-disk'}
        onError={onPosterError}
        accessibilityLabel={meta.title}
      />
    );
  }

  return (
    <View style={[styles.fallbackTile, { backgroundColor: colors.surfaceOverlay }]}>
      <Ionicons name={getMediaKindIconName(meta.kind)} size={16} color={colors.accentText} />
    </View>
  );
}

function DraggableTierCard({
  item,
  meta,
  compact,
  readOnly,
  isTemplate,
  reduceMotion,
  activeDragItemIdSV,
  dragStartXSV,
  dragStartYSV,
  dragCardWidthSV,
  dragCardHeightSV,
  dragTranslationXSV,
  dragTranslationYSV,
  hoveredGroupKeySV,
  scrollOffsetYSV,
  viewportHeightSV,
  contentHeightSV,
  cardRectsSV,
  groupRectsSV,
  groupOrderSV,
  groupItemsSV,
  scrollRef,
  onCardLayout,
  onDragStartJs,
  onDragEndMoveJs,
  onPressCardDetail,
  onPressCardMenu,
}: TierItemCardProps): ReactElement {
  const { t } = useTranslation(['tierLists', 'common']);
  const { colors, highContrast } = useTheme();
  const [posterFailed, setPosterFailed] = useState(false);

  const canDrag = !readOnly && (!isTemplate || item.tierId === null);
  const tileWidth = compact ? POOL_CARD_WIDTH : CARD_WIDTH;
  const tileHeight = compact ? POOL_CARD_HEIGHT : CARD_HEIGHT;

  const panGesture = useMemo(
    () =>
      Gesture.Pan()
        .enabled(canDrag)
        .activateAfterLongPress(220)
        .onStart(() => {
          const rect = cardRectsSV.value[item.id];
          if (rect === undefined) {
            return;
          }
          activeDragItemIdSV.value = item.id;
          dragStartXSV.value = rect.x;
          dragStartYSV.value = rect.y - scrollOffsetYSV.value;
          dragCardWidthSV.value = rect.width;
          dragCardHeightSV.value = rect.height;
          dragTranslationXSV.value = 0;
          dragTranslationYSV.value = 0;
          hoveredGroupKeySV.value = item.tierId === null ? POOL_GROUP_KEY : item.tierId;
          runOnJS(onDragStartJs)(item.id);
        })
        .onUpdate((event) => {
          if (activeDragItemIdSV.value !== item.id) {
            return;
          }
          dragTranslationXSV.value = event.translationX;
          dragTranslationYSV.value = event.translationY;

          const pointerViewportY =
            dragStartYSV.value + dragCardHeightSV.value / 2 + event.translationY;
          const maxOffset = Math.max(0, contentHeightSV.value - viewportHeightSV.value);

          if (pointerViewportY < EDGE_SCROLL_ZONE_PX && scrollOffsetYSV.value > 0) {
            const ratio = Math.min(1, (EDGE_SCROLL_ZONE_PX - pointerViewportY) / EDGE_SCROLL_ZONE_PX);
            const nextY = Math.max(
              0,
              scrollOffsetYSV.value - Math.max(2, ratio * EDGE_SCROLL_MAX_STEP),
            );
            scrollOffsetYSV.value = nextY;
            scrollTo(scrollRef, 0, nextY, false);
          } else if (
            viewportHeightSV.value > 0 &&
            pointerViewportY > viewportHeightSV.value - EDGE_SCROLL_ZONE_PX &&
            scrollOffsetYSV.value < maxOffset
          ) {
            const distanceIntoZone = pointerViewportY - (viewportHeightSV.value - EDGE_SCROLL_ZONE_PX);
            const ratio = Math.min(1, distanceIntoZone / EDGE_SCROLL_ZONE_PX);
            const nextY = Math.min(
              maxOffset,
              scrollOffsetYSV.value + Math.max(2, ratio * EDGE_SCROLL_MAX_STEP),
            );
            scrollOffsetYSV.value = nextY;
            scrollTo(scrollRef, 0, nextY, false);
          }

          const dropContentX =
            dragStartXSV.value + dragCardWidthSV.value / 2 + event.translationX;
          const dropContentY = pointerViewportY + scrollOffsetYSV.value;
          const matchedKey = findDropTargetWorklet(
            dropContentX,
            dropContentY,
            groupOrderSV.value,
            groupRectsSV.value,
          );
          if (isTemplate && matchedKey !== POOL_GROUP_KEY) {
            hoveredGroupKeySV.value = null;
          } else {
            hoveredGroupKeySV.value = matchedKey;
          }
        })
        .onEnd((event) => {
          if (activeDragItemIdSV.value !== item.id) {
            return;
          }
          const dropContentX =
            dragStartXSV.value + dragCardWidthSV.value / 2 + event.translationX;
          const dropContentY =
            dragStartYSV.value +
            dragCardHeightSV.value / 2 +
            event.translationY +
            scrollOffsetYSV.value;
          const matchedKey = findDropTargetWorklet(
            dropContentX,
            dropContentY,
            groupOrderSV.value,
            groupRectsSV.value,
          );
          if (matchedKey !== null && (!isTemplate || matchedKey === POOL_GROUP_KEY)) {
            const targetTierId = matchedKey === POOL_GROUP_KEY ? null : matchedKey;
            const candidates = groupItemsSV.value[matchedKey] ?? [];
            const beforeItemId = findBeforeItemIdWorklet(
              dropContentX,
              dropContentY,
              item.id,
              candidates,
            );
            runOnJS(onDragEndMoveJs)(item.id, targetTierId, beforeItemId);
          }
        })
        .onFinalize(() => {
          if (activeDragItemIdSV.value === item.id) {
            activeDragItemIdSV.value = null;
            hoveredGroupKeySV.value = null;
            dragTranslationXSV.value = 0;
            dragTranslationYSV.value = 0;
          }
        }),
    [
      activeDragItemIdSV,
      canDrag,
      cardRectsSV,
      contentHeightSV,
      dragCardHeightSV,
      dragCardWidthSV,
      dragStartXSV,
      dragStartYSV,
      dragTranslationXSV,
      dragTranslationYSV,
      groupItemsSV,
      groupOrderSV,
      groupRectsSV,
      hoveredGroupKeySV,
      isTemplate,
      item.id,
      item.tierId,
      onDragEndMoveJs,
      onDragStartJs,
      scrollOffsetYSV,
      scrollRef,
      viewportHeightSV,
    ],
  );

  const cardAnimatedStyle = useAnimatedStyle(() => {
    const isBeingDragged = activeDragItemIdSV.value === item.id;
    return {
      opacity: isBeingDragged ? 0.3 : 1,
      transform: [
        {
          scale: isBeingDragged && !reduceMotion ? withSpring(0.94) : 1,
        },
      ],
    };
  }, [item.id, reduceMotion]);

  const handleLayout = (event: LayoutChangeEvent): void => {
    const { x, y, width, height } = event.nativeEvent.layout;
    onCardLayout(item.id, { x, y, width, height });
  };

  const handlePress = (): void => {
    if (!readOnly && onPressCardMenu !== undefined) {
      onPressCardMenu(item);
      return;
    }
    if (item.mediaId !== null && onPressCardDetail !== undefined) {
      onPressCardDetail(item.mediaId);
    }
  };

  const isPressable =
    (!readOnly && onPressCardMenu !== undefined) ||
    (item.mediaId !== null && onPressCardDetail !== undefined);

  return (
    <GestureDetector gesture={panGesture}>
      <Animated.View
        onLayout={handleLayout}
        style={[
          styles.posterTile,
          {
            width: tileWidth,
            height: tileHeight,
            backgroundColor: colors.surfaceOverlay,
            borderColor: highContrast ? colors.focus : colors.borderSubtle,
            borderWidth: highContrast ? 1.5 : 1,
          },
          cardAnimatedStyle,
        ]}
        testID={`tier-card-${item.id}`}
      >
        <Pressable
          onPress={handlePress}
          disabled={!isPressable}
          accessibilityRole="button"
          accessibilityLabel={
            !readOnly && onPressCardMenu !== undefined
              ? t('tierLists:a11y.cardActionsLabel', { title: meta.title })
              : meta.title
          }
          style={(state) => {
            const hovered = isPressable && isPressableHovered(state);
            return [
              styles.posterPressable,
              {
                opacity: state.pressed ? 0.8 : hovered ? 0.92 : 1,
              },
            ];
          }}
        >
          <TierPosterTileBody
            meta={meta}
            posterFailed={posterFailed}
            onPosterError={() => setPosterFailed(true)}
          />
        </Pressable>
      </Animated.View>
    </GestureDetector>
  );
}

interface TierRowBlockProps {
  readonly groupKey: string;
  readonly tier: TierRow | null;
  readonly items: readonly TierItem[];
  readonly hydratedCards: ReadonlyMap<string, HydratedTierCardMeta>;
  readonly readOnly: boolean;
  readonly isTemplate: boolean;
  readonly totalTiers: number;
  readonly reduceMotion: boolean;
  readonly activeDragItemIdSV: SharedValue<string | null>;
  readonly dragStartXSV: SharedValue<number>;
  readonly dragStartYSV: SharedValue<number>;
  readonly dragCardWidthSV: SharedValue<number>;
  readonly dragCardHeightSV: SharedValue<number>;
  readonly dragTranslationXSV: SharedValue<number>;
  readonly dragTranslationYSV: SharedValue<number>;
  readonly hoveredGroupKeySV: SharedValue<string | null>;
  readonly scrollOffsetYSV: SharedValue<number>;
  readonly viewportHeightSV: SharedValue<number>;
  readonly contentHeightSV: SharedValue<number>;
  readonly cardRectsSV: SharedValue<Readonly<Record<string, LayoutRect>>>;
  readonly groupRectsSV: SharedValue<Readonly<Record<string, LayoutRect>>>;
  readonly groupOrderSV: SharedValue<readonly string[]>;
  readonly groupItemsSV: SharedValue<Readonly<Record<string, readonly CardCenterEntry[]>>>;
  readonly scrollRef: ReturnType<typeof useAnimatedRef<Animated.ScrollView>>;
  readonly onGroupLayout: (groupKey: string, rect: LayoutRect) => void;
  readonly onGridLayout: (groupKey: string, rect: LayoutRect) => void;
  readonly onCardLayout: (groupKey: string, itemId: string, rect: LayoutRect) => void;
  readonly onDragStartJs: (itemId: string) => void;
  readonly onDragEndMoveJs: (
    itemId: string,
    targetTierId: string | null,
    beforeItemId: string | null,
  ) => void;
  readonly onTierDragEndJs?: (tierId: string, dropContentY: number) => void;
  readonly onPressCardDetail?: (mediaId: string) => void;
  readonly onPressCardMenu?: (item: TierItem) => void;
  readonly onPressTierEdit?: (tier: TierRow) => void;
}

function TierRowBlock({
  groupKey,
  tier,
  items,
  hydratedCards,
  readOnly,
  isTemplate,
  totalTiers,
  reduceMotion,
  activeDragItemIdSV,
  dragStartXSV,
  dragStartYSV,
  dragCardWidthSV,
  dragCardHeightSV,
  dragTranslationXSV,
  dragTranslationYSV,
  hoveredGroupKeySV,
  scrollOffsetYSV,
  viewportHeightSV,
  contentHeightSV,
  cardRectsSV,
  groupRectsSV,
  groupOrderSV,
  groupItemsSV,
  scrollRef,
  onGroupLayout,
  onGridLayout,
  onCardLayout,
  onDragStartJs,
  onDragEndMoveJs,
  onTierDragEndJs,
  onPressCardDetail,
  onPressCardMenu,
  onPressTierEdit,
}: TierRowBlockProps): ReactElement {
  const { t } = useTranslation(['tierLists', 'common']);
  const { theme, colors, typography, highContrast, textScaleMultiplier } = useTheme();

  const swatch = tier !== null ? theme.tierColors[tier.colorKey] : null;

  const dropHighlightStyle = useAnimatedStyle(() => {
    const highlighted =
      activeDragItemIdSV.value !== null && hoveredGroupKeySV.value === groupKey;
    return {
      borderColor: highlighted ? colors.accent : colors.borderSubtle,
      borderWidth: highlighted ? 2 : highContrast ? 2 : 1,
    };
  }, [colors.accent, colors.borderSubtle, groupKey, highContrast]);

  const tierHandleGesture = useMemo(() => {
    if (tier === null || readOnly || totalTiers <= 1 || onTierDragEndJs === undefined) {
      return Gesture.Pan().enabled(false);
    }
    return Gesture.Pan()
      .activateAfterLongPress(220)
      .onStart(() => {
        if (!reduceMotion) {
          runOnJS(triggerLightHaptic)();
        }
      })
      .onEnd((event) => {
        const rect = groupRectsSV.value[groupKey];
        if (rect === undefined) {
          return;
        }
        const dropContentY = rect.y + rect.height / 2 + event.translationY;
        runOnJS(onTierDragEndJs)(tier.id, dropContentY);
      });
  }, [groupKey, groupRectsSV, onTierDragEndJs, readOnly, reduceMotion, tier, totalTiers]);

  const renderCard = (item: TierItem, compact: boolean): ReactElement => {
    const fallbackMeta: HydratedTierCardMeta = {
      mediaId: item.mediaId,
      title: item.mediaId ?? t('common:states.unknown'),
      posterUrl: null,
      kind: 'movie',
      releaseYear: null,
      isManual: false,
      isTombstoned: item.mediaId === null,
      isMissing: true,
      noStoreImage: false,
    };
    const meta = hydratedCards.get(item.id) ?? fallbackMeta;

    return (
      <DraggableTierCard
        key={item.id}
        item={item}
        meta={meta}
        compact={compact}
        readOnly={readOnly}
        isTemplate={isTemplate}
        reduceMotion={reduceMotion}
        activeDragItemIdSV={activeDragItemIdSV}
        dragStartXSV={dragStartXSV}
        dragStartYSV={dragStartYSV}
        dragCardWidthSV={dragCardWidthSV}
        dragCardHeightSV={dragCardHeightSV}
        dragTranslationXSV={dragTranslationXSV}
        dragTranslationYSV={dragTranslationYSV}
        hoveredGroupKeySV={hoveredGroupKeySV}
        scrollOffsetYSV={scrollOffsetYSV}
        viewportHeightSV={viewportHeightSV}
        contentHeightSV={contentHeightSV}
        cardRectsSV={cardRectsSV}
        groupRectsSV={groupRectsSV}
        groupOrderSV={groupOrderSV}
        groupItemsSV={groupItemsSV}
        scrollRef={scrollRef}
        onCardLayout={(itemId, rect) => onCardLayout(groupKey, itemId, rect)}
        onDragStartJs={onDragStartJs}
        onDragEndMoveJs={onDragEndMoveJs}
        {...(onPressCardDetail !== undefined ? { onPressCardDetail } : {})}
        {...(onPressCardMenu !== undefined ? { onPressCardMenu } : {})}
      />
    );
  };

  if (tier === null) {
    const poolHintText =
      items.length === 0
        ? readOnly
          ? t('tierLists:detail.noUnranked')
          : t('tierLists:editor.unrankedEmpty')
        : isTemplate || readOnly
          ? t('tierLists:hub.counts.items', { count: items.length })
          : t('tierLists:editor.dragToTier');

    return (
      <View style={styles.poolSection}>
        <SectionHeader
          title={
            isTemplate
              ? t('tierLists:editor.starterPool')
              : t('tierLists:editor.unrankedPool')
          }
        />
        <Animated.View
          onLayout={(event) => {
            onGroupLayout(groupKey, event.nativeEvent.layout);
          }}
          style={[
            styles.poolBox,
            {
              backgroundColor: colors.surface,
            },
            dropHighlightStyle,
          ]}
          testID="tier-unranked-pool"
        >
          <View
            onLayout={(event) => {
              onGridLayout(groupKey, event.nativeEvent.layout);
            }}
            style={styles.poolGrid}
          >
            {items.map((item) => renderCard(item, true))}
            <Text
              style={{
                color: colors.muted,
                fontSize: typography.micro.fontSize,
                lineHeight: typography.micro.lineHeight,
              }}
            >
              {poolHintText}
            </Text>
          </View>
        </Animated.View>
      </View>
    );
  }

  const rankFontSize = Math.round(24 * Math.min(textScaleMultiplier, 1.15));

  return (
    <Animated.View
      onLayout={(event) => {
        onGroupLayout(groupKey, event.nativeEvent.layout);
      }}
      style={[
        styles.tierRow,
        {
          backgroundColor: colors.surfaceRaised,
          minHeight: isTemplate ? 51 : 67,
        },
        dropHighlightStyle,
      ]}
      testID={`tier-row-${tier.id}`}
    >
      <GestureDetector gesture={tierHandleGesture}>
        <View
          style={[
            styles.tierRankBlock,
            {
              backgroundColor: swatch?.background ?? colors.surfaceOverlay,
            },
          ]}
        >
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            style={{
              color: swatch?.text ?? colors.text,
              fontSize: rankFontSize,
              lineHeight: Math.round(rankFontSize * 1.1),
              fontWeight: '700',
            }}
          >
            {tier.label}
          </Text>
          <Text
            style={{
              color: swatch?.text ?? colors.muted,
              fontSize: 9,
              lineHeight: 11,
              fontWeight: '600',
              opacity: 0.9,
            }}
          >
            {items.length}
          </Text>
        </View>
      </GestureDetector>

      <View
        onLayout={(event) => {
          onGridLayout(groupKey, event.nativeEvent.layout);
        }}
        style={styles.tierInnerGrid}
      >
        {items.length === 0 ? (
          <Text
            style={{
              color: colors.muted,
              fontSize: typography.micro.fontSize,
              lineHeight: typography.micro.lineHeight,
              marginLeft: 4,
            }}
          >
            {readOnly ? t('tierLists:editor.noItemsYet') : t('tierLists:editor.dropHere')}
          </Text>
        ) : (
          items.map((item) => renderCard(item, false))
        )}
      </View>

      {!readOnly && onPressTierEdit !== undefined ? (
        <View style={styles.tierEditWrap}>
          <IconButton
            iconName="ellipsis-horizontal"
            variant="flat"
            size="sm"
            onPress={() => onPressTierEdit(tier)}
            accessibilityLabel={t('tierLists:a11y.tierActionsLabel', { label: tier.label })}
            testID={`tier-row-edit-${tier.id}`}
          />
        </View>
      ) : null}
    </Animated.View>
  );
}

export interface TierBoardCanvasProps {
  readonly document: TierBoardDocument;
  readonly scopeId: string;
  readonly localEditCounter: number;
  readonly readOnly?: boolean;
  readonly hydratedCards?: ReadonlyMap<string, HydratedTierCardMeta>;
  readonly onMoveItem?: (
    itemId: string,
    targetTierId: string | null,
    beforeItemId: string | null,
    dragStartEditCounter: number,
  ) => void;
  readonly onMoveTier?: (
    tierId: string,
    beforeTierId: string | null,
    dragStartEditCounter: number,
  ) => void;
  readonly onPressCardMenu?: (item: TierItem) => void;
  readonly onPressCardDetail?: (mediaId: string) => void;
  readonly onPressTierEdit?: (tier: TierRow) => void;
  readonly listHeader?: ReactElement | null;
  readonly listFooter?: ReactElement | null;
  readonly testID?: string;
}

export function TierBoardCanvas({
  document,
  scopeId,
  localEditCounter,
  readOnly = false,
  hydratedCards: hydratedCardsProp,
  onMoveItem,
  onMoveTier,
  onPressCardMenu,
  onPressCardDetail,
  onPressTierEdit,
  listHeader,
  listFooter,
  testID,
}: TierBoardCanvasProps): ReactElement {
  const { colors, spacing, highContrast, reduceMotion } = useTheme();
  const internalHydratedCards = useHydratedTierCards(document.items, scopeId);
  const hydratedCards = hydratedCardsProp ?? internalHydratedCards;

  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const activeDragItemIdSV = useSharedValue<string | null>(null);
  const dragStartXSV = useSharedValue(0);
  const dragStartYSV = useSharedValue(0);
  const dragCardWidthSV = useSharedValue(CARD_WIDTH);
  const dragCardHeightSV = useSharedValue(CARD_HEIGHT);
  const dragTranslationXSV = useSharedValue(0);
  const dragTranslationYSV = useSharedValue(0);
  const hoveredGroupKeySV = useSharedValue<string | null>(null);
  const scrollOffsetYSV = useSharedValue(0);
  const viewportHeightSV = useSharedValue(0);
  const contentHeightSV = useSharedValue(0);
  const cardRectsSV = useSharedValue<Readonly<Record<string, LayoutRect>>>({});
  const groupRectsSV = useSharedValue<Readonly<Record<string, LayoutRect>>>({});
  const groupOrderSV = useSharedValue<readonly string[]>([]);
  const groupItemsSV = useSharedValue<Readonly<Record<string, readonly CardCenterEntry[]>>>({});

  const [draggingItemId, setDraggingItemId] = useState<string | null>(null);

  const editCounterRef = useRef(localEditCounter);
  editCounterRef.current = localEditCounter;
  const dragStartCounterRef = useRef(localEditCounter);

  const groupRawRectsRef = useRef<Record<string, LayoutRect>>({});
  const gridOffsetRef = useRef<Record<string, LayoutRect>>({});
  const cardLocalRectsRef = useRef<
    Record<string, { readonly groupKey: string; readonly rect: LayoutRect }>
  >({});

  const sortedTiers = useMemo(
    () => [...document.tiers].sort((left, right) => left.position - right.position),
    [document.tiers],
  );

  const itemsByGroup = useMemo(() => {
    const map = new Map<string, TierItem[]>();
    for (const tier of sortedTiers) {
      map.set(tier.id, []);
    }
    map.set(POOL_GROUP_KEY, []);

    for (const item of document.items) {
      const key = item.tierId ?? POOL_GROUP_KEY;
      const bucket = map.get(key);
      if (bucket !== undefined) {
        bucket.push(item);
      }
    }
    for (const bucket of map.values()) {
      bucket.sort((left, right) => left.position - right.position);
    }
    return map;
  }, [document.items, sortedTiers]);

  const rebuildGeometryMaps = useCallback(() => {
    const nextGroupRects: Record<string, LayoutRect> = {};
    const nextCardRects: Record<string, LayoutRect> = {};
    const nextGroupItems: Record<string, CardCenterEntry[]> = {};

    for (const [groupKey, rect] of Object.entries(groupRawRectsRef.current)) {
      nextGroupRects[groupKey] = rect;
    }

    for (const [itemId, entry] of Object.entries(cardLocalRectsRef.current)) {
      const groupRect = groupRawRectsRef.current[entry.groupKey];
      const gridRect = gridOffsetRef.current[entry.groupKey];
      if (groupRect === undefined || gridRect === undefined) {
        continue;
      }
      const absX = groupRect.x + gridRect.x + entry.rect.x;
      const absY = groupRect.y + gridRect.y + entry.rect.y;
      nextCardRects[itemId] = {
        x: absX,
        y: absY,
        width: entry.rect.width,
        height: entry.rect.height,
      };
    }

    for (const [groupKey, groupItems] of itemsByGroup.entries()) {
      const centers: CardCenterEntry[] = [];
      for (const item of groupItems) {
        const abs = nextCardRects[item.id];
        if (abs !== undefined) {
          centers.push({
            itemId: item.id,
            cx: abs.x + abs.width / 2,
            cy: abs.y + abs.height / 2,
          });
        }
      }
      nextGroupItems[groupKey] = centers;
    }

    groupRectsSV.value = nextGroupRects;
    cardRectsSV.value = nextCardRects;
    groupItemsSV.value = nextGroupItems;
  }, [cardRectsSV, groupItemsSV, groupRectsSV, itemsByGroup]);

  useEffect(() => {
    const order = [...sortedTiers.map((tier) => tier.id), POOL_GROUP_KEY];
    groupOrderSV.value = order;
    rebuildGeometryMaps();
  }, [groupOrderSV, rebuildGeometryMaps, sortedTiers]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState !== 'active') {
        activeDragItemIdSV.value = null;
        hoveredGroupKeySV.value = null;
        dragTranslationXSV.value = 0;
        dragTranslationYSV.value = 0;
        setDraggingItemId(null);
      }
    });
    return () => {
      subscription.remove();
    };
  }, [activeDragItemIdSV, dragTranslationXSV, dragTranslationYSV, hoveredGroupKeySV]);

  const handleGroupLayout = useCallback(
    (groupKey: string, rect: LayoutRect) => {
      groupRawRectsRef.current[groupKey] = rect;
      rebuildGeometryMaps();
    },
    [rebuildGeometryMaps],
  );

  const handleGridLayout = useCallback(
    (groupKey: string, rect: LayoutRect) => {
      gridOffsetRef.current[groupKey] = rect;
      rebuildGeometryMaps();
    },
    [rebuildGeometryMaps],
  );

  const handleCardLayout = useCallback(
    (groupKey: string, itemId: string, rect: LayoutRect) => {
      cardLocalRectsRef.current[itemId] = { groupKey, rect };
      rebuildGeometryMaps();
    },
    [rebuildGeometryMaps],
  );

  const handleDragStartJs = useCallback(
    (itemId: string) => {
      dragStartCounterRef.current = editCounterRef.current;
      setDraggingItemId(itemId);
      if (!reduceMotion) {
        triggerLightHaptic();
      }
    },
    [reduceMotion],
  );

  const handleDragEndMoveJs = useCallback(
    (itemId: string, targetTierId: string | null, beforeItemId: string | null) => {
      setDraggingItemId(null);
      if (onMoveItem === undefined) {
        return;
      }
      const item = document.items.find((entry) => entry.id === itemId);
      if (item === undefined) {
        return;
      }
      const groupItems = itemsByGroup.get(targetTierId ?? POOL_GROUP_KEY) ?? [];
      const currentIndex = groupItems.findIndex((entry) => entry.id === itemId);
      const currentNextId =
        currentIndex >= 0 ? (groupItems[currentIndex + 1]?.id ?? null) : undefined;
      if (item.tierId === targetTierId && currentNextId === beforeItemId) {
        return;
      }
      onMoveItem(itemId, targetTierId, beforeItemId, dragStartCounterRef.current);
    },
    [document.items, itemsByGroup, onMoveItem],
  );

  const handleTierDragEndJs = useCallback(
    (tierId: string, dropContentY: number) => {
      if (onMoveTier === undefined) {
        return;
      }
      const otherTiers = sortedTiers.filter((tier) => tier.id !== tierId);
      let beforeTierId: string | null = null;
      for (const candidate of otherTiers) {
        const rect = groupRawRectsRef.current[candidate.id];
        if (rect !== undefined && dropContentY < rect.y + rect.height / 2) {
          beforeTierId = candidate.id;
          break;
        }
      }
      const currentIndex = sortedTiers.findIndex((tier) => tier.id === tierId);
      const currentNextId =
        currentIndex >= 0 ? (sortedTiers[currentIndex + 1]?.id ?? null) : undefined;
      if (currentNextId === beforeTierId) {
        return;
      }
      onMoveTier(tierId, beforeTierId, editCounterRef.current);
    },
    [onMoveTier, sortedTiers],
  );

  const scrollHandler = useAnimatedScrollHandler({
    onScroll: (event) => {
      scrollOffsetYSV.value = event.contentOffset.y;
    },
  });

  const floatingOverlayStyle = useAnimatedStyle(() => {
    const active = activeDragItemIdSV.value !== null;
    return {
      opacity: active ? 1 : 0,
      transform: [
        { translateX: dragStartXSV.value + dragTranslationXSV.value },
        { translateY: dragStartYSV.value + dragTranslationYSV.value },
        { scale: active && !reduceMotion ? 1.06 : 1 },
      ],
    };
  }, [reduceMotion]);

  const draggingMeta = draggingItemId !== null ? hydratedCards.get(draggingItemId) : undefined;
  const isTemplate = document.kind === 'template';

  return (
    <View
      style={styles.root}
      testID={testID}
      onLayout={(event) => {
        viewportHeightSV.value = event.nativeEvent.layout.height;
      }}
    >
      <Animated.ScrollView
        ref={scrollRef}
        onScroll={scrollHandler}
        scrollEventThrottle={16}
        onContentSizeChange={(_width, height) => {
          contentHeightSV.value = height;
        }}
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingTop: 8,
          paddingBottom: spacing.xxl,
        }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {listHeader ?? null}

        <View style={styles.tierStack}>
          {sortedTiers.map((tier) => {
            const tierItems = itemsByGroup.get(tier.id) ?? [];
            return (
              <TierRowBlock
                key={tier.id}
                groupKey={tier.id}
                tier={tier}
                items={tierItems}
                hydratedCards={hydratedCards}
                readOnly={readOnly}
                isTemplate={isTemplate}
                totalTiers={sortedTiers.length}
                reduceMotion={reduceMotion}
                activeDragItemIdSV={activeDragItemIdSV}
                dragStartXSV={dragStartXSV}
                dragStartYSV={dragStartYSV}
                dragCardWidthSV={dragCardWidthSV}
                dragCardHeightSV={dragCardHeightSV}
                dragTranslationXSV={dragTranslationXSV}
                dragTranslationYSV={dragTranslationYSV}
                hoveredGroupKeySV={hoveredGroupKeySV}
                scrollOffsetYSV={scrollOffsetYSV}
                viewportHeightSV={viewportHeightSV}
                contentHeightSV={contentHeightSV}
                cardRectsSV={cardRectsSV}
                groupRectsSV={groupRectsSV}
                groupOrderSV={groupOrderSV}
                groupItemsSV={groupItemsSV}
                scrollRef={scrollRef}
                onGroupLayout={handleGroupLayout}
                onGridLayout={handleGridLayout}
                onCardLayout={handleCardLayout}
                onDragStartJs={handleDragStartJs}
                onDragEndMoveJs={handleDragEndMoveJs}
                onTierDragEndJs={handleTierDragEndJs}
                {...(onPressCardDetail !== undefined ? { onPressCardDetail } : {})}
                {...(onPressCardMenu !== undefined ? { onPressCardMenu } : {})}
                {...(onPressTierEdit !== undefined ? { onPressTierEdit } : {})}
              />
            );
          })}
        </View>

        <TierRowBlock
          groupKey={POOL_GROUP_KEY}
          tier={null}
          items={itemsByGroup.get(POOL_GROUP_KEY) ?? []}
          hydratedCards={hydratedCards}
          readOnly={readOnly}
          isTemplate={isTemplate}
          totalTiers={sortedTiers.length}
          reduceMotion={reduceMotion}
          activeDragItemIdSV={activeDragItemIdSV}
          dragStartXSV={dragStartXSV}
          dragStartYSV={dragStartYSV}
          dragCardWidthSV={dragCardWidthSV}
          dragCardHeightSV={dragCardHeightSV}
          dragTranslationXSV={dragTranslationXSV}
          dragTranslationYSV={dragTranslationYSV}
          hoveredGroupKeySV={hoveredGroupKeySV}
          scrollOffsetYSV={scrollOffsetYSV}
          viewportHeightSV={viewportHeightSV}
          contentHeightSV={contentHeightSV}
          cardRectsSV={cardRectsSV}
          groupRectsSV={groupRectsSV}
          groupOrderSV={groupOrderSV}
          groupItemsSV={groupItemsSV}
          scrollRef={scrollRef}
          onGroupLayout={handleGroupLayout}
          onGridLayout={handleGridLayout}
          onCardLayout={handleCardLayout}
          onDragStartJs={handleDragStartJs}
          onDragEndMoveJs={handleDragEndMoveJs}
          {...(onPressCardDetail !== undefined ? { onPressCardDetail } : {})}
          {...(onPressCardMenu !== undefined ? { onPressCardMenu } : {})}
        />

        {listFooter ?? null}
      </Animated.ScrollView>

      <Animated.View
        pointerEvents="none"
        style={[
          styles.floatingCard,
          {
            backgroundColor: colors.surfaceOverlay,
            borderColor: colors.accent,
            borderWidth: highContrast ? 2 : 1.5,
          },
          floatingOverlayStyle,
        ]}
      >
        {draggingMeta !== undefined ? (
          <TierPosterTileBody
            meta={draggingMeta}
            posterFailed={false}
            onPosterError={() => undefined}
          />
        ) : null}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    position: 'relative',
  },
  tierStack: {
    gap: 5,
  },
  tierRow: {
    width: '100%',
    borderRadius: 11,
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
  },
  tierRankBlock: {
    width: 43,
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
    paddingHorizontal: 2,
  },
  tierInnerGrid: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 5,
    padding: 5,
  },
  tierEditWrap: {
    paddingRight: 4,
    justifyContent: 'center',
    alignItems: 'center',
  },
  poolSection: {
    marginTop: 20,
    gap: 11,
  },
  poolBox: {
    width: '100%',
    borderRadius: 11,
    borderStyle: 'dashed',
    padding: 10,
    minHeight: 68,
    flexDirection: 'row',
    alignItems: 'center',
  },
  poolGrid: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 7,
  },
  posterTile: {
    borderRadius: 5,
    overflow: 'hidden',
  },
  posterPressable: {
    width: '100%',
    height: '100%',
  },
  fallbackTile: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  floatingCard: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: CARD_WIDTH,
    height: CARD_HEIGHT,
    borderRadius: 5,
    overflow: 'hidden',
    zIndex: 40,
    elevation: 8,
  },
});
