import Ionicons from '@expo/vector-icons/Ionicons';
import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { HeadBar } from '@/components/head-bar';
import {
  Button,
  Dialog,
  EmptyState,
  ErrorBanner,
  IconButton,
  SectionHeader,
  Skeleton,
  useResponsiveLayout,
} from '@/components/ui';
import { useAgePolicyStore, useAuth } from '@/features/auth';
import {
  TrackingEditorSheet,
  buildSeasonNumberMap,
  isGuestScope,
  parseEpisodePositionFromUnit,
  type TrackableMediaSnapshot,
} from '@/features/library';
import {
  useLibraryRepository,
  useMediaTrackingDetail,
} from '@/features/library/use-library';
import { useTrackProgress } from '@/features/library/use-track-progress';
import { useLanguagePreferencesStore } from '@/i18n';
import { useTheme } from '@/theme';
import type {
  MediaUnit,
  TrackingStatus,
  UnitProgressRecord,
} from '@/types';
import { resolveAppErrorTranslation, useCatalogRepository } from './catalog-context';
import { DetailCastSection } from './detail/detail-cast-section';
import { DetailHero } from './detail/detail-hero';
import { DetailMetadataSection } from './detail/detail-metadata-section';
import { resolvePreferredTrailerLanguage } from './detail/detail-presentation';
import { DetailProgressCard } from './detail/detail-progress-card';
import { DetailRatingGrid } from './detail/detail-rating-grid';
import { DetailUnitsSection } from './detail/detail-units-section';
import { TrailerPlayerSheet } from './detail/trailer-player-sheet';
import { sortTrailers } from './detail/trailer-utils';
import { resolveMediaOverview, resolveMediaTitle } from './normalizer';
import type { CatalogRepository, PersonDetailsRequest } from './repository';
import { useMediaDetails } from './use-media-details';

export interface MediaDetailScreenProps {
  readonly mediaId: string;
  readonly scopeId: string;
  readonly onBack: () => void;
  readonly onOpenAddToTierList?: (mediaId: string, title: string) => void;
  readonly onOpenPerson?: (provider: PersonDetailsRequest['provider'], personId: string) => void;
  readonly repository?: CatalogRepository | undefined;
}

const FIRST_LOCAL_RECORD_NOTICE_FLAG = 'first_local_record_notice_seen';

