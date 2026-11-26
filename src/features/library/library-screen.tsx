import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { HeadBar } from '@/components/head-bar';
import { MediaCard } from '@/components/media-card';
import {
  Button,
  Dialog,
  EmptyState,
  ErrorBanner,
  Skeleton,
  Tabs,
  type BadgeTone,
  type TabOption,
} from '@/components/ui';
import { useTheme } from '@/theme';
import type {
  MediaUnit,
  PrimaryMediaKind,
  TrackingStatus,
  UnitProgressRecord,
  UserMediaEntry,
} from '@/types';

import { ConflictResolutionModal } from './conflict-resolution-modal';
import { ManualMediaModal } from './manual-media-modal';
import { TrackingEditorSheet } from './tracking-editor-sheet';
import type { ConflictResolutionChoice, EntryConflictRecord } from './types';
import { useLibrary } from './use-library';
import { useTrackProgress } from './use-track-progress';

export interface LibraryScreenProps {
  readonly scopeId: string;
  readonly isGuest: boolean;
  readonly initialOpenManualAdd?: boolean;
  readonly initialManualTitle?: string;
  readonly onOpenMedia: (mediaId: string) => void;
  readonly onOpenSearch: () => void;
  readonly onOpenSignIn: () => void;
  readonly getUnitsForMedia?: (mediaId: string) => readonly MediaUnit[];
}

type StatusFilterValue = 'all' | TrackingStatus;
type CategoryFilterValue = 'all' | PrimaryMediaKind;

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

interface ResumePromptState {
  readonly entry: UserMediaEntry;
  readonly currentStatus: 'paused' | 'dropped';
}

function buildManualEpisodeUnits(
  entry: UserMediaEntry,
  activeRunCompletedCount: number,
): readonly MediaUnit[] {
  const targetIndex = activeRunCompletedCount + 1;
  if (entry.snapshotTotalUnits !== null && targetIndex > entry.snapshotTotalUnits) {
    return [];
  }
  const unit: MediaUnit = {
    id: `manual-ep-${targetIndex}`,
    mediaId: entry.mediaId,
    seasonId: null,
    unitType: 'episode',
    providerUnitId: null,
    numberLabel: String(targetIndex),
    sortKey: targetIndex,
    title: null,
    overview: null,
    runtimeMinutes: entry.snapshotRuntimeMinutes,
    runtimeIsEstimate: false,
    isSpecial: false,
    isReleased: true,
    releaseDate: null,
  };
  return [unit];
}

