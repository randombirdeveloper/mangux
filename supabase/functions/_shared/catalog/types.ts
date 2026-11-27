import { z } from 'zod';

export const catalogMediaKindSchema = z.enum([
  'movie',
  'series',
  'anime',
  'manga',
  'manhwa',
  'manhua',
]);
export type CatalogMediaKind = z.infer<typeof catalogMediaKindSchema>;

export const primaryMediaKindSchema = z.enum([
  'movie',
  'series',
  'anime',
  'manga',
  'manhwa',
]);
export type PrimaryMediaKind = z.infer<typeof primaryMediaKindSchema>;

export const trackingFormatSchema = z.enum(['movie', 'episode', 'chapter']);
export type TrackingFormat = z.infer<typeof trackingFormatSchema>;

export const releaseStatusSchema = z.enum([
  'ongoing',
  'completed',
  'hiatus',
  'upcoming',
  'unknown',
]);
export type ReleaseStatus = z.infer<typeof releaseStatusSchema>;

export const catalogProviderIdSchema = z.enum([
  'prototype',
  'tmdb',
  'anilist',
  'kitsu',
  'mal',
  'mangaupdates',
]);
export type CatalogProviderId = z.infer<typeof catalogProviderIdSchema>;

export const externalIdNamespaceSchema = z.enum([
  'tmdb',
  'imdb',
  'anilist',
  'kitsu',
  'mal',
  'mangaupdates',
]);
export type ExternalIdNamespace = z.infer<typeof externalIdNamespaceSchema>;

export const fieldCapabilityModeSchema = z.enum(['disabled', 'live', 'cache', 'index']);
export type FieldCapabilityMode = z.infer<typeof fieldCapabilityModeSchema>;

export const fieldGroupSchema = z.enum([
  'core',
  'titles',
  'overview',
  'artwork',
  'ratings',
  'units',
  'external_ids',
]);
export type FieldGroup = z.infer<typeof fieldGroupSchema>;

export const discoverSortSchema = z.enum([
  'popular',
  'trending',
  'releaseDate',
  'topRated',
]);
export type DiscoverSort = z.infer<typeof discoverSortSchema>;

export const catalogFreshnessSourceSchema = z.enum([
  'prototype',
  'cache',
  'index',
  'live',
]);
export type CatalogFreshnessSource = z.infer<typeof catalogFreshnessSourceSchema>;

export const catalogFreshnessSchema = z.object({
  source: catalogFreshnessSourceSchema,
  fetchedAt: z.string(),
  expiresAt: z.string().nullable(),
  stale: z.boolean(),
  noStore: z.boolean(),
});
export type CatalogFreshness = z.infer<typeof catalogFreshnessSchema>;

export const externalIdRefSchema = z.object({
  namespace: externalIdNamespaceSchema,
  value: z.string().min(1),
});
export type ExternalIdRef = z.infer<typeof externalIdRefSchema>;

export const sourceRatingSchema = z.object({
  provider: catalogProviderIdSchema,
  score: z.number().min(0),
  scale: z.number().positive(),
  voteCount: z.number().int().nonnegative().nullable(),
});
export type SourceRating = z.infer<typeof sourceRatingSchema>;

export const localizedTitleMapSchema = z.object({
  tr: z.string().optional(),
  en: z.string().optional(),
  original: z.string().min(1),
});
export type LocalizedTitleMap = z.infer<typeof localizedTitleMapSchema>;

export const localizedOverviewMapSchema = z.object({
  tr: z.string().optional(),
  en: z.string().optional(),
});
export type LocalizedOverviewMap = z.infer<typeof localizedOverviewMapSchema>;

export const canonicalMediaSeasonSchema = z.object({
  id: z.string().min(1),
  mediaId: z.string().min(1),
  seasonNumber: z.number().int().nonnegative(),
  providerSeasonId: z.string().nullable(),
  title: z.string().nullable(),
  isSpecial: z.boolean(),
  unitCount: z.number().int().nonnegative().nullable(),
});
export type CanonicalMediaSeason = z.infer<typeof canonicalMediaSeasonSchema>;

