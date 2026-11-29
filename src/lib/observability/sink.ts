import {
  sanitizeTelemetryMetadata,
  sanitizeTelemetryPayload,
  sanitizeTelemetryString,
} from './sanitizer';
import { getObservabilitySink, type ObservabilitySink } from './telemetry';

export type SanitizedTelemetryRecord =
  | {
      readonly kind: 'error';
      readonly timestamp: number;
      readonly context: string;
      readonly error: unknown;
      readonly metadata: Record<string, unknown>;
    }
  | {
      readonly kind: 'event';
      readonly timestamp: number;
      readonly name: string;
      readonly metadata: Record<string, unknown>;
    };

export interface ApiLatencySummary {
  readonly count: number;
  readonly avgMs: number;
  readonly p95Ms: number;
  readonly maxMs: number;
}

export interface CacheUsageSummary {
  readonly cacheHits: number;
  readonly indexHits: number;
  readonly liveHits: number;
  readonly noStoreCount: number;
  readonly cacheHitRatio: number;
}

export interface SyncQueueHealthSummary {
  readonly lastPendingCount: number;
  readonly lastFailedCount: number;
  readonly lastConflictCount: number;
  readonly lastOldestPendingAgeMs: number;
  readonly maxObservedQueueAgeMs: number;
}

export interface TelemetryHealthSnapshot {
  readonly totalRequests: number;
  readonly errorCount: number;
  readonly errorRate: number;
  readonly bufferedEntryCount: number;
  readonly pendingTransportCount: number;
  readonly apiLatencySamples: ApiLatencySummary;
  readonly cacheUsage: CacheUsageSummary;
  readonly syncQueue: SyncQueueHealthSummary;
}

export interface ManagedObservabilitySinkOptions {
  readonly endpointUrl?: string | null | undefined;
  readonly maxEntries?: number | undefined;
  readonly batchSize?: number | undefined;
  readonly flushIntervalMs?: number | undefined;
  readonly requestTimeoutMs?: number | undefined;
  readonly fetchImpl?: typeof fetch | undefined;
  readonly now?: (() => number) | undefined;
}

const DEFAULT_MAX_ENTRIES = 200;
const DEFAULT_BATCH_SIZE = 20;
const DEFAULT_FLUSH_INTERVAL_MS = 5_000;
const DEFAULT_REQUEST_TIMEOUT_MS = 4_000;

function normalizeEndpointUrl(endpointUrl: string | null | undefined): string | null {
  if (typeof endpointUrl !== 'string') {
    return null;
  }
  const trimmed = endpointUrl.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function clampPositiveInt(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value) || value < 1) {
    return fallback;
  }
  return Math.floor(value);
}

function readFiniteNonNegativeNumber(
  metadata: Record<string, unknown>,
  key: string,
): number | null {
  const value = metadata[key];
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return null;
  }
  return value;
}

function readNonNegativeInt(metadata: Record<string, unknown>, key: string): number | null {
  const value = readFiniteNonNegativeNumber(metadata, key);
  return value === null ? null : Math.floor(value);
}

function readBoolean(metadata: Record<string, unknown>, key: string): boolean | null {
  const value = metadata[key];
  return typeof value === 'boolean' ? value : null;
}

function readString(metadata: Record<string, unknown>, key: string): string | null {
  const value = metadata[key];
  return typeof value === 'string' ? value : null;
}

function computePercentile(sortedAscending: readonly number[], percentile: number): number {
  if (sortedAscending.length === 0) {
    return 0;
  }
  const index = Math.min(
    sortedAscending.length - 1,
    Math.max(0, Math.ceil(percentile * sortedAscending.length) - 1),
  );
  return sortedAscending[index] ?? 0;
}

export class ManagedObservabilitySink implements ObservabilitySink {
  private readonly endpointUrl: string | null;
  private readonly maxEntries: number;
  private readonly batchSize: number;
  private readonly flushIntervalMs: number;
  private readonly requestTimeoutMs: number;
  private readonly fetchImpl: typeof fetch | undefined;
  private readonly now: () => number;

  private readonly ringBuffer: SanitizedTelemetryRecord[] = [];
  private readonly pendingTransport: SanitizedTelemetryRecord[] = [];
  private readonly latencySamples: number[] = [];

  private totalRequests = 0;
  private errorCount = 0;
  private cacheHits = 0;
  private indexHits = 0;
  private liveHits = 0;
  private noStoreCount = 0;
  private lastPendingCount = 0;
  private lastFailedCount = 0;
  private lastConflictCount = 0;
  private lastOldestPendingAgeMs = 0;
  private maxObservedQueueAgeMs = 0;

  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private inFlightFlush: Promise<void> | null = null;
  private disposed = false;

