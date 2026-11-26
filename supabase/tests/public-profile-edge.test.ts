import {
  handlePublicProfileRequest,
  sanitizePublicProfile,
  type PublicProfileLookupPort,
} from '../functions/public-profile/handler';

function createFixtureLookup(records: Readonly<Record<string, unknown>>): PublicProfileLookupPort {
  return {
    async findByHandle(normalizedHandle: string): Promise<unknown | null> {
      return records[normalizedHandle] ?? null;
    },
  };
}

describe('public-profile handler privacy, sanitization, 404 uniformity, and well-known', () => {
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
      estimatedWatchMinutes: 0,
      watchRuntimeCoverageRatio: 1,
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

  it('strips all private, internal, manual, and tombstoned fields from public JSON response', async () => {
    const lookup = createFixtureLookup({ syrox_tr: publicRecord });

    const response = await handlePublicProfileRequest(
      new Request('https://mangux.app/v1/public-profile/Syrox_TR'),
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

    const sanitized = sanitizePublicProfile(publicRecord);
    expect(sanitized).not.toBeNull();
    expect(sanitized?.showcaseItems).toHaveLength(1);
    expect(sanitized?.showcaseItems[0]?.mediaId).toBe('m1');
  });

  it('renders accessible noindex/no-store localized HTML with XSS escaping on /u/:handle', async () => {
    const lookup = createFixtureLookup({ syrox_tr: publicRecord });

    const response = await handlePublicProfileRequest(
      new Request('https://mangux.app/u/syrox_tr?lang=tr', {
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
    expect(html).toContain('Syrox &lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('TMDB');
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

  it('serves Apple App Site Association and Android Asset Links on /.well-known routes', async () => {
    const lookup = createFixtureLookup({});

    const aasaRes = await handlePublicProfileRequest(
      new Request('https://mangux.app/.well-known/apple-app-site-association'),
      {
        lookup,
        appLinkConfig: {
          iosTeamId: 'TEAM123456',
          iosBundleId: 'com.mangux.mobile',
          androidPackageName: 'com.mangux.mobile',
          androidSha256Fingerprints: ['AA:BB:CC'],
        },
      },
    );
    expect(aasaRes.status).toBe(200);
    const aasaText = await aasaRes.text();
    expect(aasaText).toContain('TEAM123456.com.mangux.mobile');
    expect(aasaText).toContain('/u/*');

    const assetLinksRes = await handlePublicProfileRequest(
      new Request('https://mangux.app/.well-known/assetlinks.json'),
      {
        lookup,
        appLinkConfig: {
          iosTeamId: 'TEAM123456',
          iosBundleId: 'com.mangux.mobile',
          androidPackageName: 'com.mangux.mobile',
          androidSha256Fingerprints: ['AA:BB:CC'],
        },
      },
    );
    expect(assetLinksRes.status).toBe(200);
    const assetLinksText = await assetLinksRes.text();
    expect(assetLinksText).toContain('delegate_permission/common.handle_all_urls');
    expect(assetLinksText).toContain('com.mangux.mobile');
    expect(assetLinksText).toContain('AA:BB:CC');
  });
});
