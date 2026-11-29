import type { MediaSeason, MediaUnit } from '@/types';

import {
  buildEpisodeRatingMatrix,
  normalizeScoreToTen,
  resolveRatingTier,
} from './episode-rating-matrix';

function makeSeason(overrides: Partial<MediaSeason> & Pick<MediaSeason, 'id' | 'seasonNumber'>): MediaSeason {
  return {
    mediaId: 'media-1',
    title: `Season ${overrides.seasonNumber}`,
    isSpecial: false,
    unitCount: null,
    ...overrides,
  };
}

function makeUnit(overrides: Partial<MediaUnit> & Pick<MediaUnit, 'id' | 'numberLabel' | 'sortKey'>): MediaUnit {
  return {
    mediaId: 'media-1',
    seasonId: null,
    unitType: 'episode',
    providerUnitId: null,
    title: `Episode ${overrides.numberLabel}`,
    overview: null,
    runtimeMinutes: 45,
    runtimeIsEstimate: false,
    isSpecial: false,
    isReleased: true,
    releaseDate: '2024-01-01',
    sourceRating: null,
    ...overrides,
  };
}

describe('episode-rating-matrix', () => {
  test('normalizeScoreToTen scales, clamps, rounds, and rejects invalid inputs', () => {
    expect(normalizeScoreToTen(8.76, 10)).toBe(8.8);
    expect(normalizeScoreToTen(97, 100)).toBe(9.7);
    expect(normalizeScoreToTen(4.5, 5)).toBe(9);
    expect(normalizeScoreToTen(0, 10)).toBe(0);
    expect(normalizeScoreToTen(12, 10)).toBe(10);
    expect(normalizeScoreToTen(-1, 10)).toBeNull();
    expect(normalizeScoreToTen(8, 0)).toBeNull();
    expect(normalizeScoreToTen(8, -10)).toBeNull();
    expect(normalizeScoreToTen(Number.NaN, 10)).toBeNull();
    expect(normalizeScoreToTen(8, Number.POSITIVE_INFINITY)).toBeNull();
  });

  test('resolveRatingTier maps exact SeriesGraph thresholds', () => {
    expect(resolveRatingTier(null)).toBe('unrated');
    expect(resolveRatingTier(Number.NaN)).toBe('unrated');
    expect(resolveRatingTier(10)).toBe('absoluteCinema');
    expect(resolveRatingTier(9.7)).toBe('absoluteCinema');
    expect(resolveRatingTier(9.6)).toBe('awesome');
    expect(resolveRatingTier(9.0)).toBe('awesome');
    expect(resolveRatingTier(8.9)).toBe('great');
    expect(resolveRatingTier(8.0)).toBe('great');
    expect(resolveRatingTier(7.9)).toBe('good');
    expect(resolveRatingTier(7.0)).toBe('good');
    expect(resolveRatingTier(6.9)).toBe('regular');
    expect(resolveRatingTier(6.0)).toBe('regular');
    expect(resolveRatingTier(5.9)).toBe('bad');
    expect(resolveRatingTier(5.0)).toBe('bad');
    expect(resolveRatingTier(4.9)).toBe('garbage');
    expect(resolveRatingTier(0)).toBe('garbage');
  });

  test('buildEpisodeRatingMatrix builds multiSeason grid, excludes specials/chapters, and computes summary', () => {
    const seasons: MediaSeason[] = [
      makeSeason({ id: 's0', seasonNumber: 0, title: 'Specials', isSpecial: true }),
      makeSeason({ id: 's2', seasonNumber: 2, title: 'Season 2' }),
      makeSeason({ id: 's1', seasonNumber: 1, title: 'Season 1' }),
    ];

    const units: MediaUnit[] = [
      makeUnit({
        id: 'sp-1',
        seasonId: 's0',
        numberLabel: 'S0E1',
        sortKey: 0,
        sourceRating: { provider: 'tmdb', score: 9.9, scale: 10, voteCount: 50 },
      }),
      makeUnit({
        id: 'ep-special-flag',
        seasonId: 's1',
        numberLabel: 'S1E99',
        sortKey: 99,
        isSpecial: true,
        sourceRating: { provider: 'tmdb', score: 1.0, scale: 10, voteCount: 10 },
      }),
      makeUnit({
        id: 'ch-1',
        unitType: 'chapter',
        numberLabel: '1',
        sortKey: 1,
        sourceRating: { provider: 'mal', score: 9.5, scale: 10, voteCount: 100 },
      }),
      makeUnit({
        id: 's1e1',
        seasonId: 's1',
        numberLabel: 'S1E1',
        sortKey: 101,
        sourceRating: { provider: 'tmdb', score: 8.4, scale: 10, voteCount: 200 },
      }),
      makeUnit({
        id: 's1e2',
        seasonId: 's1',
        numberLabel: 'S1E2',
        sortKey: 102,
        sourceRating: { provider: 'tmdb', score: 9.8, scale: 10, voteCount: 300 },
      }),
      makeUnit({
        id: 's2e1',
        seasonId: 's2',
        numberLabel: 'S2E1',
        sortKey: 201,
        sourceRating: { provider: 'tmdb', score: 9.8, scale: 10, voteCount: 800 },
      }),
      makeUnit({
        id: 's2e2',
        seasonId: 's2',
        numberLabel: 'S2E2',
        sortKey: 202,
        sourceRating: null,
      }),
      makeUnit({
        id: 's2e3',
        seasonId: 's2',
        numberLabel: 'S2E3',
        sortKey: 203,
        sourceRating: { provider: 'tmdb', score: 4.5, scale: 10, voteCount: 150 },
      }),
    ];

    const matrix = buildEpisodeRatingMatrix(seasons, units);

    expect(matrix.mode).toBe('multiSeason');
    expect(matrix.hasAnyRating).toBe(true);
    expect(matrix.columns.map((column) => column.seasonNumber)).toEqual([1, 2]);
    expect(matrix.episodeNumbers).toEqual([1, 2, 3]);

    const season1 = matrix.columns[0];
    const season2 = matrix.columns[1];
    expect(season1?.averageScore).toBe(9.1);
    expect(season1?.ratedCount).toBe(2);
    expect(season1?.cellsByEpisodeNumber[2]?.tier).toBe('absoluteCinema');
    expect(season1?.cellsByEpisodeNumber[3]).toBeUndefined();

    expect(season2?.averageScore).toBe(7.2);
    expect(season2?.ratedCount).toBe(2);
    expect(season2?.cellsByEpisodeNumber[2]?.tier).toBe('unrated');
    expect(season2?.cellsByEpisodeNumber[3]?.tier).toBe('garbage');

    expect(matrix.summary.totalEpisodes).toBe(5);
    expect(matrix.summary.ratedCount).toBe(4);
    expect(matrix.summary.averageScore).toBe(8.1);
    expect(matrix.summary.highest?.unit.id).toBe('s2e1');
    expect(matrix.summary.lowest?.unit.id).toBe('s2e3');
  });

  test('buildEpisodeRatingMatrix breaks highest/lowest ties by higher voteCount then earlier episode', () => {
    const units: MediaUnit[] = [
      makeUnit({
        id: 'e1',
        numberLabel: 'E1',
        sortKey: 1,
        sourceRating: { provider: 'tmdb', score: 9.2, scale: 10, voteCount: 400 },
      }),
      makeUnit({
        id: 'e2',
        numberLabel: 'E2',
        sortKey: 2,
        sourceRating: { provider: 'tmdb', score: 9.2, scale: 10, voteCount: 400 },
      }),
      makeUnit({
        id: 'e3',
        numberLabel: '3',
        sortKey: 3,
        sourceRating: { provider: 'tmdb', score: 6.0, scale: 10, voteCount: 100 },
      }),
      makeUnit({
        id: 'e4',
        numberLabel: 'Pilot Finale',
        sortKey: 4,
        sourceRating: { provider: 'tmdb', score: 6.0, scale: 10, voteCount: 250 },
      }),
    ];

    const matrix = buildEpisodeRatingMatrix([], units);

    expect(matrix.mode).toBe('singleSeason');
    expect(matrix.flatCells.map((cell) => cell.episodeNumber)).toEqual([1, 2, 3, 4]);
    expect(matrix.summary.highest?.unit.id).toBe('e1');
    expect(matrix.summary.lowest?.unit.id).toBe('e4');
  });

  test('buildEpisodeRatingMatrix handles unrated series and high sparse episode numbers cleanly', () => {
    const unratedUnits: MediaUnit[] = [
      makeUnit({ id: 'u1', numberLabel: 'E1001', sortKey: 1001 }),
      makeUnit({ id: 'u2', numberLabel: 'E1002', sortKey: 1002 }),
    ];

    const matrix = buildEpisodeRatingMatrix([], unratedUnits);

    expect(matrix.mode).toBe('singleSeason');
    expect(matrix.hasAnyRating).toBe(false);
    expect(matrix.episodeNumbers).toEqual([1001, 1002]);
    expect(matrix.summary).toEqual({
      averageScore: null,
      ratedCount: 0,
      totalEpisodes: 2,
      highest: null,
      lowest: null,
    });
  });
});
