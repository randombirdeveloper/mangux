import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { HeadBar } from '@/components/head-bar';
import { MediaCard } from '@/components/media-card';
import {
  Button,
  Chip,
  ChipRow,
  Dialog,
  EmptyState,
  ErrorBanner,
  IconButton,
  SectionHeader,
  Sheet,
  Skeleton,
  TextInput,
  Toast,
  type BadgeTone,
  type SelectOption,
  type TabOption,
} from '@/components/ui';
import { isPressableHovered, useTheme } from '@/theme';
import type {
  CatalogMediaDetail,
  MediaUnit,
  PrimaryMediaKind,
  TrackingStatus,
  UnitProgressRecord,
  UserMediaEntry,
} from '@/types';

import { ConflictResolutionModal } from './conflict-resolution-modal';
import { ManualMediaModal } from './manual-media-modal';
import {
  computeEntryProgressPercent,
  formatEntryProgressText,
} from './progress-summary';
import { useSyncStore } from './sync-store';
import { TrackingEditorSheet } from './tracking-editor-sheet';
import type { ConflictResolutionChoice, EntryConflictRecord } from './types';
import {
  useLibrary,
  useLibraryOutboxSummary,
  useLibraryRepository,
} from './use-library';
import {
  resolveQuickProgressDescriptor,
  useProgressSummaryTranslator,
  useTrackProgress,
  type QuickProgressActionDescriptor,
} from './use-track-progress';

export interface LibraryScreenProps {
  readonly scopeId: string;
  readonly isGuest: boolean;
  readonly isReauthRequired?: boolean;
  readonly initialOpenManualAdd?: boolean;
  readonly initialManualTitle?: string;
  readonly initialManualNonce?: string;
  readonly onOpenMedia: (mediaId: string) => void;
  readonly onOpenDiscover?: () => void;
  readonly onOpenSearch: () => void;
  readonly onOpenSignIn: () => void;
  readonly onOpenTierLists?: () => void;
  readonly getUnitsForMedia?: (mediaId: string) => readonly MediaUnit[];
  readonly getCatalogDetail?: (mediaId: string) => CatalogMediaDetail | null;
  readonly onPrefetchCatalogDetails?: (mediaIds: readonly string[]) => void;
}

type StatusFilterValue = 'all' | TrackingStatus;
type CategoryFilterValue = 'all' | PrimaryMediaKind;
type LibrarySortValue = 'updatedAt' | 'title' | 'rating';
type SmartFilterValue = 'none' | 'unfinished' | 'stale';

const FIRST_LOCAL_RECORD_NOTICE_FLAG = 'first_local_record_notice_seen';

const STATUS_FILTER_VALUES: readonly StatusFilterValue[] = [
  'all',
  'inProgress',
  'planned',
  'completed',
  'paused',
  'dropped',
];

const CATEGORY_FILTER_VALUES: readonly CategoryFilterValue[] = [
  'all',
  'movie',
  'series',
  'anime',
  'manga',
  'manhwa',
];

const SORT_VALUES: readonly LibrarySortValue[] = ['updatedAt', 'title', 'rating'];

interface ResumePromptState {
  readonly entry: UserMediaEntry;
  readonly currentStatus: 'paused' | 'dropped';
}

interface ToastState {
  readonly visible: boolean;
  readonly message: string;
  readonly actionId: string | null;
}

