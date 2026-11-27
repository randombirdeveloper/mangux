import { z } from 'zod';
import {
  CORS_HEADERS,
  createCorsPreflightResponse,
  createServiceMisconfiguredResponse,
  extractBearerToken,
  stripMountPrefixes,
} from '../_shared/env.ts';
import {
  renderAnonymousTierNotFoundHtml,
  renderPublicTierHtml,
  type PublicTierLocale,
  type SanitizedPublicTierBoard,
} from './html.ts';

const PUBLIC_TIERS_MOUNT_PREFIXES = [
  '/functions/v1/public-tiers',
  '/public-tiers',
] as const;

const ALLOWED_POSTER_HOSTS = new Set<string>([
  'image.tmdb.org',
  'media.kitsu.io',
  'media.kitsu.app',
  's4.anilist.co',
  'cdn.myanimelist.net',
  'cdn.mangaupdates.com',
  'cdn.mangux.app',
  'mangux.app',
]);

const uuidSchema = z.string().uuid();

const tierColorKeySchema = z.enum([
  'crimson',
  'coral',
  'amber',
  'emerald',
  'sky',
  'indigo',
  'violet',
  'slate',
]);

const mediaKindSchema = z.enum([
  'movie',
  'series',
  'anime',
  'manga',
  'manhwa',
  'manhua',
]);

const rawTierRowSchema = z.object({
  position: z.number().int().min(0).max(19),
  label: z.string().min(1).max(24),
  colorKey: tierColorKeySchema,
});

const rawListCardSchema = z.object({
  mediaId: z.string().min(1),
  title: z.string().min(1),
  kind: mediaKindSchema,
  posterUrl: z.string().nullable().optional(),
  tierPosition: z.number().int().min(0).max(19),
  position: z.number().int().min(0).max(149),
});

const rawPoolItemSchema = z.object({
  mediaId: z.string().min(1),
  title: z.string().min(1),
  kind: mediaKindSchema,
  posterUrl: z.string().nullable().optional(),
  position: z.number().int().min(0).max(149),
});

const rawPublicTierListSchema = z.object({
  shareId: z.string().uuid(),
  kind: z.literal('list'),
  version: z.number().int().min(1),
  title: z.string().min(1).max(80),
  description: z.string().max(500).default(''),
  tiers: z.array(rawTierRowSchema).min(1).max(20),
  items: z.array(rawListCardSchema).max(150).default([]),
  attributions: z.array(z.string().min(1)).default([]),
  publishedAt: z.string().min(1),
  allCardsFiltered: z.boolean().optional(),
});

const rawPublicTierTemplateSchema = z.object({
  shareId: z.string().uuid(),
  kind: z.literal('template'),
  version: z.number().int().min(1),
  copyVersion: z.string().min(1),
  title: z.string().min(1).max(80),
  description: z.string().max(500).default(''),
  tiers: z.array(rawTierRowSchema).min(1).max(20),
  poolItems: z.array(rawPoolItemSchema).max(150).default([]),
  attributions: z.array(z.string().min(1)).default([]),
  publishedAt: z.string().min(1),
  allCardsFiltered: z.boolean().optional(),
});

const reportRequestBodySchema = z.object({
  shareId: z.string().uuid(),
  reasonCode: z.enum([
    'spam',
    'harassment',
    'hate',
    'nsfw',
    'impersonation',
    'copyright',
    'other',
  ]),
  operationId: z.string().uuid(),
});

const blockRequestBodySchema = z.object({
  shareId: z.string().uuid(),
});

export type PublicTierRateLimitAction = 'read' | 'report' | 'block';

export interface PublicTierRateLimitDecision {
  readonly allowed: boolean;
  readonly retryAfterSeconds?: number | undefined;
}

export interface PublicTierRateLimiterPort {
  consume(
    action: PublicTierRateLimitAction,
    key: string,
  ): Promise<PublicTierRateLimitDecision> | PublicTierRateLimitDecision;
}

export type PublicTierReportPortResult =
  | {
      readonly ok: true;
      readonly found: boolean;
      readonly reportId?: string | undefined;
      readonly status?: string | undefined;
      readonly idempotentReplay?: boolean | undefined;
    }
  | {
      readonly ok: false;
      readonly kind: 'validation' | 'internal';
      readonly message: string;
    };

export type PublicTierBlockPortResult =
  | {
      readonly ok: true;
      readonly blocked: true;
    }
  | {
      readonly ok: false;
      readonly kind: 'unauthorized' | 'notFound' | 'validation' | 'internal';
      readonly message: string;
    };

