import {
  BETA_ID_TTL_MS,
  ManagedObservabilitySink,
  createDefaultObservabilitySink,
  getActiveTelemetryHealthSnapshot,
  getOrRotateBetaId,
  hydrateBetaTelemetryOptIn,
  isBetaTelemetryOptedIn,
  persistBetaTelemetryOptIn,
  reportBetaProductEvent,
  reportError,
  reportEvent,
  reportTechnicalHealthEvent,
  sanitizeTelemetryPayload,
  sanitizeTelemetryString,
  setBetaTelemetryOptIn,
  setObservabilitySink,
  type ObservabilitySink,
  type TelemetryPreferenceStorage,
} from './index';

describe('observability sanitizer and telemetry', () => {
  afterEach(() => {
    jest.useRealTimers();
    setBetaTelemetryOptIn(false);
    setObservabilitySink(null);
  });

  it('redacts sensitive keys while preserving non-PII diagnostic fields', () => {
    const result = sanitizeTelemetryPayload({
      scopeType: 'user',
      errorKind: 'network',
      email: 'alice@example.com',
      privateNote: 'Spoiler chapter 42',
      private_note: 'Another note',
      password: 'super-secret-password',
      token: 'tok_123',
      accessToken: 'acc_123',
      refreshToken: 'ref_123',
      authorization: 'Bearer secret_value',
      cookie: 'session=abc',
      query: 'attack on titan',
      searchQuery: 'one piece',
      rawQuery: 'naruto',
      secret: 's3cr3t',
      apiKey: 'key_123',
      handle: 'alice_01',
      userId: 'user-uuid-1',
      user_id: 'user-uuid-2',
      scopeId: 'user:12345678-1234-4123-8123-1234567890ab',
      scope_id: 'guest',
      displayName: 'Alice Smith',
      display_name: 'Alice',
      bio: 'Manga reader',
      note: 'Secret note',
      title: 'Hidden Title',
      mediaTitle: 'Secret Media',
      snapshotTitle: 'Snapshot Media',
      code: 'oauth-code-123',
      token_hash: 'hash_abc',
      tokenHash: 'hash_def',
      statusToken: 'st_123',
      status_token: 'st_456',
      nested: {
        email: 'nested@example.com',
        query: 'hidden search',
        retryCount: 2,
      },
    });

    expect(result).toEqual({
      scopeType: 'user',
      errorKind: 'network',
      email: '[REDACTED]',
      privateNote: '[REDACTED]',
      private_note: '[REDACTED]',
      password: '[REDACTED]',
      token: '[REDACTED]',
      accessToken: '[REDACTED]',
      refreshToken: '[REDACTED]',
      authorization: '[REDACTED]',
      cookie: '[REDACTED]',
      query: '[REDACTED]',
      searchQuery: '[REDACTED]',
      rawQuery: '[REDACTED]',
      secret: '[REDACTED]',
      apiKey: '[REDACTED]',
      handle: '[REDACTED]',
      userId: '[REDACTED]',
      user_id: '[REDACTED]',
      scopeId: '[REDACTED]',
      scope_id: '[REDACTED]',
      displayName: '[REDACTED]',
      display_name: '[REDACTED]',
      bio: '[REDACTED]',
      note: '[REDACTED]',
      title: '[REDACTED]',
      mediaTitle: '[REDACTED]',
      snapshotTitle: '[REDACTED]',
      code: '[REDACTED]',
      token_hash: '[REDACTED]',
      tokenHash: '[REDACTED]',
      statusToken: '[REDACTED]',
      status_token: '[REDACTED]',
      nested: {
        email: '[REDACTED]',
        query: '[REDACTED]',
        retryCount: 2,
      },
    });
  });

  it('redacts JWT tokens, emails, user UUID scopes, and sensitive URL params in strings and Errors', () => {
    const jwt = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature123';
    const error = new Error(
      `Failed for bob@example.org in user:12345678-1234-4123-8123-1234567890ab with token ${jwt}`,
    );

    const sanitized = sanitizeTelemetryPayload({
      message: `Contact support@mangux.app with ${jwt}`,
      callbackUrl:
        'mangux-staging://auth/callback?code=pkce_secret&token_hash=th_123&type=magiclink#access_token=acc_999&refresh_token=ref_888',
      scopeText: 'Failed sync for user:abcdef01-2345-6789-abcd-ef0123456789',
      error,
      items: [`user@test.io`, `Bearer abc.def.ghi`],
    });

    expect(sanitized).toEqual({
      message: 'Contact [REDACTED] with [REDACTED]',
      callbackUrl:
        'mangux-staging://auth/callback?code=[REDACTED]&token_hash=[REDACTED]&type=magiclink#access_token=[REDACTED]&refresh_token=[REDACTED]',
      scopeText: 'Failed sync for [REDACTED]',
      error: {
        name: 'Error',
        message: 'Failed for [REDACTED] in [REDACTED] with token [REDACTED]',
      },
      items: ['[REDACTED]', 'Bearer [REDACTED]'],
    });
    expect(
      sanitizeTelemetryString('https://mangux.app/auth/callback?code=abc123&next=/home'),
    ).toBe('https://mangux.app/auth/callback?code=[REDACTED]&next=/home');
  });

  it('handles circular references safely', () => {
    const circular: Record<string, unknown> = { scopeType: 'guest' };
    circular['self'] = circular;

    expect(sanitizeTelemetryPayload(circular)).toEqual({
      scopeType: 'guest',
      self: '[CIRCULAR]',
    });
  });

  it('forwards sanitized payloads to the configured sink and never throws if sink throws', () => {
    const capturedErrors: Array<{
      context: string;
      error: unknown;
      metadata: Record<string, unknown> | undefined;
    }> = [];
    const capturedEvents: Array<{
      name: string;
      metadata: Record<string, unknown> | undefined;
    }> = [];

    const sink: ObservabilitySink = {
      captureError: (context, error, metadata) => {
        capturedErrors.push({ context, error, metadata });
      },
      captureEvent: (name, metadata) => {
        capturedEvents.push({ name, metadata });
      },
    };

    setObservabilitySink(sink);

    reportError(
      'auth.signIn for alice@example.com',
      new Error('JWT eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYXV0aCJ9.sig failed'),
      {
        errorKind: 'unauthorized',
        email: 'alice@example.com',
        searchQuery: 'secret manga',
      },
    );

    reportEvent('catalog.search', {
      scopeType: 'guest',
      query: 'demon slayer',
      privateNote: 'private',
    });

    expect(capturedErrors).toEqual([
      {
        context: 'auth.signIn for [REDACTED]',
        error: {
          name: 'Error',
          message: 'JWT [REDACTED] failed',
        },
        metadata: {
          errorKind: 'unauthorized',
          email: '[REDACTED]',
          searchQuery: '[REDACTED]',
        },
      },
    ]);

    expect(capturedEvents).toEqual([
      {
        name: 'catalog.search',
        metadata: {
          scopeType: 'guest',
          query: '[REDACTED]',
          privateNote: '[REDACTED]',
        },
      },
    ]);

    setObservabilitySink({
      captureError: () => {
        throw new Error('sink failure');
      },
      captureEvent: () => {
        throw new Error('sink failure');
      },
    });

    expect(() => reportError('storage.open', new Error('boom'))).not.toThrow();
    expect(() => reportEvent('app.ready')).not.toThrow();
  });

  it('defaults beta telemetry opt-in to false, no-ops when opted out, and rotates/clears betaId', () => {
    const capturedEvents: Array<{
      name: string;
      metadata: Record<string, unknown> | undefined;
    }> = [];

    setObservabilitySink({
      captureError: () => undefined,
      captureEvent: (name, metadata) => {
        capturedEvents.push({ name, metadata });
      },
    });

    expect(isBetaTelemetryOptedIn()).toBe(false);
    expect(getOrRotateBetaId(1_000_000)).toBeNull();

    reportBetaProductEvent('first_track', { mediaKind: 'anime' });
    reportTechnicalHealthEvent('sync', { errorKind: 'network' });
    expect(capturedEvents).toEqual([]);

    setBetaTelemetryOptIn(true);
    expect(isBetaTelemetryOptedIn()).toBe(true);

    const t0 = 1_700_000_000_000;
    jest.useFakeTimers();
    jest.setSystemTime(t0);
    const firstBetaId = getOrRotateBetaId(t0);
    expect(typeof firstBetaId).toBe('string');
    expect(getOrRotateBetaId(t0 + BETA_ID_TTL_MS - 1)).toBe(firstBetaId);

    reportBetaProductEvent(
      'first_local_progress',
      {
        mediaKind: 'manga',
        scopeId: 'user:12345678-1234-4123-8123-1234567890ab',
        title: 'Secret Manga Title',
      },
      t0 + 1000,
    );
    reportTechnicalHealthEvent('catalog', 'search_failed', {
      statusCode: 503,
      query: 'user search query',
      url: 'https://mangux.app/auth/callback?code=secret123',
    });

    expect(capturedEvents).toHaveLength(2);
    expect(capturedEvents[0]).toEqual({
      name: 'beta.first_local_progress',
      metadata: {
        mediaKind: 'manga',
        scopeId: '[REDACTED]',
        title: '[REDACTED]',
        betaId: firstBetaId,
      },
    });
    expect(capturedEvents[1]?.name).toBe('health.catalog.search_failed');
    expect(capturedEvents[1]?.metadata).toEqual({
      domain: 'catalog',
      statusCode: 503,
      query: '[REDACTED]',
      url: 'https://mangux.app/auth/callback?code=[REDACTED]',
      betaId: firstBetaId,
    });

    const rotatedBetaId = getOrRotateBetaId(t0 + BETA_ID_TTL_MS);
    expect(typeof rotatedBetaId).toBe('string');
    expect(rotatedBetaId).not.toBe(firstBetaId);

    setBetaTelemetryOptIn(false);
    expect(isBetaTelemetryOptedIn()).toBe(false);
    expect(getOrRotateBetaId(t0 + BETA_ID_TTL_MS + 10)).toBeNull();

    setBetaTelemetryOptIn(true);
    const afterReOptIn = getOrRotateBetaId(t0 + BETA_ID_TTL_MS + 20);
    expect(typeof afterReOptIn).toBe('string');
    expect(afterReOptIn).not.toBe(rotatedBetaId);

    reportBetaProductEvent('repeat_progress_day_bucket', { dayBucket: '2026-11-26' });
    expect(capturedEvents).toHaveLength(3);

    setBetaTelemetryOptIn(false);
    reportBetaProductEvent('first_track', { mediaKind: 'movie' });
    reportTechnicalHealthEvent('auth', { errorKind: 'timeout' });
    expect(capturedEvents).toHaveLength(3);
  });

  it('tracks bounded ring buffer, live health metrics, cache usage, and sync queue age in ManagedObservabilitySink', () => {
    const sink = createDefaultObservabilitySink({
      maxEntries: 5,
      endpointUrl: null,
      now: () => 1_700_000_000_000,
    });
    setObservabilitySink(sink);
    setBetaTelemetryOptIn(true);

    expect(getActiveTelemetryHealthSnapshot()).not.toBeNull();

    reportTechnicalHealthEvent('catalog', 'request_completed', {
      durationMs: 100,
      cacheStatus: 'cache',
      ok: true,
    });
    reportTechnicalHealthEvent('catalog', 'request_completed', {
      durationMs: 200,
      cacheStatus: 'index',
      ok: true,
    });
    reportTechnicalHealthEvent('catalog', 'api_latency', {
      durationMs: 400,
      cacheStatus: 'live',
      cacheControl: 'no-store, max-age=0',
    });
    reportTechnicalHealthEvent('catalog', 'request_completed', {
      durationMs: 300,
      statusCode: 503,
      ok: false,
      noStore: true,
    });
    reportTechnicalHealthEvent('sync', 'queue_metrics', {
      pendingCount: 3,
      failedCount: 1,
      conflictCount: 2,
      oldestPendingAgeMs: 45_000,
    });
    reportTechnicalHealthEvent('sync', 'queue_metrics', {
      pendingCount: 1,
      failedCount: 0,
      conflictCount: 0,
      oldestPendingAgeMs: 12_000,
    });
    reportTechnicalHealthEvent('sync', 'cycle_completed', {
      status: 'completed',
      durationMs: 85,
      failureCount: 0,
      conflictCount: 0,
      failedCount: 0,
    });
    reportError('sync.cycle', new Error('Network error for alice@example.com'), {
      status: 'networkError',
      errorKind: 'network',
      scopeId: 'user:12345678-1234-4123-8123-1234567890ab',
    });

    const records = sink.getBufferedRecords();
    expect(records).toHaveLength(5);
    const lastRecord = records[records.length - 1];
    expect(lastRecord?.kind).toBe('error');
    if (lastRecord?.kind === 'error') {
      expect(lastRecord.error).toEqual({
        name: 'Error',
        message: 'Network error for [REDACTED]',
      });
      expect(lastRecord.metadata).toEqual({
        status: 'networkError',
        errorKind: 'network',
        scopeId: '[REDACTED]',
      });
    }

    const snapshot = getActiveTelemetryHealthSnapshot();
    expect(snapshot).not.toBeNull();
    if (snapshot !== null) {
      expect(snapshot.totalRequests).toBe(5);
      expect(snapshot.errorCount).toBe(2);
      expect(snapshot.errorRate).toBeCloseTo(0.4);
      expect(snapshot.bufferedEntryCount).toBe(5);
      expect(snapshot.pendingTransportCount).toBe(0);
      expect(snapshot.apiLatencySamples).toEqual({
        count: 4,
        avgMs: 250,
        p95Ms: 400,
        maxMs: 400,
      });
      expect(snapshot.cacheUsage).toEqual({
        cacheHits: 1,
        indexHits: 1,
        liveHits: 1,
        noStoreCount: 2,
        cacheHitRatio: 2 / 3,
      });
      expect(snapshot.syncQueue).toEqual({
        lastPendingCount: 1,
        lastFailedCount: 0,
        lastConflictCount: 0,
        lastOldestPendingAgeMs: 12_000,
        maxObservedQueueAgeMs: 45_000,
      });
    }

    sink.dispose();
  });

  it('batches and flushes sanitized records asynchronously over HTTP and tolerates transport failures', async () => {
    const sentBodies: Array<{ readonly url: string; readonly body: string }> = [];
    const fetchMock: typeof fetch = async (input, init) => {
      sentBodies.push({
        url: String(input),
        body: typeof init?.body === 'string' ? init.body : '',
      });
      return new Response(null, { status: 202 });
    };

    const sink = new ManagedObservabilitySink({
      endpointUrl: 'https://telemetry.mangux.app/ingest',
      batchSize: 2,
      flushIntervalMs: 0,
      fetchImpl: fetchMock,
    });
    setObservabilitySink(sink);

    reportEvent('catalog.search', { query: 'attack on titan', scopeType: 'guest' });
    expect(sink.getPendingTransportCount()).toBe(1);

    reportError('auth.callback', new Error('token=secret_123'), {
      email: 'bob@example.com',
      errorKind: 'validation',
    });

    await sink.flush();
    expect(sink.getPendingTransportCount()).toBe(0);
    expect(sentBodies).toHaveLength(1);
    const parsedBody: unknown = JSON.parse(sentBodies[0]?.body ?? '{}');
    expect(parsedBody).toMatchObject({
      records: [
        {
          kind: 'event',
          name: 'catalog.search',
          metadata: {
            query: '[REDACTED]',
            scopeType: 'guest',
          },
        },
        {
          kind: 'error',
          context: 'auth.callback',
          metadata: {
            email: '[REDACTED]',
            errorKind: 'validation',
          },
        },
      ],
    });
    sink.dispose();

    const failingSink = new ManagedObservabilitySink({
      endpointUrl: 'https://telemetry.mangux.app/ingest',
      batchSize: 10,
      flushIntervalMs: 0,
      fetchImpl: async () => {
        throw new Error('offline');
      },
    });
    failingSink.captureEvent('app.ready', { ok: true });
    await expect(failingSink.flush()).resolves.toBeUndefined();
    failingSink.dispose();
  });

  it('persists and hydrates beta telemetry opt-in safely without overwriting newer explicit toggles', async () => {
    const memoryMap = new Map<string, string>();
    const storage: TelemetryPreferenceStorage = {
      getItem: async (key) => memoryMap.get(key) ?? null,
      setItem: async (key, value) => {
        memoryMap.set(key, value);
      },
    };

    await persistBetaTelemetryOptIn(true, storage);
    setBetaTelemetryOptIn(false);
    expect(isBetaTelemetryOptedIn()).toBe(false);

    const hydratedTrue = await hydrateBetaTelemetryOptIn(storage);
    expect(hydratedTrue).toBe(true);
    expect(isBetaTelemetryOptedIn()).toBe(true);

    await persistBetaTelemetryOptIn(false, storage);
    const hydratedFalse = await hydrateBetaTelemetryOptIn(storage);
    expect(hydratedFalse).toBe(false);
    expect(isBetaTelemetryOptedIn()).toBe(false);

    const releaseHandle: { resolve: ((value: string | null) => void) | null } = {
      resolve: null,
    };
    const delayedStorage: TelemetryPreferenceStorage = {
      getItem: () =>
        new Promise<string | null>((resolve) => {
          releaseHandle.resolve = resolve;
        }),
      setItem: async () => undefined,
    };

    const pendingHydration = hydrateBetaTelemetryOptIn(delayedStorage);
    setBetaTelemetryOptIn(true);
    releaseHandle.resolve?.('false');
    await pendingHydration;
    expect(isBetaTelemetryOptedIn()).toBe(true);

    const throwingStorage: TelemetryPreferenceStorage = {
      getItem: async () => {
        throw new Error('storage read failed');
      },
      setItem: async () => {
        throw new Error('storage write failed');
      },
    };
    await expect(persistBetaTelemetryOptIn(false, throwingStorage)).resolves.toBeUndefined();
    await expect(hydrateBetaTelemetryOptIn(throwingStorage)).resolves.toBe(true);
    await expect(hydrateBetaTelemetryOptIn()).resolves.toBe(true);
  });
});
