import { useCallback, useEffect, useState, type ReactElement } from 'react';
import {
  FlatList,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ListRenderItemInfo,
} from 'react-native';
import { useTranslation } from 'react-i18next';

import { HeadBar } from '@/components/head-bar';
import { MediaCard } from '@/components/media-card';
import {
  ActionCard,
  Badge,
  Button,
  Chip,
  ChipRow,
  EmptyState,
  ErrorBanner,
  SectionHeader,
  Sheet,
  Skeleton,
  TextInput,
  useResponsiveLayout,
} from '@/components/ui';
import {
  getCategoryAvailability,
  resolveAppErrorTranslation,
  resolveMediaTitle,
  useCatalogRepository,
  useEffectiveSafeModePreference,
  type CatalogRepository,
} from '@/features/catalog';
import { useLanguagePreferencesStore } from '@/i18n';
import { useTheme } from '@/theme';
import type { CatalogMediaItem, PrimaryMediaKind } from '@/types';
import { useCatalogSearch, type SearchCategoryFilter } from './use-catalog-search';
import { useOfflineLibrarySearch } from './use-offline-library-search';

export interface SearchScreenProps {
  readonly scopeId: string;
  readonly onOpenMedia: (mediaId: string) => void;
  readonly onOpenManualAdd: (prefillTitle?: string, prefillKind?: PrimaryMediaKind) => void;
  readonly repository?: CatalogRepository | undefined;
}

type SearchReleaseStatusFilter = 'all' | 'ongoing' | 'completed' | 'upcoming' | 'hiatus';
type SearchSortOrder = 'relevance' | 'newest' | 'topRated';

const SKELETON_ROWS: readonly string[] = ['s-sk-1', 's-sk-2', 's-sk-3', 's-sk-4'];
const STATUS_FILTER_OPTIONS: readonly SearchReleaseStatusFilter[] = [
  'all',
  'ongoing',
  'completed',
  'upcoming',
  'hiatus',
];
const SORT_ORDER_OPTIONS: readonly SearchSortOrder[] = ['relevance', 'newest', 'topRated'];

function getNormalizedRating(item: CatalogMediaItem): number {
  if (item.sourceRating === null || item.sourceRating.scale <= 0) {
    return -1;
  }
  return item.sourceRating.score / item.sourceRating.scale;
}

function applySearchRefinements(
  items: readonly CatalogMediaItem[],
  statusFilter: SearchReleaseStatusFilter,
  sortOrder: SearchSortOrder,
): readonly CatalogMediaItem[] {
  const filtered =
    statusFilter === 'all'
      ? items
      : items.filter((item) => item.releaseStatus === statusFilter);

  if (sortOrder === 'relevance') {
    return filtered;
  }

  return [...filtered].sort((left, right) => {
    if (sortOrder === 'newest') {
      const leftYear = left.releaseYear ?? -1;
      const rightYear = right.releaseYear ?? -1;
      return rightYear - leftYear;
    }
    const ratingDelta = getNormalizedRating(right) - getNormalizedRating(left);
    if (ratingDelta !== 0) {
      return ratingDelta;
    }
    return (right.sourceRating?.voteCount ?? -1) - (left.sourceRating?.voteCount ?? -1);
  });
}

