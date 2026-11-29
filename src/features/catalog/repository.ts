import { z } from 'zod';
import {
  catalogMediaDetailSchema,
  catalogMediaItemSchema,
  catalogPersonSchema,
  createAppError,
  discoverSortSchema,
  primaryMediaKindSchema,
  providerIdSchema,
  type AppError,
  type DiscoverSort,
  type PrimaryMediaKind,
} from '@/types';
import type { ContentLanguage } from './normalizer';
import type {
  CatalogMode,
  ProviderAttribution,
  ProviderCapabilityDescriptor,
} from './provider-registry';

export const catalogFreshnessSchema = z.object({
  source: z.enum(['prototype', 'cache', 'index', 'live']),
  fetchedAt: z.string(),
  expiresAt: z.string().nullable(),
  stale: z.boolean(),
  noStore: z.boolean(),
});
export type CatalogFreshness = z.infer<typeof catalogFreshnessSchema>;

export const homeShelfSchema = z.object({
  id: z.string().min(1),
  titleKey: z.string().min(1),
  category: primaryMediaKindSchema.nullable(),
  sort: discoverSortSchema,
  items: z.array(catalogMediaItemSchema),
  partial: z.boolean(),
  provider: providerIdSchema,
  timeWindow: z.enum(['day', 'week', 'season', 'all']).nullable(),
});
export type HomeShelf = z.infer<typeof homeShelfSchema>;

export const homeShelvesResponseSchema = z.object({
  featured: z.array(catalogMediaItemSchema),
  shelves: z.array(homeShelfSchema),
  partial: z.boolean(),
  failedShelfIds: z.array(z.string()),
  freshness: catalogFreshnessSchema,
});
export type HomeShelvesResponse = z.infer<typeof homeShelvesResponseSchema>;

export const catalogPageResponseSchema = z.object({
  items: z.array(catalogMediaItemSchema),
  nextCursor: z.string().nullable(),
  totalEstimate: z.number().int().nonnegative().nullable(),
  partial: z.boolean(),
  failedProviders: z.array(providerIdSchema),
  freshness: catalogFreshnessSchema,
});
export type CatalogPageResponse = z.infer<typeof catalogPageResponseSchema>;

export const mediaDetailResponseSchema = z.object({
  item: catalogMediaDetailSchema,
  freshness: catalogFreshnessSchema,
});
export type MediaDetailResponse = z.infer<typeof mediaDetailResponseSchema>;

export const personDetailResponseSchema = z.object({
  person: catalogPersonSchema,
});
export type PersonDetailResponse = z.infer<typeof personDetailResponseSchema>;

export interface PersonDetailsRequest {
  readonly provider: 'tmdb' | 'kitsu' | 'prototype';
  readonly personId: string;
  readonly contentLanguage: ContentLanguage;
  readonly region: string;
  readonly safeMode?: boolean | undefined;
  readonly page?: number | undefined;
  readonly signal?: AbortSignal | undefined;
}

export interface HomeShelvesRequest {
  readonly contentLanguage: ContentLanguage;
  readonly region: string;
  readonly safeMode?: boolean | undefined;
  readonly signal?: AbortSignal | undefined;
}

export interface DiscoverRequest {
  readonly category: PrimaryMediaKind | 'all';
  readonly genre: string | null;
  readonly year: number | null;
  readonly sort: DiscoverSort;
  readonly cursor: string | null;
  readonly pageSize?: number | undefined;
  readonly contentLanguage: ContentLanguage;
  readonly region: string;
  readonly safeMode?: boolean | undefined;
  readonly signal?: AbortSignal | undefined;
}

export interface SearchRequest {
  readonly query: string;
  readonly category: PrimaryMediaKind | 'all';
  readonly cursor: string | null;
  readonly pageSize?: number | undefined;
  readonly contentLanguage: ContentLanguage;
  readonly region: string;
  readonly safeMode?: boolean | undefined;
  readonly signal?: AbortSignal | undefined;
}

export interface MediaDetailsRequest {
  readonly mediaId: string;
  readonly contentLanguage: ContentLanguage;
  readonly region: string;
  readonly safeMode?: boolean | undefined;
  readonly episodeRatings?: 'imdb' | undefined;
  readonly signal?: AbortSignal | undefined;
}

export interface CatalogRepository {
  readonly mode: CatalogMode;
  getHomeShelves(request: HomeShelvesRequest): Promise<HomeShelvesResponse>;
  getDiscoverPage(request: DiscoverRequest): Promise<CatalogPageResponse>;
  search(request: SearchRequest): Promise<CatalogPageResponse>;
  getMediaDetails(request: MediaDetailsRequest): Promise<MediaDetailResponse>;
  getPersonDetails(request: PersonDetailsRequest): Promise<PersonDetailResponse>;
  getProviderCapabilities(): readonly ProviderCapabilityDescriptor[];
  subscribeProviderCapabilities?(listener: () => void): () => void;
  refreshProviderCapabilities?(): Promise<void>;
  getAttributions(): readonly ProviderAttribution[];
}

export class CatalogRepositoryError extends Error {
  readonly appError: AppError;

  constructor(appError: AppError, detail?: string) {
    super(detail ?? appError.messageKey);
    this.name = 'CatalogRepositoryError';
    this.appError = appError;
  }
}

export function isAbortError(error: unknown): boolean {
  if (error instanceof CatalogRepositoryError) {
    return error.appError.kind === 'aborted';
  }
  if (error instanceof Error && error.name === 'AbortError') {
    return true;
  }
  return false;
}

export function extractAppError(error: unknown): AppError {
  if (error instanceof CatalogRepositoryError) {
    return error.appError;
  }
  if (isAbortError(error)) {
    return createAppError({
      kind: 'aborted',
      messageKey: 'errors.requestAborted',
      retryable: false,
    });
  }
  return createAppError({
    kind: 'unknown',
    messageKey: 'errors.unexpected',
    retryable: true,
  });
}
