import type { QueryClient } from '@tanstack/react-query';
import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  type ReactNode,
} from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import {
  GUEST_SCOPE_ID,
  notifyLibraryScopeChanged,
  useLibraryRepository,
  type LibraryRepository,
} from '@/features/library';
import { appQueryClient, clearScopedQueryCache } from '@/lib/query';
import { createAppError, type AppError, type AuthStatus } from '@/types';

import { useAgePolicyStore } from './age-policy';
import {
  CallbackDeduplicator,
  parseAuthCallbackParams,
  parseAuthCallbackUrl,
  sanitizeInternalReturnRoute,
  type AuthCallbackRecoveryAction,
  type AuthCallbackType,
} from './callback';
import type {
  AgePolicySnapshot,
  AuthActionResult,
  AuthBootstrapResult,
  AuthRepository,
  AuthSession,
  OAuthProviderId,
  SignUpOutcome,
  VerifyCallbackOutcome,
} from './repository';
import { resolveScopeIdForUser, useAuthStore } from './store';
import { createDefaultAuthRepository } from './supabase-auth-repository';

let defaultAuthRepository: AuthRepository | null = null;

export function setDefaultAuthRepository(repository: AuthRepository | null): void {
  defaultAuthRepository = repository;
}

export function getDefaultAuthRepository(): AuthRepository {
  if (defaultAuthRepository === null) {
    defaultAuthRepository = createDefaultAuthRepository();
  }
  return defaultAuthRepository;
}

const AuthRepositoryContext = createContext<AuthRepository | null>(null);

export interface AuthRepositoryProviderProps {
  readonly repository: AuthRepository;
  readonly children: ReactNode;
}

export function AuthRepositoryProvider({
  repository,
  children,
}: AuthRepositoryProviderProps): ReactNode {
  return createElement(AuthRepositoryContext.Provider, { value: repository }, children);
}

export function useAuthRepository(): AuthRepository {
  const fromContext = useContext(AuthRepositoryContext);
  return fromContext ?? getDefaultAuthRepository();
}

export const defaultCallbackDeduplicator =
  new CallbackDeduplicator<AuthActionResult<VerifyCallbackOutcome>>();

export interface AccountScopeTransitionOptions {
  readonly nextScopeId: string;
  readonly libraryRepository: LibraryRepository;
  readonly queryClient?: QueryClient;
}

export interface AccountScopeTransitionResult {
  readonly previousScopeId: string;
  readonly nextScopeId: string;
  readonly scopeChanged: boolean;
  readonly previousPendingOutboxCount: number;
}

export async function performAccountScopeTransition(
  options: AccountScopeTransitionOptions,
): Promise<AccountScopeTransitionResult> {
  const previousScopeId = useAuthStore.getState().activeScopeId;
  const scopeChanged = previousScopeId !== options.nextScopeId;

  let previousPendingOutboxCount = 0;
  if (scopeChanged && previousScopeId !== GUEST_SCOPE_ID) {
    try {
      await options.libraryRepository.initialize();
      const pending = await options.libraryRepository.listOutbox(previousScopeId, 'pending');
      previousPendingOutboxCount = pending.length;
    } catch {
      previousPendingOutboxCount = 0;
    }
  }

  if (scopeChanged) {
    await clearScopedQueryCache(options.queryClient ?? appQueryClient);
    notifyLibraryScopeChanged(options.nextScopeId);
  }

  return {
    previousScopeId,
    nextScopeId: options.nextScopeId,
    scopeChanged,
    previousPendingOutboxCount,
  };
}

export async function hydrateAccountAgePolicy(
  authRepository: AuthRepository,
): Promise<AgePolicySnapshot | null> {
  try {
    const result = await authRepository.getAgePolicy();
    if (result.ok) {
      useAgePolicyStore.getState().applyAccountAgePolicy(result.data);
      return result.data;
    }
    return null;
  } catch {
    return null;
  }
}

export async function checkGuestHasLocalRecords(
  libraryRepository: LibraryRepository,
): Promise<boolean> {
  try {
    await libraryRepository.initialize();
    const guestEntries = await libraryRepository.listEntries(GUEST_SCOPE_ID);
    return guestEntries.length > 0;
  } catch {
    return false;
  }
}

export type AuthCallbackFailureReason = 'expired' | 'invalid' | 'replayed' | 'network';

