import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { MemorySqliteDriver } from '@/lib/storage';
import {
  createAppError,
  type AppError,
  type UnitProgressRecord,
  type UserMediaEntry,
} from '@/types';
import type { LibraryRepository } from './repository';
import { LibraryDomainError, SqliteLibraryRepository } from './sqlite-library-repository';
import type { EntryConflictRecord, LibraryListFilter } from './types';

type ScopeChangeListener = (scopeId: string) => void;

const scopeListeners = new Set<ScopeChangeListener>();

export function notifyLibraryScopeChanged(scopeId: string): void {
  for (const listener of scopeListeners) {
    listener(scopeId);
  }
}

export function subscribeLibraryScope(listener: ScopeChangeListener): () => void {
  scopeListeners.add(listener);
  return () => {
    scopeListeners.delete(listener);
  };
}

let defaultRepositoryInstance: LibraryRepository | null = null;

export function setDefaultLibraryRepository(repository: LibraryRepository): void {
  defaultRepositoryInstance = repository;
}

export function getDefaultLibraryRepository(): LibraryRepository {
  if (defaultRepositoryInstance === null) {
    defaultRepositoryInstance = new SqliteLibraryRepository(new MemorySqliteDriver());
  }
  return defaultRepositoryInstance;
}

const LibraryRepositoryContext = createContext<LibraryRepository | null>(null);

export interface LibraryRepositoryProviderProps {
  readonly repository: LibraryRepository;
  readonly children: ReactNode;
}

export function LibraryRepositoryProvider({
  repository,
  children,
}: LibraryRepositoryProviderProps): ReactNode {
  return createElement(LibraryRepositoryContext.Provider, { value: repository }, children);
}

export function useLibraryRepository(): LibraryRepository {
  const fromContext = useContext(LibraryRepositoryContext);
  return fromContext ?? getDefaultLibraryRepository();
}

export interface UseLibraryState {
  readonly entries: readonly UserMediaEntry[];
  readonly unitProgress: readonly UnitProgressRecord[];
  readonly conflictsByMediaId: Readonly<Record<string, EntryConflictRecord>>;
  readonly pendingOutboxCount: number;
  readonly isLoading: boolean;
  readonly error: AppError | null;
  readonly refresh: () => Promise<void>;
}

function toAppError(error: unknown): AppError {
  if (error instanceof LibraryDomainError) {
    return error.appError;
  }
  return createAppError({
    kind: 'storage',
    messageKey: 'errors.storageReadFailed',
    retryable: false,
  });
}

export function useLibrary(
  scopeId: string,
  filter?: LibraryListFilter,
): UseLibraryState {
  const repository = useLibraryRepository();
  const statusFilter = filter?.status;
  const kindFilter = filter?.mediaKind;

  const [entries, setEntries] = useState<readonly UserMediaEntry[]>([]);
  const [unitProgress, setUnitProgress] = useState<readonly UnitProgressRecord[]>([]);
  const [conflictsByMediaId, setConflictsByMediaId] = useState<
    Readonly<Record<string, EntryConflictRecord>>
  >({});
  const [pendingOutboxCount, setPendingOutboxCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<AppError | null>(null);

  const loadScope = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      await repository.initialize();
      const resolvedFilter: LibraryListFilter = {
        ...(statusFilter !== undefined ? { status: statusFilter } : {}),
        ...(kindFilter !== undefined ? { mediaKind: kindFilter } : {}),
      };
      const [loadedEntries, loadedUnits, pendingOutbox] = await Promise.all([
        repository.listEntries(scopeId, resolvedFilter),
        repository.listUnitProgress(scopeId),
        repository.listOutbox(scopeId, 'pending'),
      ]);

      const conflictEntries = loadedEntries.filter((entry) => entry.syncState === 'conflict');
      const conflictsMap: Record<string, EntryConflictRecord> = {};
      for (const conflicted of conflictEntries) {
        const record = await repository.getEntryConflict(scopeId, conflicted.mediaId);
        if (record !== null) {
          conflictsMap[conflicted.mediaId] = record;
        }
      }

      setEntries(loadedEntries);
      setUnitProgress(loadedUnits);
      setConflictsByMediaId(conflictsMap);
      setPendingOutboxCount(pendingOutbox.length);
    } catch (caught) {
      setError(toAppError(caught));
    } finally {
      setIsLoading(false);
    }
  }, [repository, scopeId, statusFilter, kindFilter]);

  useEffect(() => {
    let active = true;

    const run = async (): Promise<void> => {
      setIsLoading(true);
      setError(null);
      try {
        await repository.initialize();
        const resolvedFilter: LibraryListFilter = {
          ...(statusFilter !== undefined ? { status: statusFilter } : {}),
          ...(kindFilter !== undefined ? { mediaKind: kindFilter } : {}),
        };
        const [loadedEntries, loadedUnits, pendingOutbox] = await Promise.all([
          repository.listEntries(scopeId, resolvedFilter),
          repository.listUnitProgress(scopeId),
          repository.listOutbox(scopeId, 'pending'),
        ]);

        const conflictEntries = loadedEntries.filter((entry) => entry.syncState === 'conflict');
        const conflictsMap: Record<string, EntryConflictRecord> = {};
        for (const conflicted of conflictEntries) {
          const record = await repository.getEntryConflict(scopeId, conflicted.mediaId);
          if (record !== null) {
            conflictsMap[conflicted.mediaId] = record;
          }
        }

        if (!active) {
          return;
        }
        setEntries(loadedEntries);
        setUnitProgress(loadedUnits);
        setConflictsByMediaId(conflictsMap);
        setPendingOutboxCount(pendingOutbox.length);
      } catch (caught) {
        if (!active) {
          return;
        }
        setError(toAppError(caught));
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    };

    void run();

    const unsubscribe = subscribeLibraryScope((changedScopeId) => {
      if (changedScopeId === scopeId && active) {
        void run();
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [repository, scopeId, statusFilter, kindFilter]);

  return {
    entries,
    unitProgress,
    conflictsByMediaId,
    pendingOutboxCount,
    isLoading,
    error,
    refresh: loadScope,
  };
}
