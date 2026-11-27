import { z } from 'zod';

import { getAppConfig } from '@/lib/config';
import {
  RememberMeStorageAdapter,
  getSharedAuthStorage,
  getSupabaseClient,
  type StorageErrorReason,
  type TypedSupabaseClient,
} from '@/lib/supabase';
import { createAppError, type AppError } from '@/types';

import {
  classifyAuthError,
  type AuthActionResult,
  type AuthBootstrapResult,
  type AuthRepository,
  type AuthSession,
  type AuthStateChangeEvent,
  type SignInInput,
  type SignUpInput,
  type SignUpOutcome,
  type VerifyCallbackInput,
  type VerifyCallbackOutcome,
} from './repository';

const LOCAL_SESSION_STORAGE_KEY = 'mangux_local_auth_session_v1';

const persistedLocalSessionSchema = z.object({
  userId: z.string().min(1),
  email: z.string().nullable(),
  rememberMe: z.boolean(),
  expiresAt: z.string().nullable(),
});

function toAuthSession(
  rawSession: {
    readonly user: { readonly id: string; readonly email?: string | undefined };
    readonly expires_at?: number | undefined;
  },
  rememberMe: boolean,
): AuthSession {
  const expiresAt =
    typeof rawSession.expires_at === 'number'
      ? new Date(rawSession.expires_at * 1000).toISOString()
      : null;
  return {
    userId: rawSession.user.id,
    email: rawSession.user.email ?? null,
    rememberMe,
    expiresAt,
  };
}

function buildAuthEventSignature(
  event: AuthStateChangeEvent,
  accessToken?: string,
): string {
  if (event.kind === 'signedOut') {
    return 'signedOut::';
  }
  if (event.kind === 'reauthRequired') {
    return `reauthRequired:${event.error.kind}:`;
  }
  const userId = event.session?.userId ?? '';
  return `${event.kind}:${userId}:${accessToken ?? ''}`;
}

function classifyVerifyCallbackError(error: unknown): AppError {
  const baseError = classifyAuthError(error);
  if (baseError.kind === 'network' || baseError.kind === 'timeout' || baseError.kind === 'rateLimited') {
    return baseError;
  }
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error
        ? String(Reflect.get(error, 'message'))
        : '';
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String(Reflect.get(error, 'code'))
      : '';
  const combined = `${code} ${message}`.toLowerCase();
  if (
    combined.includes('flow_state_not_found') ||
    combined.includes('already_used') ||
    combined.includes('already used') ||
    combined.includes('token_already_used') ||
    combined.includes('replayed') ||
    combined.includes('already_confirmed') ||
    combined.includes('already confirmed') ||
    combined.includes('code_verifier')
  ) {
    return createAppError({
      kind: 'conflict',
      messageKey: 'auth:callback.replayedBody',
      field: 'token',
      serverRevision: 0,
      retryable: false,
    });
  }
  if (combined.includes('otp_expired') || combined.includes('expired')) {
    return createAppError({
      kind: 'reauthRequired',
      messageKey: 'auth:callback.expiredBody',
      retryable: false,
    });
  }
  return baseError;
}

export interface SupabaseAuthRepositoryOptions {
  readonly client: TypedSupabaseClient;
  readonly storage: RememberMeStorageAdapter;
}

export class SupabaseAuthRepository implements AuthRepository {
  private readonly client: TypedSupabaseClient;
  private readonly storage: RememberMeStorageAdapter;
  private readonly listeners = new Set<(event: AuthStateChangeEvent) => void>();
  private authSubscription: { unsubscribe: () => void } | null = null;
  private lastEmittedEventKey: string | null = null;
  private lastKnownSession: AuthSession | null = null;
  private pendingStorageFailure = false;

  constructor(options: SupabaseAuthRepositoryOptions) {
    this.client = options.client;
    this.storage = options.storage;
    this.storage.subscribeStorageError((reason) => {
      this.notifyStorageError(reason);
    });
  }