export type HandleCallbackOutcome =
  | {
      readonly status: 'verified';
      readonly deduplicated: boolean;
      readonly outcome: VerifyCallbackOutcome;
      readonly returnTo: string | null;
    }
  | {
      readonly status: 'invalid';
      readonly reason: 'expired' | 'replayed' | 'malformed';
      readonly failureReason: AuthCallbackFailureReason;
      readonly callbackType: AuthCallbackType | null;
      readonly recoveryAction: AuthCallbackRecoveryAction;
      readonly error: AppError;
    }
  | {
      readonly status: 'failed';
      readonly failureReason: AuthCallbackFailureReason;
      readonly callbackType: AuthCallbackType;
      readonly recoveryAction: AuthCallbackRecoveryAction;
      readonly error: AppError;
    };

function classifyCallbackFailureReason(error: AppError): AuthCallbackFailureReason {
  if (error.retryable) {
    return 'network';
  }
  if (error.kind === 'conflict' || error.messageKey === 'auth:callback.replayedBody') {
    return 'replayed';
  }
  if (error.kind === 'reauthRequired' || error.messageKey === 'auth:callback.expiredBody') {
    return 'expired';
  }
  return 'invalid';
}

export async function executeAuthCallback(options: {
  readonly input: string | Record<string, string | undefined>;
  readonly authRepository: AuthRepository;
  readonly libraryRepository: LibraryRepository;
  readonly deduplicator?: CallbackDeduplicator<AuthActionResult<VerifyCallbackOutcome>>;
  readonly queryClient?: QueryClient;
}): Promise<HandleCallbackOutcome> {
  const parsed =
    typeof options.input === 'string'
      ? parseAuthCallbackUrl(options.input)
      : parseAuthCallbackParams(options.input);

  if (!parsed.ok) {
    useAuthStore.getState().setLastAuthError(parsed.error);
    const failureReason: AuthCallbackFailureReason =
      parsed.reason === 'expired'
        ? 'expired'
        : parsed.reason === 'replayed'
          ? 'replayed'
          : 'invalid';
    return {
      status: 'invalid',
      reason: parsed.reason,
      failureReason,
      callbackType: parsed.callbackType,
      recoveryAction: parsed.recoveryAction,
      error: parsed.error,
    };
  }

  const deduplicator = options.deduplicator ?? defaultCallbackDeduplicator;
  const runResult = await deduplicator.run(parsed.callback.dedupeKey, () =>
    options.authRepository.verifyCallback({ callback: parsed.callback }),
  );

  if (!runResult.result.ok) {
    useAuthStore.getState().setLastAuthError(runResult.result.error);
    const failureReason = classifyCallbackFailureReason(runResult.result.error);
    const recoveryAction: AuthCallbackRecoveryAction =
      failureReason === 'network'
        ? 'retry'
        : failureReason === 'expired'
          ? 'requestNewLink'
          : 'backToSignIn';
    return {
      status: 'failed',
      failureReason,
      callbackType: parsed.callback.type,
      recoveryAction,
      error: runResult.result.error,
    };
  }

  const verified = runResult.result.data;
  if (verified.session !== null) {
    const nextScopeId = resolveScopeIdForUser(verified.session.userId);
    await performAccountScopeTransition({
      nextScopeId,
      libraryRepository: options.libraryRepository,
      ...(options.queryClient !== undefined ? { queryClient: options.queryClient } : {}),
    });
    const hasGuestRecords = await checkGuestHasLocalRecords(options.libraryRepository);
    useAuthStore.getState().setAuthenticated({
      userId: verified.session.userId,
      email: verified.session.email,
      rememberMe: verified.session.rememberMe,
      pendingGuestMerge: hasGuestRecords,
    });
    await hydrateAccountAgePolicy(options.authRepository);
  }

  return {
    status: 'verified',
    deduplicated: runResult.deduplicated,
    outcome: verified,
    returnTo: parsed.callback.returnTo,
  };
}

