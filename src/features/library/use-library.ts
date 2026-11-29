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
  type TrackingStatus,
  type UnitProgressRecord,
  type UserMediaEntry,
} from '@/types';
import type { LibraryRepository } from './repository';
import { LibraryDomainError, SqliteLibraryRepository } from './sqlite-library-repository';
import type {
  EntryConflictRecord,
  EntryProgressSummary,
  EntryTagRecord,
  LibraryListFilter,
  LibraryStatusSummary,
  MonthlyGoalTargets,
  OutboxSummary,
  ReleaseReminderRecord,
} from './types';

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

export interface UsePaginatedLibraryOptions {
  readonly enabled?: boolean;
  readonly pageSize?: number;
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

export interface UsePaginatedLibraryState {
  readonly entries: readonly UserMediaEntry[];
  readonly progressSummariesByMediaId: Readonly<Record<string, EntryProgressSummary>>;
  readonly statusSummary: LibraryStatusSummary;
  readonly hasMore: boolean;
  readonly isLoading: boolean;
  readonly isLoadingMore: boolean;
  readonly error: AppError | null;
  readonly loadMore: () => Promise<void>;
  readonly refresh: () => Promise<void>;
  readonly conflictsByMediaId: Readonly<Record<string, EntryConflictRecord>>;
  readonly pendingOutboxCount: number;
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

const EMPTY_ENTRIES: readonly UserMediaEntry[] = [];
const EMPTY_UNIT_PROGRESS: readonly UnitProgressRecord[] = [];
const EMPTY_CONFLICTS: Readonly<Record<string, EntryConflictRecord>> = {};
const EMPTY_PROGRESS_SUMMARIES: Readonly<Record<string, EntryProgressSummary>> = {};
const EMPTY_TRACKING_EVENTS: readonly TrackingEventRecord[] = [];

const EMPTY_OUTBOX_SUMMARY: OutboxSummary = {
  pendingCount: 0,
  failedCount: 0,
  conflictCount: 0,
};

const EMPTY_STATUS_SUMMARY: LibraryStatusSummary = {
  totalCount: 0,
  byStatus: {
    planned: 0,
    inProgress: 0,
    completed: 0,
    paused: 0,
    dropped: 0,
  },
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

async function loadConflictsMap(
  repository: LibraryRepository,
  scopeId: string,
  entries: readonly UserMediaEntry[],
): Promise<Record<string, EntryConflictRecord>> {
  const conflictEntries = entries.filter((entry) => entry.syncState === 'conflict');
  const conflictsMap: Record<string, EntryConflictRecord> = {};
  for (const conflicted of conflictEntries) {
    const record = await repository.getEntryConflict(scopeId, conflicted.mediaId);
    if (record !== null) {
      conflictsMap[conflicted.mediaId] = record;
    }
  }
  return conflictsMap;
}

async function loadStatusSummary(
  repository: LibraryRepository,
  scopeId: string,
  filter: LibraryListFilter,
): Promise<LibraryStatusSummary> {
  if (repository.getLibrarySummary !== undefined) {
    return repository.getLibrarySummary(scopeId, filter);
  }
  const summaryFilter: LibraryListFilter = {
    ...(filter.mediaKind !== undefined ? { mediaKind: filter.mediaKind } : {}),
    ...(filter.searchQuery !== undefined ? { searchQuery: filter.searchQuery } : {}),
  };
  const allMatching = await repository.listEntries(scopeId, summaryFilter);
  const byStatus: Record<TrackingStatus, number> = {
    planned: 0,
    inProgress: 0,
    completed: 0,
    paused: 0,
    dropped: 0,
  };
  for (const entry of allMatching) {
    byStatus[entry.status] += 1;
  }
  return {
    totalCount: allMatching.length,
    byStatus,
  };
}

async function loadProgressSummaries(
  repository: LibraryRepository,
  scopeId: string,
  entries: readonly UserMediaEntry[],
): Promise<Record<string, EntryProgressSummary>> {
  if (entries.length === 0) {
    return {};
  }
  if (repository.listEntryProgressSummaries !== undefined) {
    return repository.listEntryProgressSummaries(scopeId, entries);
  }
  const mediaIds = entries.map((entry) => entry.mediaId);
  const units = await repository.listUnitProgressForMediaIds(scopeId, mediaIds);
  const activeRunByMediaId = new Map<string, string>();
  const completedSets = new Map<string, Set<string>>();
  for (const entry of entries) {
    activeRunByMediaId.set(entry.mediaId, entry.activeRunId);
    if (!completedSets.has(entry.mediaId)) {
      completedSets.set(entry.mediaId, new Set());
    }
  }
  for (const unit of units) {
    if (unit.undoneAt !== null) {
      continue;
    }
    if (activeRunByMediaId.get(unit.mediaId) !== unit.runId) {
      continue;
    }
    completedSets.get(unit.mediaId)?.add(unit.unitId);
  }
  const summaries: Record<string, EntryProgressSummary> = {};
  for (const entry of entries) {
    const unitIds = Array.from(completedSets.get(entry.mediaId) ?? []);
    summaries[entry.mediaId] = {
      mediaId: entry.mediaId,
      activeRunId: entry.activeRunId,
      activeRunCompletedCount: unitIds.length,
      activeRunCompletedUnitIds: unitIds,
    };
  }
  return summaries;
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
  const tagFilter = filter?.tag;
  const sortByFilter = filter?.sortBy;
  const smartFilter = filter?.smartFilter;
  const staleBeforeIsoFilter = filter?.staleBeforeIso;
  const limitFilter = filter?.limit;
  const offsetFilter = filter?.offset;

  const [result, setResult] = useState<{
    readonly scopeId: string;
    readonly repository: LibraryRepository;
    readonly entries: readonly UserMediaEntry[];
    readonly unitProgress: readonly UnitProgressRecord[];
    readonly conflictsByMediaId: Readonly<Record<string, EntryConflictRecord>>;
    readonly pendingOutboxCount: number;
  } | null>(null);
  const activeRequestRef = useRef(0);
  const [isLoading, setIsLoading] = useState(enabled);
  const [error, setError] = useState<AppError | null>(null);

  const buildFilter = useCallback((): LibraryListFilter => {
    return {
      ...(statusFilter !== undefined ? { status: statusFilter } : {}),
      ...(kindFilter !== undefined ? { mediaKind: kindFilter } : {}),
      ...(searchQueryFilter !== undefined ? { searchQuery: searchQueryFilter } : {}),
      ...(tagFilter !== undefined ? { tag: tagFilter } : {}),
      ...(sortByFilter !== undefined ? { sortBy: sortByFilter } : {}),
      ...(smartFilter !== undefined ? { smartFilter } : {}),
      ...(staleBeforeIsoFilter !== undefined ? { staleBeforeIso: staleBeforeIsoFilter } : {}),
      ...(limitFilter !== undefined ? { limit: limitFilter } : {}),
      ...(offsetFilter !== undefined ? { offset: offsetFilter } : {}),
    };
  }, [
    statusFilter,
    kindFilter,
    searchQueryFilter,
    tagFilter,
    sortByFilter,
    smartFilter,
    staleBeforeIsoFilter,
    limitFilter,
    offsetFilter,
  ]);

  const refresh = useCallback(async () => {
    const request = ++activeRequestRef.current;
    if (!enabled) {
      setResult(null);
      setError(null);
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
      const [loadedUnits, conflictsMap] = await Promise.all([
        mediaIds.length > 0
          ? repository.listUnitProgressForMediaIds(scopeId, mediaIds)
          : Promise.resolve([]),
        loadConflictsMap(repository, scopeId, loadedEntries),
      ]);

      if (request !== activeRequestRef.current) {
        return;
      }
      setResult({
        scopeId,
        repository,
        entries: loadedEntries,
        unitProgress: loadedUnits,
        conflictsByMediaId: conflictsMap,
        pendingOutboxCount: outboxSummary.pendingCount,
      });
    } catch (caught) {
      if (request === activeRequestRef.current) {
        setError(toAppError(caught));
      }
    } finally {
      if (request === activeRequestRef.current) {
        setIsLoading(false);
      }
    }
  }, [repository, scopeId, enabled, buildFilter]);

  useEffect(() => {
    void refresh();
    if (!enabled) {
      return () => {
        activeRequestRef.current += 1;
      };
    }

    const unsubscribe = subscribeLibraryScope((changedScopeId) => {
      if (changedScopeId === scopeId) {
        void refresh();
      }
    });

    return () => {
      activeRequestRef.current += 1;
      unsubscribe();
    };
  }, [enabled, refresh, scopeId]);

  const isMatchingResult = result?.scopeId === scopeId && result.repository === repository;

  return {
    entries: isMatchingResult ? result.entries : EMPTY_ENTRIES,
    unitProgress: isMatchingResult ? result.unitProgress : EMPTY_UNIT_PROGRESS,
    conflictsByMediaId: isMatchingResult ? result.conflictsByMediaId : EMPTY_CONFLICTS,
    pendingOutboxCount: isMatchingResult ? result.pendingOutboxCount : 0,
    isLoading,
    error,
    refresh,
  };
}

interface PaginatedLibraryResult {
  readonly scopeId: string;
  readonly repository: LibraryRepository;
  readonly entries: readonly UserMediaEntry[];
  readonly progressSummariesByMediaId: Readonly<Record<string, EntryProgressSummary>>;
  readonly statusSummary: LibraryStatusSummary;
  readonly hasMore: boolean;
  readonly conflictsByMediaId: Readonly<Record<string, EntryConflictRecord>>;
  readonly pendingOutboxCount: number;
}

export function usePaginatedLibrary(
  scopeId: string,
  filter?: LibraryListFilter,
  options?: UsePaginatedLibraryOptions,
): UsePaginatedLibraryState {
  const repository = useLibraryRepository();
  const enabled = options?.enabled ?? true;
  const safePageSize = Math.max(1, Math.floor(options?.pageSize ?? 30));
  const statusFilter = filter?.status;
  const kindFilter = filter?.mediaKind;
  const searchQueryFilter = filter?.searchQuery;
  const tagFilter = filter?.tag;
  const sortByFilter = filter?.sortBy;
  const smartFilter = filter?.smartFilter;
  const staleBeforeIsoFilter = filter?.staleBeforeIso;

  const [result, setResult] = useState<PaginatedLibraryResult | null>(null);
  const resultRef = useRef<PaginatedLibraryResult | null>(null);
  const activeRequestRef = useRef(0);
  const generationRef = useRef(0);
  const isLoadingMoreRef = useRef(false);
  const loadedLimitRef = useRef(safePageSize);
  const [isLoading, setIsLoading] = useState(enabled);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [error, setError] = useState<AppError | null>(null);

  const commitResult = useCallback(
    (
      updater:
        | PaginatedLibraryResult
        | null
        | ((prev: PaginatedLibraryResult | null) => PaginatedLibraryResult | null),
    ) => {
      setResult((prev) => {
        const next = typeof updater === 'function' ? updater(prev) : updater;
        resultRef.current = next;
        return next;
      });
    },
    [],
  );

  const buildBaseFilter = useCallback((): LibraryListFilter => {
    return {
      ...(statusFilter !== undefined ? { status: statusFilter } : {}),
      ...(kindFilter !== undefined ? { mediaKind: kindFilter } : {}),
      ...(searchQueryFilter !== undefined ? { searchQuery: searchQueryFilter } : {}),
      ...(tagFilter !== undefined ? { tag: tagFilter } : {}),
      ...(sortByFilter !== undefined ? { sortBy: sortByFilter } : {}),
      ...(smartFilter !== undefined ? { smartFilter } : {}),
      ...(staleBeforeIsoFilter !== undefined ? { staleBeforeIso: staleBeforeIsoFilter } : {}),
    };
  }, [
    statusFilter,
    kindFilter,
    searchQueryFilter,
    tagFilter,
    sortByFilter,
    smartFilter,
    staleBeforeIsoFilter,
  ]);

  const refresh = useCallback(async () => {
    const generation = ++generationRef.current;
    const request = ++activeRequestRef.current;
    isLoadingMoreRef.current = false;
    setIsLoadingMore(false);

    if (!enabled) {
      commitResult(null);
      setError(null);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError(null);
    try {
      await repository.initialize();
      const baseFilter = buildBaseFilter();
      const fetchLimit = Math.max(safePageSize, loadedLimitRef.current);
      const [rawEntries, statusSummary, outboxSummary] = await Promise.all([
        repository.listEntries(scopeId, {
          ...baseFilter,
          limit: fetchLimit + 1,
          offset: 0,
        }),
        loadStatusSummary(repository, scopeId, baseFilter),
        repository.getOutboxSummary(scopeId),
      ]);

      const hasMore = rawEntries.length > fetchLimit;
      const pageEntries = hasMore ? rawEntries.slice(0, fetchLimit) : rawEntries;
      const [progressSummariesByMediaId, conflictsByMediaId] = await Promise.all([
        loadProgressSummaries(repository, scopeId, pageEntries),
        loadConflictsMap(repository, scopeId, pageEntries),
      ]);

      if (request !== activeRequestRef.current || generation !== generationRef.current) {
        return;
      }
      loadedLimitRef.current = Math.max(safePageSize, pageEntries.length);
      commitResult({
        scopeId,
        repository,
        entries: pageEntries,
        progressSummariesByMediaId,
        statusSummary,
        hasMore,
        conflictsByMediaId,
        pendingOutboxCount: outboxSummary.pendingCount,
      });
    } catch (caught) {
      if (request === activeRequestRef.current && generation === generationRef.current) {
        setError(toAppError(caught));
      }
    } finally {
      if (request === activeRequestRef.current && generation === generationRef.current) {
        setIsLoading(false);
      }
    }
  }, [buildBaseFilter, commitResult, enabled, repository, safePageSize, scopeId]);

  const loadMore = useCallback(async () => {
    const current = resultRef.current;
    if (
      !enabled ||
      isLoadingMoreRef.current ||
      current === null ||
      current.scopeId !== scopeId ||
      current.repository !== repository ||
      !current.hasMore
    ) {
      return;
    }

    const generation = generationRef.current;
    isLoadingMoreRef.current = true;
    setIsLoadingMore(true);
    setError(null);
    try {
      await repository.initialize();
      const baseFilter = buildBaseFilter();
      const rawEntries = await repository.listEntries(scopeId, {
        ...baseFilter,
        limit: safePageSize + 1,
        offset: current.entries.length,
      });

      const nextHasMore = rawEntries.length > safePageSize;
      const pageEntries = nextHasMore ? rawEntries.slice(0, safePageSize) : rawEntries;
      const [pageProgressSummaries, pageConflicts] = await Promise.all([
        loadProgressSummaries(repository, scopeId, pageEntries),
        loadConflictsMap(repository, scopeId, pageEntries),
      ]);

      if (generation !== generationRef.current) {
        return;
      }

      commitResult((prev) => {
        if (prev === null || prev.scopeId !== scopeId || prev.repository !== repository) {
          return prev;
        }
        const seen = new Set(prev.entries.map((entry) => entry.mediaId));
        const mergedEntries = [...prev.entries];
        for (const entry of pageEntries) {
          if (!seen.has(entry.mediaId)) {
            seen.add(entry.mediaId);
            mergedEntries.push(entry);
          }
        }
        loadedLimitRef.current = Math.max(safePageSize, mergedEntries.length);
        return {
          ...prev,
          entries: mergedEntries,
          progressSummariesByMediaId: {
            ...prev.progressSummariesByMediaId,
            ...pageProgressSummaries,
          },
          conflictsByMediaId: {
            ...prev.conflictsByMediaId,
            ...pageConflicts,
          },
          hasMore: nextHasMore,
        };
      });
    } catch (caught) {
      if (generation === generationRef.current) {
        setError(toAppError(caught));
      }
    } finally {
      if (generation === generationRef.current) {
        isLoadingMoreRef.current = false;
        setIsLoadingMore(false);
      }
    }
  }, [buildBaseFilter, commitResult, enabled, repository, safePageSize, scopeId]);

  useEffect(() => {
    loadedLimitRef.current = safePageSize;
    void refresh();
    if (!enabled) {
      return () => {
        activeRequestRef.current += 1;
        generationRef.current += 1;
        isLoadingMoreRef.current = false;
      };
    }

    const unsubscribe = subscribeLibraryScope((changedScopeId) => {
      if (changedScopeId === scopeId) {
        void refresh();
      }
    });

    return () => {
      activeRequestRef.current += 1;
      generationRef.current += 1;
      isLoadingMoreRef.current = false;
      unsubscribe();
    };
  }, [enabled, refresh, safePageSize, scopeId]);

  const isMatchingResult = result?.scopeId === scopeId && result.repository === repository;

  return {
    entries: isMatchingResult ? result.entries : EMPTY_ENTRIES,
    progressSummariesByMediaId: isMatchingResult
      ? result.progressSummariesByMediaId
      : EMPTY_PROGRESS_SUMMARIES,
    statusSummary: isMatchingResult ? result.statusSummary : EMPTY_STATUS_SUMMARY,
    hasMore: isMatchingResult ? result.hasMore : false,
    isLoading,
    isLoadingMore,
    error,
    loadMore,
    refresh,
    conflictsByMediaId: isMatchingResult ? result.conflictsByMediaId : EMPTY_CONFLICTS,
    pendingOutboxCount: isMatchingResult ? result.pendingOutboxCount : 0,
  };
}

export function useContinueTracking(
  scopeId: string,
  limit = 15,
): UseContinueTrackingState {
  const repository = useLibraryRepository();
  const [result, setResult] = useState<{
    readonly scopeId: string;
    readonly repository: LibraryRepository;
    readonly entries: readonly UserMediaEntry[];
    readonly unitProgress: readonly UnitProgressRecord[];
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
      const continueEntries = await repository.listContinueEntries(scopeId, limit);
      const mediaIds = continueEntries.map((entry) => entry.mediaId);
      const units =
        mediaIds.length > 0
          ? await repository.listUnitProgressForMediaIds(scopeId, mediaIds)
          : [];
      if (request !== activeRequestRef.current) {
        return;
      }
      setResult({
        scopeId,
        repository,
        entries: continueEntries,
        unitProgress: units,
      });
    } catch (caught) {
      if (request === activeRequestRef.current) {
        setError(toAppError(caught));
      }
    } finally {
      if (request === activeRequestRef.current) {
        setIsLoading(false);
      }
    }
  }, [repository, scopeId, limit]);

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

  const isMatchingResult = result?.scopeId === scopeId && result.repository === repository;

  return {
    entries: isMatchingResult ? result.entries : EMPTY_ENTRIES,
    unitProgress: isMatchingResult ? result.unitProgress : EMPTY_UNIT_PROGRESS,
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
  const [result, setResult] = useState<{
    readonly scopeId: string;
    readonly repository: LibraryRepository;
    readonly mediaId: string;
    readonly entry: UserMediaEntry | null;
    readonly unitProgress: readonly UnitProgressRecord[];
  } | null>(null);
  const activeRequestRef = useRef(0);
  const trimmedMediaId = mediaId.trim();
  const [isLoading, setIsLoading] = useState(trimmedMediaId.length > 0);
  const [error, setError] = useState<AppError | null>(null);

  const refresh = useCallback(async () => {
    const request = ++activeRequestRef.current;
    if (trimmedMediaId.length === 0) {
      setResult(null);
      setError(null);
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      await repository.initialize();
      const [loadedEntry, loadedUnits] = await Promise.all([
        repository.getEntry(scopeId, trimmedMediaId),
        repository.listUnitProgress(scopeId, trimmedMediaId),
      ]);
      if (request !== activeRequestRef.current) {
        return;
      }
      setResult({
        scopeId,
        repository,
        mediaId: trimmedMediaId,
        entry: loadedEntry,
        unitProgress: loadedUnits,
      });
    } catch (caught) {
      if (request === activeRequestRef.current) {
        setError(toAppError(caught));
      }
    } finally {
      if (request === activeRequestRef.current) {
        setIsLoading(false);
      }
    }
  }, [repository, scopeId, trimmedMediaId]);

  useEffect(() => {
    void refresh();
    if (trimmedMediaId.length === 0) {
      return () => {
        activeRequestRef.current += 1;
      };
    }

    const unsubscribe = subscribeLibraryScope((changedScopeId) => {
      if (changedScopeId === scopeId) {
        void refresh();
      }
    });

    return () => {
      activeRequestRef.current += 1;
      unsubscribe();
    };
  }, [refresh, scopeId, trimmedMediaId]);

  const isMatchingResult =
    trimmedMediaId.length > 0 &&
    result !== null &&
    result.scopeId === scopeId &&
    result.repository === repository &&
    result.mediaId === trimmedMediaId;

  return {
    entry: isMatchingResult ? result.entry : null,
    unitProgress: isMatchingResult ? result.unitProgress : EMPTY_UNIT_PROGRESS,
    isLoading,
    error,
    refresh,
  };
}

interface TrackingHistoryResult {
  readonly scopeId: string;
  readonly repository: LibraryRepository;
  readonly mediaId: string | undefined;
  readonly items: readonly TrackingEventRecord[];
  readonly hasMore: boolean;
  readonly totalCount: number;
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
  const [result, setResult] = useState<TrackingHistoryResult | null>(null);
  const resultRef = useRef<TrackingHistoryResult | null>(null);
  const activeRequestRef = useRef(0);
  const generationRef = useRef(0);
  const isLoadingMoreRef = useRef(false);
  const loadedLimitRef = useRef(safePageSize);
  const [isLoading, setIsLoading] = useState(enabled);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [error, setError] = useState<AppError | null>(null);

  const commitResult = useCallback(
    (
      updater:
        | TrackingHistoryResult
        | null
        | ((prev: TrackingHistoryResult | null) => TrackingHistoryResult | null),
    ) => {
      setResult((prev) => {
        const next = typeof updater === 'function' ? updater(prev) : updater;
        resultRef.current = next;
        return next;
      });
    },
    [],
  );

  const loadFromStart = useCallback(async () => {
    const generation = ++generationRef.current;
    const request = ++activeRequestRef.current;
    isLoadingMoreRef.current = false;
    setIsLoadingMore(false);

    if (!enabled) {
      commitResult(null);
      setError(null);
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
      if (request !== activeRequestRef.current || generation !== generationRef.current) {
        return;
      }
      loadedLimitRef.current = Math.max(safePageSize, page.items.length);
      commitResult({
        scopeId,
        repository,
        mediaId,
        items: page.items,
        hasMore: page.hasMore,
        totalCount: page.totalCount,
      });
    } catch (caught) {
      if (request === activeRequestRef.current && generation === generationRef.current) {
        setError(toAppError(caught));
      }
    } finally {
      if (request === activeRequestRef.current && generation === generationRef.current) {
        setIsLoading(false);
      }
    }
  }, [commitResult, enabled, mediaId, repository, safePageSize, scopeId]);

  const loadMore = useCallback(async () => {
    const current = resultRef.current;
    if (
      !enabled ||
      isLoadingMoreRef.current ||
      current === null ||
      current.scopeId !== scopeId ||
      current.repository !== repository ||
      current.mediaId !== mediaId ||
      !current.hasMore
    ) {
      return;
    }

    const generation = generationRef.current;
    isLoadingMoreRef.current = true;
    setIsLoadingMore(true);
    setError(null);
    try {
      await repository.initialize();
      const page = await repository.listTrackingEventsPage(scopeId, {
        ...(mediaId !== undefined ? { mediaId } : {}),
        limit: safePageSize,
        offset: current.items.length,
      });
      if (generation !== generationRef.current) {
        return;
      }
      commitResult((prev) => {
        if (
          prev === null ||
          prev.scopeId !== scopeId ||
          prev.repository !== repository ||
          prev.mediaId !== mediaId
        ) {
          return prev;
        }
        const seen = new Set(prev.items.map((event) => event.actionId));
        const next = [...prev.items];
        for (const event of page.items) {
          if (!seen.has(event.actionId)) {
            seen.add(event.actionId);
            next.push(event);
          }
        }
        loadedLimitRef.current = Math.max(safePageSize, next.length);
        return {
          ...prev,
          items: next,
          hasMore: page.hasMore,
          totalCount: page.totalCount,
        };
      });
    } catch (caught) {
      if (generation === generationRef.current) {
        setError(toAppError(caught));
      }
    } finally {
      if (generation === generationRef.current) {
        isLoadingMoreRef.current = false;
        setIsLoadingMore(false);
      }
    }
  }, [commitResult, enabled, mediaId, repository, safePageSize, scopeId]);

  useEffect(() => {
    loadedLimitRef.current = safePageSize;
    void loadFromStart();
    if (!enabled) {
      return () => {
        activeRequestRef.current += 1;
        generationRef.current += 1;
        isLoadingMoreRef.current = false;
      };
    }

    const unsubscribe = subscribeLibraryScope((changedScopeId) => {
      if (changedScopeId === scopeId) {
        void loadFromStart();
      }
    });

    return () => {
      activeRequestRef.current += 1;
      generationRef.current += 1;
      isLoadingMoreRef.current = false;
      unsubscribe();
    };
  }, [enabled, loadFromStart, safePageSize, scopeId]);

  const isMatchingResult =
    result !== null &&
    result.scopeId === scopeId &&
    result.repository === repository &&
    result.mediaId === mediaId;

  return {
    items: isMatchingResult ? result.items : EMPTY_TRACKING_EVENTS,
    hasMore: isMatchingResult ? result.hasMore : false,
    totalCount: isMatchingResult ? result.totalCount : 0,
    isLoading,
    isLoadingMore,
    error,
    loadMore,
    refresh: loadFromStart,
  };
}

const EMPTY_STRING_LIST: readonly string[] = [];
const EMPTY_TAGS_BY_MEDIA_ID: Readonly<Record<string, readonly EntryTagRecord[]>> = {};
const EMPTY_RELEASE_REMINDERS: readonly ReleaseReminderRecord[] = [];

export interface UseLibraryTagsState {
  readonly tagsByMediaId: Readonly<Record<string, readonly EntryTagRecord[]>>;
  readonly scopeTags: readonly string[];
  readonly isLoading: boolean;
  readonly error: AppError | null;
  readonly refresh: () => Promise<void>;
  readonly setEntryTags: (mediaId: string, tags: readonly string[]) => Promise<void>;
  readonly batchSetEntryTags: (
    mediaIds: readonly string[],
    addTags: readonly string[],
    removeTags?: readonly string[],
  ) => Promise<void>;
  readonly batchUpdateStatus: (mediaIds: readonly string[], status: TrackingStatus) => Promise<void>;
}

export function useLibraryTags(
  scopeId: string,
  options?: UseLibraryOptions,
): UseLibraryTagsState {
  const repository = useLibraryRepository();
  const enabled = options?.enabled ?? true;
  const activeRequestRef = useRef(0);
  const [result, setResult] = useState<{
    readonly scopeId: string;
    readonly repository: LibraryRepository;
    readonly tagsByMediaId: Readonly<Record<string, readonly EntryTagRecord[]>>;
    readonly scopeTags: readonly string[];
  } | null>(null);
  const [isLoading, setIsLoading] = useState(enabled);
  const [error, setError] = useState<AppError | null>(null);

  const refresh = useCallback(async () => {
    const request = ++activeRequestRef.current;
    if (!enabled) {
      setResult(null);
      setError(null);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError(null);
    try {
      await repository.initialize();
      const [allTags, distinctTags] = await Promise.all([
        repository.listEntryTags ? repository.listEntryTags(scopeId) : Promise.resolve([]),
        repository.listScopeTags ? repository.listScopeTags(scopeId) : Promise.resolve([]),
      ]);
      if (request !== activeRequestRef.current) {
        return;
      }
      const grouped: Record<string, EntryTagRecord[]> = {};
      for (const tagRecord of allTags) {
        const list = grouped[tagRecord.mediaId];
        if (list !== undefined) {
          list.push(tagRecord);
        } else {
          grouped[tagRecord.mediaId] = [tagRecord];
        }
      }
      setResult({
        scopeId,
        repository,
        tagsByMediaId: grouped,
        scopeTags: distinctTags,
      });
    } catch (caught) {
      if (request === activeRequestRef.current) {
        setError(toAppError(caught));
      }
    } finally {
      if (request === activeRequestRef.current) {
        setIsLoading(false);
      }
    }
  }, [enabled, repository, scopeId]);

  useEffect(() => {
    void refresh();
    if (!enabled) {
      return () => {
        activeRequestRef.current += 1;
      };
    }

    const unsubscribe = subscribeLibraryScope((changedScopeId) => {
      if (changedScopeId === scopeId) {
        void refresh();
      }
    });

    return () => {
      activeRequestRef.current += 1;
      unsubscribe();
    };
  }, [enabled, refresh, scopeId]);

  const setEntryTags = useCallback(
    async (mediaId: string, tags: readonly string[]) => {
      if (!repository.setEntryTags) {
        return;
      }
      await repository.initialize();
      await repository.setEntryTags(scopeId, mediaId, tags);
      notifyLibraryScopeChanged(scopeId);
    },
    [repository, scopeId],
  );

  const batchSetEntryTags = useCallback(
    async (
      mediaIds: readonly string[],
      addTags: readonly string[],
      removeTags: readonly string[] = [],
    ) => {
      if (!repository.batchSetEntryTags) {
        return;
      }
      await repository.initialize();
      await repository.batchSetEntryTags(scopeId, mediaIds, addTags, removeTags);
      notifyLibraryScopeChanged(scopeId);
    },
    [repository, scopeId],
  );

  const batchUpdateStatus = useCallback(
    async (mediaIds: readonly string[], status: TrackingStatus) => {
      if (!repository.batchUpdateStatus) {
        return;
      }
      await repository.initialize();
      await repository.batchUpdateStatus(scopeId, mediaIds, status);
      notifyLibraryScopeChanged(scopeId);
    },
    [repository, scopeId],
  );

  const isMatchingResult =
    result !== null && result.scopeId === scopeId && result.repository === repository;

  return {
    tagsByMediaId: isMatchingResult ? result.tagsByMediaId : EMPTY_TAGS_BY_MEDIA_ID,
    scopeTags: isMatchingResult ? result.scopeTags : EMPTY_STRING_LIST,
    isLoading,
    error,
    refresh,
    setEntryTags,
    batchSetEntryTags,
    batchUpdateStatus,
  };
}

export interface UseMonthlyGoalsState {
  readonly goals: MonthlyGoalTargets | null;
  readonly isLoading: boolean;
  readonly error: AppError | null;
  readonly refresh: () => Promise<void>;
  readonly saveGoals: (goals: {
    readonly moviesTarget: number | null;
    readonly episodesTarget: number | null;
    readonly chaptersTarget: number | null;
  }) => Promise<MonthlyGoalTargets | null>;
}

export function useMonthlyGoals(
  scopeId: string,
  options?: UseLibraryOptions,
): UseMonthlyGoalsState {
  const repository = useLibraryRepository();
  const enabled = options?.enabled ?? true;
  const activeRequestRef = useRef(0);
  const [result, setResult] = useState<{
    readonly scopeId: string;
    readonly repository: LibraryRepository;
    readonly goals: MonthlyGoalTargets | null;
  } | null>(null);
  const [isLoading, setIsLoading] = useState(enabled);
  const [error, setError] = useState<AppError | null>(null);

  const refresh = useCallback(async () => {
    const request = ++activeRequestRef.current;
    if (!enabled) {
      setResult(null);
      setError(null);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError(null);
    try {
      await repository.initialize();
      const loaded = repository.getMonthlyGoals
        ? await repository.getMonthlyGoals(scopeId)
        : null;
      if (request !== activeRequestRef.current) {
        return;
      }
      setResult({
        scopeId,
        repository,
        goals: loaded,
      });
    } catch (caught) {
      if (request === activeRequestRef.current) {
        setError(toAppError(caught));
      }
    } finally {
      if (request === activeRequestRef.current) {
        setIsLoading(false);
      }
    }
  }, [enabled, repository, scopeId]);

  useEffect(() => {
    void refresh();
    if (!enabled) {
      return () => {
        activeRequestRef.current += 1;
      };
    }

    const unsubscribe = subscribeLibraryScope((changedScopeId) => {
      if (changedScopeId === scopeId) {
        void refresh();
      }
    });

    return () => {
      activeRequestRef.current += 1;
      unsubscribe();
    };
  }, [enabled, refresh, scopeId]);

  const saveGoals = useCallback(
    async (goals: {
      readonly moviesTarget: number | null;
      readonly episodesTarget: number | null;
      readonly chaptersTarget: number | null;
    }) => {
      if (!repository.setMonthlyGoals) {
        return null;
      }
      await repository.initialize();
      const saved = await repository.setMonthlyGoals(scopeId, goals);
      notifyLibraryScopeChanged(scopeId);
      return saved;
    },
    [repository, scopeId],
  );

  const isMatchingResult =
    result !== null && result.scopeId === scopeId && result.repository === repository;

  return {
    goals: isMatchingResult ? result.goals : null,
    isLoading,
    error,
    refresh,
    saveGoals,
  };
}

export interface UseReleaseRemindersState {
  readonly reminders: readonly ReleaseReminderRecord[];
  readonly isLoading: boolean;
  readonly error: AppError | null;
  readonly refresh: () => Promise<void>;
  readonly setReminder: (mediaId: string, enabled: boolean) => Promise<void>;
}

export function useReleaseReminders(
  scopeId: string,
  options?: UseLibraryOptions,
): UseReleaseRemindersState {
  const repository = useLibraryRepository();
  const enabled = options?.enabled ?? true;
  const activeRequestRef = useRef(0);
  const [result, setResult] = useState<{
    readonly scopeId: string;
    readonly repository: LibraryRepository;
    readonly reminders: readonly ReleaseReminderRecord[];
  } | null>(null);
  const [isLoading, setIsLoading] = useState(enabled);
  const [error, setError] = useState<AppError | null>(null);

  const refresh = useCallback(async () => {
    const request = ++activeRequestRef.current;
    if (!enabled) {
      setResult(null);
      setError(null);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError(null);
    try {
      await repository.initialize();
      const loaded = repository.listReleaseReminders
        ? await repository.listReleaseReminders(scopeId)
        : [];
      if (request !== activeRequestRef.current) {
        return;
      }
      setResult({
        scopeId,
        repository,
        reminders: loaded,
      });
    } catch (caught) {
      if (request === activeRequestRef.current) {
        setError(toAppError(caught));
      }
    } finally {
      if (request === activeRequestRef.current) {
        setIsLoading(false);
      }
    }
  }, [enabled, repository, scopeId]);

  useEffect(() => {
    void refresh();
    if (!enabled) {
      return () => {
        activeRequestRef.current += 1;
      };
    }

    const unsubscribe = subscribeLibraryScope((changedScopeId) => {
      if (changedScopeId === scopeId) {
        void refresh();
      }
    });

    return () => {
      activeRequestRef.current += 1;
      unsubscribe();
    };
  }, [enabled, refresh, scopeId]);

  const setReminder = useCallback(
    async (mediaId: string, reminderEnabled: boolean) => {
      if (!repository.setReleaseReminder) {
        return;
      }
      await repository.initialize();
      await repository.setReleaseReminder(scopeId, mediaId, reminderEnabled);
      notifyLibraryScopeChanged(scopeId);
    },
    [repository, scopeId],
  );

  const isMatchingResult =
    result !== null && result.scopeId === scopeId && result.repository === repository;

  return {
    reminders: isMatchingResult ? result.reminders : EMPTY_RELEASE_REMINDERS,
    isLoading,
    error,
    refresh,
    setReminder,
  };
}

export interface UseScopeTrackingEventsState {
  readonly events: readonly TrackingEventRecord[];
  readonly isLoading: boolean;
  readonly error: AppError | null;
  readonly refresh: () => Promise<void>;
}

export function useScopeTrackingEvents(
  scopeId: string,
  options?: UseLibraryOptions,
): UseScopeTrackingEventsState {
  const repository = useLibraryRepository();
  const enabled = options?.enabled ?? true;
  const activeRequestRef = useRef(0);
  const [result, setResult] = useState<{
    readonly scopeId: string;
    readonly repository: LibraryRepository;
    readonly events: readonly TrackingEventRecord[];
  } | null>(null);
  const [isLoading, setIsLoading] = useState(enabled);
  const [error, setError] = useState<AppError | null>(null);

  const refresh = useCallback(async () => {
    const request = ++activeRequestRef.current;
    if (!enabled) {
      setResult(null);
      setError(null);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError(null);
    try {
      await repository.initialize();
      const loaded = await repository.listTrackingEvents(scopeId);
      if (request !== activeRequestRef.current) {
        return;
      }
      setResult({
        scopeId,
        repository,
        events: loaded,
      });
    } catch (caught) {
      if (request === activeRequestRef.current) {
        setError(toAppError(caught));
      }
    } finally {
      if (request === activeRequestRef.current) {
        setIsLoading(false);
      }
    }
  }, [enabled, repository, scopeId]);

  useEffect(() => {
    void refresh();
    if (!enabled) {
      return () => {
        activeRequestRef.current += 1;
      };
    }

    const unsubscribe = subscribeLibraryScope((changedScopeId) => {
      if (changedScopeId === scopeId) {
        void refresh();
      }
    });

    return () => {
      activeRequestRef.current += 1;
      unsubscribe();
    };
  }, [enabled, refresh, scopeId]);

  const isMatchingResult =
    result !== null && result.scopeId === scopeId && result.repository === repository;

  return {
    events: isMatchingResult ? result.events : EMPTY_TRACKING_EVENTS,
    isLoading,
    error,
    refresh,
  };
}