  public notifyStorageError(_reason: StorageErrorReason): void {
    this.pendingStorageFailure = true;
    this.lastKnownSession = null;
    this.emit({
      kind: 'reauthRequired',
      error: createAppError({
        kind: 'reauthRequired',
        messageKey: 'errors:reauthRequired',
        retryable: false,
      }),
    });
  }

  public async bootstrap(): Promise<AuthBootstrapResult> {
    this.pendingStorageFailure = false;
    try {
      await this.storage.bootstrapFromDriver();
      if (this.pendingStorageFailure) {
        return {
          status: 'reauthRequired',
          error: createAppError({
            kind: 'reauthRequired',
            messageKey: 'errors:reauthRequired',
            retryable: false,
          }),
        };
      }
      const { data, error } = await this.client.auth.getSession();
      if (this.pendingStorageFailure) {
        return {
          status: 'reauthRequired',
          error: createAppError({
            kind: 'reauthRequired',
            messageKey: 'errors:reauthRequired',
            retryable: false,
          }),
        };
      }
      if (error !== null) {
        const appError = classifyAuthError(error);
        if (appError.kind === 'network' || appError.kind === 'timeout') {
          return {
            status: 'networkError',
            session: this.lastKnownSession,
            error: appError,
          };
        }
        if (appError.kind === 'reauthRequired' || appError.kind === 'unauthorized') {
          this.lastKnownSession = null;
          return {
            status: 'reauthRequired',
            error: createAppError({
              kind: 'reauthRequired',
              messageKey: 'errors:reauthRequired',
              retryable: false,
            }),
          };
        }
        return {
          status: 'networkError',
          session: this.lastKnownSession,
          error: appError,
        };
      }
      if (data.session === null) {
        this.lastKnownSession = null;
        return { status: 'guest' };
      }
      const session = toAuthSession(data.session, this.storage.isRememberMeEnabled());
      this.lastKnownSession = session;
      return {
        status: 'authenticated',
        session,
      };
    } catch (caught) {
      if (this.pendingStorageFailure) {
        return {
          status: 'reauthRequired',
          error: createAppError({
            kind: 'reauthRequired',
            messageKey: 'errors:reauthRequired',
            retryable: false,
          }),
        };
      }
      const appError = classifyAuthError(caught);
      if (appError.kind === 'reauthRequired') {
        return {
          status: 'reauthRequired',
          error: appError,
        };
      }
      return {
        status: 'networkError',
        session: this.lastKnownSession,
        error: appError,
      };
    }
  }

  public async getCurrentSession(): Promise<AuthSession | null> {
    const result = await this.bootstrap();
    if (result.status === 'authenticated') {
      return result.session;
    }
    if (result.status === 'networkError') {
      return result.session;
    }
    return null;
  }

  public async signInWithPassword(input: SignInInput): Promise<AuthActionResult<AuthSession>> {
    try {
      await this.storage.setRememberMe(input.rememberMe);
      const { data, error } = await this.client.auth.signInWithPassword({
        email: input.email.trim(),
        password: input.password,
      });
      if (error !== null) {
        return { ok: false, error: classifyAuthError(error) };
      }
      if (data.session === null) {
        return {
          ok: false,
          error: createAppError({
            kind: 'unauthorized',
            messageKey: 'errors:unauthorized',
            retryable: false,
          }),
        };
      }
      const session = toAuthSession(data.session, input.rememberMe);
      this.lastKnownSession = session;
      this.emit({ kind: 'signedIn', session }, data.session.access_token);
      return { ok: true, data: session };
    } catch (caught) {
      return { ok: false, error: classifyAuthError(caught) };
    }
  }

