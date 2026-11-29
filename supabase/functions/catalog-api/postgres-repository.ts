import { z } from 'zod';
import {
  canonicalMediaDetailSchema,
  canonicalMediaItemSchema,
  catalogMediaKindSchema,
  catalogProviderIdSchema,
  DEFAULT_PROVIDER_POLICIES,
  discoverSortSchema,
  fieldCapabilityModeSchema,
  primaryMediaKindSchema,
  releaseStatusSchema,
  trackingFormatSchema,
  type CanonicalMediaDetail,
  type CanonicalMediaItem,
  type CatalogMediaKind,
  type CatalogProviderId,
  type DiscoverSort,
  type PrimaryMediaKind,
  type ProviderPolicy,
} from '../_shared/catalog/index.ts';
import type { SupabaseRestClient, SupabaseRestResult } from '../_shared/supabase-admin.ts';
import type {
  CatalogHomeShelf,
  CatalogIndexQueryResult,
  CatalogIndexRepository,
} from './handler.ts';

const rpcPageResultSchema = z.object({
  items: z.array(z.unknown()).default([]),
  totalCount: z.number().int().nonnegative().default(0),
  snapshotVersion: z.string().min(1).default('v0'),
  partial: z.boolean().default(false),
});

const shelfMetadataRowSchema = z.object({
  shelf_key: z.string().min(1),
  kind: catalogMediaKindSchema.nullable().optional(),
  sort_mode: discoverSortSchema.default('popular'),
  provider: catalogProviderIdSchema.default('prototype'),
  time_window: z.enum(['day', 'week', 'season', 'all']).nullable().optional(),
});

const providerPolicyRowSchema = z.object({
  provider: catalogProviderIdSchema,
  policy_version: z.number().int().nonnegative(),
  kill_switch: z.boolean(),
  default_mode: fieldCapabilityModeSchema,
  field_capabilities: z
    .object({
      core: fieldCapabilityModeSchema.default('disabled'),
      titles: fieldCapabilityModeSchema.default('disabled'),
      overview: fieldCapabilityModeSchema.default('disabled'),
      artwork: fieldCapabilityModeSchema.default('disabled'),
      ratings: fieldCapabilityModeSchema.default('disabled'),
      units: fieldCapabilityModeSchema.default('disabled'),
      external_ids: fieldCapabilityModeSchema.default('disabled'),
      videos: fieldCapabilityModeSchema.default('disabled'),
      credits: fieldCapabilityModeSchema.default('disabled'),
    })
    .default({
      core: 'disabled',
      titles: 'disabled',
      overview: 'disabled',
      artwork: 'disabled',
      ratings: 'disabled',
      units: 'disabled',
      external_ids: 'disabled',
      videos: 'disabled',
      credits: 'disabled',
    }),
  allowed_kinds: z.array(catalogMediaKindSchema).default([]),
  allow_public_profile: z.boolean().default(false),
  allow_client_storage: z.boolean().default(false),
  allow_image_cache: z.boolean().default(false),
  no_store: z.boolean().default(true),
  max_ttl_seconds: z.number().int().nonnegative().default(0),
  attribution_text: z.string().nullable().optional(),
});

const tombstonedMediaRowSchema = z.object({
  id: z.string().min(1),
  kind: catalogMediaKindSchema,
  tracking_format: trackingFormatSchema,
  original_title: z.string().min(1),
  titles: z
    .object({
      tr: z.string().optional(),
      en: z.string().optional(),
      original: z.string().optional(),
    })
    .optional(),
  release_year: z.number().int().nullable().optional(),
  release_status: releaseStatusSchema.default('unknown'),
  origin_country: z.string().nullable().optional(),
  original_language: z.string().nullable().optional(),
  total_units: z.number().int().nonnegative().nullable().optional(),
  total_volumes: z.number().int().nonnegative().nullable().optional(),
  runtime_minutes: z.number().int().nonnegative().nullable().optional(),
  average_unit_runtime_minutes: z.number().int().nonnegative().nullable().optional(),
  provider: catalogProviderIdSchema,
  policy_version: z.number().int().nonnegative(),
  is_tombstoned: z.boolean(),
});