export async function executeBootstrapAuth(options: {
  readonly authRepository: AuthRepository;
  readonly libraryRepository: LibraryRepository;
  readonly queryClient?: QueryClient;
}): Promise<AuthBootstrapResult> {
  const store = useAuthStore.getState();
  store.setBooting();

  const result = await options.authRepository.bootstrap();
  if (result.status === 'authenticated') {
    const nextScopeId = resolveScopeIdForUser(result.session.userId);
    await performAccountScopeTransition({
      nextScopeId,
      libraryRepository: options.libraryRepository,
      ...(options.queryClient !== undefined ? { queryClient: options.queryClient } : {}),
    });
    const hasGuestRecords = await checkGuestHasLocalRecords(options.libraryRepository);
    useAuthStore.getState().setAuthenticated({
      userId: result.session.userId,
      email: result.session.email,
      rememberMe: result.session.rememberMe,
      pendingGuestMerge: hasGuestRecords,
    });
    await hydrateAccountAgePolicy(options.authRepository);
    return result;
  }

  if (result.status === 'reauthRequired') {
    await performAccountScopeTransition({
      nextScopeId: GUEST_SCOPE_ID,
      libraryRepository: options.libraryRepository,
      ...(options.queryClient !== undefined ? { queryClient: options.queryClient } : {}),
    });
    useAuthStore.getState().setReauthRequired(result.error);
    return result;
  }

  if (result.status === 'networkError') {
    if (result.session !== null) {
      const nextScopeId = resolveScopeIdForUser(result.session.userId);
      await performAccountScopeTransition({
        nextScopeId,
        libraryRepository: options.libraryRepository,
        ...(options.queryClient !== undefined ? { queryClient: options.queryClient } : {}),
      });
      useAuthStore.getState().setAuthenticated({
        userId: result.session.userId,
        email: result.session.email,
        rememberMe: result.session.rememberMe,
      });
      useAuthStore.getState().setLastAuthError(result.error);
    } else {
      useAuthStore.getState().setGuest({ error: result.error });
    }
    return result;
  }

  await performAccountScopeTransition({
    nextScopeId: GUEST_SCOPE_ID,
    libraryRepository: options.libraryRepository,
    ...(options.queryClient !== undefined ? { queryClient: options.queryClient } : {}),
  });
  useAuthStore.getState().setGuest({ rememberMe: options.authRepository.isRememberMeEnabled() });
  return result;
}

export async function executeSignIn(options: {
  readonly email: string;
  readonly password: string;
  readonly rememberMe: boolean;
  readonly authRepository: AuthRepository;
  readonly libraryRepository: LibraryRepository;
  readonly queryClient?: QueryClient;
}): Promise<{
  readonly result: AuthActionResult<AuthSession>;
  readonly transition: AccountScopeTransitionResult | null;
  readonly hasGuestRecords: boolean;
}> {
  const signInResult = await options.authRepository.signInWithPassword({
    email: options.email,
    password: options.password,
    rememberMe: options.rememberMe,
  });

  if (!signInResult.ok) {
    useAuthStore.getState().setLastAuthError(signInResult.error);
    return {
      result: signInResult,
      transition: null,
      hasGuestRecords: false,
    };
  }

  const session = signInResult.data;
  const nextScopeId = resolveScopeIdForUser(session.userId);
  const transition = await performAccountScopeTransition({
    nextScopeId,
    libraryRepository: options.libraryRepository,
    ...(options.queryClient !== undefined ? { queryClient: options.queryClient } : {}),
  });
  const hasGuestRecords = await checkGuestHasLocalRecords(options.libraryRepository);

  useAuthStore.getState().setAuthenticated({
    userId: session.userId,
    email: session.email,
    rememberMe: session.rememberMe,
    pendingGuestMerge: hasGuestRecords,
  });
  await hydrateAccountAgePolicy(options.authRepository);

  return {
    result: signInResult,
    transition,
    hasGuestRecords,
  };
}

export async function executeSignInWithOAuth(options: {
  readonly provider: OAuthProviderId;
  readonly rememberMe: boolean;
  readonly redirectTo?: string | undefined;
  readonly authRepository: AuthRepository;
  readonly libraryRepository: LibraryRepository;
  readonly queryClient?: QueryClient;
}): Promise<{
  readonly result: AuthActionResult<AuthSession>;
  readonly transition: AccountScopeTransitionResult | null;
  readonly hasGuestRecords: boolean;
}> {
  const signInResult = await options.authRepository.signInWithOAuth({
    provider: options.provider,
    rememberMe: options.rememberMe,
    ...(options.redirectTo !== undefined ? { redirectTo: options.redirectTo } : {}),
  });

  if (!signInResult.ok) {
    if (signInResult.error.kind !== 'aborted') {
      useAuthStore.getState().setLastAuthError(signInResult.error);
    }
    return {
      result: signInResult,
      transition: null,
      hasGuestRecords: false,
    };
  }

  const session = signInResult.data;
  const nextScopeId = resolveScopeIdForUser(session.userId);
  const transition = await performAccountScopeTransition({
    nextScopeId,
    libraryRepository: options.libraryRepository,
    ...(options.queryClient !== undefined ? { queryClient: options.queryClient } : {}),
  });
  const hasGuestRecords = await checkGuestHasLocalRecords(options.libraryRepository);

  useAuthStore.getState().setAuthenticated({
    userId: session.userId,
    email: session.email,
    rememberMe: session.rememberMe,
    pendingGuestMerge: hasGuestRecords,
  });
  await hydrateAccountAgePolicy(options.authRepository);

  return {
    result: signInResult,
    transition,
    hasGuestRecords,
  };
}