  public async signUpWithPassword(input: SignUpInput): Promise<AuthActionResult<SignUpOutcome>> {
    try {
      const normalizedEmail = input.email.trim();
      const { data, error } = await this.client.auth.signUp({
        email: normalizedEmail,
        password: input.password,
        ...(input.redirectTo !== undefined
          ? { options: { emailRedirectTo: input.redirectTo } }
          : {}),
      });
      if (error !== null) {
        return { ok: false, error: classifyAuthError(error) };
      }
      if (data.session !== null) {
        const session = toAuthSession(data.session, this.storage.isRememberMeEnabled());
        this.lastKnownSession = session;
        this.emit({ kind: 'signedIn', session }, data.session.access_token);
        return {
          ok: true,
          data: {
            session,
            verificationRequired: false,
            email: normalizedEmail,
          },
        };
      }
      return {
        ok: true,
        data: {
          session: null,
          verificationRequired: true,
          email: normalizedEmail,
        },
      };
    } catch (caught) {
      return { ok: false, error: classifyAuthError(caught) };
    }
  }

  public async resendVerification(
    email: string,
    redirectTo?: string,
  ): Promise<AuthActionResult<void>> {
    try {
      const resolvedRedirectTo = redirectTo ?? `${getAppConfig().publicProfileBaseUrl}/auth/callback`;
      const { error } = await this.client.auth.resend({
        type: 'signup',
        email: email.trim(),
        options: { emailRedirectTo: resolvedRedirectTo },
      });
      if (error !== null) {
        return { ok: false, error: classifyAuthError(error) };
      }
      return { ok: true, data: undefined };
    } catch (caught) {
      return { ok: false, error: classifyAuthError(caught) };
    }
  }

  public async requestPasswordReset(
    email: string,
    redirectTo?: string,
  ): Promise<AuthActionResult<void>> {
    try {
      const { error } = await this.client.auth.resetPasswordForEmail(
        email.trim(),
        redirectTo !== undefined ? { redirectTo } : undefined,
      );
      if (error !== null) {
        return { ok: false, error: classifyAuthError(error) };
      }
      return { ok: true, data: undefined };
    } catch (caught) {
      return { ok: false, error: classifyAuthError(caught) };
    }
  }

  public async updatePassword(newPassword: string): Promise<AuthActionResult<void>> {
    try {
      const { error } = await this.client.auth.updateUser({
        password: newPassword,
      });
      if (error !== null) {
        return { ok: false, error: classifyAuthError(error) };
      }
      return { ok: true, data: undefined };
    } catch (caught) {
      return { ok: false, error: classifyAuthError(caught) };
    }
  }

  public async verifyCallback(
    input: VerifyCallbackInput,
  ): Promise<AuthActionResult<VerifyCallbackOutcome>> {
    const { callback } = input;
    try {
      if (callback.code !== null) {
        const { data, error } = await this.client.auth.exchangeCodeForSession(callback.code);
        if (error !== null) {
          return { ok: false, error: classifyVerifyCallbackError(error) };
        }
        const session =
          data.session !== null
            ? toAuthSession(data.session, this.storage.isRememberMeEnabled())
            : null;
        if (session !== null && data.session !== null) {
          this.lastKnownSession = session;
          this.emit({ kind: 'signedIn', session }, data.session.access_token);
        }
        return {
          ok: true,
          data: {
            type: callback.type,
            session,
            requiresPasswordUpdate: callback.type === 'recovery',
          },
        };
      }

      if (callback.tokenHash !== null) {
        const { data, error } = await this.client.auth.verifyOtp({
          type: callback.type,
          token_hash: callback.tokenHash,
        });
        if (error !== null) {
          return { ok: false, error: classifyVerifyCallbackError(error) };
        }
        const session =
          data.session !== null
            ? toAuthSession(data.session, this.storage.isRememberMeEnabled())
            : null;
        if (session !== null && data.session !== null) {
          this.lastKnownSession = session;
          this.emit({ kind: 'signedIn', session }, data.session.access_token);
        }
        return {
          ok: true,
          data: {
            type: callback.type,
            session,
            requiresPasswordUpdate: callback.type === 'recovery',
          },
        };
      }

      if (callback.accessToken !== null && callback.refreshToken !== null) {
        const { data, error } = await this.client.auth.setSession({
          access_token: callback.accessToken,
          refresh_token: callback.refreshToken,
        });
        if (error !== null) {
          return { ok: false, error: classifyVerifyCallbackError(error) };
        }
        const session =
          data.session !== null
            ? toAuthSession(data.session, this.storage.isRememberMeEnabled())
            : null;
        if (session !== null && data.session !== null) {
          this.lastKnownSession = session;
          this.emit({ kind: 'signedIn', session }, data.session.access_token);
        }
        return {
          ok: true,
          data: {
            type: callback.type,
            session,
            requiresPasswordUpdate: callback.type === 'recovery',
          },
        };
      }

      return {
        ok: false,
        error: createAppError({
          kind: 'validation',
          messageKey: 'auth:callback.expiredBody',
          field: null,
          retryable: false,
        }),
      };
    } catch (caught) {
      return { ok: false, error: classifyVerifyCallbackError(caught) };
    }
  }

