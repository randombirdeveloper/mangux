import type {
  DiscoverSort,
  PrimaryMediaKind,
  ProviderCapabilityMode,
  ProviderId,
} from '@/types';

export type CatalogMode = 'prototype' | 'remote';

export interface ProviderAttribution {
  readonly provider: ProviderId;
  readonly name: string;
  readonly noticeKey: string;
  readonly legalNotice: string;
  readonly logoAssetKey: string | null;
  readonly homepageUrl: string | null;
  readonly requiredOnPublicProfile: boolean;
}

export interface ProviderCapabilityDescriptor {
  readonly provider: ProviderId;
  readonly mode: ProviderCapabilityMode;
  readonly categories: readonly PrimaryMediaKind[];
  readonly supportedSorts: readonly DiscoverSort[];
  readonly supportsLiveDiscovery: boolean;
  readonly supportsSearch: boolean;
  readonly supportsExternalIdLookup: boolean;
  readonly allowPublicProfileDisplay: boolean;
  readonly allowClientCache: boolean;
  readonly manualFallbackRecommended: boolean;
  readonly policyVersion: number;
  readonly attribution: ProviderAttribution | null;
}

export interface CategoryAvailability {
  readonly category: PrimaryMediaKind;
  readonly liveDiscoveryEnabled: boolean;
  readonly searchEnabled: boolean;
  readonly prototypeEnabled: boolean;
  readonly manualAddSupported: boolean;
  readonly activeProviders: readonly ProviderId[];
  readonly supportedSorts: readonly DiscoverSort[];
}

export interface LiveProviderFlags {
  readonly tmdbMode?: ProviderCapabilityMode | undefined;
  readonly anilistMode?: ProviderCapabilityMode | undefined;
  readonly kitsuMode?: ProviderCapabilityMode | undefined;
  readonly malMode?: ProviderCapabilityMode | undefined;
  readonly mangaupdatesMode?: ProviderCapabilityMode | undefined;
}

export const ALL_PRIMARY_MEDIA_KINDS: readonly PrimaryMediaKind[] = [
  'movie',
  'series',
  'anime',
  'manga',
  'manhwa',
  'manhua',
];

export const ALL_DISCOVER_SORTS: readonly DiscoverSort[] = [
  'popular',
  'trending',
  'releaseDate',
  'topRated',
];

export const TMDB_ATTRIBUTION: ProviderAttribution = {
  provider: 'tmdb',
  name: 'TMDB',
  noticeKey: 'credits.tmdbNotice',
  legalNotice: 'This product uses the TMDB API but is not endorsed or certified by TMDB.',
  logoAssetKey: 'tmdb-logo',
  homepageUrl: 'https://www.themoviedb.org',
  requiredOnPublicProfile: true,
};

export const PROTOTYPE_ATTRIBUTION: ProviderAttribution = {
  provider: 'prototype',
  name: 'Mangux Prototype Catalog',
  noticeKey: 'credits.prototypeNotice',
  legalNotice: 'Fictional prototype catalog data for local development and testing.',
  logoAssetKey: null,
  homepageUrl: null,
  requiredOnPublicProfile: false,
};

const MANUAL_PROVIDER_CAPABILITY: ProviderCapabilityDescriptor = {
  provider: 'manual',
  mode: 'index',
  categories: ALL_PRIMARY_MEDIA_KINDS,
  supportedSorts: [],
  supportsLiveDiscovery: false,
  supportsSearch: false,
  supportsExternalIdLookup: false,
  allowPublicProfileDisplay: false,
  allowClientCache: true,
  manualFallbackRecommended: true,
  policyVersion: 1,
  attribution: null,
};

export const PROTOTYPE_PROVIDER_CAPABILITIES: readonly ProviderCapabilityDescriptor[] = [
  {
    provider: 'prototype',
    mode: 'index',
    categories: ALL_PRIMARY_MEDIA_KINDS,
    supportedSorts: ALL_DISCOVER_SORTS,
    supportsLiveDiscovery: true,
    supportsSearch: true,
    supportsExternalIdLookup: true,
    allowPublicProfileDisplay: false,
    allowClientCache: true,
    manualFallbackRecommended: false,
    policyVersion: 1,
    attribution: PROTOTYPE_ATTRIBUTION,
  },
  MANUAL_PROVIDER_CAPABILITY,
];

function isModeActive(mode: ProviderCapabilityMode): boolean {
  return mode !== 'disabled';
}