const providerItemMediaIdRowSchema = z.object({
  media_id: z.string().uuid(),
});

const uuidSchema = z.string().uuid();

interface DefaultHomeShelfQuery {
  readonly id: string;
  readonly kind: PrimaryMediaKind | null;
  readonly sort: DiscoverSort;
  readonly timeWindow: 'day' | 'week' | 'season' | 'all' | null;
  readonly titleKey: string;
}

const DEFAULT_HOME_SHELF_KINDS: readonly PrimaryMediaKind[] = [
  'movie',
  'series',
  'anime',
  'manga',
  'manhwa',
  'manhua',
];

function buildDefaultHomeShelfQueries(): readonly DefaultHomeShelfQuery[] {
  return [
    {
      id: 'trending',
      kind: null,
      sort: 'trending',
      timeWindow: 'week',
      titleKey: 'catalog.shelves.trending',
    },
    {
      id: 'top-rated',
      kind: null,
      sort: 'topRated',
      timeWindow: 'all',
      titleKey: 'catalog.shelves.topRated',
    },
    ...DEFAULT_HOME_SHELF_KINDS.map(
      (kind): DefaultHomeShelfQuery => ({
        id: `index:${kind}:popular`,
        kind,
        sort: 'popular',
        timeWindow: null,
        titleKey: resolveShelfTitleKey(kind, 'popular'),
      }),
    ),
  ];
}

function resolveShelfTitleKey(kind: CatalogMediaKind | null | undefined, sort: DiscoverSort): string {
  if (sort === 'trending' && (kind === null || kind === undefined)) {
    return 'catalog.shelves.trending';
  }
  switch (kind) {
    case 'movie':
      return 'catalog.shelves.movies';
    case 'series':
      return 'catalog.shelves.series';
    case 'anime':
      return 'catalog.shelves.anime';
    case 'manga':
      return 'catalog.shelves.manga';
    case 'manhwa':
      return 'catalog.shelves.manhwa';
    case 'manhua':
      return 'catalog.shelves.manhua';
    default:
      return sort === 'topRated' ? 'catalog.shelves.topRated' : 'catalog.shelves.popular';
  }
}

function toPrimaryKind(kind: CatalogMediaKind | null | undefined): PrimaryMediaKind | null {
  if (kind === null || kind === undefined) {
    return null;
  }
  const parsed = primaryMediaKindSchema.safeParse(kind);
  return parsed.success ? parsed.data : null;
}

function normalizeParsedItems(rawItems: readonly unknown[]): CanonicalMediaItem[] {
  const items: CanonicalMediaItem[] = [];
  for (const raw of rawItems) {
    const parsed = canonicalMediaItemSchema.safeParse(raw);
    if (!parsed.success) {
      continue;
    }
    items.push({
      ...parsed.data,
      isPrototype: parsed.data.provider === 'prototype',
      isManual: false,
    });
  }
  return items;
}

function parseProviderExternalIdentifier(id: string): {
  readonly provider: CatalogProviderId;
  readonly externalId: string;
} | null {
  const parts = id.split(':');
  if (parts.length < 2) {
    return null;
  }
  const providerParsed = catalogProviderIdSchema.safeParse(parts[0]);
  if (!providerParsed.success) {
    return null;
  }
  const externalId = parts[parts.length - 1];
  if (externalId === undefined || externalId.trim().length === 0) {
    return null;
  }
  return {
    provider: providerParsed.data,
    externalId: externalId.trim(),
  };
}

