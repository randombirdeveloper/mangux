import { i18nResources } from '@/i18n/resources';
import {
  DEFAULT_THEME_RESOLUTION_INPUT,
  RATED_TIER_KEYS,
  RATING_TIER_KEYS,
  resolveTheme,
} from '@/theme/tokens';
import type { MediaSeason, MediaUnit, MediaVideo } from '@/types';

import {
  MULTI_SEASON_COLLAPSE_THRESHOLD,
  MULTI_SEASON_PREVIEW_ROWS,
  SINGLE_SEASON_PREVIEW_CELLS,
  extractPersonInitials,
  formatVoiceLanguageBadge,
  resolveActiveTrailer,
  resolvePreferredTrailerLanguage,
  resolveRatingInspectorTitle,
  resolveVisibleEpisodeNumbers,
  resolveVisibleSingleSeasonCells,
} from './detail-presentation';
import { buildEpisodeRatingMatrix } from './episode-rating-matrix';
import {
  buildTrailerEmbedUrl,
  buildTrailerExternalUrl,
  sortTrailers,
} from './trailer-utils';

function makeVideo(overrides: Partial<MediaVideo> & Pick<MediaVideo, 'id'>): MediaVideo {
  return {
    site: 'youtube',
    key: 'dQw4w9WgXcQ',
    videoType: 'trailer',
    title: 'Official Trailer',
    language: 'en',
    isOfficial: true,
    publishedAt: '2025-01-10T12:00:00Z',
    thumbnailUrl: null,
    ...overrides,
  };
}

function makeSeason(seasonNumber: number): MediaSeason {
  return {
    id: `season-${seasonNumber}`,
    mediaId: 'show-1',
    seasonNumber,
    title: `Season ${seasonNumber}`,
    isSpecial: false,
    unitCount: null,
  };
}

function makeEpisode(
  seasonNumber: number,
  episodeNumber: number,
  score: number | null,
): MediaUnit {
  return {
    id: `s${seasonNumber}e${episodeNumber}`,
    mediaId: 'show-1',
    seasonId: `season-${seasonNumber}`,
    unitType: 'episode',
    providerUnitId: null,
    numberLabel: `S${seasonNumber}E${episodeNumber}`,
    sortKey: seasonNumber * 100 + episodeNumber,
    title: `Episode ${episodeNumber} Title`,
    overview: null,
    runtimeMinutes: 48,
    runtimeIsEstimate: false,
    isSpecial: false,
    isReleased: true,
    releaseDate: '2025-01-01',
    sourceRating:
      score !== null
        ? { provider: 'tmdb', score, scale: 10, voteCount: 120 }
        : null,
  };
}

