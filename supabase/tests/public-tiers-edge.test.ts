import { z } from 'zod';
import {
  handlePublicTiersRequest,
  InMemoryPublicTierRateLimiter,
  sanitizePosterUrl,
  sanitizePublicTierBoard,
  type PublicTierLookupPort,
  type PublicTierRateLimiterPort,
} from '../functions/public-tiers/handler';
import { createPublicTiersFetchHandler } from '../functions/public-tiers/index';

const SHARE_LIST_ID = '11111111-1111-4111-8111-111111111111';
const SHARE_TEMPLATE_ID = '22222222-2222-4222-8222-222222222222';
const SHARE_EMPTY_CARDS_ID = '33333333-3333-4333-8333-333333333333';
const SHARE_MISSING_ID = '44444444-4444-4444-8444-444444444444';
const OP_ID_1 = '55555555-5555-4555-8555-555555555551';

function createFixtureLookup(): PublicTierLookupPort {
  const listRecord = {
    schemaVersion: 1,
    shareId: SHARE_LIST_ID,
    kind: 'list' as const,
    version: 3,
    title: 'Best Anime <script>alert(1)</script>',
    description: 'Top picks <img src=x onerror=alert(1)>',
    tiers: [
      { position: 0, label: 'S <script>', colorKey: 'crimson' as const },
      { position: 1, label: 'A', colorKey: 'amber' as const },
    ],
    items: [
      {
        mediaId: 'm1',
        title: 'Attack on Titan',
        kind: 'anime' as const,
        posterUrl: 'https://image.tmdb.org/t/p/w500/aot.jpg',
        tierPosition: 0,
        position: 0,
      },
      {
        mediaId: 'm2',
        title: 'Evil Host Show <b onmouseover=alert(1)>',
        kind: 'series' as const,
        posterUrl: 'https://evil.example.com/payload.jpg',
        tierPosition: 1,
        position: 0,
      },
      {
        mediaId: 'm3',
        title: 'Insecure Poster Movie',
        kind: 'movie' as const,
        posterUrl: 'http://image.tmdb.org/t/p/w500/insecure.jpg',
        tierPosition: 1,
        position: 1,
      },
    ],
    attributions: ['This product uses the TMDB API but is not endorsed or certified by TMDB.'],
    publishedAt: '2026-11-26T00:00:00.000Z',
    allCardsFiltered: false,
  };

  const templateRecord = {
    schemaVersion: 1,
    shareId: SHARE_TEMPLATE_ID,
    kind: 'template' as const,
    version: 2,
    copyVersion: '2-abcdef0123456789',
    title: 'Sci-Fi Starter Template',
    description: 'Rank your favorite sci-fi films',
    tiers: [
      { position: 0, label: 'Must Watch', colorKey: 'emerald' as const },
      { position: 1, label: 'Good', colorKey: 'sky' as const },
    ],
    poolItems: [
      {
        mediaId: 'm10',
        title: 'Dune',
        kind: 'movie' as const,
        posterUrl: 'https://cdn.mangux.app/posters/dune.jpg',
        position: 0,
      },
    ],
    attributions: [],
    publishedAt: '2026-11-26T00:00:00.000Z',
    allCardsFiltered: false,
  };

  const emptyCardsRecord = {
    schemaVersion: 1,
    shareId: SHARE_EMPTY_CARDS_ID,
    kind: 'list' as const,
    version: 1,
    title: 'Filtered List',
    description: '',
    tiers: [
      { position: 0, label: 'S', colorKey: 'crimson' as const },
    ],
    items: [],
    attributions: [],
    publishedAt: '2026-11-26T00:00:00.000Z',
    allCardsFiltered: true,
  };

  const seenReports = new Map<string, string>();

  return {
    async findByShareId({ shareId, expectedKind }) {
      if (shareId === SHARE_LIST_ID && expectedKind === 'list') {
        return listRecord;
      }
      if (shareId === SHARE_TEMPLATE_ID && expectedKind === 'template') {
        return templateRecord;
      }
      if (shareId === SHARE_EMPTY_CARDS_ID && expectedKind === 'list') {
        return emptyCardsRecord;
      }
      return null;
    },
    async reportByShareId({ shareId, reporterKey, operationId }) {
      if (shareId !== SHARE_LIST_ID && shareId !== SHARE_TEMPLATE_ID) {
        return { ok: true, found: false };
      }
      const key = `${reporterKey}:${operationId}`;
      const existing = seenReports.get(key);
      if (existing !== undefined) {
        return { ok: true, found: true, reportId: existing, status: 'open', idempotentReplay: true };
      }
      const reportId = '99999999-9999-4999-8999-999999999999';
      seenReports.set(key, reportId);
      return { ok: true, found: true, reportId, status: 'open', idempotentReplay: false };
    },
    async blockAuthorByShareId({ shareId, userJwt }) {
      if (userJwt !== 'valid-jwt') {
        return { ok: false, kind: 'unauthorized', message: 'AUTH_REQUIRED' };
      }
      if (shareId !== SHARE_LIST_ID && shareId !== SHARE_TEMPLATE_ID) {
        return { ok: false, kind: 'notFound', message: 'NOT_FOUND' };
      }
      return { ok: true, blocked: true };
    },
  };
}

