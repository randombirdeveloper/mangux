import { z } from 'zod';
import {
  computeExpiresAtIso,
  DEFAULT_PROVIDER_POLICIES,
  filterMediaDetailByPolicy,
  filterMediaItemByPolicy,
  filterPersonByPolicy,
  getFieldCapability,
  isKindAllowedByPolicy,
  isProviderEnabled,
  KITSU_ATTRIBUTION_TEXT,
  type CatalogCacheSurface,
  type ProviderPolicy,
} from '../policy.ts';
import type { ProviderCircuitBreaker } from '../circuit-breaker.ts';
import type { ProviderRateLimiter, RateLimitLane } from '../rate-limiter.ts';
import type {
  CanonicalMediaCastMember,
  CanonicalMediaDetail,
  CanonicalMediaItem,
  CanonicalPerson,
  CanonicalPersonCredit,
  CanonicalMediaUnit,
  CanonicalMediaVideo,
  CatalogMediaKind,
  CatalogResult,
  DiscoverSort,
  ProviderResponseRetention,
  ReleaseStatus,
  SourceRating,
} from '../types.ts';
import type {
  ProviderChangeEntry,
  ProviderChangesParams,
  ProviderDetailsParams,
  ProviderPersonParams,
  ProviderDiscoverParams,
  ProviderPageResult,
  ProviderPort,
  ProviderSearchParams,
} from './port.ts';
import { parseRetryAfterHeader, type FetchLike } from './tmdb.ts';

const KITSU_BASE_URL = 'https://kitsu.app/api/edge';
const YOUTUBE_THUMBNAIL_BASE = 'https://i.ytimg.com/vi';
const KITSU_PAGE_LIMIT = 20;
const KITSU_CAST_LIMIT = 20;
const MANGA_SUBTYPE_FILTER = 'manga,oneshot,doujin,oel';
const YOUTUBE_KEY_PATTERN = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_URL_KEY_PATTERN =
  /(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/))([A-Za-z0-9_-]{11})/;
const LATIN_LETTER_PATTERN = /[A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u00FF\u0100-\u017E]/;
const CJK_OR_HANGUL_PATTERN = /[\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F\u3040-\u30FF\u4E00-\u9FFF]/;

const kitsuTitlesSchema = z.object({
  en: z.string().nullable().optional(),
  en_jp: z.string().nullable().optional(),
  ja_jp: z.string().nullable().optional(),
  en_us: z.string().nullable().optional(),
  en_kr: z.string().nullable().optional(),
  en_cn: z.string().nullable().optional(),
  zh_cn: z.string().nullable().optional(),
  ko_kr: z.string().nullable().optional(),
});

const kitsuPosterImageSchema = z.object({
  large: z.string().nullable().optional(),
  medium: z.string().nullable().optional(),
  original: z.string().nullable().optional(),
  small: z.string().nullable().optional(),
});

const kitsuCoverImageSchema = z.object({
  large: z.string().nullable().optional(),
  original: z.string().nullable().optional(),
});

const kitsuAttributesSchema = z.object({
  canonicalTitle: z.string().nullable().optional(),
  titles: kitsuTitlesSchema.nullable().optional(),
  abbreviatedTitles: z.array(z.string()).nullable().optional(),
  synopsis: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  subtype: z.string().nullable().optional(),
  status: z.string().nullable().optional(),
  startDate: z.string().nullable().optional(),
  endDate: z.string().nullable().optional(),
  averageRating: z.union([z.string(), z.number()]).nullable().optional(),
  userCount: z.number().int().nonnegative().nullable().optional(),
  ageRating: z.string().nullable().optional(),
  nsfw: z.boolean().nullable().optional(),
  posterImage: kitsuPosterImageSchema.nullable().optional(),
  coverImage: kitsuCoverImageSchema.nullable().optional(),
  episodeCount: z.number().int().nonnegative().nullable().optional(),
  episodeLength: z.number().int().nonnegative().nullable().optional(),
  chapterCount: z.number().int().nonnegative().nullable().optional(),
  volumeCount: z.number().int().nonnegative().nullable().optional(),
  youtubeVideoId: z.string().nullable().optional(),
});

const kitsuRelationshipItemSchema = z.object({
  id: z.string(),
  type: z.string(),
});

const kitsuResourceSchema = z.object({
  id: z.string().min(1),
  type: z.enum(['anime', 'manga']),
  attributes: kitsuAttributesSchema,
  relationships: z
    .object({
      categories: z
        .object({
          data: z.array(kitsuRelationshipItemSchema).nullable().optional(),
        })
        .nullable()
        .optional(),
    })
    .nullable()
    .optional(),
});

const kitsuIncludedEntrySchema = z.object({
  id: z.string().min(1),
  type: z.string(),
  attributes: z
    .object({
      title: z.string().nullable().optional(),
      slug: z.string().nullable().optional(),
    })
    .nullable()
    .optional(),
});

const kitsuMetaSchema = z.object({
  count: z.number().int().nonnegative().nullable().optional(),
});

const kitsuListResponseSchema = z.object({
  data: z.array(kitsuResourceSchema),
  included: z.array(kitsuIncludedEntrySchema).optional(),
  meta: kitsuMetaSchema.optional(),
});

const kitsuDetailResponseSchema = z.object({
  data: kitsuResourceSchema,
  included: z.array(kitsuIncludedEntrySchema).optional(),
});

const kitsuEpisodeResourceSchema = z.object({
  id: z.string().min(1),
  type: z.string(),
  attributes: z.object({
    number: z.number().int().nonnegative().nullable().optional(),
    seasonNumber: z.number().int().nonnegative().nullable().optional(),
    canonicalTitle: z.string().nullable().optional(),
    titles: z
      .object({
        en: z.string().nullable().optional(),
        en_us: z.string().nullable().optional(),
        en_jp: z.string().nullable().optional(),
        ja_jp: z.string().nullable().optional(),
      })
      .nullable()
      .optional(),
    synopsis: z.string().nullable().optional(),
    description: z.string().nullable().optional(),
    length: z.number().int().nonnegative().nullable().optional(),
    airdate: z.string().nullable().optional(),
  }),
});

const kitsuEpisodesResponseSchema = z.object({
  data: z.array(kitsuEpisodeResourceSchema),
});

const kitsuMediaImageSchema = z.object({
  original: z.string().nullable().optional(),
  large: z.string().nullable().optional(),
  medium: z.string().nullable().optional(),
  small: z.string().nullable().optional(),
});

