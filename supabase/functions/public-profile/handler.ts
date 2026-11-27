import { z } from 'zod';
import {
  CORS_HEADERS,
  createCorsPreflightResponse,
  createServiceMisconfiguredResponse,
  extractBearerToken,
  stripMountPrefixes,
} from '../_shared/env.ts';
import {
  renderAnonymousNotFoundHtml,
  renderDeleteAccountHtml,
  renderPublicProfileHtml,
  type PublicProfileLocale,
  type SanitizedPublicProfile,
} from './html.ts';
import {
  buildAndroidAssetLinks,
  buildAppleAppSiteAssociation,
  DEFAULT_APP_LINK_CONFIG,
  type AppLinkConfig,
} from './well-known.ts';

const HANDLE_REGEX = /^[a-z0-9][a-z0-9_-]{1,30}[a-z0-9]$/;
const PUBLIC_PROFILE_MOUNT_PREFIXES = [
  '/functions/v1/public-profile',
  '/public-profile',
] as const;

const httpsUrlSchema = z
  .string()
  .url()
  .refine((value) => value.startsWith('https://'), 'HTTPS_REQUIRED');

const rawShowcaseItemSchema = z.object({
  mediaId: z.string().min(1),
  title: z.string().min(1),
  kind: z.enum(['movie', 'series', 'anime', 'manga', 'manhwa', 'manhua']),
  posterUrl: httpsUrlSchema.nullable().optional(),
  position: z.number().int().min(0).max(5),
  isManual: z.boolean().optional(),
  isTombstoned: z.boolean().optional(),
});

const rawStatsSchema = z.object({
  totalWatchMinutes: z.number().nonnegative(),
  estimatedWatchMinutes: z.number().nonnegative(),
  watchRuntimeCoverageRatio: z.number().min(0).max(1),
  completedMovies: z.number().int().nonnegative(),
  completedEpisodes: z.number().int().nonnegative(),
  chaptersRead: z.number().nonnegative(),
  volumesRead: z.number().int().nonnegative(),
  countsByKind: z.record(z.string(), z.number().int().nonnegative()),
  averageScoreOutOfTen: z.number().min(0).max(10).nullable(),
});

const rawPinnedTierBoardSchema = z.object({
  shareId: z.string().uuid(),
  kind: z.enum(['list', 'template']),
  title: z.string().min(1).max(80),
  version: z.number().int().min(1),
  position: z.number().int().min(0),
});

const rawPublicProfileSchema = z.object({
  handle: z.string().min(3).max(32),
  displayName: z.string().min(1).max(64),
  bio: z.string().max(280).nullable().optional(),
  avatarUrl: httpsUrlSchema.nullable().optional(),
  visibility: z.enum(['private', 'public']).optional(),
  isDeleted: z.boolean().optional(),
  showStats: z.boolean(),
  showShowcase: z.boolean(),
  showcaseItems: z.array(rawShowcaseItemSchema).optional(),
  pinnedTierBoards: z.array(rawPinnedTierBoardSchema).optional(),
  stats: rawStatsSchema.nullable().optional(),
  attributions: z.array(z.string().min(1)).optional(),
  updatedAt: z.string().min(1),
});

const deletionRequestBodySchema = z.object({
  confirmation: z.string().optional(),
});

export interface PublicProfileLookupPort {
  findByHandle(
    normalizedHandle: string,
    locale?: PublicProfileLocale,
  ): Promise<unknown | null>;
}

export type AccountDeletionRequestPortResult =
  | {
      readonly ok: true;
      readonly data: {
        readonly requestId: string;
        readonly status: string;
        readonly profileClosed: boolean;
        readonly requestedAt: string;
        readonly statusToken: string | null;
        readonly statusExpiresAt: string | null;
        readonly reused: boolean;
      };
    }
  | {
      readonly ok: false;
      readonly kind: 'unauthorized' | 'validation' | 'conflict' | 'internal';
      readonly message: string;
    };

export type AccountDeletionStatusPortResult =
  | {
      readonly ok: true;
      readonly data: {
        readonly found: boolean;
        readonly status: string | null;
        readonly requestedAt: string | null;
        readonly completedAt: string | null;
        readonly expiresAt: string | null;
      };
    }
  | {
      readonly ok: false;
      readonly message: string;
    };

export interface AccountDeletionPort {
  requestDeletion(
    userJwt: string,
    confirmation: string,
  ): Promise<AccountDeletionRequestPortResult>;
  getDeletionStatus(statusToken: string): Promise<AccountDeletionStatusPortResult>;
}

export interface PublicProfileDeps {
  readonly lookup: PublicProfileLookupPort;
  readonly accountDeletion?: AccountDeletionPort | undefined;
  readonly appLinkConfig?: AppLinkConfig | undefined;
}

