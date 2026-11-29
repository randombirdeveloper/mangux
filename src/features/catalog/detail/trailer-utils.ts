import type { MediaVideo, MediaVideoSite, MediaVideoType } from '@/types';

const YOUTUBE_KEY_PATTERN = /^[A-Za-z0-9_-]{11}$/;
const VIMEO_KEY_PATTERN = /^\d+$/;

const VIDEO_TYPE_PRIORITY: Readonly<Record<MediaVideoType, number>> = {
  trailer: 0,
  teaser: 1,
  opening: 2,
  clip: 3,
  ending: 4,
};

function normalizeLanguagePrefix(language: string | null | undefined): string | null {
  if (language === null || language === undefined) {
    return null;
  }
  const trimmed = language.trim().toLowerCase();
  if (trimmed.length === 0) {
    return null;
  }
  const primary = trimmed.split(/[-_]/)[0];
  return primary !== undefined && primary.length > 0 ? primary : null;
}

function matchesPreferredLanguage(
  videoLanguage: string | null,
  preferredPrefix: string | null,
): boolean {
  if (preferredPrefix === null) {
    return false;
  }
  const videoPrefix = normalizeLanguagePrefix(videoLanguage);
  return videoPrefix !== null && videoPrefix === preferredPrefix;
}

function parsePublishedTimestamp(publishedAt: string | null): number | null {
  if (publishedAt === null) {
    return null;
  }
  const parsed = Date.parse(publishedAt);
  return Number.isFinite(parsed) ? parsed : null;
}

export function isValidVideoKey(site: MediaVideoSite, key: string): boolean {
  if (site === 'youtube') {
    return YOUTUBE_KEY_PATTERN.test(key);
  }
  return VIMEO_KEY_PATTERN.test(key);
}

export function sortTrailers(
  trailers: readonly MediaVideo[],
  preferredLanguage?: string | null,
): MediaVideo[] {
  const preferredPrefix = normalizeLanguagePrefix(preferredLanguage);

  const validTrailers = trailers.filter((video) => isValidVideoKey(video.site, video.key));

  const sorted = [...validTrailers].sort((a, b) => {
    if (a.isOfficial !== b.isOfficial) {
      return a.isOfficial ? -1 : 1;
    }

    const typeDelta = VIDEO_TYPE_PRIORITY[a.videoType] - VIDEO_TYPE_PRIORITY[b.videoType];
    if (typeDelta !== 0) {
      return typeDelta;
    }

    const aLangMatch = matchesPreferredLanguage(a.language, preferredPrefix);
    const bLangMatch = matchesPreferredLanguage(b.language, preferredPrefix);
    if (aLangMatch !== bLangMatch) {
      return aLangMatch ? -1 : 1;
    }

    const aTime = parsePublishedTimestamp(a.publishedAt);
    const bTime = parsePublishedTimestamp(b.publishedAt);
    if (aTime !== bTime) {
      if (aTime === null) {
        return 1;
      }
      if (bTime === null) {
        return -1;
      }
      return bTime - aTime;
    }

    if (a.id < b.id) {
      return -1;
    }
    if (a.id > b.id) {
      return 1;
    }
    return 0;
  });

  const seenKeys = new Set<string>();
  const deduplicated: MediaVideo[] = [];
  for (const video of sorted) {
    const dedupeKey = video.site + ':' + video.key;
    if (!seenKeys.has(dedupeKey)) {
      seenKeys.add(dedupeKey);
      deduplicated.push(video);
    }
  }

  return deduplicated;
}

export function pickPrimaryTrailer(
  trailers: readonly MediaVideo[],
  preferredLanguage?: string | null,
): MediaVideo | null {
  const sorted = sortTrailers(trailers, preferredLanguage);
  return sorted[0] ?? null;
}

export function buildTrailerEmbedUrl(video: Pick<MediaVideo, 'site' | 'key'>): string | null {
  if (!isValidVideoKey(video.site, video.key)) {
    return null;
  }
  if (video.site === 'youtube') {
    return (
      'https://www.youtube-nocookie.com/embed/' +
      video.key +
      '?playsinline=1&rel=0&modestbranding=1'
    );
  }
  return 'https://player.vimeo.com/video/' + video.key + '?dnt=1';
}

export function buildTrailerExternalUrl(video: Pick<MediaVideo, 'site' | 'key'>): string | null {
  if (!isValidVideoKey(video.site, video.key)) {
    return null;
  }
  if (video.site === 'youtube') {
    return 'https://www.youtube.com/watch?v=' + video.key;
  }
  return 'https://vimeo.com/' + video.key;
}

export function buildTrailerThumbnailUrl(
  video: Pick<MediaVideo, 'site' | 'key' | 'thumbnailUrl'>,
): string | null {
  if (video.thumbnailUrl !== null && video.thumbnailUrl.trim().length > 0) {
    return video.thumbnailUrl;
  }
  if (video.site === 'youtube' && isValidVideoKey(video.site, video.key)) {
    return 'https://i.ytimg.com/vi/' + video.key + '/hqdefault.jpg';
  }
  return null;
}
