export {
  ALL_DISCOVER_SORTS,
  ALL_PRIMARY_MEDIA_KINDS,
  DEFAULT_LIVE_PROVIDER_CAPABILITIES,
  PROTOTYPE_ATTRIBUTION,
  PROTOTYPE_PROVIDER_CAPABILITIES,
  TMDB_ATTRIBUTION,
  createLiveProviderCapabilities,
  getCapabilitiesForCatalogMode,
  getCategoryAvailability,
  getEnabledDiscoveryCategories,
  getProviderAttributions,
  getSupportedSortsForCategory,
  isCategoryDiscoveryEnabled,
  type CatalogMode,
  type CategoryAvailability,
  type LiveProviderFlags,
  type ProviderAttribution,
  type ProviderCapabilityDescriptor,
} from './provider-registry';

export {
  applyTombstoneToMediaDetail,
  applyTombstoneToMediaItem,
  contentLanguageSchema,
  deduplicateCatalogItems,
  extractExternalIdTokens,
  formatExternalId,
  isMediaItemExpired,
  normalizeCatalogText,
  parseCatalogMediaDetail,
  parseCatalogMediaItem,
  resolveMediaOverview,
  resolveMediaTitle,
  sanitizeCatalogMediaDetail,
  sanitizeCatalogMediaItem,
  shouldStripProviderFields,
  sortMediaUnits,
  stripDetailToSummary,
  type ContentLanguage,
} from './normalizer';

export {
  PROTOTYPE_CATALOG_DETAILS,
  PROTOTYPE_CATALOG_ITEMS,
  PROTOTYPE_FEATURED_IDS,
  PROTOTYPE_GENRES,
  PROTOTYPE_TRENDING_IDS,
} from './prototype-data';

export {
  CatalogRepositoryError,
  catalogFreshnessSchema,
  catalogPageResponseSchema,
  extractAppError,
  homeShelfSchema,
  homeShelvesResponseSchema,
  isAbortError,
  mediaDetailResponseSchema,
  personDetailResponseSchema,
  type CatalogFreshness,
  type CatalogPageResponse,
  type CatalogRepository,
  type DiscoverRequest,
  type HomeShelf,
  type HomeShelvesRequest,
  type HomeShelvesResponse,
  type MediaDetailResponse,
  type MediaDetailsRequest,
  type PersonDetailResponse,
  type PersonDetailsRequest,
  type SearchRequest,
} from './repository';

export {
  PrototypeCatalogRepository,
  createPrototypeCatalogRepository,
  type PrototypeCatalogFaultConfig,
} from './prototype-catalog-repository';

export {
  FallbackCatalogRepository,
  RemoteCatalogRepository,
  createFallbackCatalogRepository,
  createRemoteCatalogRepository,
  parseRetryAfterHeader,
  type FallbackCatalogRepositoryConfig,
  type RemoteCatalogRepositoryConfig,
} from './remote-catalog-repository';

export {
  createHomeShelvesQueryKey,
  useHomeShelves,
  type HomeShelvesQueryKey,
  type HomeShelvesQueryKeyParams,
  type UseHomeShelvesOptions,
  type UseHomeShelvesResult,
} from './use-home-shelves';

export {
  createMediaDetailsQueryKey,
  useBatchMediaDetails,
  useEffectiveSafeModePreference,
  useMediaDetails,
  type MediaDetailsEpisodeRatingsVariant,
  type MediaDetailsQueryKey,
  type MediaDetailsQueryKeyParams,
  type UseBatchMediaDetailsOptions,
  type UseBatchMediaDetailsResult,
  type UseMediaDetailsOptions,
  type UseMediaDetailsResult,
} from './use-media-details';
