import { z } from 'zod';
import { publicProfileSummarySchema } from '@/types';
import {
  handlePublicProfileRequest,
  sanitizePublicProfile,
  type AccountDeletionPort,
  type PublicProfileLookupPort,
} from '../functions/public-profile/handler';
import { createPublicProfileFetchHandler } from '../functions/public-profile/index';

function createFixtureLookup(records: Readonly<Record<string, unknown>>): PublicProfileLookupPort {
  return {
    async findByHandle(normalizedHandle: string): Promise<unknown | null> {
      return records[normalizedHandle] ?? null;
    },
  };
}

describe('public-profile handler privacy, sanitization, 404 uniformity, well-known, and web account deletion', () => {
  const publicRecord = {
    handle: 'syrox_tr',
    displayName: 'Syrox <script>alert(1)</script>',
    bio: 'Anime & sci-fi fan',
    avatarUrl: 'https://cdn.mangux.app/public-avatars/syrox.png',
    avatarPath: 'private/user-123/avatar.png',
    email: 'syrox@example.com',
    userId: 'internal-uuid-999',
    privateNote: 'Top secret personal note',
    trackingEvents: [{ actionId: 'a1' }],
    pendingActions: [{ id: 'p1' }],
    visibility: 'public',
    isDeleted: false,
    showStats: true,
    showShowcase: true,
    showcaseItems: [
      {
        mediaId: 'm1',
        title: 'Dune',
        kind: 'movie',
        posterUrl: 'https://image.tmdb.org/t/p/w500/dune.jpg',
        position: 0,
        isManual: false,
      },
      {
        mediaId: 'manual-secret',
        title: 'My Private Manual Manhwa',
        kind: 'manhwa',
        posterUrl: null,
        position: 1,
        isManual: true,
      },
      {
        mediaId: 'tombstoned-item',
        title: 'Removed Catalog Entry',
        kind: 'series',
        posterUrl: null,
        position: 2,
        isTombstoned: true,
      },
    ],
    stats: {
      totalWatchMinutes: 149,
      estimatedWatchMinutes: 45,
      watchRuntimeCoverageRatio: 0.75,
      completedMovies: 1,
      completedEpisodes: 2,
      chaptersRead: 42,
      volumesRead: 5,
      countsByKind: { movie: 1, series: 1, anime: 0, manga: 0, manhwa: 1, manhua: 0 },
      averageScoreOutOfTen: 8.5,
    },
    attributions: ['This product uses the TMDB API but is not endorsed or certified by TMDB.'],
    updatedAt: '2026-11-26T00:00:00.000Z',
  };

  it('strips all private, internal, manual, and tombstoned fields from public JSON response and matches mobile schema', async () => {
    const lookup = createFixtureLookup({ syrox_tr: publicRecord });

    const response = await handlePublicProfileRequest(
      new Request('https://mangux.app/functions/v1/public-profile/v1/public-profile/Syrox_TR'),
      { lookup },
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');

    const rawText = await response.text();
    expect(rawText).not.toContain('syrox@example.com');
    expect(rawText).not.toContain('internal-uuid-999');
    expect(rawText).not.toContain('Top secret personal note');
    expect(rawText).not.toContain('trackingEvents');
    expect(rawText).not.toContain('pendingActions');
    expect(rawText).not.toContain('private/user-123');
    expect(rawText).not.toContain('My Private Manual Manhwa');
    expect(rawText).not.toContain('Removed Catalog Entry');

    const parsedJson: unknown = JSON.parse(rawText);
    const mobileParsed = publicProfileSummarySchema.safeParse(parsedJson);
    expect(mobileParsed.success).toBe(true);

    const sanitized = sanitizePublicProfile(publicRecord);
    expect(sanitized).not.toBeNull();
    expect(sanitized?.showcaseItems).toHaveLength(1);
    expect(sanitized?.showcaseItems[0]?.mediaId).toBe('m1');
  });

  it('renders accessible noindex/no-store localized HTML with volumes, coverage, countsByKind, initials fallback, and XSS escaping on /u/:handle', async () => {
    const noAvatarRecord = {
      ...publicRecord,
      handle: 'no_avatar',
      displayName: 'Ahmet Kaya',
      avatarUrl: null,
    };
    const lookup = createFixtureLookup({
      syrox_tr: publicRecord,
      no_avatar: noAvatarRecord,
    });

    const response = await handlePublicProfileRequest(
      new Request('https://mangux.app/public-profile/u/syrox_tr?lang=tr', {
        headers: { Accept: 'text/html' },
      }),
      { lookup },
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toContain('text/html');
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');

    const html = await response.text();
    expect(html).toContain('<html lang="tr">');
    expect(html).toContain('<meta name="robots" content="noindex, nofollow" />');
    expect(html).toContain('Vitrin');
    expect(html).toContain('İstatistikler');
    expect(html).toContain('Cilt');
    expect(html).toContain('75%');
    expect(html).toContain('45');
    expect(html).toContain('Manhwa');
    expect(html).toContain('Syrox &lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('TMDB');

    const fallbackResponse = await handlePublicProfileRequest(
      new Request('https://mangux.app/u/no_avatar?lang=en', {
        headers: { Accept: 'text/html' },
      }),
      { lookup },
    );
    const fallbackHtml = await fallbackResponse.text();
    expect(fallbackHtml).toContain('avatar-fallback');
    expect(fallbackHtml).toContain('>AK</div>');
    expect(fallbackHtml).toContain('Volumes');
  });

  it('returns identical anonymous 404 responses for private, deleted, renamed, nonexistent, and invalid handles', async () => {
    const lookup = createFixtureLookup({
      private_user: { ...publicRecord, handle: 'private_user', visibility: 'private' },
      deleted_user: { ...publicRecord, handle: 'deleted_user', isDeleted: true },
    });

    const handles = ['private_user', 'deleted_user', 'renamed_old_handle', 'does_not_exist', 'bad!handle'];

    const jsonBodies: string[] = [];
    const htmlBodies: string[] = [];

    for (const handle of handles) {
      const jsonRes = await handlePublicProfileRequest(
        new Request(`https://mangux.app/v1/public-profile/${handle}`),
        { lookup },
      );
      expect(jsonRes.status).toBe(404);
      expect(jsonRes.headers.get('Cache-Control')).toBe('no-store');
      expect(jsonRes.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
      jsonBodies.push(await jsonRes.text());

      const htmlRes = await handlePublicProfileRequest(
        new Request(`https://mangux.app/u/${handle}?lang=en`, {
          headers: { Accept: 'text/html' },
        }),
        { lookup },
      );
      expect(htmlRes.status).toBe(404);
      expect(htmlRes.headers.get('Cache-Control')).toBe('no-store');
      expect(htmlRes.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
      const html = await htmlRes.text();
      expect(html).not.toContain(handle);
      htmlBodies.push(html);
    }

    for (const body of jsonBodies) {
      expect(body).toBe(jsonBodies[0]);
    }
    for (const body of htmlBodies) {
      expect(body).toBe(htmlBodies[0]);
    }
  });

  it('serves Apple App Site Association with /auth/callback and app.mangux.mobile defaults on /.well-known routes', async () => {
    const lookup = createFixtureLookup({});

    const defaultAasaRes = await handlePublicProfileRequest(
      new Request('https://mangux.app/.well-known/apple-app-site-association'),
      { lookup },
    );
    expect(defaultAasaRes.status).toBe(200);
    const defaultAasaText = await defaultAasaRes.text();
    expect(defaultAasaText).toContain('MANGUXTEAM.app.mangux.mobile');
    expect(defaultAasaText).toContain('/u/*');
    expect(defaultAasaText).toContain('/media/*');
    expect(defaultAasaText).toContain('/t/*');
    expect(defaultAasaText).toContain('/templates/*');
    expect(defaultAasaText).toContain('/auth/callback');

    const defaultAssetRes = await handlePublicProfileRequest(
      new Request('https://mangux.app/.well-known/assetlinks.json'),
      { lookup },
    );
    expect(defaultAssetRes.status).toBe(200);
    expect(await defaultAssetRes.text()).toContain('app.mangux.mobile');
  });

  it('serves localized web account deletion routes and checks 503 misconfiguration in production', async () => {
    const lookup = createFixtureLookup({});
    const accountDeletion: AccountDeletionPort = {
      async requestDeletion(userJwt, confirmation) {
        if (userJwt !== 'valid-jwt') {
          return { ok: false, kind: 'unauthorized', message: 'UNAUTHORIZED' };
        }
        if (confirmation !== 'DELETE') {
          return { ok: false, kind: 'validation', message: 'INVALID_DELETION_CONFIRMATION' };
        }
        return {
          ok: true,
          data: {
            requestId: 'del-req-1',
            status: 'pending',
            profileClosed: true,
            requestedAt: '2026-11-26T00:00:00.000Z',
            statusToken: 'opaque-status-token',
            statusExpiresAt: '2026-12-26T00:00:00.000Z',
            reused: false,
          },
        };
      },
      async getDeletionStatus(token) {
        if (token === 'opaque-status-token') {
          return {
            ok: true,
            data: {
              found: true,
              status: 'pending',
              requestedAt: '2026-11-26T00:00:00.000Z',
              completedAt: null,
              expiresAt: '2026-12-26T00:00:00.000Z',
            },
          };
        }
        return {
          ok: true,
          data: {
            found: false,
            status: null,
            requestedAt: null,
            completedAt: null,
            expiresAt: null,
          },
        };
      },
    };

    const deletePageRes = await handlePublicProfileRequest(
      new Request('https://mangux.app/public-profile/delete-account?lang=tr'),
      { lookup, accountDeletion },
    );
    expect(deletePageRes.status).toBe(200);
    expect(deletePageRes.headers.get('Cache-Control')).toBe('no-store');
    expect(deletePageRes.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
    const deleteHtml = await deletePageRes.text();
    expect(deleteHtml).toContain('Mangux Hesabını Sil');

    const unauthPost = await handlePublicProfileRequest(
      new Request('https://mangux.app/v1/account-deletion', {
        method: 'POST',
        body: JSON.stringify({ confirmation: 'DELETE' }),
      }),
      { lookup, accountDeletion },
    );
    expect(unauthPost.status).toBe(401);

    const badConfirmPost = await handlePublicProfileRequest(
      new Request('https://mangux.app/v1/account-deletion', {
        method: 'POST',
        headers: { Authorization: 'Bearer valid-jwt' },
        body: JSON.stringify({ confirmation: 'NOPE' }),
      }),
      { lookup, accountDeletion },
    );
    expect(badConfirmPost.status).toBe(400);

    const okPost = await handlePublicProfileRequest(
      new Request('https://mangux.app/v1/account-deletion', {
        method: 'POST',
        headers: { Authorization: 'Bearer valid-jwt' },
        body: JSON.stringify({ confirmation: 'DELETE' }),
      }),
      { lookup, accountDeletion },
    );
    expect(okPost.status).toBe(200);
    const okPostJson: unknown = await okPost.json();
    expect(okPostJson).toMatchObject({
      requestId: 'del-req-1',
      profileClosed: true,
      statusToken: 'opaque-status-token',
    });

    const statusRes = await handlePublicProfileRequest(
      new Request('https://mangux.app/v1/account-deletion/status?token=opaque-status-token'),
      { lookup, accountDeletion },
    );
    expect(statusRes.status).toBe(200);
    const statusJson: unknown = await statusRes.json();
    expect(statusJson).toEqual({
      found: true,
      status: 'pending',
      requestedAt: '2026-11-26T00:00:00.000Z',
      completedAt: null,
      expiresAt: '2026-12-26T00:00:00.000Z',
    });

    const prodMisconfigured = createPublicProfileFetchHandler(undefined, (key) =>
      key === 'MANGUX_ENV' ? 'production' : undefined,
    );
    const res503 = await prodMisconfigured(new Request('https://mangux.app/u/syrox_tr'));
    expect(res503.status).toBe(503);
  });

  it('sanitizes and renders up to 3 pinned tier boards on public profile HTML and JSON', async () => {
    const recordWithPins = {
      ...publicRecord,
      handle: 'pinned_user',
      displayName: 'Pinned User',
      pinnedTierBoards: [
        {
          shareId: '11111111-1111-4111-8111-111111111111',
          kind: 'list',
          title: 'Top Movies <script>',
          version: 2,
          position: 0,
        },
        {
          shareId: '22222222-2222-4222-8222-222222222222',
          kind: 'template',
          title: 'Anime Template',
          version: 1,
          position: 1,
        },
        {
          shareId: '33333333-3333-4333-8333-333333333333',
          kind: 'list',
          title: 'Manga List',
          version: 1,
          position: 2,
        },
        {
          shareId: '44444444-4444-4444-8444-444444444444',
          kind: 'list',
          title: 'Fourth Should Drop',
          version: 1,
          position: 3,
        },
      ],
    };
    const lookup = createFixtureLookup({ pinned_user: recordWithPins });

    const jsonRes = await handlePublicProfileRequest(
      new Request('https://mangux.app/v1/public-profile/pinned_user'),
      { lookup },
    );
    expect(jsonRes.status).toBe(200);
    const rawJson: unknown = await jsonRes.json();
    const json = z
      .object({ pinnedTierBoards: z.array(z.object({ title: z.string() })) })
      .parse(rawJson);
    expect(json.pinnedTierBoards).toHaveLength(3);

    const htmlRes = await handlePublicProfileRequest(
      new Request('https://mangux.app/u/pinned_user?lang=tr', {
        headers: { Accept: 'text/html' },
      }),
      { lookup },
    );
    expect(htmlRes.status).toBe(200);
    const html = await htmlRes.text();
    expect(html).toContain('Sabitlenen Tier Listeleri');
    expect(html).toContain('/t/11111111-1111-4111-8111-111111111111');
    expect(html).toContain('/templates/22222222-2222-4222-8222-222222222222');
    expect(html).toContain('Top Movies &lt;script&gt;');
    expect(html).not.toContain('Fourth Should Drop');

    const preflight = await handlePublicProfileRequest(
      new Request('https://mangux.app/v1/public-profile/pinned_user', { method: 'OPTIONS' }),
      { lookup },
    );
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('Access-Control-Allow-Origin')).toBe('*');
  });
});