  constructor(options: ManagedObservabilitySinkOptions = {}) {
    this.endpointUrl = normalizeEndpointUrl(options.endpointUrl);
    this.maxEntries = clampPositiveInt(options.maxEntries, DEFAULT_MAX_ENTRIES);
    this.batchSize = clampPositiveInt(options.batchSize, DEFAULT_BATCH_SIZE);
    this.flushIntervalMs =
      options.flushIntervalMs !== undefined &&
      Number.isFinite(options.flushIntervalMs) &&
      options.flushIntervalMs >= 0
        ? Math.floor(options.flushIntervalMs)
        : DEFAULT_FLUSH_INTERVAL_MS;
    this.requestTimeoutMs = clampPositiveInt(
      options.requestTimeoutMs,
      DEFAULT_REQUEST_TIMEOUT_MS,
    );
    this.fetchImpl = options.fetchImpl;
    this.now = options.now ?? (() => Date.now());
  }

  public captureError(
    context: string,
    error: unknown,
    metadata?: Record<string, unknown>,
  ): void {
    const safeContext = sanitizeTelemetryString(context);
    const safeError = sanitizeTelemetryPayload(error);
    const safeMetadata = sanitizeTelemetryMetadata(metadata);

    this.errorCount += 1;

    const record: SanitizedTelemetryRecord = {
      kind: 'error',
      timestamp: this.now(),
      context: safeContext,
      error: safeError,
      metadata: safeMetadata,
    };
    this.appendRecord(record);
  }

  public captureEvent(name: string, metadata?: Record<string, unknown>): void {
    const safeName = sanitizeTelemetryString(name);
    const safeMetadata = sanitizeTelemetryMetadata(metadata);

    this.recordEventMetrics(safeName, safeMetadata);

    const record: SanitizedTelemetryRecord = {
      kind: 'event',
      timestamp: this.now(),
      name: safeName,
      metadata: safeMetadata,
    };
    this.appendRecord(record);
  }

  public getBufferedRecords(): readonly SanitizedTelemetryRecord[] {
    return [...this.ringBuffer];
  }

  public getPendingTransportCount(): number {
    return this.pendingTransport.length;
  }

  public getTelemetryHealthSnapshot(): TelemetryHealthSnapshot {
    const totalCacheTracked = this.cacheHits + this.indexHits + this.liveHits;
    const cacheHitRatio =
      totalCacheTracked > 0 ? (this.cacheHits + this.indexHits) / totalCacheTracked : 0;

    const sortedLatencies = [...this.latencySamples].sort((left, right) => left - right);
    const latencyCount = sortedLatencies.length;
    const latencySum = sortedLatencies.reduce((sum, sample) => sum + sample, 0);

    const errorRate =
      this.totalRequests > 0
        ? Math.min(1, this.errorCount / this.totalRequests)
        : this.errorCount > 0
          ? 1
          : 0;

    return {
      totalRequests: this.totalRequests,
      errorCount: this.errorCount,
      errorRate,
      bufferedEntryCount: this.ringBuffer.length,
      pendingTransportCount: this.pendingTransport.length,
      apiLatencySamples: {
        count: latencyCount,
        avgMs: latencyCount > 0 ? latencySum / latencyCount : 0,
        p95Ms: computePercentile(sortedLatencies, 0.95),
        maxMs: latencyCount > 0 ? (sortedLatencies[latencyCount - 1] ?? 0) : 0,
      },
      cacheUsage: {
        cacheHits: this.cacheHits,
        indexHits: this.indexHits,
        liveHits: this.liveHits,
        noStoreCount: this.noStoreCount,
        cacheHitRatio,
      },
      syncQueue: {
        lastPendingCount: this.lastPendingCount,
        lastFailedCount: this.lastFailedCount,
        lastConflictCount: this.lastConflictCount,
        lastOldestPendingAgeMs: this.lastOldestPendingAgeMs,
        maxObservedQueueAgeMs: this.maxObservedQueueAgeMs,
      },
    };
  }

  public async flush(): Promise<void> {
    if (this.inFlightFlush !== null) {
      await this.inFlightFlush;
      if (this.pendingTransport.length === 0) {
        return;
      }
    }

    this.clearFlushTimer();

    if (this.endpointUrl === null || this.pendingTransport.length === 0) {
      return;
    }

    const fetchFn =
      this.fetchImpl ?? (typeof globalThis.fetch === 'function' ? globalThis.fetch : null);
    if (fetchFn === null) {
      return;
    }

    const runFlush = async (): Promise<void> => {
      while (this.pendingTransport.length > 0 && this.endpointUrl !== null) {
        const batch = this.pendingTransport.splice(0, this.batchSize);
        if (batch.length === 0) {
          break;
        }
        const controller = new AbortController();
        const timeoutHandle = setTimeout(() => {
          controller.abort();
        }, this.requestTimeoutMs);
        try {
          await fetchFn(this.endpointUrl, {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
            },
            body: JSON.stringify({ records: batch }),
            signal: controller.signal,
          });
        } catch {
          break;
        } finally {
          clearTimeout(timeoutHandle);
        }
      }
    };

