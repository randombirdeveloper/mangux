import { createContext, createElement, useContext, type ReactNode } from 'react';
import { MemorySqliteDriver } from '@/lib/storage';
import { createAppError, type AppError } from '@/types';
import type { PublicTierBoardPort, TierListsRemotePort, TierListsRepository } from './repository';
import { SqliteTierListRepository } from './sqlite-tier-list-repository';
import {
  createDefaultPublicTierBoardPort,
  createDefaultTierListsRemotePort,
} from './supabase-tier-list-adapter';
import { TierDomainError } from './types';

let defaultRepositoryInstance: TierListsRepository | null = null;
let defaultRemotePortInstance: TierListsRemotePort | null | undefined;
let defaultPublicPortInstance: PublicTierBoardPort | null = null;

export function setDefaultTierListsRepository(repository: TierListsRepository | null): void {
  defaultRepositoryInstance = repository;
}

export function getDefaultTierListsRepository(): TierListsRepository {
  if (defaultRepositoryInstance === null) {
    defaultRepositoryInstance = new SqliteTierListRepository(new MemorySqliteDriver());
  }
  return defaultRepositoryInstance;
}

export function setDefaultTierListsRemotePort(remotePort: TierListsRemotePort | null): void {
  defaultRemotePortInstance = remotePort;
}

export function getDefaultTierListsRemotePort(): TierListsRemotePort | null {
  if (defaultRemotePortInstance === undefined) {
    defaultRemotePortInstance = createDefaultTierListsRemotePort();
  }
  return defaultRemotePortInstance;
}

export function setDefaultPublicTierBoardPort(publicPort: PublicTierBoardPort | null): void {
  defaultPublicPortInstance = publicPort;
}

export function getDefaultPublicTierBoardPort(): PublicTierBoardPort {
  if (defaultPublicPortInstance === null) {
    defaultPublicPortInstance = createDefaultPublicTierBoardPort();
  }
  return defaultPublicPortInstance;
}

const TierListsRepositoryContext = createContext<TierListsRepository | null>(null);
const TierListsRemotePortContext = createContext<TierListsRemotePort | null | undefined>(undefined);
const PublicTierBoardPortContext = createContext<PublicTierBoardPort | null>(null);

export interface TierListsRepositoryProviderProps {
  readonly repository: TierListsRepository;
  readonly remotePort?: TierListsRemotePort | null | undefined;
  readonly publicPort?: PublicTierBoardPort | undefined;
  readonly children: ReactNode;
}

export function TierListsRepositoryProvider({
  repository,
  remotePort,
  publicPort,
  children,
}: TierListsRepositoryProviderProps): ReactNode {
  const withPublic = createElement(
    PublicTierBoardPortContext.Provider,
    { value: publicPort ?? null },
    children,
  );
  const withRemote = createElement(
    TierListsRemotePortContext.Provider,
    { value: remotePort },
    withPublic,
  );
  return createElement(TierListsRepositoryContext.Provider, { value: repository }, withRemote);
}

export function useTierListsRepository(): TierListsRepository {
  const fromContext = useContext(TierListsRepositoryContext);
  return fromContext ?? getDefaultTierListsRepository();
}

export function useTierListsRemotePort(): TierListsRemotePort | null {
  const fromContext = useContext(TierListsRemotePortContext);
  if (fromContext !== undefined) {
    return fromContext;
  }
  return getDefaultTierListsRemotePort();
}

export function usePublicTierBoardPort(): PublicTierBoardPort {
  const fromContext = useContext(PublicTierBoardPortContext);
  return fromContext ?? getDefaultPublicTierBoardPort();
}

export function toTierAppError(caught: unknown): AppError {
  if (caught instanceof TierDomainError) {
    return caught.appError;
  }
  return createAppError({
    kind: 'storage',
    messageKey: 'tierLists:errors.storageFailed',
    retryable: false,
  });
}
