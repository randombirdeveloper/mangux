import { z } from 'zod';
import {
  catalogMediaDetailSchema,
  catalogMediaItemSchema,
  type CatalogMediaDetail,
  type CatalogMediaItem,
  type ExternalIdRef,
  type LocalizedOverviewMap,
  type LocalizedTitleMap,
  type MediaUnit,
  type ProviderId,
} from '@/types';

export const contentLanguageSchema = z.enum(['tr', 'en', 'original']);
export type ContentLanguage = z.infer<typeof contentLanguageSchema>;

const COMBINING_DIACRITICS_PATTERN = /[\u0300-\u036f]/g;
const WHITESPACE_PATTERN = /\s+/g;

export function normalizeCatalogText(raw: string): string {
  const turkishMapped = raw
    .replace(/\u0130/g, 'i')
    .replace(/I/g, 'i')
    .replace(/\u0131/g, 'i');

  return turkishMapped
    .toLowerCase()
    .normalize('NFD')
    .replace(COMBINING_DIACRITICS_PATTERN, '')
    .normalize('NFC')
    .replace(/\u0131/g, 'i')
    .trim()
    .replace(WHITESPACE_PATTERN, ' ');
}

export function resolveMediaTitle(
  titles: LocalizedTitleMap,
  contentLanguage: ContentLanguage,
): string {
  if (contentLanguage === 'original') {
    if (titles.original.trim().length > 0) {
      return titles.original;
    }
    if (titles.en !== undefined && titles.en.trim().length > 0) {
      return titles.en;
    }
    if (titles.tr !== undefined && titles.tr.trim().length > 0) {
      return titles.tr;
    }
    return titles.original;
  }
  const preferred = contentLanguage === 'tr' ? titles.tr : titles.en;
  if (preferred !== undefined && preferred.trim().length > 0) {
    return preferred;
  }
  if (titles.original.trim().length > 0) {
    return titles.original;
  }
  const fallback = contentLanguage === 'tr' ? titles.en : titles.tr;
  if (fallback !== undefined && fallback.trim().length > 0) {
    return fallback;
  }
  return titles.original;
}

export function resolveMediaOverview(
  overview: LocalizedOverviewMap,
  contentLanguage: ContentLanguage,
  fallbackLanguage: 'tr' | 'en' = 'en',
): string | null {
  const effectiveLanguage = contentLanguage === 'original' ? fallbackLanguage : contentLanguage;
  const preferred = effectiveLanguage === 'tr' ? overview.tr : overview.en;
  if (preferred !== undefined && preferred.trim().length > 0) {
    return preferred;
  }
  const fallback = effectiveLanguage === 'tr' ? overview.en : overview.tr;
  if (fallback !== undefined && fallback.trim().length > 0) {
    return fallback;
  }
  return null;
}

export function formatExternalId(ref: ExternalIdRef): string {
  if (ref.namespace === 'imdb') {
    return ref.value.toLowerCase();
  }
  return `${ref.namespace}:${ref.value}`.toLowerCase();
}

export function extractExternalIdTokens(externalIds: readonly ExternalIdRef[]): readonly string[] {
  const tokens: string[] = [];
  for (const ref of externalIds) {
    const normalizedValue = ref.value.trim().toLowerCase();
    if (normalizedValue.length === 0) {
      continue;
    }
    tokens.push(`${ref.namespace}:${normalizedValue}`);
    if (ref.namespace === 'imdb') {
      tokens.push(normalizedValue);
    }
  }
  return tokens;
}

export function isMediaItemExpired(
  item: Pick<CatalogMediaItem, 'expiresAt'>,
  now: Date = new Date(),
): boolean {
  if (item.expiresAt === null) {
    return false;
  }
  const expiresMs = Date.parse(item.expiresAt);
  if (Number.isNaN(expiresMs)) {
    return true;
  }
  return expiresMs <= now.getTime();
}

export function applyTombstoneToMediaItem(item: CatalogMediaItem): CatalogMediaItem {
  return {
    ...item,
    aliases: [],
    overview: {},
    posterUrl: null,
    backdropUrl: null,
    genres: [],
    sourceRating: null,
    externalIds: [],
    isTombstoned: true,
    expiresAt: null,
    attribution: null,
  };
}