export interface PublicTierLookupPort {
  findByShareId(params: {
    readonly shareId: string;
    readonly expectedKind: 'list' | 'template';
    readonly locale: PublicTierLocale;
    readonly viewerJwt?: string | undefined;
  }): Promise<unknown | null>;
  reportByShareId(params: {
    readonly shareId: string;
    readonly reporterKey: string;
    readonly reasonCode: string;
    readonly operationId: string;
  }): Promise<PublicTierReportPortResult>;
  blockAuthorByShareId(params: {
    readonly shareId: string;
    readonly userJwt: string;
  }): Promise<PublicTierBlockPortResult>;
}

export interface PublicTiersDeps {
  readonly lookup: PublicTierLookupPort;
  readonly rateLimiter?: PublicTierRateLimiterPort | undefined;
  readonly sharingEnabled?: boolean | undefined;
}

const ANONYMOUS_NOT_FOUND_JSON = JSON.stringify({
  error: 'TIER_NOT_AVAILABLE',
});

const HTML_CSP =
  "default-src 'none'; img-src https:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

function securityHeaders(contentType: string, includeCsp: boolean = false): Record<string, string> {
  return {
    ...CORS_HEADERS,
    'Content-Type': contentType,
    'Cache-Control': 'no-store',
    'X-Robots-Tag': 'noindex, nofollow',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    ...(includeCsp ? { 'Content-Security-Policy': HTML_CSP } : {}),
  };
}

