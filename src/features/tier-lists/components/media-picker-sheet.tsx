import Ionicons from '@expo/vector-icons/Ionicons';
import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { MediaCard } from '@/components/media-card';
import {
  Badge,
  Button,
  Checkbox,
  Chip,
  ChipRow,
  EmptyState,
  ErrorBanner,
  SegmentedControl,
  Sheet,
  Skeleton,
  TextInput,
  type SegmentedControlOption,
} from '@/components/ui';
import {
  ALL_PRIMARY_MEDIA_KINDS,
  getCategoryAvailability,
  resolveAppErrorTranslation,
  resolveMediaTitle,
  useCatalogRepository,
} from '@/features/catalog';
import { useLibrary } from '@/features/library';
import {
  normalizeSearchQuery,
  useCatalogSearch,
  type SearchCategoryFilter,
} from '@/features/search';
import { useLanguagePreferencesStore } from '@/i18n';
import { getIsOnline, subscribeConnectivity } from '@/lib/network';
import { useTheme } from '@/theme';
import type { CatalogMediaItem, MediaSourceRating, UserMediaEntry } from '@/types';
import type { AddTierItemsResult } from '../commands';
import { TIER_BOARD_MAX_ITEMS } from '../types';

type PickerTab = 'catalog' | 'library';

export interface MediaPickerSheetProps {
  readonly visible: boolean;
  readonly scopeId: string;
  readonly existingMediaIds: ReadonlySet<string>;
  readonly onClose: () => void;
  readonly onAddItems: (mediaIds: readonly string[]) => Promise<AddTierItemsResult>;
  readonly testID?: string;
}

const SKELETON_KEYS: readonly string[] = ['pk-1', 'pk-2', 'pk-3'];

