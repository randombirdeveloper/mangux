import { useCallback, useEffect, useState, type ReactElement } from 'react';
import {
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type ListRenderItemInfo,
} from 'react-native';
import { useTranslation } from 'react-i18next';

import { HeadBar } from '@/components/head-bar';
import { MediaCard } from '@/components/media-card';
import {
  Button,
  EmptyState,
  ErrorBanner,
  Select,
  Sheet,
  Skeleton,
  Tabs,
  type SelectOption,
  type TabOption,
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
import type { ActiveDiscoverFilter, DiscoverCategoryFilter } from './types';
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
  '2026',
  '2025',
  '2024',
  '2023',
  '2022',
  '2021',
  '2020',
];

const SKELETON_GRID_KEYS: readonly string[] = ['d-sk-1', 'd-sk-2', 'd-sk-3', 'd-sk-4'];
const MIN_TOUCH_TARGET = 44;

export function DiscoverScreen({
  initialCategory,
  initialSort,
  onOpenMedia,
  onOpenSearch,
  repository: repositoryProp,
}: DiscoverScreenProps): ReactElement {
  const { t } = useTranslation(['common', 'catalog', 'errors']);
  const { colors, radii, spacing, typography, highContrast } = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const contentLanguage = useLanguagePreferencesStore((state) => state.contentLanguage);
  const discoveryRegion = useLanguagePreferencesStore((state) => state.discoveryRegion);

  const contextRepository = useCatalogRepository();
  const repository = repositoryProp ?? contextRepository;

  const [filterSheetVisible, setFilterSheetVisible] = useState(false);

  const discover = useDiscoverCatalog({
    repository,
    contentLanguage,
    region: discoveryRegion,
    initialFilters: {
      ...(initialCategory !== undefined ? { category: initialCategory } : {}),
      ...(initialSort !== undefined ? { sort: initialSort } : {}),
    },
    pageSize: 10,
  });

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

  const cardWidth = Math.max(132, Math.floor((windowWidth - spacing.md * 2 - spacing.sm) / 2));

  const categoryTabOptions: readonly TabOption<DiscoverCategoryFilter>[] = [
    { value: 'all', label: t('common:mediaKinds.all') },
    ...discover.enabledCategories.map((category) => ({
      value: category,
      label: t(`common:mediaKinds.${category}`),
    })),
  ];

  const sortTabOptions: readonly TabOption<DiscoverSort>[] = discover.availableSorts.map((sort) => ({
    value: sort,
    label: t(`catalog:discover.sort.${sort}`),
  }));

  const categorySelectOptions: readonly SelectOption<DiscoverCategoryFilter>[] =
    categoryTabOptions.map((option) => ({
      value: option.value,
      label: option.label,
    }));

  const genreSelectOptions: readonly SelectOption<string>[] = [
    { value: 'all', label: t('catalog:discover.allGenres') },
    ...PROTOTYPE_GENRES.map((genre) => ({
      value: genre,
      label: genre,
    })),
  ];

  const yearSelectOptions: readonly SelectOption<string>[] = YEAR_OPTIONS.map((year) => ({
    value: year,
    label: year === 'all' ? t('catalog:discover.allYears') : year,
  }));

  const sortSelectOptions: readonly SelectOption<DiscoverSort>[] = sortTabOptions.map((option) => ({
    value: option.value,
    label: option.label,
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
          width={cardWidth}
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

  const filterLabel =
    discover.activeFilters.length > 0
      ? `${t('catalog:discover.filters')} (${discover.activeFilters.length})`
      : t('catalog:discover.filters');

  const listHeader = (
    <View style={{ gap: spacing.sm, paddingTop: spacing.sm, paddingBottom: spacing.sm }}>
      <Tabs
        options={categoryTabOptions}
        value={discover.filters.category}
        onChange={discover.setCategory}
        accessibilityLabel={t('catalog:discover.categoryLabel')}
      />

      <View style={[styles.toolbarRow, { gap: spacing.xs }]}>
        <Button
          label={filterLabel}
          variant={discover.hasActiveFilters ? 'primary' : 'outline'}
          size="sm"
          onPress={() => setFilterSheetVisible(true)}
        />
        {sortTabOptions.length > 0 ? (
          <View style={styles.sortStrip}>
            <Tabs
              options={sortTabOptions}
              value={discover.filters.sort}
              onChange={discover.setSort}
              accessibilityLabel={t('catalog:discover.sortLabel')}
            />
          </View>
        ) : null}
      </View>

      {discover.hasActiveFilters ? (
        <View style={[styles.activeFilterRow, { gap: spacing.xs }]}>
          {discover.activeFilters.map((filter) => {
            const label = formatActiveFilterLabel(filter);
            return (
              <Pressable
                key={`${filter.kind}:${String(filter.value)}`}
                onPress={() => discover.removeFilter(filter.kind)}
                accessibilityRole="button"
                accessibilityLabel={`${t('common:actions.remove')}: ${label}`}
                style={[
                  styles.filterPill,
                  {
                    minHeight: MIN_TOUCH_TARGET,
                    paddingHorizontal: spacing.sm,
                    borderRadius: radii.pill,
                    backgroundColor: colors.surfaceRaised,
                    borderColor: colors.accent,
                    borderWidth: highContrast ? 2 : 1,
                    gap: spacing.xxs,
                  },
                ]}
              >
                <Text
                  style={{
                    color: colors.text,
                    fontSize: typography.caption.fontSize,
                    fontWeight: '600',
                  }}
                >
                  {label}
                </Text>
                <Text
                  style={{
                    color: colors.accentText,
                    fontSize: typography.bodyStrong.fontSize,
                    fontWeight: '700',
                  }}
                >
                  ×
                </Text>
              </Pressable>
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
    <View style={[styles.skeletonGrid, { gap: spacing.sm }]}>
      {SKELETON_GRID_KEYS.map((key) => (
        <Skeleton key={key} width={cardWidth} height={240} radius={radii.lg} />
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
        showSearchAction
        onSearchPress={onOpenSearch}
      />

      <FlatList
        data={discover.items}
        keyExtractor={(item) => item.id}
        renderItem={renderGridItem}
        numColumns={2}
        columnWrapperStyle={{ gap: spacing.sm }}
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
          paddingHorizontal: spacing.md,
          gap: spacing.sm,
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
          <View style={[styles.sheetFooter, { gap: spacing.sm }]}>
            <Button
              label={t('common:actions.clearAll')}
              variant="outline"
              onPress={discover.clearAll}
              style={{ flex: 1 }}
            />
            <Button
              label={t('common:actions.done')}
              variant="primary"
              onPress={() => setFilterSheetVisible(false)}
              style={{ flex: 1 }}
            />
          </View>
        }
      >
        <Select
          label={t('catalog:discover.categoryLabel')}
          value={discover.filters.category}
          options={categorySelectOptions}
          onChange={discover.setCategory}
        />

        <Select
          label={t('catalog:discover.genreLabel')}
          value={discover.filters.genre ?? 'all'}
          options={genreSelectOptions}
          onChange={(nextGenre) => discover.setGenre(nextGenre === 'all' ? null : nextGenre)}
        />

        <Select
          label={t('catalog:discover.yearLabel')}
          value={discover.filters.year !== null ? String(discover.filters.year) : 'all'}
          options={yearSelectOptions}
          onChange={(nextYear) => {
            if (nextYear === 'all') {
              discover.setYear(null);
              return;
            }
            const parsed = Number.parseInt(nextYear, 10);
            if (Number.isFinite(parsed)) {
              discover.setYear(parsed);
            }
          }}
        />

        {sortSelectOptions.length > 0 ? (
          <Select
            label={t('catalog:discover.sortLabel')}
            value={discover.filters.sort}
            options={sortSelectOptions}
            onChange={discover.setSort}
          />
        ) : null}
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  toolbarRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  sortStrip: {
    flex: 1,
  },
  activeFilterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
  },
  filterPill: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  skeletonGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  sheetFooter: {
    flexDirection: 'row',
  },
});