const ANONYMOUS_NOT_FOUND_JSON = JSON.stringify({
  error: 'PROFILE_NOT_AVAILABLE',
});

function resolveLocale(request: Request, url: URL): PublicProfileLocale {
  const queryLang = url.searchParams.get('lang')?.toLowerCase();
  if (queryLang === 'tr' || queryLang === 'en') {
    return queryLang;
  }
  const acceptLanguage = request.headers.get('Accept-Language')?.toLowerCase() ?? '';
  if (acceptLanguage.startsWith('tr') || acceptLanguage.includes(',tr')) {
    return 'tr';
  }
  return 'en';
}

function acceptsHtml(request: Request): boolean {
  const accept = request.headers.get('Accept')?.toLowerCase() ?? '';
  return accept.includes('text/html');
}

function securityHeaders(contentType: string): Record<string, string> {
  return {
    ...CORS_HEADERS,
    'Content-Type': contentType,
    'Cache-Control': 'no-store',
    'X-Robots-Tag': 'noindex, nofollow',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  };
}

export function sanitizePublicProfile(raw: unknown): SanitizedPublicProfile | null {
  const parsed = rawPublicProfileSchema.safeParse(raw);
  if (!parsed.success) {
    return null;
  }
  const data = parsed.data;
  if (data.visibility === 'private' || data.isDeleted === true) {
    return null;
  }

  const normalizedHandle = data.handle.trim().toLowerCase();
  if (!HANDLE_REGEX.test(normalizedHandle)) {
    return null;
  }

  const filteredShowcase = data.showShowcase
    ? (data.showcaseItems ?? [])
        .filter((item) => item.isManual !== true && item.isTombstoned !== true)
        .sort((a, b) => a.position - b.position)
        .slice(0, 6)
        .map((item) => ({
          mediaId: item.mediaId,
          title: item.title,
          kind: item.kind,
          posterUrl: item.posterUrl ?? null,
          position: item.position,
        }))
    : [];

  const pinnedTierBoards = (data.pinnedTierBoards ?? [])
    .slice()
    .sort((a, b) => a.position - b.position)
    .slice(0, 3)
    .map((pin) => ({
      shareId: pin.shareId,
      kind: pin.kind,
      title: pin.title,
      version: pin.version,
      position: pin.position,
    }));

  return {
    handle: normalizedHandle,
    displayName: data.displayName.trim(),
    bio: data.bio ?? null,
    avatarUrl: data.avatarUrl ?? null,
    showStats: data.showStats,
    showShowcase: data.showShowcase,
    showcaseItems: filteredShowcase,
    ...(data.pinnedTierBoards !== undefined ? { pinnedTierBoards } : {}),
    stats: data.showStats ? (data.stats ?? null) : null,
    attributions: data.attributions ?? [],
    updatedAt: data.updatedAt,
  };
}

function anonymousNotFoundResponse(isHtml: boolean, locale: PublicProfileLocale): Response {
  if (isHtml) {
    return new Response(renderAnonymousNotFoundHtml(locale), {
      status: 404,
      headers: securityHeaders('text/html; charset=utf-8'),
    });
  }
  return new Response(ANONYMOUS_NOT_FOUND_JSON, {
    status: 404,
    headers: securityHeaders('application/json; charset=utf-8'),
  });
}

