import Ionicons from '@expo/vector-icons/Ionicons';
import { useCallback, useEffect, useState, type ReactElement } from 'react';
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
import {
  Button,
  Chip,
  ChipRow,
  EmptyState,
  ErrorBanner,
  SegmentedControl,
  Sheet,
  Skeleton,
  useResponsiveLayout,
  type SegmentedControlOption,
} from '@/components/ui';
import {
  PROTOTYPE_GENRES,
  resolveAppErrorTranslation,
  resolveMediaTitle,
  useCatalogRepository,
  type CatalogRepository,
} from '@/features/catalog';
import { useLanguagePreferencesStore } from '@/i18n';
import { useTheme } from '@/theme';
import type { CatalogMediaItem, DiscoverSort } from '@/types';
import {
  clearDiscoverFilters,
  getAvailableSortsForCategory,
  updateDiscoverFilters,
  type ActiveDiscoverFilter,
  type DiscoverCategoryFilter,
  type DiscoverFilters,
} from './types';
import { useDiscoverCatalog } from './use-discover-catalog';

export interface DiscoverScreenProps {
  readonly initialCategory?: DiscoverCategoryFilter | undefined;
  readonly initialSort?: DiscoverSort | undefined;
  readonly onOpenMedia: (mediaId: string) => void;
  readonly onOpenSearch: () => void;
  readonly repository?: CatalogRepository | undefined;
}

const YEAR_OPTIONS: readonly string[] = [
  'all',
  '2025',
  '2024',
  '2023',
  '2022',
  '2021',
  '2020',
];

const ANIME_MANGA_GENRES: readonly string[] = [
  'Action',
  'Adventure',
  'Comedy',
  'Drama',
  'Fantasy',
  'Horror',
  'Martial Arts',
  'Mystery',
  'Romance',
  'Sci-Fi',
  'Slice of Life',
  'Supernatural',
  'Thriller',
];

const DISCOVER_GENRES: readonly string[] = Array.from(
  new Set([...PROTOTYPE_GENRES, ...ANIME_MANGA_GENRES]),
).sort((left, right) => left.localeCompare(right));

