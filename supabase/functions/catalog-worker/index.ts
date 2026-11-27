import { z } from 'zod';
import {
  catalogProviderIdSchema,
  DEFAULT_PROVIDER_POLICIES,
  ProviderCircuitBreaker,
  ProviderRateLimiter,
  TmdbProvider,
  type CatalogProviderId,
  type ProviderPort,
} from '../_shared/catalog/index.ts';
import {
  constantTimeEqual,
  createServiceMisconfiguredResponse,
  extractBearerToken,
  readEnv,
  resolveEdgeEnvironment,
} from '../_shared/env.ts';
import { SupabaseRestClient } from '../_shared/supabase-admin.ts';
import { loadProviderPolicies } from '../catalog-api/postgres-repository.ts';
import { PostgresCatalogWorkerStore } from './postgres-store.ts';
import {
  catalogWorkerJobSchema,
  runCatalogWorkerJob,
  type CatalogWorkerDeps,
  type CatalogWorkerStore,
} from './worker.ts';

export interface CatalogWorkerAuthConfig {
  readonly serviceRoleKey?: string | undefined;
  readonly cronSecret?: string | undefined;
  readonly requireAuth?: boolean | undefined;
}

export interface CatalogWorkerHandlerOptions {
  readonly deps?: CatalogWorkerDeps | undefined;
  readonly auth?: CatalogWorkerAuthConfig | undefined;
  readonly envReader?: ((key: string) => string | undefined) | undefined;
}

const claimJobBodySchema = z.object({
  action: z.literal('claim').optional(),
  workerId: z.string().min(1).default('edge-worker'),
  provider: catalogProviderIdSchema.optional(),
});

const sharedRateLimiter = new ProviderRateLimiter();
const sharedCircuitBreaker = new ProviderCircuitBreaker();

const noopWorkerStore: CatalogWorkerStore = {
  async getCheckpoint() {
    return null;
  },
  async getExistingContentHashes() {
    return {};
  },
  async commitDiscoverBatchWithCheckpoint({ items }) {
    return { upsertedCount: items.length };
  },
  async commitDetailBatchWithCheckpoint({ details }) {
    return { upsertedCount: details.length };
  },
  async enqueueDeadLetter() {
    return;
  },
  async recordCheckpointFailure() {
    return;
  },
  async purgeProviderContent(provider, minPolicyVersion) {
    return {
      provider,
      minPolicyVersion,
      tombstonedMediaCount: 0,
      removedShelfCount: 0,
      removedSearchCount: 0,
      removedHighlightCount: 0,
    };
  },
};

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

function isAuthorizedWorkerRequest(
  request: Request,
  serviceRoleKey: string | undefined,
  cronSecret: string | undefined,
): boolean {
  const bearerToken = extractBearerToken(request);
  if (
    bearerToken !== null &&
    serviceRoleKey !== undefined &&
    serviceRoleKey.length > 0 &&
    constantTimeEqual(bearerToken, serviceRoleKey)
  ) {
    return true;
  }

  const headerSecret = request.headers.get('X-Mangux-Cron-Secret');
  if (
    headerSecret !== null &&
    cronSecret !== undefined &&
    cronSecret.length > 0 &&
    constantTimeEqual(headerSecret.trim(), cronSecret)
  ) {
    return true;
  }

  return false;
}

async function resolveWorkerRuntime(
  envReader: (key: string) => string | undefined,
): Promise<
  | { readonly ok: true; readonly deps: CatalogWorkerDeps; readonly store: PostgresCatalogWorkerStore | null }
  | { readonly ok: false; readonly response: Response }
