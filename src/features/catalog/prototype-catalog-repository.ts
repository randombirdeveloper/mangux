import {
  createAppError,
  type CatalogMediaDetail,
  type CatalogMediaItem,
  type DiscoverSort,
  type PrimaryMediaKind,
  type ProviderId,
} from '@/types';
import {
  deduplicateCatalogItems,
  extractExternalIdTokens,
  normalizeCatalogText,
  sanitizeCatalogMediaDetail,
  shouldStripProviderFields,
  stripDetailToSummary,
} from './normalizer';
import {
  PROTOTYPE_CATALOG_DETAILS,
  PROTOTYPE_FEATURED_IDS,
  PROTOTYPE_TRENDING_IDS,
} from './prototype-data';
import {
  ALL_PRIMARY_MEDIA_KINDS,
  PROTOTYPE_PROVIDER_CAPABILITIES,
  getProviderAttributions,
  type CatalogMode,
  type ProviderAttribution,
  type ProviderCapabilityDescriptor,
} from './provider-registry';
import {
  CatalogRepositoryError,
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

export interface PrototypeCatalogFaultConfig {
  readonly delayMs?: number | undefined;
  readonly failShelfIds?: readonly string[] | undefined;
  readonly rateLimitError?: { readonly retryAfterSeconds: number | null } | undefined;
  readonly offline?: boolean | undefined;
  readonly tombstonedMediaIds?: readonly string[] | undefined;
  readonly expiredMediaIds?: readonly string[] | undefined;
  readonly disabledProviders?: readonly ProviderId[] | undefined;
  readonly partialSearchProviders?: readonly ProviderId[] | undefined;
  readonly partialDiscoverProviders?: readonly ProviderId[] | undefined;
  readonly extraDetails?: readonly CatalogMediaDetail[] | undefined;
  readonly now?: (() => Date) | undefined;
}

const DEFAULT_PAGE_SIZE = 12;
const MAX_PAGE_SIZE = 50;
const EXPIRED_SENTINEL_ISO = '1970-01-01T00:00:00.000Z';
const ADULT_GENRES = new Set(['adult', 'hentai', 'smut', 'erotica']);

function isAdultCatalogItem(item: Pick<CatalogMediaItem, 'genres'>): boolean {
  return item.genres.some((genre) => ADULT_GENRES.has(normalizeCatalogText(genre)));
}

const SHELF_TITLE_KEYS: Readonly<Record<PrimaryMediaKind, string>> = {
  movie: 'catalog.shelves.movies',
  series: 'catalog.shelves.series',
  anime: 'catalog.shelves.anime',
  manga: 'catalog.shelves.manga',
  manhwa: 'catalog.shelves.manhwa',
  manhua: 'catalog.shelves.manhua',
};

function createAbortedError(): CatalogRepositoryError {
  return new CatalogRepositoryError(
    createAppError({
      kind: 'aborted',
      messageKey: 'errors.requestAborted',
      retryable: false,
    }),
  );
}

function waitWithSignal(delayMs: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(createAbortedError());
  }
  if (delayMs <= 0) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve, reject) => {
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(createAbortedError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, delayMs);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function hashSignature(input: string): string {
  let hash = 2166136261;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function encodeOpaqueCursor(offset: number, signature: string): string {
  return `p1_${offset.toString(36)}_${hashSignature(signature)}`;
}

function decodeOpaqueCursor(cursor: string | null, expectedSignature: string): number {
  if (cursor === null) {
    return 0;
  }
  const parts = cursor.split('_');
  if (parts.length !== 3 || parts[0] !== 'p1') {
    throw new CatalogRepositoryError(
      createAppError({
        kind: 'validation',
        messageKey: 'errors.invalidCursor',
        field: 'cursor',
        retryable: false,
      }),
    );
  }
  const rawOffset = parts[1];
  const rawHash = parts[2];
  if (rawOffset === undefined || rawHash === undefined) {
    throw new CatalogRepositoryError(
      createAppError({
        kind: 'validation',
        messageKey: 'errors.invalidCursor',
        field: 'cursor',
        retryable: false,
      }),
    );
  }
  const expectedHash = hashSignature(expectedSignature);
  if (rawHash !== expectedHash) {
    throw new CatalogRepositoryError(
      createAppError({
        kind: 'validation',
        messageKey: 'errors.cursorMismatch',
        field: 'cursor',
        retryable: false,
      }),
    );
  }
  const offset = Number.parseInt(rawOffset, 36);
  if (!Number.isFinite(offset) || offset < 0) {
    throw new CatalogRepositoryError(
      createAppError({
        kind: 'validation',
        messageKey: 'errors.invalidCursor',
        field: 'cursor',
        retryable: false,
      }),
    );
  }
  return offset;
}

function buildBigrams(value: string): readonly string[] {
  if (value.length < 2) {
    return [];
  }
  const bigrams: string[] = [];
  for (let index = 0; index < value.length - 1; index += 1) {
    bigrams.push(value.slice(index, index + 2));
  }
  return bigrams;
}

function computeDiceSimilarity(left: string, right: string): number {
  const leftBigrams = buildBigrams(left);
  const rightBigrams = buildBigrams(right);
  if (leftBigrams.length === 0 || rightBigrams.length === 0) {
    return 0;
  }
  const counts = new Map<string, number>();
  for (const bigram of leftBigrams) {
    counts.set(bigram, (counts.get(bigram) ?? 0) + 1);
  }
  let matches = 0;
  for (const bigram of rightBigrams) {
    const existing = counts.get(bigram) ?? 0;
    if (existing > 0) {
      matches += 1;
      counts.set(bigram, existing - 1);
    }
  }
  return (2 * matches) / (leftBigrams.length + rightBigrams.length);
}

function scoreTokenMatch(
  queryTokens: readonly string[],
  candidate: string,
): number {
  if (queryTokens.length < 2) {
    return 0;
  }
  const candidateWords = candidate.split(' ').filter((word) => word.length > 0);
  if (candidateWords.length === 0) {
    return 0;
  }

  let exactOrPrefixCount = 0;
  let substringCount = 0;
  let lastMatchedWordIndex = -1;
  let inOrder = true;

  for (const token of queryTokens) {
    let matchedIndex = -1;
    let matchedStrong = false;

    for (let i = 0; i < candidateWords.length; i += 1) {
      const word = candidateWords[i];
      if (word === undefined) {
        continue;
      }
      if (word === token || word.startsWith(token)) {
        matchedIndex = i;
        matchedStrong = true;
        break;
      }
      if (token.length >= 3 && word.includes(token) && matchedIndex === -1) {
        matchedIndex = i;
      }
    }

    if (matchedIndex !== -1) {
      if (matchedIndex < lastMatchedWordIndex) {
        inOrder = false;
      }
      lastMatchedWordIndex = matchedIndex;
      if (matchedStrong) {
        exactOrPrefixCount += 1;
      } else {
        substringCount += 1;
      }
    }
  }

  const totalMatched = exactOrPrefixCount + substringCount;
  if (exactOrPrefixCount === queryTokens.length) {
    return inOrder ? 620 : 580;
  }
  if (totalMatched === queryTokens.length) {
    return 480;
  }
  if (totalMatched >= 2 && totalMatched / queryTokens.length >= 0.5) {
    return Math.round((totalMatched / queryTokens.length) * 320);
  }
  return 0;
}

function scoreSearchCandidate(item: CatalogMediaItem, normalizedQuery: string): number {
  const externalTokens = extractExternalIdTokens(item.externalIds);
  for (const token of externalTokens) {
    if (token === normalizedQuery) {
      return 1000;
    }
  }

  const candidateTexts: string[] = [normalizeCatalogText(item.titles.original)];
  if (item.titles.tr !== undefined) {
    candidateTexts.push(normalizeCatalogText(item.titles.tr));
  }
  if (item.titles.en !== undefined) {
    candidateTexts.push(normalizeCatalogText(item.titles.en));
  }
  for (const alias of item.aliases) {
    candidateTexts.push(normalizeCatalogText(alias));
  }

  const queryTokens = normalizedQuery.split(' ').filter((token) => token.length > 0);
  let bestScore = 0;

  for (const candidate of candidateTexts) {
    if (candidate.length === 0) {
      continue;
    }
    if (candidate === normalizedQuery) {
      return 900;
    }
    if (candidate.startsWith(normalizedQuery)) {
      bestScore = Math.max(bestScore, 700);
      continue;
    }
    const tokenScore = scoreTokenMatch(queryTokens, candidate);
    if (tokenScore > 0) {
      bestScore = Math.max(bestScore, tokenScore);
    }
    const words = candidate.split(' ');
    if (words.some((word) => word.startsWith(normalizedQuery))) {
      bestScore = Math.max(bestScore, 550);
      continue;
    }
    if (candidate.includes(normalizedQuery)) {
      bestScore = Math.max(bestScore, 400);
      continue;
    }
    if (normalizedQuery.length >= 3) {
      const similarity = computeDiceSimilarity(normalizedQuery, candidate);
      if (similarity >= 0.35) {
        bestScore = Math.max(bestScore, Math.round(similarity * 300));
      }
    }
  }

  return bestScore;
}

function compareBySort(left: CatalogMediaItem, right: CatalogMediaItem, sort: DiscoverSort): number {
  switch (sort) {
    case 'popular': {
      const leftVotes = left.sourceRating?.voteCount ?? -1;
      const rightVotes = right.sourceRating?.voteCount ?? -1;
      if (leftVotes !== rightVotes) {
        return rightVotes - leftVotes;
      }
      return left.id.localeCompare(right.id);
    }
    case 'trending': {
      const leftIdx = PROTOTYPE_TRENDING_IDS.indexOf(left.id);
      const rightIdx = PROTOTYPE_TRENDING_IDS.indexOf(right.id);
      const leftRank = leftIdx === -1 ? Number.MAX_SAFE_INTEGER : leftIdx;
      const rightRank = rightIdx === -1 ? Number.MAX_SAFE_INTEGER : rightIdx;
      if (leftRank !== rightRank) {
        return leftRank - rightRank;
      }
      const leftYear = left.releaseYear ?? 0;
      const rightYear = right.releaseYear ?? 0;
      if (leftYear !== rightYear) {
        return rightYear - leftYear;
      }
      return left.id.localeCompare(right.id);
    }
    case 'releaseDate': {
      const leftYear = left.releaseYear ?? -1;
      const rightYear = right.releaseYear ?? -1;
      if (leftYear !== rightYear) {
        return rightYear - leftYear;
      }
      return left.id.localeCompare(right.id);
    }
    case 'topRated': {
      const leftScore =
        left.sourceRating !== null && left.sourceRating.scale > 0
          ? left.sourceRating.score / left.sourceRating.scale
          : -1;
      const rightScore =
        right.sourceRating !== null && right.sourceRating.scale > 0
          ? right.sourceRating.score / right.sourceRating.scale
          : -1;
      if (leftScore !== rightScore) {
        return rightScore - leftScore;
      }
      return left.id.localeCompare(right.id);
    }
  }
}

export class PrototypeCatalogRepository implements CatalogRepository {
  readonly mode: CatalogMode = 'prototype';
  private faultConfig: PrototypeCatalogFaultConfig;

  constructor(faultConfig: PrototypeCatalogFaultConfig = {}) {
    this.faultConfig = faultConfig;
  }

  setFaultConfig(faultConfig: PrototypeCatalogFaultConfig): void {
    this.faultConfig = faultConfig;
  }

  getProviderCapabilities(): readonly ProviderCapabilityDescriptor[] {
    const disabled = this.faultConfig.disabledProviders;
    if (disabled === undefined || disabled.length === 0) {
      return PROTOTYPE_PROVIDER_CAPABILITIES;
    }
    return PROTOTYPE_PROVIDER_CAPABILITIES.map((capability) =>
      disabled.includes(capability.provider)
        ? { ...capability, mode: 'disabled', supportsLiveDiscovery: false, supportsSearch: false }
        : capability,
    );
  }

  getAttributions(): readonly ProviderAttribution[] {
    return getProviderAttributions(this.getProviderCapabilities());
  }

  private getNow(): Date {
    return this.faultConfig.now !== undefined ? this.faultConfig.now() : new Date();
  }

  private createFreshness(): CatalogFreshness {
    return {
      source: 'prototype',
      fetchedAt: this.getNow().toISOString(),
      expiresAt: null,
      stale: false,
      noStore: false,
    };
  }

  private async runPreconditions(signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) {
      throw createAbortedError();
    }
    const delayMs = this.faultConfig.delayMs ?? 0;
    if (delayMs > 0) {
      await waitWithSignal(delayMs, signal);
    }
    if (this.faultConfig.offline === true) {
      throw new CatalogRepositoryError(
        createAppError({
          kind: 'network',
          messageKey: 'errors.offline',
          retryable: true,
        }),
      );
    }
    if (this.faultConfig.rateLimitError !== undefined) {
      throw new CatalogRepositoryError(
        createAppError({
          kind: 'rateLimited',
          messageKey: 'errors.rateLimited',
          retryAfterSeconds: this.faultConfig.rateLimitError.retryAfterSeconds,
          retryable: true,
        }),
      );
    }
  }

  private resolveDetailDataset(): readonly CatalogMediaDetail[] {
    const base =
      this.faultConfig.extraDetails !== undefined
        ? [...PROTOTYPE_CATALOG_DETAILS, ...this.faultConfig.extraDetails]
        : [...PROTOTYPE_CATALOG_DETAILS];
    const tombstonedIds = new Set(this.faultConfig.tombstonedMediaIds ?? []);
    const expiredIds = new Set(this.faultConfig.expiredMediaIds ?? []);

    return base.map((detail) => {
      let next: CatalogMediaDetail = detail;
      if (tombstonedIds.has(detail.id)) {
        next = { ...next, isTombstoned: true };
      }
      if (expiredIds.has(detail.id)) {
        next = { ...next, expiresAt: EXPIRED_SENTINEL_ISO };
      }
      return next;
    });
  }

  private getActiveCatalogItems(safeMode: boolean): readonly CatalogMediaItem[] {
    const now = this.getNow();
    const disabledProviders = this.faultConfig.disabledProviders;
    const rawItems = this.resolveDetailDataset()
      .map((detail) => stripDetailToSummary(detail))
      .filter(
        (item) =>
          !(safeMode && isAdultCatalogItem(item)) &&
          !shouldStripProviderFields(item, {
            now,
            disabledProviders,
          }),
      );
    return deduplicateCatalogItems(rawItems);
  }

  async getHomeShelves(request: HomeShelvesRequest): Promise<HomeShelvesResponse> {
    await this.runPreconditions(request.signal);

    const activeItems = this.getActiveCatalogItems(request.safeMode !== false);
    const byId = new Map<string, CatalogMediaItem>();
    for (const item of activeItems) {
      byId.set(item.id, item);
    }

    const failedIds = new Set(this.faultConfig.failShelfIds ?? []);
    const failedShelfIds: string[] = [];

    const featuredRaw: CatalogMediaItem[] = [];
    for (const id of PROTOTYPE_FEATURED_IDS) {
      const found = byId.get(id);
      if (found !== undefined) {
        featuredRaw.push(found);
      }
    }
    const featured = deduplicateCatalogItems(featuredRaw);

    const candidateShelves: readonly HomeShelf[] = [
      {
        id: 'trending',
        titleKey: 'catalog.shelves.trending',
        category: null,
        sort: 'trending',
        items: deduplicateCatalogItems([...activeItems].sort((a, b) => compareBySort(a, b, 'trending'))).slice(0, 8),
        partial: false,
        provider: 'prototype',
        timeWindow: 'week',
      },
      {
        id: 'popular',
        titleKey: 'catalog.shelves.popular',
        category: null,
        sort: 'popular',
        items: deduplicateCatalogItems([...activeItems].sort((a, b) => compareBySort(a, b, 'popular'))).slice(0, 8),
        partial: false,
        provider: 'prototype',
        timeWindow: 'all',
      },
      {
        id: 'top-rated',
        titleKey: 'catalog.shelves.topRated',
        category: null,
        sort: 'topRated',
        items: deduplicateCatalogItems([...activeItems].sort((a, b) => compareBySort(a, b, 'topRated'))).slice(0, 8),
        partial: false,
        provider: 'prototype',
        timeWindow: 'all',
      },
      ...ALL_PRIMARY_MEDIA_KINDS.map((category): HomeShelf => {
        const categoryItems = activeItems
          .filter((item) => item.kind === category)
          .sort((a, b) => compareBySort(a, b, 'popular'));
        return {
          id: `category-${category}`,
          titleKey: SHELF_TITLE_KEYS[category],
          category,
          sort: 'popular',
          items: deduplicateCatalogItems(categoryItems),
          partial: false,
          provider: 'prototype',
          timeWindow: null,
        };
      }),
    ];

    const healthyShelves: HomeShelf[] = [];
    for (const shelf of candidateShelves) {
      if (failedIds.has(shelf.id)) {
        failedShelfIds.push(shelf.id);
        continue;
      }
      if (shelf.items.length === 0) {
        continue;
      }
      healthyShelves.push(shelf);
    }

    return {
      featured,
      shelves: healthyShelves,
      partial: failedShelfIds.length > 0,
      failedShelfIds,
      freshness: this.createFreshness(),
    };
  }

  async getDiscoverPage(request: DiscoverRequest): Promise<CatalogPageResponse> {
    await this.runPreconditions(request.signal);

    const safeMode = request.safeMode !== false;
    const pageSize = Math.min(Math.max(request.pageSize ?? DEFAULT_PAGE_SIZE, 1), MAX_PAGE_SIZE);
    const signature = JSON.stringify([
      'discover',
      request.category,
      request.genre ?? '',
      request.year ?? '',
      request.sort,
      request.contentLanguage,
      request.region,
      safeMode,
    ]);
    const offset = decodeOpaqueCursor(request.cursor, signature);

    const normalizedGenre =
      request.genre !== null && request.genre.trim().length > 0
        ? normalizeCatalogText(request.genre)
        : null;

    const filtered = this.getActiveCatalogItems(safeMode)
      .filter((item) => {
        if (request.category !== 'all' && item.kind !== request.category) {
          return false;
        }
        if (normalizedGenre !== null) {
          const matchesGenre = item.genres.some(
            (genre) => normalizeCatalogText(genre) === normalizedGenre,
          );
          if (!matchesGenre) {
            return false;
          }
        }
        if (request.year !== null && item.releaseYear !== request.year) {
          return false;
        }
        return true;
      })
      .sort((left, right) => compareBySort(left, right, request.sort));

    const pageItems = deduplicateCatalogItems(filtered.slice(offset, offset + pageSize));
    const nextOffset = offset + pageItems.length;
    const nextCursor =
      nextOffset < filtered.length ? encodeOpaqueCursor(nextOffset, signature) : null;
    const failedProviders = [...(this.faultConfig.partialDiscoverProviders ?? [])];

    return {
      items: pageItems,
      nextCursor,
      totalEstimate: filtered.length,
      partial: failedProviders.length > 0,
      failedProviders,
      freshness: this.createFreshness(),
    };
  }

  async search(request: SearchRequest): Promise<CatalogPageResponse> {
    await this.runPreconditions(request.signal);

    const safeMode = request.safeMode !== false;
    const normalizedQuery = normalizeCatalogText(request.query);
    const pageSize = Math.min(Math.max(request.pageSize ?? DEFAULT_PAGE_SIZE, 1), MAX_PAGE_SIZE);
    const signature = JSON.stringify([
      'search',
      normalizedQuery,
      request.category,
      request.contentLanguage,
      request.region,
      safeMode,
    ]);
    const offset = decodeOpaqueCursor(request.cursor, signature);
    const failedProviders = [...(this.faultConfig.partialSearchProviders ?? [])];

    if (normalizedQuery.length === 0) {
      return {
        items: [],
        nextCursor: null,
        totalEstimate: 0,
        partial: failedProviders.length > 0,
        failedProviders,
        freshness: this.createFreshness(),
      };
    }

    const scored = this.getActiveCatalogItems(safeMode)
      .filter((item) => request.category === 'all' || item.kind === request.category)
      .map((item) => ({
        item,
        score: scoreSearchCandidate(item, normalizedQuery),
      }))
      .filter((entry) => entry.score > 0)
      .sort((left, right) => {
        if (left.score !== right.score) {
          return right.score - left.score;
        }
        return left.item.id.localeCompare(right.item.id);
      });

    const rankedItems = deduplicateCatalogItems(scored.map((entry) => entry.item));
    const pageItems = rankedItems.slice(offset, offset + pageSize);
    const nextOffset = offset + pageItems.length;
    const nextCursor =
      nextOffset < rankedItems.length ? encodeOpaqueCursor(nextOffset, signature) : null;

    return {
      items: pageItems,
      nextCursor,
      totalEstimate: rankedItems.length,
      partial: failedProviders.length > 0,
      failedProviders,
      freshness: this.createFreshness(),
    };
  }

  async getPersonDetails(request: PersonDetailsRequest): Promise<PersonDetailResponse> {
    await this.runPreconditions(request.signal);
    const safeMode = request.safeMode !== false;
    const matches = this.resolveDetailDataset().flatMap((detail) => {
      const member = detail.cast?.find((entry) => entry.personId === request.personId);
      return detail.provider === request.provider &&
        member !== undefined &&
        !(safeMode && isAdultCatalogItem(detail)) &&
        !shouldStripProviderFields(detail, { now: this.getNow(), disabledProviders: this.faultConfig.disabledProviders })
        ? [{ detail, member }] : [];
    });
    const first = matches[0];
    if (request.provider !== 'prototype' || first === undefined) {
      throw new CatalogRepositoryError(createAppError({ kind: 'notFound', messageKey: 'errors.mediaNotFound', retryable: false }));
    }
    return { person: {
      id: request.personId, provider: 'prototype', name: first.member.personName,
      biography: null, birthday: null, deathday: null, birthplace: null, department: null, alsoKnownAs: [],
      profileUrl: first.member.profileUrl,
      credits: matches.map(({ detail, member }) => ({
        media: stripDetailToSummary(detail),
        characters: member.characterName !== null ? [member.characterName] : [],
        episodeCount: member.episodeCount,
      })),
      nextPage: null, partial: false, attribution: first.detail.attribution,
    } };
  }

  async getMediaDetails(request: MediaDetailsRequest): Promise<MediaDetailResponse> {
    await this.runPreconditions(request.signal);

    const detail = this.resolveDetailDataset().find((entry) => entry.id === request.mediaId);
    if (detail === undefined) {
      throw new CatalogRepositoryError(
        createAppError({
          kind: 'notFound',
          messageKey: 'errors.mediaNotFound',
          retryable: false,
        }),
      );
    }

    if (request.safeMode !== false && isAdultCatalogItem(detail)) {
      throw new CatalogRepositoryError(
        createAppError({
          kind: 'unauthorized',
          messageKey: 'errors:ageRestricted',
          retryable: false,
        }),
      );
    }

    const sanitized = sanitizeCatalogMediaDetail(detail, {
      now: this.getNow(),
      disabledProviders: this.faultConfig.disabledProviders,
    });

    return {
      item: sanitized,
      freshness: this.createFreshness(),
    };
  }
}

export function createPrototypeCatalogRepository(
  faultConfig?: PrototypeCatalogFaultConfig,
): PrototypeCatalogRepository {
  return new PrototypeCatalogRepository(faultConfig);
}