export async function executeSignOut(options: {
  readonly authRepository: AuthRepository;
  readonly libraryRepository: LibraryRepository;
  readonly queryClient?: QueryClient;
}): Promise<{
  readonly ok: boolean;
  readonly error: AppError | null;
  readonly previousPendingOutboxCount: number;
}> {
  const transition = await performAccountScopeTransition({
    nextScopeId: GUEST_SCOPE_ID,
    libraryRepository: options.libraryRepository,
    ...(options.queryClient !== undefined ? { queryClient: options.queryClient } : {}),
  });

  const signOutResult = await options.authRepository.signOut();
  useAuthStore.getState().setGuest({
    rememberMe: false,
    error: signOutResult.ok ? null : signOutResult.error,
  });

  return {
    ok: signOutResult.ok,
    error: signOutResult.ok ? null : signOutResult.error,
    previousPendingOutboxCount: transition.previousPendingOutboxCount,
  };
}

export interface UseAuthResult {
  readonly status: AuthStatus;
  readonly userId: string | null;
  readonly email: string | null;
  readonly rememberMe: boolean;
  readonly activeScopeId: string;
  readonly pendingReturnRoute: string | null;
  readonly pendingGuestMerge: boolean;
  readonly lastAuthError: AppError | null;
  readonly isAuthenticated: boolean;
  readonly isGuest: boolean;
  readonly isBooting: boolean;
  readonly needsReauth: boolean;
  readonly bootstrap: () => Promise<AuthBootstrapResult>;
  readonly signIn: (
    email: string,
    password: string,
    rememberMe: boolean,
  ) => Promise<{
    readonly result: AuthActionResult<AuthSession>;
    readonly transition: AccountScopeTransitionResult | null;
    readonly hasGuestRecords: boolean;
  }>;
  readonly signInWithOAuth: (
    provider: OAuthProviderId,
    rememberMe: boolean,
    redirectTo?: string,
  ) => Promise<{
    readonly result: AuthActionResult<AuthSession>;
    readonly transition: AccountScopeTransitionResult | null;
    readonly hasGuestRecords: boolean;
  }>;
  readonly signUp: (
    email: string,
    password: string,
    redirectTo?: string,
    birthDate?: string,
  ) => Promise<AuthActionResult<SignUpOutcome>>;
  readonly setBirthDate: (birthDate: string) => Promise<AuthActionResult<AgePolicySnapshot>>;
  readonly setSafeMode: (safeMode: boolean) => Promise<AuthActionResult<AgePolicySnapshot>>;
  readonly refreshAgePolicy: () => Promise<AuthActionResult<AgePolicySnapshot>>;
  readonly resendVerification: (
    email: string,
    redirectTo?: string,
  ) => Promise<AuthActionResult<void>>;
  readonly requestPasswordReset: (
    email: string,
    redirectTo?: string,
  ) => Promise<AuthActionResult<void>>;
  readonly updatePassword: (newPassword: string) => Promise<AuthActionResult<void>>;
  readonly handleAuthCallback: (
    input: string | Record<string, string | undefined>,
  ) => Promise<HandleCallbackOutcome>;
  readonly signOut: () => Promise<{
    readonly ok: boolean;
    readonly error: AppError | null;
    readonly previousPendingOutboxCount: number;
  }>;
  readonly continueAsGuest: () => Promise<void>;
  readonly setRememberMe: (enabled: boolean) => Promise<void>;
  readonly setPendingReturnRoute: (route: string | null) => void;
  readonly consumePendingReturnRoute: () => string | null;
  readonly dismissGuestMerge: () => void;
  readonly clearAuthError: () => void;
}