export const canonicalMediaUnitSchema = z.object({
  id: z.string().min(1),
  mediaId: z.string().min(1),
  seasonId: z.string().nullable(),
  unitType: z.enum(['episode', 'chapter', 'volume']),
  providerUnitId: z.string().nullable(),
  numberLabel: z.string().min(1),
  sortKey: z.number(),
  title: z.string().nullable(),
  overview: z.string().nullable(),
  runtimeMinutes: z.number().int().nonnegative().nullable(),
  runtimeIsEstimate: z.boolean(),
  isSpecial: z.boolean(),
  isReleased: z.boolean(),
  releaseDate: z.string().nullable(),
});
export type CanonicalMediaUnit = z.infer<typeof canonicalMediaUnitSchema>;

export const canonicalMediaItemSchema = z.object({
  id: z.string().min(1),
  kind: catalogMediaKindSchema,
  trackingFormat: trackingFormatSchema,
  titles: localizedTitleMapSchema,
  aliases: z.array(z.string()),
  overview: localizedOverviewMapSchema,
  posterUrl: z.string().url().nullable(),
  backdropUrl: z.string().url().nullable(),
  releaseYear: z.number().int().nullable(),
  releaseStatus: releaseStatusSchema,
  genres: z.array(z.string()),
  originCountry: z.string().nullable(),
  originalLanguage: z.string().nullable(),
  totalUnits: z.number().int().nonnegative().nullable(),
  totalVolumes: z.number().int().nonnegative().nullable(),
  runtimeMinutes: z.number().int().nonnegative().nullable(),
  averageUnitRuntimeMinutes: z.number().int().nonnegative().nullable(),
  sourceRating: sourceRatingSchema.nullable(),
  externalIds: z.array(externalIdRefSchema),
  provider: catalogProviderIdSchema,
  providerExternalId: z.string().min(1),
  isPrototype: z.boolean().default(false),
  isManual: z.boolean().default(false),
  policyVersion: z.number().int().nonnegative(),
  expiresAt: z.string().nullable(),
  attribution: z.string().nullable(),
  isTombstoned: z.boolean(),
});
export type CanonicalMediaItem = z.infer<typeof canonicalMediaItemSchema>;

export const canonicalMediaDetailSchema = canonicalMediaItemSchema.extend({
  seasons: z.array(canonicalMediaSeasonSchema),
  units: z.array(canonicalMediaUnitSchema),
});
export type CanonicalMediaDetail = z.infer<typeof canonicalMediaDetailSchema>;

export type CatalogError =
  | {
      readonly kind: 'providerDisabled';
      readonly provider: CatalogProviderId;
      readonly retryable: false;
    }
  | {
      readonly kind: 'unsupportedOperation';
      readonly provider: CatalogProviderId;
      readonly operation: string;
      readonly retryable: false;
    }
  | {
      readonly kind: 'rateLimited';
      readonly provider: CatalogProviderId;
      readonly retryAfterSeconds: number | null;
      readonly retryable: true;
    }
  | {
      readonly kind: 'timeout';
      readonly provider: CatalogProviderId;
      readonly retryable: true;
    }
  | {
      readonly kind: 'aborted';
      readonly provider: CatalogProviderId;
      readonly retryable: false;
    }
  | {
      readonly kind: 'network';
      readonly provider: CatalogProviderId;
      readonly statusCode: number | null;
      readonly retryable: boolean;
    }
  | {
      readonly kind: 'validation';
      readonly message: string;
      readonly retryable: false;
    }
  | {
      readonly kind: 'notFound';
      readonly resource: string;
      readonly retryable: false;
    }
  | {
      readonly kind: 'circuitOpen';
      readonly provider: CatalogProviderId;
      readonly retryable: true;
    }
  | {
      readonly kind: 'unknown';
      readonly message: string;
      readonly retryable: boolean;
    };

export type CatalogResult<T> =
  | { readonly ok: true; readonly data: T }
  | { readonly ok: false; readonly error: CatalogError };
