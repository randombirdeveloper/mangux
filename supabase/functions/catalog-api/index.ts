import {
  CatalogCacheStore,
  DEFAULT_PROVIDER_POLICIES,
  ProviderCircuitBreaker,
  ProviderRateLimiter,
  SingleFlightGroup,
  TmdbProvider,
  type CatalogProviderId,
  type ProviderPolicy,
  type ProviderPort,
} from '../_shared/catalog/index.ts';
import {
  createServiceMisconfiguredResponse,
  readEnv,
  resolveEdgeEnvironment,
} from '../_shared/env.ts';
import { SupabaseRestClient } from '../_shared/supabase-admin.ts';
import {
  handleCatalogRequest,
  type CatalogApiDeps,
  type CatalogIndexRepository,
} from './handler.ts';
import {
  loadProviderPolicies,
  PostgresCatalogIndexRepository,
} from './postgres-repository.ts';

const POLICY_CACHE_TTL_MS = 60_000;

const emptyRepository: CatalogIndexRepository = {
  async getHomeShelves() {
    return {
      featured: [],
      shelves: [],
      failedShelfIds: [],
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

const sharedCache = new CatalogCacheStore<unknown>();
const sharedSingleFlight = new SingleFlightGroup<Response>();
const sharedRateLimiter = new ProviderRateLimiter();
const sharedCircuitBreaker = new ProviderCircuitBreaker();

let cachedPolicies: Readonly<Partial<Record<CatalogProviderId, ProviderPolicy>>> =
  DEFAULT_PROVIDER_POLICIES;
let policiesLoadedAtMs = 0;

async function resolveRuntimeDeps(
  envReader: (key: string) => string | undefined = readEnv,
): Promise<CatalogApiDeps | Response> {
  const edgeEnv = resolveEdgeEnvironment(envReader);
  const supabaseUrl = envReader('SUPABASE_URL');
  const serviceRoleKey = envReader('SUPABASE_SERVICE_ROLE_KEY');
  const anonKey = envReader('SUPABASE_ANON_KEY');
  const tmdbBearerToken = envReader('TMDB_BEARER_TOKEN');

  if (supabaseUrl === undefined || serviceRoleKey === undefined) {
    if (edgeEnv === 'staging' || edgeEnv === 'production') {
      const missing: string[] = [];
      if (supabaseUrl === undefined) {
        missing.push('SUPABASE_URL');
      }
      if (serviceRoleKey === undefined) {
        missing.push('SUPABASE_SERVICE_ROLE_KEY');
      }
      return createServiceMisconfiguredResponse('catalog-api', missing);
    }

    const devLiveProviders: ProviderPort[] = [];
    if (tmdbBearerToken !== undefined) {
      devLiveProviders.push(
        new TmdbProvider({
          bearerToken: tmdbBearerToken,
          policy: DEFAULT_PROVIDER_POLICIES.tmdb,
          rateLimiter: sharedRateLimiter,
          circuitBreaker: sharedCircuitBreaker,
          lane: 'live',
        }),
      );
    }

    return {
      indexRepository: emptyRepository,
      liveProviders: devLiveProviders,
      policies: DEFAULT_PROVIDER_POLICIES,
      cache: sharedCache,
      singleFlight: sharedSingleFlight,
    };
  }

  const client = new SupabaseRestClient({
    supabaseUrl,
    serviceRoleKey,
    anonKey,
  });

  const nowMs = Date.now();
  if (nowMs - policiesLoadedAtMs >= POLICY_CACHE_TTL_MS) {
    const previousPolicies = cachedPolicies;
    const loadedPolicies = await loadProviderPolicies(client);
    for (const [providerKey, nextPolicy] of Object.entries(loadedPolicies)) {
      const providerParsed = (
        ['prototype', 'tmdb', 'anilist', 'kitsu', 'mal', 'mangaupdates'] as const
      ).find((id) => id === providerKey);
      if (providerParsed === undefined || nextPolicy === undefined) {
        continue;
      }
      const prevPolicy = previousPolicies[providerParsed];
      if (
        prevPolicy !== undefined &&
        (prevPolicy.policyVersion !== nextPolicy.policyVersion ||
          prevPolicy.killSwitch !== nextPolicy.killSwitch ||
          prevPolicy.noStore !== nextPolicy.noStore)
      ) {
        sharedCache.invalidateProvider(providerParsed);
      }
    }
    cachedPolicies = loadedPolicies;
    policiesLoadedAtMs = nowMs;
  }

  const liveProviders: ProviderPort[] = [];
  if (tmdbBearerToken !== undefined) {
    const tmdbPolicy = cachedPolicies.tmdb ?? DEFAULT_PROVIDER_POLICIES.tmdb;
    liveProviders.push(
      new TmdbProvider({
        bearerToken: tmdbBearerToken,
        policy: tmdbPolicy,
        rateLimiter: sharedRateLimiter,
        circuitBreaker: sharedCircuitBreaker,
        lane: 'live',
      }),
    );
  }

  return {
    indexRepository: new PostgresCatalogIndexRepository(client),
    liveProviders,
    policies: cachedPolicies,
    cache: sharedCache,
    singleFlight: sharedSingleFlight,
  };
}

export function createCatalogApiFetchHandler(
  deps?: CatalogApiDeps,
  envReader: (key: string) => string | undefined = readEnv,
) {
  return async (request: Request): Promise<Response> => {
    if (deps !== undefined) {
      return handleCatalogRequest(request, deps);
    }
    const resolved = await resolveRuntimeDeps(envReader);
    if (resolved instanceof Response) {
      return resolved;
    }
    return handleCatalogRequest(request, resolved);
  };
}

export default {
  fetch: createCatalogApiFetchHandler(),
};