describe('public-tiers Edge Function: JSON/HTML parity, security headers, sanitization, rate limit, reports, and blocks', () => {
  it('serves sanitized JSON for /v1/public-tier-lists/:shareId and /v1/public-tier-templates/:shareId with poster host allowlist', async () => {
    const lookup = createFixtureLookup();

    const listRes = await handlePublicTiersRequest(
      new Request(`https://mangux.app/functions/v1/public-tiers/v1/public-tier-lists/${SHARE_LIST_ID}`),
      { lookup },
    );
    expect(listRes.status).toBe(200);
    expect(listRes.headers.get('Cache-Control')).toBe('no-store');
    expect(listRes.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
    expect(listRes.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(listRes.headers.get('Referrer-Policy')).toBe('no-referrer');

    const rawListBody: unknown = await listRes.json();
    const listBody = z
      .object({
        items: z.array(z.object({ posterUrl: z.string().nullable() })),
        allCardsFiltered: z.boolean(),
      })
      .parse(rawListBody);
    expect(listBody.allCardsFiltered).toBe(false);
    expect(listBody.items[0]?.posterUrl).toBe('https://image.tmdb.org/t/p/w500/aot.jpg');
    expect(listBody.items[1]?.posterUrl).toBeNull();
    expect(listBody.items[2]?.posterUrl).toBeNull();

    const templateRes = await handlePublicTiersRequest(
      new Request(`https://mangux.app/v1/public-tier-templates/${SHARE_TEMPLATE_ID}`),
      { lookup },
    );
    expect(templateRes.status).toBe(200);
    const rawTemplateBody: unknown = await templateRes.json();
    const templateBody = z
      .object({
        kind: z.string(),
        copyVersion: z.string(),
        poolItems: z.array(z.object({ posterUrl: z.string().nullable() })),
      })
      .parse(rawTemplateBody);
    expect(templateBody.kind).toBe('template');
    expect(templateBody.copyVersion).toBe('2-abcdef0123456789');
    expect(templateBody.poolItems[0]?.posterUrl).toBe('https://cdn.mangux.app/posters/dune.jpg');
  });

  it('renders localized, CSP-protected, XSS-escaped HTML on /t/:shareId and /templates/:shareId with generic social meta tags', async () => {
    const lookup = createFixtureLookup();

    const htmlRes = await handlePublicTiersRequest(
      new Request(`https://mangux.app/public-tiers/t/${SHARE_LIST_ID}?lang=tr`, {
        headers: { Accept: 'text/html' },
      }),
      { lookup },
    );
    expect(htmlRes.status).toBe(200);
    expect(htmlRes.headers.get('Content-Type')).toContain('text/html');
    expect(htmlRes.headers.get('Content-Security-Policy')).toContain("default-src 'none'");
    expect(htmlRes.headers.get('Cache-Control')).toBe('no-store');
    expect(htmlRes.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');

    const html = await htmlRes.text();
    expect(html).toContain('<html lang="tr">');
    expect(html).toContain('<title>Mangux — Paylaşılan Tier Listesi</title>');
    expect(html).toContain('<meta property="og:title" content="Mangux — Paylaşılan Tier Listesi" />');
    expect(html).not.toContain('og:image');
    expect(html).toContain('Best Anime &lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('Mangux’ta Aç');
    expect(html).toContain(`mangux://t/${SHARE_LIST_ID}`);
    expect(html).not.toContain('evil.example.com');
    expect(html).toContain('TMDB');

    const emptyCardsRes = await handlePublicTiersRequest(
      new Request(`https://mangux.app/t/${SHARE_EMPTY_CARDS_ID}?lang=en`, {
        headers: { Accept: 'text/html' },
      }),
      { lookup },
    );
    expect(emptyCardsRes.status).toBe(200);
    const emptyHtml = await emptyCardsRes.text();
    expect(emptyHtml).toContain('Cards in this list are currently unavailable due to source permissions.');
    expect(emptyHtml).toContain('S</div>');
  });

  it('returns identical anonymous 404 for invalid UUID, missing share, wrong kind, and kill-switch disabled', async () => {
    const lookup = createFixtureLookup();

    const probes = [
      `https://mangux.app/v1/public-tier-lists/not-a-uuid`,
      `https://mangux.app/v1/public-tier-lists/${SHARE_MISSING_ID}`,
      `https://mangux.app/v1/public-tier-lists/${SHARE_TEMPLATE_ID}`,
      `https://mangux.app/v1/public-tier-templates/${SHARE_LIST_ID}`,
    ];

    const bodies: string[] = [];
    for (const url of probes) {
      const res = await handlePublicTiersRequest(new Request(url), { lookup });
      expect(res.status).toBe(404);
      expect(res.headers.get('Cache-Control')).toBe('no-store');
      expect(res.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
      bodies.push(await res.text());
    }
    for (const body of bodies) {
      expect(body).toBe(bodies[0]);
    }

    const disabledHandler = createPublicTiersFetchHandler(undefined, (key) =>
      key === 'TIER_PUBLIC_SHARING_ENABLED' ? 'false' : undefined,
    );
    const killedRes = await disabledHandler(
      new Request(`https://mangux.app/v1/public-tier-lists/${SHARE_LIST_ID}`),
    );
    expect(killedRes.status).toBe(404);
    expect(await killedRes.text()).toBe(bodies[0]);

    const misconfiguredHandler = createPublicTiersFetchHandler(undefined, (key) =>
      key === 'MANGUX_ENV' ? 'production' : undefined,
    );
    const res503 = await misconfiguredHandler(
      new Request(`https://mangux.app/v1/public-tier-lists/${SHARE_LIST_ID}`),
    );
    expect(res503.status).toBe(503);
  });

  it('enforces rate limiting with 429 + Retry-After and supports idempotent reports and authenticated blocks', async () => {
    const lookup = createFixtureLookup();
    const rateLimiter: PublicTierRateLimiterPort = new InMemoryPublicTierRateLimiter(
      { read: 2, report: 2, block: 2 },
      60_000,
    );

    const read1 = await handlePublicTiersRequest(
      new Request(`https://mangux.app/v1/public-tier-lists/${SHARE_LIST_ID}`, {
        headers: { 'x-forwarded-for': '203.0.113.10' },
      }),
      { lookup, rateLimiter },
    );
    const read2 = await handlePublicTiersRequest(
      new Request(`https://mangux.app/v1/public-tier-lists/${SHARE_LIST_ID}`, {
        headers: { 'x-forwarded-for': '203.0.113.10' },
      }),
      { lookup, rateLimiter },
    );
    const read3 = await handlePublicTiersRequest(
      new Request(`https://mangux.app/v1/public-tier-lists/${SHARE_LIST_ID}`, {
        headers: { 'x-forwarded-for': '203.0.113.10' },
      }),
      { lookup, rateLimiter },
    );
    expect(read1.status).toBe(200);
    expect(read2.status).toBe(200);
    expect(read3.status).toBe(429);
    expect(Number(read3.headers.get('Retry-After'))).toBeGreaterThanOrEqual(1);

    const report1 = await handlePublicTiersRequest(
      new Request('https://mangux.app/v1/public-tier-reports', {
        method: 'POST',
        headers: { 'x-forwarded-for': '203.0.113.11' },
        body: JSON.stringify({
          shareId: SHARE_LIST_ID,
          reasonCode: 'spam',
          operationId: OP_ID_1,
        }),
      }),
      { lookup, rateLimiter },
    );
    expect(report1.status).toBe(200);
    const rawReport1: unknown = await report1.json();
    const report1Json = z
      .object({ idempotentReplay: z.boolean(), status: z.string() })
      .parse(rawReport1);
    expect(report1Json.status).toBe('open');
    expect(report1Json.idempotentReplay).toBe(false);

    const report2 = await handlePublicTiersRequest(
      new Request('https://mangux.app/v1/public-tier-reports', {
        method: 'POST',
        headers: { 'x-forwarded-for': '203.0.113.11' },
        body: JSON.stringify({
          shareId: SHARE_LIST_ID,
          reasonCode: 'spam',
          operationId: OP_ID_1,
        }),
      }),
      { lookup, rateLimiter },
    );
    expect(report2.status).toBe(200);
    const rawReport2: unknown = await report2.json();
    const report2Json = z.object({ idempotentReplay: z.boolean() }).parse(rawReport2);
    expect(report2Json.idempotentReplay).toBe(true);

    const unauthBlock = await handlePublicTiersRequest(
      new Request('https://mangux.app/v1/public-tier-blocks', {
        method: 'POST',
        body: JSON.stringify({ shareId: SHARE_LIST_ID }),
      }),
      { lookup, rateLimiter },
    );
    expect(unauthBlock.status).toBe(401);

    const okBlock = await handlePublicTiersRequest(
      new Request('https://mangux.app/v1/public-tier-blocks', {
        method: 'POST',
        headers: { Authorization: 'Bearer valid-jwt' },
        body: JSON.stringify({ shareId: SHARE_LIST_ID }),
      }),
      { lookup, rateLimiter },
    );
    expect(okBlock.status).toBe(200);
    expect(await okBlock.json()).toEqual({ schemaVersion: 1, blocked: true });
  });

  it('handles OPTIONS CORS preflight and rejects non-HTTPS, credentialed, or non-allowlisted poster URLs directly in helper', async () => {
    const lookup = createFixtureLookup();
    const preflight = await handlePublicTiersRequest(
      new Request('https://mangux.app/v1/public-tier-lists/' + SHARE_LIST_ID, {
        method: 'OPTIONS',
      }),
      { lookup },
    );
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(sanitizePosterUrl('https://image.tmdb.org/t/p/w500/x.jpg')).toBe(
      'https://image.tmdb.org/t/p/w500/x.jpg',
    );
    expect(sanitizePosterUrl('https://user:pass@image.tmdb.org/x.jpg')).toBeNull();
    expect(sanitizePosterUrl('http://image.tmdb.org/x.jpg')).toBeNull();
    expect(sanitizePosterUrl('https://attacker.tld/x.jpg')).toBeNull();
    expect(sanitizePublicTierBoard({ invalid: true }, 'list')).toBeNull();
  });
});
