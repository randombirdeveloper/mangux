import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import type { AppError, CatalogMediaItem, PrimaryMediaKind, ProviderId } from '@/types';
import {
  deduplicateCatalogItems,
  extractAppError,
  type CatalogFreshness,
  type CatalogRepository,
  type ContentLanguage,
} from '@/features/catalog/core';
import {
  createSearchNormalizedKey,
  normalizeSearchQuery,
  shouldTriggerSearch,
} from './normalize';
import { DEFAULT_SEARCH_DEBOUNCE_MS } from './use-debounced-value';

export type SearchStatus =
  | 'idle'
  | 'loading'
  | 'results'
  | 'partial'
  | 'empty'
  | 'offline'
  | 'error';

export type SearchCategoryFilter = PrimaryMediaKind | 'all';

export interface CatalogSearchState {
  readonly rawQuery: string;
  readonly normalizedQuery: string;
  readonly category: SearchCategoryFilter;
  readonly normalizedKey: string;
  readonly isComposing: boolean;
  readonly status: SearchStatus;
  readonly items: readonly CatalogMediaItem[];
  readonly nextCursor: string | null;
  readonly totalEstimate: number | null;
  readonly isLoadingMore: boolean;
  readonly partial: boolean;
  readonly failedProviders: readonly ProviderId[];
  readonly freshness: CatalogFreshness | null;
  readonly error: AppError | null;
  readonly loadMoreError: AppError | null;
  readonly canOfferManualAdd: boolean;
}

export interface SearchControllerOptions {
  readonly repository: CatalogRepository;
  readonly contentLanguage: ContentLanguage;
  readonly region: string;
  readonly safeMode?: boolean | undefined;
  readonly initialCategory?: SearchCategoryFilter | undefined;
  readonly debounceMs?: number | undefined;
  readonly pageSize?: number | undefined;
}

type SearchStateListener = (state: CatalogSearchState) => void;

export class SearchController {
  private repository: CatalogRepository;
  private contentLanguage: ContentLanguage;
  private region: string;
  private safeMode: boolean;
  private readonly debounceMs: number;
  private readonly pageSize: number | undefined;
  private state: CatalogSearchState;
  private readonly listeners = new Set<SearchStateListener>();
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private activeFirstPageController: AbortController | null = null;
  private activeLoadMoreController: AbortController | null = null;
  private generation = 0;

  constructor(options: SearchControllerOptions) {
    this.repository = options.repository;
    this.contentLanguage = options.contentLanguage;
    this.region = options.region;
    this.safeMode = options.safeMode ?? true;
    this.debounceMs = options.debounceMs ?? DEFAULT_SEARCH_DEBOUNCE_MS;
    this.pageSize = options.pageSize;
    const category = options.initialCategory ?? 'all';
    const normalizedKey = this.buildNormalizedKey('', category);

    this.state = {
      rawQuery: '',
      normalizedQuery: '',
      category,
      normalizedKey,
      isComposing: false,
      status: 'idle',
      items: [],
      nextCursor: null,
      totalEstimate: null,
      isLoadingMore: false,
      partial: false,
      failedProviders: [],
      freshness: null,
      error: null,
      loadMoreError: null,
      canOfferManualAdd: false,
    };
  }

  getState(): CatalogSearchState {
    return this.state;
  }

  subscribe(listener: SearchStateListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private buildNormalizedKey(
    normalizedQuery: string,
    category: SearchCategoryFilter,
  ): string {
    return JSON.stringify([
      createSearchNormalizedKey({
        normalizedQuery,
        category,
        contentLanguage: this.contentLanguage,
        region: this.region,
      }),
      this.safeMode,
    ]);
  }

  private emit(nextState: CatalogSearchState): void {
    this.state = nextState;
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  private clearDebounce(): void {
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
  }

  private abortInFlight(): void {
    if (this.activeFirstPageController !== null) {
      this.activeFirstPageController.abort();
      this.activeFirstPageController = null;
    }
    if (this.activeLoadMoreController !== null) {
      this.activeLoadMoreController.abort();
      this.activeLoadMoreController = null;
    }
  }

  private resetToIdle(overrides: {
    readonly rawQuery: string;
    readonly normalizedQuery: string;
    readonly category: SearchCategoryFilter;
    readonly normalizedKey: string;
    readonly isComposing: boolean;
  }): void {
    this.clearDebounce();
    this.abortInFlight();
    this.generation += 1;
    this.emit({
      ...overrides,
      status: 'idle',
      items: [],
      nextCursor: null,
      totalEstimate: null,
      isLoadingMore: false,
      partial: false,
      failedProviders: [],
      freshness: null,
      error: null,
      loadMoreError: null,
      canOfferManualAdd: false,
    });
  }

  private scheduleDebouncedSearch(): void {
    this.clearDebounce();
    if (this.debounceMs <= 0) {
      void this.executeFirstPage();
      return;
    }
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      void this.executeFirstPage();
    }, this.debounceMs);
  }

