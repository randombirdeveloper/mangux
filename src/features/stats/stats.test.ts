import type { TrackingEventRecord, UnitProgressRecord, UserMediaEntry } from '@/types';
import {
  buildWatchReadJournal,
  calculateUserStats,
  computeMonthlyGoalProgress,
  parseMonthlyGoalTargetInput,
  validateMonthlyGoalTargets,
} from './index';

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

function makeTrackingEvent(overrides: Partial<TrackingEventRecord> = {}): TrackingEventRecord {
  return {
    actionId: overrides.actionId ?? 'act-1',
    scopeId: overrides.scopeId ?? 'guest',
    mediaId: overrides.mediaId ?? 'media-1',
    runId: overrides.runId ?? 'run-1',
    eventType: overrides.eventType ?? 'complete_unit',
    payloadJson: overrides.payloadJson ?? '{}',
    payloadHash: overrides.payloadHash ?? 'hash-1',
    expectedRevision: overrides.expectedRevision ?? 0,
    createdAt: overrides.createdAt ?? '2026-03-10T12:00:00.000Z',
  };
}

describe('buildWatchReadJournal', () => {
  it('builds daily calendar, monthly summary, yearly report, and availableMonths across media types', () => {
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
      status: 'completed',
    });
    const mangaEntry = makeEntry({
      id: 'e-manga',
      mediaId: 'manga-1',
      mediaKind: 'manga',
      trackingFormat: 'chapter',
      status: 'inProgress',
    });
    const manhwaEntry = makeEntry({
      id: 'e-manhwa',
      mediaId: 'manhwa-1',
      mediaKind: 'manhwa',
      trackingFormat: 'chapter',
      status: 'inProgress',
    });

    const events: TrackingEventRecord[] = [
      makeTrackingEvent({
        actionId: 'ev-jan-movie',
        mediaId: 'movie-1',
        eventType: 'complete_movie',
        payloadJson: JSON.stringify({ runId: 'run-1', runtimeMinutes: 110, runtimeIsEstimate: false }),
        createdAt: '2026-01-14T18:00:00.000Z',
      }),
      makeTrackingEvent({
        actionId: 'ev-feb-ep1',
        mediaId: 'anime-1',
        eventType: 'complete_unit',
        payloadJson: JSON.stringify({ unitId: 'ep-1', runId: 'run-1', unitType: 'episode' }),
        createdAt: '2026-02-28T20:00:00.000Z',
      }),
      makeTrackingEvent({
        actionId: 'ev-mar-ep-range',
        mediaId: 'anime-1',
        eventType: 'set_episode_progress',
        payloadJson: JSON.stringify({
          runId: 'run-1',
          previousEpisodeProgress: { seasonNumber: 1, episodeNumber: 1 },
          nextEpisodeProgress: { seasonNumber: 1, episodeNumber: 4 },
          completedUnits: ['ep-2', 'ep-3', 'ep-4'],
          undoneUnitIds: [],
        }),
        createdAt: '2026-03-05T14:00:00.000Z',
      }),
      makeTrackingEvent({
        actionId: 'ev-mar-anime-complete',
        mediaId: 'anime-1',
        eventType: 'status_change',
        payloadJson: JSON.stringify({ previousStatus: 'inProgress', nextStatus: 'completed' }),
        createdAt: '2026-03-05T14:05:00.000Z',
      }),
      makeTrackingEvent({
        actionId: 'ev-mar-ch-units',
        mediaId: 'manga-1',
        eventType: 'set_chapter_units',
        payloadJson: JSON.stringify({
          runId: 'run-1',
          previousChapterProgress: { mode: 'units', completedUnitIds: [], volumeCount: 0 },
          nextChapterProgress: { mode: 'units', completedUnitIds: ['ch-1', 'ch-2'], volumeCount: 0 },
          completedUnits: ['ch-1', 'ch-2'],
          undoneUnitIds: [],
        }),
        createdAt: '2026-03-05T19:00:00.000Z',
      }),
      makeTrackingEvent({
        actionId: 'ev-mar-counter',
        mediaId: 'manhwa-1',
        eventType: 'set_counter',
        payloadJson: JSON.stringify({
          previousChapterProgress: { mode: 'counter', chapterCount: 10, volumeCount: 1 },
          nextChapterProgress: { mode: 'counter', chapterCount: 15, volumeCount: 1 },
        }),
        createdAt: '2026-03-18T09:00:00.000Z',
      }),
      makeTrackingEvent({
        actionId: 'ev-mar-movie',
        mediaId: 'movie-2',
        eventType: 'complete_movie',
        payloadJson: JSON.stringify({ runId: 'run-1' }),
        createdAt: '2026-03-18T21:00:00.000Z',
      }),
    ];

    const matchingUnit = makeUnitProgress({
      id: 'up-feb-1',
      mediaId: 'anime-1',
      unitId: 'ep-1',
      runId: 'run-1',
      unitType: 'episode',
      completedAt: '2026-02-28T20:00:00.000Z',
      actionId: 'ev-feb-ep1',
    });

    const journal = buildWatchReadJournal({
      events,
      unitProgress: [matchingUnit],
      entries: [movieEntry, animeEntry, mangaEntry, manhwaEntry],
      referenceIso: '2026-04-02T10:00:00.000Z',
      monthKey: '2026-03',
    });

    expect(journal.monthSummary).toEqual({
      monthKey: '2026-03',
      moviesCompleted: 1,
      episodesCompleted: 3,
      chaptersCompleted: 7,
      titlesCompleted: 2,
      activeDays: 2,
      totalActions: 11,
    });

    expect(journal.dailyCalendar.monthKey).toBe('2026-03');
    expect(journal.dailyCalendar.days).toHaveLength(31);

    const day5 = journal.dailyCalendar.days[4];
    expect(day5).toEqual({
      dateKey: '2026-03-05',
      dayOfMonth: 5,
      weekdayIndex: 4,
      count: 5,
      movies: 0,
      episodes: 3,
      chapters: 2,
    });

    const day18 = journal.dailyCalendar.days[17];
    expect(day18).toEqual({
      dateKey: '2026-03-18',
      dayOfMonth: 18,
      weekdayIndex: 3,
      count: 6,
      movies: 1,
      episodes: 0,
      chapters: 5,
    });

    expect(journal.yearReport.year).toBe(2026);
    expect(journal.yearReport.totalMovies).toBe(2);
    expect(journal.yearReport.totalEpisodes).toBe(4);
    expect(journal.yearReport.totalChapters).toBe(7);
    expect(journal.yearReport.totalActiveDays).toBe(4);
    expect(journal.yearReport.months).toHaveLength(12);
    expect(journal.yearReport.months[0]).toEqual({
      monthKey: '2026-01',
      monthIndex: 0,
      movies: 1,
      episodes: 0,
      chapters: 0,
      actions: 1,
    });
    expect(journal.yearReport.months[1]).toEqual({
      monthKey: '2026-02',
      monthIndex: 1,
      movies: 0,
      episodes: 1,
      chapters: 0,
      actions: 1,
    });
    expect(journal.yearReport.months[2]).toEqual({
      monthKey: '2026-03',
      monthIndex: 2,
      movies: 1,
      episodes: 3,
      chapters: 7,
      actions: 11,
    });

    expect(journal.availableMonths).toEqual(['2026-01', '2026-02', '2026-03', '2026-04']);
  });

  it('handles leap year February day counts accurately', () => {
    const leapJournal = buildWatchReadJournal({
      events: [],
      unitProgress: [],
      entries: [],
      referenceIso: '2024-02-10T00:00:00.000Z',
      monthKey: '2024-02',
    });
    expect(leapJournal.dailyCalendar.days).toHaveLength(29);

    const nonLeapJournal = buildWatchReadJournal({
      events: [],
      unitProgress: [],
      entries: [],
      referenceIso: '2026-02-10T00:00:00.000Z',
      monthKey: '2026-02',
    });
    expect(nonLeapJournal.dailyCalendar.days).toHaveLength(28);
  });

  it('guarantees undone movie, episode, chapter, counter, status, and deleted actions result in zero counts', () => {
    const events: TrackingEventRecord[] = [
      makeTrackingEvent({
        actionId: 'm-1',
        mediaId: 'movie-1',
        eventType: 'complete_movie',
        payloadJson: JSON.stringify({ runId: 'run-1' }),
        createdAt: '2026-03-02T10:00:00.000Z',
      }),
      makeTrackingEvent({
        actionId: 'undo-m-1',
        mediaId: 'movie-1',
        eventType: 'undo_movie',
        payloadJson: JSON.stringify({ undoneActionId: 'm-1', runId: 'run-1' }),
        createdAt: '2026-03-02T10:05:00.000Z',
      }),
      makeTrackingEvent({
        actionId: 'ep-act-1',
        mediaId: 'anime-1',
        eventType: 'complete_unit',
        payloadJson: JSON.stringify({ unitId: 'ep-1', runId: 'run-1', unitType: 'episode' }),
        createdAt: '2026-03-03T10:00:00.000Z',
      }),
      makeTrackingEvent({
        actionId: 'undo-ep-1',
        mediaId: 'anime-1',
        eventType: 'undo_unit',
        payloadJson: JSON.stringify({ undoneActionId: 'ep-act-1', unitId: 'ep-1', runId: 'run-1' }),
        createdAt: '2026-03-03T10:02:00.000Z',
      }),
      makeTrackingEvent({
        actionId: 'ch-act-1',
        mediaId: 'manga-1',
        eventType: 'complete_unit',
        payloadJson: JSON.stringify({ unitId: 'ch-1', runId: 'run-1', unitType: 'chapter' }),
        createdAt: '2026-03-04T10:00:00.000Z',
      }),
      makeTrackingEvent({
        actionId: 'undo-ch-1',
        mediaId: 'manga-1',
        eventType: 'undo_unit',
        payloadJson: JSON.stringify({ targetActionId: 'ch-act-1' }),
        createdAt: '2026-03-04T10:02:00.000Z',
      }),
      makeTrackingEvent({
        actionId: 'cnt-act-1',
        mediaId: 'manhwa-1',
        eventType: 'set_counter',
        payloadJson: JSON.stringify({
          previousChapterProgress: { mode: 'counter', chapterCount: 0, volumeCount: 0 },
          nextChapterProgress: { mode: 'counter', chapterCount: 5, volumeCount: 0 },
        }),
        createdAt: '2026-03-06T10:00:00.000Z',
      }),
      makeTrackingEvent({
        actionId: 'undo-cnt-1',
        mediaId: 'manhwa-1',
        eventType: 'set_counter',
        payloadJson: JSON.stringify({
          undoneActionId: 'cnt-act-1',
          previousChapterProgress: { mode: 'counter', chapterCount: 5, volumeCount: 0 },
          nextChapterProgress: { mode: 'counter', chapterCount: 0, volumeCount: 0 },
        }),
        createdAt: '2026-03-06T10:05:00.000Z',
      }),
      makeTrackingEvent({
        actionId: 'st-act-1',
        mediaId: 'anime-1',
        eventType: 'status_change',
        payloadJson: JSON.stringify({ previousStatus: 'inProgress', nextStatus: 'completed' }),
        createdAt: '2026-03-07T10:00:00.000Z',
      }),
      makeTrackingEvent({
        actionId: 'undo-st-1',
        mediaId: 'anime-1',
        eventType: 'status_change',
        payloadJson: JSON.stringify({
          undoneActionId: 'st-act-1',
          previousStatus: 'completed',
          nextStatus: 'inProgress',
        }),
        createdAt: '2026-03-07T10:05:00.000Z',
      }),
      makeTrackingEvent({
        actionId: 'del-ep-1',
        mediaId: 'deleted-series',
        eventType: 'complete_unit',
        payloadJson: JSON.stringify({ unitId: 'ep-1', runId: 'run-1', unitType: 'episode' }),
        createdAt: '2026-03-08T10:00:00.000Z',
      }),
      makeTrackingEvent({
        actionId: 'del-entry-1',
        mediaId: 'deleted-series',
        eventType: 'delete_entry',
        payloadJson: JSON.stringify({ mediaId: 'deleted-series' }),
        createdAt: '2026-03-09T10:00:00.000Z',
      }),
      makeTrackingEvent({
        actionId: 'range-undo-target',
        mediaId: 'series-2',
        eventType: 'set_episode_progress',
        payloadJson: JSON.stringify({
          runId: 'run-1',
          completedUnits: ['s1e1', 's1e2'],
          undoneUnitIds: [],
        }),
        createdAt: '2026-03-10T10:00:00.000Z',
      }),
      makeTrackingEvent({
        actionId: 'range-undo-action',
        mediaId: 'series-2',
        eventType: 'set_episode_progress',
        payloadJson: JSON.stringify({
          runId: 'run-1',
          completedUnits: [],
          undoneUnitIds: ['s1e1', 's1e2'],
        }),
        createdAt: '2026-03-10T11:00:00.000Z',
      }),
    ];

    const undoneUnitRecords: UnitProgressRecord[] = [
      makeUnitProgress({
        id: 'up-m-1',
        mediaId: 'movie-1',
        unitId: 'movie',
        unitType: 'movie',
        actionId: 'm-1',
        completedAt: '2026-03-02T10:00:00.000Z',
        undoneAt: '2026-03-02T10:05:00.000Z',
      }),
      makeUnitProgress({
        id: 'up-orphan-undone',
        mediaId: 'anime-2',
        unitId: 'ep-9',
        unitType: 'episode',
        actionId: 'orphan-undone-act',
        completedAt: '2026-03-11T10:00:00.000Z',
        undoneAt: '2026-03-11T10:15:00.000Z',
      }),
      makeUnitProgress({
        id: 'up-deleted-orphan',
        mediaId: 'deleted-series',
        unitId: 'ep-1',
        unitType: 'episode',
        actionId: 'del-ep-1',
        completedAt: '2026-03-08T10:00:00.000Z',
        undoneAt: null,
      }),
    ];

    const journal = buildWatchReadJournal({
      events,
      unitProgress: undoneUnitRecords,
      entries: [],
      referenceIso: '2026-03-20T12:00:00.000Z',
      monthKey: '2026-03',
    });

    expect(journal.monthSummary).toEqual({
      monthKey: '2026-03',
      moviesCompleted: 0,
      episodesCompleted: 0,
      chaptersCompleted: 0,
      titlesCompleted: 0,
      activeDays: 0,
      totalActions: 0,
    });
    expect(journal.yearReport.totalMovies).toBe(0);
    expect(journal.yearReport.totalEpisodes).toBe(0);
    expect(journal.yearReport.totalChapters).toBe(0);
    expect(journal.yearReport.totalActiveDays).toBe(0);
    expect(journal.dailyCalendar.days.every((day) => day.count === 0)).toBe(true);
  });
});