const kitsuMediaCharacterResourceSchema = z.object({
  id: z.string().min(1),
  type: z.string(),
  attributes: z
    .object({
      role: z.string().nullable().optional(),
    })
    .nullable()
    .optional(),
  relationships: z
    .object({
      character: z
        .object({
          data: kitsuRelationshipItemSchema.nullable().optional(),
        })
        .nullable()
        .optional(),
      voices: z
        .object({
          data: z.array(kitsuRelationshipItemSchema).nullable().optional(),
        })
        .nullable()
        .optional(),
    })
    .nullable()
    .optional(),
});

const kitsuCastIncludedEntrySchema = z.object({
  id: z.string().min(1),
  type: z.string(),
  attributes: z
    .object({
      canonicalName: z.string().nullable().optional(),
      name: z.string().nullable().optional(),
      locale: z.string().nullable().optional(),
      image: kitsuMediaImageSchema.nullable().optional(),
    })
    .nullable()
    .optional(),
  relationships: z
    .object({
      person: z
        .object({
          data: kitsuRelationshipItemSchema.nullable().optional(),
        })
        .nullable()
        .optional(),
    })
    .nullable()
    .optional(),
});

const kitsuCharactersResponseSchema = z.object({
  data: z.array(kitsuMediaCharacterResourceSchema),
  included: z.array(kitsuCastIncludedEntrySchema).optional(),
});

const kitsuPersonResponseSchema = z.object({
  data: z.object({
    id: z.string().min(1),
    attributes: z.object({
      name: z.string().min(1),
      description: z.string().nullable().optional(),
      image: kitsuMediaImageSchema.nullable().optional(),
    }),
  }),
});

const kitsuPersonVoiceSchema = z.object({
  relationships: z.object({
    mediaCharacter: z.object({ data: kitsuRelationshipItemSchema.nullable() }),
  }),
});

const kitsuPersonMediaCharacterSchema = z.object({
  id: z.string(),
  type: z.literal('mediaCharacters'),
  relationships: z.object({
    media: z.object({ data: kitsuRelationshipItemSchema.nullable() }),
    character: z.object({ data: kitsuRelationshipItemSchema.nullable() }),
  }),
});

const kitsuPersonVoicesSchema = z.object({
  data: z.array(z.unknown()),
  included: z.array(z.unknown()).optional(),
  links: z.object({ next: z.string().nullable().optional() }).optional(),
});

export interface KitsuProviderConfig {
  readonly policy?: ProviderPolicy | undefined;
  readonly fetchImpl?: FetchLike | undefined;
  readonly fetchFn?: FetchLike | undefined;
  readonly baseUrl?: string | undefined;
  readonly timeoutMs?: number | undefined;
  readonly rateLimiter?: ProviderRateLimiter | undefined;
  readonly circuitBreaker?: ProviderCircuitBreaker | undefined;
  readonly lane?: RateLimitLane | undefined;
  readonly nowProvider?: (() => number) | undefined;
}

const DISCOVER_SORT_MAP: Readonly<Record<DiscoverSort, string>> = {
  popular: '-userCount',
  trending: '-userCount',
  topRated: '-averageRating',
  releaseDate: '-startDate',
};

const httpUrlSchema = z.string().url();

function isProviderPolicy(value: KitsuProviderConfig | ProviderPolicy): value is ProviderPolicy {
  return 'provider' in value && 'fieldCapabilities' in value;
}

function firstNonEmpty(...values: readonly (string | null | undefined)[]): string | undefined {
  for (const value of values) {
    if (value !== undefined && value !== null) {
      const trimmed = value.trim();
      if (trimmed.length > 0) {
        return trimmed;
      }
    }
  }
  return undefined;
}

function isLatinScriptTitle(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return false;
  }
  return LATIN_LETTER_PATTERN.test(trimmed) && !CJK_OR_HANGUL_PATTERN.test(trimmed);
}

function firstLatinNonEmpty(...values: readonly (string | null | undefined)[]): string | undefined {
  for (const value of values) {
    const cleaned = firstNonEmpty(value);
    if (cleaned !== undefined && isLatinScriptTitle(cleaned)) {
      return cleaned;
    }
  }
  return undefined;
}