function resolveLocale(request: Request, url: URL): PublicTierLocale {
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

export function sanitizePosterUrl(
  rawUrl: string | null | undefined,
  allowedHosts: ReadonlySet<string> = ALLOWED_POSTER_HOSTS,
): string | null {
  if (rawUrl === null || rawUrl === undefined) {
    return null;
  }
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || parsed.username.length > 0 || parsed.password.length > 0) {
      return null;
    }
    const hostname = parsed.hostname.toLowerCase();
    if (!allowedHosts.has(hostname)) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function sanitizePublicTierBoard(
  raw: unknown,
  expectedKind: 'list' | 'template',
): SanitizedPublicTierBoard | null {
  if (expectedKind === 'list') {
    const parsed = rawPublicTierListSchema.safeParse(raw);
    if (!parsed.success) {
      return null;
    }
    const data = parsed.data;
    const tiers = data.tiers
      .slice()
      .sort((a, b) => a.position - b.position)
      .map((tier, index) => ({
        position: index,
        label: tier.label,
        colorKey: tier.colorKey,
      }));
    const validPositions = new Set(tiers.map((tier) => tier.position));
    const items = data.items
      .filter((item) => validPositions.has(item.tierPosition))
      .map((item) => ({
        mediaId: item.mediaId,
        title: item.title,
        kind: item.kind,
        posterUrl: sanitizePosterUrl(item.posterUrl),
        tierPosition: item.tierPosition,
        position: item.position,
      }));
    return {
      schemaVersion: 1,
      shareId: data.shareId,
      kind: 'list',
      version: data.version,
      title: data.title,
      description: data.description,
      tiers,
      items,
      attributions: data.attributions,
      publishedAt: data.publishedAt,
      allCardsFiltered: data.allCardsFiltered === true || items.length === 0,
    };
  }

  const parsed = rawPublicTierTemplateSchema.safeParse(raw);
  if (!parsed.success) {
    return null;
  }
  const data = parsed.data;
  const tiers = data.tiers
    .slice()
    .sort((a, b) => a.position - b.position)
    .map((tier, index) => ({
      position: index,
      label: tier.label,
      colorKey: tier.colorKey,
    }));
  const poolItems = data.poolItems
    .slice()
    .sort((a, b) => a.position - b.position)
    .map((item, index) => ({
      mediaId: item.mediaId,
      title: item.title,
      kind: item.kind,
      posterUrl: sanitizePosterUrl(item.posterUrl),
      position: index,
    }));
  return {
    schemaVersion: 1,
    shareId: data.shareId,
    kind: 'template',
    version: data.version,
    copyVersion: data.copyVersion,
    title: data.title,
    description: data.description,
    tiers,
    poolItems,
    attributions: data.attributions,
    publishedAt: data.publishedAt,
    allCardsFiltered: data.allCardsFiltered === true,
  };
}

function anonymousNotFoundResponse(isHtml: boolean, locale: PublicTierLocale): Response {
  if (isHtml) {
    return new Response(renderAnonymousTierNotFoundHtml(locale), {
      status: 404,
      headers: securityHeaders('text/html; charset=utf-8', true),
    });
  }
  return new Response(ANONYMOUS_NOT_FOUND_JSON, {
    status: 404,
    headers: securityHeaders('application/json; charset=utf-8'),
  });
}

function rateLimitedResponse(retryAfterSeconds: number | undefined): Response {
  const retry = Math.max(1, Math.ceil(retryAfterSeconds ?? 60));
  return new Response(JSON.stringify({ error: 'RATE_LIMITED', retryAfterSeconds: retry }), {
    status: 429,
    headers: {
      ...securityHeaders('application/json; charset=utf-8'),
      'Retry-After': String(retry),
    },
  });
}

function extractClientNetworkKey(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  const firstIp = forwarded?.split(',')[0]?.trim();
  const realIp = request.headers.get('x-real-ip')?.trim();
  const cfIp = request.headers.get('cf-connecting-ip')?.trim();
  return firstIp && firstIp.length > 0
    ? firstIp
    : realIp && realIp.length > 0
      ? realIp
      : cfIp && cfIp.length > 0
        ? cfIp
        : 'unknown-client';
}

async function hashReporterKey(rawKey: string): Promise<string> {
  const encoded = new TextEncoder().encode(rawKey);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

export class InMemoryPublicTierRateLimiter implements PublicTierRateLimiterPort {
  private readonly windows = new Map<string, { windowStartMs: number; count: number }>();
  private readonly limits: Readonly<Record<PublicTierRateLimitAction, number>>;
  private readonly windowMs: number;

  constructor(
    limits: Readonly<Record<PublicTierRateLimitAction, number>> = {
      read: 60,
      report: 10,
      block: 20,
    },
    windowMs: number = 60_000,
  ) {
    this.limits = limits;
    this.windowMs = windowMs;
  }

  public consume(
    action: PublicTierRateLimitAction,
    key: string,
  ): PublicTierRateLimitDecision {
    const now = Date.now();
    const mapKey = `${action}:${key}`;
    const limit = this.limits[action];
    const existing = this.windows.get(mapKey);
    if (existing === undefined || now - existing.windowStartMs >= this.windowMs) {
      this.windows.set(mapKey, { windowStartMs: now, count: 1 });
      return { allowed: true };
    }
    if (existing.count >= limit) {
      const remainingMs = Math.max(1000, this.windowMs - (now - existing.windowStartMs));
      return {
        allowed: false,
        retryAfterSeconds: Math.ceil(remainingMs / 1000),
      };
    }
    existing.count += 1;
    return { allowed: true };
  }
}

export async function handlePublicTiersRequest(
  request: Request,
  deps: PublicTiersDeps,
): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return createCorsPreflightResponse();
  }

  const url = new URL(request.url);
  const path = stripMountPrefixes(url.pathname, PUBLIC_TIERS_MOUNT_PREFIXES);
  const locale = resolveLocale(request, url);
  const sharingEnabled = deps.sharingEnabled !== false;

  if (request.method === 'POST' && path === '/v1/public-tier-reports') {
    if (!sharingEnabled) {
      return anonymousNotFoundResponse(false, locale);
    }
    const clientKey = extractClientNetworkKey(request);
    if (deps.rateLimiter !== undefined) {
      const decision = await deps.rateLimiter.consume('report', clientKey);
      if (!decision.allowed) {
        return rateLimitedResponse(decision.retryAfterSeconds);
      }
    }

    let rawBody: unknown;
    try {
      const text = await request.text();
      rawBody = text.trim().length === 0 ? {} : JSON.parse(text);
    } catch {
      return new Response(JSON.stringify({ error: 'INVALID_JSON_BODY' }), {
        status: 400,
        headers: securityHeaders('application/json; charset=utf-8'),
      });
    }

    const bodyParsed = reportRequestBodySchema.safeParse(rawBody);
    if (!bodyParsed.success) {
      return new Response(JSON.stringify({ error: 'INVALID_INPUT' }), {
        status: 400,
        headers: securityHeaders('application/json; charset=utf-8'),
      });
    }

    const userJwt = extractBearerToken(request);
    const reporterKey = await hashReporterKey(
      userJwt !== null ? `jwt:${userJwt}` : `ip:${clientKey}`,
    );

    const result = await deps.lookup.reportByShareId({
      shareId: bodyParsed.data.shareId,
      reporterKey,
      reasonCode: bodyParsed.data.reasonCode,
      operationId: bodyParsed.data.operationId,
    });

    if (!result.ok) {
      return new Response(JSON.stringify({ error: result.message }), {
        status: result.kind === 'validation' ? 400 : 500,
        headers: securityHeaders('application/json; charset=utf-8'),
      });
    }
    if (!result.found) {
      return anonymousNotFoundResponse(false, locale);
    }

    return new Response(
      JSON.stringify({
        schemaVersion: 1,
        reportId: result.reportId,
        status: result.status ?? 'open',
        idempotentReplay: result.idempotentReplay === true,
      }),
      {
        status: 200,
        headers: securityHeaders('application/json; charset=utf-8'),
      },
    );
  }

  if (request.method === 'POST' && path === '/v1/public-tier-blocks') {
    if (!sharingEnabled) {
      return anonymousNotFoundResponse(false, locale);
    }
    const userJwt = extractBearerToken(request);
    if (userJwt === null) {
      return new Response(JSON.stringify({ error: 'AUTH_REQUIRED' }), {
        status: 401,
        headers: securityHeaders('application/json; charset=utf-8'),
      });
    }

    if (deps.rateLimiter !== undefined) {
      const rateKey = await hashReporterKey(userJwt);
      const decision = await deps.rateLimiter.consume('block', rateKey);
      if (!decision.allowed) {
        return rateLimitedResponse(decision.retryAfterSeconds);
      }
    }

    let rawBody: unknown;
    try {
      const text = await request.text();
      rawBody = text.trim().length === 0 ? {} : JSON.parse(text);
    } catch {
      return new Response(JSON.stringify({ error: 'INVALID_JSON_BODY' }), {
        status: 400,
        headers: securityHeaders('application/json; charset=utf-8'),
      });
    }

    const bodyParsed = blockRequestBodySchema.safeParse(rawBody);
    if (!bodyParsed.success) {
      return new Response(JSON.stringify({ error: 'INVALID_INPUT' }), {
        status: 400,
        headers: securityHeaders('application/json; charset=utf-8'),
      });
    }

    const result = await deps.lookup.blockAuthorByShareId({
      shareId: bodyParsed.data.shareId,
      userJwt,
    });

    if (!result.ok) {
      if (result.kind === 'notFound') {
        return anonymousNotFoundResponse(false, locale);
      }
      const status =
        result.kind === 'unauthorized'
          ? 401
          : result.kind === 'validation'
            ? 400
            : 500;
      return new Response(JSON.stringify({ error: result.message }), {
        status,
        headers: securityHeaders('application/json; charset=utf-8'),
      });
    }

    return new Response(
      JSON.stringify({
        schemaVersion: 1,
        blocked: true,
      }),
      {
        status: 200,
        headers: securityHeaders('application/json; charset=utf-8'),
      },
    );
  }

  if (request.method !== 'GET') {
    return new Response(JSON.stringify({ error: 'METHOD_NOT_ALLOWED' }), {
      status: 405,
      headers: securityHeaders('application/json; charset=utf-8'),
    });
  }

  const webListMatch = /^\/t\/([^/]+)$/.exec(path);
  const webTemplateMatch = /^\/templates\/([^/]+)$/.exec(path);
  const apiListMatch = /^\/v1\/public-tier-lists\/([^/]+)$/.exec(path);
  const apiTemplateMatch = /^\/v1\/public-tier-templates\/([^/]+)$/.exec(path);

  const isWebRoute = webListMatch !== null || webTemplateMatch !== null;
  const expectedKind: 'list' | 'template' | null =
    webListMatch !== null || apiListMatch !== null
      ? 'list'
      : webTemplateMatch !== null || apiTemplateMatch !== null
        ? 'template'
        : null;
  const matchedShareId =
    webListMatch?.[1] ??
    webTemplateMatch?.[1] ??
    apiListMatch?.[1] ??
    apiTemplateMatch?.[1];

  if (expectedKind === null || matchedShareId === undefined) {
    return new Response(JSON.stringify({ error: 'ROUTE_NOT_FOUND' }), {
      status: 404,
      headers: securityHeaders('application/json; charset=utf-8'),
    });
  }

  const preferHtml = isWebRoute && acceptsHtml(request);

  if (!sharingEnabled) {
    return anonymousNotFoundResponse(preferHtml, locale);
  }

  if (deps.rateLimiter !== undefined) {
    const decision = await deps.rateLimiter.consume('read', extractClientNetworkKey(request));
    if (!decision.allowed) {
      return rateLimitedResponse(decision.retryAfterSeconds);
    }
  }

  let decodedShareId: string;
  try {
    decodedShareId = decodeURIComponent(matchedShareId).trim();
  } catch {
    return anonymousNotFoundResponse(preferHtml, locale);
  }

  if (!uuidSchema.safeParse(decodedShareId).success) {
    return anonymousNotFoundResponse(preferHtml, locale);
  }

  const viewerJwt = extractBearerToken(request) ?? undefined;
  const rawBoard = await deps.lookup.findByShareId({
    shareId: decodedShareId,
    expectedKind,
    locale,
    viewerJwt,
  });

  if (rawBoard === null) {
    return anonymousNotFoundResponse(preferHtml, locale);
  }

  const sanitized = sanitizePublicTierBoard(rawBoard, expectedKind);
  if (sanitized === null) {
    return anonymousNotFoundResponse(preferHtml, locale);
  }

  if (preferHtml) {
    return new Response(renderPublicTierHtml(sanitized, locale), {
      status: 200,
      headers: securityHeaders('text/html; charset=utf-8', true),
    });
  }

  return new Response(JSON.stringify(sanitized), {
    status: 200,
    headers: securityHeaders('application/json; charset=utf-8'),
  });
}

export { createServiceMisconfiguredResponse };