const SKELETON_GRID_KEYS: readonly string[] = ['d-sk-1', 'd-sk-2', 'd-sk-3', 'd-sk-4'];
export function DiscoverScreen({
  initialCategory,
  initialSort,
  onOpenMedia,
  onOpenSearch,
  repository: repositoryProp,
}: DiscoverScreenProps): ReactElement {
  const { t } = useTranslation(['common', 'catalog', 'errors']);
  const { colors, radii, spacing, typography, textScaleMultiplier } = useTheme();
  const layout = useResponsiveLayout(textScaleMultiplier);
  const contentLanguage = useLanguagePreferencesStore((state) => state.contentLanguage);
  const discoveryRegion = useLanguagePreferencesStore((state) => state.discoveryRegion);

  const contextRepository = useCatalogRepository();
  const repository = repositoryProp ?? contextRepository;
  const [capabilities, setCapabilities] = useState(() => repository.getProviderCapabilities());

  useEffect(() => {
    setCapabilities(repository.getProviderCapabilities());
    const unsubscribe = repository.subscribeProviderCapabilities?.(() => {
      setCapabilities(repository.getProviderCapabilities());
    });
    void repository.refreshProviderCapabilities?.();
    return unsubscribe;
  }, [repository]);

  const [filterSheetVisible, setFilterSheetVisible] = useState(false);

  const discover = useDiscoverCatalog({
    repository,
    contentLanguage,
    region: discoveryRegion,
    initialFilters: {
      ...(initialCategory !== undefined ? { category: initialCategory } : {}),
      ...(initialSort !== undefined ? { sort: initialSort } : {}),
    },
    pageSize: 20,
  });

  const [draftFilters, setDraftFilters] = useState<DiscoverFilters>(discover.filters);

  const { applyFilters } = discover;

  useEffect(() => {
    if (initialCategory === undefined && initialSort === undefined) {
      return;
    }
    applyFilters({
      ...(initialCategory !== undefined ? { category: initialCategory } : {}),
      ...(initialSort !== undefined ? { sort: initialSort } : {}),
    });
  }, [applyFilters, initialCategory, initialSort]);

  const openFilterSheet = useCallback(() => {
    setDraftFilters(discover.filters);
    setFilterSheetVisible(true);
  }, [discover.filters]);

  const handleClearFiltersInSheet = useCallback(() => {
    setDraftFilters(clearDiscoverFilters(capabilities));
    discover.clearAll();
  }, [capabilities, discover]);

  const handleApplyFiltersFromSheet = useCallback(() => {
    discover.applyFilters({
      category: draftFilters.category,
      genre: draftFilters.genre,
      year: draftFilters.year,
      sort: draftFilters.sort,
    });
    setFilterSheetVisible(false);
  }, [discover, draftFilters]);

  const { gridColumns, gridCardWidth: cardWidth } = layout;

  const categoryOptions: readonly {
    readonly value: DiscoverCategoryFilter;
    readonly label: string;
  }[] = [
    { value: 'all', label: t('common:mediaKinds.all') },
    ...discover.enabledCategories.map((category) => ({
      value: category,
      label: t(`common:mediaKinds.${category}`),
    })),
  ];

  const draftAvailableSorts = getAvailableSortsForCategory(draftFilters.category, capabilities);
  const sortOptions: readonly SegmentedControlOption<DiscoverSort>[] = (
    draftAvailableSorts.length > 0 ? draftAvailableSorts : discover.availableSorts
  ).map((sort) => ({
    value: sort,
    label: t(`catalog:discover.sort.${sort}`),
  }));

  const formatActiveFilterLabel = useCallback(
    (filter: ActiveDiscoverFilter): string => {
      switch (filter.kind) {
        case 'category':
          return t(`common:mediaKinds.${filter.value}`);
        case 'genre':
          return filter.value;
        case 'year':
          return String(filter.value);
      }
    },
    [t],
  );

  const renderGridItem = useCallback(
    ({ item }: ListRenderItemInfo<CatalogMediaItem>) => {
      const title = resolveMediaTitle(item.titles, contentLanguage, {
        kind: item.kind,
        aliases: item.aliases,
      });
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
          layout="vertical"
          gridMode
          showRatingBadge
          style={{ width: cardWidth }}
          onPress={() => onOpenMedia(item.id)}
        />
      );
    },
    [cardWidth, contentLanguage, onOpenMedia],
  );

  const errorMessage =
    discover.appError !== null
      ? (() => {
          const descriptor = resolveAppErrorTranslation(discover.appError);
          if (descriptor.key === 'rateLimitedWithRetry' && descriptor.seconds !== undefined) {
            return t('errors:rateLimitedWithRetry', { seconds: descriptor.seconds });
          }
          return t(`errors:${descriptor.key}`);
        })()
      : null;

  const toolbarHeading =
    discover.filters.sort === 'popular'
      ? t('catalog:discover.popularWorks')
      : t(`catalog:discover.sort.${discover.filters.sort}`);

  const listHeader = (
    <View style={styles.listHeader}>
      <View style={styles.leadBlock}>
        <Text
          accessibilityRole="header"
          style={{
            color: colors.text,
            fontSize: typography.headline.fontSize,
            lineHeight: typography.headline.lineHeight,
            fontWeight: typography.headline.fontWeight,
            letterSpacing: -1.5,
          }}
        >
          {t('catalog:discover.title')}
        </Text>
        <Text
          style={{
            color: colors.muted,
            fontSize: typography.body.fontSize,
            lineHeight: typography.body.lineHeight,
          }}
        >
          {t('catalog:discover.subtitle')}
        </Text>
      </View>

      <ChipRow accessibilityLabel={t('catalog:discover.categoryLabel')}>
        {categoryOptions.map((option) => (
          <Chip
            key={option.value}
            label={option.label}
            selected={discover.filters.category === option.value}
            onPress={() => discover.setCategory(option.value)}
          />
        ))}
      </ChipRow>

      <View style={[styles.toolbarRow, layout.windowWidth < 430 || textScaleMultiplier > 1 ? styles.stackedToolbar : undefined]}>
        <Text
          style={{
            flex: 1,
            color: colors.text,
            fontSize: typography.sectionTitle.fontSize,
            lineHeight: typography.sectionTitle.lineHeight,
            fontWeight: typography.sectionTitle.fontWeight,
            letterSpacing: -0.5,
          }}
        >
          {toolbarHeading}
        </Text>
        <View style={styles.toolbarChips}>
          <Chip
            label={t('catalog:discover.filters')}
            iconName="options-outline"
            selected={discover.hasActiveFilters}
            {...(discover.activeFilters.length > 0
              ? { badgeCount: discover.activeFilters.length }
              : {})}
            onPress={openFilterSheet}
          />
          <Chip
            label={t(`catalog:discover.sort.${discover.filters.sort}`)}
            iconName="swap-vertical-outline"
            selected
            onPress={openFilterSheet}
          />
        </View>
      </View>

      {discover.hasActiveFilters ? (
        <View style={styles.activeFilterRow}>
          {discover.activeFilters.map((filter) => {
            const label = formatActiveFilterLabel(filter);
            return (
              <Chip
                key={`${filter.kind}:${String(filter.value)}`}
                label={label}
                iconName="close"
                selected
                onPress={() => discover.removeFilter(filter.kind)}
                accessibilityLabel={`${t('common:actions.remove')}: ${label}`}
              />
            );
          })}
          <Button
            label={t('common:actions.clearAll')}
            variant="ghost"
            size="sm"
            onPress={discover.clearAll}
          />
        </View>
      ) : null}

      {discover.partial ? (
        <ErrorBanner
          tone="warning"
          message={t('common:states.partialNotice')}
          onRetry={() => void discover.refetch()}
        />
      ) : null}

      {discover.isError && errorMessage !== null ? (
        <ErrorBanner
          tone="danger"
          message={errorMessage}
          onRetry={() => void discover.refetch()}
        />
      ) : null}
    </View>
  );

  const listEmpty = discover.isLoading ? (
    <View style={[styles.skeletonGrid, { gap: layout.gridGap }]}>
      {SKELETON_GRID_KEYS.map((key) => (
        <Skeleton key={key} width={cardWidth} height={cardWidth * 1.15 + typography.body.lineHeight * 3} radius={radii.md} />
      ))}
    </View>
  ) : !discover.isError ? (
    <EmptyState
      title={t('catalog:discover.emptyTitle')}
      description={t('catalog:discover.emptyDescription')}
      primaryAction={
        discover.hasActiveFilters
          ? {
              label: t('common:actions.clearAll'),
              onPress: discover.clearAll,
            }
          : {
              label: t('common:actions.retry'),
              onPress: () => void discover.refetch(),
            }
      }
    />
  ) : null;

  const listFooter = discover.hasNextPage ? (
    <View style={{ paddingVertical: spacing.md }}>
      <Button
        label={t('catalog:discover.loadMore')}
        variant="outline"
        fullWidth
        loading={discover.isFetchingNextPage}
        onPress={() => void discover.fetchNextPage()}
      />
    </View>
  ) : null;

  return (
    <View style={[styles.root, { backgroundColor: colors.surface }]}>
      <HeadBar
        title={t('catalog:discover.title')}
        showWordmark
        showSearchAction
        onSearchPress={onOpenSearch}
      />

      <FlatList
        data={discover.items}
        keyExtractor={(item) => item.id}
        renderItem={renderGridItem}
        key={`discover-grid-${gridColumns}`}
        numColumns={gridColumns}
        columnWrapperStyle={gridColumns > 1 ? { gap: layout.gridGap } : undefined}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={listEmpty}
        ListFooterComponent={listFooter}
        onEndReachedThreshold={0.4}
        onEndReached={() => {
          if (discover.hasNextPage && !discover.isFetchingNextPage) {
            void discover.fetchNextPage();
          }
        }}
        contentContainerStyle={{
          width: '100%',
          maxWidth: layout.maxContentWidth,
          alignSelf: 'center',
          paddingHorizontal: layout.horizontalInset,
          gap: 14,
          paddingBottom: spacing.xxl,
        }}
        refreshControl={
          <RefreshControl
            refreshing={!discover.isLoading && discover.isFetching && !discover.isFetchingNextPage}
            onRefresh={() => void discover.refetch()}
            tintColor={colors.accent}
          />
        }
      />

      <Sheet
        visible={filterSheetVisible}
        title={t('catalog:discover.filters')}
        onClose={() => setFilterSheetVisible(false)}
        footer={
          <View style={styles.sheetFooter}>
            <Button
              label={t('common:actions.clear')}
              variant="secondary"
              onPress={handleClearFiltersInSheet}
              style={styles.sheetFooterButton}
            />
            <Button
              label={t('catalog:discover.applyFilters')}
              variant="primary"
              onPress={handleApplyFiltersFromSheet}
              leftSlot={<Ionicons name="checkmark" size={18} color={colors.onAccent} />}
              style={styles.sheetFooterButton}
            />
          </View>
        }
      >
        <View style={styles.sheetSection}>
          <Text
            style={{
              color: colors.text,
              fontSize: typography.label.fontSize,
              lineHeight: typography.label.lineHeight,
              fontWeight: '700',
            }}
          >
            {t('catalog:discover.categoryLabel')}
          </Text>
          <ChipRow accessibilityLabel={t('catalog:discover.categoryLabel')}>
            {categoryOptions.map((option) => (
              <Chip
                key={option.value}
                label={option.label}
                selected={draftFilters.category === option.value}
                onPress={() =>
                  setDraftFilters((current) =>
                    updateDiscoverFilters(current, { category: option.value }, capabilities),
                  )
                }
              />
            ))}
          </ChipRow>
        </View>

        <View style={styles.sheetSection}>
          <Text
            style={{
              color: colors.text,
              fontSize: typography.label.fontSize,
              lineHeight: typography.label.lineHeight,
              fontWeight: '700',
            }}
          >
            {t('catalog:discover.genreLabel')}
          </Text>
          <ChipRow accessibilityLabel={t('catalog:discover.genreLabel')}>
            <Chip
              label={t('catalog:discover.allGenres')}
              selected={draftFilters.genre === null}
              onPress={() =>
                setDraftFilters((current) =>
                  updateDiscoverFilters(current, { genre: null }, capabilities),
                )
              }
            />
            {DISCOVER_GENRES.map((genre) => (
              <Chip
                key={genre}
                label={genre}
                selected={draftFilters.genre === genre}
                onPress={() =>
                  setDraftFilters((current) =>
                    updateDiscoverFilters(current, { genre }, capabilities),
                  )
                }
              />
            ))}
          </ChipRow>
        </View>

        <View style={styles.sheetSection}>
          <Text
            style={{
              color: colors.text,
              fontSize: typography.label.fontSize,
              lineHeight: typography.label.lineHeight,
              fontWeight: '700',
            }}
          >
            {t('catalog:discover.yearLabel')}
          </Text>
          <ChipRow accessibilityLabel={t('catalog:discover.yearLabel')}>
            {YEAR_OPTIONS.map((year) => {
              const parsedYear = year === 'all' ? null : Number.parseInt(year, 10);
              const isSelected =
                year === 'all' ? draftFilters.year === null : draftFilters.year === parsedYear;
              return (
                <Chip
                  key={year}
                  label={year === 'all' ? t('catalog:discover.allYears') : year}
                  selected={isSelected}
                  onPress={() =>
                    setDraftFilters((current) =>
                      updateDiscoverFilters(current, { year: parsedYear }, capabilities),
                    )
                  }
                />
              );
            })}
          </ChipRow>
        </View>

        {sortOptions.length > 0 ? (
          <View style={styles.sheetSection}>
            <Text
              style={{
                color: colors.text,
                fontSize: typography.label.fontSize,
                lineHeight: typography.label.lineHeight,
                fontWeight: '700',
              }}
            >
              {t('catalog:discover.sortLabel')}
            </Text>
            <SegmentedControl
              options={sortOptions}
              value={draftFilters.sort}
              onChange={(nextSort) =>
                setDraftFilters((current) =>
                  updateDiscoverFilters(current, { sort: nextSort }, capabilities),
                )
              }
              accessibilityLabel={t('catalog:discover.sortLabel')}
            />
          </View>
        ) : null}
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  listHeader: {
    paddingTop: 6,
    gap: 14,
  },
  leadBlock: {
    gap: 5,
    marginBottom: 2,
  },
  toolbarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 2,
  },
  toolbarChips: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 0,
    flexWrap: 'wrap',
  },
  stackedToolbar: {
    flexDirection: 'column',
    alignItems: 'stretch',
  },
  activeFilterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  skeletonGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 10,
  },
  sheetSection: {
    gap: 7,
  },
  sheetFooter: {
    flexDirection: 'row',
    gap: 8,
  },
  sheetFooterButton: {
    flex: 1,
  },
});
