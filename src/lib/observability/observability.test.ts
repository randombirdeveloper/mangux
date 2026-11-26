import {
  reportError,
  reportEvent,
  sanitizeTelemetryPayload,
  setObservabilitySink,
  type ObservabilitySink,
} from './index';

describe('observability sanitizer and telemetry', () => {
  afterEach(() => {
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
      nested: {
        email: '[REDACTED]',
        query: '[REDACTED]',
        retryCount: 2,
      },
    });
  });

  it('redacts JWT tokens and email addresses inside strings and Error messages', () => {
    const jwt = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature123';
    const error = new Error(`Failed for bob@example.org with token ${jwt}`);

    const sanitized = sanitizeTelemetryPayload({
      message: `Contact support@mangux.app with ${jwt}`,
      error,
      items: [`user@test.io`, `Bearer abc.def.ghi`],
    });

    expect(sanitized).toEqual({
      message: 'Contact [REDACTED] with [REDACTED]',
      error: {
        name: 'Error',
        message: 'Failed for [REDACTED] with token [REDACTED]',
      },
      items: ['[REDACTED]', 'Bearer [REDACTED]'],
    });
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
});