export function createLiveProviderCapabilities(
  flags?: LiveProviderFlags,
): readonly ProviderCapabilityDescriptor[] {
  const tmdbMode: ProviderCapabilityMode = flags?.tmdbMode ?? 'disabled';
  const anilistMode: ProviderCapabilityMode = flags?.anilistMode ?? 'disabled';
  const kitsuMode: ProviderCapabilityMode = flags?.kitsuMode ?? 'disabled';
  const malMode: ProviderCapabilityMode = flags?.malMode ?? 'disabled';
  const mangaupdatesMode: ProviderCapabilityMode = flags?.mangaupdatesMode ?? 'disabled';

  return [
    {
      provider: 'tmdb',
      mode: tmdbMode,
      categories: ['movie', 'series'],
      supportedSorts: ALL_DISCOVER_SORTS,
      supportsLiveDiscovery: isModeActive(tmdbMode),
      supportsSearch: isModeActive(tmdbMode),
      supportsExternalIdLookup: isModeActive(tmdbMode),
      allowPublicProfileDisplay: isModeActive(tmdbMode),
      allowClientCache: tmdbMode === 'cache' || tmdbMode === 'index',
      manualFallbackRecommended: !isModeActive(tmdbMode),
      policyVersion: 1,
      attribution: TMDB_ATTRIBUTION,
    },
    {
      provider: 'anilist',
      mode: anilistMode,
      categories: ['anime', 'manga'],
      supportedSorts: ['popular', 'trending', 'topRated'],
      supportsLiveDiscovery: false,
      supportsSearch: isModeActive(anilistMode),
      supportsExternalIdLookup: isModeActive(anilistMode),
      allowPublicProfileDisplay: false,
      allowClientCache: false,
      manualFallbackRecommended: true,
      policyVersion: 1,
      attribution: {
        provider: 'anilist',
        name: 'AniList',
        noticeKey: 'credits.anilistNotice',
        legalNotice: 'AniList metadata is subject to AniList API terms of use.',
        logoAssetKey: null,
        homepageUrl: 'https://anilist.co',
        requiredOnPublicProfile: false,
      },
    },
    {
      provider: 'kitsu',
      mode: kitsuMode,
      categories: ['anime', 'manga', 'manhwa', 'manhua'],
      supportedSorts: ['popular', 'trending', 'topRated'],
      supportsLiveDiscovery: isModeActive(kitsuMode),
      supportsSearch: isModeActive(kitsuMode),
      supportsExternalIdLookup: isModeActive(kitsuMode),
      allowPublicProfileDisplay: false,
      allowClientCache: kitsuMode === 'cache' || kitsuMode === 'index',
      manualFallbackRecommended: !isModeActive(kitsuMode),
      policyVersion: 1,
      attribution: {
        provider: 'kitsu',
        name: 'Kitsu',
        noticeKey: 'credits.kitsuNotice',
        legalNotice: 'Kitsu metadata is subject to Kitsu API terms.',
        logoAssetKey: null,
        homepageUrl: 'https://kitsu.app',
        requiredOnPublicProfile: false,
      },
    },
    {
      provider: 'mal',
      mode: malMode,
      categories: ['anime', 'manga'],
      supportedSorts: ['popular', 'topRated'],
      supportsLiveDiscovery: isModeActive(malMode),
      supportsSearch: isModeActive(malMode),
      supportsExternalIdLookup: isModeActive(malMode),
      allowPublicProfileDisplay: false,
      allowClientCache: malMode === 'cache' || malMode === 'index',
      manualFallbackRecommended: !isModeActive(malMode),
      policyVersion: 1,
      attribution: {
        provider: 'mal',
        name: 'MyAnimeList',
        noticeKey: 'credits.malNotice',
        legalNotice: 'MyAnimeList metadata is subject to MyAnimeList API agreement.',
        logoAssetKey: null,
        homepageUrl: 'https://myanimelist.net',
        requiredOnPublicProfile: false,
      },
    },
    {
      provider: 'mangaupdates',
      mode: mangaupdatesMode,
      categories: ['manga', 'manhwa', 'manhua'],
      supportedSorts: [],
      supportsLiveDiscovery: false,
      supportsSearch: isModeActive(mangaupdatesMode),
      supportsExternalIdLookup: isModeActive(mangaupdatesMode),
      allowPublicProfileDisplay: false,
      allowClientCache: mangaupdatesMode === 'cache' || mangaupdatesMode === 'index',
      manualFallbackRecommended: !isModeActive(mangaupdatesMode),
      policyVersion: 1,
      attribution: {
        provider: 'mangaupdates',
        name: 'MangaUpdates',
        noticeKey: 'credits.mangaupdatesNotice',
        legalNotice: 'MangaUpdates metadata is subject to MangaUpdates API terms.',
        logoAssetKey: null,
        homepageUrl: 'https://www.mangaupdates.com',
        requiredOnPublicProfile: false,
      },
    },
    MANUAL_PROVIDER_CAPABILITY,
  ];
}