export function applyTombstoneToMediaDetail(detail: CatalogMediaDetail): CatalogMediaDetail {
  const base = applyTombstoneToMediaItem(detail);
  return {
    ...base,
    seasons: detail.seasons.map((season) => ({
      ...season,
      title: null,
    })),
    units: detail.units.map((unit) => ({
      ...unit,
      providerUnitId: null,
      title: null,
      overview: null,
      sourceRating: null,
    })),
    trailers: [],
    cast: [],
    episodeRatings: undefined,
  };
}

export function shouldStripProviderFields(
  item: CatalogMediaItem,
  options?: {
    readonly now?: Date | undefined;
    readonly disabledProviders?: readonly ProviderId[] | undefined;
  },
): boolean {
  if (item.isTombstoned) {
    return true;
  }
  if (isMediaItemExpired(item, options?.now)) {
    return true;
  }
  if (
    options?.disabledProviders !== undefined &&
    options.disabledProviders.includes(item.provider)
  ) {
    return true;
  }
  return false;
}

export function sanitizeCatalogMediaItem(
  item: CatalogMediaItem,
  options?: {
    readonly now?: Date | undefined;
    readonly disabledProviders?: readonly ProviderId[] | undefined;
  },
): CatalogMediaItem {
  if (shouldStripProviderFields(item, options)) {
    return applyTombstoneToMediaItem(item);
  }
  return item;
}

export function sanitizeCatalogMediaDetail(
  detail: CatalogMediaDetail,
  options?: {
    readonly now?: Date | undefined;
    readonly disabledProviders?: readonly ProviderId[] | undefined;
  },
): CatalogMediaDetail {
  const sortedUnits = sortMediaUnits(detail.units);
  const normalized: CatalogMediaDetail = {
    ...detail,
    units: sortedUnits,
  };
  if (shouldStripProviderFields(normalized, options)) {
    return applyTombstoneToMediaDetail(normalized);
  }
  return normalized;
}

export function deduplicateCatalogItems(items: readonly CatalogMediaItem[]): CatalogMediaItem[] {
  const seen = new Set<string>();
  const unique: CatalogMediaItem[] = [];
  for (const item of items) {
    if (seen.has(item.id)) {
      continue;
    }
    seen.add(item.id);
    unique.push(item);
  }
  return unique;
}

export function sortMediaUnits(units: readonly MediaUnit[]): MediaUnit[] {
  return [...units].sort((left, right) => {
    if (left.sortKey !== right.sortKey) {
      return left.sortKey - right.sortKey;
    }
    return left.id.localeCompare(right.id);
  });
}

export function stripDetailToSummary(detail: CatalogMediaDetail): CatalogMediaItem {
  return {
    id: detail.id,
    kind: detail.kind,
    trackingFormat: detail.trackingFormat,
    titles: detail.titles,
    aliases: detail.aliases,
    overview: detail.overview,
    posterUrl: detail.posterUrl,
    backdropUrl: detail.backdropUrl,
    releaseYear: detail.releaseYear,
    releaseStatus: detail.releaseStatus,
    genres: detail.genres,
    originCountry: detail.originCountry,
    originalLanguage: detail.originalLanguage,
    totalUnits: detail.totalUnits,
    totalVolumes: detail.totalVolumes,
    runtimeMinutes: detail.runtimeMinutes,
    averageUnitRuntimeMinutes: detail.averageUnitRuntimeMinutes,
    sourceRating: detail.sourceRating,
    externalIds: detail.externalIds,
    provider: detail.provider,
    isPrototype: detail.isPrototype,
    isManual: detail.isManual,
    isTombstoned: detail.isTombstoned,
    policyVersion: detail.policyVersion,
    expiresAt: detail.expiresAt,
    attribution: detail.attribution,
  };
}

export function parseCatalogMediaItem(input: unknown): CatalogMediaItem | null {
  const parsed = catalogMediaItemSchema.safeParse(input);
  if (!parsed.success) {
    return null;
  }
  return parsed.data;
}

export function parseCatalogMediaDetail(input: unknown): CatalogMediaDetail | null {
  const parsed = catalogMediaDetailSchema.safeParse(input);
  if (!parsed.success) {
    return null;
  }
  return parsed.data;
}
