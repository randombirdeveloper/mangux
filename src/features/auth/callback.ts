import { z } from 'zod';

import { createAppError, type AppError } from '@/types';

export const authCallbackTypeSchema = z.enum([
  'signup',
  'recovery',
  'magiclink',
  'email_change',
  'oauth',
]);
export type AuthCallbackType = z.infer<typeof authCallbackTypeSchema>;

export const authCallbackParamsSchema = z.object({
  type: z.string().optional(),
  code: z.string().optional(),
  token_hash: z.string().optional(),
  access_token: z.string().optional(),
  refresh_token: z.string().optional(),
  error: z.string().optional(),
  error_code: z.string().optional(),
  error_description: z.string().optional(),
  returnTo: z.string().optional(),
});

export type RawAuthCallbackParams = z.infer<typeof authCallbackParamsSchema>;

export interface ParsedAuthCallback {
  readonly type: AuthCallbackType;
  readonly code: string | null;
  readonly tokenHash: string | null;
  readonly accessToken: string | null;
  readonly refreshToken: string | null;
  readonly returnTo: string | null;
  readonly dedupeKey: string;
}

export type AuthCallbackRecoveryAction = 'requestNewLink' | 'backToSignIn' | 'retry';

export type ParseAuthCallbackResult =
  | {
      readonly ok: true;
      readonly callback: ParsedAuthCallback;
    }
  | {
      readonly ok: false;
      readonly reason: 'expired' | 'replayed' | 'malformed';
      readonly callbackType: AuthCallbackType | null;
      readonly recoveryAction: AuthCallbackRecoveryAction;
      readonly error: AppError;
    };

