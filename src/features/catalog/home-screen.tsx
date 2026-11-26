import { useCallback, type ReactElement } from 'react';
import {
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  View,
  type ListRenderItemInfo,
} from 'react-native';
import { useTranslation } from 'react-i18next';

import { HeadBar } from '@/components/head-bar';
import { MediaCard } from '@/components/media-card';
import { MediaCarousel, type MediaCarouselItem } from '@/components/media-carousel';
import { Badge, Button, EmptyState, ErrorBanner, Skeleton } from '@/components/ui';
import { useLibrary } from '@/features/library';
import { useLanguagePreferencesStore } from '@/i18n';
import { useTheme } from '@/theme';
import type {
  CatalogMediaItem,
  DiscoverSort,
  PrimaryMediaKind,
  UnitProgressRecord,
  UserMediaEntry,
} from '@/types';
import { resolveAppErrorTranslation, useCatalogRepository } from './catalog-context';
import { deduplicateCatalogItems, resolveMediaOverview, resolveMediaTitle } from './normalizer';
import type { CatalogRepository, HomeShelf } from './repository';
import { useHomeShelves } from './use-home-shelves';

export interface HomeDiscoverNavigationParams {
  readonly category?: PrimaryMediaKind | 'all' | undefined;
  readonly sort?: DiscoverSort | undefined;
}

export interface HomeScreenProps {
  readonly scopeId: string;
  readonly onOpenMedia: (mediaId: string) => void;
  readonly onOpenDiscover: (params: HomeDiscoverNavigationParams) => void;
  readonly onOpenSearch: () => void;
  readonly repository?: CatalogRepository | undefined;
}

const SHELF_CARD_WIDTH = 148;
const SKELETON_CARD_KEYS: readonly string[] = ['sk-1', 'sk-2', 'sk-3'];
const SKELETON_SHELF_KEYS: readonly string[] = ['shelf-sk-1', 'shelf-sk-2'];

function formatEntryProgressLabel(
  entry: UserMediaEntry,
  unitProgress: readonly UnitProgressRecord[],
  t: ReturnType<typeof useTranslation<['common', 'catalog', 'library', 'errors']>>['t'],
): string {
  const activeRunCompletedCount = new Set(
    unitProgress
      .filter(
        (record) =>
          record.mediaId === entry.mediaId &&
          record.runId === entry.activeRunId &&
          record.undoneAt === null,
      )
      .map((record) => record.unitId),
  ).size;

  if (entry.trackingFormat === 'movie') {
    return activeRunCompletedCount > 0
      ? t('library:progress.movieWatched', { count: entry.runCount })
      : t('library:progress.movieUnwatched');
  }

  if (entry.trackingFormat === 'chapter') {
    if (entry.chapterProgress.mode === 'label') {
      return t('library:progress.chapterLabel', { label: entry.chapterProgress.lastLabel });
    }
    const completedChapters =
      entry.chapterProgress.mode === 'counter'
        ? entry.chapterProgress.chapterCount
        : entry.chapterProgress.completedUnitIds.length;
    if (entry.snapshotTotalUnits !== null) {
      return t('library:progress.unitOfTotal', {
        completed: completedChapters,
        total: entry.snapshotTotalUnits,
      });
    }
    return t('library:progress.unitUnknownTotal', { completed: completedChapters });
  }

  if (entry.snapshotTotalUnits !== null) {
    return t('library:progress.unitOfTotal', {
      completed: activeRunCompletedCount,
      total: entry.snapshotTotalUnits,
    });
  }
  return t('library:progress.unitUnknownTotal', { completed: activeRunCompletedCount });
}

function resolveShelfTitle(
  shelf: HomeShelf,
  t: ReturnType<typeof useTranslation<['common', 'catalog', 'library', 'errors']>>['t'],
): string {
  if (shelf.id === 'trending') {
    return t('catalog:home.trending');
  }
  if (shelf.id === 'popular') {
    return t('catalog:home.popular');
  }
  if (shelf.category !== null) {
    const categoryLabel = t(`common:mediaKinds.${shelf.category}`);
    return t('catalog:home.categoryShelf', { category: categoryLabel });
  }
  return t('catalog:home.popular');
}