  setQuery(rawQuery: string): void {
    const normalizedQuery = normalizeSearchQuery(rawQuery);
    const normalizedKey = this.buildNormalizedKey(normalizedQuery, this.state.category);

    const keyChanged = normalizedKey !== this.state.normalizedKey;
    if (keyChanged) {
      this.clearDebounce();
      this.abortInFlight();
      this.generation += 1;
    }

    if (this.state.isComposing) {
      this.clearDebounce();
      this.emit({
        ...this.state,
        rawQuery,
        normalizedQuery,
        normalizedKey,
        ...(keyChanged
          ? {
              status: 'idle' as const,
              items: [],
              nextCursor: null,
              totalEstimate: null,
              isLoadingMore: false,
              partial: false,
              failedProviders: [],
              freshness: null,
              error: null,
              loadMoreError: null,
              canOfferManualAdd: false,
            }
          : {}),
      });
      return;
    }

    if (!shouldTriggerSearch(rawQuery, false)) {
      this.resetToIdle({
        rawQuery,
        normalizedQuery,
        category: this.state.category,
        normalizedKey,
        isComposing: false,
      });
      return;
    }

    this.emit({
      ...this.state,
      rawQuery,
      normalizedQuery,
      normalizedKey,
      ...(keyChanged
        ? {
            status: 'idle' as const,
            items: [],
            nextCursor: null,
            totalEstimate: null,
            isLoadingMore: false,
            partial: false,
            failedProviders: [],
            freshness: null,
            error: null,
            loadMoreError: null,
            canOfferManualAdd: false,
          }
        : {}),
    });
    this.scheduleDebouncedSearch();
  }

  setComposing(isComposing: boolean): void {
    if (this.state.isComposing === isComposing) {
      return;
    }
    if (isComposing) {
      this.clearDebounce();
      this.emit({
        ...this.state,
        isComposing: true,
      });
      return;
    }

    this.emit({
      ...this.state,
      isComposing: false,
    });

    if (shouldTriggerSearch(this.state.rawQuery, false)) {
      void this.executeFirstPage();
    } else {
      this.resetToIdle({
        rawQuery: this.state.rawQuery,
        normalizedQuery: this.state.normalizedQuery,
        category: this.state.category,
        normalizedKey: this.state.normalizedKey,
        isComposing: false,
      });
    }
  }

  setCategory(category: SearchCategoryFilter): void {
    if (this.state.category === category) {
      return;
    }
    const normalizedKey = this.buildNormalizedKey(this.state.normalizedQuery, category);

    if (!shouldTriggerSearch(this.state.rawQuery, this.state.isComposing)) {
      this.resetToIdle({
        rawQuery: this.state.rawQuery,
        normalizedQuery: this.state.normalizedQuery,
        category,
        normalizedKey,
        isComposing: this.state.isComposing,
      });
      return;
    }

    this.clearDebounce();
    this.abortInFlight();
    this.emit({
      ...this.state,
      category,
      normalizedKey,
      items: [],
      nextCursor: null,
      totalEstimate: null,
      isLoadingMore: false,
      error: null,
      loadMoreError: null,
    });
    void this.executeFirstPage();
  }

  setLocale(contentLanguage: ContentLanguage, region: string): void {
    if (this.contentLanguage === contentLanguage && this.region === region) {
      return;
    }
    this.contentLanguage = contentLanguage;
    this.region = region;
    const normalizedKey = this.buildNormalizedKey(
      this.state.normalizedQuery,
      this.state.category,
    );

    if (!shouldTriggerSearch(this.state.rawQuery, this.state.isComposing)) {
      this.emit({
        ...this.state,
        normalizedKey,
      });
      return;
    }

    this.clearDebounce();
    this.abortInFlight();
    this.emit({
      ...this.state,
      normalizedKey,
      items: [],
      nextCursor: null,
      totalEstimate: null,
      isLoadingMore: false,
      error: null,
      loadMoreError: null,
    });
    void this.executeFirstPage();
  }

  setSafeMode(safeMode: boolean): void {
    if (this.safeMode === safeMode) {
      return;
    }
    this.safeMode = safeMode;
    const normalizedKey = this.buildNormalizedKey(
      this.state.normalizedQuery,
      this.state.category,
    );

    if (!shouldTriggerSearch(this.state.rawQuery, this.state.isComposing)) {
      this.emit({
        ...this.state,
        normalizedKey,
      });
      return;
    }

    this.clearDebounce();
    this.abortInFlight();
    this.emit({
      ...this.state,
      normalizedKey,
      items: [],
      nextCursor: null,
      totalEstimate: null,
      isLoadingMore: false,
      error: null,
      loadMoreError: null,
    });
    void this.executeFirstPage();
  }

