import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { MediaCard } from '@/components/media-card';
import {
  Badge,
  Button,
  Chip,
  ChipRow,
  EmptyState,
  Sheet,
  Skeleton,
  Switch,
} from '@/components/ui';
import { useTheme } from '@/theme';
import type { UserMediaEntry } from '@/types';
import { useLibrary } from './use-library';
import {
  filterWhatNextCandidates,
  pickWhatNext,
  type WhatNextCategoryFilter,
  type WhatNextDurationBucket,
  type WhatNextPick,
} from './what-next';

export interface WhatNextSheetProps {
  readonly visible: boolean;
  readonly scopeId: string;
  readonly onClose: () => void;
  readonly onOpenMedia: (mediaId: string) => void;
  readonly onStartEntry?: (entry: UserMediaEntry) => Promise<void> | void;
  readonly entriesOverride?: readonly UserMediaEntry[];
}

const CATEGORY_OPTIONS: readonly WhatNextCategoryFilter[] = [
  'all',
  'movie',
  'tv',
  'anime',
  'manga',
  'manhwa',
  'manhua',
];

const DURATION_OPTIONS: readonly WhatNextDurationBucket[] = ['any', 'quick', 'medium', 'long'];

export function WhatNextSheet({
  visible,
  scopeId,
  onClose,
  onOpenMedia,
  onStartEntry,
  entriesOverride,
}: WhatNextSheetProps): ReactElement {
  const { t } = useTranslation(['library', 'common']);
  const { colors, spacing, typography, highContrast } = useTheme();
  const libraryState = useLibrary(scopeId, undefined, {
    enabled: visible && entriesOverride === undefined,
  });
  const entries = entriesOverride ?? libraryState.entries;
  const isLoading = entriesOverride === undefined && libraryState.isLoading;

  const [category, setCategory] = useState<WhatNextCategoryFilter>('all');
  const [duration, setDuration] = useState<WhatNextDurationBucket>('any');
  const [includePaused, setIncludePaused] = useState(false);
  const [selectedMediaId, setSelectedMediaId] = useState<string | null>(null);
  const [isStarting, setIsStarting] = useState(false);

  const candidates = useMemo(
    () =>
      filterWhatNextCandidates(entries, {
        category,
        duration,
        includePaused,
      }),
    [category, duration, entries, includePaused],
  );

  useEffect(() => {
    if (!visible) {
      return;
    }
    if (candidates.length === 0) {
      setSelectedMediaId(null);
      return;
    }
    const stillValid =
      selectedMediaId !== null &&
      candidates.some((candidate) => candidate.entry.mediaId === selectedMediaId);
    if (!stillValid) {
      const initialPick = pickWhatNext(entries, {
        category,
        duration,
        includePaused,
      });
      setSelectedMediaId(initialPick?.entry.mediaId ?? null);
    }
  }, [candidates, category, duration, entries, includePaused, selectedMediaId, visible]);

  const currentPick = useMemo((): WhatNextPick | null => {
    if (candidates.length === 0) {
      return null;
    }
    const found =
      selectedMediaId !== null
        ? candidates.find((candidate) => candidate.entry.mediaId === selectedMediaId)
        : undefined;
    const active = found ?? candidates[0];
    if (active === undefined) {
      return null;
    }
    return {
      entry: active.entry,
      durationBucket: active.durationBucket,
      status: active.entry.status,
      candidateCount: candidates.length,
    };
  }, [candidates, selectedMediaId]);

  const handlePickAnother = useCallback(() => {
    const nextPick = pickWhatNext(entries, {
      category,
      duration,
      includePaused,
      excludeMediaId: currentPick?.entry.mediaId ?? null,
    });
    setSelectedMediaId(nextPick?.entry.mediaId ?? null);
  }, [category, currentPick?.entry.mediaId, duration, entries, includePaused]);

  const handleOpen = useCallback(() => {
    if (currentPick === null) {
      return;
    }
    onClose();
    onOpenMedia(currentPick.entry.mediaId);
  }, [currentPick, onClose, onOpenMedia]);

  const handleStart = useCallback(async () => {
    if (currentPick === null || isStarting) {
      return;
    }
    setIsStarting(true);
    try {
      if (onStartEntry !== undefined) {
        await onStartEntry(currentPick.entry);
      }
      onClose();
      onOpenMedia(currentPick.entry.mediaId);
    } finally {
      setIsStarting(false);
    }
  }, [currentPick, isStarting, onClose, onOpenMedia, onStartEntry]);

  const formatDurationSummary = (pick: WhatNextPick): string => {
    const entry = pick.entry;
    if (entry.trackingFormat === 'movie') {
      if (entry.snapshotRuntimeMinutes !== null && entry.snapshotRuntimeMinutes > 0) {
        return t('common:units.minuteShort', { count: Math.round(entry.snapshotRuntimeMinutes) });
      }
      return t('library:whatNext.durationUnknown');
    }
    if (entry.snapshotTotalUnits !== null && entry.snapshotTotalUnits > 0) {
      return entry.trackingFormat === 'episode'
        ? t('common:units.episode', { count: entry.snapshotTotalUnits })
        : t('common:units.chapter', { count: entry.snapshotTotalUnits });
    }
    return t('library:whatNext.durationUnknown');
  };

  return (
    <Sheet
      visible={visible}
      title={t('library:whatNext.title')}
      onClose={onClose}
      testID="what-next-sheet"
      footer={
        currentPick !== null ? (
          <View style={styles.footerActions}>
            <Button
              label={t('library:whatNext.pickAnother')}
              onPress={handlePickAnother}
              variant="secondary"
              disabled={currentPick.candidateCount <= 1 || isStarting}
              testID="what-next-pick-another"
            />
            <Button
              label={t('common:actions.open')}
              onPress={handleOpen}
              variant="outline"
              disabled={isStarting}
              testID="what-next-open"
            />
            <Button
              label={t('library:whatNext.startAction')}
              onPress={() => {
                void handleStart();
              }}
              loading={isStarting}
              testID="what-next-start"
            />
          </View>
        ) : undefined
      }
    >
      <View style={{ gap: spacing.sm }}>
        <View style={{ gap: 6 }}>
          <Text style={{ color: colors.text, fontSize: typography.label.fontSize, fontWeight: '700' }}>
            {t('library:whatNext.categoryLabel')}
          </Text>
          <ChipRow accessibilityLabel={t('library:whatNext.categoryLabel')} testID="what-next-categories">
            {CATEGORY_OPTIONS.map((option) => (
              <Chip
                key={option}
                label={t(`common:mediaKinds.${option === 'tv' ? 'series' : option}`)}
                selected={category === option}
                onPress={() => setCategory(option)}
                testID={`what-next-category-${option}`}
              />
            ))}
          </ChipRow>
        </View>

        <View style={{ gap: 6 }}>
          <Text style={{ color: colors.text, fontSize: typography.label.fontSize, fontWeight: '700' }}>
            {t('library:whatNext.durationLabel')}
          </Text>
          <ChipRow accessibilityLabel={t('library:whatNext.durationLabel')} testID="what-next-durations">
            {DURATION_OPTIONS.map((option) => (
              <Chip
                key={option}
                label={t(`library:whatNext.durations.${option}`)}
                selected={duration === option}
                onPress={() => setDuration(option)}
                testID={`what-next-duration-${option}`}
              />
            ))}
          </ChipRow>
        </View>

        <View
          style={[
            styles.cardBox,
            {
              backgroundColor: colors.surfaceRaised,
              borderColor: highContrast ? colors.border : colors.borderSubtle,
              borderWidth: highContrast ? 2 : 1,
              paddingVertical: 4,
            },
          ]}
        >
          <Switch
            label={t('library:whatNext.includePausedLabel')}
            value={includePaused}
            onValueChange={setIncludePaused}
            testID="what-next-include-paused"
          />
        </View>

        {isLoading && entries.length === 0 ? (
          <Skeleton width="100%" height={92} />
        ) : currentPick === null ? (
          <EmptyState
            iconName="sparkles-outline"
            title={t('library:whatNext.emptyTitle')}
            description={t('library:whatNext.emptyDescription')}
            {...(category !== 'all' || duration !== 'any' || !includePaused
              ? {
                  primaryAction: {
                    label: t('common:actions.reset'),
                    onPress: () => {
                      setCategory('all');
                      setDuration('any');
                      setIncludePaused(true);
                    },
                  },
                }
              : {})}
            testID="what-next-empty"
          />
        ) : (
          <View
            style={[
              styles.recommendationCard,
              {
                backgroundColor: colors.surfaceRaised,
                borderColor: highContrast ? colors.focus : colors.accentSoftBorder,
                borderWidth: highContrast ? 2 : 1,
              },
            ]}
            testID="what-next-recommendation"
          >
            <View style={styles.recommendationHeader}>
              <Text
                style={{
                  color: colors.accentText,
                  fontSize: typography.micro.fontSize,
                  fontWeight: '700',
                  flex: 1,
                }}
              >
                {t('library:whatNext.recommendationBadge', { count: currentPick.candidateCount })}
              </Text>
              <Badge
                label={t(`library:statusesShort.${currentPick.status}`)}
                tone="softAccent"
              />
              <Badge
                label={t(`library:whatNext.bucketLabels.${currentPick.durationBucket}`)}
                tone="neutral"
              />
            </View>

            <MediaCard
              id={currentPick.entry.mediaId}
              title={currentPick.entry.snapshotTitle}
              kind={currentPick.entry.mediaKind}
              posterUrl={currentPick.entry.snapshotPosterUrl}
              isManual={currentPick.entry.isManual}
              layout="resume"
              subtitle={`${t(`common:mediaKinds.${currentPick.entry.mediaKind}`)} · ${formatDurationSummary(currentPick)}`}
              onPress={handleOpen}
              testID="what-next-media-card"
            />
          </View>
        )}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  cardBox: {
    borderRadius: 14,
    paddingHorizontal: 12,
  },
  recommendationCard: {
    borderRadius: 16,
    padding: 12,
    gap: 10,
  },
  recommendationHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  footerActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    flexWrap: 'wrap',
    gap: 8,
  },
});