export function HomeScreen({
  scopeId,
  onOpenMedia,
  onOpenDiscover,
  onOpenSearch,
  repository: repositoryProp,
}: HomeScreenProps): ReactElement {
  const { t } = useTranslation(['common', 'catalog', 'library', 'errors']);
  const { colors, radii, spacing, typography, highContrast } = useTheme();
  const contentLanguage = useLanguagePreferencesStore((state) => state.contentLanguage);
  const discoveryRegion = useLanguagePreferencesStore((state) => state.discoveryRegion);
  const uiLanguage = useLanguagePreferencesStore((state) => state.uiLanguage);

  const contextRepository = useCatalogRepository();
  const repository = repositoryProp ?? contextRepository;

  const {
    featured,
    shelves,
    partial,
    failedShelfIds,
    freshness,
    isLoading,
    isFetching,
    isError,
    appError,
    refetch,
  } = useHomeShelves({
    repository,
    contentLanguage,
    region: discoveryRegion,
  });

  const library = useLibrary(scopeId, { status: 'inProgress' });

  const isPrototypeActive =
    repository.mode === 'prototype' ||
    freshness?.source === 'prototype' ||
    featured.some((item) => item.isPrototype) ||
    shelves.some((shelf) => shelf.items.some((item) => item.isPrototype));

  const carouselItems: readonly MediaCarouselItem[] = deduplicateCatalogItems(featured).map(
    (item) => ({
      id: item.id,
      title: resolveMediaTitle(item.titles, contentLanguage),
      subtitle: resolveMediaOverview(item.overview, contentLanguage, uiLanguage),
      kind: item.kind,
      imageUrl: item.backdropUrl ?? item.posterUrl,
      isPrototype: item.isPrototype,
      sourceRating: item.sourceRating,
    }),
  );

  const handleRefresh = useCallback(() => {
    void Promise.all([refetch(), library.refresh()]);
  }, [library, refetch]);

  const handleSelectCarousel = useCallback(
    (item: MediaCarouselItem) => {
      onOpenMedia(item.id);
    },
    [onOpenMedia],
  );

  const renderContinueCard = useCallback(
    ({ item }: ListRenderItemInfo<UserMediaEntry>) => {
      const progressText = formatEntryProgressLabel(item, library.unitProgress, t);
      return (
        <MediaCard
          id={item.mediaId}
          title={item.snapshotTitle}
          kind={item.mediaKind}
          posterUrl={item.snapshotPosterUrl}
          isManual={item.isManual}
          progressText={progressText}
          statusLabel={t(`library:statuses.${item.status}`)}
          width={SHELF_CARD_WIDTH}
          onPress={() => onOpenMedia(item.mediaId)}
        />
      );
    },
    [library.unitProgress, onOpenMedia, t],
  );

  const renderShelfCard = useCallback(
    ({ item }: ListRenderItemInfo<CatalogMediaItem>) => {
      const title = resolveMediaTitle(item.titles, contentLanguage);
      return (
        <MediaCard
          id={item.id}
          title={title}
          kind={item.kind}
          posterUrl={item.posterUrl}
          releaseYear={item.releaseYear}
          isPrototype={item.isPrototype}
          isManual={item.isManual}
          sourceRating={item.sourceRating}
          width={SHELF_CARD_WIDTH}
          onPress={() => onOpenMedia(item.id)}
        />
      );
    },
    [contentLanguage, onOpenMedia],
  );

  const renderShelf = useCallback(
    ({ item: shelf }: ListRenderItemInfo<HomeShelf>) => {
      const uniqueItems = deduplicateCatalogItems(shelf.items);
      if (uniqueItems.length === 0) {
        return null;
      }
      const shelfTitle = resolveShelfTitle(shelf, t);
      const discoverCategory: PrimaryMediaKind | 'all' = shelf.category ?? 'all';

      return (
        <View style={{ gap: spacing.sm }}>
          <View style={[styles.shelfHeader, { paddingHorizontal: spacing.md }]}>
            <Text
              accessibilityRole="header"
              style={{
                color: colors.text,
                fontSize: typography.subtitle.fontSize,
                lineHeight: typography.subtitle.lineHeight,
                fontWeight: typography.subtitle.fontWeight,
                flex: 1,
              }}
              numberOfLines={1}
            >
              {shelfTitle}
            </Text>
            <Button
              label={t('common:actions.seeAll')}
              variant="ghost"
              size="sm"
              onPress={() =>
                onOpenDiscover({
                  category: discoverCategory,
                  sort: shelf.sort,
                })
              }
            />
          </View>
          <FlatList
            data={uniqueItems}
            keyExtractor={(media) => media.id}
            renderItem={renderShelfCard}
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{
              paddingHorizontal: spacing.md,
              gap: spacing.sm,
            }}
          />
        </View>
      );
    },
    [
      colors.text,
      onOpenDiscover,
      renderShelfCard,
      spacing.md,
      spacing.sm,
      t,
      typography.subtitle.fontSize,
      typography.subtitle.fontWeight,
      typography.subtitle.lineHeight,
    ],
  );

  const resolvedErrorMessage =
    appError !== null
      ? (() => {
          const descriptor = resolveAppErrorTranslation(appError);
          if (descriptor.key === 'rateLimitedWithRetry' && descriptor.seconds !== undefined) {
            return t('errors:rateLimitedWithRetry', { seconds: descriptor.seconds });
          }
          return t(`errors:${descriptor.key}`);
        })()
      : null;

  const listHeader = (
    <View style={{ gap: spacing.lg, paddingTop: spacing.md }}>
      {isPrototypeActive ? (
        <View
          style={[
            styles.prototypeBanner,
            {
              marginHorizontal: spacing.md,
              padding: spacing.sm,
              borderRadius: radii.md,
              backgroundColor: colors.surfaceRaised,
              borderColor: colors.border,
              borderWidth: highContrast ? 2 : 1,
              gap: spacing.xs,
            },
          ]}
        >
          <Badge label={t('common:badges.prototype')} tone="accent" />
          <Text
            style={{
              color: colors.muted,
              fontSize: typography.caption.fontSize,
              lineHeight: typography.caption.lineHeight,
              flex: 1,
            }}
          >
            {t('catalog:home.prototypeBanner')}
          </Text>
        </View>
      ) : null}

      {partial && failedShelfIds.length > 0 ? (
        <View style={{ paddingHorizontal: spacing.md }}>
          <ErrorBanner
            tone="warning"
            message={t('common:states.partialNotice')}
            onRetry={() => void refetch()}
          />
        </View>
      ) : null}

      {isLoading && carouselItems.length === 0 ? (
        <View style={{ paddingHorizontal: spacing.md, gap: spacing.sm }}>
          <Skeleton width="40%" height={22} />
          <Skeleton width="100%" height={200} radius={radii.xl} />
        </View>
      ) : carouselItems.length > 0 ? (
        <View style={{ gap: spacing.sm }}>
          <Text
            accessibilityRole="header"
            style={{
              color: colors.text,
              fontSize: typography.subtitle.fontSize,
              lineHeight: typography.subtitle.lineHeight,
              fontWeight: typography.subtitle.fontWeight,
              paddingHorizontal: spacing.md,
            }}
          >
            {t('catalog:home.featuredTitle')}
          </Text>
          <MediaCarousel items={carouselItems} onSelectItem={handleSelectCarousel} />
        </View>
      ) : null}

      {library.entries.length > 0 ? (
        <View style={{ gap: spacing.sm }}>
          <Text
            accessibilityRole="header"
            style={{
              color: colors.text,
              fontSize: typography.subtitle.fontSize,
              lineHeight: typography.subtitle.lineHeight,
              fontWeight: typography.subtitle.fontWeight,
              paddingHorizontal: spacing.md,
            }}
          >
            {t('catalog:home.continueTracking')}
          </Text>
          <FlatList
            data={library.entries}
            keyExtractor={(entry) => entry.id}
            renderItem={renderContinueCard}
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{
              paddingHorizontal: spacing.md,
              gap: spacing.sm,
            }}
          />
        </View>
      ) : null}

      {isError && shelves.length === 0 && resolvedErrorMessage !== null ? (
        <View style={{ paddingHorizontal: spacing.md }}>
          <ErrorBanner
            tone="danger"
            message={resolvedErrorMessage}
            onRetry={() => void refetch()}
          />
        </View>
      ) : null}

      {isLoading && shelves.length === 0 ? (
        <View style={{ gap: spacing.lg, paddingHorizontal: spacing.md }}>
          {SKELETON_SHELF_KEYS.map((shelfKey) => (
            <View key={shelfKey} style={{ gap: spacing.sm }}>
              <Skeleton width="45%" height={20} />
              <View style={[styles.skeletonRow, { gap: spacing.sm }]}>
                {SKELETON_CARD_KEYS.map((cardKey) => (
                  <Skeleton
                    key={cardKey}
                    width={SHELF_CARD_WIDTH}
                    height={230}
                    radius={radii.lg}
                  />
                ))}
              </View>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );

  const listEmpty =
    !isLoading && !isError && carouselItems.length === 0 && shelves.length === 0 ? (
      <View style={{ paddingHorizontal: spacing.md, paddingTop: spacing.lg }}>
        <EmptyState
          title={t('common:states.empty')}
          primaryAction={{
            label: t('common:actions.retry'),
            onPress: () => void refetch(),
          }}
        />
      </View>
    ) : null;

  return (
    <View style={[styles.root, { backgroundColor: colors.surface }]}>
      <HeadBar
        title={t('common:appName')}
        showSearchAction
        onSearchPress={onOpenSearch}
      />
      <FlatList
        data={shelves}
        keyExtractor={(shelf) => shelf.id}
        renderItem={renderShelf}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={listEmpty}
        contentContainerStyle={{
          gap: spacing.lg,
          paddingBottom: spacing.xxl,
        }}
        refreshControl={
          <RefreshControl
            refreshing={!isLoading && isFetching}
            onRefresh={handleRefresh}
            tintColor={colors.accent}
          />
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  prototypeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  shelfHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  skeletonRow: {
    flexDirection: 'row',
  },
});
