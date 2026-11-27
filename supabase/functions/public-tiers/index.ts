import {
  createServiceMisconfiguredResponse,
  readEnv,
  resolveEdgeEnvironment,
} from '../_shared/env.ts';
import { SupabaseRestClient } from '../_shared/supabase-admin.ts';
import {
  handlePublicTiersRequest,
  InMemoryPublicTierRateLimiter,
  type PublicTierLookupPort,
  type PublicTiersDeps,
} from './handler.ts';
import { SupabasePublicTierLookup } from './supabase-lookup.ts';

const emptyLookup: PublicTierLookupPort = {
  async findByShareId() {
    return null;
  },
  async reportByShareId() {
    return { ok: true, found: false };
  },
  async blockAuthorByShareId() {
    return { ok: false, kind: 'notFound', message: 'NOT_FOUND' };
  },
};

const defaultRateLimiter = new InMemoryPublicTierRateLimiter();

function isSharingEnabled(envReader: (key: string) => string | undefined): boolean {
  const raw = envReader('TIER_PUBLIC_SHARING_ENABLED');
  if (raw === undefined) {
    return true;
  }
  const normalized = raw.trim().toLowerCase();
  return normalized !== 'false' && normalized !== '0';
}

function resolveRuntimeDeps(
  envReader: (key: string) => string | undefined,
): PublicTiersDeps | Response {
  const sharingEnabled = isSharingEnabled(envReader);
  const edgeEnv = resolveEdgeEnvironment(envReader);
  const supabaseUrl = envReader('SUPABASE_URL');
  const serviceRoleKey = envReader('SUPABASE_SERVICE_ROLE_KEY');
  const anonKey = envReader('SUPABASE_ANON_KEY');

  if (!sharingEnabled) {
    return {
      lookup: emptyLookup,
      rateLimiter: defaultRateLimiter,
      sharingEnabled: false,
    };
  }

  if (supabaseUrl === undefined || serviceRoleKey === undefined) {
    if (edgeEnv === 'staging' || edgeEnv === 'production') {
      const missing: string[] = [];
      if (supabaseUrl === undefined) {
        missing.push('SUPABASE_URL');
      }
      if (serviceRoleKey === undefined) {
        missing.push('SUPABASE_SERVICE_ROLE_KEY');
      }
      return createServiceMisconfiguredResponse('public-tiers', missing);
    }

    return {
      lookup: emptyLookup,
      rateLimiter: defaultRateLimiter,
      sharingEnabled: true,
    };
  }

  const client = new SupabaseRestClient({
    supabaseUrl,
    serviceRoleKey,
    anonKey,
  });

  return {
    lookup: new SupabasePublicTierLookup(client),
    rateLimiter: defaultRateLimiter,
    sharingEnabled: true,
  };
}

export function createPublicTiersFetchHandler(
  deps?: PublicTiersDeps,
  envReader: (key: string) => string | undefined = readEnv,
) {
  return (request: Request): Promise<Response> => {
    if (deps !== undefined) {
      return handlePublicTiersRequest(request, deps);
    }
    const resolved = resolveRuntimeDeps(envReader);
    if (resolved instanceof Response) {
      return Promise.resolve(resolved);
    }
    return handlePublicTiersRequest(request, resolved);
  };
}

export default {
  fetch: createPublicTiersFetchHandler(),
};