function normalizeHttpUrl(raw: string | null | undefined): string | null {
  if (raw === undefined || raw === null) {
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const parsed = httpUrlSchema.safeParse(trimmed);
  return parsed.success ? parsed.data : null;
}

function parseReleaseYear(dateStr: string | null | undefined): number | null {
  if (dateStr === undefined || dateStr === null || dateStr.length < 4) {
    return null;
  }
  const yearPart = dateStr.slice(0, 4);
  if (!/^\d{4}$/.test(yearPart)) {
    return null;
  }
  return Number.parseInt(yearPart, 10);
}

function mapKitsuKind(
  resourceType: 'anime' | 'manga',
  subtype: string | null | undefined,
): CatalogMediaKind {
  if (resourceType === 'anime') {
    return 'anime';
  }
  const normalized = subtype?.trim().toLowerCase();
  if (normalized === 'manhwa') {
    return 'manhwa';
  }
  if (normalized === 'manhua') {
    return 'manhua';
  }
  return 'manga';
}

function mapKitsuStatus(status: string | null | undefined): ReleaseStatus {
  if (status === undefined || status === null) {
    return 'unknown';
  }
  const normalized = status.trim().toLowerCase();
  if (normalized === 'finished') {
    return 'completed';
  }
  if (normalized === 'current') {
    return 'ongoing';
  }
  if (normalized === 'upcoming' || normalized === 'unreleased' || normalized === 'tba') {
    return 'upcoming';
  }
  return 'unknown';
}

function mapKitsuRating(
  averageRating: string | number | null | undefined,
  userCount: number | null | undefined,
): SourceRating | null {
  if (averageRating === undefined || averageRating === null) {
    return null;
  }
  const numeric =
    typeof averageRating === 'number' ? averageRating : Number.parseFloat(averageRating);
  if (!Number.isFinite(numeric) || numeric < 0) {
    return null;
  }
  return {
    provider: 'kitsu',
    score: Math.round((numeric / 10) * 100) / 100,
    scale: 10,
    voteCount: userCount ?? null,
  };
}

function parseCacheControl(headerValue: string | null): {
  readonly cacheMaxAgeSeconds: number | null;
  readonly noStore: boolean;
} {
  if (headerValue === null || headerValue.trim().length === 0) {
    return { cacheMaxAgeSeconds: null, noStore: false };
  }
  const noStore = /(?:^|,)\s*no-store(?:,|$)/i.test(headerValue);
  if (noStore) {
    return { cacheMaxAgeSeconds: 0, noStore: true };
  }
  const maxAgeMatch = /(?:^|,)\s*max-age=(\d+)/i.exec(headerValue);
  if (maxAgeMatch === null || maxAgeMatch[1] === undefined) {
    return { cacheMaxAgeSeconds: null, noStore: false };
  }
  const parsed = Number.parseInt(maxAgeMatch[1], 10);
  return {
    cacheMaxAgeSeconds: Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null,
    noStore: false,
  };
}

function extractCategoriesForResource(
  resource: z.infer<typeof kitsuResourceSchema>,
  included: readonly z.infer<typeof kitsuIncludedEntrySchema>[] | undefined,
): string[] {
  if (included === undefined || included.length === 0) {
    return [];
  }
  const relationshipIds = new Set(
    (resource.relationships?.categories?.data ?? [])
      .filter((rel) => rel.type === 'categories')
      .map((rel) => rel.id),
  );
  const genres: string[] = [];
  for (const entry of included) {
    if (entry.type !== 'categories') {
      continue;
    }
    if (relationshipIds.size > 0 && !relationshipIds.has(entry.id)) {
      continue;
    }
    const title = firstNonEmpty(entry.attributes?.title, entry.attributes?.slug);
    if (title !== undefined && !genres.includes(title)) {
      genres.push(title);
    }
  }
  return genres;
}

function interleaveTwo(
  first: readonly CanonicalMediaItem[],
  second: readonly CanonicalMediaItem[],
): CanonicalMediaItem[] {
  const result: CanonicalMediaItem[] = [];
  const seenIds = new Set<string>();
  const maxLen = Math.max(first.length, second.length);
  for (let index = 0; index < maxLen; index += 1) {
    const a = first[index];
    if (a !== undefined && !seenIds.has(a.id)) {
      seenIds.add(a.id);
      result.push(a);
    }
    const b = second[index];
    if (b !== undefined && !seenIds.has(b.id)) {
      seenIds.add(b.id);
      result.push(b);
    }
  }
  return result;
}

function isSupportedKitsuKind(kind: CatalogMediaKind): boolean {
  return kind === 'anime' || kind === 'manga' || kind === 'manhwa' || kind === 'manhua';
}

function extractYouTubeVideoKey(raw: string | null | undefined): string | null {
  if (raw === undefined || raw === null) {
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }
  if (YOUTUBE_KEY_PATTERN.test(trimmed)) {
    return trimmed;
  }
  const urlMatch = YOUTUBE_URL_KEY_PATTERN.exec(trimmed);
  if (urlMatch !== null && urlMatch[1] !== undefined && YOUTUBE_KEY_PATTERN.test(urlMatch[1])) {
    return urlMatch[1];
  }
  return null;
}

function normalizeKitsuVoiceLanguage(locale: string | null | undefined): string | null {
  if (locale === undefined || locale === null) {
    return null;
  }
  const trimmed = locale.trim().toLowerCase();
  if (trimmed.length === 0) {
    return null;
  }
  const primary = trimmed.split(/[-_]/)[0];
  return primary !== undefined && primary.length > 0 ? primary : null;
}

function isJapaneseLocale(locale: string | null | undefined): boolean {
  if (locale === undefined || locale === null) {
    return false;
  }
  const normalized = locale.trim().toLowerCase();
  return normalized === 'ja_jp' || normalized === 'ja-jp' || normalized === 'ja';
}

function normalizeKitsuCast(
  externalId: string,
  parsed: z.infer<typeof kitsuCharactersResponseSchema>,
): CanonicalMediaCastMember[] {
  const included = parsed.included ?? [];
  const charactersById = new Map<string, z.infer<typeof kitsuCastIncludedEntrySchema>>();
  const voicesById = new Map<string, z.infer<typeof kitsuCastIncludedEntrySchema>>();
  const peopleById = new Map<string, z.infer<typeof kitsuCastIncludedEntrySchema>>();

  for (const entry of included) {
    const normalizedType = entry.type.trim().toLowerCase();
    if (normalizedType === 'characters' || normalizedType === 'character') {
      charactersById.set(entry.id, entry);
    } else if (
      normalizedType === 'charactervoices' ||
      normalizedType === 'character-voices' ||
      normalizedType === 'voices'
    ) {
      voicesById.set(entry.id, entry);
    } else if (normalizedType === 'people' || normalizedType === 'person') {
      peopleById.set(entry.id, entry);
    }
  }

  interface CandidateCastEntry {
    readonly isMain: boolean;
    readonly originalIndex: number;
    readonly id: string;
    readonly personId: string | null;
    readonly personName: string;
    readonly characterName: string | null;
    readonly profileUrl: string | null;
    readonly voiceLanguage: string | null;
  }

  const candidates: CandidateCastEntry[] = [];

  for (let index = 0; index < parsed.data.length; index += 1) {
    const mediaCharacter = parsed.data[index];
    if (mediaCharacter === undefined) {
      continue;
    }
    const characterRef = mediaCharacter.relationships?.character?.data ?? null;
    const characterEntry = characterRef !== null ? charactersById.get(characterRef.id) : undefined;
    const characterName =
      firstNonEmpty(characterEntry?.attributes?.canonicalName, characterEntry?.attributes?.name) ??
      null;
    const characterImage = normalizeHttpUrl(
      firstNonEmpty(
        characterEntry?.attributes?.image?.original,
        characterEntry?.attributes?.image?.large,
        characterEntry?.attributes?.image?.medium,
        characterEntry?.attributes?.image?.small,
      ),
    );

    const voiceRefs = mediaCharacter.relationships?.voices?.data ?? [];
    let selectedVoice: z.infer<typeof kitsuCastIncludedEntrySchema> | undefined;
    let selectedPerson: z.infer<typeof kitsuCastIncludedEntrySchema> | undefined;

    for (const voiceRef of voiceRefs) {
      const voiceEntry = voicesById.get(voiceRef.id);
      if (voiceEntry === undefined) {
        continue;
      }
      const personRef = voiceEntry.relationships?.person?.data ?? null;
      const personEntry = personRef !== null ? peopleById.get(personRef.id) : undefined;
      const resolvedPersonName = firstNonEmpty(
        personEntry?.attributes?.name,
        personEntry?.attributes?.canonicalName,
      );
      if (personEntry === undefined || resolvedPersonName === undefined) {
        continue;
      }
      if (isJapaneseLocale(voiceEntry.attributes?.locale)) {
        selectedVoice = voiceEntry;
        selectedPerson = personEntry;
        break;
      }
      if (selectedVoice === undefined) {
        selectedVoice = voiceEntry;
        selectedPerson = personEntry;
      }
    }

    const personName = firstNonEmpty(
      selectedPerson?.attributes?.name,
      selectedPerson?.attributes?.canonicalName,
    );
    if (selectedPerson === undefined || personName === undefined) {
      continue;
    }

    const personImage = normalizeHttpUrl(
      firstNonEmpty(
        selectedPerson.attributes?.image?.original,
        selectedPerson.attributes?.image?.large,
        selectedPerson.attributes?.image?.medium,
        selectedPerson.attributes?.image?.small,
      ),
    );

    const isMain = mediaCharacter.attributes?.role?.trim().toLowerCase() === 'main';
    candidates.push({
      isMain,
      originalIndex: index,
      id: `kitsu-cast-${externalId}-${mediaCharacter.id}`,
      personId: selectedPerson.id,
      personName,
      characterName,
      profileUrl: personImage ?? characterImage,
      voiceLanguage: normalizeKitsuVoiceLanguage(selectedVoice?.attributes?.locale),
    });
  }

  candidates.sort((left, right) => {
    if (left.isMain !== right.isMain) {
      return left.isMain ? -1 : 1;
    }
    return left.originalIndex - right.originalIndex;
  });

  return candidates.slice(0, KITSU_CAST_LIMIT).map((candidate, billingOrder) => ({
    id: candidate.id,
    personId: candidate.personId,
    personName: candidate.personName,
    characterName: candidate.characterName,
    roleKind: 'voice',
    billingOrder,
    profileUrl: candidate.profileUrl,
    voiceLanguage: candidate.voiceLanguage,
    episodeCount: null,
  }));
}

export class KitsuProvider implements ProviderPort {
  public readonly providerId = 'kitsu' as const;
  private readonly policy: ProviderPolicy;
  private readonly fetchFn: FetchLike;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly rateLimiter: ProviderRateLimiter | undefined;
  private readonly circuitBreaker: ProviderCircuitBreaker | undefined;
  private readonly lane: RateLimitLane;
  private readonly nowProvider: () => number;

  constructor(configOrPolicy: KitsuProviderConfig | ProviderPolicy = {}) {
    const config: KitsuProviderConfig = isProviderPolicy(configOrPolicy)
      ? { policy: configOrPolicy }
      : configOrPolicy;
    this.policy = config.policy ?? DEFAULT_PROVIDER_POLICIES.kitsu;
    this.fetchFn = config.fetchImpl ?? config.fetchFn ?? ((input, init) => fetch(input, init));
    this.baseUrl = (config.baseUrl ?? KITSU_BASE_URL).replace(/\/+$/, '');
    this.timeoutMs = config.timeoutMs ?? 4500;
    this.rateLimiter = config.rateLimiter;
    this.circuitBreaker = config.circuitBreaker;
    this.lane = config.lane ?? 'live';
    this.nowProvider = config.nowProvider ?? (() => Date.now());
  }

  public getPolicy(): ProviderPolicy {
    return this.policy;
  }

  public async search(
    params: ProviderSearchParams,
  ): Promise<CatalogResult<ProviderPageResult<CanonicalMediaItem>>> {
    if (!isProviderEnabled(this.policy)) {
      return {
        ok: false,
        error: { kind: 'providerDisabled', provider: this.providerId, retryable: false },
      };
    }

    const page = Math.max(1, params.page);
    const offset = (page - 1) * KITSU_PAGE_LIMIT;

    if (params.kind === null) {
      const allowAnime = isKindAllowedByPolicy(this.policy, 'anime');
      const allowMangaFamily = (['manga', 'manhwa', 'manhua'] as const).some((kind) =>
        isKindAllowedByPolicy(this.policy, kind),
      );
      if (!allowAnime && !allowMangaFamily) {
        return {
          ok: false,
          error: {
            kind: 'unsupportedOperation',
            provider: this.providerId,
            operation: 'search:all',
            retryable: false,
          },
        };
      }

      const tasks: Promise<
        CatalogResult<{
          readonly items: CanonicalMediaItem[];
          readonly totalPages: number;
          readonly retention: ProviderResponseRetention;
        }>
      >[] = [];

      if (allowAnime) {
        const animeParams = new URLSearchParams({
          'filter[text]': params.query,
          'page[limit]': String(KITSU_PAGE_LIMIT),
          'page[offset]': String(offset),
        });
        tasks.push(this.fetchList('/anime', animeParams, params.safeMode, 'shelf', params.signal));
      }

      if (allowMangaFamily) {
        const mangaParams = new URLSearchParams({
          'filter[text]': params.query,
          'page[limit]': String(KITSU_PAGE_LIMIT),
          'page[offset]': String(offset),
        });
        tasks.push(this.fetchList('/manga', mangaParams, params.safeMode, 'shelf', params.signal));
      }

      const outcomes = await Promise.all(tasks);
      const successful = outcomes.filter(
        (outcome): outcome is Extract<typeof outcome, { readonly ok: true }> => outcome.ok,
      );
      if (successful.length === 0) {
        const firstFailure = outcomes.find(
          (outcome): outcome is Extract<typeof outcome, { readonly ok: false }> => !outcome.ok,
        );
        return firstFailure ?? {
          ok: false,
          error: { kind: 'unknown', message: 'KITSU_SEARCH_FAILED', retryable: true },
        };
      }

      const firstBucket = successful[0]?.data.items ?? [];
      const secondBucket = successful[1]?.data.items ?? [];
      const mergedItems = successful.length === 1 ? firstBucket : interleaveTwo(firstBucket, secondBucket);
      const totalPages = successful.reduce(
        (maxPages, entry) => Math.max(maxPages, entry.data.totalPages),
        1,
      );
      const noStore = successful.some((entry) => entry.data.retention.noStore);
      const nonNullAges = successful
        .map((entry) => entry.data.retention.cacheMaxAgeSeconds)
        .filter((age): age is number => age !== null);
      const cacheMaxAgeSeconds = noStore
        ? 0
        : nonNullAges.length > 0
          ? Math.min(...nonNullAges)
          : null;

      return {
        ok: true,
        data: {
          items: mergedItems,
          page,
          totalPages,
          cacheMaxAgeSeconds,
        },
        retention: { cacheMaxAgeSeconds, noStore },
      };
    }

    if (!isSupportedKitsuKind(params.kind) || !isKindAllowedByPolicy(this.policy, params.kind)) {
      return {
        ok: false,
        error: {
          kind: 'unsupportedOperation',
          provider: this.providerId,
          operation: `search:${params.kind}`,
          retryable: false,
        },
      };
    }

    const endpoint = params.kind === 'anime' ? '/anime' : '/manga';
    const queryParams = new URLSearchParams({
      'filter[text]': params.query,
      'page[limit]': String(KITSU_PAGE_LIMIT),
      'page[offset]': String(offset),
    });
    if (params.kind === 'manhwa' || params.kind === 'manhua') {
      queryParams.set('filter[subtype]', params.kind);
    } else if (params.kind === 'manga') {
      queryParams.set('filter[subtype]', MANGA_SUBTYPE_FILTER);
    }

    const listResult = await this.fetchList(
      endpoint,
      queryParams,
      params.safeMode,
      'shelf',
      params.signal,
      params.kind,
    );
    if (!listResult.ok) {
      return listResult;
    }

    return {
      ok: true,
      data: {
        items: listResult.data.items,
        page,
        totalPages: listResult.data.totalPages,
        cacheMaxAgeSeconds: listResult.data.retention.cacheMaxAgeSeconds,
      },
      retention: listResult.data.retention,
    };
  }

  public async getDetails(
    params: ProviderDetailsParams,
  ): Promise<CatalogResult<CanonicalMediaDetail>> {
    if (!isProviderEnabled(this.policy)) {
      return {
        ok: false,
        error: { kind: 'providerDisabled', provider: this.providerId, retryable: false },
      };
    }
    if (!isSupportedKitsuKind(params.kind) || !isKindAllowedByPolicy(this.policy, params.kind)) {
      return {
        ok: false,
        error: {
          kind: 'unsupportedOperation',
          provider: this.providerId,
          operation: `details:${params.kind}`,
          retryable: false,
        },
      };
    }
    if (!/^\d+$/.test(params.externalId)) {
      return {
        ok: false,
        error: { kind: 'validation', message: 'INVALID_KITSU_EXTERNAL_ID', retryable: false },
      };
    }

    const resourceType = params.kind === 'anime' ? 'anime' : 'manga';
    const endpoint = `/${resourceType}/${params.externalId}`;
    const responseResult = await this.fetchJson(
      endpoint,
      new URLSearchParams({ include: 'categories' }),
      params.signal,
    );
    if (!responseResult.ok) {
      return responseResult;
    }

    const parsed = kitsuDetailResponseSchema.safeParse(responseResult.data.payload);
    if (!parsed.success) {
      return {
        ok: false,
        error: { kind: 'validation', message: 'INVALID_KITSU_DETAIL_DTO', retryable: false },
      };
    }

    const resource = parsed.data.data;
    const mappedKind = mapKitsuKind(resource.type, resource.attributes.subtype);
    if (!isKindAllowedByPolicy(this.policy, mappedKind)) {
      return {
        ok: false,
        error: {
          kind: 'unsupportedOperation',
          provider: this.providerId,
          operation: `details:${mappedKind}`,
          retryable: false,
        },
      };
    }
    if (
      params.safeMode !== false &&
      (resource.attributes.nsfw === true || resource.attributes.ageRating === 'R18')
    ) {
      return {
        ok: false,
        error: { kind: 'ageRestricted', resource: 'kitsu-media', retryable: false },
      };
    }

    const retention = responseResult.data.retention;
    const retentionCap = retention.noStore || retention.cacheMaxAgeSeconds === 0
      ? null
      : retention.cacheMaxAgeSeconds;
    const genres = extractCategoriesForResource(resource, parsed.data.included);
    const base = this.normalizeResource(resource, mappedKind, genres, 'detail', retentionCap);

    const youtubeKey =
      mappedKind === 'anime'
        ? extractYouTubeVideoKey(resource.attributes.youtubeVideoId)
        : null;
    const trailers: CanonicalMediaVideo[] =
      youtubeKey !== null
        ? [
            {
              id: `kitsu-anime-${params.externalId}-trailer`,
              site: 'youtube',
              key: youtubeKey,
              videoType: 'trailer',
              title: base.titles.en ?? base.titles.original,
              language: null,
              isOfficial: true,
              publishedAt: null,
              thumbnailUrl: YOUTUBE_THUMBNAIL_BASE + '/' + youtubeKey + '/hqdefault.jpg',
            },
          ]
        : [];

    const shouldFetchUnits =
      mappedKind === 'anime' && getFieldCapability(this.policy, 'units') !== 'disabled';
    const shouldFetchCast =
      mappedKind === 'anime' && getFieldCapability(this.policy, 'credits') !== 'disabled';

    const [units, cast] = await Promise.all([
      shouldFetchUnits
        ? this.fetchAnimeEpisodesBestEffort(
            params.externalId,
            base.id,
            base.averageUnitRuntimeMinutes,
            params.signal,
          )
        : Promise.resolve<CanonicalMediaUnit[]>([]),
      shouldFetchCast
        ? this.fetchAnimeCastBestEffort(params.externalId, params.signal)
        : Promise.resolve<CanonicalMediaCastMember[]>([]),
    ]);

    const detail: CanonicalMediaDetail = {
      ...base,
      seasons: [],
      units,
      trailers,
      cast,
    };

    return {
      ok: true,
      data: filterMediaDetailByPolicy(detail, this.policy),
      retention,
    };
  }

  public async getDiscoverPage(
    params: ProviderDiscoverParams,
  ): Promise<CatalogResult<ProviderPageResult<CanonicalMediaItem>>> {
    if (!isProviderEnabled(this.policy)) {
      return {
        ok: false,
        error: { kind: 'providerDisabled', provider: this.providerId, retryable: false },
      };
    }
    if (!isSupportedKitsuKind(params.kind) || !isKindAllowedByPolicy(this.policy, params.kind)) {
      return {
        ok: false,
        error: {
          kind: 'unsupportedOperation',
          provider: this.providerId,
          operation: `discover:${params.kind}`,
          retryable: false,
        },
      };
    }

    const page = Math.max(1, params.page);
    const offset = (page - 1) * KITSU_PAGE_LIMIT;
    const endpoint = params.kind === 'anime' ? '/anime' : '/manga';
    const queryParams = new URLSearchParams({
      'page[limit]': String(KITSU_PAGE_LIMIT),
      'page[offset]': String(offset),
      sort: DISCOVER_SORT_MAP[params.sort],
    });

    if (params.kind === 'manhwa' || params.kind === 'manhua') {
      queryParams.set('filter[subtype]', params.kind);
    } else if (params.kind === 'manga') {
      queryParams.set('filter[subtype]', MANGA_SUBTYPE_FILTER);
    }

    if (params.genre !== undefined && params.genre.trim().length > 0) {
      queryParams.set('filter[categories]', params.genre.trim().toLowerCase());
    }

    if (params.year !== undefined) {
      queryParams.set(
        params.kind === 'anime' ? 'filter[seasonYear]' : 'filter[year]',
        String(params.year),
      );
    }

    const surface: CatalogCacheSurface = params.sort === 'trending' ? 'trending' : 'shelf';
    const listResult = await this.fetchList(
      endpoint,
      queryParams,
      params.safeMode,
      surface,
      params.signal,
      params.kind,
    );
    if (!listResult.ok) {
      return listResult;
    }

    return {
      ok: true,
      data: {
        items: listResult.data.items,
        page,
        totalPages: listResult.data.totalPages,
        cacheMaxAgeSeconds: listResult.data.retention.cacheMaxAgeSeconds,
      },
      retention: listResult.data.retention,
    };
  }

  public async getPersonDetails(params: ProviderPersonParams): Promise<CatalogResult<CanonicalPerson>> {
    if (!isProviderEnabled(this.policy) || getFieldCapability(this.policy, 'credits') === 'disabled' ||
      getFieldCapability(this.policy, 'core') === 'disabled' || getFieldCapability(this.policy, 'titles') === 'disabled') {
      return { ok: false, error: { kind: 'providerDisabled', provider: 'kitsu', retryable: false } };
    }
    if (!/^[1-9]\d{0,14}$/.test(params.externalId) || !Number.isSafeInteger(params.page) || params.page < 1 || params.page > 1000) {
      return { ok: false, error: { kind: 'validation', message: 'INVALID_PERSON_QUERY', retryable: false } };
    }
    const response = await this.fetchJson(`/people/${params.externalId}`, new URLSearchParams(), params.signal);
    if (!response.ok) return response;
    const parsed = kitsuPersonResponseSchema.safeParse(response.data.payload);
    if (!parsed.success || parsed.data.data.id !== params.externalId) {
      return { ok: false, error: { kind: 'validation', message: 'INVALID_KITSU_PERSON_DTO', retryable: false } };
    }
    const dto = parsed.data.data;
    const voices = await this.fetchJson(`/people/${params.externalId}/voices`, new URLSearchParams({
      'page[limit]': String(KITSU_PAGE_LIMIT), 'page[offset]': String((params.page - 1) * KITSU_PAGE_LIMIT),
      include: 'mediaCharacter.media,mediaCharacter.character',
    }), params.signal);
    if (!voices.ok && voices.error.kind === 'aborted') return voices;
    const voiceData = voices.ok ? kitsuPersonVoicesSchema.safeParse(voices.data.payload) : null;
    let partial = voiceData === null || !voiceData.success;
    let nextPage: number | null = null;
    const creditsById = new Map<string, CanonicalPersonCredit>();
    if (voiceData?.success) {
      const mediaById = new Map<string, z.infer<typeof kitsuResourceSchema>>();
      const charactersById = new Map<string, string>();
      const mediaCharactersById = new Map<string, z.infer<typeof kitsuPersonMediaCharacterSchema>>();
      for (const included of voiceData.data.included ?? []) {
        const media = kitsuResourceSchema.safeParse(included);
        if (media.success) mediaById.set(`${media.data.type}:${media.data.id}`, media.data);
        const mediaCharacter = kitsuPersonMediaCharacterSchema.safeParse(included);
        if (mediaCharacter.success) mediaCharactersById.set(mediaCharacter.data.id, mediaCharacter.data);
        const character = kitsuCastIncludedEntrySchema.safeParse(included);
        if (character.success && character.data.type === 'characters') {
          const name = firstNonEmpty(character.data.attributes?.name, character.data.attributes?.canonicalName);
          if (name !== undefined) charactersById.set(character.data.id, name);
        }
      }
      for (const raw of voiceData.data.data) {
        const voice = kitsuPersonVoiceSchema.safeParse(raw);
        const ref = voice.success ? voice.data.relationships.mediaCharacter.data : null;
        const linked = ref !== null ? mediaCharactersById.get(ref.id) : undefined;
        const mediaRef = linked?.relationships.media.data;
        const media = mediaRef != null ? mediaById.get(`${mediaRef.type}:${mediaRef.id}`) : undefined;
        if (media === undefined) { partial = true; continue; }
        if (params.safeMode && (media.attributes.nsfw === true || media.attributes.ageRating === 'R18')) continue;
        const kind = mapKitsuKind(media.type, media.attributes.subtype);
        if (!isKindAllowedByPolicy(this.policy, kind)) continue;
        const item = this.normalizeResource(media, kind, [], 'shelf', null);
        const characterId = linked?.relationships.character.data?.id;
        const name = characterId !== undefined ? charactersById.get(characterId) : undefined;
        const previous = creditsById.get(item.id);
        creditsById.set(item.id, {
          media: item,
          characters: [...new Set([...(previous?.characters ?? []), ...(name !== undefined ? [name] : [])])],
          episodeCount: null,
        });
      }
      if (voiceData.data.links?.next && params.page < 1000) nextPage = params.page + 1;
    }
    const image = dto.attributes.image;
    return {
      ok: true,
      data: filterPersonByPolicy({
        id: dto.id, provider: 'kitsu', name: dto.attributes.name,
        biography: dto.attributes.description?.trim() || null,
        birthday: null, deathday: null, birthplace: null, department: null, alsoKnownAs: [],
        profileUrl: normalizeHttpUrl(firstNonEmpty(image?.original, image?.large, image?.medium)),
        credits: [...creditsById.values()], nextPage, partial,
        attribution: this.policy.attributionText ?? KITSU_ATTRIBUTION_TEXT,
      }, this.policy),
      retention: { noStore: true, cacheMaxAgeSeconds: 0 },
    };
  }

  public getChanges(
    _params: ProviderChangesParams,
  ): Promise<CatalogResult<ProviderPageResult<ProviderChangeEntry>>> {
    if (!isProviderEnabled(this.policy)) {
      return Promise.resolve({
        ok: false,
        error: { kind: 'providerDisabled', provider: this.providerId, retryable: false },
      });
    }
    return Promise.resolve({
      ok: false,
      error: {
        kind: 'unsupportedOperation',
        provider: this.providerId,
        operation: 'getChanges',
        retryable: false,
      },
    });
  }

  private async fetchList(
    endpoint: string,
    queryParams: URLSearchParams,
    safeMode: boolean,
    surface: CatalogCacheSurface,
    signal?: AbortSignal,
    expectedKind?: CatalogMediaKind,
  ): Promise<
    CatalogResult<{
      readonly items: CanonicalMediaItem[];
      readonly totalPages: number;
      readonly retention: ProviderResponseRetention;
    }>
  > {
    const responseResult = await this.fetchJson(endpoint, queryParams, signal);
    if (!responseResult.ok) {
      return responseResult;
    }

    const parsed = kitsuListResponseSchema.safeParse(responseResult.data.payload);
    if (!parsed.success) {
      return {
        ok: false,
        error: { kind: 'validation', message: 'INVALID_KITSU_LIST_DTO', retryable: false },
      };
    }

    const retention = responseResult.data.retention;
    const retentionCap = retention.noStore || retention.cacheMaxAgeSeconds === 0
      ? null
      : retention.cacheMaxAgeSeconds;

    const items: CanonicalMediaItem[] = [];
    for (const resource of parsed.data.data) {
      if (safeMode && resource.attributes.nsfw === true) {
        continue;
      }
      const mappedKind = mapKitsuKind(resource.type, resource.attributes.subtype);
      if (!isKindAllowedByPolicy(this.policy, mappedKind)) {
        continue;
      }
      if (expectedKind !== undefined && mappedKind !== expectedKind) {
        continue;
      }
      const genres = extractCategoriesForResource(resource, parsed.data.included);
      items.push(this.normalizeResource(resource, mappedKind, genres, surface, retentionCap));
    }

    const totalCount = parsed.data.meta?.count ?? items.length;
    const totalPages = Math.max(1, Math.ceil(totalCount / KITSU_PAGE_LIMIT));

    return {
      ok: true,
      data: {
        items,
        totalPages,
        retention,
      },
    };
  }

  private async fetchAnimeEpisodesBestEffort(
    externalId: string,
    mediaId: string,
    defaultRuntimeMinutes: number | null,
    signal?: AbortSignal,
  ): Promise<CanonicalMediaUnit[]> {
    const responseResult = await this.fetchJson(
      `/anime/${externalId}/episodes`,
      new URLSearchParams({
        'page[limit]': String(KITSU_PAGE_LIMIT),
        sort: 'number',
      }),
      signal,
    );
    if (!responseResult.ok) {
      return [];
    }
    const parsed = kitsuEpisodesResponseSchema.safeParse(responseResult.data.payload);
    if (!parsed.success) {
      return [];
    }

    const nowDateIso = new Date(this.nowProvider()).toISOString().slice(0, 10);
    return parsed.data.data.map((episode, index) => {
      const attrs = episode.attributes;
      const epNumber = attrs.number ?? index + 1;
      const airDate = firstNonEmpty(attrs.airdate) ?? null;
      const isReleased = airDate !== null && airDate <= nowDateIso;
      const title =
        firstNonEmpty(
          attrs.canonicalTitle,
          attrs.titles?.en,
          attrs.titles?.en_us,
          attrs.titles?.en_jp,
          attrs.titles?.ja_jp,
        ) ?? null;
      const overview = firstNonEmpty(attrs.synopsis, attrs.description) ?? null;
      const runtime = attrs.length ?? defaultRuntimeMinutes;

      return {
        id: `kitsu-anime-${externalId}-e${epNumber}`,
        mediaId,
        seasonId: null,
        unitType: 'episode',
        providerUnitId: episode.id,
        numberLabel: `E${epNumber}`,
        sortKey: epNumber,
        title,
        overview,
        runtimeMinutes: runtime,
        runtimeIsEstimate: attrs.length === undefined || attrs.length === null,
        isSpecial: epNumber === 0,
        isReleased,
        releaseDate: airDate,
        sourceRating: null,
      };
    });
  }

  private async fetchAnimeCastBestEffort(
    externalId: string,
    signal?: AbortSignal,
  ): Promise<CanonicalMediaCastMember[]> {
    const responseResult = await this.fetchJson(
      `/anime/${externalId}/characters`,
      new URLSearchParams({
        include: 'character,voices.person',
        'page[limit]': String(KITSU_CAST_LIMIT),
      }),
      signal,
    );
    if (!responseResult.ok) {
      return [];
    }
    const parsed = kitsuCharactersResponseSchema.safeParse(responseResult.data.payload);
    if (!parsed.success) {
      return [];
    }
    return normalizeKitsuCast(externalId, parsed.data);
  }

  private normalizeResource(
    resource: z.infer<typeof kitsuResourceSchema>,
    kind: CatalogMediaKind,
    genres: readonly string[],
    surface: CatalogCacheSurface,
    upstreamMaxAgeSeconds: number | null,
  ): CanonicalMediaItem {
    const attrs = resource.attributes;
    const isMangaFamily = kind === 'manga' || kind === 'manhwa' || kind === 'manhua';
    const enTitle = isMangaFamily
      ? firstLatinNonEmpty(
          attrs.titles?.en,
          attrs.titles?.en_us,
          attrs.canonicalTitle,
          attrs.titles?.en_kr,
          attrs.titles?.en_jp,
          attrs.titles?.en_cn,
        )
      : firstNonEmpty(
          attrs.titles?.en,
          attrs.titles?.en_us,
          attrs.canonicalTitle,
          attrs.titles?.en_jp,
          attrs.titles?.en_kr,
          attrs.titles?.en_cn,
        );
    const originalTitle = isMangaFamily
      ? (firstLatinNonEmpty(
          attrs.titles?.en_kr,
          attrs.titles?.en_jp,
          attrs.titles?.en_cn,
          attrs.canonicalTitle,
          enTitle,
        ) ??
        firstNonEmpty(
          attrs.titles?.ja_jp,
          attrs.titles?.ko_kr,
          attrs.titles?.zh_cn,
          attrs.canonicalTitle,
          enTitle,
        ) ??
        'Untitled')
      : (firstNonEmpty(
          attrs.titles?.ja_jp,
          attrs.titles?.ko_kr,
          attrs.titles?.zh_cn,
          attrs.canonicalTitle,
          attrs.titles?.en_jp,
          enTitle,
        ) ?? 'Untitled');

    const titles: { tr?: string; en?: string; original: string } = {
      original: originalTitle,
      ...(enTitle !== undefined ? { en: enTitle } : {}),
    };

    const rawCandidates: readonly (string | null | undefined)[] = [
      attrs.canonicalTitle,
      attrs.titles?.en,
      attrs.titles?.en_us,
      attrs.titles?.en_jp,
      attrs.titles?.ja_jp,
      attrs.titles?.en_kr,
      attrs.titles?.ko_kr,
      attrs.titles?.en_cn,
      attrs.titles?.zh_cn,
      ...(attrs.abbreviatedTitles ?? []),
    ];
    const aliases: string[] = [];
    for (const candidate of rawCandidates) {
      const cleaned = firstNonEmpty(candidate);
      if (
        cleaned !== undefined &&
        (isMangaFamily || cleaned !== originalTitle) &&
        !aliases.includes(cleaned)
      ) {
        aliases.push(cleaned);
      }
    }

    const overviewText = firstNonEmpty(attrs.synopsis, attrs.description);
    const isShelfSurface = surface === 'shelf' || surface === 'trending';
    const posterUrl = normalizeHttpUrl(
      isShelfSurface
        ? firstNonEmpty(
            attrs.posterImage?.medium,
            attrs.posterImage?.small,
            attrs.posterImage?.large,
            attrs.posterImage?.original,
          )
        : firstNonEmpty(
            attrs.posterImage?.large,
            attrs.posterImage?.medium,
            attrs.posterImage?.original,
            attrs.posterImage?.small,
          ),
    );
    const backdropUrl = normalizeHttpUrl(
      firstNonEmpty(attrs.coverImage?.large, attrs.coverImage?.original),
    );

    const isAnime = kind === 'anime';
    const item: CanonicalMediaItem = {
      id: `kitsu:${kind}:${resource.id}`,
      kind,
      trackingFormat: isAnime ? 'episode' : 'chapter',
      titles,
      aliases,
      overview: overviewText !== undefined ? { en: overviewText } : {},
      posterUrl,
      backdropUrl,
      releaseYear: parseReleaseYear(attrs.startDate),
      releaseStatus: mapKitsuStatus(attrs.status),
      genres: [...genres],
      originCountry: null,
      originalLanguage: null,
      totalUnits: isAnime ? (attrs.episodeCount ?? null) : (attrs.chapterCount ?? null),
      totalVolumes: isAnime ? null : (attrs.volumeCount ?? null),
      runtimeMinutes: null,
      averageUnitRuntimeMinutes: isAnime ? (attrs.episodeLength ?? null) : null,
      sourceRating: mapKitsuRating(attrs.averageRating, attrs.userCount),
      externalIds: [{ namespace: 'kitsu', value: resource.id }],
      provider: this.providerId,
      providerExternalId: resource.id,
      isPrototype: false,
      isManual: false,
      policyVersion: this.policy.policyVersion,
      expiresAt: this.computeItemExpiry(surface, upstreamMaxAgeSeconds),
      attribution: this.policy.attributionText ?? KITSU_ATTRIBUTION_TEXT,
      isTombstoned: false,
    };

    return filterMediaItemByPolicy(item, this.policy);
  }

  private computeItemExpiry(
    surface: CatalogCacheSurface,
    upstreamMaxAgeSeconds: number | null,
  ): string | null {
    const now = this.nowProvider();
    const policyExpiry = computeExpiresAtIso(this.policy, surface, now);
    if (upstreamMaxAgeSeconds === null || policyExpiry === null) {
      return policyExpiry;
    }
    const upstreamExpiry = new Date(now + Math.max(0, upstreamMaxAgeSeconds) * 1000).toISOString();
    return Date.parse(policyExpiry) <= Date.parse(upstreamExpiry) ? policyExpiry : upstreamExpiry;
  }

  private async fetchJson(
    endpoint: string,
    queryParams: URLSearchParams,
    callerSignal?: AbortSignal,
  ): Promise<
    CatalogResult<{
      readonly payload: unknown;
      readonly retention: ProviderResponseRetention;
    }>
  > {
    if (this.circuitBreaker !== undefined && !this.circuitBreaker.canExecute(this.providerId)) {
      return {
        ok: false,
        error: { kind: 'circuitOpen', provider: this.providerId, retryable: true },
      };
    }

    if (this.rateLimiter !== undefined) {
      const decision = this.rateLimiter.tryConsume(this.providerId, this.lane);
      if (!decision.allowed) {
        return {
          ok: false,
          error: {
            kind: 'rateLimited',
            provider: this.providerId,
            retryAfterSeconds: decision.retryAfterSeconds,
            retryable: true,
          },
        };
      }
    }

    if (callerSignal?.aborted === true) {
      return {
        ok: false,
        error: { kind: 'aborted', provider: this.providerId, retryable: false },
      };
    }

    const controller = new AbortController();
    let timedOut = false;
    let abortedByCaller = false;

    const onCallerAbort = (): void => {
      abortedByCaller = true;
      controller.abort();
    };
    if (callerSignal !== undefined) {
      callerSignal.addEventListener('abort', onCallerAbort, { once: true });
    }

    const timeoutHandle = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this.timeoutMs);

    try {
      const queryString = queryParams.toString();
      const url = queryString.length > 0
        ? `${this.baseUrl}${endpoint}?${queryString}`
        : `${this.baseUrl}${endpoint}`;
      const response = await this.fetchFn(url, {
        method: 'GET',
        headers: {
          Accept: 'application/vnd.api+json',
        },
        signal: controller.signal,
      });

      if (response.status === 429) {
        const retryAfter = parseRetryAfterHeader(
          response.headers.get('Retry-After'),
          this.nowProvider(),
        );
        if (this.rateLimiter !== undefined && retryAfter !== null) {
          this.rateLimiter.applyRetryAfter(this.providerId, retryAfter);
        }
        return {
          ok: false,
          error: {
            kind: 'rateLimited',
            provider: this.providerId,
            retryAfterSeconds: retryAfter,
            retryable: true,
          },
        };
      }

      if (response.status === 404) {
        return {
          ok: false,
          error: { kind: 'notFound', resource: endpoint, retryable: false },
        };
      }

      if (!response.ok) {
        this.circuitBreaker?.recordFailure(this.providerId);
        return {
          ok: false,
          error: {
            kind: 'network',
            provider: this.providerId,
            statusCode: response.status,
            retryable: response.status >= 500,
          },
        };
      }

      const payload: unknown = await response.json();
      const retention = parseCacheControl(response.headers.get('Cache-Control'));
      this.circuitBreaker?.recordSuccess(this.providerId);

      return {
        ok: true,
        data: { payload, retention },
      };
    } catch {
      if (timedOut) {
        this.circuitBreaker?.recordFailure(this.providerId);
        return {
          ok: false,
          error: { kind: 'timeout', provider: this.providerId, retryable: true },
        };
      }
      if (abortedByCaller) {
        return {
          ok: false,
          error: { kind: 'aborted', provider: this.providerId, retryable: false },
        };
      }
      this.circuitBreaker?.recordFailure(this.providerId);
      return {
        ok: false,
        error: { kind: 'network', provider: this.providerId, statusCode: null, retryable: true },
      };
    } finally {
      clearTimeout(timeoutHandle);
      if (callerSignal !== undefined) {
        callerSignal.removeEventListener('abort', onCallerAbort);
      }
    }
  }
}
