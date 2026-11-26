import type { MediaKind, UnitProgressRecord, UserMediaEntry } from '@/types';
import type { CalculateStatsOptions, UserStatsSummary } from './types';

function createEmptyCountsByKind(): Record<MediaKind, number> {
  return {
    movie: 0,
    series: 0,
    anime: 0,
    manga: 0,
    manhwa: 0,
    manhua: 0,
  };
}

export function calculateUserStats(
  entries: readonly UserMediaEntry[],
  unitProgress: readonly UnitProgressRecord[],
  options: CalculateStatsOptions = {},
): UserStatsSummary {
  const includePending = options.includePending ?? true;
  const entryPendingCount = entries.filter((entry) => entry.syncState === 'pending').length;
  const pendingSyncCount = options.pendingOutboxCount ?? entryPendingCount;

  const activeEntries = includePending
    ? entries
    : entries.filter((entry) => entry.syncState === 'synced');

  const activeMediaIds = new Set(activeEntries.map((entry) => entry.mediaId));
  const countsByKind = createEmptyCountsByKind();

  let scoreSumOutOfTen = 0;
  let scoredCount = 0;

  for (const entry of activeEntries) {
    countsByKind[entry.mediaKind] += 1;
    if (entry.score !== null) {
      scoreSumOutOfTen += entry.score / 10;
      scoredCount += 1;
    }
  }

  const eligibleProgress = includePending
    ? unitProgress.filter((record) => record.undoneAt === null)
    : unitProgress.filter(
        (record) => record.undoneAt === null && activeMediaIds.has(record.mediaId),
      );

  const seenMovieRuns = new Set<string>();
  const seenEpisodeUnits = new Set<string>();
  const seenChapterUnits = new Set<string>();
  const seenVolumeUnitsByMedia = new Map<string, Set<string>>();

  let confirmedWatchMinutes = 0;
  let estimatedWatchMinutes = 0;
  let knownRuntimeUnits = 0;
  let totalWatchUnits = 0;
  let completedMovies = 0;
  let completedEpisodes = 0;

  for (const record of eligibleProgress) {
    if (record.unitType === 'movie') {
      const runKey = `${record.mediaId}::${record.runId}`;
      if (seenMovieRuns.has(runKey)) {
        continue;
      }
      seenMovieRuns.add(runKey);
      completedMovies += 1;
      totalWatchUnits += 1;
      if (record.runtimeMinutes !== null) {
        knownRuntimeUnits += 1;
        if (record.runtimeIsEstimate) {
          estimatedWatchMinutes += record.runtimeMinutes;
        } else {
          confirmedWatchMinutes += record.runtimeMinutes;
        }
      }
      continue;
    }

    if (record.unitType === 'episode') {
      const episodeKey = `${record.mediaId}::${record.runId}::${record.unitId}`;
      if (seenEpisodeUnits.has(episodeKey)) {
        continue;
      }
      seenEpisodeUnits.add(episodeKey);
      completedEpisodes += 1;
      totalWatchUnits += 1;
      if (record.runtimeMinutes !== null) {
        knownRuntimeUnits += 1;
        if (record.runtimeIsEstimate) {
          estimatedWatchMinutes += record.runtimeMinutes;
        } else {
          confirmedWatchMinutes += record.runtimeMinutes;
        }
      }
      continue;
    }

    if (record.unitType === 'chapter') {
      const chapterKey = `${record.mediaId}::${record.runId}::${record.unitId}`;
      seenChapterUnits.add(chapterKey);
      continue;
    }

    if (record.unitType === 'volume') {
      const existingSet = seenVolumeUnitsByMedia.get(record.mediaId) ?? new Set<string>();
      existingSet.add(`${record.runId}::${record.unitId}`);
      seenVolumeUnitsByMedia.set(record.mediaId, existingSet);
    }
  }

  let counterChaptersRead = 0;
  let volumesRead = 0;
  const accountedVolumeMediaIds = new Set<string>();

  for (const entry of activeEntries) {
    const progress = entry.chapterProgress;
    if (progress.mode === 'units') {
      for (const unitId of progress.completedUnitIds) {
        seenChapterUnits.add(`${entry.mediaId}::${entry.activeRunId}::${unitId}`);
      }
    } else if (progress.mode === 'counter') {
      counterChaptersRead += progress.chapterCount;
    }

    const trackedVolumeSet = seenVolumeUnitsByMedia.get(entry.mediaId);
    const trackedVolumeCount = trackedVolumeSet !== undefined ? trackedVolumeSet.size : 0;
    volumesRead += Math.max(progress.volumeCount, trackedVolumeCount);
    accountedVolumeMediaIds.add(entry.mediaId);
  }

  for (const [mediaId, volumeSet] of seenVolumeUnitsByMedia.entries()) {
    if (!accountedVolumeMediaIds.has(mediaId)) {
      volumesRead += volumeSet.size;
    }
  }

  const chaptersRead = seenChapterUnits.size + counterChaptersRead;
  const totalWatchMinutes = confirmedWatchMinutes + estimatedWatchMinutes;
  const watchRuntimeCoverageRatio =
    totalWatchUnits === 0 ? 0 : knownRuntimeUnits / totalWatchUnits;
  const averageScoreOutOfTen =
    scoredCount === 0 ? null : Math.round((scoreSumOutOfTen / scoredCount) * 100) / 100;

  return {
    confirmedWatchMinutes,
    estimatedWatchMinutes,
    totalWatchMinutes,
    watchRuntimeCoverageRatio,
    knownRuntimeUnits,
    totalWatchUnits,
    completedMovies,
    completedEpisodes,
    chaptersRead,
    volumesRead,
    countsByKind,
    averageScoreOutOfTen,
    scoredCount,
    totalEntries: activeEntries.length,
    pendingSyncCount,
  };
}
