import type { PrimaryMediaKind } from '@/types';
import { normalizeCatalogText, type ContentLanguage } from '@/features/catalog/core';

export const SUPPORTED_SINGLE_CHAR_TITLES: readonly string[] = ['m', 'k', 'x', 'q', 'v'];

const EXTERNAL_ID_PATTERNS: readonly RegExp[] = [
  /^tt\d+$/i,
  /^imdb:tt\d+$/i,
  /^tmdb:\d+$/i,
  /^anilist:\d+$/i,
  /^kitsu:\d+$/i,
  /^mal:\d+$/i,
  /^mangaupdates:\d+$/i,
];

export function normalizeSearchQuery(raw: string): string {
  return normalizeCatalogText(raw);
}

export function isExternalIdQuery(raw: string): boolean {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return false;
  }
  return EXTERNAL_ID_PATTERNS.some((pattern) => pattern.test(trimmed));
}

export function isSupportedSingleCharTitle(raw: string): boolean {
  const normalized = normalizeSearchQuery(raw);
  return normalized.length === 1 && SUPPORTED_SINGLE_CHAR_TITLES.includes(normalized);
}

export function shouldTriggerSearch(raw: string, isComposing: boolean): boolean {
  if (isComposing) {
    return false;
  }
  if (isExternalIdQuery(raw)) {
    return true;
  }
  if (isSupportedSingleCharTitle(raw)) {
    return true;
  }
  return normalizeSearchQuery(raw).length >= 2;
}

export interface SearchNormalizedKeyParams {
  readonly normalizedQuery: string;
  readonly category: PrimaryMediaKind | 'all';
  readonly contentLanguage: ContentLanguage;
  readonly region: string;
}

export function createSearchNormalizedKey(params: SearchNormalizedKeyParams): string {
  return JSON.stringify([
    params.normalizedQuery,
    params.category,
    params.contentLanguage,
    params.region,
  ]);
}
