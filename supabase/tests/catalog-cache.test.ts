import { PostgresCatalogCache } from '../functions/_shared/catalog/persistent-cache';
import { SupabaseRestClient } from '../functions/_shared/supabase-admin';
import { CatalogCacheStore, DEFAULT_PROVIDER_POLICIES, SingleFlightGroup, TmdbProvider } from '../functions/_shared/catalog';
import { handleCatalogRequest, type CatalogApiDeps } from '../functions/catalog-api/handler';
import { mediaDetailResponseSchema } from '@/features/catalog/repository';

function storage() {
  const records = new Map<string, Record<string, unknown>>();
  const fetchFn = jest.fn(async (url: string, init?: RequestInit) => {
    const args: unknown = JSON.parse(String(init?.body));
    if (typeof args !== 'object' || args === null || !('p_cache_key' in args)) throw new Error('Invalid RPC');
    const key = String(args.p_cache_key);
    if (url.endsWith('/read_catalog_response_cache')) return new Response(JSON.stringify(records.get(key) ?? null));
    if (!('p_payload' in args) || !('p_provider' in args) || !('p_policy_version' in args) || !('p_fetched_at' in args) || !('p_expires_at' in args)) throw new Error('Invalid write');
    records.set(key, { payload: args.p_payload, provider: args.p_provider, policy_version: args.p_policy_version, fetched_at: args.p_fetched_at, expires_at: args.p_expires_at });
    return new Response('true');
  });
  const create = () => new PostgresCatalogCache(new SupabaseRestClient({ supabaseUrl: 'https://db.invalid', serviceRoleKey: 'private-service-key', fetchFn }));
  return { records, fetchFn, create };
}

describe('persistent catalog detail cache', () => {
  const policy = { ...DEFAULT_PROVIDER_POLICIES.prototype, provider: 'tmdb' as const };

  function setup(db: ReturnType<typeof storage>, now: () => number) {
    const fetchFn = jest.fn(async () => new Response(JSON.stringify({ id: 550, title: 'Fight Club', runtime: 139, release_date: '1999-10-15' })));
    const getMediaById = jest.fn(async () => null);
    const deps: CatalogApiDeps = {
      policies: { tmdb: policy },
      liveProviders: [new TmdbProvider({ bearerToken: 'private-tmdb-key', policy, fetchFn, nowProvider: now })],
      persistentCache: db.create(),
      cache: new CatalogCacheStore(now),
      singleFlight: new SingleFlightGroup(),
      nowProvider: now,
      indexRepository: {
        getMediaById,
        getHomeShelves: async () => ({ featured: [], shelves: [], partial: false, snapshotVersion: '1' }),
        search: async () => ({ items: [], totalCount: 0, snapshotVersion: '1' }),
        discover: async () => ({ items: [], totalCount: 0, snapshotVersion: '1' }),
      },
    };
    return { deps, fetchFn, getMediaById };
  }

  const request = (query = '') => new Request(`https://catalog.invalid/v1/media/tmdb:movie:550?locale=en&region=US${query}`);

  test('serves a movie after a worker restart without another TMDB or index call, and refreshes after expiry', async () => {
    let now = Date.now();
    const db = storage();
    const first = setup(db, () => now);
    const initial = await handleCatalogRequest(request(), first.deps);
    expect(initial.status).toBe(200);
    expect(first.fetchFn).toHaveBeenCalledTimes(1);
    expect(db.records.size).toBe(1);

    now += 1000;
    const restarted = setup(db, () => now);
    const response = await handleCatalogRequest(request(), restarted.deps);
    const parsed = mediaDetailResponseSchema.parse(await response.json());
    expect(parsed.item.runtimeMinutes).toBe(139);
    expect(parsed.freshness.source).toBe('cache');
    expect(restarted.fetchFn).not.toHaveBeenCalled();
    expect(restarted.getMediaById).not.toHaveBeenCalled();
    expect(JSON.stringify(parsed)).not.toContain('private-');

    now += 86400_001;
    await handleCatalogRequest(request(), restarted.deps);
    expect(restarted.fetchFn).toHaveBeenCalledTimes(1);
  });

  test('separates language, region, title preference and safe mode and deduplicates simultaneous movie loads', async () => {
    const db = storage();
    const state = setup(db, Date.now);
    const responses = await Promise.all([handleCatalogRequest(request(), state.deps), handleCatalogRequest(request(), state.deps)]);
    expect(responses.every((r) => r.status === 200)).toBe(true);
    expect(state.fetchFn).toHaveBeenCalledTimes(1);
    for (const query of ['&contentLanguage=original', '&safeMode=false']) {
      expect((await handleCatalogRequest(request(query), setup(db, Date.now).deps)).status).toBe(200);
    }
    for (const query of ['locale=tr&region=US', 'locale=en&region=TR']) {
      expect((await handleCatalogRequest(new Request(`https://catalog.invalid/v1/media/tmdb:movie:550?${query}`), setup(db, Date.now).deps)).status).toBe(200);
    }
    expect(db.records.size).toBe(5);
  });

  test('does not persist no-store data or reuse cache after policy is disabled', async () => {
    const db = storage();
    const state = setup(db, Date.now);
    await handleCatalogRequest(request(), state.deps);
    const disabled = setup(db, Date.now);
    const response = await handleCatalogRequest(request(), { ...disabled.deps, policies: { tmdb: { ...policy, killSwitch: true } } });
    expect(response.status).not.toBe(200);
    const noStoreDb = storage();
    const live = setup(noStoreDb, Date.now);
    const livePolicy = { ...policy, noStore: true };
    const result = await handleCatalogRequest(request(), { ...live.deps, policies: { tmdb: livePolicy } });
    expect(result.status).toBe(200);
    expect(result.headers.get('Cache-Control')).toBe('no-store');
    expect(noStoreDb.records.size).toBe(0);
  });

  test('survives database errors and rejects malformed or expired cache records', async () => {
    const client = new SupabaseRestClient({ supabaseUrl: 'https://db.invalid', serviceRoleKey: 'key', fetchFn: async () => { throw new Error('DB offline'); } });
    const cache = new PostgresCatalogCache(client);
    expect((await cache.get('key')).hit).toBe(false);
    await expect(cache.set('key', {}, { provider: 'tmdb', mediaId: 'movie', policyVersion: 1, fetchedAtMs: Date.now(), ttlSeconds: 60 })).resolves.toBeUndefined();
    const db = storage();
    db.records.set('broken', { provider: 'tmdb', payload: 'broken' });
    expect((await db.create().get('broken')).hit).toBe(false);
  });
});