> {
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
      return {
        ok: false,
        response: createServiceMisconfiguredResponse('catalog-worker', missing),
      };
    }

    const devProviders: Partial<Record<CatalogProviderId, ProviderPort>> = {};
    if (tmdbBearerToken !== undefined) {
      devProviders.tmdb = new TmdbProvider({
        bearerToken: tmdbBearerToken,
        policy: DEFAULT_PROVIDER_POLICIES.tmdb,
        rateLimiter: sharedRateLimiter,
        circuitBreaker: sharedCircuitBreaker,
        lane: 'background',
      });
    }
    return {
      ok: true,
      deps: {
        providers: devProviders,
        store: noopWorkerStore,
      },
      store: null,
    };
  }

  const client = new SupabaseRestClient({
    supabaseUrl,
    serviceRoleKey,
    anonKey,
  });
  const policies = await loadProviderPolicies(client);
  const providers: Partial<Record<CatalogProviderId, ProviderPort>> = {};
  if (tmdbBearerToken !== undefined) {
    providers.tmdb = new TmdbProvider({
      bearerToken: tmdbBearerToken,
      policy: policies.tmdb ?? DEFAULT_PROVIDER_POLICIES.tmdb,
      rateLimiter: sharedRateLimiter,
      circuitBreaker: sharedCircuitBreaker,
      lane: 'background',
    });
  }

  const store = new PostgresCatalogWorkerStore(client);
  return {
    ok: true,
    deps: {
      providers,
      store,
    },
    store,
  };
}

export function createCatalogWorkerFetchHandler(
  depsOrOptions?: CatalogWorkerDeps | CatalogWorkerHandlerOptions,
) {
  const hasExplicitDeps =
    depsOrOptions !== undefined &&
    'providers' in depsOrOptions &&
    'store' in depsOrOptions;
  const options: CatalogWorkerHandlerOptions = hasExplicitDeps
    ? { deps: depsOrOptions }
    : (depsOrOptions ?? {});

  return async (request: Request): Promise<Response> => {
    if (request.method !== 'POST') {
      return jsonResponse({ error: 'METHOD_NOT_ALLOWED' }, 405);
    }

    const envReader = options.envReader ?? readEnv;
    const edgeEnv = resolveEdgeEnvironment(envReader);
    const serviceRoleKey = options.auth?.serviceRoleKey ?? envReader('SUPABASE_SERVICE_ROLE_KEY');
    const cronSecret = options.auth?.cronSecret ?? envReader('CATALOG_WORKER_SECRET');
    const requireAuth = options.auth?.requireAuth ?? true;

    if (requireAuth) {
      if (
        (edgeEnv === 'staging' || edgeEnv === 'production') &&
        serviceRoleKey === undefined &&
        cronSecret === undefined
      ) {
        return createServiceMisconfiguredResponse('catalog-worker', [
          'SUPABASE_SERVICE_ROLE_KEY',
          'CATALOG_WORKER_SECRET',
        ]);
      }

      if (!isAuthorizedWorkerRequest(request, serviceRoleKey, cronSecret)) {
        return jsonResponse({ error: 'UNAUTHORIZED' }, 401);
      }
    }

    let rawBody: unknown;
    try {
      const text = await request.text();
      rawBody = text.trim().length === 0 ? {} : JSON.parse(text);
    } catch {
      return jsonResponse({ error: 'INVALID_JSON_BODY' }, 400);
    }

    let resolvedDeps = options.deps;
    let pgStore: PostgresCatalogWorkerStore | null = null;
    if (resolvedDeps === undefined) {
      const runtime = await resolveWorkerRuntime(envReader);
      if (!runtime.ok) {
        return runtime.response;
      }
      resolvedDeps = runtime.deps;
      pgStore = runtime.store;
    }

    const parsedJob = catalogWorkerJobSchema.safeParse(rawBody);
    if (parsedJob.success) {
      const result = await runCatalogWorkerJob(parsedJob.data, resolvedDeps);
      return jsonResponse(result, 200);
    }

    const parsedClaim = claimJobBodySchema.safeParse(rawBody);
    if (parsedClaim.success && pgStore !== null) {
      const claimed = await pgStore.claimNextJob(
        parsedClaim.data.workerId,
        parsedClaim.data.provider,
      );
      if (claimed === null) {
        return jsonResponse({ status: 'idle', claimed: false }, 200);
      }
      const result = await runCatalogWorkerJob(claimed, resolvedDeps);
      return jsonResponse(result, 200);
    }

    return jsonResponse({ error: 'INVALID_WORKER_JOB' }, 400);
  };
}

export default {
  fetch: createCatalogWorkerFetchHandler(),
};
