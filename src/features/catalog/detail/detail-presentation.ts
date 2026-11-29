import type { ContentLanguage } from '@/i18n';
import type { MediaVideo, UiLanguage } from '@/types';

export const MULTI_SEASON_COLLAPSE_THRESHOLD = 14;
export const MULTI_SEASON_PREVIEW_ROWS = 12;
export const SINGLE_SEASON_PREVIEW_CELLS = 24;

const VOICE_LANGUAGE_MAP: Readonly<Record<string, string>> = {
  japanese: 'JP',
  ja: 'JP',
  jp: 'JP',
  english: 'EN',
  en: 'EN',
  turkish: 'TR',
  tr: 'TR',
  korean: 'KR',
  ko: 'KR',
  kr: 'KR',
  chinese: 'ZH',
  mandarin: 'ZH',
  cantonese: 'ZH',
  zh: 'ZH',
  french: 'FR',
  fr: 'FR',
  german: 'DE',
  de: 'DE',
  spanish: 'ES',
  es: 'ES',
  italian: 'IT',
  it: 'IT',
  portuguese: 'PT',
  pt: 'PT',
};

export function extractPersonInitials(personName: string): string {
  const parts = personName
    .trim()
    .split(/\s+/)
    .filter((part) => part.length > 0);
  if (parts.length === 0) {
    return '';
  }
  const first = parts[0];
  if (first === undefined) {
    return '';
  }
  if (parts.length === 1) {
    return first.slice(0, 2).toUpperCase();
  }
  const last = parts[parts.length - 1];
  const firstChar = first.charAt(0);
  const lastChar = last !== undefined ? last.charAt(0) : '';
  return (firstChar + lastChar).toUpperCase();
}

export function formatVoiceLanguageBadge(voiceLanguage: string | null): string | null {
  if (voiceLanguage === null) {
    return null;
  }
  const normalized = voiceLanguage.trim().toLowerCase();
  if (normalized.length === 0) {
    return null;
  }
  const direct = VOICE_LANGUAGE_MAP[normalized];
  if (direct !== undefined) {
    return direct;
  }
  const primary = normalized.split(/[-_\s]/)[0];
  if (primary !== undefined && primary.length > 0) {
    const mappedPrimary = VOICE_LANGUAGE_MAP[primary];
    if (mappedPrimary !== undefined) {
      return mappedPrimary;
    }
    if (primary.length === 2 && /^[a-z]{2}$/.test(primary)) {
      return primary.toUpperCase();
    }
  }
  return null;
}

export function resolveVisibleEpisodeNumbers(
  episodeNumbers: readonly number[],
  expanded: boolean,
): { readonly items: readonly number[]; readonly canToggle: boolean } {
  const canToggle = episodeNumbers.length > MULTI_SEASON_COLLAPSE_THRESHOLD;
  if (!canToggle || expanded) {
    return { items: episodeNumbers, canToggle };
  }
  return {
    items: episodeNumbers.slice(0, MULTI_SEASON_PREVIEW_ROWS),
    canToggle,
  };
}

export function resolveVisibleSingleSeasonCells<T>(
  cells: readonly T[],
  expanded: boolean,
): { readonly items: readonly T[]; readonly canToggle: boolean } {
  const canToggle = cells.length > SINGLE_SEASON_PREVIEW_CELLS;
  if (!canToggle || expanded) {
    return { items: cells, canToggle };
  }
  return {
    items: cells.slice(0, SINGLE_SEASON_PREVIEW_CELLS),
    canToggle,
  };
}

export function resolveActiveTrailer(
  sortedTrailers: readonly MediaVideo[],
  selectedTrailerId: string | null,
): MediaVideo | null {
  if (sortedTrailers.length === 0) {
    return null;
  }
  if (selectedTrailerId !== null) {
    const matched = sortedTrailers.find((trailer) => trailer.id === selectedTrailerId);
    if (matched !== undefined) {
      return matched;
    }
  }
  return sortedTrailers[0] ?? null;
}

export function resolvePreferredTrailerLanguage(
  contentLanguage: ContentLanguage,
  uiLanguage: UiLanguage,
): UiLanguage {
  return contentLanguage === 'original' ? uiLanguage : contentLanguage;
}

export function resolveRatingInspectorTitle(
  unitTitle: string | null,
  showSpoilers: boolean,
): { readonly hiddenBySpoiler: boolean; readonly text: string | null } {
  if (!showSpoilers) {
    return { hiddenBySpoiler: true, text: null };
  }
  const trimmed = unitTitle !== null ? unitTitle.trim() : '';
  return {
    hiddenBySpoiler: false,
    text: trimmed.length > 0 ? trimmed : null,
  };
}