export function useAuthLifecycle(): void {
  const authRepository = useAuthRepository();
  const libraryRepository = useLibraryRepository();

  useEffect(() => {
    const handleAppStateChange = (nextState: AppStateStatus): void => {
      if (nextState === 'active') {
        authRepository.startAutoRefresh();
      } else {
        authRepository.stopAutoRefresh();
      }
    };

    if (AppState.currentState === 'active') {
      authRepository.startAutoRefresh();
    }

    const appStateSubscription = AppState.addEventListener('change', handleAppStateChange);
    const unsubscribeAuth = authRepository.subscribeAuthChanges((event) => {
      if (event.kind === 'reauthRequired') {
        void performAccountScopeTransition({
          nextScopeId: GUEST_SCOPE_ID,
          libraryRepository,
        }).then(() => {
          useAuthStore.getState().setReauthRequired(event.error);
        });
        return;
      }

      if (event.kind === 'signedOut') {
        void performAccountScopeTransition({
          nextScopeId: GUEST_SCOPE_ID,
          libraryRepository,
        }).then(() => {
          useAuthStore.getState().setGuest();
        });
        return;
      }

      if (event.kind === 'signedIn' || event.kind === 'tokenRefreshed') {
        const nextScopeId = resolveScopeIdForUser(event.session.userId);
        void performAccountScopeTransition({
          nextScopeId,
          libraryRepository,
        }).then(() => {
          const currentPending = useAuthStore.getState().pendingGuestMerge;
          useAuthStore.getState().setAuthenticated({
            userId: event.session.userId,
            email: event.session.email,
            rememberMe: event.session.rememberMe,
            pendingGuestMerge: currentPending,
          });
          if (event.kind === 'signedIn') {
            void hydrateAccountAgePolicy(authRepository);
          }
        });
      }
    });

    return () => {
      appStateSubscription.remove();
      unsubscribeAuth();
      authRepository.stopAutoRefresh();
    };
  }, [authRepository, libraryRepository]);
}