  public async signOut(): Promise<AuthActionResult<void>> {
    try {
      const { error } = await this.client.auth.signOut();
      await this.clearAuthStorage();
      this.lastKnownSession = null;
      this.emit({ kind: 'signedOut' });
      if (error !== null) {
        return { ok: false, error: classifyAuthError(error) };
      }
      return { ok: true, data: undefined };
    } catch (caught) {
      await this.clearAuthStorage();
      this.lastKnownSession = null;
      this.emit({ kind: 'signedOut' });
      return { ok: false, error: classifyAuthError(caught) };
    }
  }

  public async setRememberMe(enabled: boolean): Promise<void> {
    await this.storage.setRememberMe(enabled);
  }

  public isRememberMeEnabled(): boolean {
    return this.storage.isRememberMeEnabled();
  }

  public startAutoRefresh(): void {
    void this.client.auth.startAutoRefresh();
  }

  public stopAutoRefresh(): void {
    void this.client.auth.stopAutoRefresh();
  }

  public subscribeAuthChanges(listener: (event: AuthStateChangeEvent) => void): () => void {
    this.listeners.add(listener);
    if (this.authSubscription === null) {
      const { data } = this.client.auth.onAuthStateChange((event, session) => {
        if (event === 'SIGNED_OUT') {
          this.lastKnownSession = null;
          this.emit({ kind: 'signedOut' });
          return;
        }
        if (event === 'PASSWORD_RECOVERY') {
          const mapped =
            session !== null ? toAuthSession(session, this.storage.isRememberMeEnabled()) : null;
          this.emit({ kind: 'passwordRecovery', session: mapped }, session?.access_token);
          return;
        }
        if ((event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') && session !== null) {
          const mapped = toAuthSession(session, this.storage.isRememberMeEnabled());
          this.lastKnownSession = mapped;
          this.emit(
            {
              kind: event === 'SIGNED_IN' ? 'signedIn' : 'tokenRefreshed',
              session: mapped,
            },
            session.access_token,
          );
        }
      });
      this.authSubscription = data.subscription;
    }

    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0 && this.authSubscription !== null) {
        this.authSubscription.unsubscribe();
        this.authSubscription = null;
      }
    };
  }

  public async clearAuthStorage(): Promise<void> {
    this.storage.clearMemoryOnly();
    await this.storage.clearPersistedKeys();
  }

  private emit(event: AuthStateChangeEvent, accessToken?: string): void {
    const signature = buildAuthEventSignature(event, accessToken);
    if (this.lastEmittedEventKey === signature) {
      return;
    }
    this.lastEmittedEventKey = signature;
    for (const listener of this.listeners) {
      listener(event);
    }
  }
}

