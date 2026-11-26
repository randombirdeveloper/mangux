import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { HeadBar } from '@/components/head-bar';
import {
  Dialog,
  EmptyState,
  ErrorBanner,
  Skeleton,
} from '@/components/ui';
import {
  useLibrary,
  useTrackProgress,
  type TrackableMediaSnapshot,
} from '@/features/library';
import { useLanguagePreferencesStore } from '@/i18n';
import { useTheme } from '@/theme';
import type {
  MediaUnit,
  TrackingStatus,
  UnitProgressRecord,
} from '@/types';
import { resolveAppErrorTranslation, useCatalogRepository } from './catalog-context';
import { DetailHero } from './detail/detail-hero';
import { DetailMetadataSection } from './detail/detail-metadata-section';
import { DetailProgressCard } from './detail/detail-progress-card';
import { DetailUnitsSection } from './detail/detail-units-section';
import { resolveMediaOverview, resolveMediaTitle } from './normalizer';
import type { CatalogRepository } from './repository';
import { useMediaDetails } from './use-media-details';

export interface MediaDetailScreenProps {
  readonly mediaId: string;
  readonly scopeId: string;
  readonly onBack: () => void;
  readonly repository?: CatalogRepository | undefined;
}

type PendingResumeAction =
  | { readonly kind: 'completeMovie' }
  | { readonly kind: 'increment' }
  | { readonly kind: 'completeUnit'; readonly unit: MediaUnit }
  | { readonly kind: 'setChapterCounter'; readonly chapterCount: number; readonly volumeCount: number }
  | { readonly kind: 'setChapterLabel'; readonly lastLabel: string; readonly volumeCount: number };

function findActiveUnitRecord(
  unitProgress: readonly UnitProgressRecord[],
  mediaId: string,
  runId: string,
  unitId: string,
): UnitProgressRecord | undefined {
  return unitProgress.find(
    (record) =>
      record.mediaId === mediaId &&
      record.runId === runId &&
      record.unitId === unitId &&
      record.undoneAt === null,
  );
}

