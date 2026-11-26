export {
  SUPPORTED_SINGLE_CHAR_TITLES,
  createSearchNormalizedKey,
  isExternalIdQuery,
  isSupportedSingleCharTitle,
  normalizeSearchQuery,
  shouldTriggerSearch,
  type SearchNormalizedKeyParams,
} from './normalize';

export {
  DEFAULT_SEARCH_DEBOUNCE_MS,
  useDebouncedValue,
  type DebouncedValueResult,
} from './use-debounced-value';

export {
  SearchController,
  useCatalogSearch,
  type CatalogSearchState,
  type SearchCategoryFilter,
  type SearchControllerOptions,
  type SearchStatus,
  type UseCatalogSearchOptions,
  type UseCatalogSearchResult,
} from './use-catalog-search';

export {
  SearchScreen,
  type SearchScreenProps,
} from './search-screen';
