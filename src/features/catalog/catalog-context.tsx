import { createContext, createElement, useContext, type ReactNode } from 'react';
import { appConfig, isRemoteCatalogConfigured } from '@/lib/config';
import type { AppError } from '@/types';
import { createPrototypeCatalogRepository } from './prototype-catalog-repository';
import {
  createFallbackCatalogRepository,
  createRemoteCatalogRepository,
} from './remote-catalog-repository';
import type { CatalogRepository } from './repository';

let defaultCatalogRepository: CatalogRepository | null = null;

export function setDefaultCatalogRepository(repository: CatalogRepository): void {
  defaultCatalogRepository = repository;
}

export function getDefaultCatalogRepository(): CatalogRepository {
  if (defaultCatalogRepository === null) {
    const prototypeRepo = createPrototypeCatalogRepository();
    if (isRemoteCatalogConfigured(appConfig) && appConfig.catalogApiUrl !== null) {
      const remoteRepo = createRemoteCatalogRepository({
        baseUrl: appConfig.catalogApiUrl,
        apiKey: appConfig.supabasePublishableKey ?? undefined,
      });
      defaultCatalogRepository = createFallbackCatalogRepository({
        primary: remoteRepo,
        fallback: prototypeRepo,
      });
    } else {
      defaultCatalogRepository = prototypeRepo;
    }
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
  | 'unknown';

export function resolveAppErrorTranslation(
  error: AppError,
): { readonly key: ErrorKey; readonly seconds?: number } {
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