export async function handlePublicProfileRequest(
  request: Request,
  deps: PublicProfileDeps,
): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return createCorsPreflightResponse();
  }

  const url = new URL(request.url);
  const path = stripMountPrefixes(url.pathname, PUBLIC_PROFILE_MOUNT_PREFIXES);
  const appLinkConfig = deps.appLinkConfig ?? DEFAULT_APP_LINK_CONFIG;
  const locale = resolveLocale(request, url);

  if (request.method === 'POST' && path === '/v1/account-deletion') {
    const userJwt = extractBearerToken(request);
    if (userJwt === null) {
      return new Response(
        JSON.stringify({
          code: 'unauthorized',
          error: { kind: 'unauthorized', message: 'UNAUTHORIZED' },
        }),
        {
          status: 401,
          headers: securityHeaders('application/json; charset=utf-8'),
        },
      );
    }

    let rawBody: unknown;
    try {
      const text = await request.text();
      rawBody = text.trim().length === 0 ? {} : JSON.parse(text);
    } catch {
      return new Response(
        JSON.stringify({
          code: 'invalid_json',
          error: { kind: 'validation', message: 'INVALID_JSON_BODY' },
        }),
        {
          status: 400,
          headers: securityHeaders('application/json; charset=utf-8'),
        },
      );
    }

    const bodyParsed = deletionRequestBodySchema.safeParse(rawBody);
    const confirmation = bodyParsed.success ? (bodyParsed.data.confirmation ?? '') : '';
    if (confirmation.trim() !== 'DELETE') {
      return new Response(
        JSON.stringify({
          code: 'invalid_confirmation',
          field: 'confirmation',
          error: {
            kind: 'validation',
            field: 'confirmation',
            message: 'INVALID_DELETION_CONFIRMATION',
          },
        }),
        {
          status: 400,
          headers: securityHeaders('application/json; charset=utf-8'),
        },
      );
    }

    if (deps.accountDeletion === undefined) {
      return createServiceMisconfiguredResponse('public-profile', [
        'SUPABASE_URL',
        'SUPABASE_SERVICE_ROLE_KEY',
      ]);
    }

    const result = await deps.accountDeletion.requestDeletion(userJwt, confirmation.trim());
    if (!result.ok) {
      const status =
        result.kind === 'unauthorized'
          ? 401
          : result.kind === 'validation'
            ? 400
            : result.kind === 'conflict'
              ? 409
              : 500;
      return new Response(
        JSON.stringify({
          code: result.kind,
          error: { kind: result.kind, message: result.message },
        }),
        {
          status,
          headers: securityHeaders('application/json; charset=utf-8'),
        },
      );
    }

    return new Response(JSON.stringify(result.data), {
      status: 200,
      headers: securityHeaders('application/json; charset=utf-8'),
    });
  }

  if (request.method !== 'GET') {
    return new Response(JSON.stringify({ error: 'METHOD_NOT_ALLOWED' }), {
      status: 405,
      headers: securityHeaders('application/json; charset=utf-8'),
    });
  }

  if (path === '/delete-account') {
    return new Response(renderDeleteAccountHtml(locale), {
      status: 200,
      headers: securityHeaders('text/html; charset=utf-8'),
    });
  }

  if (path === '/v1/account-deletion/status') {
    const token = url.searchParams.get('token')?.trim() ?? '';
    if (token.length === 0) {
      return new Response(
        JSON.stringify({
          code: 'missing_status_token',
          field: 'token',
          error: { kind: 'validation', field: 'token', message: 'MISSING_STATUS_TOKEN' },
        }),
        {
          status: 400,
          headers: securityHeaders('application/json; charset=utf-8'),
        },
      );
    }

    if (deps.accountDeletion === undefined) {
      return createServiceMisconfiguredResponse('public-profile', [
        'SUPABASE_URL',
        'SUPABASE_SERVICE_ROLE_KEY',
      ]);
    }

    const result = await deps.accountDeletion.getDeletionStatus(token);
    if (!result.ok) {
      return new Response(
        JSON.stringify({
          code: 'status_lookup_failed',
          error: { kind: 'network', message: result.message },
        }),
        {
          status: 500,
          headers: securityHeaders('application/json; charset=utf-8'),
        },
      );
    }

    return new Response(JSON.stringify(result.data), {
      status: 200,
      headers: securityHeaders('application/json; charset=utf-8'),
    });
  }

  if (path === '/.well-known/apple-app-site-association') {
    return new Response(JSON.stringify(buildAppleAppSiteAssociation(appLinkConfig)), {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  if (path === '/.well-known/assetlinks.json') {
    return new Response(JSON.stringify(buildAndroidAssetLinks(appLinkConfig)), {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  const webMatch = /^\/u\/([^/]+)$/.exec(path);
  const apiMatch = /^\/v1\/public-profile\/([^/]+)$/.exec(path);
  const matchedHandle = webMatch?.[1] ?? apiMatch?.[1];
  const isWebRoute = webMatch !== null;

  if (matchedHandle === undefined) {
    return new Response(JSON.stringify({ error: 'ROUTE_NOT_FOUND' }), {
      status: 404,
      headers: securityHeaders('application/json; charset=utf-8'),
    });
  }

  const preferHtml = isWebRoute && acceptsHtml(request);
  const normalizedHandle = decodeURIComponent(matchedHandle).trim().toLowerCase();

  if (!HANDLE_REGEX.test(normalizedHandle)) {
    return anonymousNotFoundResponse(preferHtml, locale);
  }

  const rawProfile = await deps.lookup.findByHandle(normalizedHandle, locale);
  if (rawProfile === null) {
    return anonymousNotFoundResponse(preferHtml, locale);
  }

  const sanitized = sanitizePublicProfile(rawProfile);
  if (sanitized === null) {
    return anonymousNotFoundResponse(preferHtml, locale);
  }

  if (preferHtml) {
    return new Response(renderPublicProfileHtml(sanitized, locale), {
      status: 200,
      headers: securityHeaders('text/html; charset=utf-8'),
    });
  }

  return new Response(JSON.stringify(sanitized), {
    status: 200,
    headers: securityHeaders('application/json; charset=utf-8'),
  });
}
