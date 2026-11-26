import type { UnitProgressRecord, UserMediaEntry } from '@/types';
import { calculateUserStats } from './index';

function makeEntry(overrides: Partial<UserMediaEntry> = {}): UserMediaEntry {
  return {
    id: overrides.id ?? 'entry-1',
    scopeId: overrides.scopeId ?? 'guest',
    mediaId: overrides.mediaId ?? 'media-1',
    mediaKind: overrides.mediaKind ?? 'movie',
    trackingFormat: overrides.trackingFormat ?? 'movie',
    status: overrides.status ?? 'completed',
    score: overrides.score !== undefined ? overrides.score : null,
    isFavorite: overrides.isFavorite ?? false,
    privateNote: overrides.privateNote !== undefined ? overrides.privateNote : null,
    showInShowcase: overrides.showInShowcase ?? false,
    activeRunId: overrides.activeRunId ?? 'run-1',
    runCount: overrides.runCount ?? 1,
    chapterProgress: overrides.chapterProgress ?? {
      mode: 'units',
      completedUnitIds: [],
      volumeCount: 0,
    },
    revision: overrides.revision ?? 1,
    updatedAt: overrides.updatedAt ?? '2026-01-01T00:00:00.000Z',
    syncState: overrides.syncState ?? 'synced',
    isManual: overrides.isManual ?? false,
    snapshotTitle: overrides.snapshotTitle ?? 'Sample Title',
    snapshotPosterUrl: overrides.snapshotPosterUrl !== undefined ? overrides.snapshotPosterUrl : null,
    snapshotTotalUnits: overrides.snapshotTotalUnits !== undefined ? overrides.snapshotTotalUnits : 1,
    snapshotReleaseStatus: overrides.snapshotReleaseStatus ?? 'completed',
    snapshotRuntimeMinutes:
      overrides.snapshotRuntimeMinutes !== undefined ? overrides.snapshotRuntimeMinutes : 100,
  };
}

function makeUnitProgress(overrides: Partial<UnitProgressRecord> = {}): UnitProgressRecord {
  return {
    id: overrides.id ?? 'up-1',
    scopeId: overrides.scopeId ?? 'guest',
    mediaId: overrides.mediaId ?? 'media-1',
    unitId: overrides.unitId ?? 'unit-1',
    runId: overrides.runId ?? 'run-1',
    unitType: overrides.unitType ?? 'episode',
    runtimeMinutes: overrides.runtimeMinutes !== undefined ? overrides.runtimeMinutes : 24,
    runtimeIsEstimate: overrides.runtimeIsEstimate ?? false,
    completedAt: overrides.completedAt ?? '2026-01-01T00:00:00.000Z',
    undoneAt: overrides.undoneAt !== undefined ? overrides.undoneAt : null,
    actionId: overrides.actionId ?? 'act-1',
  };
}

