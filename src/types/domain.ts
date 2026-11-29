import { z } from 'zod';

export const mediaKindSchema = z.enum([
  'movie',
  'series',
  'anime',
  'manga',
  'manhwa',
  'manhua',
]);
export type MediaKind = z.infer<typeof mediaKindSchema>;

export const primaryMediaKindSchema = z.enum([
  'movie',
  'series',
  'anime',
  'manga',
  'manhwa',
  'manhua',
]);
export type PrimaryMediaKind = z.infer<typeof primaryMediaKindSchema>;

export const trackingUnitTypeSchema = z.enum(['movie', 'episode', 'chapter']);
export type TrackingUnitType = z.infer<typeof trackingUnitTypeSchema>;

export const mediaReleaseStatusSchema = z.enum([
  'ongoing',
  'completed',
  'hiatus',
  'upcoming',
  'unknown',
]);
export type MediaReleaseStatus = z.infer<typeof mediaReleaseStatusSchema>;

export const trackingStatusSchema = z.enum([
  'planned',
  'inProgress',
  'completed',
  'paused',
  'dropped',
]);
export type TrackingStatus = z.infer<typeof trackingStatusSchema>;

export const providerIdSchema = z.enum([
  'prototype',
  'tmdb',
  'anilist',
  'kitsu',
  'mal',
  'mangaupdates',
  'manual',
]);
export type ProviderId = z.infer<typeof providerIdSchema>;

export const providerCapabilityModeSchema = z.enum([
  'disabled',
  'live',
  'cache',
  'index',
]);
export type ProviderCapabilityMode = z.infer<typeof providerCapabilityModeSchema>;

export const externalIdNamespaceSchema = z.enum([
  'tmdb',
  'imdb',
  'anilist',
  'kitsu',
  'mal',
  'mangaupdates',
]);
export type ExternalIdNamespace = z.infer<typeof externalIdNamespaceSchema>;

export const externalIdRefSchema = z.object({
  namespace: externalIdNamespaceSchema,
  value: z.string().min(1),
});
export type ExternalIdRef = z.infer<typeof externalIdRefSchema>;

export const mediaSourceRatingSchema = z.object({
  provider: z.union([providerIdSchema, z.literal('imdb')]),
  score: z.number().min(0),
  scale: z.number().positive(),
  voteCount: z.number().int().nonnegative().nullable(),
});
export type MediaSourceRating = z.infer<typeof mediaSourceRatingSchema>;

export const localizedTextMapSchema = z.object({
  tr: z.string().optional(),
  en: z.string().optional(),
  original: z.string().min(1),
});
export type LocalizedTitleMap = z.infer<typeof localizedTextMapSchema>;

export const localizedOverviewMapSchema = z.object({
  tr: z.string().optional(),
  en: z.string().optional(),
});
export type LocalizedOverviewMap = z.infer<typeof localizedOverviewMapSchema>;

export const mediaSeasonSchema = z.object({
  id: z.string().min(1),
  mediaId: z.string().min(1),
  seasonNumber: z.number().int().nonnegative(),
  title: z.string().nullable(),
  isSpecial: z.boolean(),
  unitCount: z.number().int().nonnegative().nullable(),
});
export type MediaSeason = z.infer<typeof mediaSeasonSchema>;

export const mediaVideoSiteSchema = z.enum(['youtube', 'vimeo']);
export type MediaVideoSite = z.infer<typeof mediaVideoSiteSchema>;

export const mediaVideoTypeSchema = z.enum([
  'trailer',
  'teaser',
  'clip',
  'opening',
  'ending',
]);
export type MediaVideoType = z.infer<typeof mediaVideoTypeSchema>;

export const mediaVideoSchema = z.object({
  id: z.string().min(1),
  site: mediaVideoSiteSchema,
  key: z.string().min(1),
  videoType: mediaVideoTypeSchema,
  title: z.string().min(1),
  language: z.string().nullable(),
  isOfficial: z.boolean(),
  publishedAt: z.string().nullable(),
  thumbnailUrl: z.string().url().nullable(),
});
export type MediaVideo = z.infer<typeof mediaVideoSchema>;

export const mediaCastRoleKindSchema = z.enum(['cast', 'voice']);
export type MediaCastRoleKind = z.infer<typeof mediaCastRoleKindSchema>;

export const mediaCastMemberSchema = z.object({
  id: z.string().min(1),
  personId: z.string().nullable(),
  personName: z.string().min(1),
  characterName: z.string().nullable(),
  roleKind: mediaCastRoleKindSchema,
  billingOrder: z.number().int().nonnegative(),
  profileUrl: z.string().url().nullable(),
  voiceLanguage: z.string().nullable(),
  episodeCount: z.number().int().nonnegative().nullable(),
});
export type MediaCastMember = z.infer<typeof mediaCastMemberSchema>;

