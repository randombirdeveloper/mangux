import { createContext, createElement, useContext, type ReactNode } from 'react';
import { getAppConfig, type AppConfig } from '@/lib/config';
import { createAppError, type AppError } from '@/types';
import { createPrototypeCatalogRepository } from './prototype-catalog-repository';
import {
  createLiveProviderCapabilities,
  type CatalogMode,
  type ProviderAttribution,
  type ProviderCapabilityDescriptor,
} from './provider-registry';
import { createRemoteCatalogRepository } from './remote-catalog-repository';
import {
  CatalogRepositoryError,
  type CatalogPageResponse,
  type CatalogRepository,
  type DiscoverRequest,
  type HomeShelvesRequest,
  type HomeShelvesResponse,
  type MediaDetailResponse,
  type MediaDetailsRequest,
  type PersonDetailResponse,
  type PersonDetailsRequest,
  type SearchRequest,
} from './repository';

export class MisconfiguredCatalogRepository implements CatalogRepository {
  readonly mode: CatalogMode = 'remote';

  private createUnavailableError(): CatalogRepositoryError {
    return new CatalogRepositoryError(
      createAppError({
        kind: 'network',
        messageKey: 'errors.catalogUnavailable',
        retryable: true,
      }),
    );
  }

  async getHomeShelves(_request: HomeShelvesRequest): Promise<HomeShelvesResponse> {
    throw this.createUnavailableError();
  }

  async getDiscoverPage(_request: DiscoverRequest): Promise<CatalogPageResponse> {
    throw this.createUnavailableError();
  }

  async search(_request: SearchRequest): Promise<CatalogPageResponse> {
    throw this.createUnavailableError();
  }

  async getMediaDetails(_request: MediaDetailsRequest): Promise<MediaDetailResponse> {
    throw this.createUnavailableError();
  }

  async getPersonDetails(_request: PersonDetailsRequest): Promise<PersonDetailResponse> {
    throw this.createUnavailableError();
  }

  getProviderCapabilities(): readonly ProviderCapabilityDescriptor[] {
    return [];
  }

  getAttributions(): readonly ProviderAttribution[] {
    return [];
  }
}

export function resolveCatalogRepositoryForConfig(config: AppConfig): CatalogRepository {
  if (config.catalogMode === 'remote' && config.catalogApiUrl !== null) {
    return createRemoteCatalogRepository({
      baseUrl: config.catalogApiUrl,
      apiKey: config.supabasePublishableKey ?? undefined,
      capabilities: createLiveProviderCapabilities({
        tmdbMode: config.tmdbMode ?? 'disabled',
      }),
    });
  }
  if (config.appEnv === 'development' && config.catalogMode === 'prototype') {
    return createPrototypeCatalogRepository();
  }
  return new MisconfiguredCatalogRepository();
}

let defaultCatalogRepository: CatalogRepository | null = null;

export function setDefaultCatalogRepository(repository: CatalogRepository | null): void {
  defaultCatalogRepository = repository;
}

export function getDefaultCatalogRepository(): CatalogRepository {
  if (defaultCatalogRepository === null) {
    defaultCatalogRepository = resolveCatalogRepositoryForConfig(getAppConfig());
  }
  return defaultCatalogRepository;
}

const CatalogRepositoryContext = createContext<CatalogRepository | null>(null);

export interface CatalogRepositoryProviderProps {
  readonly repository: CatalogRepository;
  readonly children: ReactNode;
}

export function CatalogRepositoryProvider({
  repository,
  children,
}: CatalogRepositoryProviderProps): ReactNode {
  return createElement(CatalogRepositoryContext.Provider, { value: repository }, children);
}

export function useCatalogRepository(): CatalogRepository {
  const fromContext = useContext(CatalogRepositoryContext);
  return fromContext ?? getDefaultCatalogRepository();
}

export type ErrorKey =
  | 'network'
  | 'timeout'
  | 'aborted'
  | 'rateLimited'
  | 'rateLimitedWithRetry'
  | 'unauthorized'
  | 'reauthRequired'
  | 'notFound'
  | 'conflict'
  | 'validation'
  | 'providerDisabled'
  | 'unsupportedOperation'
  | 'storage'
  | 'saveFailed'
  | 'catalogUnavailable'
  | 'unknown';

export function resolveAppErrorTranslation(
  error: AppError,
): { readonly key: ErrorKey; readonly seconds?: number } {
  if (
    error.messageKey === 'errors.catalogUnavailable' ||
    error.messageKey === 'errors:catalogUnavailable'
  ) {
    return { key: 'catalogUnavailable' };
  }
  switch (error.kind) {
    case 'network':
      return { key: 'network' };
    case 'timeout':
      return { key: 'timeout' };
    case 'aborted':
      return { key: 'aborted' };
    case 'rateLimited':
      if (error.retryAfterSeconds !== null) {
        return { key: 'rateLimitedWithRetry', seconds: error.retryAfterSeconds };
      }
      return { key: 'rateLimited' };
    case 'unauthorized':
      return { key: 'unauthorized' };
    case 'reauthRequired':
      return { key: 'reauthRequired' };
    case 'notFound':
      return { key: 'notFound' };
    case 'conflict':
      return { key: 'conflict' };
    case 'validation':
      return { key: 'validation' };
    case 'providerDisabled':
      return { key: 'providerDisabled' };
    case 'unsupportedOperation':
      return { key: 'unsupportedOperation' };
    case 'storage':
      return { key: 'storage' };
    case 'unknown':
      return { key: 'unknown' };
  }
}