export async function loadProviderPolicies(
  client: SupabaseRestClient,
): Promise<Partial<Record<CatalogProviderId, ProviderPolicy>>> {
  const result = await client.select(
    'provider_policy',
    'select=provider,policy_version,kill_switch,default_mode,field_capabilities,allowed_kinds,allow_public_profile,allow_client_storage,allow_image_cache,no_store,max_ttl_seconds,attribution_text',
  );

  const merged: Partial<Record<CatalogProviderId, ProviderPolicy>> = {
    ...DEFAULT_PROVIDER_POLICIES,
  };

  if (!result.ok || !Array.isArray(result.data)) {
    return merged;
  }

  for (const rawRow of result.data) {
    const parsed = providerPolicyRowSchema.safeParse(rawRow);
    if (!parsed.success) {
      continue;
    }
    const row = parsed.data;
    merged[row.provider] = {
      provider: row.provider,
      policyVersion: row.policy_version,
      killSwitch: row.kill_switch,
      defaultMode: row.default_mode,
      fieldCapabilities: row.field_capabilities,
      allowedKinds: row.allowed_kinds,
      allowPublicProfile: row.allow_public_profile,
      allowClientStorage: row.allow_client_storage,
      allowImageCache: row.allow_image_cache,
      noStore: row.no_store,
      maxTtlSeconds: row.max_ttl_seconds,
      attributionText: row.attribution_text ?? null,
    };
  }

  return merged;
}