function normalizeOptionalString(value: string | undefined): string | null {
  if (value === undefined) {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function sanitizeInternalReturnRoute(rawRoute: string | null | undefined): string | null {
  if (rawRoute === null || rawRoute === undefined) {
    return null;
  }
  const trimmed = rawRoute.trim();
  if (trimmed.length === 0) {
    return null;
  }
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('://')) {
    return null;
  }
  return trimmed;
}

function classifyCallbackErrorReason(
  errorCode: string | null,
  errorValue: string | null,
  errorDescription: string | null,
): 'expired' | 'replayed' | 'malformed' {
  const combined = `${errorCode ?? ''} ${errorValue ?? ''} ${errorDescription ?? ''}`.toLowerCase();
  if (
    combined.includes('flow_state_not_found') ||
    combined.includes('already_used') ||
    combined.includes('already used') ||
    combined.includes('token_already_used') ||
    combined.includes('replayed') ||
    combined.includes('already_confirmed') ||
    combined.includes('already confirmed')
  ) {
    return 'replayed';
  }
  if (
    combined.includes('expired') ||
    combined.includes('otp_expired') ||
    combined.includes('access_denied') ||
    combined.includes('token')
  ) {
    return 'expired';
  }
  return 'malformed';
}

function extractParamsFromQueryString(segment: string): Record<string, string> {
  const result: Record<string, string> = {};
  const cleaned = segment.replace(/^[?#]/, '');
  if (cleaned.length === 0) {
    return result;
  }
  const pairs = cleaned.split('&');
  for (const pair of pairs) {
    if (pair.length === 0) {
      continue;
    }
    const separatorIndex = pair.indexOf('=');
    const rawKey = separatorIndex >= 0 ? pair.slice(0, separatorIndex) : pair;
    const rawValue = separatorIndex >= 0 ? pair.slice(separatorIndex + 1) : '';
    try {
      const key = decodeURIComponent(rawKey.replace(/\+/g, ' '));
      const value = decodeURIComponent(rawValue.replace(/\+/g, ' '));
      if (key.length > 0) {
        result[key] = value;
      }
    } catch {
      continue;
    }
  }
  return result;
}

export function extractRawCallbackParamsFromUrl(rawUrl: string): Record<string, string> {
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0) {
    return {};
  }
  const hashIndex = trimmed.indexOf('#');
  const beforeHash = hashIndex >= 0 ? trimmed.slice(0, hashIndex) : trimmed;
  const hashPart = hashIndex >= 0 ? trimmed.slice(hashIndex + 1) : '';
  const queryIndex = beforeHash.indexOf('?');
  const queryPart = queryIndex >= 0 ? beforeHash.slice(queryIndex + 1) : '';

  const fromQuery = extractParamsFromQueryString(queryPart);
  const fromHash = extractParamsFromQueryString(hashPart);
  return {
    ...fromQuery,
    ...fromHash,
  };
}

export function parseAuthCallbackParams(
  rawParams: Record<string, string | undefined>,
): ParseAuthCallbackResult {
  const parsedParams = authCallbackParamsSchema.safeParse(rawParams);
  if (!parsedParams.success) {
    return {
      ok: false,
      reason: 'malformed',
      callbackType: null,
      recoveryAction: 'backToSignIn',
      error: createAppError({
        kind: 'validation',
        messageKey: 'auth:callback.expiredTitle',
        field: null,
        retryable: false,
      }),
    };
  }

  const data = parsedParams.data;
  const rawType = normalizeOptionalString(data.type);
  const parsedType =
    rawType !== null ? authCallbackTypeSchema.safeParse(rawType.toLowerCase()) : null;
  const explicitCallbackType: AuthCallbackType | null =
    parsedType !== null && parsedType.success ? parsedType.data : null;

  const errorCode = normalizeOptionalString(data.error_code);
  const errorValue = normalizeOptionalString(data.error);
  const errorDescription = normalizeOptionalString(data.error_description);

  if (errorCode !== null || errorValue !== null || errorDescription !== null) {
    const reason = classifyCallbackErrorReason(errorCode, errorValue, errorDescription);
    return {
      ok: false,
      reason,
      callbackType: explicitCallbackType,
      recoveryAction: reason === 'expired' ? 'requestNewLink' : 'backToSignIn',
      error:
        reason === 'expired'
          ? createAppError({
              kind: 'reauthRequired',
              messageKey: 'auth:callback.expiredBody',
              retryable: false,
            })
          : reason === 'replayed'
            ? createAppError({
                kind: 'conflict',
                messageKey: 'auth:callback.replayedBody',
                field: 'token',
                serverRevision: 0,
                retryable: false,
              })
            : createAppError({
                kind: 'validation',
                messageKey: 'auth:callback.expiredBody',
                field: null,
                retryable: false,
              }),
    };
  }

  const code = normalizeOptionalString(data.code);
  const tokenHash = normalizeOptionalString(data.token_hash);
  const accessToken = normalizeOptionalString(data.access_token);
  const refreshToken = normalizeOptionalString(data.refresh_token);
  const returnTo = sanitizeInternalReturnRoute(data.returnTo);

  const callbackType: AuthCallbackType | null =
    explicitCallbackType !== null
      ? explicitCallbackType
      : rawType === null && (code !== null || accessToken !== null)
        ? 'oauth'
        : null;

  if (callbackType === null) {
    return {
      ok: false,
      reason: 'malformed',
      callbackType: null,
      recoveryAction: 'backToSignIn',
      error: createAppError({
        kind: 'validation',
        messageKey: 'auth:callback.expiredTitle',
        field: 'type',
        retryable: false,
      }),
    };
  }

  const hasTokenPair = accessToken !== null && refreshToken !== null;
  if (code === null && tokenHash === null && !hasTokenPair) {
    return {
      ok: false,
      reason: 'malformed',
      callbackType,
      recoveryAction: 'requestNewLink',
      error: createAppError({
        kind: 'validation',
        messageKey: 'auth:callback.expiredBody',
        field: 'token',
        retryable: false,
      }),
    };
  }

  const credentialFingerprint =
    code !== null
      ? `code:${code}`
      : tokenHash !== null
        ? `hash:${tokenHash}`
        : `session:${accessToken ?? ''}`;

  return {
    ok: true,
    callback: {
      type: callbackType,
      code,
      tokenHash,
      accessToken: hasTokenPair ? accessToken : null,
      refreshToken: hasTokenPair ? refreshToken : null,
      returnTo,
      dedupeKey: `${callbackType}::${credentialFingerprint}`,
    },
  };
}

export function parseAuthCallbackUrl(rawUrl: string): ParseAuthCallbackResult {
  const params = extractRawCallbackParamsFromUrl(rawUrl);
  return parseAuthCallbackParams(params);
}

export interface DeduplicatedCallbackRun<T> {
  readonly deduplicated: boolean;
  readonly result: T;
}

const retryableErrorOutcomeSchema = z.object({
  ok: z.literal(false),
  error: z.object({
    retryable: z.literal(true),
  }),
});

function shouldCacheCallbackOutcome(result: unknown): boolean {
  return !retryableErrorOutcomeSchema.safeParse(result).success;
}

export class CallbackDeduplicator<T> {
  private readonly completed = new Map<string, T>();
  private readonly inFlight = new Map<string, Promise<T>>();

  public async run(key: string, executor: () => Promise<T>): Promise<DeduplicatedCallbackRun<T>> {
    const existingResult = this.completed.get(key);
    if (existingResult !== undefined) {
      return {
        deduplicated: true,
        result: existingResult,
      };
    }

    const activePromise = this.inFlight.get(key);
    if (activePromise !== undefined) {
      const result = await activePromise;
      return {
        deduplicated: true,
        result,
      };
    }

    const executionPromise = executor();
    this.inFlight.set(key, executionPromise);
    try {
      const result = await executionPromise;
      if (shouldCacheCallbackOutcome(result)) {
        this.completed.set(key, result);
      }
      return {
        deduplicated: false,
        result,
      };
    } finally {
      this.inFlight.delete(key);
    }
  }

  public hasProcessed(key: string): boolean {
    return this.completed.has(key);
  }

  public clear(): void {
    this.completed.clear();
    this.inFlight.clear();
  }
}
