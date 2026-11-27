import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { MemorySqliteDriver } from '@/lib/storage';
import {
  createAppError,
  type AppError,
  type TrackingEventRecord,
  type UnitProgressRecord,
  type UserMediaEntry,
} from '@/types';
import type { LibraryRepository } from './repository';
import { LibraryDomainError, SqliteLibraryRepository } from './sqlite-library-repository';
import type { EntryConflictRecord, LibraryListFilter, OutboxSummary } from './types';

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

export interface UseLibraryOptions {
  readonly enabled?: boolean;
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

export interface UseContinueTrackingState {
  readonly entries: readonly UserMediaEntry[];
  readonly unitProgress: readonly UnitProgressRecord[];
  readonly isLoading: boolean;
  readonly error: AppError | null;
  readonly refresh: () => Promise<void>;
}

export interface UseLibraryOutboxSummaryState {
  readonly summary: OutboxSummary;
  readonly isLoading: boolean;
  readonly error: AppError | null;
  readonly refresh: () => Promise<void>;
}

export interface UseMediaTrackingDetailState {
  readonly entry: UserMediaEntry | null;
  readonly unitProgress: readonly UnitProgressRecord[];
  readonly isLoading: boolean;
  readonly error: AppError | null;
  readonly refresh: () => Promise<void>;
}

export interface UseTrackingHistoryState {
  readonly items: readonly TrackingEventRecord[];
  readonly hasMore: boolean;
  readonly totalCount: number;
  readonly isLoading: boolean;
  readonly isLoadingMore: boolean;
  readonly error: AppError | null;
  readonly loadMore: () => Promise<void>;
  readonly refresh: () => Promise<void>;
}

const EMPTY_OUTBOX_SUMMARY: OutboxSummary = {
  pendingCount: 0,
  failedCount: 0,
  conflictCount: 0,
};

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
  options?: UseLibraryOptions,
): UseLibraryState {
  const repository = useLibraryRepository();
  const enabled = options?.enabled ?? true;
  const statusFilter = filter?.status;
  const kindFilter = filter?.mediaKind;
  const searchQueryFilter = filter?.searchQuery;
  const sortByFilter = filter?.sortBy;
  const limitFilter = filter?.limit;
  const offsetFilter = filter?.offset;

  const [entries, setEntries] = useState<readonly UserMediaEntry[]>([]);
  const [unitProgress, setUnitProgress] = useState<readonly UnitProgressRecord[]>([]);
  const [conflictsByMediaId, setConflictsByMediaId] = useState<
    Readonly<Record<string, EntryConflictRecord>>
  >({});
  const [pendingOutboxCount, setPendingOutboxCount] = useState(0);
  const [isLoading, setIsLoading] = useState(enabled);
  const [error, setError] = useState<AppError | null>(null);

  const buildFilter = useCallback((): LibraryListFilter => {
    return {
      ...(statusFilter !== undefined ? { status: statusFilter } : {}),
      ...(kindFilter !== undefined ? { mediaKind: kindFilter } : {}),
      ...(searchQueryFilter !== undefined ? { searchQuery: searchQueryFilter } : {}),
      ...(sortByFilter !== undefined ? { sortBy: sortByFilter } : {}),
      ...(limitFilter !== undefined ? { limit: limitFilter } : {}),
      ...(offsetFilter !== undefined ? { offset: offsetFilter } : {}),
    };
  }, [statusFilter, kindFilter, searchQueryFilter, sortByFilter, limitFilter, offsetFilter]);

  const loadScope = useCallback(async () => {
    if (!enabled) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      await repository.initialize();
      const resolvedFilter = buildFilter();
      const [loadedEntries, outboxSummary] = await Promise.all([
        repository.listEntries(scopeId, resolvedFilter),
        repository.getOutboxSummary(scopeId),
      ]);

      const mediaIds = loadedEntries.map((entry) => entry.mediaId);
      const loadedUnits =
        mediaIds.length > 0
          ? await repository.listUnitProgressForMediaIds(scopeId, mediaIds)
          : [];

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
      setPendingOutboxCount(outboxSummary.pendingCount);
    } catch (caught) {
      setError(toAppError(caught));
    } finally {
      setIsLoading(false);
    }
  }, [repository, scopeId, enabled, buildFilter]);

  useEffect(() => {
    if (!enabled) {
      setEntries([]);
      setUnitProgress([]);
      setConflictsByMediaId({});
      setPendingOutboxCount(0);
      setIsLoading(false);
      setError(null);
      return;
    }

    let active = true;

    const run = async (): Promise<void> => {
      setIsLoading(true);
      setError(null);
      try {
        await repository.initialize();
        const resolvedFilter = buildFilter();
        const [loadedEntries, outboxSummary] = await Promise.all([
          repository.listEntries(scopeId, resolvedFilter),
          repository.getOutboxSummary(scopeId),
        ]);

        const mediaIds = loadedEntries.map((entry) => entry.mediaId);
        const loadedUnits =
          mediaIds.length > 0
            ? await repository.listUnitProgressForMediaIds(scopeId, mediaIds)
            : [];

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
        setPendingOutboxCount(outboxSummary.pendingCount);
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
  }, [repository, scopeId, enabled, buildFilter]);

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

export function useContinueTracking(
  scopeId: string,
  limit = 15,
): UseContinueTrackingState {
  const repository = useLibraryRepository();
  const [entries, setEntries] = useState<readonly UserMediaEntry[]>([]);
  const [unitProgress, setUnitProgress] = useState<readonly UnitProgressRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<AppError | null>(null);

  const refresh = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      await repository.initialize();
      const continueEntries = await repository.listContinueEntries(scopeId, limit);
      const mediaIds = continueEntries.map((entry) => entry.mediaId);
      const units =
        mediaIds.length > 0
          ? await repository.listUnitProgressForMediaIds(scopeId, mediaIds)
          : [];
      setEntries(continueEntries);
      setUnitProgress(units);
    } catch (caught) {
      setError(toAppError(caught));
    } finally {
      setIsLoading(false);
    }
  }, [repository, scopeId, limit]);

  useEffect(() => {
    let active = true;

    const run = async (): Promise<void> => {
      setIsLoading(true);
      setError(null);
      try {
        await repository.initialize();
        const continueEntries = await repository.listContinueEntries(scopeId, limit);
        const mediaIds = continueEntries.map((entry) => entry.mediaId);
        const units =
          mediaIds.length > 0
            ? await repository.listUnitProgressForMediaIds(scopeId, mediaIds)
            : [];
        if (!active) {
          return;
        }
        setEntries(continueEntries);
        setUnitProgress(units);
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
  }, [repository, scopeId, limit]);

  return {
    entries,
    unitProgress,
    isLoading,
    error,
    refresh,
  };
}

export function useLibraryOutboxSummary(scopeId: string): UseLibraryOutboxSummaryState {
  const repository = useLibraryRepository();
  const [result, setResult] = useState<{
    readonly scopeId: string;
    readonly repository: LibraryRepository;
    readonly summary: OutboxSummary;
  } | null>(null);
  const activeRequestRef = useRef(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<AppError | null>(null);

  const refresh = useCallback(async () => {
    const request = ++activeRequestRef.current;
    setIsLoading(true);
    setError(null);
    try {
      await repository.initialize();
      const summary = await repository.getOutboxSummary(scopeId);
      if (request === activeRequestRef.current) {
        setResult({ scopeId, repository, summary });
      }
    } catch (caught) {
      if (request === activeRequestRef.current) {
        setError(toAppError(caught));
      }
    } finally {
      if (request === activeRequestRef.current) {
        setIsLoading(false);
      }
    }
  }, [repository, scopeId]);

  useEffect(() => {
    void refresh();
    const unsubscribe = subscribeLibraryScope((changedScopeId) => {
      if (changedScopeId === scopeId) {
        void refresh();
      }
    });

    return () => {
      activeRequestRef.current += 1;
      unsubscribe();
    };
  }, [refresh, scopeId]);

  return {
    summary:
      result?.scopeId === scopeId && result.repository === repository
        ? result.summary
        : EMPTY_OUTBOX_SUMMARY,
    isLoading,
    error,
    refresh,
  };
}

export function useMediaTrackingDetail(
  scopeId: string,
  mediaId: string,
): UseMediaTrackingDetailState {
  const repository = useLibraryRepository();
  const [entry, setEntry] = useState<UserMediaEntry | null>(null);
  const [unitProgress, setUnitProgress] = useState<readonly UnitProgressRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<AppError | null>(null);

  const refresh = useCallback(async () => {
    const trimmed = mediaId.trim();
    if (trimmed.length === 0) {
      setEntry(null);
      setUnitProgress([]);
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      await repository.initialize();
      const [loadedEntry, loadedUnits] = await Promise.all([
        repository.getEntry(scopeId, trimmed),
        repository.listUnitProgress(scopeId, trimmed),
      ]);
      setEntry(loadedEntry);
      setUnitProgress(loadedUnits);
    } catch (caught) {
      setError(toAppError(caught));
    } finally {
      setIsLoading(false);
    }
  }, [repository, scopeId, mediaId]);

  useEffect(() => {
    let active = true;
    const trimmed = mediaId.trim();
    if (trimmed.length === 0) {
      setEntry(null);
      setUnitProgress([]);
      setIsLoading(false);
      setError(null);
      return;
    }

    const run = async (): Promise<void> => {
      setIsLoading(true);
      setError(null);
      try {
        await repository.initialize();
        const [loadedEntry, loadedUnits] = await Promise.all([
          repository.getEntry(scopeId, trimmed),
          repository.listUnitProgress(scopeId, trimmed),
        ]);
        if (!active) {
          return;
        }
        setEntry(loadedEntry);
        setUnitProgress(loadedUnits);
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
  }, [repository, scopeId, mediaId]);

  return {
    entry,
    unitProgress,
    isLoading,
    error,
    refresh,
  };
}

export function useTrackingHistory(
  scopeId: string,
  mediaId?: string,
  pageSize = 15,
  options?: UseLibraryOptions,
): UseTrackingHistoryState {
  const repository = useLibraryRepository();
  const enabled = options?.enabled ?? true;
  const safePageSize = Math.max(1, Math.floor(pageSize));
  const [items, setItems] = useState<readonly TrackingEventRecord[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [totalCount, setTotalCount] = useState(0);
  const [isLoading, setIsLoading] = useState(enabled);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  const loadedLimitRef = useRef(safePageSize);

  useEffect(() => {
    loadedLimitRef.current = safePageSize;
  }, [scopeId, mediaId, safePageSize]);

  const loadFromStart = useCallback(async () => {
    if (!enabled) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      await repository.initialize();
      const page = await repository.listTrackingEventsPage(scopeId, {
        ...(mediaId !== undefined ? { mediaId } : {}),
        limit: Math.max(safePageSize, loadedLimitRef.current),
        offset: 0,
      });
      setItems(page.items);
      setHasMore(page.hasMore);
      setTotalCount(page.totalCount);
    } catch (caught) {
      setError(toAppError(caught));
    } finally {
      setIsLoading(false);
    }
  }, [repository, scopeId, mediaId, safePageSize, enabled]);

  const loadMore = useCallback(async () => {
    if (!enabled || isLoadingMore || !hasMore) {
      return;
    }
    setIsLoadingMore(true);
    setError(null);
    try {
      await repository.initialize();
      const page = await repository.listTrackingEventsPage(scopeId, {
        ...(mediaId !== undefined ? { mediaId } : {}),
        limit: safePageSize,
        offset: items.length,
      });
      setItems((prev) => {
        const seen = new Set(prev.map((event) => event.actionId));
        const next = [...prev];
        for (const event of page.items) {
          if (!seen.has(event.actionId)) {
            seen.add(event.actionId);
            next.push(event);
          }
        }
        loadedLimitRef.current = Math.max(safePageSize, next.length);
        return next;
      });
      setHasMore(page.hasMore);
      setTotalCount(page.totalCount);
    } catch (caught) {
      setError(toAppError(caught));
    } finally {
      setIsLoadingMore(false);
    }
  }, [enabled, hasMore, isLoadingMore, items.length, mediaId, repository, safePageSize, scopeId]);

  useEffect(() => {
    if (!enabled) {
      setItems([]);
      setHasMore(false);
      setTotalCount(0);
      setIsLoading(false);
      setIsLoadingMore(false);
      setError(null);
      return;
    }

    let active = true;

    const run = async (): Promise<void> => {
      setIsLoading(true);
      setError(null);
      try {
        await repository.initialize();
        const page = await repository.listTrackingEventsPage(scopeId, {
          ...(mediaId !== undefined ? { mediaId } : {}),
          limit: Math.max(safePageSize, loadedLimitRef.current),
          offset: 0,
        });
        if (!active) {
          return;
        }
        setItems(page.items);
        setHasMore(page.hasMore);
        setTotalCount(page.totalCount);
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
  }, [repository, scopeId, mediaId, safePageSize, enabled]);

  return {
    items,
    hasMore,
    totalCount,
    isLoading,
    isLoadingMore,
    error,
    loadMore,
    refresh: loadFromStart,
  };
}