    const currentFlush = runFlush().finally(() => {
      if (this.inFlightFlush === currentFlush) {
        this.inFlightFlush = null;
      }
    });
    this.inFlightFlush = currentFlush;
    await currentFlush;
  }

  public dispose(): void {
    this.disposed = true;
    this.clearFlushTimer();
  }

  public reset(): void {
    this.clearFlushTimer();
    this.ringBuffer.length = 0;
    this.pendingTransport.length = 0;
    this.latencySamples.length = 0;
    this.totalRequests = 0;
    this.errorCount = 0;
    this.cacheHits = 0;
    this.indexHits = 0;
    this.liveHits = 0;
    this.noStoreCount = 0;
    this.lastPendingCount = 0;
    this.lastFailedCount = 0;
    this.lastConflictCount = 0;
    this.lastOldestPendingAgeMs = 0;
    this.maxObservedQueueAgeMs = 0;
  }

  private appendRecord(record: SanitizedTelemetryRecord): void {
    if (this.ringBuffer.length >= this.maxEntries) {
      this.ringBuffer.shift();
    }
    this.ringBuffer.push(record);

    if (this.endpointUrl === null || this.disposed) {
      return;
    }

    if (this.pendingTransport.length >= this.maxEntries) {
      this.pendingTransport.shift();
    }
    this.pendingTransport.push(record);

    if (this.pendingTransport.length >= this.batchSize) {
      void this.flush();
      return;
    }

    if (this.flushTimer === null && this.flushIntervalMs > 0) {
      this.flushTimer = setTimeout(() => {
        this.flushTimer = null;
        void this.flush();
      }, this.flushIntervalMs);
    }
  }

  private clearFlushTimer(): void {
    if (this.flushTimer !== null) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
  }

  private recordEventMetrics(name: string, metadata: Record<string, unknown>): void {
    if (name === 'health.catalog.request_completed') {
      this.totalRequests += 1;
      const ok = readBoolean(metadata, 'ok');
      const failed = readBoolean(metadata, 'failed');
      const statusCode = readNonNegativeInt(metadata, 'statusCode');
      if (ok === false || failed === true || (statusCode !== null && statusCode >= 500)) {
        this.errorCount += 1;
      }
      this.recordLatencySample(metadata);
      this.recordCacheMetrics(metadata);
      return;
    }

    if (name === 'health.catalog.api_latency') {
      this.totalRequests += 1;
      this.recordLatencySample(metadata);
      this.recordCacheMetrics(metadata);
      return;
    }

    if (name === 'health.catalog.cache_usage') {
      this.recordCacheMetrics(metadata);
      return;
    }

    if (name === 'health.sync.cycle_completed') {
      this.totalRequests += 1;
      return;
    }

    if (name === 'health.sync.queue_metrics') {
      const pendingCount = readNonNegativeInt(metadata, 'pendingCount');
      const failedCount = readNonNegativeInt(metadata, 'failedCount');
      const conflictCount = readNonNegativeInt(metadata, 'conflictCount');
      const oldestPendingAgeMs = readFiniteNonNegativeNumber(metadata, 'oldestPendingAgeMs');

      if (pendingCount !== null) {
        this.lastPendingCount = pendingCount;
      }
      if (failedCount !== null) {
        this.lastFailedCount = failedCount;
      }
      if (conflictCount !== null) {
        this.lastConflictCount = conflictCount;
      }
      if (oldestPendingAgeMs !== null) {
        this.lastOldestPendingAgeMs = oldestPendingAgeMs;
        if (oldestPendingAgeMs > this.maxObservedQueueAgeMs) {
          this.maxObservedQueueAgeMs = oldestPendingAgeMs;
        }
      }
    }
  }

  private recordLatencySample(metadata: Record<string, unknown>): void {
    const latencyMs =
      readFiniteNonNegativeNumber(metadata, 'durationMs') ??
      readFiniteNonNegativeNumber(metadata, 'latencyMs');
    if (latencyMs === null) {
      return;
    }
    if (this.latencySamples.length >= this.maxEntries) {
      this.latencySamples.shift();
    }
    this.latencySamples.push(latencyMs);
  }

  private recordCacheMetrics(metadata: Record<string, unknown>): void {
    const source =
      readString(metadata, 'cacheStatus') ??
      readString(metadata, 'freshnessSource') ??
      readString(metadata, 'source');
    const normalizedSource = source !== null ? source.toLowerCase() : null;

    if (normalizedSource === 'cache' || readBoolean(metadata, 'cacheHit') === true) {
      this.cacheHits += 1;
    } else if (normalizedSource === 'index' || readBoolean(metadata, 'indexHit') === true) {
      this.indexHits += 1;
    } else if (normalizedSource === 'live' || readBoolean(metadata, 'liveHit') === true) {
      this.liveHits += 1;
    }

    const cacheControl = readString(metadata, 'cacheControl');
    const hasNoStoreHeader =
      cacheControl !== null && cacheControl.toLowerCase().includes('no-store');
    if (readBoolean(metadata, 'noStore') === true || hasNoStoreHeader) {
      this.noStoreCount += 1;
    }
  }
}

export function createDefaultObservabilitySink(
  options: ManagedObservabilitySinkOptions = {},
): ManagedObservabilitySink {
  return new ManagedObservabilitySink(options);
}

export function getActiveTelemetryHealthSnapshot(): TelemetryHealthSnapshot | null {
  const activeSink = getObservabilitySink();
  if (activeSink instanceof ManagedObservabilitySink) {
    return activeSink.getTelemetryHealthSnapshot();
  }
  return null;
}
