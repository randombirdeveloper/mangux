import {
  CatalogCacheStore,
  DEFAULT_PROVIDER_POLICIES,
  SingleFlightGroup,
} from '../_shared/catalog/index';
import {
  handleCatalogRequest,
  type CatalogApiDeps,
  type CatalogIndexRepository,
} from './handler';

const emptyRepository: CatalogIndexRepository = {
  async getHomeShelves() {
    return {
      featured: [],
      shelves: [],
      snapshotVersion: 'v0',
      partial: false,
    };
  },
  async discover() {
    return {
      items: [],
      totalCount: 0,
      snapshotVersion: 'v0',
    };
  },
  async search() {
    return {
      items: [],
      totalCount: 0,
      snapshotVersion: 'v0',
    };
  },
  async getMediaById() {
    return null;
  },
};

const sharedDeps: CatalogApiDeps = {
  indexRepository: emptyRepository,
  policies: DEFAULT_PROVIDER_POLICIES,
  cache: new CatalogCacheStore<unknown>(),
  singleFlight: new SingleFlightGroup<Response>(),
};

export function createCatalogApiFetchHandler(deps: CatalogApiDeps = sharedDeps) {
  return (request: Request): Promise<Response> => handleCatalogRequest(request, deps);
}

export default {
  fetch: createCatalogApiFetchHandler(sharedDeps),
};
