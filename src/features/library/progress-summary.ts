import type { UnitProgressRecord, UserMediaEntry } from '@/types';

export type ProgressSummaryKey =
  | 'library:progress.movieUnwatched'
  | 'library:progress.movieWatched'
  | 'library:progress.unitOfTotal'
  | 'library:progress.unitUnknownTotal'
  | 'library:progress.chapterLabel'
  | 'library:progress.volumeCount'
  | 'library:progress.seasonEpisode'
  | 'library:progress.episodeShort'
  | 'common:units.season';

export type ProgressSummaryTranslator = (
  key: ProgressSummaryKey,
  options?: Record<string, string | number>,
) => string;

export interface FormatEntryProgressOptions {
  readonly entry: UserMediaEntry;
  readonly unitProgress?: readonly UnitProgressRecord[];
  readonly activeRunCompletedCount?: number;
  readonly currentSeasonNumber?: number | null;
  readonly t: ProgressSummaryTranslator;
}

export function countActiveRunCompletedUnits(
  entry: UserMediaEntry,
  unitProgress: readonly UnitProgressRecord[],
): number {
  const seenUnitIds = new Set<string>();
  for (const record of unitProgress) {
    if (
      record.mediaId === entry.mediaId &&
      record.runId === entry.activeRunId &&
      record.undoneAt === null
    ) {
      seenUnitIds.add(record.unitId);
    }
  }
  return seenUnitIds.size;
}

function resolveCompletedUnitCount(
  entry: UserMediaEntry,
  unitProgressOrCount: readonly UnitProgressRecord[] | number | undefined,
): number {
  if (typeof unitProgressOrCount === 'number') {
    return unitProgressOrCount;
  }
  if (unitProgressOrCount !== undefined) {
    return countActiveRunCompletedUnits(entry, unitProgressOrCount);
  }
  return 0;
}

export function computeEntryProgressPercent(
  entry: UserMediaEntry,
  unitProgressOrCount: readonly UnitProgressRecord[] | number,
): number {
  const activeRunCompletedCount = resolveCompletedUnitCount(entry, unitProgressOrCount);

  if (entry.trackingFormat === 'movie') {
    return activeRunCompletedCount > 0 || entry.status === 'completed' ? 100 : 0;
  }

  if (entry.trackingFormat === 'chapter') {
    if (entry.chapterProgress.mode === 'label') {
      return entry.status === 'completed' ? 100 : 35;
    }
    const completedChapters =
      entry.chapterProgress.mode === 'counter'
        ? entry.chapterProgress.chapterCount
        : entry.chapterProgress.completedUnitIds.length;
    if (entry.snapshotTotalUnits !== null && entry.snapshotTotalUnits > 0) {
      return Math.min(100, Math.round((completedChapters / entry.snapshotTotalUnits) * 100));
    }
    return completedChapters > 0 || entry.chapterProgress.volumeCount > 0 ? 35 : 0;
  }

  const ep = entry.episodeProgress ?? null;
  if (activeRunCompletedCount > 0) {
    if (entry.snapshotTotalUnits !== null && entry.snapshotTotalUnits > 0) {
      return Math.min(100, Math.round((activeRunCompletedCount / entry.snapshotTotalUnits) * 100));
    }
    return 35;
  }

  if (ep !== null && ep.episodeNumber > 0) {
    if (
      entry.snapshotTotalUnits !== null &&
      entry.snapshotTotalUnits > 0 &&
      (ep.seasonNumber === null || ep.seasonNumber <= 1)
    ) {
      return Math.min(100, Math.round((ep.episodeNumber / entry.snapshotTotalUnits) * 100));
    }
    return entry.status === 'completed' ? 100 : 35;
  }

  return entry.status === 'completed' ? 100 : 0;
}

export function formatEntryProgressText(options: FormatEntryProgressOptions): string {
  const { entry, unitProgress, activeRunCompletedCount: explicitCount, currentSeasonNumber, t } =
    options;
  const activeRunCompletedCount =
    explicitCount !== undefined
      ? explicitCount
      : resolveCompletedUnitCount(entry, unitProgress);

  if (entry.trackingFormat === 'movie') {
    return activeRunCompletedCount > 0
      ? t('library:progress.movieWatched', { count: entry.runCount })
      : t('library:progress.movieUnwatched');
  }

  if (entry.trackingFormat === 'chapter') {
    let baseSummary: string;
    if (entry.chapterProgress.mode === 'label') {
      baseSummary = t('library:progress.chapterLabel', {
        label: entry.chapterProgress.lastLabel,
      });
    } else {
      const completed =
        entry.chapterProgress.mode === 'counter'
          ? entry.chapterProgress.chapterCount
          : entry.chapterProgress.completedUnitIds.length;
      baseSummary =
        entry.snapshotTotalUnits !== null
          ? t('library:progress.unitOfTotal', {
              completed,
              total: entry.snapshotTotalUnits,
            })
          : t('library:progress.unitUnknownTotal', { completed });
    }
    return entry.chapterProgress.volumeCount > 0
      ? `${baseSummary} · ${t('library:progress.volumeCount', {
          count: entry.chapterProgress.volumeCount,
        })}`
      : baseSummary;
  }

  const ep = entry.episodeProgress ?? null;
  if (ep !== null && ep.episodeNumber > 0) {
    const positionText =
      ep.seasonNumber !== null
        ? t('library:progress.seasonEpisode', {
            season: ep.seasonNumber,
            episode: ep.episodeNumber,
          })
        : t('library:progress.episodeShort', { episode: ep.episodeNumber });

    if (activeRunCompletedCount > 0) {
      const countSummary =
        entry.snapshotTotalUnits !== null
          ? t('library:progress.unitOfTotal', {
              completed: activeRunCompletedCount,
              total: entry.snapshotTotalUnits,
            })
          : t('library:progress.unitUnknownTotal', {
              completed: activeRunCompletedCount,
            });
      return `${positionText} · ${countSummary}`;
    }

    if (
      (ep.seasonNumber === null || ep.seasonNumber <= 1) &&
      entry.snapshotTotalUnits !== null
    ) {
      const countSummary = t('library:progress.unitOfTotal', {
        completed: ep.episodeNumber,
        total: entry.snapshotTotalUnits,
      });
      return `${positionText} · ${countSummary}`;
    }

    return positionText;
  }

  const unitSummary =
    entry.snapshotTotalUnits !== null
      ? t('library:progress.unitOfTotal', {
          completed: activeRunCompletedCount,
          total: entry.snapshotTotalUnits,
        })
      : t('library:progress.unitUnknownTotal', {
          completed: activeRunCompletedCount,
        });

  if (currentSeasonNumber !== undefined && currentSeasonNumber !== null) {
    return `${t('common:units.season', { count: currentSeasonNumber })} · ${unitSummary}`;
  }
  return unitSummary;
}
