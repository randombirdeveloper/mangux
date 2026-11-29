import { createAppError, type AppError } from '@/types';

import type { AuthCallbackType, ParsedAuthCallback } from './callback';

export interface AuthSession {
  readonly userId: string;
  readonly email: string | null;
  readonly rememberMe: boolean;
  readonly expiresAt: string | null;
}

export type AuthBootstrapResult =
  | {
      readonly status: 'authenticated';
      readonly session: AuthSession;
    }
  | {
      readonly status: 'guest';
    }
  | {
      readonly status: 'reauthRequired';
      readonly error: AppError;
    }
  | {
      readonly status: 'networkError';
      readonly session: AuthSession | null;
      readonly error: AppError;
    };

export type AuthActionResult<T = void> =
  | {
      readonly ok: true;
      readonly data: T;
    }
  | {
      readonly ok: false;
      readonly error: AppError;
    };

export type OAuthProviderId = 'google' | 'facebook' | 'apple' | 'discord';

export interface SignInInput {
  readonly email: string;
  readonly password: string;
  readonly rememberMe: boolean;
}

export interface SignInWithOAuthInput {
  readonly provider: OAuthProviderId;
  readonly rememberMe: boolean;
  readonly redirectTo?: string | undefined;
}

export interface SignUpInput {
  readonly email: string;
  readonly password: string;
  readonly redirectTo?: string | undefined;
  readonly birthDate?: string | undefined;
}

export interface AgePolicySnapshot {
  readonly birthDate: string | null;
  readonly isAdult: boolean;
  readonly requiresBirthDate: boolean;
  readonly safeMode: boolean;
  readonly safeModeLocked: boolean;
}

export interface SignUpOutcome {
  readonly session: AuthSession | null;
  readonly verificationRequired: boolean;
  readonly email: string;
}

export interface VerifyCallbackInput {
  readonly callback: ParsedAuthCallback;
}

export interface VerifyCallbackOutcome {
  readonly type: AuthCallbackType;
  readonly session: AuthSession | null;
  readonly requiresPasswordUpdate: boolean;
}

export type AuthStateChangeEvent =
  | {
      readonly kind: 'signedIn';
      readonly session: AuthSession;
    }
  | {
      readonly kind: 'tokenRefreshed';
      readonly session: AuthSession;
    }
  | {
      readonly kind: 'signedOut';
    }
  | {
      readonly kind: 'reauthRequired';
      readonly error: AppError;
    }
  | {
      readonly kind: 'passwordRecovery';
      readonly session: AuthSession | null;
    };

export interface AuthRepository {
  bootstrap(): Promise<AuthBootstrapResult>;
  getCurrentSession(): Promise<AuthSession | null>;
  signInWithPassword(input: SignInInput): Promise<AuthActionResult<AuthSession>>;
  signInWithOAuth(input: SignInWithOAuthInput): Promise<AuthActionResult<AuthSession>>;
  signUpWithPassword(input: SignUpInput): Promise<AuthActionResult<SignUpOutcome>>;
  resendVerification(email: string, redirectTo?: string): Promise<AuthActionResult<void>>;
  requestPasswordReset(email: string, redirectTo?: string): Promise<AuthActionResult<void>>;
  updatePassword(newPassword: string): Promise<AuthActionResult<void>>;
  verifyCallback(input: VerifyCallbackInput): Promise<AuthActionResult<VerifyCallbackOutcome>>;
  getAgePolicy(): Promise<AuthActionResult<AgePolicySnapshot>>;
  setBirthDate(birthDate: string): Promise<AuthActionResult<AgePolicySnapshot>>;
  setSafeMode(safeMode: boolean): Promise<AuthActionResult<AgePolicySnapshot>>;
  signOut(): Promise<AuthActionResult<void>>;
  setRememberMe(enabled: boolean): Promise<void>;
  isRememberMeEnabled(): boolean;
  startAutoRefresh(): void;
  stopAutoRefresh(): void;
  subscribeAuthChanges(listener: (event: AuthStateChangeEvent) => void): () => void;
  clearAuthStorage(): Promise<void>;
}

function readErrorProperty(error: unknown, key: string): unknown {
  if (typeof error !== 'object' || error === null || !(key in error)) {
    return undefined;
  }
  return Reflect.get(error, key);
}

export function classifyAuthError(error: unknown): AppError {
  const rawMessage =
    error instanceof Error
      ? error.message
      : typeof readErrorProperty(error, 'message') === 'string'
        ? String(readErrorProperty(error, 'message'))
        : '';
  const rawCode =
    typeof readErrorProperty(error, 'code') === 'string'
      ? String(readErrorProperty(error, 'code'))
      : '';
  const rawStatus =
    typeof readErrorProperty(error, 'status') === 'number'
      ? Number(readErrorProperty(error, 'status'))
      : null;

  const combined = `${rawCode} ${rawMessage}`.toLowerCase();

  if (
    combined.includes('network') ||
    combined.includes('failed to fetch') ||
    combined.includes('fetch failed') ||
    combined.includes('offline') ||
    combined.includes('econnrefused') ||
    combined.includes('enotfound') ||
    combined.includes('socket')
  ) {
    return createAppError({
      kind: 'network',
      messageKey: 'errors:network',
      retryable: true,
    });
  }

  if (combined.includes('timeout') || combined.includes('timed out')) {
    return createAppError({
      kind: 'timeout',
      messageKey: 'errors:timeout',
      retryable: true,
    });
  }

  if (rawStatus === 429 || combined.includes('rate limit') || combined.includes('too many')) {
    return createAppError({
      kind: 'rateLimited',
      messageKey: 'errors:rateLimited',
      retryAfterSeconds: null,
      retryable: true,
    });
  }

  if (
    combined.includes('refresh_token_not_found') ||
    combined.includes('invalid refresh token') ||
    combined.includes('session_not_found') ||
    combined.includes('jwt expired') ||
    combined.includes('otp_expired') ||
    combined.includes('reauth') ||
    combined.includes('keychain') ||
    combined.includes('storage unreadable')
  ) {
    return createAppError({
      kind: 'reauthRequired',
      messageKey: 'errors:reauthRequired',
      retryable: false,
    });
  }

  if (
    rawStatus === 401 ||
    rawStatus === 403 ||
    combined.includes('invalid login credentials') ||
    combined.includes('invalid_credentials') ||
    combined.includes('unauthorized') ||
    combined.includes('email not confirmed')
  ) {
    return createAppError({
      kind: 'unauthorized',
      messageKey: 'errors:unauthorized',
      retryable: false,
    });
  }

  if (combined.includes('invalid_birth_date')) {
    return createAppError({
      kind: 'validation',
      messageKey: 'errors:validation',
      field: 'birthDate',
      retryable: false,
    });
  }

  if (rawStatus === 400 || rawStatus === 422 || combined.includes('validation')) {
    return createAppError({
      kind: 'validation',
      messageKey: 'errors:validation',
      field: null,
      retryable: false,
    });
  }

  return createAppError({
    kind: 'unknown',
    messageKey: 'errors:unknown',
    retryable: true,
  });
}