export interface LocalPrototypeAccount {
  readonly userId: string;
  readonly email: string;
  readonly password: string;
  readonly verified: boolean;
}

export interface LocalPrototypeAuthRepositoryOptions {
  readonly storage?: RememberMeStorageAdapter;
  readonly accounts?: readonly LocalPrototypeAccount[];
}

export class LocalPrototypeAuthRepository implements AuthRepository {
  private readonly storage: RememberMeStorageAdapter;
  private readonly accounts = new Map<string, LocalPrototypeAccount>();
  private readonly listeners = new Set<(event: AuthStateChangeEvent) => void>();
  private readonly verifiedTokens = new Set<string>();
  private currentSession: AuthSession | null = null;
  private networkOffline = false;
  private sessionRejected = false;
  private storageUnreadable = false;
  private autoRefreshRunning = false;
  private accountSequence = 1;

  constructor(options: LocalPrototypeAuthRepositoryOptions = {}) {
    this.storage =
      options.storage ??
      new RememberMeStorageAdapter({
        initialRememberMe: false,
      });
    this.storage.subscribeStorageError(() => {
      this.storageUnreadable = true;
    });
    const seedAccounts = options.accounts ?? [
      {
        userId: 'proto-user-1',
        email: 'demo@mangux.app',
        password: 'password123',
        verified: true,
      },
    ];
    for (const account of seedAccounts) {
      this.accounts.set(account.email.toLowerCase(), account);
    }
  }

  public setNetworkOffline(offline: boolean): void {
    this.networkOffline = offline;
  }

  public setSessionRejected(rejected: boolean): void {
    this.sessionRejected = rejected;
  }

  public setStorageUnreadable(unreadable: boolean): void {
    this.storageUnreadable = unreadable;
  }

  public isAutoRefreshRunning(): boolean {
    return this.autoRefreshRunning;
  }

  public getRegisteredAccountCount(): number {
    return this.accounts.size;
  }

  public async bootstrap(): Promise<AuthBootstrapResult> {
    if (this.storageUnreadable) {
      this.currentSession = null;
      return {
        status: 'reauthRequired',
        error: createAppError({
          kind: 'reauthRequired',
          messageKey: 'errors:reauthRequired',
          retryable: false,
        }),
      };
    }

    if (this.sessionRejected) {
      this.currentSession = null;
      await this.clearAuthStorage();
      return {
        status: 'reauthRequired',
        error: createAppError({
          kind: 'reauthRequired',
          messageKey: 'errors:reauthRequired',
          retryable: false,
        }),
      };
    }

    await this.storage.bootstrapFromDriver();
    if (this.storageUnreadable) {
      this.currentSession = null;
      return {
        status: 'reauthRequired',
        error: createAppError({
          kind: 'reauthRequired',
          messageKey: 'errors:reauthRequired',
          retryable: false,
        }),
      };
    }

    const raw = await this.storage.getItem(LOCAL_SESSION_STORAGE_KEY);
    if (this.storageUnreadable) {
      this.currentSession = null;
      return {
        status: 'reauthRequired',
        error: createAppError({
          kind: 'reauthRequired',
          messageKey: 'errors:reauthRequired',
          retryable: false,
        }),
      };
    }

    if (raw === null) {
      if (this.networkOffline && this.currentSession !== null) {
        return {
          status: 'networkError',
          session: this.currentSession,
          error: createAppError({
            kind: 'network',
            messageKey: 'errors:network',
            retryable: true,
          }),
        };
      }
      this.currentSession = null;
      return { status: 'guest' };
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(raw);
    } catch {
      this.currentSession = null;
      return {
        status: 'reauthRequired',
        error: createAppError({
          kind: 'reauthRequired',
          messageKey: 'errors:reauthRequired',
          retryable: false,
        }),
      };
    }

    const parsed = persistedLocalSessionSchema.safeParse(parsedJson);
    if (!parsed.success) {
      this.currentSession = null;
      return {
        status: 'reauthRequired',
        error: createAppError({
          kind: 'reauthRequired',
          messageKey: 'errors:reauthRequired',
          retryable: false,
        }),
      };
    }

    this.currentSession = parsed.data;
    if (this.networkOffline) {
      return {
        status: 'networkError',
        session: parsed.data,
        error: createAppError({
          kind: 'network',
          messageKey: 'errors:network',
          retryable: true,
        }),
      };
    }

    return {
      status: 'authenticated',
      session: parsed.data,
    };
  }