describe('monthly goals helpers', () => {
  it('computes progress items only for active positive targets', () => {
    const summary = {
      monthKey: '2026-03',
      moviesCompleted: 4,
      episodesCompleted: 12,
      chaptersCompleted: 30,
      titlesCompleted: 5,
      activeDays: 10,
      totalActions: 46,
    };

    expect(computeMonthlyGoalProgress(null, summary)).toEqual([]);

    const items = computeMonthlyGoalProgress(
      {
        moviesTarget: 4,
        episodesTarget: 20,
        chaptersTarget: null,
      },
      summary,
    );

    expect(items).toEqual([
      {
        kind: 'movies',
        target: 4,
        current: 4,
        remaining: 0,
        percentage: 100,
        isAchieved: true,
      },
      {
        kind: 'episodes',
        target: 20,
        current: 12,
        remaining: 8,
        percentage: 60,
        isAchieved: false,
      },
    ]);
  });

  it('validates positive integer goal inputs and null disabling', () => {
    expect(parseMonthlyGoalTargetInput('')).toEqual({ ok: true, value: null });
    expect(parseMonthlyGoalTargetInput('   ')).toEqual({ ok: true, value: null });
    expect(parseMonthlyGoalTargetInput('12')).toEqual({ ok: true, value: 12 });
    expect(parseMonthlyGoalTargetInput('0')).toEqual({
      ok: false,
      reason: 'invalidPositiveInteger',
    });
    expect(parseMonthlyGoalTargetInput('-3')).toEqual({
      ok: false,
      reason: 'invalidPositiveInteger',
    });
    expect(parseMonthlyGoalTargetInput('2.5')).toEqual({
      ok: false,
      reason: 'invalidPositiveInteger',
    });
    expect(parseMonthlyGoalTargetInput('abc')).toEqual({
      ok: false,
      reason: 'invalidPositiveInteger',
    });

    expect(
      validateMonthlyGoalTargets({
        moviesTarget: 5,
        episodesTarget: null,
        chaptersTarget: 25,
      }),
    ).toEqual({
      ok: true,
      value: {
        moviesTarget: 5,
        episodesTarget: null,
        chaptersTarget: 25,
      },
    });

    expect(
      validateMonthlyGoalTargets({
        moviesTarget: 0,
        episodesTarget: -1,
        chaptersTarget: 10,
      }),
    ).toEqual({
      ok: false,
      invalidFields: ['movies', 'episodes'],
    });
  });
});