export function LibraryScreen({
  scopeId,
  isGuest,
  initialOpenManualAdd = false,
  initialManualTitle,
  onOpenMedia,
  onOpenSearch,
  onOpenSignIn,
  getUnitsForMedia,
}: LibraryScreenProps): ReactElement {
  const { t } = useTranslation(['library', 'common', 'catalog', 'auth', 'navigation', 'errors']);
  const { colors, radii, spacing, typography, highContrast } = useTheme();

  const {
    entries,
    unitProgress,
    conflictsByMediaId,
    pendingOutboxCount,
    isLoading,
    error,
    refresh,
  } = useLibrary(scopeId);
  const {
    completeMovie,
    incrementProgress,
    updateStatus,
    resolveEntryConflict,
    isMutating,
  } = useTrackProgress(scopeId);

  const [statusFilter, setStatusFilter] = useState<StatusFilterValue>('all');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilterValue>('all');
  const [manualModalVisible, setManualModalVisible] = useState(initialOpenManualAdd);
  const [editingMediaId, setEditingMediaId] = useState<string | null>(null);
  const [activeConflict, setActiveConflict] = useState<EntryConflictRecord | null>(null);
  const [resumePrompt, setResumePrompt] = useState<ResumePromptState | null>(null);
  const [completionPromptMediaId, setCompletionPromptMediaId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (initialOpenManualAdd) {
      setManualModalVisible(true);
    }
  }, [initialOpenManualAdd]);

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
    return STATUS_FILTER_VALUES.map((status) => ({
      value: status,
      label: t(`library:statuses.${status}`),
      badgeCount: counts[status],
    }));
  }, [entries, t]);

  const categoryTabOptions: readonly TabOption<CategoryFilterValue>[] = useMemo(
    () =>
      CATEGORY_FILTER_VALUES.map((category) => ({
        value: category,
        label: t(`common:mediaKinds.${category}`),
      })),
    [t],
  );

  const filteredEntries = useMemo(
    () =>
      entries.filter((entry) => {
        if (statusFilter !== 'all' && entry.status !== statusFilter) {
          return false;
        }
        if (categoryFilter !== 'all' && entry.mediaKind !== categoryFilter) {
          return false;
        }
        return true;
      }),
    [entries, statusFilter, categoryFilter],
  );

  const editingEntry = useMemo(
    () => (editingMediaId !== null ? entries.find((e) => e.mediaId === editingMediaId) ?? null : null),
    [entries, editingMediaId],
  );

  const formatEntryProgress = useCallback(
    (entry: UserMediaEntry): string => {
      const records = progressByMedia.get(entry.mediaId) ?? [];
      if (entry.trackingFormat === 'movie') {
        const movieRuns = new Set(
          records.filter((r) => r.unitType === 'movie').map((r) => r.runId),
        );
        if (movieRuns.size === 0) {
          return t('library:progress.movieUnwatched');
        }
        return t('library:progress.movieWatched', { count: movieRuns.size });
      }

      if (entry.trackingFormat === 'chapter') {
        if (entry.chapterProgress.mode === 'label') {
          return t('library:progress.chapterLabel', {
            label: entry.chapterProgress.lastLabel,
          });
        }
        const completed =
          entry.chapterProgress.mode === 'counter'
            ? entry.chapterProgress.chapterCount
            : entry.chapterProgress.completedUnitIds.length;
        if (entry.snapshotTotalUnits !== null) {
          return t('library:progress.unitOfTotal', {
            completed,
            total: entry.snapshotTotalUnits,
          });
        }
        return t('library:progress.unitUnknownTotal', { completed });
      }

      const activeRunUnits = records.filter(
        (r) => r.runId === entry.activeRunId && r.unitType === 'episode',
      );
      const completed = activeRunUnits.length;
      if (entry.snapshotTotalUnits !== null) {
        return t('library:progress.unitOfTotal', {
          completed,
          total: entry.snapshotTotalUnits,
        });
      }
      return t('library:progress.unitUnknownTotal', { completed });
    },
    [progressByMedia, t],
  );

  const executeQuickAction = useCallback(
    async (entry: UserMediaEntry, confirmResume: boolean): Promise<void> => {
      setActionError(null);
      try {
        if (entry.trackingFormat === 'movie') {
          const movieResult = await completeMovie({
            mediaId: entry.mediaId,
            confirmResume,
          });
          if (movieResult.outcome === 'requiresResumeConfirmation') {
            setResumePrompt({ entry, currentStatus: movieResult.currentStatus });
          }
          return;
        }

        const activeRecords = (progressByMedia.get(entry.mediaId) ?? []).filter(
          (r) => r.runId === entry.activeRunId,
        );
        const suppliedUnits = getUnitsForMedia !== undefined ? getUnitsForMedia(entry.mediaId) : [];
        const resolvedUnits =
          suppliedUnits.length > 0
            ? suppliedUnits
            : entry.isManual && entry.trackingFormat === 'episode'
              ? buildManualEpisodeUnits(entry, activeRecords.length)
              : [];

        const incResult = await incrementProgress({
          mediaId: entry.mediaId,
          units: resolvedUnits,
          confirmResume,
        });

        if (incResult.outcome === 'requiresResumeConfirmation') {
          setResumePrompt({ entry, currentStatus: incResult.currentStatus });
          return;
        }
        if (incResult.outcome === 'openEditor') {
          setEditingMediaId(entry.mediaId);
          return;
        }
        if (incResult.outcome === 'noEligibleUnit') {
          if (!entry.isManual && resolvedUnits.length === 0) {
            onOpenMedia(entry.mediaId);
          }
          return;
        }
        if (incResult.suggestCompletion) {
          setCompletionPromptMediaId(entry.mediaId);
        }
      } catch {
        setActionError(t('errors:saveFailed'));
      }
    },
    [completeMovie, getUnitsForMedia, incrementProgress, onOpenMedia, progressByMedia, t],
  );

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
      const quickActionLabel =
        item.trackingFormat === 'movie'
          ? t('library:actions.markWatched')
          : t('library:actions.increment');
      const quickActionA11y =
        item.trackingFormat === 'movie'
          ? t('catalog:card.completeMovieA11y', { title: item.snapshotTitle })
          : t('catalog:card.incrementA11y', { title: item.snapshotTitle });

      return (
        <View style={{ gap: spacing.xs }}>
          <MediaCard
            id={item.mediaId}
            title={item.snapshotTitle}
            kind={item.mediaKind}
            posterUrl={item.snapshotPosterUrl}
            isManual={item.isManual}
            layout="horizontal"
            statusLabel={t(`library:statuses.${item.status}`)}
            syncBadgeLabel={syncBadgeLabel}
            syncBadgeTone={syncBadgeTone}
            progressText={formatEntryProgress(item)}
            quickActionLabel={quickActionLabel}
            quickActionAccessibilityLabel={quickActionA11y}
            onQuickAction={() => {
              void executeQuickAction(item, false);
            }}
            onPress={() => onOpenMedia(item.mediaId)}
            testID={`library-card-${item.mediaId}`}
          />
          <View style={[styles.cardActionsRow, { gap: spacing.xs }]}>
            <Button
              label={t('library:actions.editEntry')}
              onPress={() => setEditingMediaId(item.mediaId)}
              variant="outline"
              size="sm"
              testID={`library-edit-${item.mediaId}`}
            />
            {conflictRecord !== null ? (
              <Button
                label={t('library:actions.resolveConflict')}
                onPress={() => setActiveConflict(conflictRecord)}
                variant="danger"
                size="sm"
                testID={`library-conflict-${item.mediaId}`}
              />
            ) : null}
          </View>
        </View>
      );
    },
    [conflictsByMediaId, executeQuickAction, formatEntryProgress, onOpenMedia, spacing.xs, t],
  );

  const listHeader = (
    <View style={{ gap: spacing.sm, marginBottom: spacing.sm }}>
      {isGuest ? (
        <View
          testID="library-guest-banner"
          style={[
            styles.guestBanner,
            {
              backgroundColor: colors.surfaceRaised,
              borderColor: colors.border,
              borderWidth: highContrast ? 2 : 1,
              borderRadius: radii.md,
              padding: spacing.md,
              gap: spacing.sm,
            },
          ]}
        >
          <Text
            style={{
              color: colors.text,
              fontSize: typography.body.fontSize,
              lineHeight: typography.body.lineHeight,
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

      {!isGuest && pendingOutboxCount > 0 ? (
        <ErrorBanner
          tone="info"
          message={t('library:pendingOutbox', { count: pendingOutboxCount })}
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

      <Tabs
        options={statusTabOptions}
        value={statusFilter}
        onChange={setStatusFilter}
        accessibilityLabel={t('library:editor.statusLabel')}
        testID="library-status-tabs"
      />

      <Tabs
        options={categoryTabOptions}
        value={categoryFilter}
        onChange={setCategoryFilter}
        accessibilityLabel={t('library:manual.kindLabel')}
        testID="library-category-tabs"
      />
    </View>
  );

  const emptyComponent =
    isLoading && entries.length === 0 ? (
      <View style={{ gap: spacing.sm }}>
        <Skeleton width="100%" height={132} />
        <Skeleton width="100%" height={132} />
        <Skeleton width="100%" height={132} />
      </View>
    ) : entries.length === 0 ? (
      <EmptyState
        title={t('library:empty.title')}
        description={t('library:empty.description')}
        primaryAction={{
          label: t('library:actions.addManual'),
          onPress: () => setManualModalVisible(true),
        }}
        secondaryAction={{
          label: t('navigation:tabs.search'),
          onPress: onOpenSearch,
        }}
        testID="library-empty-state"
      />
    ) : (
      <EmptyState
        title={t('library:empty.filteredTitle')}
        description={t('library:empty.filteredDescription')}
        primaryAction={{
          label: t('common:actions.clearAll'),
          onPress: () => {
            setStatusFilter('all');
            setCategoryFilter('all');
          },
        }}
        testID="library-filtered-empty-state"
      />
    );

  return (
    <View style={[styles.root, { backgroundColor: colors.surface }]} testID="library-screen">
      <HeadBar
        title={t('library:title')}
        showSearchAction
        onSearchPress={onOpenSearch}
        rightSlot={
          <Button
            label={t('library:actions.addManual')}
            onPress={() => setManualModalVisible(true)}
            variant="secondary"
            size="sm"
            testID="library-add-manual-button"
          />
        }
      />

      <FlatList
        data={filteredEntries}
        keyExtractor={(item) => item.id}
        renderItem={renderEntryItem}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={emptyComponent}
        contentContainerStyle={{
          padding: spacing.md,
          paddingBottom: spacing.xxl * 2,
          gap: spacing.md,
        }}
      />

      <ManualMediaModal
        visible={manualModalVisible}
        scopeId={scopeId}
        {...(initialManualTitle !== undefined ? { initialTitle: initialManualTitle } : {})}
        onClose={() => setManualModalVisible(false)}
      />

      <TrackingEditorSheet
        visible={editingEntry !== null}
        scopeId={scopeId}
        entry={editingEntry}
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
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  guestBanner: {
    width: '100%',
  },
  bannerActions: {
    flexDirection: 'row',
    justifyContent: 'flex-start',
  },
  cardActionsRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
});
