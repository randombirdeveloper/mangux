import {
  type CanonicalMediaDetail,
  type CanonicalMediaItem,
  type CatalogMediaKind,
  type CatalogProviderId,
  type FieldCapabilityMode,
  type FieldGroup,
} from './types.ts';

export interface CatalogTtlTargets {
  readonly trending: number;
  readonly shelf: number;
  readonly detail: number;
  readonly empty: number;
}

export const DEFAULT_TTL_SECONDS: CatalogTtlTargets = {
  trending: 900,
  shelf: 3600,
  detail: 86400,
  empty: 60,
};

export type CatalogCacheSurface = keyof CatalogTtlTargets;

export interface FieldCapabilityMatrix {
  readonly core: FieldCapabilityMode;
  readonly titles: FieldCapabilityMode;
  readonly overview: FieldCapabilityMode;
  readonly artwork: FieldCapabilityMode;
  readonly ratings: FieldCapabilityMode;
  readonly units: FieldCapabilityMode;
  readonly external_ids: FieldCapabilityMode;
}

export interface ProviderPolicy {
  readonly provider: CatalogProviderId;
  readonly policyVersion: number;
  readonly killSwitch: boolean;
  readonly defaultMode: FieldCapabilityMode;
  readonly fieldCapabilities: FieldCapabilityMatrix;
  readonly allowedKinds: readonly CatalogMediaKind[];
  readonly allowPublicProfile: boolean;
  readonly allowClientStorage: boolean;
  readonly allowImageCache: boolean;
  readonly noStore: boolean;
  readonly maxTtlSeconds: number;
  readonly attributionText: string | null;
  readonly allowTierLocalRef?: boolean | undefined;
  readonly allowTierRemoteRef?: boolean | undefined;
  readonly allowTierPublicText?: boolean | undefined;
  readonly allowTierPublicPoster?: boolean | undefined;
  readonly allowTierTemplateClone?: boolean | undefined;
}

export const TMDB_ATTRIBUTION_TEXT =
  'This product uses the TMDB API but is not endorsed or certified by TMDB.';

const DISABLED_MATRIX: FieldCapabilityMatrix = {
  core: 'disabled',
  titles: 'disabled',
  overview: 'disabled',
  artwork: 'disabled',
  ratings: 'disabled',
  units: 'disabled',
  external_ids: 'disabled',
};

export function createDefaultDisabledPolicy(
  provider: CatalogProviderId,
  allowedKinds: readonly CatalogMediaKind[],
  attributionText: string | null = null,
): ProviderPolicy {
  return {
    provider,
    policyVersion: 1,
    killSwitch: true,
    defaultMode: 'disabled',
    fieldCapabilities: DISABLED_MATRIX,
    allowedKinds,
    allowPublicProfile: false,
    allowClientStorage: false,
    allowImageCache: false,
    noStore: true,
    maxTtlSeconds: 0,
    attributionText,
    allowTierLocalRef: false,
    allowTierRemoteRef: false,
    allowTierPublicText: false,
    allowTierPublicPoster: false,
    allowTierTemplateClone: false,
  };
}

export const DEFAULT_PROVIDER_POLICIES: Readonly<Record<CatalogProviderId, ProviderPolicy>> = {
  prototype: {
    provider: 'prototype',
    policyVersion: 1,
    killSwitch: false,
    defaultMode: 'index',
    fieldCapabilities: {
      core: 'index',
      titles: 'index',
      overview: 'index',
      artwork: 'index',
      ratings: 'index',
      units: 'index',
      external_ids: 'index',
    },
    allowedKinds: ['movie', 'series', 'anime', 'manga', 'manhwa'],
    allowPublicProfile: true,
    allowClientStorage: true,
    allowImageCache: true,
    noStore: false,
    maxTtlSeconds: DEFAULT_TTL_SECONDS.detail,
    attributionText: null,
    allowTierLocalRef: true,
    allowTierRemoteRef: true,
    allowTierPublicText: true,
    allowTierPublicPoster: true,
    allowTierTemplateClone: true,
  },
  tmdb: createDefaultDisabledPolicy('tmdb', ['movie', 'series'], TMDB_ATTRIBUTION_TEXT),
  anilist: createDefaultDisabledPolicy('anilist', ['anime', 'manga']),
  kitsu: createDefaultDisabledPolicy('kitsu', ['anime', 'manga', 'manhwa']),
  mal: createDefaultDisabledPolicy('mal', ['anime', 'manga', 'manhwa']),
  mangaupdates: createDefaultDisabledPolicy('mangaupdates', ['manga', 'manhwa']),
};

