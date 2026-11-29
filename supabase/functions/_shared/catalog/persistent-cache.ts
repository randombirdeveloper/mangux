import { z } from 'zod';
import type { SupabaseRestClient } from '../supabase-admin.ts';
import type { CacheLookupResult } from './cache.ts';
import { catalogProviderIdSchema } from './types.ts';

const cacheRecordSchema = z.object({
  payload: z.unknown(),
  provider: z.union([catalogProviderIdSchema, z.literal('omdb')]),
  policy_version: z.number().int().nonnegative(),
  fetched_at: z.string().datetime({ offset: true }),
  expires_at: z.string().datetime({ offset: true }),
});

export class PostgresCatalogCache {
  constructor(private readonly client: SupabaseRestClient) {}

  async get(key: string, nowMs = Date.now()): Promise<CacheLookupResult<unknown>> {
    const miss = { hit: false, value: null, stale: false, metadata: null };
    try {
      const result = await this.client.rpc('read_catalog_response_cache', { p_cache_key: key });
      if (!result.ok) return miss;
      const parsed = cacheRecordSchema.safeParse(result.data);
      if (!parsed.success) return miss;
      const row = parsed.data;
      const expiresAtMs = Date.parse(row.expires_at);
      const cachedAtMs = Date.parse(row.fetched_at);
      if (expiresAtMs <= nowMs || cachedAtMs > nowMs || cachedAtMs >= expiresAtMs) return miss;
      return {
        hit: true,
        value: row.payload,
        stale: false,
        metadata: {
          provider: row.provider === 'omdb' ? 'tmdb' : row.provider,
          policyVersion: row.policy_version,
          cachedAtMs,
          expiresAtMs,
        },
      };
    } catch {
      return miss;
    }
  }

  async set(key: string, value: unknown, options: {
    readonly provider: z.infer<typeof cacheRecordSchema>['provider'];
    readonly mediaId: string;
    readonly policyVersion: number;
    readonly fetchedAtMs: number;
    readonly ttlSeconds: number;
  }): Promise<void> {
    if (options.ttlSeconds <= 0) return;
    try {
      await this.client.rpc('write_catalog_response_cache', {
        p_cache_key: key,
        p_provider: options.provider,
        p_media_id: options.mediaId,
        p_policy_version: options.policyVersion,
        p_payload: value,
        p_fetched_at: new Date(options.fetchedAtMs).toISOString(),
        p_expires_at: new Date(options.fetchedAtMs + options.ttlSeconds * 1000).toISOString(),
      });
    } catch {
      return;
    }
  }
}
