import { useCallback, type ReactElement } from 'react';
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
  Skeleton,
  TextInput,
} from '@/components/ui';
import {
  getEnabledDiscoveryCategories,
  resolveAppErrorTranslation,
  resolveMediaTitle,
  useCatalogRepository,
  type CatalogRepository,
} from '@/features/catalog';
import { useLanguagePreferencesStore } from '@/i18n';
import { useTheme } from '@/theme';
import type { CatalogMediaItem } from '@/types';
import { useCatalogSearch, type SearchCategoryFilter } from './use-catalog-search';
import { useOfflineLibrarySearch } from './use-offline-library-search';

export interface SearchScreenProps {
  readonly scopeId: string;
  readonly onOpenMedia: (mediaId: string) => void;
  readonly onOpenManualAdd: (prefillTitle?: string) => void;
  readonly repository?: CatalogRepository | undefined;
}

const SKELETON_ROWS: readonly string[] = ['s-sk-1', 's-sk-2', 's-sk-3', 's-sk-4'];

export function SearchScreen({
  scopeId,
  onOpenMedia,
  onOpenManualAdd,
  repository: repositoryProp,
}: SearchScreenProps): ReactElement {
  const { t } = useTranslation(['common', 'catalog', 'search', 'library', 'errors']);
  const { colors, radii, spacing, typography } = useTheme();
  const contentLanguage = useLanguagePreferencesStore((state) => state.contentLanguage);
  const discoveryRegion = useLanguagePreferencesStore((state) => state.discoveryRegion);

  const contextRepository = useCatalogRepository();
  const repository = repositoryProp ?? contextRepository;

  const search = useCatalogSearch({
    repository,
    contentLanguage,
    region: discoveryRegion,
    pageSize: 12,
  });

  const offlineLocalMatches = useOfflineLibrarySearch(
    scopeId,
    search.status === 'offline',
    search.normalizedQuery,
    search.category,
  );
  const enabledCategories = getEnabledDiscoveryCategories(
    repository.getProviderCapabilities(),
  );

  const categoryOptions: readonly {
    readonly value: SearchCategoryFilter;
    readonly label: string;
  }[] = [
    { value: 'all', label: t('common:mediaKinds.all') },
    ...enabledCategories.map((category) => ({
      value: category,
      label: t(`common:mediaKinds.${category}`),
    })),
  ];

  const handleOpenManualAdd = useCallback(() => {
    const trimmed = search.rawQuery.trim();
    if (trimmed.length > 0) {
      onOpenManualAdd(trimmed);
    } else {
      onOpenManualAdd();
    }
  }, [onOpenManualAdd, search.rawQuery]);

  const handleClearFilters = useCallback(() => {
    search.setCategory('all');
    search.clear();
  }, [search]);

  const renderResultCard = useCallback(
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

  const resultsCount = search.totalEstimate ?? search.items.length;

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

      <View style={[styles.topControls, { paddingHorizontal: spacing.lg }]}>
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
            />
          ))}
        </ChipRow>
      </View>

      <View style={[styles.body, { paddingHorizontal: spacing.lg }]}>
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
            data={search.items}
            keyExtractor={(item) => item.id}
            renderItem={renderResultCard}
            ListHeaderComponent={resultsHeader}
            ListFooterComponent={resultsFooter}
            ListEmptyComponent={
              search.status === 'partial' ? (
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
});