async function computeItemContentHash(item: CanonicalMediaItem): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(item));
  if (typeof crypto !== 'undefined' && crypto.subtle !== undefined) {
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  }
  let hash = 2166136261;
  for (const byte of bytes) {
    hash ^= byte;
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function parseShelfPageOutcome(
  shelfRes: SupabaseRestResult<unknown>,
):
  | { readonly ok: false }
  | {
      readonly ok: true;
      readonly items: CanonicalMediaItem[];
      readonly snapshotVersion: string;
      readonly partial: boolean;
    } {
  if (!shelfRes.ok) {
    return { ok: false };
  }
  const parsedShelf = rpcPageResultSchema.safeParse(shelfRes.data);
  if (!parsedShelf.success) {
    return { ok: false };
  }
  return {
    ok: true,
    items: normalizeParsedItems(parsedShelf.data.items),
    snapshotVersion: parsedShelf.data.snapshotVersion,
    partial: parsedShelf.data.partial,
  };
}

export class PostgresCatalogIndexRepository implements CatalogIndexRepository {
  private readonly client: SupabaseRestClient;

  constructor(client: SupabaseRestClient) {
    this.client = client;
  }

  public async getHomeShelves(params: {
    readonly locale: string;
    readonly region: string;
    readonly safeMode: boolean;
  }): Promise<{
    readonly featured: readonly CanonicalMediaItem[];
    readonly shelves: readonly CatalogHomeShelf[];
    readonly failedShelfIds?: readonly string[] | undefined;
    readonly snapshotVersion: string;
    readonly partial: boolean;
  }> {
    const normalizedLocale = params.locale.trim().toLowerCase();
    const normalizedRegion = params.region.trim().toUpperCase();

    const featuredResult = await this.client.rpc('get_discovery_shelf_page', {
      p_kind: null,
      p_genre: null,
      p_year: null,
      p_sort: 'trending',
      p_locale: normalizedLocale,
      p_region: normalizedRegion,
      p_safe_mode: params.safeMode,
      p_offset: 0,
      p_limit: 5,
      p_shelf_key: null,
    });

    let featured: CanonicalMediaItem[] = [];
    let snapshotVersion = 'v0';
    let partial = false;
    const failedShelfIds: string[] = [];

    if (featuredResult.ok) {
      const parsedFeatured = rpcPageResultSchema.safeParse(featuredResult.data);
      if (parsedFeatured.success) {
        featured = normalizeParsedItems(parsedFeatured.data.items);
        snapshotVersion = parsedFeatured.data.snapshotVersion;
        if (parsedFeatured.data.partial) {
          partial = true;
        }
      }
    } else {
      partial = true;
    }

    const shelfMetaRows = await this.fetchShelfMetadata(normalizedLocale, normalizedRegion);
    const shelves: CatalogHomeShelf[] = [];

    if (shelfMetaRows.length > 0) {
      const shelfResults = await Promise.all(
        shelfMetaRows.map(async (meta) => ({
          meta,
          shelfRes: await this.client.rpc('get_discovery_shelf_page', {
            p_kind: null,
            p_genre: null,
            p_year: null,
            p_sort: meta.sort,
            p_locale: meta.locale,
            p_region: meta.region,
            p_safe_mode: params.safeMode,
            p_offset: 0,
            p_limit: 12,
            p_shelf_key: meta.shelfKey,
          }),
        })),
      );
      for (const { meta, shelfRes } of shelfResults) {
        const outcome = parseShelfPageOutcome(shelfRes);
        if (!outcome.ok) {
          partial = true;
          failedShelfIds.push(meta.shelfKey);
          continue;
        }
        if (outcome.snapshotVersion > snapshotVersion) {
          snapshotVersion = outcome.snapshotVersion;
        }
        if (outcome.partial) {
          partial = true;
        }
        if (outcome.items.length === 0) {
          continue;
        }
        shelves.push({
          id: meta.shelfKey,
          titleKey: resolveShelfTitleKey(meta.kind, meta.sort),
          category: toPrimaryKind(meta.kind),
          sort: meta.sort,
          provider: meta.provider,
          timeWindow: meta.timeWindow,
          items: outcome.items,
          partial: outcome.partial,
        });
      }
    } else {
      const defaultQueries = buildDefaultHomeShelfQueries();
      const shelfResults = await Promise.all(
        defaultQueries.map(async (query) => ({
          query,
          shelfRes: await this.client.rpc('get_discovery_shelf_page', {
            p_kind: query.kind,
            p_genre: null,
            p_year: null,
            p_sort: query.sort,
            p_locale: normalizedLocale,
            p_region: normalizedRegion,
            p_safe_mode: params.safeMode,
            p_offset: 0,
            p_limit: 12,
            p_shelf_key: null,
          }),
        })),
      );
      for (const { query, shelfRes } of shelfResults) {
        const outcome = parseShelfPageOutcome(shelfRes);
        if (!outcome.ok) {
          partial = true;
          failedShelfIds.push(query.id);
          continue;
        }
        if (outcome.snapshotVersion > snapshotVersion) {
          snapshotVersion = outcome.snapshotVersion;
        }
        if (outcome.partial) {
          partial = true;
        }
        if (outcome.items.length === 0) {
          continue;
        }
        const firstProvider = outcome.items[0]?.provider ?? 'prototype';
        shelves.push({
          id: query.id,
          titleKey: query.titleKey,
          category: query.kind,
          sort: query.sort,
          provider: firstProvider,
          timeWindow: query.timeWindow,
          items: outcome.items,
          partial: outcome.partial,
        });
      }
    }

    if (featured.length === 0 && shelves.length > 0) {
      featured = shelves
        .flatMap((shelf) => shelf.items)
        .slice(0, 5);
    }

    return {
      featured,
      shelves,
      failedShelfIds,
      snapshotVersion,
      partial: partial || failedShelfIds.length > 0,
    };
  }

  public async discover(params: {
    readonly kind?: CatalogMediaKind | undefined;
    readonly genre?: string | undefined;
    readonly year?: number | undefined;
    readonly sort: DiscoverSort;
    readonly locale: string;
    readonly region: string;
    readonly safeMode: boolean;
    readonly offset: number;
    readonly limit: number;
  }): Promise<CatalogIndexQueryResult> {
    const result = await this.client.rpc('get_discovery_shelf_page', {
      p_kind: params.kind ?? null,
      p_genre: params.genre ?? null,
      p_year: params.year ?? null,
      p_sort: params.sort,
      p_locale: params.locale.trim().toLowerCase(),
      p_region: params.region.trim().toUpperCase(),
      p_safe_mode: params.safeMode,
      p_offset: params.offset,
      p_limit: params.limit,
      p_shelf_key: null,
    });

    if (!result.ok) {
      return {
        items: [],
        totalCount: 0,
        snapshotVersion: 'v0',
        partial: true,
      };
    }

    const parsed = rpcPageResultSchema.safeParse(result.data);
    if (!parsed.success) {
      return {
        items: [],
        totalCount: 0,
        snapshotVersion: 'v0',
        partial: true,
      };
    }

    return {
      items: normalizeParsedItems(parsed.data.items),
      totalCount: parsed.data.totalCount,
      snapshotVersion: parsed.data.snapshotVersion,
      partial: parsed.data.partial,
    };
  }

  public async search(params: {
    readonly query: string;
    readonly kind?: CatalogMediaKind | undefined;
    readonly locale: string;
    readonly region: string;
    readonly safeMode: boolean;
    readonly offset: number;
    readonly limit: number;
  }): Promise<CatalogIndexQueryResult> {
    const result = await this.client.rpc('search_catalog_index', {
      p_query: params.query,
      p_kind: params.kind ?? null,
      p_locale: params.locale.trim().toLowerCase(),
      p_region: params.region.trim().toUpperCase(),
      p_safe_mode: params.safeMode,
      p_offset: params.offset,
      p_limit: params.limit,
    });

    if (!result.ok) {
      return {
        items: [],
        totalCount: 0,
        snapshotVersion: 'v0',
        partial: true,
      };
    }

    const parsed = rpcPageResultSchema.safeParse(result.data);
    if (!parsed.success) {
      return {
        items: [],
        totalCount: 0,
        snapshotVersion: 'v0',
        partial: true,
      };
    }

    return {
      items: normalizeParsedItems(parsed.data.items),
      totalCount: parsed.data.totalCount,
      snapshotVersion: parsed.data.snapshotVersion,
      partial: parsed.data.partial,
    };
  }

  public async getMediaById(params: {
    readonly id: string;
    readonly locale: string;
    readonly region: string;
    readonly safeMode: boolean;
  }): Promise<CanonicalMediaDetail | null> {
    const mediaUuid = await this.resolveMediaUuid(params.id);
    if (mediaUuid === null) {
      return null;
    }

    const rpcResult = await this.client.rpc('get_catalog_media_detail', {
      p_media_id: mediaUuid,
      p_locale: params.locale.trim().toLowerCase(),
      p_region: params.region.trim().toUpperCase(),
      p_safe_mode: params.safeMode,
    });

    if (rpcResult.ok && rpcResult.data !== null) {
      const parsed = canonicalMediaDetailSchema.safeParse(rpcResult.data);
      if (parsed.success) {
        return {
          ...parsed.data,
          isPrototype: parsed.data.provider === 'prototype',
          isManual: false,
        };
      }
    }

    const tombstoneResult = await this.client.select(
      'media',
      `select=id,kind,tracking_format,original_title,titles,release_year,release_status,origin_country,original_language,total_units,total_volumes,runtime_minutes,average_unit_runtime_minutes,provider,policy_version,is_tombstoned&id=eq.${encodeURIComponent(mediaUuid)}&is_manual=eq.false&is_tombstoned=eq.true&limit=1`,
    );

    if (!tombstoneResult.ok || !Array.isArray(tombstoneResult.data) || tombstoneResult.data.length === 0) {
      return null;
    }

    const parsedRow = tombstonedMediaRowSchema.safeParse(tombstoneResult.data[0]);
    if (!parsedRow.success) {
      return null;
    }
    const row = parsedRow.data;
    return {
      id: row.id,
      kind: row.kind,
      trackingFormat: row.tracking_format,
      titles: {
        original: row.original_title,
        ...(row.titles?.tr !== undefined && row.titles.tr.length > 0 ? { tr: row.titles.tr } : {}),
        ...(row.titles?.en !== undefined && row.titles.en.length > 0 ? { en: row.titles.en } : {}),
      },
      aliases: [],
      overview: {},
      posterUrl: null,
      backdropUrl: null,
      releaseYear: row.release_year ?? null,
      releaseStatus: row.release_status,
      genres: [],
      originCountry: row.origin_country ?? null,
      originalLanguage: row.original_language ?? null,
      totalUnits: row.total_units ?? null,
      totalVolumes: row.total_volumes ?? null,
      runtimeMinutes: row.runtime_minutes ?? null,
      averageUnitRuntimeMinutes: row.average_unit_runtime_minutes ?? null,
      sourceRating: null,
      externalIds: [],
      provider: row.provider,
      providerExternalId: row.id,
      isPrototype: row.provider === 'prototype',
      isManual: false,
      policyVersion: row.policy_version,
      expiresAt: null,
      attribution: null,
      isTombstoned: true,
      seasons: [],
      units: [],
      trailers: [],
      cast: [],
    };
  }

  public async upsertLiveItems(items: readonly CanonicalMediaItem[]): Promise<void> {
    if (items.length === 0) {
      return;
    }
    const first = items[0];
    const hashedItems = await Promise.all(
      items.map(async (item) => ({
        item,
        contentHash: await computeItemContentHash(item),
      })),
    );
    await this.client.rpc('commit_catalog_discover_batch', {
      p_items: hashedItems,
      p_shelf_key: null,
      p_sort: 'popular',
      p_checkpoint: {
        provider: first?.provider,
        locale: 'en',
        region: 'US',
        policyVersion: first?.policyVersion ?? 1,
      },
    });
  }

  private async resolveMediaUuid(id: string): Promise<string | null> {
    if (uuidSchema.safeParse(id).success) {
      return id;
    }
    const parsedExt = parseProviderExternalIdentifier(id);
    if (parsedExt === null) {
      return null;
    }
    const lookup = await this.client.select(
      'provider_items',
      `select=media_id&provider=eq.${encodeURIComponent(parsedExt.provider)}&external_id=eq.${encodeURIComponent(parsedExt.externalId)}&limit=1`,
    );
    if (!lookup.ok || !Array.isArray(lookup.data) || lookup.data.length === 0) {
      return null;
    }
    const parsed = providerItemMediaIdRowSchema.safeParse(lookup.data[0]);
    return parsed.success ? parsed.data.media_id : null;
  }

  private async fetchShelfMetadata(
    locale: string,
    region: string,
  ): Promise<
    readonly {
      readonly shelfKey: string;
      readonly kind: CatalogMediaKind | null;
      readonly sort: DiscoverSort;
      readonly provider: CatalogProviderId;
      readonly timeWindow: 'day' | 'week' | 'season' | 'all' | null;
      readonly locale: string;
      readonly region: string;
    }[]
  > {
    const attempts: readonly { readonly locale: string; readonly region: string }[] = [
      { locale, region },
      ...(locale !== 'en' || region !== 'US' ? [{ locale: 'en', region: 'US' }] : []),
    ];

    for (const attempt of attempts) {
      const res = await this.client.select(
        'discovery_shelves',
        `select=shelf_key,kind,sort_mode,provider,time_window&locale=eq.${encodeURIComponent(attempt.locale)}&region=eq.${encodeURIComponent(attempt.region)}&order=rank_position.asc&limit=100`,
      );
      if (!res.ok || !Array.isArray(res.data) || res.data.length === 0) {
        continue;
      }

      const seen = new Set<string>();
      const rows: {
        readonly shelfKey: string;
        readonly kind: CatalogMediaKind | null;
        readonly sort: DiscoverSort;
        readonly provider: CatalogProviderId;
        readonly timeWindow: 'day' | 'week' | 'season' | 'all' | null;
        readonly locale: string;
        readonly region: string;
      }[] = [];

      for (const rawRow of res.data) {
        const parsed = shelfMetadataRowSchema.safeParse(rawRow);
        if (!parsed.success || seen.has(parsed.data.shelf_key)) {
          continue;
        }
        seen.add(parsed.data.shelf_key);
        rows.push({
          shelfKey: parsed.data.shelf_key,
          kind: parsed.data.kind ?? null,
          sort: parsed.data.sort_mode,
          provider: parsed.data.provider,
          timeWindow: parsed.data.time_window ?? null,
          locale: attempt.locale,
          region: attempt.region,
        });
      }

      if (rows.length > 0) {
        return rows;
      }
    }

    return [];
  }
}
