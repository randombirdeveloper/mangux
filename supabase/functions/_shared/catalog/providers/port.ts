import type {
  CanonicalMediaDetail,
  CanonicalMediaItem,
  CanonicalPerson,
  CatalogMediaKind,
  CatalogProviderId,
  CatalogResult,
  DiscoverSort,
} from '../types.ts';
import type { ProviderPolicy } from '../policy.ts';

export interface ProviderSearchParams {
  readonly query: string;
  readonly kind: CatalogMediaKind | null;
  readonly locale: string;
  readonly region: string;
  readonly page: number;
  readonly safeMode: boolean;
  readonly signal?: AbortSignal | undefined;
}

export interface ProviderDiscoverParams {
  readonly kind: CatalogMediaKind;
  readonly sort: DiscoverSort;
  readonly locale: string;
  readonly region: string;
  readonly page: number;
  readonly genre?: string | undefined;
  readonly year?: number | undefined;
  readonly safeMode: boolean;
  readonly signal?: AbortSignal | undefined;
}

export interface ProviderDetailsParams {
  readonly externalId: string;
  readonly kind: CatalogMediaKind;
  readonly locale: string;
  readonly region: string;
  readonly safeMode?: boolean | undefined;
  readonly signal?: AbortSignal | undefined;
}

export interface ProviderPersonParams {
  readonly externalId: string;
  readonly locale: string;
  readonly region: string;
  readonly page: number;
  readonly safeMode: boolean;
  readonly signal?: AbortSignal | undefined;
}

export interface ProviderChangesParams {
  readonly kind: CatalogMediaKind;
  readonly startDate: string;
  readonly endDate: string;
  readonly page: number;
  readonly signal?: AbortSignal | undefined;
}

export interface ProviderPageResult<T> {
  readonly items: readonly T[];
  readonly page: number;
  readonly totalPages: number;
  readonly cacheMaxAgeSeconds: number | null;
}

export interface ProviderChangeEntry {
  readonly externalId: string;
  readonly kind: CatalogMediaKind;
  readonly adult: boolean;
}

export interface ProviderUserListImportParams {
  readonly externalUsername: string;
  readonly signal?: AbortSignal | undefined;
}

export interface ProviderPort {
  readonly providerId: CatalogProviderId;
  getPolicy(): ProviderPolicy;
  search(params: ProviderSearchParams): Promise<CatalogResult<ProviderPageResult<CanonicalMediaItem>>>;
  getDetails(params: ProviderDetailsParams): Promise<CatalogResult<CanonicalMediaDetail>>;
  getPersonDetails?(params: ProviderPersonParams): Promise<CatalogResult<CanonicalPerson>>;
  getDiscoverPage(
    params: ProviderDiscoverParams,
  ): Promise<CatalogResult<ProviderPageResult<CanonicalMediaItem>>>;
  getChanges(
    params: ProviderChangesParams,
  ): Promise<CatalogResult<ProviderPageResult<ProviderChangeEntry>>>;
  importUserList?(
    params: ProviderUserListImportParams,
  ): Promise<CatalogResult<readonly CanonicalMediaItem[]>>;
}