  public async getCurrentSession(): Promise<AuthSession | null> {
    const result = await this.bootstrap();
    if (result.status === 'authenticated') {
      return result.session;
    }
    if (result.status === 'networkError') {
      return result.session;
    }
    return null;
  }

  public async signInWithPassword(input: SignInInput): Promise<AuthActionResult<AuthSession>> {
    if (this.networkOffline) {
      return {
        ok: false,
        error: createAppError({
          kind: 'network',
          messageKey: 'errors:network',
          retryable: true,
        }),
      };
    }
    const normalizedEmail = input.email.trim().toLowerCase();
    const account = this.accounts.get(normalizedEmail);
    if (account === undefined || account.password !== input.password) {
      return {
        ok: false,
        error: createAppError({
          kind: 'unauthorized',
          messageKey: 'errors:unauthorized',
          retryable: false,
        }),
      };
    }

    await this.storage.setRememberMe(input.rememberMe);
    const session: AuthSession = {
      userId: account.userId,
      email: account.email,
      rememberMe: input.rememberMe,
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    };
    this.currentSession = session;
    this.sessionRejected = false;
    await this.storage.setItem(LOCAL_SESSION_STORAGE_KEY, JSON.stringify(session));
    this.emit({ kind: 'signedIn', session });
    return { ok: true, data: session };
  }

  public async signUpWithPassword(input: SignUpInput): Promise<AuthActionResult<SignUpOutcome>> {
    if (this.networkOffline) {
      return {
        ok: false,
        error: createAppError({
          kind: 'network',
          messageKey: 'errors:network',
          retryable: true,
        }),
      };
    }
    const normalizedEmail = input.email.trim().toLowerCase();
    if (this.accounts.has(normalizedEmail)) {
      return {
        ok: false,
        error: createAppError({
          kind: 'validation',
          messageKey: 'errors:validation',
          field: 'email',
          retryable: false,
        }),
      };
    }
    this.accountSequence += 1;
    const account: LocalPrototypeAccount = {
      userId: `proto-user-${this.accountSequence}`,
      email: normalizedEmail,
      password: input.password,
      verified: false,
    };
    this.accounts.set(normalizedEmail, account);
    return {
      ok: true,
      data: {
        session: null,
        verificationRequired: true,
        email: normalizedEmail,
      },
    };
  }

  public async resendVerification(_email: string): Promise<AuthActionResult<void>> {
    if (this.networkOffline) {
      return {
        ok: false,
        error: createAppError({
          kind: 'network',
          messageKey: 'errors:network',
          retryable: true,
        }),
      };
    }
    return { ok: true, data: undefined };
  }

  public async requestPasswordReset(_email: string): Promise<AuthActionResult<void>> {
    if (this.networkOffline) {
      return {
        ok: false,
        error: createAppError({
          kind: 'network',
          messageKey: 'errors:network',
          retryable: true,
        }),
      };
    }
    return { ok: true, data: undefined };
  }

  public async updatePassword(newPassword: string): Promise<AuthActionResult<void>> {
    if (this.networkOffline) {
      return {
        ok: false,
        error: createAppError({
          kind: 'network',
          messageKey: 'errors:network',
          retryable: true,
        }),
      };
    }
    if (this.currentSession === null || this.currentSession.email === null) {
      return {
        ok: false,
        error: createAppError({
          kind: 'reauthRequired',
          messageKey: 'errors:reauthRequired',
          retryable: false,
        }),
      };
    }
    const key = this.currentSession.email.toLowerCase();
    const existing = this.accounts.get(key);
    if (existing !== undefined) {
      this.accounts.set(key, {
        ...existing,
        password: newPassword,
      });
    }
    return { ok: true, data: undefined };
  }