export function SearchScreen({
  scopeId,
  onOpenMedia,
  onOpenManualAdd,
  repository: repositoryProp,
}: SearchScreenProps): ReactElement {
  const { t } = useTranslation(['common', 'catalog', 'search', 'library', 'errors']);
  const { colors, radii, spacing, typography } = useTheme();
  const layout = useResponsiveLayout();
  const contentLanguage = useLanguagePreferencesStore((state) => state.contentLanguage);
  const discoveryRegion = useLanguagePreferencesStore((state) => state.discoveryRegion);

  const contextRepository = useCatalogRepository();
  const repository = repositoryProp ?? contextRepository;
  const [capabilities, setCapabilities] = useState(repository.getProviderCapabilities());
  const [filterSheetVisible, setFilterSheetVisible] = useState(false);
  const [statusFilter, setStatusFilter] = useState<SearchReleaseStatusFilter>('all');
  const [sortOrder, setSortOrder] = useState<SearchSortOrder>('relevance');
  const safeMode = useEffectiveSafeModePreference();

  useEffect(() => {
    setCapabilities(repository.getProviderCapabilities());
    const unsubscribe = repository.subscribeProviderCapabilities?.(() => {
      setCapabilities(repository.getProviderCapabilities());
    });
    void repository.refreshProviderCapabilities?.();
    return unsubscribe;
  }, [repository]);

  const search = useCatalogSearch({
    repository,
    contentLanguage,
    region: discoveryRegion,
    safeMode,
    pageSize: 12,
  });

  const offlineLocalMatches = useOfflineLibrarySearch(
    scopeId,
    search.status === 'offline',
    search.normalizedQuery,
    search.category,
  );
  const searchableCategories = getCategoryAvailability(capabilities)
    .filter((entry) => entry.searchEnabled || entry.prototypeEnabled)
    .map((entry) => entry.category);

  const categoryOptions: readonly {
    readonly value: SearchCategoryFilter;
    readonly label: string;
  }[] = [
    { value: 'all', label: t('common:mediaKinds.all') },
    ...searchableCategories.map((category) => ({
      value: category,
      label: t(`common:mediaKinds.${category}`),
    })),
  ];
  const searchableCategoryLabels = searchableCategories
    .map((category) => t(`common:mediaKinds.${category}`))
    .join(', ');
  const coverageIncomplete = searchableCategories.length < getCategoryAvailability(capabilities).length;

  const { setCategory: setSearchCategory } = search;

  useEffect(() => {
    if (search.category !== 'all' && !searchableCategories.includes(search.category)) {
      setSearchCategory('all');
    }
  }, [search.category, searchableCategories, setSearchCategory]);

  const handleOpenManualAdd = useCallback(() => {
    const trimmed = search.rawQuery.trim();
    onOpenManualAdd(
      trimmed.length > 0 ? trimmed : undefined,
      search.category !== 'all' ? search.category : undefined,
    );
  }, [onOpenManualAdd, search.category, search.rawQuery]);

  const handleClearRefinementFilters = useCallback(() => {
    setStatusFilter('all');
    setSortOrder('relevance');
  }, []);

  const handleClearFilters = useCallback(() => {
    setStatusFilter('all');
    setSortOrder('relevance');
    search.setCategory('all');
    search.clear();
  }, [search]);

  const renderResultCard = useCallback(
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
          layout="horizontal"
          onPress={() => onOpenMedia(item.id)}
        />
      );
    },
    [contentLanguage, onOpenMedia],
  );

  const errorMessage: string =
    search.error !== null
      ? (() => {
          const descriptor = resolveAppErrorTranslation(search.error);
          if (descriptor.key === 'catalogUnavailable') {
            return t('catalog:home.serviceUnavailableBody', {
              defaultValue:
                'Live catalog service could not be reached. Your personal list remains available.',
            });
          }
          if (descriptor.key === 'rateLimitedWithRetry' && descriptor.seconds !== undefined) {
            return t('errors:rateLimitedWithRetry', { seconds: descriptor.seconds });
          }
          return t(`errors:${descriptor.key}`);
        })()
      : t('errors:unknown');

  const activeFilterCount = (statusFilter !== 'all' ? 1 : 0) + (sortOrder !== 'relevance' ? 1 : 0);
  const filteredItems = applySearchRefinements(search.items, statusFilter, sortOrder);
  const hasFilteredOutAllResults = search.items.length > 0 && filteredItems.length === 0;
  const resultsCount =
    statusFilter === 'all' ? (search.totalEstimate ?? filteredItems.length) : filteredItems.length;

  const resultsHeader = (
    <View style={styles.resultsHeader}>
      {search.status === 'partial' ? (
        <View style={styles.partialBlock}>
          <View style={styles.statusHeaderRow}>
            <Badge label={t('search:partialTitle')} tone="warning" />
          </View>
          <ErrorBanner
            tone="warning"
            title={t('search:partialTitle')}
            message={t('search:partialDescription')}
            onRetry={() => void search.retry()}
          />
        </View>
      ) : null}

      <SectionHeader
        title={t('search:resultsHeading')}
        meta={t('search:itemCount', { count: resultsCount })}
      />
    </View>
  );

  const resultsFooter = (
    <View style={styles.resultsFooter}>
      {search.loadMoreError !== null ? (
        <ErrorBanner
          tone="danger"
          message={t('search:loadMoreError', {
            defaultValue: 'Could not load more results. Please try again.',
          })}
          onRetry={() => void search.loadMore()}
          testID="search-load-more-error"
        />
      ) : null}
      {search.nextCursor !== null ? (
        <Button
          label={t('catalog:discover.loadMore')}
          variant="outline"
          fullWidth
          loading={search.isLoadingMore}
          onPress={() => void search.loadMore()}
          testID="search-load-more-button"
        />
      ) : null}
      <View style={styles.outsideCatalogSection}>
        <SectionHeader title={t('search:outsideCatalogTitle')} />
        <ActionCard
          iconName="add-circle-outline"
          title={t('search:manualAddTitle')}
          description={t('search:manualAddSubtitle')}
          onPress={handleOpenManualAdd}
          testID="search-results-manual-add-button"
        />
      </View>
    </View>
  );

  return (
    <View style={[styles.root, { backgroundColor: colors.surface }]}>
      <HeadBar title={t('search:title')} showWordmark />

      <View
        style={[
          styles.topControls,
          {
            width: '100%',
            maxWidth: layout.maxContentWidth,
            alignSelf: 'center',
            paddingHorizontal: layout.horizontalInset,
          },
        ]}
      >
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
          {t('search:title')}
        </Text>

        <TextInput
          label={t('search:title')}
          hideLabel
          leftIconName="search"
          value={search.rawQuery}
          onChangeText={search.setQuery}
          placeholder={t('search:placeholderShort')}
          accessibilityLabel={t('search:inputA11y')}
          clearable
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          onSubmitEditing={() => void search.submit()}
        />

        <ChipRow accessibilityLabel={t('catalog:discover.categoryLabel')}>
          {categoryOptions.map((option) => (
            <Chip
              key={option.value}
              label={option.label}
              selected={search.category === option.value}
              onPress={() => search.setCategory(option.value)}
              style={styles.touchChip}
            />
          ))}
        </ChipRow>

        <View style={styles.filterToolbarRow}>
          <Chip
            label={t('search:filters')}
            iconName="options-outline"
            selected={filterSheetVisible || activeFilterCount > 0}
            {...(activeFilterCount > 0 ? { badgeCount: activeFilterCount } : {})}
            onPress={() => setFilterSheetVisible((prev) => !prev)}
            accessibilityLabel={
              activeFilterCount > 0
                ? `${t('search:filters')}, ${t('search:activeFilterCount', { count: activeFilterCount })}`
                : t('search:filters')
            }
            testID="search-filter-toggle-chip"
            style={styles.touchChip}
          />
          {statusFilter !== 'all' ? (
            <Chip
              label={t(`common:releaseStatuses.${statusFilter}`)}
              iconName="close"
              selected
              onPress={() => setStatusFilter('all')}
              accessibilityLabel={`${t('common:actions.remove')}: ${t(`common:releaseStatuses.${statusFilter}`)}`}
              testID="search-active-status-chip"
              style={styles.touchChip}
            />
          ) : null}
          {sortOrder !== 'relevance' ? (
            <Chip
              label={t(`search:sort.${sortOrder}`)}
              iconName="close"
              selected
              onPress={() => setSortOrder('relevance')}
              accessibilityLabel={`${t('common:actions.remove')}: ${t(`search:sort.${sortOrder}`)}`}
              testID="search-active-sort-chip"
              style={styles.touchChip}
            />
          ) : null}
          {activeFilterCount > 0 ? (
            <Button
              label={t('search:clearFilters')}
              variant="ghost"
              size="md"
              onPress={handleClearRefinementFilters}
              testID="search-clear-filters-button"
            />
          ) : null}
        </View>
      </View>

      <View
        style={[
          styles.body,
          {
            width: '100%',
            maxWidth: layout.maxContentWidth,
            alignSelf: 'center',
            paddingHorizontal: layout.horizontalInset,
          },
        ]}
      >
        {coverageIncomplete ? (
          <Text
            style={[
              typography.caption,
              { color: colors.muted, paddingTop: spacing.sm },
            ]}
          >
            {searchableCategories.length === 0
              ? t('search:coverageNoneDescription')
              : t('search:coverageUnavailableDescription', { categories: searchableCategoryLabels })}
          </Text>
        ) : null}
        {search.status === 'idle' ? (
          <ScrollView
            contentContainerStyle={styles.scrollStateContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <EmptyState
              iconName="search"
              title={t('search:title')}
              description={t('search:minQueryHint')}
            />
            <View style={styles.outsideCatalogSection}>
              <SectionHeader title={t('search:outsideCatalogTitle')} />
              <ActionCard
                iconName="add-circle-outline"
                title={t('search:manualAddTitle')}
                description={t('search:manualAddSubtitle')}
                onPress={handleOpenManualAdd}
                testID="search-idle-manual-add-button"
              />
            </View>
          </ScrollView>
        ) : null}

        {search.status === 'loading' ? (
          <View style={styles.loadingList}>
            {SKELETON_ROWS.map((key) => (
              <Skeleton key={key} width="100%" height={84} radius={radii.md} />
            ))}
          </View>
        ) : null}

        {search.status === 'empty' ? (
          <ScrollView
            contentContainerStyle={styles.scrollStateContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <EmptyState
              iconName="search-outline"
              title={t('search:emptyTitle', { query: search.rawQuery.trim() })}
              description={t('search:emptyDescription')}
              secondaryAction={{
                label: t('common:actions.clearAll'),
                onPress: handleClearFilters,
              }}
            />
            <View style={styles.outsideCatalogSection}>
              <SectionHeader title={t('search:outsideCatalogTitle')} />
              <ActionCard
                iconName="add-circle-outline"
                title={t('search:manualAddTitle')}
                description={t('search:manualAddSubtitle')}
                onPress={handleOpenManualAdd}
                testID="search-empty-manual-add-button"
              />
            </View>
          </ScrollView>
        ) : null}

        {search.status === 'offline' ? (
          <View style={styles.offlineContainer}>
            <ErrorBanner
              tone="warning"
              title={t('search:offlineTitle')}
              message={t('search:offlineDescription')}
              onRetry={() => void search.retry()}
            />
            {offlineLocalMatches.length > 0 ? (
              <FlatList
                data={offlineLocalMatches}
                keyExtractor={(entry) => entry.id}
                renderItem={({ item }) => (
                  <MediaCard
                    id={item.mediaId}
                    title={item.snapshotTitle}
                    kind={item.mediaKind}
                    posterUrl={item.snapshotPosterUrl}
                    isManual={item.isManual}
                    statusLabel={t(`library:statuses.${item.status}`)}
                    layout="horizontal"
                    onPress={() => onOpenMedia(item.mediaId)}
                  />
                )}
                contentContainerStyle={{ paddingBottom: spacing.xxl }}
              />
            ) : (
              <ActionCard
                iconName="add-circle-outline"
                title={t('search:manualAddTitle')}
                description={t('search:manualAddSubtitle')}
                onPress={handleOpenManualAdd}
              />
            )}
          </View>
        ) : null}

        {search.status === 'error' ? (
          <View style={styles.errorContainer}>
            <ErrorBanner
              tone="danger"
              title={t('search:errorTitle')}
              message={errorMessage}
              onRetry={() => void search.retry()}
            />
            <ActionCard
              iconName="add-circle-outline"
              title={t('search:manualAddTitle')}
              description={t('search:manualAddSubtitle')}
              onPress={handleOpenManualAdd}
            />
          </View>
        ) : null}

        {search.status === 'results' || search.status === 'partial' ? (
          <FlatList
            data={filteredItems}
            keyExtractor={(item) => item.id}
            renderItem={renderResultCard}
            ListHeaderComponent={resultsHeader}
            ListFooterComponent={resultsFooter}
            ListEmptyComponent={
              hasFilteredOutAllResults ? (
                <EmptyState
                  iconName="options-outline"
                  title={t('search:filteredEmptyTitle')}
                  description={t('search:filteredEmptyDescription')}
                  primaryAction={{
                    label: t('search:clearFilters'),
                    onPress: handleClearRefinementFilters,
                  }}
                  testID="search-filtered-empty-state"
                />
              ) : search.status === 'partial' ? (
                <EmptyState
                  title={t('search:partialTitle')}
                  description={t('search:partialDescription')}
                  primaryAction={{
                    label: t('search:manualAddCta'),
                    onPress: handleOpenManualAdd,
                  }}
                  secondaryAction={{
                    label: t('common:actions.retry'),
                    onPress: () => void search.retry(),
                  }}
                />
              ) : null
            }
            contentContainerStyle={{
              paddingTop: spacing.md,
              paddingBottom: spacing.xxl,
            }}
            keyboardShouldPersistTaps="handled"
          />
        ) : null}
      </View>

      <Sheet
        visible={filterSheetVisible}
        title={t('search:filters')}
        onClose={() => setFilterSheetVisible(false)}
        testID="search-filter-sheet"
        footer={
          <View style={styles.sheetFooter}>
            <Button
              label={t('search:clearFilters')}
              variant="secondary"
              disabled={activeFilterCount === 0}
              onPress={handleClearRefinementFilters}
              style={styles.sheetFooterButton}
              testID="search-sheet-clear-filters-button"
            />
            <Button
              label={t('common:actions.done')}
              variant="primary"
              onPress={() => setFilterSheetVisible(false)}
              style={styles.sheetFooterButton}
              testID="search-sheet-done-button"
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
            {t('search:statusLabel')}
          </Text>
          <View style={styles.filterChipGroup}>
            {STATUS_FILTER_OPTIONS.map((option) => (
              <Chip
                key={option}
                label={
                  option === 'all'
                    ? t('search:allStatuses')
                    : t(`common:releaseStatuses.${option}`)
                }
                selected={statusFilter === option}
                onPress={() => setStatusFilter(option)}
                style={styles.touchChip}
                testID={`search-status-filter-${option}`}
              />
            ))}
          </View>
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
            {t('search:sortLabel')}
          </Text>
          <View style={styles.filterChipGroup}>
            {SORT_ORDER_OPTIONS.map((option) => (
              <Chip
                key={option}
                label={t(`search:sort.${option}`)}
                selected={sortOrder === option}
                onPress={() => setSortOrder(option)}
                style={styles.touchChip}
                testID={`search-sort-option-${option}`}
              />
            ))}
          </View>
        </View>
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  topControls: {
    paddingTop: 6,
    gap: 11,
  },
  body: {
    flex: 1,
  },
  scrollStateContent: {
    paddingTop: 12,
    paddingBottom: 32,
    gap: 16,
  },
  loadingList: {
    paddingTop: 16,
    gap: 10,
  },
  offlineContainer: {
    paddingTop: 16,
    gap: 14,
    flex: 1,
  },
  errorContainer: {
    paddingTop: 16,
    gap: 14,
  },
  resultsHeader: {
    gap: 10,
    marginBottom: 4,
  },
  partialBlock: {
    gap: 8,
  },
  statusHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  resultsFooter: {
    paddingTop: 16,
    gap: 12,
  },
  outsideCatalogSection: {
    gap: 11,
    marginTop: 4,
  },
  touchChip: {
    minHeight: 44,
  },
  filterToolbarRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  sheetSection: {
    gap: 8,
  },
  filterChipGroup: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  sheetFooter: {
    flexDirection: 'row',
    gap: 8,
  },
  sheetFooterButton: {
    flex: 1,
  },
});