export function useAuth(): UseAuthResult {
  const authRepository = useAuthRepository();
  const libraryRepository = useLibraryRepository();

  const status = useAuthStore((state) => state.status);
  const userId = useAuthStore((state) => state.userId);
  const email = useAuthStore((state) => state.email);
  const rememberMe = useAuthStore((state) => state.rememberMe);
  const activeScopeId = useAuthStore((state) => state.activeScopeId);
  const pendingReturnRoute = useAuthStore((state) => state.pendingReturnRoute);
  const pendingGuestMerge = useAuthStore((state) => state.pendingGuestMerge);
  const lastAuthError = useAuthStore((state) => state.lastAuthError);

  const bootstrap = useCallback(
    () =>
      executeBootstrapAuth({
        authRepository,
        libraryRepository,
      }),
    [authRepository, libraryRepository],
  );

  const signIn = useCallback(
    (signInEmail: string, password: string, keepSignedIn: boolean) =>
      executeSignIn({
        email: signInEmail,
        password,
        rememberMe: keepSignedIn,
        authRepository,
        libraryRepository,
      }),
    [authRepository, libraryRepository],
  );

  const signInWithOAuth = useCallback(
    (provider: OAuthProviderId, keepSignedIn: boolean, redirectTo?: string) =>
      executeSignInWithOAuth({
        provider,
        rememberMe: keepSignedIn,
        ...(redirectTo !== undefined ? { redirectTo } : {}),
        authRepository,
        libraryRepository,
      }),
    [authRepository, libraryRepository],
  );

  const signUp = useCallback(
    async (
      signUpEmail: string,
      password: string,
      redirectTo?: string,
      birthDate?: string,
    ): Promise<AuthActionResult<SignUpOutcome>> => {
      const outcome = await authRepository.signUpWithPassword({
        email: signUpEmail,
        password,
        ...(redirectTo !== undefined ? { redirectTo } : {}),
        ...(birthDate !== undefined ? { birthDate } : {}),
      });
      if (!outcome.ok) {
        useAuthStore.getState().setLastAuthError(outcome.error);
        return outcome;
      }
      if (outcome.data.session !== null) {
        const nextScopeId = resolveScopeIdForUser(outcome.data.session.userId);
        await performAccountScopeTransition({
          nextScopeId,
          libraryRepository,
        });
        const hasGuestRecords = await checkGuestHasLocalRecords(libraryRepository);
        useAuthStore.getState().setAuthenticated({
          userId: outcome.data.session.userId,
          email: outcome.data.session.email,
          rememberMe: outcome.data.session.rememberMe,
          pendingGuestMerge: hasGuestRecords,
        });
        await hydrateAccountAgePolicy(authRepository);
      }
      return outcome;
    },
    [authRepository, libraryRepository],
  );

  const setBirthDate = useCallback(
    async (birthDate: string): Promise<AuthActionResult<AgePolicySnapshot>> => {
      const result = await authRepository.setBirthDate(birthDate);
      if (result.ok) {
        useAgePolicyStore.getState().applyAccountAgePolicy(result.data);
      } else {
        useAuthStore.getState().setLastAuthError(result.error);
      }
      return result;
    },
    [authRepository],
  );

  const setSafeMode = useCallback(
    async (safeMode: boolean): Promise<AuthActionResult<AgePolicySnapshot>> => {
      const result = await authRepository.setSafeMode(safeMode);
      if (result.ok) {
        useAgePolicyStore.getState().applyAccountAgePolicy(result.data);
      } else {
        useAuthStore.getState().setLastAuthError(result.error);
      }
      return result;
    },
    [authRepository],
  );

  const refreshAgePolicy = useCallback(async (): Promise<AuthActionResult<AgePolicySnapshot>> => {
    const result = await authRepository.getAgePolicy();
    if (result.ok) {
      useAgePolicyStore.getState().applyAccountAgePolicy(result.data);
    }
    return result;
  }, [authRepository]);

  const resendVerification = useCallback(
    async (targetEmail: string, redirectTo?: string): Promise<AuthActionResult<void>> => {
      const result = await authRepository.resendVerification(targetEmail, redirectTo);
      if (!result.ok) {
        useAuthStore.getState().setLastAuthError(result.error);
      }
      return result;
    },
    [authRepository],
  );

  const requestPasswordReset = useCallback(
    async (targetEmail: string, redirectTo?: string): Promise<AuthActionResult<void>> => {
      const result = await authRepository.requestPasswordReset(targetEmail, redirectTo);
      if (!result.ok) {
        useAuthStore.getState().setLastAuthError(result.error);
      }
      return result;
    },
    [authRepository],
  );

  const updatePassword = useCallback(
    async (newPassword: string): Promise<AuthActionResult<void>> => {
      const result = await authRepository.updatePassword(newPassword);
      if (!result.ok) {
        useAuthStore.getState().setLastAuthError(result.error);
      }
      return result;
    },
    [authRepository],
  );

  const handleAuthCallback = useCallback(
    (input: string | Record<string, string | undefined>) =>
      executeAuthCallback({
        input,
        authRepository,
        libraryRepository,
      }),
    [authRepository, libraryRepository],
  );

  const signOut = useCallback(
    () =>
      executeSignOut({
        authRepository,
        libraryRepository,
      }),
    [authRepository, libraryRepository],
  );

  const continueAsGuest = useCallback(async () => {
    await performAccountScopeTransition({
      nextScopeId: GUEST_SCOPE_ID,
      libraryRepository,
    });
    useAuthStore.getState().setGuest();
  }, [libraryRepository]);

  const setRememberMe = useCallback(
    async (enabled: boolean) => {
      try {
        await authRepository.setRememberMe(enabled);
        useAuthStore.getState().setRememberMe(enabled);
      } catch {
        useAuthStore.getState().setLastAuthError(
          createAppError({
            kind: 'storage',
            messageKey: 'errors:storage',
            retryable: false,
          }),
        );
      }
    },
    [authRepository],
  );

  const setPendingReturnRoute = useCallback((route: string | null) => {
    useAuthStore.getState().setPendingReturnRoute(sanitizeInternalReturnRoute(route));
  }, []);

  const consumePendingReturnRoute = useCallback((): string | null => {
    const route = useAuthStore.getState().pendingReturnRoute;
    useAuthStore.getState().setPendingReturnRoute(null);
    return route;
  }, []);

  const dismissGuestMerge = useCallback(() => {
    useAuthStore.getState().setPendingGuestMerge(false);
  }, []);

  const clearAuthError = useCallback(() => {
    useAuthStore.getState().setLastAuthError(null);
  }, []);

  return {
    status,
    userId,
    email,
    rememberMe,
    activeScopeId,
    pendingReturnRoute,
    pendingGuestMerge,
    lastAuthError,
    isAuthenticated: status === 'authenticated',
    isGuest: status === 'guest',
    isBooting: status === 'booting',
    needsReauth: status === 'reauthRequired',
    bootstrap,
    signIn,
    signInWithOAuth,
    signUp,
    setBirthDate,
    setSafeMode,
    refreshAgePolicy,
    resendVerification,
    requestPasswordReset,
    updatePassword,
    handleAuthCallback,
    signOut,
    continueAsGuest,
    setRememberMe,
    setPendingReturnRoute,
    consumePendingReturnRoute,
    dismissGuestMerge,
    clearAuthError,
  };
}
