import {
  BETA_ID_TTL_MS,
  getOrRotateBetaId,
  isBetaTelemetryOptedIn,
  reportBetaProductEvent,
  reportError,
  reportEvent,
  reportTechnicalHealthEvent,
  sanitizeTelemetryPayload,
  sanitizeTelemetryString,
  setBetaTelemetryOptIn,
  setObservabilitySink,
  type ObservabilitySink,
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
});
