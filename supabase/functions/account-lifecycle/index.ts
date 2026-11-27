import { z } from 'zod';
import {
  CORS_HEADERS,
  constantTimeEqual,
  createCorsPreflightResponse,
  createServiceMisconfiguredResponse,
  extractBearerToken,
  readEnv,
  resolveEdgeEnvironment,
  stripMountPrefixes,
} from '../_shared/env.ts';
import { SupabaseRestClient } from '../_shared/supabase-admin.ts';
import {
  expireReadyExports,
  getExportDownloadForUser,
  PostgresAccountLifecycleStore,
  processDeletionJobs,
  processExportJobs,
  type AccountLifecycleStore,
} from './worker.ts';

const ACCOUNT_LIFECYCLE_MOUNT_PREFIXES = [
  '/functions/v1/account-lifecycle',
  '/account-lifecycle',
] as const;

const processBodySchema = z.object({
  workerId: z.string().min(1).optional(),
  maxJobs: z.number().int().min(1).max(20).optional(),
  limit: z.number().int().min(1).max(200).optional(),
});

export interface AccountLifecycleHandlerOptions {
  readonly store?: AccountLifecycleStore | undefined;
  readonly serviceRoleKey?: string | undefined;
  readonly cronSecret?: string | undefined;
  readonly nowProvider?: (() => number) | undefined;
  readonly randomProvider?: (() => number) | undefined;
  readonly envReader?: ((key: string) => string | undefined) | undefined;
}

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

function isAuthorizedServerRequest(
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

async function parseOptionalBody(request: Request): Promise<z.infer<typeof processBodySchema>> {
  try {
    const text = await request.text();
    if (text.trim().length === 0) {
      return {};
    }
    const json: unknown = JSON.parse(text);
    const parsed = processBodySchema.safeParse(json);
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

export async function handleAccountLifecycleRequest(
  request: Request,
  options: AccountLifecycleHandlerOptions = {},
): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return createCorsPreflightResponse();
  }

  const envReader = options.envReader ?? readEnv;
  const edgeEnv = resolveEdgeEnvironment(envReader);
  const supabaseUrl = envReader('SUPABASE_URL');
  const serviceRoleKey = options.serviceRoleKey ?? envReader('SUPABASE_SERVICE_ROLE_KEY');
  const anonKey = envReader('SUPABASE_ANON_KEY');
  const cronSecret = options.cronSecret ?? envReader('ACCOUNT_LIFECYCLE_SECRET');

  let store = options.store;
  if (store === undefined) {
    if (supabaseUrl === undefined || serviceRoleKey === undefined) {
      if (edgeEnv === 'staging' || edgeEnv === 'production') {
        const missing: string[] = [];
        if (supabaseUrl === undefined) {
          missing.push('SUPABASE_URL');
        }
        if (serviceRoleKey === undefined) {
          missing.push('SUPABASE_SERVICE_ROLE_KEY');
        }
        return createServiceMisconfiguredResponse('account-lifecycle', missing);
      }
      return createServiceMisconfiguredResponse('account-lifecycle', [
        'SUPABASE_URL',
        'SUPABASE_SERVICE_ROLE_KEY',
      ]);
    }

    const client = new SupabaseRestClient({
      supabaseUrl,
      serviceRoleKey,
      anonKey,
    });
    store = new PostgresAccountLifecycleStore(client);
  }

  const url = new URL(request.url);
  const path = stripMountPrefixes(url.pathname, ACCOUNT_LIFECYCLE_MOUNT_PREFIXES);

  const exportDownloadMatch = /^\/v1\/account-export\/([^/]+)\/download$/.exec(path);
  if (exportDownloadMatch !== null && exportDownloadMatch[1] !== undefined) {
    if (request.method !== 'GET') {
      return jsonResponse({ error: 'METHOD_NOT_ALLOWED' }, 405);
    }
    const userJwt = extractBearerToken(request);
    if (userJwt === null) {
      return jsonResponse({ error: 'UNAUTHORIZED' }, 401);
    }
    const requestId = decodeURIComponent(exportDownloadMatch[1]).trim();
    if (requestId.length === 0) {
      return jsonResponse({ error: 'INVALID_REQUEST_ID' }, 400);
    }
    const outcome = await getExportDownloadForUser(store, {
      requestId,
      userJwt,
      nowProvider: options.nowProvider,
    });
    if (!outcome.ok) {
      return jsonResponse({ error: outcome.error }, outcome.statusCode);
    }
    return jsonResponse(outcome, 200);
  }

  if (
    path === '/v1/process-exports' ||
    path === '/v1/process-deletions' ||
    path === '/v1/expire-exports'
  ) {
    if (request.method !== 'POST') {
      return jsonResponse({ error: 'METHOD_NOT_ALLOWED' }, 405);
    }

    if (
      (edgeEnv === 'staging' || edgeEnv === 'production') &&
      serviceRoleKey === undefined &&
      cronSecret === undefined
    ) {
      return createServiceMisconfiguredResponse('account-lifecycle', [
        'SUPABASE_SERVICE_ROLE_KEY',
        'ACCOUNT_LIFECYCLE_SECRET',
      ]);
    }

    if (!isAuthorizedServerRequest(request, serviceRoleKey, cronSecret)) {
      return jsonResponse({ error: 'UNAUTHORIZED' }, 401);
    }

    const body = await parseOptionalBody(request);

    if (path === '/v1/process-exports') {
      const summary = await processExportJobs(store, {
        workerId: body.workerId,
        maxJobs: body.maxJobs,
        nowProvider: options.nowProvider,
        randomProvider: options.randomProvider,
      });
      return jsonResponse(summary, 200);
    }

    if (path === '/v1/process-deletions') {
      const summary = await processDeletionJobs(store, {
        workerId: body.workerId,
        maxJobs: body.maxJobs,
        nowProvider: options.nowProvider,
        randomProvider: options.randomProvider,
      });
      return jsonResponse(summary, 200);
    }

    const summary = await expireReadyExports(store, {
      limit: body.limit,
      nowProvider: options.nowProvider,
    });
    return jsonResponse(summary, 200);
  }

  return jsonResponse({ error: 'ROUTE_NOT_FOUND' }, 404);
}

export function createAccountLifecycleFetchHandler(
  options: AccountLifecycleHandlerOptions = {},
) {
  return (request: Request): Promise<Response> => handleAccountLifecycleRequest(request, options);
}

export default {
  fetch: createAccountLifecycleFetchHandler(),
};