describe('calculateUserStats', () => {
  it('matches the exact plan.md acceptance fixture across watch, duplicate, undo, rewatch, and unknown runtime', () => {
    const movieEntry = makeEntry({
      id: 'e-movie',
      mediaId: 'movie-1',
      mediaKind: 'movie',
      trackingFormat: 'movie',
    });
    const animeEntry = makeEntry({
      id: 'e-anime',
      mediaId: 'anime-1',
      mediaKind: 'anime',
      trackingFormat: 'episode',
      status: 'inProgress',
    });

    const movieUnit = makeUnitProgress({
      id: 'up-movie-1',
      mediaId: 'movie-1',
      unitId: 'movie',
      runId: 'run-1',
      unitType: 'movie',
      runtimeMinutes: 100,
      actionId: 'a-1',
    });
    const ep1 = makeUnitProgress({
      id: 'up-ep-1',
      mediaId: 'anime-1',
      unitId: 'ep-1',
      runId: 'run-1',
      unitType: 'episode',
      runtimeMinutes: 24,
      actionId: 'a-2',
    });
    const ep2 = makeUnitProgress({
      id: 'up-ep-2',
      mediaId: 'anime-1',
      unitId: 'ep-2',
      runId: 'run-1',
      unitType: 'episode',
      runtimeMinutes: 25,
      actionId: 'a-3',
    });

    const baseStats = calculateUserStats([movieEntry, animeEntry], [movieUnit, ep1, ep2]);
    expect(baseStats.confirmedWatchMinutes).toBe(149);
    expect(baseStats.totalWatchMinutes).toBe(149);
    expect(baseStats.completedMovies).toBe(1);
    expect(baseStats.completedEpisodes).toBe(2);
    expect(baseStats.watchRuntimeCoverageRatio).toBe(1);

    const ep2Duplicate = makeUnitProgress({
      id: 'up-ep-2-dup',
      mediaId: 'anime-1',
      unitId: 'ep-2',
      runId: 'run-1',
      unitType: 'episode',
      runtimeMinutes: 25,
      actionId: 'a-3-dup',
    });
    const duplicateStats = calculateUserStats(
      [movieEntry, animeEntry],
      [movieUnit, ep1, ep2, ep2Duplicate],
    );
    expect(duplicateStats.totalWatchMinutes).toBe(149);
    expect(duplicateStats.completedEpisodes).toBe(2);

    const ep2Undone = makeUnitProgress({
      ...ep2,
      undoneAt: '2026-01-01T01:00:00.000Z',
    });
    const undoneStats = calculateUserStats([movieEntry, animeEntry], [movieUnit, ep1, ep2Undone]);
    expect(undoneStats.totalWatchMinutes).toBe(124);
    expect(undoneStats.completedEpisodes).toBe(1);

    const ep1Rewatch = makeUnitProgress({
      id: 'up-ep-1-run-2',
      mediaId: 'anime-1',
      unitId: 'ep-1',
      runId: 'run-2',
      unitType: 'episode',
      runtimeMinutes: 24,
      actionId: 'a-4',
    });
    const rewatchStats = calculateUserStats(
      [movieEntry, animeEntry],
      [movieUnit, ep1, ep2Undone, ep1Rewatch],
    );
    expect(rewatchStats.totalWatchMinutes).toBe(148);
    expect(rewatchStats.completedEpisodes).toBe(2);

    const unknownRuntimeEp = makeUnitProgress({
      id: 'up-ep-3-run-2',
      mediaId: 'anime-1',
      unitId: 'ep-3',
      runId: 'run-2',
      unitType: 'episode',
      runtimeMinutes: null,
      actionId: 'a-5',
    });
    const withUnknownRuntime = calculateUserStats(
      [movieEntry, animeEntry],
      [movieUnit, ep1, ep2Undone, ep1Rewatch, unknownRuntimeEp],
    );
    expect(withUnknownRuntime.totalWatchMinutes).toBe(148);
    expect(withUnknownRuntime.completedEpisodes).toBe(3);
    expect(withUnknownRuntime.completedMovies).toBe(1);
    expect(withUnknownRuntime.totalWatchUnits).toBe(4);
    expect(withUnknownRuntime.knownRuntimeUnits).toBe(3);
    expect(withUnknownRuntime.watchRuntimeCoverageRatio).toBe(0.75);
  });

  it('separates confirmed and estimated watch minutes accurately', () => {
    const entry = makeEntry({
      mediaId: 'series-1',
      mediaKind: 'series',
      trackingFormat: 'episode',
    });
    const confirmedEp = makeUnitProgress({
      id: 'u1',
      mediaId: 'series-1',
      unitId: 's1e1',
      runtimeMinutes: 45,
      runtimeIsEstimate: false,
    });
    const estimatedEp = makeUnitProgress({
      id: 'u2',
      mediaId: 'series-1',
      unitId: 's1e2',
      runtimeMinutes: 42,
      runtimeIsEstimate: true,
    });

    const stats = calculateUserStats([entry], [confirmedEp, estimatedEp]);
    expect(stats.confirmedWatchMinutes).toBe(45);
    expect(stats.estimatedWatchMinutes).toBe(42);
    expect(stats.totalWatchMinutes).toBe(87);
    expect(stats.watchRuntimeCoverageRatio).toBe(1);
  });

  it('counts 0 score in averageScoreOutOfTen and skips null scores', () => {
    const entries = [
      makeEntry({ id: 'e1', mediaId: 'm1', score: 0 }),
      makeEntry({ id: 'e2', mediaId: 'm2', score: 100 }),
      makeEntry({ id: 'e3', mediaId: 'm3', score: 50 }),
      makeEntry({ id: 'e4', mediaId: 'm4', score: null }),
    ];

    const stats = calculateUserStats(entries, []);
    expect(stats.scoredCount).toBe(3);
    expect(stats.averageScoreOutOfTen).toBe(5);
  });

  it('counts chapter units and counter mode without converting label mode or inventing reading minutes', () => {
    const mangaUnits = makeEntry({
      id: 'e-manga-units',
      mediaId: 'manga-1',
      mediaKind: 'manga',
      trackingFormat: 'chapter',
      chapterProgress: {
        mode: 'units',
        completedUnitIds: ['ch-1', 'ch-2', 'ch-2.5'],
        volumeCount: 1,
      },
    });
    const manhwaCounter = makeEntry({
      id: 'e-manhwa-counter',
      mediaId: 'manhwa-1',
      mediaKind: 'manhwa',
      trackingFormat: 'chapter',
      chapterProgress: {
        mode: 'counter',
        chapterCount: 40,
        volumeCount: 4,
      },
    });
    const manhwaLabel = makeEntry({
      id: 'e-manhwa-label',
      mediaId: 'manhwa-2',
      mediaKind: 'manhwa',
      trackingFormat: 'chapter',
      chapterProgress: {
        mode: 'label',
        lastLabel: 'Season 2 Epilogue',
        volumeCount: 2,
      },
    });

    const unitRecordDuplicate = makeUnitProgress({
      id: 'up-ch-1',
      mediaId: 'manga-1',
      unitId: 'ch-1',
      runId: 'run-1',
      unitType: 'chapter',
      runtimeMinutes: null,
    });

    const stats = calculateUserStats(
      [mangaUnits, manhwaCounter, manhwaLabel],
      [unitRecordDuplicate],
    );
    expect(stats.chaptersRead).toBe(43);
    expect(stats.volumesRead).toBe(7);
    expect(stats.totalWatchMinutes).toBe(0);
    expect(stats.countsByKind.manga).toBe(1);
    expect(stats.countsByKind.manhwa).toBe(2);
    expect(stats.countsByKind.movie).toBe(0);
  });

  it('excludes pending entries when includePending is false while reporting pendingSyncCount', () => {
    const syncedMovie = makeEntry({
      id: 'e1',
      mediaId: 'm1',
      mediaKind: 'movie',
      syncState: 'synced',
      score: 80,
    });
    const pendingMovie = makeEntry({
      id: 'e2',
      mediaId: 'm2',
      mediaKind: 'movie',
      syncState: 'pending',
      score: 100,
    });

    const unit1 = makeUnitProgress({
      id: 'u1',
      mediaId: 'm1',
      unitId: 'movie',
      unitType: 'movie',
      runtimeMinutes: 90,
    });
    const unit2 = makeUnitProgress({
      id: 'u2',
      mediaId: 'm2',
      unitId: 'movie',
      unitType: 'movie',
      runtimeMinutes: 120,
    });

    const publicStats = calculateUserStats([syncedMovie, pendingMovie], [unit1, unit2], {
      includePending: false,
    });
    expect(publicStats.totalWatchMinutes).toBe(90);
    expect(publicStats.completedMovies).toBe(1);
    expect(publicStats.averageScoreOutOfTen).toBe(8);
    expect(publicStats.totalEntries).toBe(1);
    expect(publicStats.pendingSyncCount).toBe(1);
  });
});