export function isProviderEnabled(policy: ProviderPolicy): boolean {
  return !policy.killSwitch && policy.defaultMode !== 'disabled';
}

export function isKindAllowedByPolicy(
  policy: ProviderPolicy,
  kind: CatalogMediaKind,
): boolean {
  return isProviderEnabled(policy) && policy.allowedKinds.includes(kind);
}

export function getFieldCapability(
  policy: ProviderPolicy,
  fieldGroup: FieldGroup,
): FieldCapabilityMode {
  if (policy.killSwitch || policy.defaultMode === 'disabled') {
    return 'disabled';
  }
  return policy.fieldCapabilities[fieldGroup];
}

export function canPersistToIndex(policy: ProviderPolicy, fieldGroup: FieldGroup = 'core'): boolean {
  if (policy.noStore || !isProviderEnabled(policy)) {
    return false;
  }
  return getFieldCapability(policy, fieldGroup) === 'index';
}

export function canCacheSurface(policy: ProviderPolicy): boolean {
  if (policy.noStore || !isProviderEnabled(policy)) {
    return false;
  }
  return policy.defaultMode === 'cache' || policy.defaultMode === 'index';
}

export function computeEffectiveTtlSeconds(
  policy: ProviderPolicy,
  surface: CatalogCacheSurface,
  headerMaxAgeSeconds?: number | null,
): number {
  if (!canCacheSurface(policy)) {
    return 0;
  }
  const target = DEFAULT_TTL_SECONDS[surface];
  const policyCap = policy.maxTtlSeconds > 0 ? Math.min(target, policy.maxTtlSeconds) : 0;
  if (headerMaxAgeSeconds !== undefined && headerMaxAgeSeconds !== null && headerMaxAgeSeconds >= 0) {
    return Math.min(policyCap, headerMaxAgeSeconds);
  }
  return policyCap;
}

export function computeExpiresAtIso(
  policy: ProviderPolicy,
  surface: CatalogCacheSurface,
  nowMs: number = Date.now(),
): string | null {
  const ttl = computeEffectiveTtlSeconds(policy, surface);
  if (ttl <= 0) {
    return null;
  }
  return new Date(nowMs + ttl * 1000).toISOString();
}

export function isPolicyVersionValid(
  itemPolicyVersion: number,
  activePolicy: ProviderPolicy,
): boolean {
  return isProviderEnabled(activePolicy) && itemPolicyVersion >= activePolicy.policyVersion;
}

export function filterMediaItemByPolicy(
  item: CanonicalMediaItem,
  policy: ProviderPolicy,
): CanonicalMediaItem {
  const overviewAllowed = getFieldCapability(policy, 'overview') !== 'disabled';
  const artworkAllowed = getFieldCapability(policy, 'artwork') !== 'disabled';
  const ratingsAllowed = getFieldCapability(policy, 'ratings') !== 'disabled';
  const externalIdsAllowed = getFieldCapability(policy, 'external_ids') !== 'disabled';

  return {
    ...item,
    overview: overviewAllowed ? item.overview : {},
    posterUrl: artworkAllowed ? item.posterUrl : null,
    backdropUrl: artworkAllowed ? item.backdropUrl : null,
    sourceRating: ratingsAllowed ? item.sourceRating : null,
    externalIds: externalIdsAllowed ? item.externalIds : [],
    policyVersion: policy.policyVersion,
    attribution: policy.attributionText ?? item.attribution,
  };
}

export function filterMediaDetailByPolicy(
  detail: CanonicalMediaDetail,
  policy: ProviderPolicy,
): CanonicalMediaDetail {
  const base = filterMediaItemByPolicy(detail, policy);
  const unitsAllowed = getFieldCapability(policy, 'units') !== 'disabled';
  return {
    ...base,
    seasons: unitsAllowed ? detail.seasons : [],
    units: unitsAllowed ? detail.units : [],
  };
}

export function applyTombstoneToDetail(detail: CanonicalMediaDetail): CanonicalMediaDetail {
  return {
    ...detail,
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
    seasons: [],
    units: [],
  };
}

export function resolveProviderPolicy(
  provider: CatalogProviderId,
  policies?: Readonly<Partial<Record<CatalogProviderId, ProviderPolicy>>>,
): ProviderPolicy | undefined {
  if (policies === undefined) {
    return undefined;
  }
  return policies[provider] ?? DEFAULT_PROVIDER_POLICIES[provider];
}
