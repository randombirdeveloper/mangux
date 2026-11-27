import type { CatalogProviderId } from './types.ts';

export interface CatalogCacheKeyInput {
  readonly provider: CatalogProviderId | 'index';
  readonly endpoint: string;
  readonly locale: string;
  readonly region: string;
  readonly params: Readonly<Record<string, string | number | boolean | null | undefined>>;
  readonly safeMode: boolean;
  readonly policyVersion: number;
}

export interface CacheEntryMetadata {
  readonly provider: CatalogProviderId | 'index';
  readonly policyVersion: number;
  readonly cachedAtMs: number;
  readonly expiresAtMs: number;
}

export interface CacheLookupResult<T> {
  readonly hit: boolean;
  readonly value: T | null;
  readonly stale: boolean;
  readonly metadata: CacheEntryMetadata | null;
}

export interface CacheWriteOptions {
  readonly provider: CatalogProviderId | 'index';
  readonly policyVersion: number;
  readonly ttlSeconds: number;
  readonly noStore: boolean;
}

interface StoredCacheRecord<T> {
  readonly value: T;
  readonly metadata: CacheEntryMetadata;
}

function serializeParams(
  params: Readonly<Record<string, string | number | boolean | null | undefined>>,
): string {
  const entries = Object.entries(params)
    .filter((entry) => entry[1] !== undefined && entry[1] !== null && entry[1] !== '')
    .sort((a, b) => a[0].localeCompare(b[0]));

  return entries
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
    .join('&');
}

export function buildCatalogCacheKey(input: CatalogCacheKeyInput): string {
  const normalizedLocale = input.locale.trim().toLowerCase();
  const normalizedRegion = input.region.trim().toUpperCase();
  const paramString = serializeParams(input.params);
  return [
    `p:${input.provider}`,
    `e:${input.endpoint}`,
    `l:${normalizedLocale}`,
    `r:${normalizedRegion}`,
    `s:${input.safeMode ? '1' : '0'}`,
    `v:${input.policyVersion}`,
    `q:${paramString}`,
  ].join('|');
}

const DEFAULT_MAX_CACHE_ENTRIES = 500;

export class CatalogCacheStore<T> {
  private readonly entries = new Map<string, StoredCacheRecord<T>>();
  private readonly nowProvider: () => number;
  private readonly maxEntries: number;

  constructor(
    nowProvider: () => number = () => Date.now(),
    maxEntries: number = DEFAULT_MAX_CACHE_ENTRIES,
  ) {
    this.nowProvider = nowProvider;
    this.maxEntries = Math.max(1, maxEntries);
  }

  public get(key: string, minPolicyVersion?: number): CacheLookupResult<T> {
    const record = this.entries.get(key);
    if (record === undefined) {
      return { hit: false, value: null, stale: false, metadata: null };
    }

    if (
      minPolicyVersion !== undefined &&
      record.metadata.policyVersion < minPolicyVersion
    ) {
      this.entries.delete(key);
      return { hit: false, value: null, stale: false, metadata: null };
    }

    const now = this.nowProvider();
    if (now >= record.metadata.expiresAtMs) {
      this.entries.delete(key);
      return { hit: false, value: null, stale: true, metadata: null };
    }

    this.entries.delete(key);
    this.entries.set(key, record);

    return {
      hit: true,
      value: record.value,
      stale: false,
      metadata: record.metadata,
    };
  }

  public set(key: string, value: T, options: CacheWriteOptions): boolean {
    if (options.noStore || options.ttlSeconds <= 0) {
      this.entries.delete(key);
      return false;
    }
    if (this.entries.has(key)) {
      this.entries.delete(key);
    }
    while (this.entries.size >= this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      this.entries.delete(oldestKey);
    }
    const now = this.nowProvider();
    this.entries.set(key, {
      value,
      metadata: {
        provider: options.provider,
        policyVersion: options.policyVersion,
        cachedAtMs: now,
        expiresAtMs: now + options.ttlSeconds * 1000,
      },
    });
    return true;
  }

  public invalidateProvider(provider: CatalogProviderId | 'index', belowPolicyVersion?: number): number {
    let removed = 0;
    for (const [key, record] of this.entries.entries()) {
      if (record.metadata.provider !== provider) {
        continue;
      }
      if (
        belowPolicyVersion === undefined ||
        record.metadata.policyVersion < belowPolicyVersion
      ) {
        this.entries.delete(key);
        removed += 1;
      }
    }
    return removed;
  }

  public size(): number {
    return this.entries.size;
  }

  public clear(): void {
    this.entries.clear();
  }
}