  public async verifyCallback(
    input: VerifyCallbackInput,
  ): Promise<AuthActionResult<VerifyCallbackOutcome>> {
    if (this.networkOffline) {
      return {
        ok: false,
        error: createAppError({
          kind: 'network',
          messageKey: 'errors:network',
          retryable: true,
        }),
      };
    }

    const { callback } = input;
    const tokenValue = callback.tokenHash ?? callback.code ?? callback.accessToken ?? '';
    if (tokenValue.includes('expired')) {
      return {
        ok: false,
        error: createAppError({
          kind: 'reauthRequired',
          messageKey: 'auth:callback.expiredBody',
          retryable: false,
        }),
      };
    }
    if (tokenValue.includes('invalid')) {
      return {
        ok: false,
        error: createAppError({
          kind: 'validation',
          messageKey: 'auth:callback.expiredBody',
          field: 'token',
          retryable: false,
        }),
      };
    }
    if (this.verifiedTokens.has(callback.dedupeKey) || tokenValue.includes('replayed')) {
      return {
        ok: false,
        error: createAppError({
          kind: 'conflict',
          messageKey: 'auth:callback.replayedBody',
          field: 'token',
          serverRevision: 0,
          retryable: false,
        }),
      };
    }

    this.verifiedTokens.add(callback.dedupeKey);
    const firstAccount = Array.from(this.accounts.values())[0];
    const session: AuthSession = {
      userId: firstAccount?.userId ?? 'proto-user-1',
      email: firstAccount?.email ?? 'demo@mangux.app',
      rememberMe: this.storage.isRememberMeEnabled(),
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    };
    this.currentSession = session;
    await this.storage.setItem(LOCAL_SESSION_STORAGE_KEY, JSON.stringify(session));

    if (callback.type === 'recovery') {
      this.emit({ kind: 'passwordRecovery', session });
    } else {
      this.emit({ kind: 'signedIn', session });
    }

    return {
      ok: true,
      data: {
        type: callback.type,
        session,
        requiresPasswordUpdate: callback.type === 'recovery',
      },
    };
  }

  public async signOut(): Promise<AuthActionResult<void>> {
    this.currentSession = null;
    await this.clearAuthStorage();
    this.emit({ kind: 'signedOut' });
    return { ok: true, data: undefined };
  }

  public async setRememberMe(enabled: boolean): Promise<void> {
    await this.storage.setRememberMe(enabled);
    if (this.currentSession !== null) {
      this.currentSession = {
        ...this.currentSession,
        rememberMe: enabled,
      };
      await this.storage.setItem(LOCAL_SESSION_STORAGE_KEY, JSON.stringify(this.currentSession));
    }
  }

  public isRememberMeEnabled(): boolean {
    return this.storage.isRememberMeEnabled();
  }

  public startAutoRefresh(): void {
    this.autoRefreshRunning = true;
  }

  public stopAutoRefresh(): void {
    this.autoRefreshRunning = false;
  }

  public subscribeAuthChanges(listener: (event: AuthStateChangeEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public async clearAuthStorage(): Promise<void> {
    this.storage.clearMemoryOnly();
    await this.storage.clearPersistedKeys();
  }

  private emit(event: AuthStateChangeEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }
}

export function createDefaultAuthRepository(): AuthRepository {
  const client = getSupabaseClient();
  if (client !== null) {
    return new SupabaseAuthRepository({
      client,
      storage: getSharedAuthStorage(),
    });
  }
  return new LocalPrototypeAuthRepository({
    storage: getSharedAuthStorage(),
  });
}