export function LibraryScreen({
  scopeId,
  isGuest,
  isReauthRequired = false,
  initialOpenManualAdd = false,
  initialManualTitle,
  initialManualNonce,
  onOpenMedia,
  onOpenDiscover,
  onOpenSearch,
  onOpenSignIn,
  onOpenTierLists,
  getUnitsForMedia,
  getCatalogDetail,
  onPrefetchCatalogDetails,
}: LibraryScreenProps): ReactElement {
  const { t } = useTranslation([
    'library',
    'common',
    'catalog',
    'auth',
    'navigation',
    'errors',
    'tierLists',
  ]);
  const { colors, spacing, typography, highContrast } = useTheme();
  const repository = useLibraryRepository();

  const [statusFilter, setStatusFilter] = useState<StatusFilterValue>('all');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilterValue>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<LibrarySortValue>('updatedAt');
  const [filterSheetVisible, setFilterSheetVisible] = useState(false);
  const [smartFilter, setSmartFilter] = useState<SmartFilterValue>('none');

  const trimmedSearch = searchQuery.trim();
  const hasActiveFilter =
    statusFilter !== 'all' || categoryFilter !== 'all' || trimmedSearch.length > 0 || smartFilter !== 'none';
  const activeFilterCount =
    Number(categoryFilter !== 'all') + Number(sortBy !== 'updatedAt') +
    Number(statusFilter === 'paused' || statusFilter === 'dropped') + Number(smartFilter !== 'none');

  const {
    entries,
    unitProgress,
    conflictsByMediaId,
    pendingOutboxCount,
    isLoading,
    error,
    refresh,
  } = useLibrary(scopeId, {
    ...(statusFilter !== 'all' && smartFilter === 'none' ? { status: statusFilter } : {}),
    ...(categoryFilter !== 'all' ? { mediaKind: categoryFilter } : {}),
    ...(trimmedSearch.length > 0 ? { searchQuery: trimmedSearch } : {}),
    sortBy,
  });

  const visibleEntries = useMemo(() => {
    if (smartFilter === 'none') {
      return entries;
    }
    const staleBefore = Date.now() - 30 * 24 * 60 * 60 * 1000;
    return entries.filter((entry) => {
      if (smartFilter === 'unfinished') {
        return entry.status === 'inProgress' || entry.status === 'paused';
      }
      if (entry.status !== 'inProgress' && entry.status !== 'paused') {
        return false;
      }
      const updatedAt = Date.parse(entry.updatedAt);
      const lastProgress = Date.parse(entry.lastProgressAt ?? entry.updatedAt);
      return Math.max(updatedAt, lastProgress) < staleBefore;
    });
  }, [entries, smartFilter]);

  const { summary: outboxSummary } = useLibraryOutboxSummary(scopeId);
  const syncStatus = useSyncStore((state) => state.status);
  const syncPendingCount = useSyncStore((state) => state.pendingCount);
  const syncFailedCount = useSyncStore((state) => state.failedCount);
  const syncConflictCount = useSyncStore((state) => state.conflictCount);
  const triggerManualSync = useSyncStore((state) => state.triggerManualSync);

  const {
    completeMovie,
    completeUnit,
    incrementProgress,
    updateStatus,
    undoAction,
    resolveEntryConflict,
    isMediaInFlight,
    isMutating,
  } = useTrackProgress(scopeId);

  const [manualModalVisible, setManualModalVisible] = useState(initialOpenManualAdd);
  const [editingMediaId, setEditingMediaId] = useState<string | null>(null);
  const [activeConflict, setActiveConflict] = useState<EntryConflictRecord | null>(null);
  const [resumePrompt, setResumePrompt] = useState<ResumePromptState | null>(null);
  const [completionPromptMediaId, setCompletionPromptMediaId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [firstRecordNoticeVisible, setFirstRecordNoticeVisible] = useState(false);
  const [toastState, setToastState] = useState<ToastState>({
    visible: false,
    message: '',
    actionId: null,
  });

  useEffect(() => {
    if (initialOpenManualAdd) {
      setManualModalVisible(true);
    }
  }, [initialOpenManualAdd, initialManualNonce]);

  useEffect(() => {
    if (!isGuest || entries.length === 0) {
      setFirstRecordNoticeVisible(false);
      return;
    }
    let active = true;
    const checkNoticeFlag = async (): Promise<void> => {
      try {
        await repository.initialize();
        const seen = await repository.getLocalMetaFlag(FIRST_LOCAL_RECORD_NOTICE_FLAG);
        if (active) {
          setFirstRecordNoticeVisible(seen === null);
        }
      } catch {
        return;
      }
    };
    void checkNoticeFlag();
    return () => {
      active = false;
    };
  }, [entries.length, isGuest, repository]);

  useEffect(() => {
    if (onPrefetchCatalogDetails === undefined || entries.length === 0) {
      return;
    }
    const targetIds = entries
      .filter(
        (entry) =>
          !entry.isManual &&
          entry.trackingFormat !== 'movie' &&
          !(entry.trackingFormat === 'chapter' && entry.chapterProgress.mode === 'label'),
      )
      .map((entry) => entry.mediaId);
    if (targetIds.length > 0) {
      onPrefetchCatalogDetails(targetIds);
    }
  }, [entries, onPrefetchCatalogDetails]);

  const progressByMedia = useMemo(() => {
    const map = new Map<string, UnitProgressRecord[]>();
    for (const record of unitProgress) {
      if (record.undoneAt !== null) {
        continue;
      }
      const existing = map.get(record.mediaId);
      if (existing !== undefined) {
        existing.push(record);
      } else {
        map.set(record.mediaId, [record]);
      }
    }
    return map;
  }, [unitProgress]);

  const inProgressCount = useMemo(
    () => entries.filter((entry) => entry.status === 'inProgress').length,
    [entries],
  );

  const statusTabOptions: readonly TabOption<StatusFilterValue>[] = useMemo(() => {
    const counts: Record<StatusFilterValue, number> = {
      all: entries.length,
      inProgress: 0,
      planned: 0,
      completed: 0,
      paused: 0,
      dropped: 0,
    };
    for (const entry of entries) {
      counts[entry.status] += 1;
    }
    const showAllCounts = statusFilter === 'all';
    return STATUS_FILTER_VALUES.map((status) => {
      const count = counts[status];
      const includeBadge =
        (showAllCounts && (status === 'all' || count > 0)) ||
        (status === statusFilter && count > 0);
      return {
        value: status,
        label: t(`library:statusesShort.${status}`),
        ...(includeBadge ? { badgeCount: count } : {}),
      };
    });
  }, [entries, statusFilter, t]);

  const categoryTabOptions: readonly TabOption<CategoryFilterValue>[] = useMemo(
    () =>
      CATEGORY_FILTER_VALUES.map((category) => ({
        value: category,
        label: t(`common:mediaKinds.${category}`),
      })),
    [t],
  );

  const sortOptions: readonly SelectOption<LibrarySortValue>[] = useMemo(
    () =>
      SORT_VALUES.map((sortValue) => ({
        value: sortValue,
        label: t(`library:sort.${sortValue}`),
      })),
    [t],
  );


  const editingEntry = useMemo(
    () =>
      editingMediaId !== null
        ? entries.find((e) => e.mediaId === editingMediaId) ?? null
        : null,
    [entries, editingMediaId],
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

  const progressTranslator = useProgressSummaryTranslator();

  const formatEntryProgress = useCallback(
    (entry: UserMediaEntry): string => {
      const records = progressByMedia.get(entry.mediaId) ?? [];
      return formatEntryProgressText({
        entry,
        unitProgress: records,
        t: progressTranslator,
      });
    },
    [progressByMedia, progressTranslator],
  );

  const showProgressToast = useCallback(
    (title: string, actionLabel: string, actionId: string) => {
      setToastState({
        visible: true,
        message: t('catalog:home.progressMarkedToast', {
          title,
          action: actionLabel,
          defaultValue: `${title}: ${actionLabel}`,
        }),
        actionId,
      });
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

  const executeQuickAction = useCallback(
    async (entry: UserMediaEntry, confirmResume: boolean): Promise<void> => {
      setActionError(null);
      const catalogDetail = getCatalogDetail !== undefined ? getCatalogDetail(entry.mediaId) : null;
      const suppliedUnits =
        catalogDetail !== null
          ? catalogDetail.units
          : getUnitsForMedia !== undefined
            ? getUnitsForMedia(entry.mediaId)
            : [];
      const entryRecords = progressByMedia.get(entry.mediaId) ?? [];
      const descriptor = resolveQuickProgressDescriptor({
        entry,
        units: suppliedUnits,
        seasons: catalogDetail?.seasons,
        unitProgress: entryRecords,
      });
      const actionLabel = formatQuickActionLabel(descriptor);

      try {
        if (descriptor.target.kind === 'openEditor') {
          if (descriptor.target.reason === 'needsResumeConfirmation' && !confirmResume) {
            if (entry.status === 'paused' || entry.status === 'dropped') {
              setResumePrompt({ entry, currentStatus: entry.status });
            }
            return;
          }
          if (descriptor.target.reason !== 'needsResumeConfirmation') {
            setEditingMediaId(entry.mediaId);
            return;
          }
        }

        if (entry.trackingFormat === 'movie') {
          const movieResult = await completeMovie({
            mediaId: entry.mediaId,
            confirmResume,
          });
          if (movieResult === null) {
            return;
          }
          if (movieResult.outcome === 'requiresResumeConfirmation') {
            setResumePrompt({ entry, currentStatus: movieResult.currentStatus });
            return;
          }
          showProgressToast(entry.snapshotTitle, actionLabel, movieResult.event.actionId);
          return;
        }

        if (
          (descriptor.target.kind === 'completeEpisode' &&
            (suppliedUnits.length > 0 || entry.isManual)) ||
          descriptor.target.kind === 'completeChapterUnit'
        ) {
          const unitResult = await completeUnit({
            mediaId: entry.mediaId,
            unit: descriptor.target.unit,
            allUnits: suppliedUnits,
            ...(catalogDetail?.seasons !== undefined ? { seasons: catalogDetail.seasons } : {}),
            confirmResume,
          });
          if (unitResult === null) {
            return;
          }
          if (unitResult.outcome === 'requiresResumeConfirmation') {
            setResumePrompt({ entry, currentStatus: unitResult.currentStatus });
            return;
          }
          showProgressToast(entry.snapshotTitle, actionLabel, unitResult.event.actionId);
          if (unitResult.suggestCompletion) {
            setCompletionPromptMediaId(entry.mediaId);
          }
          return;
        }

        const incResult = await incrementProgress({
          mediaId: entry.mediaId,
          units: suppliedUnits,
          confirmResume,
        });
        if (incResult === null) {
          return;
        }
        if (incResult.outcome === 'requiresResumeConfirmation') {
          setResumePrompt({ entry, currentStatus: incResult.currentStatus });
          return;
        }
        if (incResult.outcome === 'openEditor') {
          setEditingMediaId(entry.mediaId);
          return;
        }
        if (incResult.outcome === 'noEligibleUnit') {
          setEditingMediaId(entry.mediaId);
          return;
        }
        showProgressToast(entry.snapshotTitle, actionLabel, incResult.event.actionId);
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
      formatQuickActionLabel,
      getCatalogDetail,
      getUnitsForMedia,
      incrementProgress,
      progressByMedia,
      showProgressToast,
      t,
    ],
  );

  const handleDismissFirstRecordNotice = useCallback(async (): Promise<void> => {
    setFirstRecordNoticeVisible(false);
    try {
      await repository.initialize();
      await repository.setLocalMetaFlag(FIRST_LOCAL_RECORD_NOTICE_FLAG, '1');
    } catch {
      return;
    }
  }, [repository]);

  const handleResolveConflict = useCallback(
    async (choice: ConflictResolutionChoice): Promise<void> => {
      if (activeConflict === null) {
        return;
      }
      await resolveEntryConflict(activeConflict.mediaId, choice);
      setActiveConflict(null);
    },
    [activeConflict, resolveEntryConflict],
  );

  const renderEntryItem = useCallback(
    ({ item }: { readonly item: UserMediaEntry }): ReactElement => {
      const conflictRecord = conflictsByMediaId[item.mediaId] ?? null;
      const syncBadgeLabel =
        item.syncState === 'conflict'
          ? t('common:states.conflict')
          : item.syncState === 'pending'
            ? t('common:states.pendingSync')
            : null;
      const syncBadgeTone: BadgeTone = item.syncState === 'conflict' ? 'danger' : 'warning';

      const entryRecords = progressByMedia.get(item.mediaId) ?? [];
      const catalogDetail = getCatalogDetail !== undefined ? getCatalogDetail(item.mediaId) : null;
      const units =
        catalogDetail !== null
          ? catalogDetail.units
          : getUnitsForMedia !== undefined
            ? getUnitsForMedia(item.mediaId)
            : [];
      const descriptor = resolveQuickProgressDescriptor({
        entry: item,
        units,
        seasons: catalogDetail?.seasons,
        unitProgress: entryRecords,
      });
      const quickActionLabel = formatQuickActionLabel(descriptor);
      const quickActionA11y = `${quickActionLabel}: ${item.snapshotTitle}`;
      const isInFlight = isMediaInFlight(item.mediaId);
      const isCompletedMovie = item.trackingFormat === 'movie' && item.status === 'completed';
      const progressPercent = computeEntryProgressPercent(item, entryRecords);

      return (
        <MediaCard
          id={item.mediaId}
          title={item.snapshotTitle}
          kind={item.mediaKind}
          posterUrl={item.snapshotPosterUrl}
          isManual={item.isManual}
          layout="horizontal"
          actionStyle="icon"
          progressPercent={progressPercent}
          progressText={formatEntryProgress(item)}
          syncBadgeLabel={syncBadgeLabel}
          syncBadgeTone={syncBadgeTone}
          onPress={() => onOpenMedia(item.mediaId)}
          rightSlot={
            <View style={styles.rowTrailing}>
              {conflictRecord !== null ? (
                <Button
                  label={t('library:actions.resolveConflict')}
                  onPress={() => setActiveConflict(conflictRecord)}
                  variant="danger"
                  size="sm"
                  testID={`library-conflict-${item.mediaId}`}
                />
              ) : null}
              <IconButton
                iconName="ellipsis-horizontal"
                variant="flat"
                size="sm"
                onPress={() => setEditingMediaId(item.mediaId)}
                accessibilityLabel={`${t('library:actions.editEntry')}: ${item.snapshotTitle}`}
                testID={`library-edit-${item.mediaId}`}
              />
              {isCompletedMovie ? (
                <IconButton
                  iconName="checkmark"
                  variant="flat"
                  size="sm"
                  onPress={() => onOpenMedia(item.mediaId)}
                  accessibilityLabel={quickActionA11y}
                  testID={`library-card-${item.mediaId}-quick-action`}
                />
              ) : (
                <IconButton
                  iconName={isInFlight ? 'ellipsis-horizontal' : 'add'}
                  variant="tinted"
                  size="sm"
                  disabled={isInFlight}
                  onPress={() => {
                    void executeQuickAction(item, false);
                  }}
                  accessibilityLabel={quickActionA11y}
                  testID={`library-card-${item.mediaId}-quick-action`}
                />
              )}
            </View>
          }
          testID={`library-card-${item.mediaId}`}
        />
      );
    },
    [
      conflictsByMediaId,
      executeQuickAction,
      formatEntryProgress,
      formatQuickActionLabel,
      getCatalogDetail,
      getUnitsForMedia,
      isMediaInFlight,
      onOpenMedia,
      progressByMedia,
      t,
    ],
  );

  const effectivePendingCount = Math.max(
    syncPendingCount,
    outboxSummary.pendingCount,
    pendingOutboxCount,
  );
  const effectiveFailedCount = Math.max(syncFailedCount, outboxSummary.failedCount);
  const effectiveConflictCount = Math.max(syncConflictCount, outboxSummary.conflictCount);

  const showListControls = entries.length > 0 || hasActiveFilter;

  const listHeader = (
    <View style={styles.headerContainer}>
      <View style={styles.leadBlock}>
        <View style={styles.leadRow}>
          <Text
            accessibilityRole="header"
            style={{
              color: colors.text,
              fontSize: typography.headline.fontSize,
              lineHeight: typography.headline.lineHeight,
              fontWeight: typography.headline.fontWeight,
              letterSpacing: -1.4,
              flex: 1,
            }}
            numberOfLines={1}
          >
            {t('library:title')}
          </Text>
          <IconButton
            iconName="add"
            variant="tinted"
            onPress={() => setManualModalVisible(true)}
            accessibilityLabel={t('library:actions.addManual')}
            testID="library-manual-add-button"
          />
          {onOpenTierLists !== undefined ? (
            <IconButton iconName="bar-chart-outline" variant="tinted" onPress={onOpenTierLists}
              accessibilityLabel={t('library:tierListsCardTitle')} testID="library-tier-lists-button" />
          ) : null}
        </View>
        {entries.length > 0 ? (
          <Text
            style={{
              color: colors.muted,
              fontSize: typography.micro.fontSize,
              lineHeight: typography.micro.lineHeight,
            }}
          >
            {t('library:summaryLine', {
              total: entries.length,
              inProgress: inProgressCount,
            })}
          </Text>
        ) : null}
      </View>

      {isReauthRequired ? (
        <ErrorBanner
          tone="warning"
          message={t('library:sync.reauthRequired')}
          retryLabel={t('library:actions.signInAgain')}
          onRetry={onOpenSignIn}
          testID="library-reauth-banner"
        />
      ) : isGuest && !firstRecordNoticeVisible ? (
        <View
          testID="library-guest-banner"
          style={[
            styles.compactCard,
            {
              backgroundColor: colors.bannerBg,
              borderColor: highContrast ? colors.border : colors.bannerBorder,
              borderWidth: highContrast ? 2 : 1,
            },
          ]}
        >
          <Text
            style={{
              color: colors.text,
              fontSize: typography.micro.fontSize,
              lineHeight: typography.micro.lineHeight,
            }}
          >
            {t('library:guestBanner')}
          </Text>
          <View style={styles.bannerActions}>
            <Button
              label={t('auth:signIn.submit')}
              onPress={onOpenSignIn}
              variant="primary"
              size="sm"
              testID="library-guest-sign-in-button"
            />
          </View>
        </View>
      ) : null}

      {isGuest && firstRecordNoticeVisible ? (
        <View
          testID="library-first-record-notice"
          style={[
            styles.compactCard,
            {
              backgroundColor: colors.surfaceRaised,
              borderColor: highContrast ? colors.focus : colors.accentSoftBorder,
              borderWidth: highContrast ? 2 : 1,
            },
          ]}
        >
          <Text
            style={{
              color: colors.text,
              fontSize: typography.caption.fontSize + 1,
              lineHeight: typography.caption.lineHeight,
              fontWeight: '700',
            }}
          >
            {t('library:firstRecordNoticeTitle')}
          </Text>
          <Text
            style={{
              color: colors.muted,
              fontSize: typography.micro.fontSize,
              lineHeight: typography.micro.lineHeight,
            }}
          >
            {t('library:firstRecordNoticeBody')}
          </Text>
          <View style={styles.bannerActions}>
            <Button
              label={t('auth:signIn.submit')}
              onPress={onOpenSignIn}
              size="sm"
              testID="library-guest-sign-in-button"
            />
            <Button
              label={t('library:firstRecordNoticeDismiss')}
              onPress={() => {
                void handleDismissFirstRecordNotice();
              }}
              variant="outline"
              size="sm"
              testID="library-first-record-notice-dismiss"
            />
          </View>
        </View>
      ) : null}

      {!isGuest && !isReauthRequired && syncStatus === 'syncing' ? (
        <ErrorBanner
          tone="info"
          message={t('library:sync.syncing')}
          testID="library-syncing-banner"
        />
      ) : null}

      {!isGuest && !isReauthRequired && syncStatus === 'offline' && effectivePendingCount > 0 ? (
        <ErrorBanner
          tone="warning"
          message={t('library:sync.offlinePending', { count: effectivePendingCount })}
          testID="library-offline-pending-banner"
        />
      ) : null}

      {!isGuest &&
      !isReauthRequired &&
      (syncStatus === 'error' || effectiveFailedCount > 0) ? (
        <ErrorBanner
          tone="danger"
          message={t('library:sync.retryableError')}
          retryLabel={t('library:actions.retrySync')}
          {...(triggerManualSync !== null
            ? {
                onRetry: () => {
                  void triggerManualSync();
                },
              }
            : {})}
          testID="library-sync-error-banner"
        />
      ) : null}

      {!isGuest && effectiveConflictCount > 0 ? (
        <ErrorBanner
          tone="warning"
          message={t('library:sync.conflictBanner', { count: effectiveConflictCount })}
          testID="library-sync-conflict-banner"
        />
      ) : null}

      {!isGuest &&
      !isReauthRequired &&
      syncStatus === 'idle' &&
      effectivePendingCount > 0 &&
      effectiveFailedCount === 0 ? (
        <ErrorBanner
          tone="info"
          message={t('library:pendingOutbox', { count: effectivePendingCount })}
          testID="library-pending-outbox-banner"
        />
      ) : null}

      {error !== null ? (
        <ErrorBanner
          tone="danger"
          message={t('errors:storage')}
          onRetry={() => {
            void refresh();
          }}
        />
      ) : null}

      {actionError !== null ? (
        <ErrorBanner
          tone="danger"
          message={actionError}
          onDismiss={() => setActionError(null)}
        />
      ) : null}

      <View style={styles.sectionBlock}>
        <SectionHeader
          title={t('library:myListHeading')}
          {...(showListControls
            ? {
                actionLabel: activeFilterCount > 0 ? t('library:filterCount', { count: activeFilterCount }) : t('library:filterLabel', { defaultValue: 'Filters' }),
                actionIconName: 'options-outline',
                onAction: () => setFilterSheetVisible(true),
              }
            : {})}
        />

        {showListControls ? (
          <View style={styles.controlsStack}>
            <TextInput
              label={t('library:title')}
              hideLabel
              leftIconName="search"
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder={t('library:searchPlaceholder')}
              clearable
              autoCapitalize="none"
              autoCorrect={false}
              testID="library-search-input"
            />

            <ChipRow
              accessibilityLabel={t('library:editor.statusLabel')}
              testID="library-status-tabs"
            >
              {statusTabOptions.filter((option) => option.value !== 'paused' && option.value !== 'dropped').map((option) => (
                <Chip
                  key={option.value}
                  label={option.label}
                  {...(option.badgeCount !== undefined ? { badgeCount: option.badgeCount } : {})}
                  selected={statusFilter === option.value}
                  onPress={() => { setSmartFilter('none'); setStatusFilter(option.value); }}
                  testID={`library-status-chip-${option.value}`}
                />
              ))}
            </ChipRow>

          </View>
        ) : null}
      </View>
    </View>
  );

  const emptyComponent =
    isLoading && entries.length === 0 ? (
      <View style={{ gap: spacing.sm }}>
        <Skeleton width="100%" height={76} />
        <Skeleton width="100%" height={76} />
        <Skeleton width="100%" height={76} />
      </View>
    ) : !hasActiveFilter ? (
      <EmptyState
        iconName="bookmarks-outline"
        title={t('library:emptyTitle')}
        description={t('library:emptyDescription')}
        primaryAction={{
          label: t('library:findWorkCta'),
          onPress: onOpenDiscover ?? onOpenSearch,
        }}
        secondaryAction={{
          label: t('library:actions.addManual'),
          onPress: () => setManualModalVisible(true),
        }}
        testID="library-empty-state"
      />
    ) : (
      <EmptyState
        iconName="search-outline"
        title={t('library:empty.filteredTitle')}
        description={t('library:empty.filteredDescription')}
        primaryAction={{
          label: t('common:actions.clearAll'),
          onPress: () => {
            setStatusFilter('all');
            setCategoryFilter('all');
            setSearchQuery('');
            setSmartFilter('none');
          },
        }}
        testID="library-filtered-empty-state"
      />
    );

  return (
    <View style={[styles.root, { backgroundColor: colors.surface }]} testID="library-screen">
      <HeadBar title={t('library:title')} showWordmark />

      <FlatList
        data={visibleEntries}
        keyExtractor={(item) => item.id}
        renderItem={renderEntryItem}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={emptyComponent}
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingTop: 8,
          paddingBottom: spacing.xxl * 2,
        }}
        keyboardShouldPersistTaps="handled"
      />

      <Sheet
        visible={filterSheetVisible}
        title={t('library:filterLabel', { defaultValue: 'Filters' })}
        onClose={() => setFilterSheetVisible(false)}
        testID="library-filter-sheet"
      >
        <Text style={{ color: colors.text, fontWeight: '700' }}>{t('library:manual.kindLabel')}</Text>
        <ChipRow accessibilityLabel={t('library:manual.kindLabel')} testID="library-category-tabs">
          {categoryTabOptions.map((option) => (
            <Chip key={option.value} label={option.label} selected={categoryFilter === option.value}
              onPress={() => setCategoryFilter(option.value)} testID={`library-category-chip-${option.value}`} />
          ))}
        </ChipRow>
        <Text style={{ color: colors.text, fontWeight: '700' }}>{t('library:editor.statusLabel')}</Text>
        <ChipRow accessibilityLabel={t('library:editor.statusLabel')} testID="library-extra-status-tabs">
          {statusTabOptions.filter((option) => option.value === 'paused' || option.value === 'dropped').map((option) => (
            <Chip key={option.value} label={option.label} selected={statusFilter === option.value}
              onPress={() => { setSmartFilter('none'); setStatusFilter(option.value); }} testID={`library-status-chip-${option.value}`} />
          ))}
        </ChipRow>
        <Text style={{ color: colors.text, fontWeight: '700' }}>{t('library:smartFilters.title')}</Text>
        <ChipRow accessibilityLabel={t('library:smartFilters.title')} testID="library-smart-filters">
          <Chip label={t('library:smartFilters.unfinished')} selected={smartFilter === 'unfinished'}
            onPress={() => { setSmartFilter(smartFilter === 'unfinished' ? 'none' : 'unfinished'); setStatusFilter('all'); }}
            testID="library-smart-filter-unfinished" />
          <Chip label={t('library:smartFilters.stale')} selected={smartFilter === 'stale'}
            onPress={() => { setSmartFilter(smartFilter === 'stale' ? 'none' : 'stale'); setStatusFilter('all'); }}
            testID="library-smart-filter-stale" />
        </ChipRow>
        <Text style={{ color: colors.text, fontWeight: '700' }}>{t('library:sortLabel')}</Text>
        <View style={{ gap: spacing.xs }}>
          {sortOptions.map((option) => {
            const selected = option.value === sortBy;
            return (
              <Pressable
                key={option.value}
                onPress={() => {
                  setSortBy(option.value);
                  setFilterSheetVisible(false);
                }}
                accessibilityRole="radio"
                accessibilityLabel={option.label}
                accessibilityState={{ selected }}
                testID={`library-sort-option-${option.value}`}
                style={(state) => {
                  const hovered = isPressableHovered(state);
                  return [
                    styles.sortOptionRow,
                    {
                      backgroundColor: selected
                        ? colors.accentSoft
                        : hovered
                          ? colors.surfaceOverlay
                          : colors.surfaceRaised,
                      borderColor: selected
                        ? highContrast
                          ? colors.focus
                          : colors.accentSoftBorder
                        : hovered
                          ? colors.borderHover
                          : colors.borderSubtle,
                      borderWidth: highContrast ? 2 : 1,
                    },
                  ];
                }}
              >
                <Text
                  style={{
                    color: selected ? colors.accentText : colors.text,
                    fontSize: typography.bodyStrong.fontSize,
                    lineHeight: typography.bodyStrong.lineHeight,
                    fontWeight: typography.bodyStrong.fontWeight,
                    flex: 1,
                  }}
                >
                  {option.label}
                </Text>
                {selected ? (
                  <Ionicons name="checkmark" size={19} color={colors.accentText} />
                ) : null}
              </Pressable>
            );
          })}
        </View>
        <Button label={t('common:actions.clearAll')} variant="outline" onPress={() => {
          setCategoryFilter('all');
          setStatusFilter('all');
          setSmartFilter('none');
          setSortBy('updatedAt');
          setSearchQuery('');
        }} />
      </Sheet>

      <ManualMediaModal
        visible={manualModalVisible}
        scopeId={scopeId}
        {...(initialManualTitle !== undefined ? { initialTitle: initialManualTitle } : {})}
        {...(initialManualNonce !== undefined ? { nonce: initialManualNonce } : {})}
        onClose={() => setManualModalVisible(false)}
      />

      <TrackingEditorSheet
        visible={editingEntry !== null}
        scopeId={scopeId}
        entry={editingEntry}
        catalogDetail={
          editingEntry !== null && getCatalogDetail !== undefined
            ? getCatalogDetail(editingEntry.mediaId)
            : null
        }
        onClose={() => setEditingMediaId(null)}
      />

      <ConflictResolutionModal
        visible={activeConflict !== null}
        conflict={activeConflict}
        onResolve={handleResolveConflict}
        onClose={() => setActiveConflict(null)}
      />

      <Dialog
        visible={resumePrompt !== null}
        title={t('library:editor.resumePromptTitle')}
        description={
          resumePrompt !== null
            ? t('library:editor.resumePromptBody', {
                status: t(`library:statuses.${resumePrompt.currentStatus}`),
              })
            : ''
        }
        onClose={() => setResumePrompt(null)}
        primaryAction={{
          label: t('library:actions.resumeTracking'),
          loading: isMutating,
          onPress: () => {
            if (resumePrompt !== null) {
              const target = resumePrompt.entry;
              setResumePrompt(null);
              void executeQuickAction(target, true);
            }
          },
        }}
        secondaryAction={{
          label: t('library:actions.keepCurrentStatus'),
          onPress: () => setResumePrompt(null),
        }}
        testID="library-resume-dialog"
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
        testID="library-completion-dialog"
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
        testID="library-progress-toast"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  headerContainer: {
    gap: 14,
    marginBottom: 8,
  },
  leadBlock: {
    gap: 6,
    marginBottom: 4,
  },
  leadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  compactCard: {
    width: '100%',
    borderRadius: 13,
    padding: 12,
    gap: 8,
  },
  bannerActions: {
    flexDirection: 'row',
    justifyContent: 'flex-start',
  },
  sectionBlock: {
    marginTop: 6,
    gap: 11,
  },
  controlsStack: {
    gap: 10,
  },
  rowTrailing: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sortOptionRow: {
    minHeight: 46,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
});