export const mediaUnitSchema = z.object({
  id: z.string().min(1),
  mediaId: z.string().min(1),
  seasonId: z.string().nullable(),
  unitType: z.enum(['episode', 'chapter', 'volume']),
  providerUnitId: z.string().nullable(),
  numberLabel: z.string().min(1),
  sortKey: z.number(),
  title: z.string().nullable(),
  overview: z.string().nullable(),
  runtimeMinutes: z.number().nonnegative().nullable(),
  runtimeIsEstimate: z.boolean(),
  isSpecial: z.boolean(),
  isReleased: z.boolean(),
  releaseDate: z.string().nullable(),
  sourceRating: mediaSourceRatingSchema.nullable().optional(),
});
export type MediaUnit = z.infer<typeof mediaUnitSchema>;

export const catalogMediaItemSchema = z.object({
  id: z.string().min(1),
  kind: mediaKindSchema,
  trackingFormat: trackingUnitTypeSchema,
  titles: localizedTextMapSchema,
  aliases: z.array(z.string()),
  overview: localizedOverviewMapSchema,
  posterUrl: z.string().url().nullable(),
  backdropUrl: z.string().url().nullable(),
  releaseYear: z.number().int().nullable(),
  releaseStatus: mediaReleaseStatusSchema,
  genres: z.array(z.string()),
  originCountry: z.string().nullable(),
  originalLanguage: z.string().nullable(),
  totalUnits: z.number().int().nonnegative().nullable(),
  totalVolumes: z.number().int().nonnegative().nullable(),
  runtimeMinutes: z.number().nonnegative().nullable(),
  averageUnitRuntimeMinutes: z.number().nonnegative().nullable(),
  sourceRating: mediaSourceRatingSchema.nullable(),
  externalIds: z.array(externalIdRefSchema),
  provider: providerIdSchema,
  isPrototype: z.boolean(),
  isManual: z.boolean(),
  isTombstoned: z.boolean(),
  policyVersion: z.number().int().nonnegative(),
  expiresAt: z.string().nullable(),
  attribution: z.string().nullable(),
});
export type CatalogMediaItem = z.infer<typeof catalogMediaItemSchema>;

export const catalogMediaDetailSchema = catalogMediaItemSchema.extend({
  seasons: z.array(mediaSeasonSchema),
  units: z.array(mediaUnitSchema),
  trailers: z.array(mediaVideoSchema).optional(),
  cast: z.array(mediaCastMemberSchema).optional(),
  episodeRatings: z.object({
    source: z.literal('imdb'),
    via: z.literal('omdb'),
    status: z.enum(['ready', 'partial', 'unavailable']),
    fetchedAt: z.string().datetime(),
    attribution: z.string(),
  }).optional(),
});
export type CatalogMediaDetail = z.infer<typeof catalogMediaDetailSchema>;

export const catalogPersonCreditSchema = z.object({
  media: catalogMediaItemSchema,
  characters: z.array(z.string()),
  episodeCount: z.number().int().nonnegative().nullable(),
});
export type CatalogPersonCredit = z.infer<typeof catalogPersonCreditSchema>;

export const catalogPersonSchema = z.object({
  id: z.string().min(1),
  provider: providerIdSchema,
  name: z.string().min(1),
  biography: z.string().nullable(),
  birthday: z.string().date().nullable(),
  deathday: z.string().date().nullable(),
  birthplace: z.string().nullable(),
  department: z.string().nullable(),
  alsoKnownAs: z.array(z.string()),
  profileUrl: z.string().url().nullable(),
  credits: z.array(catalogPersonCreditSchema),
  nextPage: z.number().int().positive().nullable(),
  partial: z.boolean(),
  attribution: z.string().nullable(),
});
export type CatalogPerson = z.infer<typeof catalogPersonSchema>;

export const chapterProgressModeSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('units'),
    completedUnitIds: z.array(z.string()),
    volumeCount: z.number().int().nonnegative(),
  }),
  z.object({
    mode: z.literal('counter'),
    chapterCount: z.number().nonnegative(),
    volumeCount: z.number().int().nonnegative(),
  }),
  z.object({
    mode: z.literal('label'),
    lastLabel: z.string(),
    volumeCount: z.number().int().nonnegative(),
  }),
]);
export type ChapterProgressMode = z.infer<typeof chapterProgressModeSchema>;

export const episodeProgressSchema = z.object({
  seasonNumber: z.number().int().nonnegative().nullable(),
  episodeNumber: z.number().nonnegative(),
});
export type EpisodeProgress = z.infer<typeof episodeProgressSchema>;

export const syncStateSchema = z.enum(['local', 'synced', 'pending', 'conflict']);
export type SyncState = z.infer<typeof syncStateSchema>;

export const userMediaEntrySchema = z.object({
  id: z.string().min(1),
  scopeId: z.string().min(1),
  mediaId: z.string().min(1),
  mediaKind: mediaKindSchema,
  trackingFormat: trackingUnitTypeSchema,
  status: trackingStatusSchema,
  score: z.number().int().min(0).max(100).nullable(),
  isFavorite: z.boolean(),
  privateNote: z.string().nullable(),
  showInShowcase: z.boolean(),
  activeRunId: z.string().min(1),
  runCount: z.number().int().positive(),
  chapterProgress: chapterProgressModeSchema,
  episodeProgress: episodeProgressSchema.nullable().optional(),
  revision: z.number().int().nonnegative(),
  updatedAt: z.string(),
  lastProgressAt: z.string().nullable().optional(),
  syncState: syncStateSchema,
  isManual: z.boolean(),
  snapshotTitle: z.string().min(1),
  snapshotPosterUrl: z.string().nullable(),
  snapshotTotalUnits: z.number().int().nonnegative().nullable(),
  snapshotReleaseStatus: mediaReleaseStatusSchema,
  snapshotRuntimeMinutes: z.number().nonnegative().nullable(),
});
export type UserMediaEntry = z.infer<typeof userMediaEntrySchema>;