type PendingResumeAction =
  | { readonly kind: 'completeMovie' }
  | { readonly kind: 'increment' }
  | { readonly kind: 'completeUnit'; readonly unit: MediaUnit }
  | { readonly kind: 'markUpToUnit'; readonly unit: MediaUnit }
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
  onOpenAddToTierList,
  onOpenPerson,
  repository: repositoryProp,
}: MediaDetailScreenProps): ReactElement {
  const { t } = useTranslation([
    'common',
    'catalog',
    'library',
    'errors',
    'navigation',
    'tierLists',
  ]);
  const { colors, radii, spacing, typography, highContrast } = useTheme();
  const layout = useResponsiveLayout();
  const insets = useSafeAreaInsets();
  const contentLanguage = useLanguagePreferencesStore((state) => state.contentLanguage);
  const discoveryRegion = useLanguagePreferencesStore((state) => state.discoveryRegion);
  const uiLanguage = useLanguagePreferencesStore((state) => state.uiLanguage);

  const contextRepository = useCatalogRepository();
  const repository = repositoryProp ?? contextRepository;
  const libraryRepository = useLibraryRepository();

  const {
    item,
    isTombstoned,
    isNoStore,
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

  const { entry, unitProgress } = useMediaTrackingDetail(scopeId, mediaId);
  const trackProgress = useTrackProgress(scopeId);
  const isGuest = isGuestScope(scopeId);
  const { isAuthenticated, setSafeMode } = useAuth();
  const accountSafeModeLocked = useAgePolicyStore((state) => state.accountSafeModeLocked);
  const setGuestShowAdultContent = useAgePolicyStore((state) => state.setGuestShowAdultContent);
  const [adultUnlocking, setAdultUnlocking] = useState(false);

  const entryUnitProgress = unitProgress.filter((record) => record.undoneAt === null);

  const [posterFailed, setPosterFailed] = useState(false);
  const [showSpoilers, setShowSpoilers] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [noteDirty, setNoteDirty] = useState(false);
  const [chapterCounterDraft, setChapterCounterDraft] = useState('0');
  const [chapterLabelDraft, setChapterLabelDraft] = useState('');
  const [volumeCounterDraft, setVolumeCounterDraft] = useState('0');
  const [lastActionId, setLastActionId] = useState<string | null>(null);
  const [editorVisible, setEditorVisible] = useState(false);
  const [firstRecordNoticeVisible, setFirstRecordNoticeVisible] = useState(false);
  const [resumePrompt, setResumePrompt] = useState<{
    readonly status: 'paused' | 'dropped';
    readonly action: PendingResumeAction;
  } | null>(null);
  const [completionPromptVisible, setCompletionPromptVisible] = useState(false);
  const [deleteDialogVisible, setDeleteDialogVisible] = useState(false);
  const [trailerSheetVisible, setTrailerSheetVisible] = useState(false);
  const [episodeRatingsOpen, setEpisodeRatingsOpen] = useState(false);

  useEffect(() => {
    setPosterFailed(false);
    setTrailerSheetVisible(false);
    setEpisodeRatingsOpen(false);
  }, [mediaId]);

  const isSeriesWithSeasons =
    item !== null && item.kind === 'series' && item.seasons.length > 0;
  const canEnrichImdbRatings = isSeriesWithSeasons && item.provider === 'tmdb';

  const imdbDetailsQuery = useMediaDetails({
    repository,
    mediaId,
    contentLanguage,
    region: discoveryRegion,
    episodeRatings: 'imdb',
    enabled: episodeRatingsOpen && canEnrichImdbRatings,
  });

  const preferredTrailerLanguage = resolvePreferredTrailerLanguage(
    contentLanguage,
    uiLanguage,
  );
  const sortedTrailers = useMemo(
    () => sortTrailers(item?.trailers ?? [], preferredTrailerLanguage),
    [item?.trailers, preferredTrailerLanguage],
  );

  useEffect(() => {
    if (!isGuest || entry === null) {
      setFirstRecordNoticeVisible(false);
      return;
    }
    let active = true;
    const checkFlag = async (): Promise<void> => {
      try {
        await libraryRepository.initialize();
        const seen = await libraryRepository.getLocalMetaFlag(FIRST_LOCAL_RECORD_NOTICE_FLAG);
        if (active) {
          setFirstRecordNoticeVisible(seen === null);
        }
      } catch {
        return;
      }
    };
    void checkFlag();
    return () => {
      active = false;
    };
  }, [entry, isGuest, libraryRepository]);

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

  const handleDismissFirstRecordNotice = useCallback(async () => {
    setFirstRecordNoticeVisible(false);
    try {
      await libraryRepository.initialize();
      await libraryRepository.setLocalMetaFlag(FIRST_LOCAL_RECORD_NOTICE_FLAG, '1');
    } catch {
      return;
    }
  }, [libraryRepository]);

  const displayTitle =
    item !== null
      ? resolveMediaTitle(item.titles, contentLanguage, {
          kind: item.kind,
          aliases: item.aliases,
        })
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
  const isAgeRestricted =
    appError?.kind === 'unauthorized' &&
    appError.messageKey === 'errors:ageRestricted' &&
    item === null;

  const handleEnableAdultViewing = useCallback(async () => {
    if (adultUnlocking) {
      return;
    }
    setAdultUnlocking(true);
    try {
      if (isAuthenticated) {
        await setSafeMode(false);
      } else {
        setGuestShowAdultContent(true);
      }
      void refetch();
    } finally {
      setAdultUnlocking(false);
    }
  }, [adultUnlocking, isAuthenticated, refetch, setGuestShowAdultContent, setSafeMode]);

  const buildSnapshot = useCallback((): TrackableMediaSnapshot | null => {
    if (item !== null) {
      return {
        mediaId: item.id,
        mediaKind: item.kind,
        trackingFormat: item.trackingFormat,
        title: resolveMediaTitle(item.titles, contentLanguage, {
          kind: item.kind,
          aliases: item.aliases,
        }),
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
      if (result.created && isGuest) {
        try {
          await libraryRepository.initialize();
          const seen = await libraryRepository.getLocalMetaFlag(FIRST_LOCAL_RECORD_NOTICE_FLAG);
          if (seen === null) {
            setFirstRecordNoticeVisible(true);
          }
        } catch {
          setFirstRecordNoticeVisible(false);
        }
      }
    } catch {
      return;
    }
  }, [buildSnapshot, isGuest, item?.units, libraryRepository, trackProgress]);

  const handleCompleteMovie = useCallback(
    async (confirmResume: boolean) => {
      try {
        const result = await trackProgress.completeMovie({
          mediaId,
          runtimeMinutes: item?.runtimeMinutes ?? entry?.snapshotRuntimeMinutes ?? null,
          runtimeIsEstimate: false,
          confirmResume,
        });
        if (result === null) {
          return;
        }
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
        if (result === null) {
          return;
        }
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
        unitProgress,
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
          seasons: item?.seasons ?? [],
          confirmResume,
        });
        if (result === null) {
          return;
        }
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
    [entry, item?.units, mediaId, trackProgress, unitProgress],
  );

  const handleMarkUpToUnit = useCallback(
    async (unit: MediaUnit, confirmResume: boolean) => {
      if (entry === null) {
        return;
      }
      try {
        if (unit.unitType === 'episode') {
          const allUnits = item?.units ?? [];
          const seasons = item?.seasons ?? [];
          const seasonNumberById = buildSeasonNumberMap(seasons);
          const pos = parseEpisodePositionFromUnit(unit, seasonNumberById);
          const normalEpisodes = allUnits
            .filter((u) => u.unitType === 'episode' && !u.isSpecial && u.isReleased)
            .sort((left, right) => {
              if (left.sortKey !== right.sortKey) {
                return left.sortKey - right.sortKey;
              }
              return left.id.localeCompare(right.id);
            });
          const fallbackIndex = normalEpisodes.findIndex((u) => u.id === unit.id) + 1;
          const result = await trackProgress.setEpisodeProgress({
            mediaId,
            seasonNumber: pos?.seasonNumber ?? null,
            episodeNumber: pos?.episodeNumber ?? Math.max(1, fallbackIndex),
            units: allUnits,
            seasons,
            confirmResume,
          });
          if (result === null) {
            return;
          }
          if (result.outcome === 'requiresResumeConfirmation') {
            setResumePrompt({
              status: result.currentStatus,
              action: { kind: 'markUpToUnit', unit },
            });
            return;
          }
          setLastActionId(result.event.actionId);
          if (result.suggestCompletion) {
            setCompletionPromptVisible(true);
          }
          return;
        }

        if (unit.unitType === 'chapter') {
          const result = await trackProgress.setChapterUnits({
            mediaId,
            targetUnitId: unit.id,
            units: item?.units ?? [],
            confirmResume,
          });
          if (result === null) {
            return;
          }
          if (result.outcome === 'requiresResumeConfirmation') {
            setResumePrompt({
              status: result.currentStatus,
              action: { kind: 'markUpToUnit', unit },
            });
            return;
          }
          setLastActionId(result.event.actionId);
          if (result.suggestCompletion) {
            setCompletionPromptVisible(true);
          }
        }
      } catch {
        return;
      }
    },
    [entry, item?.seasons, item?.units, mediaId, trackProgress],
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
      case 'markUpToUnit':
        await handleMarkUpToUnit(pending.unit, true);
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
    handleMarkUpToUnit,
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

  const handleFavoritePress = useCallback(async () => {
    if (entry !== null) {
      await handleFavoriteChange(!entry.isFavorite);
      return;
    }
    const snapshot = buildSnapshot();
    if (snapshot === null) {
      return;
    }
    try {
      const addResult = await trackProgress.addOrGetEntry({
        media: snapshot,
        units: item?.units ?? [],
      });
      if (addResult.created && isGuest) {
        try {
          await libraryRepository.initialize();
          const seen = await libraryRepository.getLocalMetaFlag(FIRST_LOCAL_RECORD_NOTICE_FLAG);
          if (seen === null) {
            setFirstRecordNoticeVisible(true);
          }
        } catch {
          setFirstRecordNoticeVisible(false);
        }
      }
      const favResult = await trackProgress.setFavorite({
        mediaId,
        isFavorite: true,
      });
      if (favResult.outcome === 'applied') {
        setLastActionId(favResult.event.actionId);
      }
    } catch {
      return;
    }
  }, [
    buildSnapshot,
    entry,
    handleFavoriteChange,
    isGuest,
    item?.units,
    libraryRepository,
    mediaId,
    trackProgress,
  ]);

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

  const currentSeasonNumber = (() => {
    if (item === null || item.seasons.length === 0 || episodeUnits.length === 0) {
      return null;
    }
    const nextUncompleted = episodeUnits.find(
      (unit) => unit.seasonId !== null && !activeRunCompletedIds.has(unit.id),
    );
    const targetSeasonId = nextUncompleted?.seasonId ?? episodeUnits[0]?.seasonId ?? null;
    if (targetSeasonId === null) {
      return null;
    }
    const season = item.seasons.find((candidate) => candidate.id === targetSeasonId);
    return season?.seasonNumber ?? null;
  })();

  const catalogErrorMessage: string | null =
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

  const mutationErrorMessage =
    trackProgress.lastError !== null
      ? t('errors:saveFailed')
      : null;

  const sourceAttributionParts = [
    item?.attribution ?? null,
    item?.originCountry ?? null,
  ].filter((part): part is string => part !== null && part.length > 0);
  const personProvider = item?.provider;

  return (
    <View style={[styles.root, { backgroundColor: colors.surface }]}>
      <HeadBar
        title={t('catalog:detail.screenLabel')}
        showBack
        onBack={onBack}
        rightSlot={
          item !== null || entry !== null ? (
            <IconButton
              iconName={entry?.isFavorite ? 'heart' : 'heart-outline'}
              variant={entry?.isFavorite ? 'tinted' : 'default'}
              size="md"
              disabled={trackProgress.isMutating}
              onPress={() => void handleFavoritePress()}
              accessibilityLabel={t('common:a11y.toggleFavorite')}
              accessibilitySelected={Boolean(entry?.isFavorite)}
              testID="media-detail-favorite-button"
            />
          ) : undefined
        }
      />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={{
          width: '100%',
          maxWidth: layout.maxContentWidth,
          alignSelf: 'center',
          paddingBottom: spacing.xxl,
        }}
        keyboardShouldPersistTaps="handled"
      >
        {isLoading && item === null && entry === null ? (
          <View style={{ padding: spacing.lg, gap: spacing.md }}>
            <Skeleton width="100%" height={268} radius={radii.lg} />
            <Skeleton width="70%" height={26} />
            <Skeleton width="100%" height={80} />
          </View>
        ) : null}

        {!isLoading && isAgeRestricted ? (
          <View style={{ padding: spacing.lg }}>
            <View
              testID="media-detail-age-restricted"
              accessibilityRole="alert"
              accessible
              style={[
                styles.firstRecordCard,
                {
                  backgroundColor: colors.surfaceRaised,
                  borderColor: colors.borderSubtle,
                  borderWidth: highContrast ? 2 : 1,
                  borderRadius: radii.md,
                  padding: spacing.lg,
                  gap: spacing.sm,
                },
              ]}
            >
              <Text
                accessibilityRole="header"
                style={{
                  color: colors.text,
                  fontSize: typography.sectionTitle.fontSize,
                  lineHeight: typography.sectionTitle.lineHeight,
                  fontWeight: typography.sectionTitle.fontWeight,
                }}
              >
                {t('catalog:detail.ageRestrictedTitle')}
              </Text>
              <Text
                style={{
                  color: colors.muted,
                  fontSize: typography.body.fontSize,
                  lineHeight: typography.body.lineHeight,
                }}
              >
                {isAuthenticated && accountSafeModeLocked
                  ? t('catalog:detail.ageRestrictedLockedBody')
                  : t('catalog:detail.ageRestrictedToggleBody')}
              </Text>
              {!(isAuthenticated && accountSafeModeLocked) ? (
                <View style={styles.firstRecordActions}>
                  <Button
                    label={t('catalog:detail.ageRestrictedShowAction')}
                    variant="primary"
                    loading={adultUnlocking}
                    onPress={() => {
                      void handleEnableAdultViewing();
                    }}
                    testID="media-detail-show-adult-button"
                  />
                </View>
              ) : null}
            </View>
          </View>
        ) : null}

        {!isLoading &&
        isError &&
        !isAgeRestricted &&
        item === null &&
        entry === null &&
        catalogErrorMessage !== null ? (
          <View style={{ padding: spacing.lg }}>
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
          </View>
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
              noStore={isNoStore}
              hasTrailer={sortedTrailers.length > 0}
              onWatchTrailer={() => setTrailerSheetVisible(true)}
            />

            <View style={{ paddingHorizontal: layout.horizontalInset, paddingTop: spacing.md, gap: spacing.lg }}>
              {isRemovedMetadata ? (
                <ErrorBanner
                  tone="warning"
                  title={t('catalog:detail.removedTitle')}
                  message={t('catalog:detail.removedDescription')}
                />
              ) : null}

              {isGuest && firstRecordNoticeVisible ? (
                <View
                  testID="detail-first-record-notice"
                  style={[
                    styles.firstRecordCard,
                    {
                      backgroundColor: colors.surfaceRaised,
                      borderColor: colors.accentText,
                      borderWidth: highContrast ? 2 : 1,
                      borderRadius: radii.md,
                      padding: spacing.md,
                      gap: spacing.xs,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: colors.text,
                      fontSize: typography.bodyStrong.fontSize,
                      lineHeight: typography.bodyStrong.lineHeight,
                      fontWeight: typography.bodyStrong.fontWeight,
                    }}
                  >
                    {t('library:firstRecordNoticeTitle', {
                      defaultValue: 'First local record saved',
                    })}
                  </Text>
                  <Text
                    style={{
                      color: colors.muted,
                      fontSize: typography.caption.fontSize,
                      lineHeight: typography.caption.lineHeight,
                    }}
                  >
                    {t('library:firstRecordNoticeBody', {
                      defaultValue:
                        'This title is stored privately on your device. Sign in later to merge and sync your records.',
                    })}
                  </Text>
                  <View style={styles.firstRecordActions}>
                    <Button
                      label={t('library:firstRecordNoticeDismiss', { defaultValue: 'Got it' })}
                      onPress={() => {
                        void handleDismissFirstRecordNotice();
                      }}
                      variant="outline"
                      size="sm"
                      testID="detail-first-record-notice-dismiss"
                    />
                  </View>
                </View>
              ) : null}

              <DetailMetadataSection
                item={item}
                displayOverview={displayOverview}
                uiLanguage={uiLanguage}
              />

              <DetailCastSection
                cast={item?.cast ?? []}
                mediaKind={displayKind}
                noStore={isNoStore}
                uiLanguage={uiLanguage}
                onOpenPerson={
                  onOpenPerson !== undefined &&
                  (personProvider === 'tmdb' || personProvider === 'kitsu' || personProvider === 'prototype')
                    ? (personId) => onOpenPerson(personProvider, personId)
                    : undefined
                }
              />

              <DetailProgressCard
                entry={entry}
                hasChapterUnits={chapterUnits.length > 0}
                activeRunCompletedCount={activeRunCompletedIds.size}
                currentSeasonNumber={currentSeasonNumber}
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
                onOpenEditor={() => setEditorVisible(true)}
              />

              <DetailRatingGrid
                seasons={
                  canEnrichImdbRatings && imdbDetailsQuery.item !== null
                    ? imdbDetailsQuery.item.seasons
                    : (item?.seasons ?? [])
                }
                episodeUnits={
                  canEnrichImdbRatings && imdbDetailsQuery.item !== null
                    ? imdbDetailsQuery.item.units.filter((unit) => unit.unitType === 'episode')
                    : episodeUnits
                }
                showSpoilers={showSpoilers}
                activeRunCompletedIds={activeRunCompletedIds}
                uiLanguage={uiLanguage}
                episodeRatings={
                  canEnrichImdbRatings && imdbDetailsQuery.item !== null
                    ? imdbDetailsQuery.item.episodeRatings
                    : item?.episodeRatings
                }
                collapsible={isSeriesWithSeasons}
                isOpen={isSeriesWithSeasons ? episodeRatingsOpen : true}
                onToggleOpen={
                  isSeriesWithSeasons
                    ? () => setEpisodeRatingsOpen((prev) => !prev)
                    : undefined
                }
                isLoading={
                  canEnrichImdbRatings &&
                  episodeRatingsOpen &&
                  (imdbDetailsQuery.isLoading ||
                    (imdbDetailsQuery.isFetching && imdbDetailsQuery.item === null))
                }
                isError={
                  canEnrichImdbRatings &&
                  episodeRatingsOpen &&
                  imdbDetailsQuery.isError &&
                  imdbDetailsQuery.item === null
                }
                onRetry={
                  canEnrichImdbRatings
                    ? () => {
                        void imdbDetailsQuery.refetch();
                      }
                    : () => {
                        void refetch();
                      }
                }
              />

              <DetailUnitsSection
                seasons={item?.seasons ?? []}
                episodeUnits={episodeUnits}
                chapterUnits={chapterUnits}
                activeRunCompletedIds={activeRunCompletedIds}
                showSpoilers={showSpoilers}
                onToggleSpoilers={setShowSpoilers}
                canToggleUnits={entry !== null}
                isMutating={trackProgress.isMutating}
                onToggleUnit={(unit) => void handleToggleUnit(unit, false)}
                onMarkUpToUnit={(unit) => void handleMarkUpToUnit(unit, false)}
                uiLanguage={uiLanguage}
              />

              {item !== null ? (
                <View style={styles.sourceSection}>
                  <SectionHeader title={t('catalog:detail.sourceSection')} />
                  <Text
                    style={{
                      color: colors.muted,
                      fontSize: typography.micro.fontSize,
                      lineHeight: typography.micro.lineHeight,
                    }}
                  >
                    {sourceAttributionParts.length > 0
                      ? sourceAttributionParts.join(' · ')
                      : t('common:states.unknown')}
                  </Text>
                </View>
              ) : null}
            </View>
          </>
        ) : null}
      </ScrollView>

      {item !== null || entry !== null ? (
        <View
          style={[
            styles.dock,
            {
              borderTopWidth: highContrast ? 2 : 1,
              borderTopColor: colors.borderSubtle,
              backgroundColor: colors.surface,
              paddingHorizontal: (layout.windowWidth - layout.contentWidth) / 2 + layout.horizontalInset,
              paddingTop: 10,
              paddingBottom: Math.max(insets.bottom, 10),
            },
          ]}
        >
          <Button
            label={entry !== null ? t('catalog:detail.editTracking') : t('catalog:detail.addToList')}
            variant="primary"
            disabled={trackProgress.isMutating}
            onPress={entry !== null ? () => setEditorVisible(true) : () => void handleAddToList()}
            leftSlot={
              <Ionicons
                name={entry !== null ? 'bookmark' : 'bookmark-outline'}
                size={18}
                color={colors.onAccent}
              />
            }
            style={styles.dockPrimaryButton}
            testID={entry !== null ? 'media-detail-edit-tracking' : 'media-detail-add-to-list'}
          />
          {onOpenAddToTierList !== undefined ? (
            <IconButton
              iconName="layers-outline"
              variant="default"
              size="md"
              accessibilityLabel={t('tierLists:integration.addToTierList')}
              onPress={() => onOpenAddToTierList(mediaId, displayTitle)}
              testID="media-detail-add-to-tier-list"
            />
          ) : null}
        </View>
      ) : null}

      <TrackingEditorSheet
        visible={editorVisible}
        scopeId={scopeId}
        entry={entry}
        catalogDetail={item}
        onClose={() => setEditorVisible(false)}
      />

      <TrailerPlayerSheet
        visible={trailerSheetVisible}
        trailers={sortedTrailers}
        mediaTitle={displayTitle}
        preferredLanguage={preferredTrailerLanguage}
        onClose={() => setTrailerSheetVisible(false)}
      />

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
  scroll: {
    flex: 1,
  },
  firstRecordCard: {
    width: '100%',
  },
  firstRecordActions: {
    flexDirection: 'row',
    justifyContent: 'flex-start',
  },
  sourceSection: {
    gap: 8,
  },
  dock: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dockPrimaryButton: {
    flex: 1,
  },
});