export function MediaDetailScreen({
  mediaId,
  scopeId,
  onBack,
  repository: repositoryProp,
}: MediaDetailScreenProps): ReactElement {
  const { t } = useTranslation(['common', 'catalog', 'library', 'errors', 'navigation']);
  const { colors, radii, spacing } = useTheme();
  const contentLanguage = useLanguagePreferencesStore((state) => state.contentLanguage);
  const discoveryRegion = useLanguagePreferencesStore((state) => state.discoveryRegion);
  const uiLanguage = useLanguagePreferencesStore((state) => state.uiLanguage);

  const contextRepository = useCatalogRepository();
  const repository = repositoryProp ?? contextRepository;

  const {
    item,
    isTombstoned,
    isLoading,
    isError,
    appError,
    refetch,
  } = useMediaDetails({
    repository,
    mediaId,
    contentLanguage,
    region: discoveryRegion,
  });

  const library = useLibrary(scopeId);
  const trackProgress = useTrackProgress(scopeId);

  const entry = library.entries.find((record) => record.mediaId === mediaId) ?? null;
  const entryUnitProgress = library.unitProgress.filter(
    (record) => record.mediaId === mediaId && record.undoneAt === null,
  );

  const [posterFailed, setPosterFailed] = useState(false);
  const [showSpoilers, setShowSpoilers] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [noteDirty, setNoteDirty] = useState(false);
  const [chapterCounterDraft, setChapterCounterDraft] = useState('0');
  const [chapterLabelDraft, setChapterLabelDraft] = useState('');
  const [volumeCounterDraft, setVolumeCounterDraft] = useState('0');
  const [lastActionId, setLastActionId] = useState<string | null>(null);
  const [resumePrompt, setResumePrompt] = useState<{
    readonly status: 'paused' | 'dropped';
    readonly action: PendingResumeAction;
  } | null>(null);
  const [completionPromptVisible, setCompletionPromptVisible] = useState(false);
  const [deleteDialogVisible, setDeleteDialogVisible] = useState(false);

  useEffect(() => {
    setPosterFailed(false);
  }, [mediaId]);

  useEffect(() => {
    if (entry === null) {
      if (!noteDirty) {
        setNoteDraft('');
      }
      return;
    }
    if (!noteDirty) {
      setNoteDraft(entry.privateNote ?? '');
    }
    if (entry.chapterProgress.mode === 'counter') {
      setChapterCounterDraft(String(entry.chapterProgress.chapterCount));
      setVolumeCounterDraft(String(entry.chapterProgress.volumeCount));
    } else if (entry.chapterProgress.mode === 'label') {
      setChapterLabelDraft(entry.chapterProgress.lastLabel);
      setVolumeCounterDraft(String(entry.chapterProgress.volumeCount));
    } else {
      setVolumeCounterDraft(String(entry.chapterProgress.volumeCount));
    }
  }, [entry, noteDirty]);

  const displayTitle =
    item !== null
      ? resolveMediaTitle(item.titles, contentLanguage)
      : entry !== null
        ? entry.snapshotTitle
        : t('navigation:screens.mediaDetail');

  const displayKind = item !== null ? item.kind : entry !== null ? entry.mediaKind : null;
  const displayPoster =
    item !== null ? item.posterUrl : entry !== null ? entry.snapshotPosterUrl : null;
  const displayOverview =
    item !== null ? resolveMediaOverview(item.overview, contentLanguage, uiLanguage) : null;
  const isRemovedMetadata =
    isTombstoned || (item === null && entry !== null && !entry.isManual && appError?.kind === 'notFound');

  const buildSnapshot = useCallback((): TrackableMediaSnapshot | null => {
    if (item !== null) {
      return {
        mediaId: item.id,
        mediaKind: item.kind,
        trackingFormat: item.trackingFormat,
        title: resolveMediaTitle(item.titles, contentLanguage),
        posterUrl: item.posterUrl,
        totalUnits: item.totalUnits,
        releaseStatus: item.releaseStatus,
        runtimeMinutes: item.runtimeMinutes ?? item.averageUnitRuntimeMinutes,
        isManual: item.isManual,
      };
    }
    if (entry !== null) {
      return {
        mediaId: entry.mediaId,
        mediaKind: entry.mediaKind,
        trackingFormat: entry.trackingFormat,
        title: entry.snapshotTitle,
        posterUrl: entry.snapshotPosterUrl,
        totalUnits: entry.snapshotTotalUnits,
        releaseStatus: entry.snapshotReleaseStatus,
        runtimeMinutes: entry.snapshotRuntimeMinutes,
        isManual: entry.isManual,
      };
    }
    return null;
  }, [contentLanguage, entry, item]);

  const handleAddToList = useCallback(async () => {
    const snapshot = buildSnapshot();
    if (snapshot === null) {
      return;
    }
    try {
      const result = await trackProgress.addOrGetEntry({
        media: snapshot,
        units: item?.units ?? [],
      });
      if (result.event !== null) {
        setLastActionId(result.event.actionId);
      }
    } catch {
      return;
    }
  }, [buildSnapshot, item?.units, trackProgress]);

  const handleCompleteMovie = useCallback(
    async (confirmResume: boolean) => {
      try {
        const result = await trackProgress.completeMovie({
          mediaId,
          runtimeMinutes: item?.runtimeMinutes ?? entry?.snapshotRuntimeMinutes ?? null,
          runtimeIsEstimate: false,
          confirmResume,
        });
        if (result.outcome === 'requiresResumeConfirmation') {
          setResumePrompt({
            status: result.currentStatus,
            action: { kind: 'completeMovie' },
          });
          return;
        }
        setLastActionId(result.event.actionId);
      } catch {
        return;
      }
    },
    [entry?.snapshotRuntimeMinutes, item?.runtimeMinutes, mediaId, trackProgress],
  );

  const handleIncrement = useCallback(
    async (confirmResume: boolean) => {
      try {
        const result = await trackProgress.incrementProgress({
          mediaId,
          units: item?.units ?? [],
          confirmResume,
        });
        if (result.outcome === 'requiresResumeConfirmation') {
          setResumePrompt({
            status: result.currentStatus,
            action: { kind: 'increment' },
          });
          return;
        }
        if (result.outcome === 'applied') {
          setLastActionId(result.event.actionId);
          if (result.suggestCompletion) {
            setCompletionPromptVisible(true);
          }
        }
      } catch {
        return;
      }
    },
    [item?.units, mediaId, trackProgress],
  );

  const handleToggleUnit = useCallback(
    async (unit: MediaUnit, confirmResume: boolean) => {
      if (entry === null) {
        return;
      }
      const existing = findActiveUnitRecord(
        library.unitProgress,
        mediaId,
        entry.activeRunId,
        unit.id,
      );
      try {
        if (existing !== undefined) {
          const undoResult = await trackProgress.undoAction({ actionId: existing.actionId });
          if (undoResult.outcome === 'undone') {
            setLastActionId(null);
          }
          return;
        }
        const result = await trackProgress.completeUnit({
          mediaId,
          unit,
          allUnits: item?.units ?? [],
          confirmResume,
        });
        if (result.outcome === 'requiresResumeConfirmation') {
          setResumePrompt({
            status: result.currentStatus,
            action: { kind: 'completeUnit', unit },
          });
          return;
        }
        setLastActionId(result.event.actionId);
        if (result.suggestCompletion) {
          setCompletionPromptVisible(true);
        }
      } catch {
        return;
      }
    },
    [entry, item?.units, library.unitProgress, mediaId, trackProgress],
  );

  const handleSaveChapterCounter = useCallback(
    async (chapterCount: number, volumeCount: number, confirmResume: boolean) => {
      try {
        const result = await trackProgress.setChapterCounter({
          mediaId,
          chapterCount,
          volumeCount,
          confirmResume,
        });
        if (result.outcome === 'requiresResumeConfirmation') {
          setResumePrompt({
            status: result.currentStatus,
            action: { kind: 'setChapterCounter', chapterCount, volumeCount },
          });
          return;
        }
        setLastActionId(result.event.actionId);
        if (result.suggestCompletion) {
          setCompletionPromptVisible(true);
        }
      } catch {
        return;
      }
    },
    [mediaId, trackProgress],
  );

  const handleSaveChapterLabel = useCallback(
    async (lastLabel: string, volumeCount: number, confirmResume: boolean) => {
      const trimmed = lastLabel.trim();
      if (trimmed.length === 0) {
        return;
      }
      try {
        const result = await trackProgress.setChapterLabel({
          mediaId,
          lastLabel: trimmed,
          volumeCount,
          confirmResume,
        });
        if (result.outcome === 'requiresResumeConfirmation') {
          setResumePrompt({
            status: result.currentStatus,
            action: { kind: 'setChapterLabel', lastLabel: trimmed, volumeCount },
          });
          return;
        }
        setLastActionId(result.event.actionId);
      } catch {
        return;
      }
    },
    [mediaId, trackProgress],
  );

  const handleConfirmResume = useCallback(async () => {
    if (resumePrompt === null) {
      return;
    }
    const pending = resumePrompt.action;
    setResumePrompt(null);
    switch (pending.kind) {
      case 'completeMovie':
        await handleCompleteMovie(true);
        break;
      case 'increment':
        await handleIncrement(true);
        break;
      case 'completeUnit':
        await handleToggleUnit(pending.unit, true);
        break;
      case 'setChapterCounter':
        await handleSaveChapterCounter(pending.chapterCount, pending.volumeCount, true);
        break;
      case 'setChapterLabel':
        await handleSaveChapterLabel(pending.lastLabel, pending.volumeCount, true);
        break;
    }
  }, [
    handleCompleteMovie,
    handleIncrement,
    handleSaveChapterCounter,
    handleSaveChapterLabel,
    handleToggleUnit,
    resumePrompt,
  ]);

  const handleStatusChange = useCallback(
    async (nextStatus: TrackingStatus) => {
      try {
        const result = await trackProgress.updateStatus({
          mediaId,
          status: nextStatus,
        });
        if (result.outcome === 'applied') {
          setLastActionId(result.event.actionId);
        }
      } catch {
        return;
      }
    },
    [mediaId, trackProgress],
  );

  const handleScoreChange = useCallback(
    async (rawValue: string) => {
      const uiScore = rawValue === 'unrated' ? null : Number.parseFloat(rawValue);
      if (uiScore !== null && Number.isNaN(uiScore)) {
        return;
      }
      try {
        const result = await trackProgress.setScore({ mediaId, uiScore });
        if (result.outcome === 'applied') {
          setLastActionId(result.event.actionId);
        }
      } catch {
        return;
      }
    },
    [mediaId, trackProgress],
  );

  const handleFavoriteChange = useCallback(
    async (nextFavorite: boolean) => {
      try {
        const result = await trackProgress.setFavorite({
          mediaId,
          isFavorite: nextFavorite,
        });
        if (result.outcome === 'applied') {
          setLastActionId(result.event.actionId);
        }
      } catch {
        return;
      }
    },
    [mediaId, trackProgress],
  );

  const handleShowcaseChange = useCallback(
    async (nextShowcase: boolean) => {
      try {
        const result = await trackProgress.setShowcase({
          mediaId,
          showInShowcase: nextShowcase,
        });
        if (result.outcome === 'applied') {
          setLastActionId(result.event.actionId);
        }
      } catch {
        return;
      }
    },
    [mediaId, trackProgress],
  );

  const handleSaveNote = useCallback(async () => {
    const trimmed = noteDraft.trim();
    try {
      const result = await trackProgress.setPrivateNote({
        mediaId,
        privateNote: trimmed.length > 0 ? trimmed : null,
      });
      if (result.outcome === 'applied') {
        setNoteDirty(false);
        setLastActionId(result.event.actionId);
      }
    } catch {
      return;
    }
  }, [mediaId, noteDraft, trackProgress]);

  const handleStartRewatch = useCallback(async () => {
    try {
      const result = await trackProgress.startRewatch({ mediaId });
      if (result.outcome === 'applied') {
        setLastActionId(result.event.actionId);
      }
    } catch {
      return;
    }
  }, [mediaId, trackProgress]);

  const handleUndoLast = useCallback(async () => {
    if (lastActionId === null) {
      return;
    }
    try {
      const result = await trackProgress.undoAction({ actionId: lastActionId });
      if (result.outcome === 'undone') {
        setLastActionId(null);
      }
    } catch {
      return;
    }
  }, [lastActionId, trackProgress]);

  const handleDeleteEntry = useCallback(async () => {
    setDeleteDialogVisible(false);
    try {
      await trackProgress.deleteEntry({ mediaId });
      setLastActionId(null);
      setNoteDirty(false);
    } catch {
      return;
    }
  }, [mediaId, trackProgress]);

  const activeRunCompletedIds = new Set(
    entry !== null
      ? entryUnitProgress
          .filter((record) => record.runId === entry.activeRunId)
          .map((record) => record.unitId)
      : [],
  );

  const episodeUnits = (item?.units ?? []).filter((unit) => unit.unitType === 'episode');
  const chapterUnits = (item?.units ?? []).filter((unit) => unit.unitType === 'chapter');

  const catalogErrorMessage =
    appError !== null
      ? (() => {
          const descriptor = resolveAppErrorTranslation(appError);
          if (descriptor.key === 'rateLimitedWithRetry' && descriptor.seconds !== undefined) {
            return t('errors:rateLimitedWithRetry', { seconds: descriptor.seconds });
          }
          return t(`errors:${descriptor.key}`);
        })()
      : null;

  const mutationErrorMessage =
    trackProgress.lastError !== null
      ? t('errors:saveFailed')
      : null;

  return (
    <View style={[styles.root, { backgroundColor: colors.surface }]}>
      <HeadBar title={displayTitle} showBack onBack={onBack} />

      <ScrollView
        contentContainerStyle={{
          padding: spacing.md,
          gap: spacing.lg,
          paddingBottom: spacing.xxl,
        }}
        keyboardShouldPersistTaps="handled"
      >
        {isLoading && item === null && entry === null ? (
          <View style={{ gap: spacing.md }}>
            <Skeleton width="100%" height={220} radius={radii.lg} />
            <Skeleton width="70%" height={26} />
            <Skeleton width="100%" height={80} />
          </View>
        ) : null}

        {!isLoading && isError && item === null && entry === null && catalogErrorMessage !== null ? (
          <EmptyState
            title={t('errors:notFound')}
            description={catalogErrorMessage}
            primaryAction={{
              label: t('common:actions.retry'),
              onPress: () => void refetch(),
            }}
            secondaryAction={{
              label: t('common:actions.back'),
              onPress: onBack,
            }}
          />
        ) : null}

        {isRemovedMetadata ? (
          <ErrorBanner
            tone="warning"
            title={t('catalog:detail.removedTitle')}
            message={t('catalog:detail.removedDescription')}
          />
        ) : null}

        {item !== null || entry !== null ? (
          <>
            <DetailHero
              item={item}
              entry={entry}
              displayTitle={displayTitle}
              displayKind={displayKind}
              displayPoster={displayPoster}
              posterFailed={posterFailed}
              onPosterError={() => setPosterFailed(true)}
              uiLanguage={uiLanguage}
            />

            <DetailMetadataSection
              item={item}
              displayOverview={displayOverview}
              uiLanguage={uiLanguage}
            />

            <DetailProgressCard
              entry={entry}
              hasChapterUnits={chapterUnits.length > 0}
              activeRunCompletedCount={activeRunCompletedIds.size}
              uiLanguage={uiLanguage}
              isMutating={trackProgress.isMutating}
              mutationErrorMessage={mutationErrorMessage}
              lastActionId={lastActionId}
              noteDraft={noteDraft}
              chapterCounterDraft={chapterCounterDraft}
              chapterLabelDraft={chapterLabelDraft}
              volumeCounterDraft={volumeCounterDraft}
              onChangeNoteDraft={(nextText) => {
                setNoteDraft(nextText);
                setNoteDirty(true);
              }}
              onChangeChapterCounterDraft={setChapterCounterDraft}
              onChangeChapterLabelDraft={setChapterLabelDraft}
              onChangeVolumeCounterDraft={setVolumeCounterDraft}
              onClearError={trackProgress.clearError}
              onAddToList={() => void handleAddToList()}
              onUndoLast={() => void handleUndoLast()}
              onStatusChange={(nextStatus) => void handleStatusChange(nextStatus)}
              onCompleteMovie={() => void handleCompleteMovie(false)}
              onIncrement={() => void handleIncrement(false)}
              onStartRewatch={() => void handleStartRewatch()}
              onSaveChapterCounter={(chapterCount, volumeCount) =>
                void handleSaveChapterCounter(chapterCount, volumeCount, false)
              }
              onSaveChapterLabel={(lastLabel, volumeCount) =>
                void handleSaveChapterLabel(lastLabel, volumeCount, false)
              }
              onScoreChange={(nextVal) => void handleScoreChange(nextVal)}
              onFavoriteChange={(nextVal) => void handleFavoriteChange(nextVal)}
              onShowcaseChange={(nextVal) => void handleShowcaseChange(nextVal)}
              onSaveNote={() => void handleSaveNote()}
              onRequestDelete={() => setDeleteDialogVisible(true)}
            />

            <DetailUnitsSection
              episodeUnits={episodeUnits}
              chapterUnits={chapterUnits}
              activeRunCompletedIds={activeRunCompletedIds}
              showSpoilers={showSpoilers}
              onToggleSpoilers={setShowSpoilers}
              canToggleUnits={entry !== null}
              isMutating={trackProgress.isMutating}
              onToggleUnit={(unit) => void handleToggleUnit(unit, false)}
              uiLanguage={uiLanguage}
            />
          </>
        ) : null}
      </ScrollView>

      <Dialog
        visible={resumePrompt !== null}
        title={t('library:editor.resumePromptTitle')}
        description={
          resumePrompt !== null
            ? t('library:editor.resumePromptBody', {
                status: t(`library:statuses.${resumePrompt.status}`),
              })
            : ''
        }
        onClose={() => setResumePrompt(null)}
        primaryAction={{
          label: t('library:actions.resumeTracking'),
          onPress: () => void handleConfirmResume(),
        }}
        secondaryAction={{
          label: t('common:actions.cancel'),
          onPress: () => setResumePrompt(null),
        }}
      />

      <Dialog
        visible={completionPromptVisible}
        title={t('library:editor.completionSuggestionTitle')}
        description={t('library:editor.completionSuggestionBody')}
        onClose={() => setCompletionPromptVisible(false)}
        primaryAction={{
          label: t('library:actions.markCompleted'),
          onPress: () => {
            setCompletionPromptVisible(false);
            void handleStatusChange('completed');
          },
        }}
        secondaryAction={{
          label: t('library:actions.keepCurrentStatus'),
          onPress: () => setCompletionPromptVisible(false),
        }}
      />

      <Dialog
        visible={deleteDialogVisible}
        title={t('library:editor.deleteConfirmTitle')}
        description={t('library:editor.deleteConfirmBody')}
        onClose={() => setDeleteDialogVisible(false)}
        primaryAction={{
          label: t('common:actions.delete'),
          destructive: true,
          onPress: () => void handleDeleteEntry(),
        }}
        secondaryAction={{
          label: t('common:actions.cancel'),
          onPress: () => setDeleteDialogVisible(false),
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});
