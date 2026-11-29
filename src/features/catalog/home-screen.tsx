import { Image } from 'expo-image';
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactElement,
} from 'react';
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
import {
  ActionCard,
  Chip,
  ChipRow,
  Dialog,
  EmptyState,
  ErrorBanner,
  SectionHeader,
  Skeleton,
  Toast,
  useResponsiveLayout,
  type IoniconName,
} from '@/components/ui';
import {
  TrackingEditorSheet,
  computeEntryProgressPercent,
  formatEntryProgressText,
} from '@/features/library';
import {
  useContinueTracking,
  useLibrary,
  useReleaseReminders,
} from '@/features/library/use-library';
import {
  resolveQuickProgressDescriptor,
  useProgressSummaryTranslator,
  useTrackProgress,
  type QuickProgressActionDescriptor,
} from '@/features/library/use-track-progress';
import { useLanguagePreferencesStore } from '@/i18n';
import { useTheme } from '@/theme';
import type {
  DiscoverSort,
  PrimaryMediaKind,
  UserMediaEntry,
} from '@/types';
import { resolveAppErrorTranslation, useCatalogRepository } from './catalog-context';
import { HomeShelfSection } from './home-shelf-section';
import { deduplicateCatalogItems, resolveMediaOverview, resolveMediaTitle } from './normalizer';
import { getEnabledDiscoveryCategories } from './provider-registry';
import type { CatalogRepository, HomeShelf } from './repository';
import {
  RELEASE_CALENDAR_MAX_TRACKED_ITEMS,
  selectActiveCalendarMediaIds,
} from './release-calendar';
import { ReleaseCalendarSheet } from './release-calendar-sheet';
import { useHomeShelves } from './use-home-shelves';
import { useBatchMediaDetails } from './use-media-details';

export interface HomeDiscoverNavigationParams {
  readonly category?: PrimaryMediaKind | 'all' | undefined;
  readonly sort?: DiscoverSort | undefined;
}

export interface HomeScreenProps {
  readonly scopeId: string;
  readonly onOpenMedia: (mediaId: string) => void;
  readonly onOpenDiscover: (params: HomeDiscoverNavigationParams) => void;
  readonly onOpenSearch: () => void;
  readonly onOpenLibrary?: () => void;
  readonly repository?: CatalogRepository | undefined;
}

const CONTINUE_LIMIT = 12;
const SKELETON_SHELF_KEYS: readonly string[] = ['shelf-sk-1', 'shelf-sk-2'];
const CHEVRON_FORWARD_ICON: IoniconName = 'chevron-forward';
const CATEGORY_CHIP_ICONS: Readonly<Record<PrimaryMediaKind, IoniconName>> = {
  movie: 'film-outline',
  series: 'tv-outline',
  anime: 'sparkles-outline',
  manga: 'book-outline',
  manhwa: 'layers-outline',
  manhua: 'book-outline',
};

interface ToastState {
  readonly visible: boolean;
  readonly message: string;
  readonly actionId: string | null;
}