export const unitProgressRecordSchema = z.object({
  id: z.string().min(1),
  scopeId: z.string().min(1),
  mediaId: z.string().min(1),
  unitId: z.string().min(1),
  runId: z.string().min(1),
  unitType: z.enum(['movie', 'episode', 'chapter', 'volume']),
  runtimeMinutes: z.number().nonnegative().nullable(),
  runtimeIsEstimate: z.boolean(),
  completedAt: z.string(),
  undoneAt: z.string().nullable(),
  actionId: z.string().min(1),
});
export type UnitProgressRecord = z.infer<typeof unitProgressRecordSchema>;

export const trackingEventTypeSchema = z.enum([
  'add',
  'status_change',
  'complete_movie',
  'undo_movie',
  'complete_unit',
  'undo_unit',
  'set_episode_progress',
  'set_chapter_units',
  'set_counter',
  'set_label',
  'set_score',
  'set_note',
  'set_favorite',
  'set_showcase',
  'start_rewatch',
  'delete_entry',
  'resolve_conflict',
]);
export type TrackingEventType = z.infer<typeof trackingEventTypeSchema>;

export const trackingEventRecordSchema = z.object({
  actionId: z.string().min(1),
  scopeId: z.string().min(1),
  mediaId: z.string().min(1),
  runId: z.string().min(1),
  eventType: trackingEventTypeSchema,
  payloadJson: z.string(),
  payloadHash: z.string().min(1),
  expectedRevision: z.number().int().nonnegative(),
  createdAt: z.string(),
});
export type TrackingEventRecord = z.infer<typeof trackingEventRecordSchema>;

export const authStatusSchema = z.enum([
  'booting',
  'guest',
  'authenticated',
  'reauthRequired',
]);
export type AuthStatus = z.infer<typeof authStatusSchema>;

export const themeModeSchema = z.enum(['dark', 'light', 'system']);
export type ThemeMode = z.infer<typeof themeModeSchema>;

export const darkSurfaceSchema = z.enum(['black', 'graphite']);
export type DarkSurface = z.infer<typeof darkSurfaceSchema>;

export const lightSurfaceSchema = z.enum(['cloud', 'light']);
export type LightSurface = z.infer<typeof lightSurfaceSchema>;

export const accentColorSchema = z.enum(['red', 'blue', 'cyan', 'orange']);
export type AccentColor = z.infer<typeof accentColorSchema>;

export const uiLanguageSchema = z.enum(['tr', 'en']);
export type UiLanguage = z.infer<typeof uiLanguageSchema>;

export const discoverSortSchema = z.enum([
  'popular',
  'trending',
  'releaseDate',
  'topRated',
]);
export type DiscoverSort = z.infer<typeof discoverSortSchema>;

export const pinnedTierBoardSummarySchema = z.object({
  shareId: z.string().min(1),
  kind: z.enum(['list', 'template']),
  title: z.string().min(1),
  version: z.number().int().positive(),
  position: z.number().int().min(0).max(2),
});
export type PinnedTierBoardSummary = z.infer<typeof pinnedTierBoardSummarySchema>;

export const publicProfileSummarySchema = z.object({
  handle: z.string().min(3).max(32),
  displayName: z.string().min(1).max(64),
  bio: z.string().max(280).nullable(),
  avatarUrl: z.string().url().nullable(),
  showStats: z.boolean(),
  showShowcase: z.boolean(),
  showcaseItems: z
    .array(
      z.object({
        mediaId: z.string().min(1),
        title: z.string().min(1),
        kind: mediaKindSchema,
        posterUrl: z.string().url().nullable(),
        position: z.number().int().min(0).max(5),
      }),
    )
    .max(6),
  pinnedTierBoards: z.array(pinnedTierBoardSummarySchema).max(3).optional(),
  stats: z
    .object({
      totalWatchMinutes: z.number().nonnegative(),
      estimatedWatchMinutes: z.number().nonnegative(),
      watchRuntimeCoverageRatio: z.number().min(0).max(1),
      completedMovies: z.number().int().nonnegative(),
      completedEpisodes: z.number().int().nonnegative(),
      chaptersRead: z.number().nonnegative(),
      volumesRead: z.number().int().nonnegative(),
      countsByKind: z.record(mediaKindSchema, z.number().int().nonnegative()),
      averageScoreOutOfTen: z.number().min(0).max(10).nullable(),
    })
    .nullable(),
  attributions: z.array(z.string()),
  updatedAt: z.string(),
});
export type PublicProfileSummary = z.infer<typeof publicProfileSummarySchema>;