describe('detail-enrichment presentation helpers', () => {
  test('extractPersonInitials handles single, double, multi-word, and blank names', () => {
    expect(extractPersonInitials('Bryan Cranston')).toBe('BC');
    expect(extractPersonInitials('Kana Hanazawa')).toBe('KH');
    expect(extractPersonInitials('Millie Bobby Brown')).toBe('MB');
    expect(extractPersonInitials('Zendaya')).toBe('ZE');
    expect(extractPersonInitials('   ')).toBe('');
  });

  test('formatVoiceLanguageBadge maps full language names and locale tags cleanly', () => {
    expect(formatVoiceLanguageBadge('Japanese')).toBe('JP');
    expect(formatVoiceLanguageBadge('ja-JP')).toBe('JP');
    expect(formatVoiceLanguageBadge('English')).toBe('EN');
    expect(formatVoiceLanguageBadge('en_US')).toBe('EN');
    expect(formatVoiceLanguageBadge('Turkish')).toBe('TR');
    expect(formatVoiceLanguageBadge('Korean')).toBe('KR');
    expect(formatVoiceLanguageBadge('pl')).toBe('PL');
    expect(formatVoiceLanguageBadge('unknown-language')).toBeNull();
    expect(formatVoiceLanguageBadge('   ')).toBeNull();
    expect(formatVoiceLanguageBadge(null)).toBeNull();
  });

  test('resolveVisibleEpisodeNumbers collapses only when episode rows exceed threshold', () => {
    const exactThreshold = Array.from(
      { length: MULTI_SEASON_COLLAPSE_THRESHOLD },
      (_, index) => index + 1,
    );
    expect(resolveVisibleEpisodeNumbers(exactThreshold, false)).toEqual({
      items: exactThreshold,
      canToggle: false,
    });

    const longSeason = Array.from({ length: 22 }, (_, index) => index + 1);
    const collapsed = resolveVisibleEpisodeNumbers(longSeason, false);
    expect(collapsed.canToggle).toBe(true);
    expect(collapsed.items).toHaveLength(MULTI_SEASON_PREVIEW_ROWS);
    expect(collapsed.items[0]).toBe(1);
    expect(collapsed.items[collapsed.items.length - 1]).toBe(MULTI_SEASON_PREVIEW_ROWS);

    const expanded = resolveVisibleEpisodeNumbers(longSeason, true);
    expect(expanded.canToggle).toBe(true);
    expect(expanded.items).toHaveLength(22);
  });

  test('resolveVisibleSingleSeasonCells slices to preview size when collapsed', () => {
    const exactCells = Array.from({ length: SINGLE_SEASON_PREVIEW_CELLS }, (_, index) => index + 1);
    expect(resolveVisibleSingleSeasonCells(exactCells, false)).toEqual({
      items: exactCells,
      canToggle: false,
    });

    const thirtyCells = Array.from({ length: 30 }, (_, index) => index + 1);
    const collapsed = resolveVisibleSingleSeasonCells(thirtyCells, false);
    expect(collapsed.canToggle).toBe(true);
    expect(collapsed.items).toHaveLength(SINGLE_SEASON_PREVIEW_CELLS);

    const expanded = resolveVisibleSingleSeasonCells(thirtyCells, true);
    expect(expanded.canToggle).toBe(true);
    expect(expanded.items).toHaveLength(30);
  });

  test('resolveRatingInspectorTitle masks episode title when spoilers are hidden', () => {
    expect(resolveRatingInspectorTitle('Ozymandias', false)).toEqual({
      hiddenBySpoiler: true,
      text: null,
    });
    expect(resolveRatingInspectorTitle('  Ozymandias  ', true)).toEqual({
      hiddenBySpoiler: false,
      text: 'Ozymandias',
    });
    expect(resolveRatingInspectorTitle('   ', true)).toEqual({
      hiddenBySpoiler: false,
      text: null,
    });
    expect(resolveRatingInspectorTitle(null, true)).toEqual({
      hiddenBySpoiler: false,
      text: null,
    });
  });

  test('trailer selection helpers integrate with sortTrailers and URL builders', () => {
    expect(resolvePreferredTrailerLanguage('original', 'tr')).toBe('tr');
    expect(resolvePreferredTrailerLanguage('original', 'en')).toBe('en');
    expect(resolvePreferredTrailerLanguage('en', 'tr')).toBe('en');
    expect(resolvePreferredTrailerLanguage('tr', 'en')).toBe('tr');

    const sorted = sortTrailers(
      [
        makeVideo({ id: 'v-vimeo', site: 'vimeo', key: '123456', videoType: 'teaser' }),
        makeVideo({ id: 'v-yt', site: 'youtube', key: 'abcdefghijk', language: 'tr' }),
      ],
      'tr',
    );

    const first = resolveActiveTrailer(sorted, null);
    expect(first?.id).toBe('v-yt');
    expect(first !== null ? buildTrailerEmbedUrl(first) : null).toContain('youtube-nocookie.com');
    expect(first !== null ? buildTrailerExternalUrl(first) : null).toContain('youtube.com/watch');

    const selectedSecond = resolveActiveTrailer(sorted, 'v-vimeo');
    expect(selectedSecond?.id).toBe('v-vimeo');
    expect(selectedSecond !== null ? buildTrailerEmbedUrl(selectedSecond) : null).toContain(
      'player.vimeo.com',
    );
    expect(selectedSecond !== null ? buildTrailerExternalUrl(selectedSecond) : null).toContain(
      'vimeo.com/123456',
    );

    const fallbackMissing = resolveActiveTrailer(sorted, 'non-existent');
    expect(fallbackMissing?.id).toBe('v-yt');
    expect(resolveActiveTrailer([], null)).toBeNull();
  });

  test('all rating tiers have theme swatches and localized TR/EN labels and ranges', () => {
    const themeModes = [
      resolveTheme({ ...DEFAULT_THEME_RESOLUTION_INPUT, mode: 'dark', highContrast: false }),
      resolveTheme({ ...DEFAULT_THEME_RESOLUTION_INPUT, mode: 'dark', highContrast: true }),
      resolveTheme({ ...DEFAULT_THEME_RESOLUTION_INPUT, mode: 'light', highContrast: false }),
      resolveTheme({ ...DEFAULT_THEME_RESOLUTION_INPUT, mode: 'light', highContrast: true }),
    ];

    for (const theme of themeModes) {
      for (const tier of RATING_TIER_KEYS) {
        const swatch = theme.ratingTierColors[tier];
        expect(swatch.background.length).toBeGreaterThan(0);
        expect(swatch.text.length).toBeGreaterThan(0);
        expect(swatch.border.length).toBeGreaterThan(0);
        expect(swatch.dot.length).toBeGreaterThan(0);
      }
    }

    for (const tier of RATED_TIER_KEYS) {
      expect(i18nResources.tr.catalog.detail.ratingTiers[tier].length).toBeGreaterThan(0);
      expect(i18nResources.en.catalog.detail.ratingTiers[tier].length).toBeGreaterThan(0);
      expect(i18nResources.tr.catalog.detail.ratingTierRanges[tier].length).toBeGreaterThan(0);
      expect(i18nResources.en.catalog.detail.ratingTierRanges[tier].length).toBeGreaterThan(0);
    }

    const matrix = buildEpisodeRatingMatrix(
      [makeSeason(1), makeSeason(2)],
      [
        makeEpisode(1, 1, 9.8),
        makeEpisode(1, 2, 8.4),
        makeEpisode(2, 1, 4.2),
      ],
    );
    expect(matrix.hasAnyRating).toBe(true);
    expect(matrix.mode).toBe('multiSeason');
    expect(matrix.summary.highest?.tier).toBe('absoluteCinema');
    expect(matrix.summary.lowest?.tier).toBe('garbage');
  });
});
