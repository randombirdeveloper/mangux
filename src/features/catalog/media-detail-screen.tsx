import { Image } from 'expo-image';
import { useCallback, useEffect, useState, type ReactElement } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useTranslation } from 'react-i18next';

import { HeadBar } from '@/components/head-bar';
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  ErrorBanner,
  Select,
  Skeleton,
  Switch,
  TextInput,
  type SelectOption,
} from '@/components/ui';
import {
  internalScoreToUi,
  useLibrary,
  useTrackProgress,
  type TrackableMediaSnapshot,
} from '@/features/library';
import {
  formatDurationMinutes,
  formatLocalizedNumber,
  useLanguagePreferencesStore,
} from '@/i18n';
import { useTheme } from '@/theme';
import type {
  MediaUnit,
  TrackingStatus,
  UnitProgressRecord,
} from '@/types';
import { resolveAppErrorTranslation, useCatalogRepository } from './catalog-context';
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

const TRACKING_STATUS_LIST: readonly TrackingStatus[] = [
  'planned',
  'inProgress',
  'completed',
  'paused',
  'dropped',
];

const SCORE_OPTIONS_VALUES: readonly string[] = [
  'unrated',
  '0',
  '0.5',
  '1',
  '1.5',
  '2',
  '2.5',
  '3',
  '3.5',
  '4',
  '4.5',
  '5',
  '5.5',
  '6',
  '6.5',
  '7',
  '7.5',
  '8',
  '8.5',
  '9',
  '9.5',
  '10',
];