export const DEFAULT_LIVE_PROVIDER_CAPABILITIES: readonly ProviderCapabilityDescriptor[] =
  createLiveProviderCapabilities();

export function getCapabilitiesForCatalogMode(
  mode: CatalogMode,
  flags?: LiveProviderFlags,
): readonly ProviderCapabilityDescriptor[] {
  if (mode === 'prototype') {
    return PROTOTYPE_PROVIDER_CAPABILITIES;
  }
  return createLiveProviderCapabilities(flags);
}

export function getSupportedSortsForCategory(
  category: PrimaryMediaKind | 'all',
  capabilities: readonly ProviderCapabilityDescriptor[],
): readonly DiscoverSort[] {
  const activeProviders = capabilities.filter((capability) => {
    if (capability.mode === 'disabled' || !capability.supportsLiveDiscovery) {
      return false;
    }
    if (category === 'all') {
      return true;
    }
    return capability.categories.includes(category);
  });

  if (activeProviders.length === 0) {
    return [];
  }

  const supportedSet = new Set<DiscoverSort>();
  for (const provider of activeProviders) {
    for (const sort of provider.supportedSorts) {
      supportedSet.add(sort);
    }
  }

  return ALL_DISCOVER_SORTS.filter((sort) => supportedSet.has(sort));
}

export function getCategoryAvailability(
  capabilities: readonly ProviderCapabilityDescriptor[],
): readonly CategoryAvailability[] {
  return ALL_PRIMARY_MEDIA_KINDS.map((category) => {
    const activeDiscoveryProviders = capabilities.filter(
      (capability) =>
        capability.mode !== 'disabled' &&
        capability.supportsLiveDiscovery &&
        capability.categories.includes(category),
    );
    const activeSearchProviders = capabilities.filter(
      (capability) => capability.mode !== 'disabled' && capability.supportsSearch && capability.categories.includes(category),
    );
    const prototypeEnabled = activeDiscoveryProviders.some(
      (capability) => capability.provider === 'prototype',
    );
    const liveDiscoveryEnabled = activeDiscoveryProviders.some(
      (capability) => capability.provider !== 'prototype',
    );
    const manualAddSupported = capabilities.some(
      (capability) =>
        capability.provider === 'manual' &&
        capability.mode !== 'disabled' &&
        capability.categories.includes(category),
    );

    return {
      category,
      liveDiscoveryEnabled,
      searchEnabled: activeSearchProviders.some((capability) => capability.provider !== 'prototype'),
      prototypeEnabled,
      manualAddSupported,
      activeProviders: activeDiscoveryProviders.map((provider) => provider.provider),
      supportedSorts: getSupportedSortsForCategory(category, capabilities),
    };
  });
}

export function getEnabledDiscoveryCategories(
  capabilities: readonly ProviderCapabilityDescriptor[],
): readonly PrimaryMediaKind[] {
  return getCategoryAvailability(capabilities)
    .filter((entry) => entry.liveDiscoveryEnabled || entry.prototypeEnabled)
    .map((entry) => entry.category);
}

export function isCategoryDiscoveryEnabled(
  category: PrimaryMediaKind,
  capabilities: readonly ProviderCapabilityDescriptor[],
): boolean {
  return capabilities.some(
    (capability) =>
      capability.mode !== 'disabled' &&
      capability.supportsLiveDiscovery &&
      capability.categories.includes(category),
  );
}

export function getProviderAttributions(
  capabilities: readonly ProviderCapabilityDescriptor[],
): readonly ProviderAttribution[] {
  const seen = new Set<ProviderId>();
  const attributions: ProviderAttribution[] = [];
  for (const capability of capabilities) {
    if (capability.mode === 'disabled' || capability.attribution === null) {
      continue;
    }
    if (seen.has(capability.provider)) {
      continue;
    }
    seen.add(capability.provider);
    attributions.push(capability.attribution);
  }
  return attributions;
}