  setRepository(repository: CatalogRepository): void {
    if (this.repository === repository) {
      return;
    }
    this.repository = repository;
    if (shouldTriggerSearch(this.state.rawQuery, this.state.isComposing)) {
      void this.executeFirstPage();
    }
  }

  async submit(): Promise<void> {
    this.clearDebounce();
    if (this.state.isComposing) {
      this.emit({
        ...this.state,
        isComposing: false,
      });
    }
    if (!shouldTriggerSearch(this.state.rawQuery, false)) {
      this.resetToIdle({
        rawQuery: this.state.rawQuery,
        normalizedQuery: this.state.normalizedQuery,
        category: this.state.category,
        normalizedKey: this.state.normalizedKey,
        isComposing: false,
      });
      return;
    }
    await this.executeFirstPage();
  }

  async retry(): Promise<void> {
    await this.submit();
  }

  clear(): void {
    const normalizedKey = this.buildNormalizedKey('', this.state.category);
    this.resetToIdle({
      rawQuery: '',
      normalizedQuery: '',
      category: this.state.category,
      normalizedKey,
      isComposing: false,
    });
  }

  dispose(): void {
    this.clearDebounce();
    this.abortInFlight();
    this.generation += 1;
    this.listeners.clear();
  }

  private async executeFirstPage(): Promise<void> {
    this.clearDebounce();
    this.abortInFlight();
    this.generation += 1;
    const requestGeneration = this.generation;
    const requestKey = this.state.normalizedKey;
    const rawQuery = this.state.rawQuery;
    const category = this.state.category;

    const controller = new AbortController();
    this.activeFirstPageController = controller;

    this.emit({
      ...this.state,
      status: 'loading',
      items: [],
      nextCursor: null,
      totalEstimate: null,
      isLoadingMore: false,
      partial: false,
      failedProviders: [],
      error: null,
      loadMoreError: null,
      canOfferManualAdd: false,
    });

    try {
      const response = await this.repository.search({
        query: rawQuery,
        category,
        cursor: null,
        pageSize: this.pageSize,
        contentLanguage: this.contentLanguage,
        region: this.region,
        safeMode: this.safeMode,
        signal: controller.signal,
      });

      if (
        requestGeneration !== this.generation ||
        requestKey !== this.state.normalizedKey ||
        controller.signal.aborted
      ) {
        return;
      }

      if (this.activeFirstPageController === controller) {
        this.activeFirstPageController = null;
      }

      const uniqueItems = deduplicateCatalogItems(response.items);
      const status: SearchStatus = response.partial
        ? 'partial'
        : uniqueItems.length === 0
          ? 'empty'
          : 'results';

      this.emit({
        ...this.state,
        status,
        items: uniqueItems,
        nextCursor: response.nextCursor,
        totalEstimate: response.totalEstimate,
        isLoadingMore: false,
        partial: response.partial,
        failedProviders: response.failedProviders,
        freshness: response.freshness,
        error: null,
        loadMoreError: null,
        canOfferManualAdd: true,
      });
    } catch (error) {
      if (
        requestGeneration !== this.generation ||
        requestKey !== this.state.normalizedKey
      ) {
        return;
      }

      if (this.activeFirstPageController === controller) {
        this.activeFirstPageController = null;
      }

      const appError = extractAppError(error);
      if (appError.kind === 'aborted') {
        return;
      }

      const status: SearchStatus = appError.kind === 'network' ? 'offline' : 'error';
      this.emit({
        ...this.state,
        status,
        items: [],
        nextCursor: null,
        totalEstimate: null,
        isLoadingMore: false,
        partial: false,
        failedProviders: [],
        error: appError,
        loadMoreError: null,
        canOfferManualAdd: true,
      });
    }
  }