const MIN_TOUCH_TARGET = 44;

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
  const { colors, radii, spacing, typography, highContrast } = useTheme();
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

  const statusOptions: readonly SelectOption<TrackingStatus>[] = TRACKING_STATUS_LIST.map(
    (status) => ({
      value: status,
      label: t(`library:statuses.${status}`),
    }),
  );

  const scoreOptions: readonly SelectOption<string>[] = SCORE_OPTIONS_VALUES.map((val) => ({
    value: val,
    label:
      val === 'unrated'
        ? t('library:editor.scoreUnrated')
        : t('common:units.scoreOutOf', {
            score: formatLocalizedNumber(Number.parseFloat(val), uiLanguage, {
              maximumFractionDigits: 1,
            }),
            scale: formatLocalizedNumber(10, uiLanguage, { maximumFractionDigits: 0 }),
          }),
  }));

  const currentScoreValue =
    entry === null || entry.score === null
      ? 'unrated'
      : String(internalScoreToUi(entry.score) ?? 'unrated');

  const activeRunCompletedIds = new Set(
    entry !== null
      ? entryUnitProgress
          .filter((record) => record.runId === entry.activeRunId)
          .map((record) => record.unitId)
      : [],
  );

  const episodeUnits = (item?.units ?? []).filter((unit) => unit.unitType === 'episode');
  const chapterUnits = (item?.units ?? []).filter((unit) => unit.unitType === 'chapter');
  const hasPoster = displayPoster !== null && displayPoster.length > 0 && !posterFailed;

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
            <View style={[styles.heroRow, { gap: spacing.md }]}>
              <View
                style={[
                  styles.posterBox,
                  {
                    borderRadius: radii.md,
                    backgroundColor: colors.surfaceOverlay,
                    borderColor: colors.border,
                    borderWidth: highContrast ? 2 : 1,
                  },
                ]}
              >
                {hasPoster && displayPoster !== null ? (
                  <Image
                    source={{ uri: displayPoster }}
                    style={StyleSheet.absoluteFill}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                    onError={() => setPosterFailed(true)}
                    accessibilityLabel={displayTitle}
                  />
                ) : (
                  <View
                    accessible
                    accessibilityLabel={t('catalog:card.posterFallbackA11y', {
                      title: displayTitle,
                    })}
                    style={[styles.posterFallback, { padding: spacing.xs }]}
                  >
                    <Text
                      style={{
                        color: colors.text,
                        fontSize: typography.caption.fontSize,
                        fontWeight: '700',
                        textAlign: 'center',
                      }}
                      numberOfLines={3}
                    >
                      {displayTitle}
                    </Text>
                  </View>
                )}
              </View>

              <View style={[styles.heroMeta, { gap: spacing.xs }]}>
                <View style={[styles.badgeRow, { gap: spacing.xs }]}>
                  {displayKind !== null ? (
                    <Badge label={t(`common:mediaKinds.${displayKind}`)} tone="neutral" />
                  ) : null}
                  {item?.isPrototype ? (
                    <Badge label={t('common:badges.prototype')} tone="accent" />
                  ) : null}
                  {entry?.isManual || item?.isManual ? (
                    <Badge label={t('common:badges.manual')} tone="neutral" />
                  ) : null}
                </View>

                <Text
                  accessibilityRole="header"
                  style={{
                    color: colors.text,
                    fontSize: typography.title.fontSize,
                    lineHeight: typography.title.lineHeight,
                    fontWeight: typography.title.fontWeight,
                  }}
                >
                  {displayTitle}
                </Text>

                {item !== null && item.titles.original !== displayTitle ? (
                  <Text
                    style={{
                      color: colors.muted,
                      fontSize: typography.caption.fontSize,
                      lineHeight: typography.caption.lineHeight,
                    }}
                  >
                    {item.titles.original}
                  </Text>
                ) : null}

                <View style={[styles.badgeRow, { gap: spacing.xs }]}>
                  {item?.releaseYear !== null && item?.releaseYear !== undefined ? (
                    <Badge label={String(item.releaseYear)} tone="neutral" />
                  ) : null}
                  {item !== null ? (
                    <Badge
                      label={t(`common:releaseStatuses.${item.releaseStatus}`)}
                      tone="neutral"
                    />
                  ) : entry !== null ? (
                    <Badge
                      label={t(`common:releaseStatuses.${entry.snapshotReleaseStatus}`)}
                      tone="neutral"
                    />
                  ) : null}
                </View>

                {item?.sourceRating !== null && item?.sourceRating !== undefined ? (
                  <View style={{ gap: 2 }}>
                    <Text
                      style={{
                        color: colors.accentText,
                        fontSize: typography.bodyStrong.fontSize,
                        fontWeight: typography.bodyStrong.fontWeight,
                      }}
                    >
                      ★{' '}
                      {t('common:units.scoreOutOf', {
                        score: formatLocalizedNumber(item.sourceRating.score, uiLanguage, {
                          maximumFractionDigits: 1,
                        }),
                        scale: formatLocalizedNumber(item.sourceRating.scale, uiLanguage, {
                          maximumFractionDigits: 0,
                        }),
                      })}
                    </Text>
                    <Text
                      style={{
                        color: colors.muted,
                        fontSize: typography.caption.fontSize,
                      }}
                    >
                      {t('catalog:detail.sourceScore', {
                        provider: item.sourceRating.provider.toUpperCase(),
                      })}
                      {item.sourceRating.voteCount !== null
                        ? ` · ${t('catalog:detail.sourceVotes', {
                            count: item.sourceRating.voteCount,
                          })}`
                        : ''}
                    </Text>
                  </View>
                ) : null}
              </View>
            </View>

            <View
              style={[
                styles.sectionCard,
                {
                  backgroundColor: colors.surfaceRaised,
                  borderColor: colors.border,
                  borderWidth: highContrast ? 2 : 1,
                  borderRadius: radii.lg,
                  padding: spacing.md,
                  gap: spacing.sm,
                },
              ]}
            >
              <Text
                accessibilityRole="header"
                style={{
                  color: colors.text,
                  fontSize: typography.subtitle.fontSize,
                  lineHeight: typography.subtitle.lineHeight,
                  fontWeight: typography.subtitle.fontWeight,
                }}
              >
                {t('catalog:detail.overview')}
              </Text>
              <Text
                style={{
                  color: displayOverview !== null ? colors.text : colors.muted,
                  fontSize: typography.body.fontSize,
                  lineHeight: typography.body.lineHeight,
                }}
              >
                {displayOverview ?? t('catalog:detail.noOverview')}
              </Text>

              <View style={[styles.metaFacts, { gap: spacing.xs }]}>
                {item?.runtimeMinutes !== null && item?.runtimeMinutes !== undefined ? (
                  <Text style={{ color: colors.muted, fontSize: typography.caption.fontSize }}>
                    {t('catalog:detail.runtimeLabel')}:{' '}
                    {formatDurationMinutes(item.runtimeMinutes, uiLanguage)}
                  </Text>
                ) : item?.averageUnitRuntimeMinutes !== null &&
                  item?.averageUnitRuntimeMinutes !== undefined ? (
                  <Text style={{ color: colors.muted, fontSize: typography.caption.fontSize }}>
                    {t('catalog:detail.runtimeLabel')}:{' '}
                    {formatDurationMinutes(item.averageUnitRuntimeMinutes, uiLanguage)} (
                    {t('common:states.estimated')})
                  </Text>
                ) : null}

                {item?.originCountry !== null && item?.originCountry !== undefined ? (
                  <Text style={{ color: colors.muted, fontSize: typography.caption.fontSize }}>
                    {t('catalog:detail.originLabel')}: {item.originCountry}
                  </Text>
                ) : null}

                {item?.attribution !== null && item?.attribution !== undefined ? (
                  <Text style={{ color: colors.muted, fontSize: typography.caption.fontSize }}>
                    {t('catalog:detail.providerLabel')}: {item.attribution}
                  </Text>
                ) : null}
              </View>
            </View>

            <View
              style={[
                styles.sectionCard,
                {
                  backgroundColor: colors.surfaceRaised,
                  borderColor: colors.border,
                  borderWidth: highContrast ? 2 : 1,
                  borderRadius: radii.lg,
                  padding: spacing.md,
                  gap: spacing.md,
                },
              ]}
            >
              <View style={styles.sectionHeaderRow}>
                <Text
                  accessibilityRole="header"
                  style={{
                    color: colors.text,
                    fontSize: typography.subtitle.fontSize,
                    lineHeight: typography.subtitle.lineHeight,
                    fontWeight: typography.subtitle.fontWeight,
                    flex: 1,
                  }}
                >
                  {t('catalog:detail.yourTracking')}
                </Text>
                {lastActionId !== null ? (
                  <Button
                    label={t('common:actions.undo')}
                    variant="outline"
                    size="sm"
                    onPress={() => void handleUndoLast()}
                    disabled={trackProgress.isMutating}
                  />
                ) : null}
              </View>

              {mutationErrorMessage !== null ? (
                <ErrorBanner
                  tone="danger"
                  message={mutationErrorMessage}
                  onDismiss={trackProgress.clearError}
                />
              ) : null}

              {entry === null ? (
                <Button
                  label={t('catalog:detail.addToList')}
                  variant="primary"
                  fullWidth
                  loading={trackProgress.isMutating}
                  onPress={() => void handleAddToList()}
                />
              ) : (
                <View style={{ gap: spacing.md }}>
                  <Select
                    label={t('library:editor.statusLabel')}
                    value={entry.status}
                    options={statusOptions}
                    onChange={(nextStatus) => void handleStatusChange(nextStatus)}
                    disabled={trackProgress.isMutating}
                  />

                  <View style={[styles.actionRow, { gap: spacing.xs }]}>
                    {entry.trackingFormat === 'movie' ? (
                      <>
                        <Button
                          label={t('library:actions.markWatched')}
                          variant="primary"
                          size="sm"
                          loading={trackProgress.isMutating}
                          onPress={() => void handleCompleteMovie(false)}
                        />
                        <Button
                          label={t('library:actions.startRewatch')}
                          variant="outline"
                          size="sm"
                          disabled={trackProgress.isMutating}
                          onPress={() => void handleStartRewatch()}
                        />
                        <Badge
                          label={t('library:progress.runLabel', { run: entry.runCount })}
                          tone="neutral"
                        />
                      </>
                    ) : entry.trackingFormat === 'episode' ? (
                      <>
                        <Button
                          label={t('library:actions.increment')}
                          variant="primary"
                          size="sm"
                          loading={trackProgress.isMutating}
                          onPress={() => void handleIncrement(false)}
                        />
                        <Button
                          label={t('library:actions.startRewatch')}
                          variant="outline"
                          size="sm"
                          disabled={trackProgress.isMutating}
                          onPress={() => void handleStartRewatch()}
                        />
                        <Badge
                          label={
                            entry.snapshotTotalUnits !== null
                              ? t('library:progress.unitOfTotal', {
                                  completed: activeRunCompletedIds.size,
                                  total: entry.snapshotTotalUnits,
                                })
                              : t('library:progress.unitUnknownTotal', {
                                  completed: activeRunCompletedIds.size,
                                })
                          }
                          tone="accent"
                        />
                        <Badge
                          label={t('library:progress.runLabel', { run: entry.runCount })}
                          tone="neutral"
                        />
                      </>
                    ) : (
                      <>
                        {entry.chapterProgress.mode !== 'label' ? (
                          <Button
                            label={t('library:actions.increment')}
                            variant="primary"
                            size="sm"
                            loading={trackProgress.isMutating}
                            onPress={() => void handleIncrement(false)}
                          />
                        ) : null}
                        <Badge
                          label={
                            entry.chapterProgress.mode === 'label'
                              ? t('library:progress.chapterLabel', {
                                  label: entry.chapterProgress.lastLabel,
                                })
                              : entry.snapshotTotalUnits !== null
                                ? t('library:progress.unitOfTotal', {
                                    completed:
                                      entry.chapterProgress.mode === 'counter'
                                        ? entry.chapterProgress.chapterCount
                                        : entry.chapterProgress.completedUnitIds.length,
                                    total: entry.snapshotTotalUnits,
                                  })
                                : t('library:progress.unitUnknownTotal', {
                                    completed:
                                      entry.chapterProgress.mode === 'counter'
                                        ? entry.chapterProgress.chapterCount
                                        : entry.chapterProgress.completedUnitIds.length,
                                  })
                          }
                          tone="accent"
                        />
                      </>
                    )}
                  </View>

                  {entry.trackingFormat === 'chapter' && chapterUnits.length === 0 ? (
                    <View style={{ gap: spacing.sm }}>
                      <TextInput
                        label={t('library:editor.chapterCounterLabel')}
                        value={chapterCounterDraft}
                        onChangeText={setChapterCounterDraft}
                        keyboardType="decimal-pad"
                      />
                      <TextInput
                        label={t('library:editor.volumeCounterLabel')}
                        value={volumeCounterDraft}
                        onChangeText={setVolumeCounterDraft}
                        keyboardType="number-pad"
                      />
                      <Button
                        label={t('common:actions.save')}
                        variant="secondary"
                        size="sm"
                        disabled={trackProgress.isMutating}
                        onPress={() => {
                          const parsedChapter = Number.parseFloat(chapterCounterDraft);
                          const parsedVolume = Number.parseInt(volumeCounterDraft, 10);
                          if (Number.isFinite(parsedChapter) && parsedChapter >= 0) {
                            void handleSaveChapterCounter(
                              parsedChapter,
                              Number.isFinite(parsedVolume) && parsedVolume >= 0 ? parsedVolume : 0,
                              false,
                            );
                          }
                        }}
                      />
                      <TextInput
                        label={t('library:editor.chapterLabelInput')}
                        value={chapterLabelDraft}
                        onChangeText={setChapterLabelDraft}
                      />
                      <Button
                        label={t('common:actions.apply')}
                        variant="outline"
                        size="sm"
                        disabled={trackProgress.isMutating || chapterLabelDraft.trim().length === 0}
                        onPress={() => {
                          const parsedVolume = Number.parseInt(volumeCounterDraft, 10);
                          void handleSaveChapterLabel(
                            chapterLabelDraft,
                            Number.isFinite(parsedVolume) && parsedVolume >= 0 ? parsedVolume : 0,
                            false,
                          );
                        }}
                      />
                    </View>
                  ) : null}

                  <Select
                    label={t('library:editor.scoreLabel')}
                    value={currentScoreValue}
                    options={scoreOptions}
                    onChange={(nextVal) => void handleScoreChange(nextVal)}
                    disabled={trackProgress.isMutating}
                  />

                  <Switch
                    label={t('library:editor.favoriteLabel')}
                    value={entry.isFavorite}
                    onValueChange={(nextVal) => void handleFavoriteChange(nextVal)}
                    disabled={trackProgress.isMutating}
                  />

                  <Switch
                    label={t('library:editor.showcaseLabel')}
                    value={entry.showInShowcase}
                    onValueChange={(nextVal) => void handleShowcaseChange(nextVal)}
                    disabled={trackProgress.isMutating || entry.isManual}
                  />

                  <View style={{ gap: spacing.xs }}>
                    <TextInput
                      label={t('library:editor.privateNoteLabel')}
                      value={noteDraft}
                      onChangeText={(nextText) => {
                        setNoteDraft(nextText);
                        setNoteDirty(true);
                      }}
                      placeholder={t('library:editor.privateNotePlaceholder')}
                      multiline
                      numberOfLines={3}
                    />
                    <Button
                      label={t('common:actions.save')}
                      variant="secondary"
                      size="sm"
                      disabled={trackProgress.isMutating}
                      onPress={() => void handleSaveNote()}
                    />
                  </View>

                  <Button
                    label={t('library:actions.removeEntry')}
                    variant="danger"
                    size="sm"
                    disabled={trackProgress.isMutating}
                    onPress={() => setDeleteDialogVisible(true)}
                  />
                </View>
              )}
            </View>

            {episodeUnits.length > 0 || chapterUnits.length > 0 ? (
              <View
                style={[
                  styles.sectionCard,
                  {
                    backgroundColor: colors.surfaceRaised,
                    borderColor: colors.border,
                    borderWidth: highContrast ? 2 : 1,
                    borderRadius: radii.lg,
                    padding: spacing.md,
                    gap: spacing.sm,
                  },
                ]}
              >
                <View style={styles.sectionHeaderRow}>
                  <Text
                    accessibilityRole="header"
                    style={{
                      color: colors.text,
                      fontSize: typography.subtitle.fontSize,
                      lineHeight: typography.subtitle.lineHeight,
                      fontWeight: typography.subtitle.fontWeight,
                      flex: 1,
                    }}
                  >
                    {episodeUnits.length > 0
                      ? t('catalog:detail.seasonsAndEpisodes')
                      : t('catalog:detail.chapters')}
                  </Text>
                </View>

                <Switch
                  label={
                    showSpoilers
                      ? t('catalog:detail.hideSpoilers')
                      : t('catalog:detail.showSpoilers')
                  }
                  value={showSpoilers}
                  onValueChange={setShowSpoilers}
                />

                {(episodeUnits.length > 0 ? episodeUnits : chapterUnits).map((unit) => {
                  const completed = activeRunCompletedIds.has(unit.id);
                  return (
                    <Pressable
                      key={unit.id}
                      disabled={entry === null || trackProgress.isMutating}
                      onPress={() => void handleToggleUnit(unit, false)}
                      accessibilityRole="checkbox"
                      accessibilityState={{
                        checked: completed,
                        disabled: entry === null || trackProgress.isMutating,
                      }}
                      accessibilityLabel={`${unit.numberLabel}${showSpoilers && unit.title !== null ? `: ${unit.title}` : ''}`}
                      style={[
                        styles.unitRow,
                        {
                          minHeight: MIN_TOUCH_TARGET,
                          padding: spacing.sm,
                          borderRadius: radii.md,
                          backgroundColor: completed ? colors.surfaceOverlay : colors.surface,
                          borderColor: completed ? colors.accent : colors.border,
                          borderWidth: highContrast ? 2 : 1,
                          gap: spacing.xs,
                        },
                      ]}
                    >
                      <View style={{ flex: 1, gap: 2 }}>
                        <View style={[styles.badgeRow, { gap: spacing.xs }]}>
                          <Text
                            style={{
                              color: colors.text,
                              fontSize: typography.bodyStrong.fontSize,
                              fontWeight: typography.bodyStrong.fontWeight,
                            }}
                          >
                            {unit.numberLabel}
                          </Text>
                          {unit.isSpecial ? (
                            <Badge label={t('catalog:detail.specialUnit')} tone="warning" />
                          ) : null}
                          {!unit.isReleased ? (
                            <Badge label={t('catalog:detail.unreleasedUnit')} tone="neutral" />
                          ) : null}
                          {unit.runtimeMinutes !== null ? (
                            <Text
                              style={{
                                color: colors.muted,
                                fontSize: typography.caption.fontSize,
                              }}
                            >
                              {formatDurationMinutes(unit.runtimeMinutes, uiLanguage)}
                            </Text>
                          ) : null}
                        </View>
                        {showSpoilers && unit.title !== null ? (
                          <Text
                            style={{
                              color: colors.text,
                              fontSize: typography.body.fontSize,
                            }}
                          >
                            {unit.title}
                          </Text>
                        ) : null}
                        {showSpoilers && unit.overview !== null ? (
                          <Text
                            style={{
                              color: colors.muted,
                              fontSize: typography.caption.fontSize,
                            }}
                          >
                            {unit.overview}
                          </Text>
                        ) : null}
                      </View>
                      <View
                        style={[
                          styles.checkCircle,
                          {
                            borderRadius: radii.pill,
                            backgroundColor: completed ? colors.accent : 'transparent',
                            borderColor: completed ? colors.accent : colors.border,
                            borderWidth: 2,
                          },
                        ]}
                      >
                        {completed ? (
                          <Text style={{ color: colors.onAccent, fontWeight: '700' }}>✓</Text>
                        ) : null}
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}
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
  heroRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  posterBox: {
    width: 112,
    height: 164,
    overflow: 'hidden',
  },
  posterFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroMeta: {
    flex: 1,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
  },
  sectionCard: {
    width: '100%',
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  metaFacts: {
    width: '100%',
  },
  actionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
  },
  unitRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  checkCircle: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