export function MediaPickerSheet({
  visible,
  scopeId,
  existingMediaIds,
  onClose,
  onAddItems,
  testID,
}: MediaPickerSheetProps): ReactElement {
  const { t } = useTranslation(['tierLists', 'common', 'search', 'catalog', 'library', 'errors']);
  const { colors, radii, spacing, typography, highContrast } = useTheme();
  const catalogRepository = useCatalogRepository();
  const contentLanguage = useLanguagePreferencesStore((state) => state.contentLanguage);
  const discoveryRegion = useLanguagePreferencesStore((state) => state.discoveryRegion);

  const [activeTab, setActiveTab] = useState<PickerTab>('catalog');
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [libraryQuery, setLibraryQuery] = useState('');
  const [libraryCategory, setLibraryCategory] = useState<SearchCategoryFilter>('all');
  const [isOnline, setIsOnline] = useState<boolean>(() => getIsOnline());
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitFeedback, setSubmitFeedback] = useState<string | null>(null);
  const [capabilities, setCapabilities] = useState(() =>
    catalogRepository.getProviderCapabilities(),
  );

  useEffect(() => {
    setCapabilities(catalogRepository.getProviderCapabilities());
    const unsubscribe = catalogRepository.subscribeProviderCapabilities?.(() => {
      setCapabilities(catalogRepository.getProviderCapabilities());
    });
    void catalogRepository.refreshProviderCapabilities?.();
    return unsubscribe;
  }, [catalogRepository]);

  const search = useCatalogSearch({
    repository: catalogRepository,
    contentLanguage,
    region: discoveryRegion,
    debounceMs: 300,
    pageSize: 12,
  });

  const { clear: clearSearch } = search;
  const library = useLibrary(scopeId, undefined, { enabled: visible });

  useEffect(() => {
    setIsOnline(getIsOnline());
    return subscribeConnectivity(setIsOnline);
  }, []);

  useEffect(() => {
    if (!visible) {
      clearSearch();
      setSelectedIds(new Set());
      setLibraryQuery('');
      setLibraryCategory('all');
      setSubmitFeedback(null);
      setIsSubmitting(false);
    }
  }, [clearSearch, visible]);

  const searchableCategories = useMemo(
    () =>
      getCategoryAvailability(capabilities)
        .filter((entry) => entry.searchEnabled || entry.prototypeEnabled)
        .map((entry) => entry.category),
    [capabilities],
  );

  const { setCategory: setSearchCategory } = search;

  useEffect(() => {
    if (search.category !== 'all' && !searchableCategories.includes(search.category)) {
      setSearchCategory('all');
    }
  }, [search.category, searchableCategories, setSearchCategory]);

  const catalogCategoryOptions: readonly {
    readonly value: SearchCategoryFilter;
    readonly label: string;
  }[] = useMemo(
    () => [
      { value: 'all', label: t('common:mediaKinds.all') },
      ...searchableCategories.map((category) => ({
        value: category,
        label: t(`common:mediaKinds.${category}`),
      })),
    ],
    [searchableCategories, t],
  );

  const libraryCategoryOptions: readonly {
    readonly value: SearchCategoryFilter;
    readonly label: string;
  }[] = useMemo(
    () => [
      { value: 'all', label: t('common:mediaKinds.all') },
      ...ALL_PRIMARY_MEDIA_KINDS.map((category) => ({
        value: category,
        label: t(`common:mediaKinds.${category}`),
      })),
    ],
    [t],
  );

  const tabOptions: readonly SegmentedControlOption<PickerTab>[] = useMemo(
    () => [
      { value: 'catalog', label: t('tierLists:picker.tabs.catalog') },
      { value: 'library', label: t('tierLists:picker.tabs.library') },
    ],
    [t],
  );

  const remainingCapacity = Math.max(0, TIER_BOARD_MAX_ITEMS - existingMediaIds.size);

  const toggleSelection = useCallback(
    (mediaId: string) => {
      if (existingMediaIds.has(mediaId)) {
        return;
      }
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (next.has(mediaId)) {
          next.delete(mediaId);
        } else if (next.size < remainingCapacity) {
          next.add(mediaId);
        } else {
          setSubmitFeedback(
            t('tierLists:editor.limits.maxItems', { max: TIER_BOARD_MAX_ITEMS }),
          );
        }
        return next;
      });
    },
    [existingMediaIds, remainingCapacity, t],
  );

  const filteredLibraryEntries = useMemo<readonly UserMediaEntry[]>(() => {
    const normalizedFilter = normalizeSearchQuery(libraryQuery);
    return library.entries.filter((entry) => {
      if (libraryCategory !== 'all' && entry.mediaKind !== libraryCategory) {
        return false;
      }
      if (normalizedFilter.length === 0) {
        return true;
      }
      return normalizeSearchQuery(entry.snapshotTitle).includes(normalizedFilter);
    });
  }, [library.entries, libraryCategory, libraryQuery]);

  const handleConfirmAdd = async (): Promise<void> => {
    if (selectedIds.size === 0) {
      return;
    }
    setIsSubmitting(true);
    setSubmitFeedback(null);
    try {
      const result = await onAddItems(Array.from(selectedIds));
      if (result.rejectedMediaIds.length > 0 || result.alreadyPresentMediaIds.length > 0) {
        setSubmitFeedback(t('tierLists:errors.addItemsFailed'));
      }
      if (result.addedItems.length > 0 && result.rejectedMediaIds.length === 0) {
        onClose();
      } else {
        setSelectedIds(new Set());
      }
    } catch {
      setSubmitFeedback(t('tierLists:errors.addItemsFailed'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const catalogErrorText =
    search.error !== null
      ? (() => {
          const descriptor = resolveAppErrorTranslation(search.error);
          if (descriptor.key === 'rateLimitedWithRetry' && descriptor.seconds !== undefined) {
            return t('errors:rateLimitedWithRetry', { seconds: descriptor.seconds });
          }
          return t(`errors:${descriptor.key}`);
        })()
      : t('errors:unknown');

  const renderSelectableCard = (card: {
    readonly mediaId: string;
    readonly title: string;
    readonly kind: CatalogMediaItem['kind'];
    readonly posterUrl: string | null;
    readonly noStoreImage?: boolean;
    readonly releaseYear: number | null;
    readonly sourceRating: MediaSourceRating | null;
    readonly isPrototype: boolean;
    readonly isManual: boolean;
  }): ReactElement => {
    const alreadyInList = existingMediaIds.has(card.mediaId);
    const isSelected = selectedIds.has(card.mediaId);

    return (
      <MediaCard
        key={card.mediaId}
        id={card.mediaId}
        title={card.title}
        kind={card.kind}
        posterUrl={card.posterUrl}
        noStoreImage={card.noStoreImage ?? false}
        releaseYear={card.releaseYear}
        sourceRating={card.sourceRating}
        isPrototype={card.isPrototype}
        isManual={card.isManual}
        compactPoster
        layout="horizontal"
        {...(!alreadyInList ? { onPress: () => toggleSelection(card.mediaId) } : {})}
        rightSlot={
          alreadyInList ? (
            <Badge label={t('tierLists:picker.inListBadge')} tone="neutral" />
          ) : (
            <Checkbox
              checked={isSelected}
              onToggle={() => toggleSelection(card.mediaId)}
              accessibilityLabel={card.title}
            />
          )
        }
        testID={`picker-item-${card.mediaId}`}
      />
    );
  };

  return (
    <Sheet
      visible={visible}
      title={t('tierLists:picker.title')}
      onClose={onClose}
      testID={testID ?? 'media-picker-sheet'}
      footer={
        <View style={{ gap: spacing.xs }}>
          {submitFeedback !== null ? (
            <ErrorBanner
              message={submitFeedback}
              tone="warning"
              onDismiss={() => setSubmitFeedback(null)}
            />
          ) : null}
          <Button
            label={t('tierLists:picker.addSelectedCount', { count: selectedIds.size })}
            variant="primary"
            leftSlot={<Ionicons name="add" size={18} color={colors.onAccent} />}
            disabled={selectedIds.size === 0 || isSubmitting}
            loading={isSubmitting}
            fullWidth
            onPress={() => {
              void handleConfirmAdd();
            }}
            testID="picker-confirm-add-button"
          />
        </View>
      }
    >
      <View style={{ gap: 11 }}>
        <SegmentedControl
          options={tabOptions}
          value={activeTab}
          onChange={setActiveTab}
          testID="picker-source-tabs"
        />

        {activeTab === 'catalog' ? (
          <View style={{ gap: 11 }}>
            {!isOnline ? (
              <ErrorBanner
                message={t('tierLists:picker.offlineNotice')}
                tone="warning"
                testID="picker-offline-banner"
              />
            ) : null}

            <TextInput
              label={t('search:title')}
              hideLabel
              leftIconName="search"
              value={search.rawQuery}
              onChangeText={search.setQuery}
              placeholder={t('tierLists:picker.searchCatalogPlaceholder')}
              accessibilityLabel={t('search:inputA11y')}
              clearable
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
              onSubmitEditing={() => {
                void search.submit();
              }}
              testID="picker-catalog-search-input"
            />

            <ChipRow
              accessibilityLabel={t('catalog:discover.categoryLabel')}
              testID="picker-catalog-categories"
            >
              {catalogCategoryOptions.map((option) => (
                <Chip
                  key={option.value}
                  label={option.label}
                  selected={search.category === option.value}
                  onPress={() => search.setCategory(option.value)}
                />
              ))}
            </ChipRow>

            {search.status === 'idle' ? (
              <EmptyState
                title={t('tierLists:picker.title')}
                description={t('search:minQueryHint')}
              />
            ) : null}

            {search.status === 'loading' ? (
              <View style={{ gap: spacing.xs }}>
                {SKELETON_KEYS.map((key) => (
                  <Skeleton key={key} width="100%" height={68} radius={radii.md} />
                ))}
              </View>
            ) : null}

            {search.status === 'partial' ? (
              <ErrorBanner
                message={t('tierLists:picker.partialNotice')}
                tone="warning"
                onRetry={() => {
                  void search.retry();
                }}
              />
            ) : null}

            {search.status === 'offline' ? (
              <ErrorBanner
                message={t('tierLists:picker.offlineNotice')}
                tone="warning"
                onRetry={() => {
                  void search.retry();
                }}
              />
            ) : null}

            {search.status === 'error' ? (
              <ErrorBanner
                message={catalogErrorText}
                tone="danger"
                onRetry={() => {
                  void search.retry();
                }}
              />
            ) : null}

            {search.status === 'empty' ? (
              <EmptyState
                title={t('tierLists:picker.empty')}
                description={t('search:emptyDescription')}
                primaryAction={{
                  label: t('tierLists:picker.clearFilters'),
                  onPress: () => {
                    search.setCategory('all');
                    search.clear();
                  },
                }}
              />
            ) : null}

            {search.status === 'results' || search.status === 'partial' ? (
              <View>
                {search.items.map((item) =>
                  renderSelectableCard({
                    mediaId: item.id,
                    title: resolveMediaTitle(item.titles, contentLanguage, {
                      kind: item.kind,
                      aliases: item.aliases,
                    }),
                    kind: item.kind,
                    posterUrl: item.posterUrl,
                    noStoreImage: search.freshness?.noStore ?? false,
                    releaseYear: item.releaseYear,
                    sourceRating: item.sourceRating,
                    isPrototype: item.isPrototype,
                    isManual: item.isManual,
                  }),
                )}

                {search.loadMoreError !== null ? (
                  <View style={{ marginTop: spacing.xs }}>
                    <ErrorBanner
                      message={t('errors:network')}
                      tone="danger"
                      onRetry={() => {
                        void search.loadMore();
                      }}
                    />
                  </View>
                ) : null}

                {search.nextCursor !== null ? (
                  <View style={{ marginTop: spacing.xs }}>
                    <Button
                      label={t('catalog:discover.loadMore')}
                      variant="outline"
                      loading={search.isLoadingMore}
                      fullWidth
                      onPress={() => {
                        void search.loadMore();
                      }}
                      testID="picker-load-more-button"
                    />
                  </View>
                ) : null}
              </View>
            ) : null}
          </View>
        ) : (
          <View style={{ gap: 11 }}>
            <TextInput
              label={t('tierLists:picker.tabs.library')}
              hideLabel
              leftIconName="search"
              value={libraryQuery}
              onChangeText={setLibraryQuery}
              placeholder={t('tierLists:picker.searchLibraryPlaceholder')}
              clearable
              autoCapitalize="none"
              autoCorrect={false}
              testID="picker-library-search-input"
            />

            <ChipRow
              accessibilityLabel={t('catalog:discover.categoryLabel')}
              testID="picker-library-categories"
            >
              {libraryCategoryOptions.map((option) => (
                <Chip
                  key={option.value}
                  label={option.label}
                  selected={libraryCategory === option.value}
                  onPress={() => setLibraryCategory(option.value)}
                />
              ))}
            </ChipRow>

            {library.isLoading ? (
              <View style={{ gap: spacing.xs }}>
                {SKELETON_KEYS.map((key) => (
                  <Skeleton key={key} width="100%" height={68} radius={radii.md} />
                ))}
              </View>
            ) : filteredLibraryEntries.length === 0 ? (
              <EmptyState
                title={
                  library.entries.length === 0
                    ? t('tierLists:picker.libraryEmpty')
                    : t('tierLists:picker.empty')
                }
                description={
                  library.entries.length === 0
                    ? t('library:empty.description')
                    : t('search:emptyDescription')
                }
                {...(libraryQuery.length > 0 || libraryCategory !== 'all'
                  ? {
                      primaryAction: {
                        label: t('tierLists:picker.clearFilters'),
                        onPress: () => {
                          setLibraryQuery('');
                          setLibraryCategory('all');
                        },
                      },
                    }
                  : {})}
              />
            ) : (
              <View>
                {filteredLibraryEntries.map((entry) =>
                  renderSelectableCard({
                    mediaId: entry.mediaId,
                    title: entry.snapshotTitle,
                    kind: entry.mediaKind,
                    posterUrl: entry.snapshotPosterUrl,
                    releaseYear: null,
                    sourceRating: null,
                    isPrototype: false,
                    isManual: entry.isManual,
                  }),
                )}
              </View>
            )}
          </View>
        )}

        <View
          style={[
            styles.capacityFooter,
            {
              borderColor: colors.borderSubtle,
              borderWidth: highContrast ? 1.5 : 1,
              borderRadius: radii.md,
              padding: spacing.xs,
            },
          ]}
        >
          <Badge
            label={t('tierLists:editor.limits.tierCapacityNotice', {
              count: existingMediaIds.size + selectedIds.size,
              max: TIER_BOARD_MAX_ITEMS,
            })}
            tone="neutral"
          />
          <Text
            style={{
              color: colors.muted,
              fontSize: typography.micro.fontSize,
              lineHeight: typography.micro.lineHeight,
            }}
          >
            {t('tierLists:editor.limits.maxItems', { max: TIER_BOARD_MAX_ITEMS })}
          </Text>
        </View>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  capacityFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
});