  async loadMore(): Promise<void> {
    const cursor = this.state.nextCursor;
    if (
      cursor === null ||
      this.state.isLoadingMore ||
      (this.state.status !== 'results' && this.state.status !== 'partial')
    ) {
      return;
    }

    const requestGeneration = this.generation;
    const requestKey = this.state.normalizedKey;
    const rawQuery = this.state.rawQuery;
    const category = this.state.category;

    const controller = new AbortController();
    this.activeLoadMoreController = controller;

    this.emit({
      ...this.state,
      isLoadingMore: true,
      error: null,
      loadMoreError: null,
    });

    try {
      const response = await this.repository.search({
        query: rawQuery,
        category,
        cursor,
        pageSize: this.pageSize,
        contentLanguage: this.contentLanguage,
        region: this.region,
        safeMode: this.safeMode,
        signal: controller.signal,
      });

      if (
        requestGeneration !== this.generation ||
        requestKey !== this.state.normalizedKey ||
        controller.signal.aborted
      ) {
        return;
      }

      if (this.activeLoadMoreController === controller) {
        this.activeLoadMoreController = null;
      }

      const mergedItems = deduplicateCatalogItems([...this.state.items, ...response.items]);
      const mergedPartial = this.state.partial || response.partial;
      const mergedFailedProviders = Array.from(
        new Set([...this.state.failedProviders, ...response.failedProviders]),
      );
      const mergedFreshness = this.state.freshness === null
        ? response.freshness
        : {
            ...response.freshness,
            stale: this.state.freshness.stale || response.freshness.stale,
            noStore: this.state.freshness.noStore || response.freshness.noStore,
          };

      this.emit({
        ...this.state,
        status: mergedPartial ? 'partial' : 'results',
        items: mergedItems,
        nextCursor: response.nextCursor,
        totalEstimate: response.totalEstimate,
        isLoadingMore: false,
        partial: mergedPartial,
        failedProviders: mergedFailedProviders,
        freshness: mergedFreshness,
        error: null,
        loadMoreError: null,
      });
    } catch (error) {
      if (
        requestGeneration !== this.generation ||
        requestKey !== this.state.normalizedKey
      ) {
        return;
      }

      if (this.activeLoadMoreController === controller) {
        this.activeLoadMoreController = null;
      }

      const appError = extractAppError(error);
      if (appError.kind === 'aborted') {
        return;
      }

      this.emit({
        ...this.state,
        isLoadingMore: false,
        error: appError,
        loadMoreError: appError,
      });
    }
  }
}

export interface UseCatalogSearchOptions {
  readonly repository: CatalogRepository;
  readonly contentLanguage: ContentLanguage;
  readonly region: string;
  readonly safeMode?: boolean | undefined;
  readonly initialCategory?: SearchCategoryFilter | undefined;
  readonly debounceMs?: number | undefined;
  readonly pageSize?: number | undefined;
}

export interface UseCatalogSearchResult extends CatalogSearchState {
  readonly setQuery: (rawQuery: string) => void;
  readonly setComposing: (isComposing: boolean) => void;
  readonly setCategory: (category: SearchCategoryFilter) => void;
  readonly submit: () => Promise<void>;
  readonly loadMore: () => Promise<void>;
  readonly retry: () => Promise<void>;
  readonly clear: () => void;
}

export function useCatalogSearch(options: UseCatalogSearchOptions): UseCatalogSearchResult {
  const {
    repository,
    contentLanguage,
    region,
    safeMode = true,
    initialCategory = 'all',
    debounceMs = DEFAULT_SEARCH_DEBOUNCE_MS,
    pageSize,
  } = options;

  const controllerRef = useRef<SearchController | null>(null);
  if (controllerRef.current === null) {
    controllerRef.current = new SearchController({
      repository,
      contentLanguage,
      region,
      safeMode,
      initialCategory,
      debounceMs,
      pageSize,
    });
  }
  const controller = controllerRef.current;

  useEffect(() => {
    controller.setRepository(repository);
  }, [controller, repository]);

  useEffect(() => {
    controller.setLocale(contentLanguage, region);
  }, [controller, contentLanguage, region]);

  useEffect(() => {
    controller.setSafeMode(safeMode);
  }, [controller, safeMode]);

  useEffect(() => {
    return () => {
      controller.dispose();
    };
  }, [controller]);

  const subscribe = useCallback(
    (onStoreChange: () => void) => controller.subscribe(() => onStoreChange()),
    [controller],
  );
  const getSnapshot = useCallback(() => controller.getState(), [controller]);

  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  const setQuery = useCallback((rawQuery: string) => controller.setQuery(rawQuery), [controller]);
  const setComposing = useCallback(
    (isComposing: boolean) => controller.setComposing(isComposing),
    [controller],
  );
  const setCategory = useCallback(
    (category: SearchCategoryFilter) => controller.setCategory(category),
    [controller],
  );
  const submit = useCallback(() => controller.submit(), [controller]);
  const loadMore = useCallback(() => controller.loadMore(), [controller]);
  const retry = useCallback(() => controller.retry(), [controller]);
  const clear = useCallback(() => controller.clear(), [controller]);

  return {
    ...state,
    setQuery,
    setComposing,
    setCategory,
    submit,
    loadMore,
    retry,
    clear,
  };
}
