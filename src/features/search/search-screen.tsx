import { useCallback, type ReactElement } from 'react';
import {
  FlatList,
  StyleSheet,
  Text,
  View,
  type ListRenderItemInfo,
} from 'react-native';
import { useTranslation } from 'react-i18next';

import { HeadBar } from '@/components/head-bar';
import { MediaCard } from '@/components/media-card';
import {
  Badge,
  Button,
  EmptyState,
  ErrorBanner,
  Skeleton,
  Tabs,
  TextInput,
  type TabOption,
} from '@/components/ui';
import {
  getEnabledDiscoveryCategories,
  resolveAppErrorTranslation,
  resolveMediaTitle,
  useCatalogRepository,
  type CatalogRepository,
} from '@/features/catalog';
import { useLibrary } from '@/features/library';
import { useLanguagePreferencesStore } from '@/i18n';
import { useTheme } from '@/theme';
import type { CatalogMediaItem, UserMediaEntry } from '@/types';
import { normalizeSearchQuery } from './normalize';
import { useCatalogSearch, type SearchCategoryFilter } from './use-catalog-search';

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

  const library = useLibrary(scopeId);
  const enabledCategories = getEnabledDiscoveryCategories(
    repository.getProviderCapabilities(),
  );

  const categoryOptions: readonly TabOption<SearchCategoryFilter>[] = [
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

  const offlineLocalMatches: readonly UserMediaEntry[] =
    search.status === 'offline' && search.normalizedQuery.length > 0
      ? library.entries.filter((entry) => {
          if (search.category !== 'all' && entry.mediaKind !== search.category) {
            return false;
          }
          return normalizeSearchQuery(entry.snapshotTitle).includes(search.normalizedQuery);
        })
      : [];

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

  const errorMessage =
    search.error !== null
      ? (() => {
          const descriptor = resolveAppErrorTranslation(search.error);
          if (descriptor.key === 'rateLimitedWithRetry' && descriptor.seconds !== undefined) {
            return t('errors:rateLimitedWithRetry', { seconds: descriptor.seconds });
          }
          return t(`errors:${descriptor.key}`);
        })()
      : t('errors:unknown');

  const resultsHeader = (
    <View style={{ gap: spacing.sm }}>
      {search.status === 'partial' ? (
        <View style={{ gap: spacing.xs }}>
          <View style={[styles.statusHeaderRow, { gap: spacing.xs }]}>
            <Badge label={t('search:partialTitle')} tone="warning" />
            <Text
              style={{
                color: colors.muted,
                fontSize: typography.caption.fontSize,
              }}
            >
              {t('search:resultsCount', {
                count: search.totalEstimate ?? search.items.length,
              })}
            </Text>
          </View>
          <ErrorBanner
            tone="warning"
            title={t('search:partialTitle')}
            message={t('search:partialDescription')}
            onRetry={() => void search.retry()}
          />
        </View>
      ) : null}

      {search.status === 'results' ? (
        <Text
          style={{
            color: colors.muted,
            fontSize: typography.caption.fontSize,
            lineHeight: typography.caption.lineHeight,
          }}
        >
          {t('search:resultsCount', {
            count: search.totalEstimate ?? search.items.length,
          })}
        </Text>
      ) : null}
    </View>
  );

  const resultsFooter =
    search.nextCursor !== null ? (
      <View style={{ paddingVertical: spacing.md }}>
        <Button
          label={t('catalog:discover.loadMore')}
          variant="outline"
          fullWidth
          loading={search.isLoadingMore}
          onPress={() => void search.loadMore()}
        />
      </View>
    ) : search.canOfferManualAdd ? (
      <View style={{ paddingVertical: spacing.md }}>
        <Button
          label={t('search:manualAddCta')}
          variant="secondary"
          fullWidth
          onPress={handleOpenManualAdd}
        />
      </View>
    ) : null;

  return (
    <View style={[styles.root, { backgroundColor: colors.surface }]}>
      <HeadBar title={t('search:title')} />

      <View style={{ paddingHorizontal: spacing.md, paddingTop: spacing.sm, gap: spacing.sm }}>
        <View style={[styles.searchRow, { gap: spacing.xs }]}>
          <View style={styles.inputContainer}>
            <TextInput
              label={t('search:title')}
              value={search.rawQuery}
              onChangeText={search.setQuery}
              placeholder={t('search:placeholder')}
              accessibilityLabel={t('search:inputA11y')}
              clearable
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
              onSubmitEditing={() => void search.submit()}
            />
          </View>
          <View style={styles.submitSlot}>
            <Button
              label={t('common:actions.submit')}
              variant="primary"
              size="sm"
              onPress={() => void search.submit()}
            />
          </View>
        </View>

        <Tabs
          options={categoryOptions}
          value={search.category}
          onChange={search.setCategory}
          accessibilityLabel={t('catalog:discover.categoryLabel')}
        />
      </View>

      <View style={[styles.body, { paddingHorizontal: spacing.md, paddingTop: spacing.md }]}>
        {search.status === 'idle' ? (
          <EmptyState
            title={t('search:title')}
            description={t('search:minQueryHint')}
            primaryAction={{
              label: t('search:manualAddCta'),
              onPress: handleOpenManualAdd,
            }}
          />
        ) : null}

        {search.status === 'loading' ? (
          <View style={{ gap: spacing.sm }}>
            {SKELETON_ROWS.map((key) => (
              <Skeleton key={key} width="100%" height={124} radius={radii.lg} />
            ))}
          </View>
        ) : null}

        {search.status === 'empty' ? (
          <EmptyState
            title={t('search:emptyTitle', { query: search.rawQuery.trim() })}
            description={t('search:emptyDescription')}
            primaryAction={{
              label: t('search:manualAddCta'),
              onPress: handleOpenManualAdd,
            }}
            secondaryAction={{
              label: t('common:actions.clearAll'),
              onPress: handleClearFilters,
            }}
          />
        ) : null}

        {search.status === 'offline' ? (
          <View style={{ gap: spacing.md, flex: 1 }}>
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
                contentContainerStyle={{ gap: spacing.sm, paddingBottom: spacing.xxl }}
              />
            ) : (
              <Button
                label={t('search:manualAddCta')}
                variant="primary"
                fullWidth
                onPress={handleOpenManualAdd}
              />
            )}
          </View>
        ) : null}

        {search.status === 'error' ? (
          <View style={{ gap: spacing.md }}>
            <ErrorBanner
              tone="danger"
              title={t('search:errorTitle')}
              message={errorMessage}
              onRetry={() => void search.retry()}
            />
            <Button
              label={t('search:manualAddCta')}
              variant="secondary"
              fullWidth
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
              gap: spacing.sm,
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
  searchRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  inputContainer: {
    flex: 1,
  },
  submitSlot: {
    paddingBottom: 2,
  },
  body: {
    flex: 1,
  },
  statusHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
});
