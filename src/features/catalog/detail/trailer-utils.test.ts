import type { MediaVideo } from '@/types';

import {
  buildTrailerEmbedUrl,
  buildTrailerExternalUrl,
  buildTrailerThumbnailUrl,
  isValidVideoKey,
  pickPrimaryTrailer,
  sortTrailers,
} from './trailer-utils';

function makeVideo(overrides: Partial<MediaVideo> & Pick<MediaVideo, 'id'>): MediaVideo {
  return {
    site: 'youtube',
    key: 'dQw4w9WgXcQ',
    videoType: 'trailer',
    title: 'Sample Trailer',
    language: 'en',
    isOfficial: true,
    publishedAt: '2025-01-10T12:00:00Z',
    thumbnailUrl: null,
    ...overrides,
  };
}

describe('trailer-utils', () => {
  test('isValidVideoKey validates youtube and vimeo keys strictly', () => {
    expect(isValidVideoKey('youtube', 'dQw4w9WgXcQ')).toBe(true);
    expect(isValidVideoKey('youtube', 'aB_12-34XyZ')).toBe(true);
    expect(isValidVideoKey('youtube', 'short')).toBe(false);
    expect(isValidVideoKey('youtube', 'dQw4w9WgXcQ1')).toBe(false);
    expect(isValidVideoKey('youtube', 'dQw4w9WgX?Q')).toBe(false);
    expect(isValidVideoKey('youtube', ' dQw4w9WgXcQ')).toBe(false);

    expect(isValidVideoKey('vimeo', '123456789')).toBe(true);
    expect(isValidVideoKey('vimeo', '42')).toBe(true);
    expect(isValidVideoKey('vimeo', '')).toBe(false);
    expect(isValidVideoKey('vimeo', '123abc')).toBe(false);
    expect(isValidVideoKey('vimeo', '123/456')).toBe(false);
  });

  test('sortTrailers filters invalid keys, deduplicates by site:key, and sorts by priority', () => {
    const trailers: MediaVideo[] = [
      makeVideo({
        id: 'invalid-yt',
        key: 'bad-key',
      }),
      makeVideo({
        id: 'unofficial-trailer',
        key: '11111111111',
        isOfficial: false,
        videoType: 'trailer',
      }),
      makeVideo({
        id: 'official-ending',
        key: '22222222222',
        videoType: 'ending',
      }),
      makeVideo({
        id: 'official-clip',
        key: '33333333333',
        videoType: 'clip',
      }),
      makeVideo({
        id: 'official-opening',
        key: '44444444444',
        videoType: 'opening',
      }),
      makeVideo({
        id: 'official-teaser',
        key: '55555555555',
        videoType: 'teaser',
      }),
      makeVideo({
        id: 'official-en-older',
        key: '66666666666',
        language: 'en-US',
        publishedAt: '2024-01-01T00:00:00Z',
      }),
      makeVideo({
        id: 'official-en-newer',
        key: '77777777777',
        language: 'en',
        publishedAt: '2025-05-01T00:00:00Z',
      }),
      makeVideo({
        id: 'official-tr-null-date',
        key: '88888888888',
        language: 'tr-TR',
        publishedAt: null,
      }),
      makeVideo({
        id: 'official-tr-dated',
        key: '99999999999',
        language: 'tr',
        publishedAt: '2025-02-01T00:00:00Z',
      }),
      makeVideo({
        id: 'duplicate-unofficial',
        key: '99999999999',
        isOfficial: false,
        language: 'en',
      }),
    ];

    const sorted = sortTrailers(trailers, 'tr');

    expect(sorted.map((item) => item.id)).toEqual([
      'official-tr-dated',
      'official-tr-null-date',
      'official-en-newer',
      'official-en-older',
      'official-teaser',
      'official-opening',
      'official-clip',
      'official-ending',
      'unofficial-trailer',
    ]);
  });

  test('sortTrailers breaks full ties deterministically by id ascending', () => {
    const trailers: MediaVideo[] = [
      makeVideo({ id: 'v-b', key: 'aaaaaaaaaaa', publishedAt: '2025-03-01T00:00:00Z' }),
      makeVideo({ id: 'v-a', key: 'bbbbbbbbbbb', publishedAt: '2025-03-01T00:00:00Z' }),
    ];

    const sorted = sortTrailers(trailers, 'en');
    expect(sorted.map((item) => item.id)).toEqual(['v-a', 'v-b']);
  });

  test('pickPrimaryTrailer returns top trailer or null when none valid', () => {
    const valid = makeVideo({ id: 'v-1', key: 'abcdefghijk', language: 'tr' });
    const secondary = makeVideo({ id: 'v-2', key: 'klmnopqrstu', language: 'en' });

    expect(pickPrimaryTrailer([secondary, valid], 'tr')?.id).toBe('v-1');
    expect(pickPrimaryTrailer([makeVideo({ id: 'bad', key: 'nope' })], 'tr')).toBeNull();
    expect(pickPrimaryTrailer([], 'en')).toBeNull();
  });

  test('buildTrailerEmbedUrl and buildTrailerExternalUrl handle youtube, vimeo, and invalid keys', () => {
    expect(buildTrailerEmbedUrl({ site: 'youtube', key: 'dQw4w9WgXcQ' })).toBe(
      'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?playsinline=1&rel=0&modestbranding=1',
    );
    expect(buildTrailerEmbedUrl({ site: 'vimeo', key: '987654321' })).toBe(
      'https://player.vimeo.com/video/987654321?dnt=1',
    );
    expect(buildTrailerEmbedUrl({ site: 'youtube', key: 'invalid' })).toBeNull();
    expect(buildTrailerEmbedUrl({ site: 'vimeo', key: 'invalid' })).toBeNull();

    expect(buildTrailerExternalUrl({ site: 'youtube', key: 'dQw4w9WgXcQ' })).toBe(
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    );
    expect(buildTrailerExternalUrl({ site: 'vimeo', key: '987654321' })).toBe(
      'https://vimeo.com/987654321',
    );
    expect(buildTrailerExternalUrl({ site: 'youtube', key: 'invalid' })).toBeNull();
  });

  test('buildTrailerThumbnailUrl prefers explicit thumbnailUrl and falls back to YouTube hqdefault', () => {
    expect(
      buildTrailerThumbnailUrl({
        site: 'youtube',
        key: 'dQw4w9WgXcQ',
        thumbnailUrl: 'https://cdn.example.com/thumb.jpg',
      }),
    ).toBe('https://cdn.example.com/thumb.jpg');

    expect(
      buildTrailerThumbnailUrl({
        site: 'youtube',
        key: 'dQw4w9WgXcQ',
        thumbnailUrl: null,
      }),
    ).toBe('https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg');

    expect(
      buildTrailerThumbnailUrl({
        site: 'vimeo',
        key: '987654321',
        thumbnailUrl: null,
      }),
    ).toBeNull();

    expect(
      buildTrailerThumbnailUrl({
        site: 'youtube',
        key: 'bad',
        thumbnailUrl: null,
      }),
    ).toBeNull();
  });
});