function resolveShelfTitle(
  shelf: HomeShelf,
  t: ReturnType<typeof useTranslation<['common', 'catalog', 'library', 'errors', 'settings']>>['t'],
): string {
  if (shelf.id === 'trending' || (shelf.sort === 'trending' && shelf.category === null)) {
    return t('catalog:home.trending');
  }
  if (shelf.id === 'top-rated' || (shelf.sort === 'topRated' && shelf.category === null)) {
    return t('catalog:home.topRated');
  }
  if (shelf.sort === 'releaseDate' && shelf.category === null) {
    return t('catalog:home.newReleases');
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
  onOpenLibrary,
  repository: repositoryProp,
}: HomeScreenProps): ReactElement {
  const { t } = useTranslation(['common', 'catalog', 'library', 'errors', 'settings']);
  const { colors, radii, spacing, typography } = useTheme();
  const layout = useResponsiveLayout();
  const contentLanguage = useLanguagePreferencesStore((state) => state.contentLanguage);
  const discoveryRegion = useLanguagePreferencesStore((state) => state.discoveryRegion);
  const uiLanguage = useLanguagePreferencesStore((state) => state.uiLanguage);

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

  const enabledCategories = getEnabledDiscoveryCategories(capabilities);

  const {
    featured,
    shelves,
    partial,
    failedShelfIds,
    freshness,
    isNoStore,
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

  const continueTracking = useContinueTracking(scopeId, CONTINUE_LIMIT);
  const trackedLibrary = useLibrary(scopeId);
  const releaseReminders = useReleaseReminders(scopeId);
  const {
    completeMovie,
    completeUnit,
    incrementProgress,
    updateStatus,
    undoAction,
    isMediaInFlight,
    isMutating,
  } = useTrackProgress(scopeId);

  const [isCalendarOpen, setIsCalendarOpen] = useState(false);

  const continueDetailMediaIds = useMemo(
    () =>
      continueTracking.entries
        .filter(
          (entry) =>
            !entry.isManual &&
            entry.trackingFormat !== 'movie' &&
            !(entry.trackingFormat === 'chapter' && entry.chapterProgress.mode === 'label'),
        )
        .slice(0, CONTINUE_LIMIT)
        .map((entry) => entry.mediaId),
    [continueTracking.entries],
  );

  const { detailsByMediaId: continueDetails } = useBatchMediaDetails({
    repository,
    mediaIds: continueDetailMediaIds,
    contentLanguage,
    region: discoveryRegion,
    maxItems: CONTINUE_LIMIT,
  });

  const calendarMediaIds = useMemo(
    () =>
      selectActiveCalendarMediaIds(
        trackedLibrary.entries,
        RELEASE_CALENDAR_MAX_TRACKED_ITEMS,
      ),
    [trackedLibrary.entries],
  );

  const { detailsByMediaId: calendarDetails } = useBatchMediaDetails({
    repository,
    mediaIds: calendarMediaIds,
    contentLanguage,
    region: discoveryRegion,
    maxItems: RELEASE_CALENDAR_MAX_TRACKED_ITEMS,
    enabled: isCalendarOpen && calendarMediaIds.length > 0,
  });

  const resolvedCalendarDetails = useMemo(
    () => ({
      ...continueDetails,
      ...calendarDetails,
    }),
    [calendarDetails, continueDetails],
  );

  const [editingMediaId, setEditingMediaId] = useState<string | null>(null);
  const [completionPromptMediaId, setCompletionPromptMediaId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [toastState, setToastState] = useState<ToastState>({
    visible: false,
    message: '',
    actionId: null,
  });

  const editingEntry = useMemo(
    () =>
      editingMediaId !== null
        ? continueTracking.entries.find((entry) => entry.mediaId === editingMediaId) ?? null
        : null,
    [continueTracking.entries, editingMediaId],
  );

  const isPrototypeActive =
    repository.mode === 'prototype' ||
    freshness?.source === 'prototype' ||
    featured.some((item) => item.isPrototype) ||
    shelves.some((shelf) => shelf.items.some((item) => item.isPrototype));

  const carouselItems: readonly MediaCarouselItem[] = deduplicateCatalogItems(featured).map(
    (item) => {
      const overview = resolveMediaOverview(item.overview, contentLanguage, uiLanguage);
      const primaryGenre = item.genres[0];
      const subtitle =
        primaryGenre !== undefined && primaryGenre.length > 0 ? primaryGenre : overview;
      return {
        id: item.id,
        title: resolveMediaTitle(item.titles, contentLanguage, {
          kind: item.kind,
          aliases: item.aliases,
        }),
        subtitle,
        overview,
        genres: item.genres.slice(0, 3),
        posterUrl: item.posterUrl,
        kind: item.kind,
        imageUrl: item.backdropUrl ?? item.posterUrl,
        releaseYear: item.releaseYear,
        badgeLabel: t('catalog:home.featuredBadge'),
        isPrototype: item.isPrototype,
        sourceRating: item.sourceRating,
      };
    },
  );

  useEffect(() => {
    if (isNoStore || featured.length === 0 || typeof Image.prefetch !== 'function') {
      return;
    }
    const urls = Array.from(
      new Set(
        featured
          .slice(0, 3)
          .flatMap((item) => [item.backdropUrl, item.posterUrl])
          .filter((url): url is string => url !== null && url.length > 0),
      ),
    );
    if (urls.length === 0) {
      return;
    }
    void Image.prefetch(urls).catch(() => undefined);
  }, [featured, isNoStore]);

  const continueCardWidth = layout.resumeCardWidth;

  const handleRefresh = useCallback(() => {
    void Promise.all([
      refetch(),
      continueTracking.refresh(),
      trackedLibrary.refresh(),
      releaseReminders.refresh(),
    ]);
  }, [continueTracking, refetch, releaseReminders, trackedLibrary]);

  const handleSelectCarousel = useCallback(
    (item: MediaCarouselItem) => {
      onOpenMedia(item.id);
    },
    [onOpenMedia],
  );

  const formatQuickActionLabel = useCallback(
    (descriptor: QuickProgressActionDescriptor): string => {
      switch (descriptor.kind) {
        case 'completeMovie':
          return t('catalog:home.continueMarkWatched', { defaultValue: 'Mark watched' });
        case 'completeEpisode':
          if (descriptor.seasonNumber !== null) {
            return t('catalog:home.continueMarkEpisode', {
              season: descriptor.seasonNumber,
              episode: descriptor.episodeLabel,
              defaultValue: `Mark S${descriptor.seasonNumber} E${descriptor.episodeLabel}`,
            });
          }
          return t('catalog:home.continueMarkEpisodeNoSeason', {
            episode: descriptor.episodeLabel,
            defaultValue: `Mark Ep. ${descriptor.episodeLabel}`,
          });
        case 'completeChapter':
          return t('catalog:home.continueMarkChapter', {
            chapter: descriptor.chapterLabel,
            defaultValue: `Mark Ch. ${descriptor.chapterLabel}`,
          });
        case 'openEditor':
          return t('catalog:home.continueOpenEditor', { defaultValue: 'Edit progress' });
      }
    },
    [t],
  );

  const handleUndoToast = useCallback(async () => {
    const actionId = toastState.actionId;
    if (actionId === null) {
      return;
    }
    try {
      const result = await undoAction({ actionId });
      if (result.outcome === 'undone') {
        setToastState({
          visible: true,
          message: t('catalog:home.progressUndoneToast', {
            defaultValue: 'Progress undone',
          }),
          actionId: null,
        });
        return;
      }
      setToastState((prev) => ({ ...prev, visible: false, actionId: null }));
      setActionError(
        result.outcome === 'conflict' ? t('errors:conflict') : t('errors:notFound'),
      );
    } catch {
      setToastState((prev) => ({ ...prev, visible: false, actionId: null }));
      setActionError(t('errors:saveFailed'));
    }
  }, [t, toastState.actionId, undoAction]);

  const handleContinueQuickAction = useCallback(
    async (entry: UserMediaEntry) => {
      setActionError(null);
      const detail = continueDetails[entry.mediaId] ?? null;
      const units = detail?.units ?? [];
      const descriptor = resolveQuickProgressDescriptor({
        entry,
        units,
        seasons: detail?.seasons,
        unitProgress: continueTracking.unitProgress,
      });
      const actionLabel = formatQuickActionLabel(descriptor);

      if (descriptor.target.kind === 'openEditor') {
        setEditingMediaId(entry.mediaId);
        return;
      }

      try {
        if (descriptor.target.kind === 'completeMovie') {
          const movieResult = await completeMovie({
            mediaId: entry.mediaId,
            runtimeMinutes: entry.snapshotRuntimeMinutes,
            confirmResume: false,
          });
          if (movieResult === null) {
            return;
          }
          if (movieResult.outcome === 'requiresResumeConfirmation') {
            setEditingMediaId(entry.mediaId);
            return;
          }
          setToastState({
            visible: true,
            message: t('catalog:home.progressMarkedToast', {
              title: entry.snapshotTitle,
              action: actionLabel,
              defaultValue: `${entry.snapshotTitle}: ${actionLabel}`,
            }),
            actionId: movieResult.event.actionId,
          });
          return;
        }

        if (
          (descriptor.target.kind === 'completeEpisode' &&
            (units.length > 0 || entry.isManual)) ||
          descriptor.target.kind === 'completeChapterUnit'
        ) {
          const unitResult = await completeUnit({
            mediaId: entry.mediaId,
            unit: descriptor.target.unit,
            allUnits: units,
            ...(detail?.seasons !== undefined ? { seasons: detail.seasons } : {}),
            confirmResume: false,
          });
          if (unitResult === null) {
            return;
          }
          if (unitResult.outcome === 'requiresResumeConfirmation') {
            setEditingMediaId(entry.mediaId);
            return;
          }
          setToastState({
            visible: true,
            message: t('catalog:home.progressMarkedToast', {
              title: entry.snapshotTitle,
              action: actionLabel,
              defaultValue: `${entry.snapshotTitle}: ${actionLabel}`,
            }),
            actionId: unitResult.event.actionId,
          });
          if (unitResult.suggestCompletion) {
            setCompletionPromptMediaId(entry.mediaId);
          }
          return;
        }

        const incResult = await incrementProgress({
          mediaId: entry.mediaId,
          units,
          confirmResume: false,
        });
        if (incResult === null) {
          return;
        }
        if (
          incResult.outcome === 'requiresResumeConfirmation' ||
          incResult.outcome === 'openEditor' ||
          incResult.outcome === 'noEligibleUnit'
        ) {
          setEditingMediaId(entry.mediaId);
          return;
        }
        setToastState({
          visible: true,
          message: t('catalog:home.progressMarkedToast', {
            title: entry.snapshotTitle,
            action: actionLabel,
            defaultValue: `${entry.snapshotTitle}: ${actionLabel}`,
          }),
          actionId: incResult.event.actionId,
        });
        if (incResult.suggestCompletion) {
          setCompletionPromptMediaId(entry.mediaId);
        }
      } catch {
        setActionError(t('errors:saveFailed'));
      }
    },
    [
      completeMovie,
      completeUnit,
      continueDetails,
      continueTracking.unitProgress,
      formatQuickActionLabel,
      incrementProgress,
      t,
    ],
  );

  const progressTranslator = useProgressSummaryTranslator();

  const renderContinueCard = useCallback(
    ({ item }: ListRenderItemInfo<UserMediaEntry>) => {
      const progressText = formatEntryProgressText({
        entry: item,
        unitProgress: continueTracking.unitProgress,
        t: progressTranslator,
      });
      const progressPercent = computeEntryProgressPercent(item, continueTracking.unitProgress);
      const detail = continueDetails[item.mediaId] ?? null;
      const descriptor = resolveQuickProgressDescriptor({
        entry: item,
        units: detail?.units ?? [],
        seasons: detail?.seasons,
        unitProgress: continueTracking.unitProgress,
      });
      const quickActionLabel = formatQuickActionLabel(descriptor);
      const inFlight = isMediaInFlight(item.mediaId);

      return (
        <MediaCard
          id={item.mediaId}
          title={item.snapshotTitle}
          kind={item.mediaKind}
          posterUrl={item.snapshotPosterUrl}
          isManual={item.isManual}
          layout="resume"
          actionStyle="icon"
          progressText={progressText}
          progressPercent={progressPercent}
          quickActionLabel={quickActionLabel}
          quickActionAccessibilityLabel={`${quickActionLabel}: ${item.snapshotTitle}`}
          quickActionDisabled={inFlight}
          quickActionLoading={inFlight}
          noStoreImage={isNoStore}
          onQuickAction={() => {
            void handleContinueQuickAction(item);
          }}
          style={{ width: continueCardWidth }}
          onPress={() => onOpenMedia(item.mediaId)}
          testID={`home-continue-card-${item.mediaId}`}
        />
      );
    },
    [
      continueCardWidth,
      continueDetails,
      continueTracking.unitProgress,
      formatQuickActionLabel,
      handleContinueQuickAction,
      isMediaInFlight,
      isNoStore,
      onOpenMedia,
      progressTranslator,
    ],
  );

  const renderShelf = useCallback(
    ({ item: shelf, index: shelfIndex }: ListRenderItemInfo<HomeShelf>) => {
      const uniqueItems = deduplicateCatalogItems(shelf.items);
      if (uniqueItems.length === 0) {
        return null;
      }
      const shelfTitle = resolveShelfTitle(shelf, t);
      const discoverCategory: PrimaryMediaKind | 'all' = shelf.category ?? 'all';
      const isTrendingShelf =
        shelf.id === 'trending' || (shelf.sort === 'trending' && shelf.category === null);

      return (
        <View style={[styles.centeredContent, { maxWidth: layout.maxContentWidth }]}>
          <HomeShelfSection
            title={shelfTitle}
            items={uniqueItems}
            contentLanguage={contentLanguage}
            cardWidth={layout.shelfCardWidth}
            horizontalInset={layout.horizontalInset}
            contentWidth={layout.contentWidth}
            isWide={layout.isWide}
            isTrending={isTrendingShelf}
            isNoStore={isNoStore}
            isFirstShelf={shelfIndex === 0}
            onOpenMedia={onOpenMedia}
            onSeeAll={() =>
              onOpenDiscover({
                category: discoverCategory,
                sort: shelf.sort,
              })
            }
          />
        </View>
      );
    },
    [
      contentLanguage,
      isNoStore,
      layout.contentWidth,
      layout.horizontalInset,
      layout.isWide,
      layout.maxContentWidth,
      layout.shelfCardWidth,
      onOpenDiscover,
      onOpenMedia,
      t,
    ],
  );

  const isServiceUnavailable = appError?.messageKey === 'errors.catalogUnavailable';
  const resolvedErrorTitle = isServiceUnavailable
    ? t('catalog:home.serviceUnavailableTitle', {
        defaultValue: 'Catalog service unavailable',
      })
    : undefined;
  const resolvedErrorMessage =
    appError !== null
      ? (() => {
          const descriptor = resolveAppErrorTranslation(appError);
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
      : null;

  const heroHeight =
    continueTracking.entries.length > 0 ? layout.compactHeroHeight : layout.heroHeight;
  const skeletonCardCount = Math.min(
    7,
    Math.max(
      3,
      Math.floor((layout.contentWidth - layout.horizontalInset * 2) / (layout.shelfCardWidth + 12)),
    ),
  );
  const skeletonCardHeight = Math.round(layout.shelfCardWidth * 1.5) + 44;

  const listHeader = (
    <View
      style={[
        styles.centeredContent,
        { maxWidth: layout.maxContentWidth, gap: spacing.lg, paddingTop: 6 },
      ]}
    >
      <View style={{ paddingHorizontal: layout.horizontalInset }} testID="home-category-browse">
        <ChipRow accessibilityLabel={t('catalog:home.categoryBrowseLabel')}>
          <Chip
            label={t('common:mediaKinds.all')}
            iconName="compass-outline"
            selected
            onPress={() => onOpenDiscover({ category: 'all', sort: 'popular' })}
          />
          {enabledCategories.map((category) => (
            <Chip
              key={category}
              label={t(`common:mediaKinds.${category}`)}
              iconName={CATEGORY_CHIP_ICONS[category]}
              onPress={() => onOpenDiscover({ category, sort: 'popular' })}
            />
          ))}
        </ChipRow>
      </View>

      {trackedLibrary.entries.length > 0 ? (
        <View
          style={{ paddingHorizontal: layout.horizontalInset, alignItems: 'flex-start' }}
          testID="home-release-calendar-entry"
        >
          <Chip
            iconName="calendar-outline"
            label={t('catalog:releaseCalendar.openAction')}
            accessibilityLabel={t('catalog:releaseCalendar.openActionA11y')}
            onPress={() => setIsCalendarOpen(true)}
            testID="home-release-calendar-button"
          />
        </View>
      ) : null}

      {partial && failedShelfIds.length > 0 ? (
        <View style={{ paddingHorizontal: layout.horizontalInset }}>
          <ErrorBanner
            tone="warning"
            message={t('common:states.partialNotice')}
            onRetry={() => void refetch()}
          />
        </View>
      ) : null}

      {actionError !== null ? (
        <View style={{ paddingHorizontal: layout.horizontalInset }}>
          <ErrorBanner
            tone="danger"
            message={actionError}
            onDismiss={() => setActionError(null)}
          />
        </View>
      ) : null}

      {continueTracking.entries.length > 0 ? (
        <View style={{ gap: 11 }} testID="home-continue-shelf">
          <SectionHeader
            title={t('catalog:home.continueTracking')}
            {...(onOpenLibrary !== undefined
              ? {
                  actionLabel: t('catalog:home.listLink'),
                  onAction: onOpenLibrary,
                  actionIconName: CHEVRON_FORWARD_ICON,
                }
              : {})}
            style={{ paddingHorizontal: layout.horizontalInset }}
          />
          <FlatList
            data={continueTracking.entries}
            keyExtractor={(entry) => entry.id}
            renderItem={renderContinueCard}
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{
              paddingHorizontal: layout.horizontalInset,
              gap: layout.isWide ? 14 : 10,
            }}
          />
        </View>
      ) : null}

      {isLoading && carouselItems.length === 0 ? (
        <View style={{ paddingHorizontal: layout.horizontalInset }}>
          <Skeleton width="100%" height={heroHeight} radius={radii.lg} />
        </View>
      ) : carouselItems.length > 0 ? (
        <MediaCarousel
          items={carouselItems}
          onSelectItem={handleSelectCarousel}
          inspectLabel={t('catalog:home.inspectAction')}
          secondaryActionLabel={t('catalog:home.exploreCatalogAction')}
          onSecondaryAction={() => onOpenDiscover({ category: 'all', sort: 'trending' })}
          containerWidth={layout.contentWidth}
          horizontalInset={layout.horizontalInset}
          height={heroHeight}
          noStore={isNoStore}
          compact={continueTracking.entries.length > 0}
        />
      ) : null}

      {continueTracking.entries.length === 0 ? (
        <View
          style={{ paddingHorizontal: layout.horizontalInset, gap: 11 }}
          testID="home-start-tracking"
        >
          <SectionHeader title={t('catalog:home.startTrackingTitle')} />
          <View
            style={{
              flexDirection: layout.quickLaunchColumns > 1 ? 'row' : 'column',
              gap: spacing.sm,
            }}
          >
            <ActionCard
              iconName="compass-outline"
              tone="accent"
              title={t('catalog:home.startTrackingDiscoverTitle')}
              description={t('catalog:home.startTrackingDiscoverBody')}
              onPress={() => onOpenDiscover({ category: 'all', sort: 'popular' })}
              {...(layout.quickLaunchColumns > 1 ? { style: styles.quickLaunchCard } : {})}
            />
            <ActionCard
              iconName="search-outline"
              tone="neutral"
              title={t('catalog:home.startTrackingSearchTitle')}
              description={t('catalog:home.startTrackingSearchBody')}
              onPress={onOpenSearch}
              {...(layout.quickLaunchColumns > 1 ? { style: styles.quickLaunchCard } : {})}
            />
            {onOpenLibrary !== undefined ? (
              <ActionCard
                iconName="bookmarks-outline"
                tone="neutral"
                title={t('catalog:home.startTrackingLibraryTitle')}
                description={t('catalog:home.startTrackingLibraryBody')}
                onPress={onOpenLibrary}
                {...(layout.quickLaunchColumns > 1 ? { style: styles.quickLaunchCard } : {})}
              />
            ) : null}
          </View>
        </View>
      ) : null}

      {isError && shelves.length === 0 && resolvedErrorMessage !== null ? (
        <View style={{ paddingHorizontal: layout.horizontalInset }}>
          <ErrorBanner
            tone="danger"
            {...(resolvedErrorTitle !== undefined ? { title: resolvedErrorTitle } : {})}
            message={resolvedErrorMessage}
            onRetry={() => void refetch()}
          />
        </View>
      ) : null}

      {isLoading && shelves.length === 0 ? (
        <View style={{ gap: spacing.lg, paddingHorizontal: layout.horizontalInset }}>
          {SKELETON_SHELF_KEYS.map((shelfKey) => (
            <View key={shelfKey} style={{ gap: 11 }}>
              <Skeleton width="45%" height={20} />
              <View style={[styles.skeletonRow, { gap: layout.isWide ? 14 : 10 }]}>
                {Array.from({ length: skeletonCardCount }, (_, cardIndex) => (
                  <Skeleton
                    key={`${shelfKey}-${cardIndex}`}
                    width={layout.shelfCardWidth}
                    height={skeletonCardHeight}
                    radius={radii.md}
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
      <View
        style={[
          styles.centeredContent,
          {
            maxWidth: layout.maxContentWidth,
            paddingHorizontal: layout.horizontalInset,
            paddingTop: spacing.lg,
          },
        ]}
      >
        <EmptyState
          title={t('common:states.empty')}
          primaryAction={{
            label: t('common:actions.retry'),
            onPress: () => void refetch(),
          }}
        />
      </View>
    ) : null;

  const listFooter = isPrototypeActive ? (
    <View
      style={[
        styles.centeredContent,
        {
          maxWidth: layout.maxContentWidth,
          paddingHorizontal: layout.horizontalInset,
          gap: 6,
        },
      ]}
    >
      <SectionHeader title={t('settings:creditsSection')} />
      <Text
        style={{
          color: colors.muted,
          fontSize: typography.micro.fontSize,
          lineHeight: typography.micro.lineHeight,
        }}
      >
        {t('catalog:home.catalogFootnote')}
      </Text>
    </View>
  ) : null;

  return (
    <View style={[styles.root, { backgroundColor: colors.surface }]}>
      <HeadBar
        title={t('common:appName')}
        showWordmark
        showSearchAction
        onSearchPress={onOpenSearch}
      />
      <FlatList
        data={shelves}
        keyExtractor={(shelf) => shelf.id}
        renderItem={renderShelf}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={listEmpty}
        ListFooterComponent={listFooter}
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

      <TrackingEditorSheet
        visible={editingEntry !== null}
        scopeId={scopeId}
        entry={editingEntry}
        catalogDetail={editingEntry !== null ? (continueDetails[editingEntry.mediaId] ?? null) : null}
        onClose={() => setEditingMediaId(null)}
      />

      <ReleaseCalendarSheet
        visible={isCalendarOpen}
        onClose={() => setIsCalendarOpen(false)}
        entries={trackedLibrary.entries}
        detailsByMediaId={resolvedCalendarDetails}
        reminders={releaseReminders.reminders}
        onToggleReminder={(mediaId, nextEnabled) =>
          releaseReminders.setReminder(mediaId, nextEnabled)
        }
        onOpenMedia={onOpenMedia}
        contentLanguage={contentLanguage}
      />

      <Dialog
        visible={completionPromptMediaId !== null}
        title={t('library:editor.completionSuggestionTitle')}
        description={t('library:editor.completionSuggestionBody')}
        onClose={() => setCompletionPromptMediaId(null)}
        primaryAction={{
          label: t('library:actions.markCompleted'),
          loading: isMutating,
          onPress: () => {
            if (completionPromptMediaId !== null) {
              const targetMediaId = completionPromptMediaId;
              setCompletionPromptMediaId(null);
              void updateStatus({ mediaId: targetMediaId, status: 'completed' });
            }
          },
        }}
        secondaryAction={{
          label: t('library:actions.keepCurrentStatus'),
          onPress: () => setCompletionPromptMediaId(null),
        }}
        testID="home-completion-dialog"
      />

      <Toast
        visible={toastState.visible}
        message={toastState.message}
        {...(toastState.actionId !== null
          ? {
              actionLabel: t('library:actions.undo', { defaultValue: 'Undo' }),
              onAction: () => {
                void handleUndoToast();
              },
            }
          : {})}
        onDismiss={() => setToastState((prev) => ({ ...prev, visible: false, actionId: null }))}
        testID="home-progress-toast"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  centeredContent: {
    width: '100%',
    alignSelf: 'center',
  },
  quickLaunchCard: {
    flex: 1,
  },
  skeletonRow: {
    flexDirection: 'row',
  },
});
