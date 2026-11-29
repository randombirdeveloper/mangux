const mockOpenAuthSessionAsync = jest.fn();
const mockMakeRedirectUri = jest.fn(() => 'mangux-dev://auth/callback');

jest.mock('expo-web-browser', () => ({
  openAuthSessionAsync: mockOpenAuthSessionAsync,
}));

jest.mock('expo-auth-session', () => ({
  makeRedirectUri: mockMakeRedirectUri,
}));

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));

jest.mock('react-native', () => ({
  AppState: {
    currentState: 'active',
    addEventListener: jest.fn(() => ({ remove: jest.fn() })),
  },
  Platform: {
    OS: 'ios',
  },
  StyleSheet: {
    create: <T,>(styles: T): T => styles,
    absoluteFill: {},
  },
  Share: {
    share: jest.fn(async () => ({ action: 'sharedAction' })),
  },
}));

jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: 'View' },
  cancelAnimation: jest.fn(),
  useAnimatedStyle: jest.fn(() => ({})),
  useSharedValue: jest.fn((v: number) => ({ value: v })),
  withRepeat: jest.fn((v: unknown) => v),
  withTiming: jest.fn((v: unknown) => v),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: jest.fn(() => ({ top: 0, right: 0, bottom: 0, left: 0 })),
}));

jest.mock('@expo/vector-icons/Ionicons', () => ({
  __esModule: true, default: 'Ionicons',
}));

jest.mock('expo-image', () => ({
  Image: 'Image',
}));

jest.mock('expo-router', () => ({
  useRouter: jest.fn(() => ({
    canGoBack: () => false,
    back: jest.fn(),
    navigate: jest.fn(),
  })),
}));

const mockDefaultGuestMergeAdapterState: { current: unknown } = { current: null };

jest.mock('@/features/library', () => {
  const actual: Record<string, unknown> = jest.requireActual('@/features/library');
  return {
    ...actual,
    createDefaultGuestMergeRemoteAdapter: () => mockDefaultGuestMergeAdapterState.current,
  };
});

import {
  SqliteLibraryRepository,
  executeGuestMerge,
  type GuestMergeCommitPayload,
  type GuestMergeRemoteAdapter,
} from '@/features/library';
import { AuthError, type Session } from '@supabase/supabase-js';
import type { AppConfig } from '@/lib/config';
import { createAppQueryClient } from '@/lib/query';
import { MemorySqliteDriver, createUuid, isValidUuid } from '@/lib/storage';
import {
  RememberMeStorageAdapter,
  createManguxSupabaseClient,
  type SecureStoreDriver,
} from '@/lib/supabase';

import {
  calculateAge,
  isAdultAge,
  parseBirthDateIso,
  resolveEffectiveSafeMode,
  useAgePolicyStore,
} from './age-policy';
import {
  CallbackDeduplicator,
  parseAuthCallbackUrl,
  sanitizeInternalReturnRoute,
} from './callback';
import { resolveGuestMergeAdapter } from './guest-merge-modal';
import { classifyAuthError, type AuthActionResult, type VerifyCallbackOutcome } from './repository';
import { useAuthStore } from './store';
import {
  LocalPrototypeAuthRepository,
  SupabaseAuthRepository,
} from './supabase-auth-repository';
import {
  executeAuthCallback,
  executeBootstrapAuth,
  executeSignIn,
  executeSignInWithOAuth,
  executeSignOut,
} from './use-auth';

function createMockSecureStore(): {
  driver: SecureStoreDriver;
  store: Map<string, string>;
  setLocked: (locked: boolean) => void;
} {
  const store = new Map<string, string>();
  let locked = false;

  const driver: SecureStoreDriver = {
    async getItemAsync(key: string): Promise<string | null> {
      if (locked) {
        throw new Error('KEYCHAIN_LOCKED');
      }
      return store.get(key) ?? null;
    },
    async setItemAsync(key: string, value: string): Promise<void> {
      if (locked) {
        throw new Error('KEYCHAIN_LOCKED');
      }
      store.set(key, value);
    },
    async deleteItemAsync(key: string): Promise<void> {
      if (locked) {
        throw new Error('KEYCHAIN_LOCKED');
      }
      store.delete(key);
    },
  };

  return {
    driver,
    store,
    setLocked(next: boolean): void {
      locked = next;
    },
  };
}

describe('Auth module', () => {
  beforeEach(() => {
    useAuthStore.getState().resetAuthStore();
    useAgePolicyStore.getState().setGuestShowAdultContent(false);
    mockOpenAuthSessionAsync.mockReset();
    mockMakeRedirectUri.mockClear();
  });

  describe('Remember Me restart behavior', () => {
    it('restores authenticated session after process restart when rememberMe is true', async () => {
      const secureStore = createMockSecureStore();
      const libraryRepo = new SqliteLibraryRepository(new MemorySqliteDriver());
      const queryClient = createAppQueryClient();

      const storage1 = new RememberMeStorageAdapter({
        driver: secureStore.driver,
        initialRememberMe: false,
      });
      const repo1 = new LocalPrototypeAuthRepository({ storage: storage1 });

      const signInOutcome = await executeSignIn({
        email: 'demo@mangux.app',
        password: 'password123',
        rememberMe: true,
        authRepository: repo1,
        libraryRepository: libraryRepo,
        queryClient,
      });
      expect(signInOutcome.result.ok).toBe(true);
      expect(useAuthStore.getState().status).toBe('authenticated');
      expect(secureStore.store.size).toBeGreaterThan(0);

      useAuthStore.getState().resetAuthStore();

      const storage2 = new RememberMeStorageAdapter({
        driver: secureStore.driver,
        initialRememberMe: true,
      });
      const repo2 = new LocalPrototypeAuthRepository({ storage: storage2 });

      const bootResult = await executeBootstrapAuth({
        authRepository: repo2,
        libraryRepository: libraryRepo,
        queryClient,
      });
      expect(bootResult.status).toBe('authenticated');
      expect(useAuthStore.getState().status).toBe('authenticated');
      expect(useAuthStore.getState().userId).toBe('proto-user-1');
    });

    it('drops session on restart when rememberMe is false and prompts guest state', async () => {
      const secureStore = createMockSecureStore();
      const libraryRepo = new SqliteLibraryRepository(new MemorySqliteDriver());
      const queryClient = createAppQueryClient();

      const storage1 = new RememberMeStorageAdapter({
        driver: secureStore.driver,
        initialRememberMe: false,
      });
      const repo1 = new LocalPrototypeAuthRepository({ storage: storage1 });

      const signInOutcome = await executeSignIn({
        email: 'demo@mangux.app',
        password: 'password123',
        rememberMe: false,
        authRepository: repo1,
        libraryRepository: libraryRepo,
        queryClient,
      });
      expect(signInOutcome.result.ok).toBe(true);
      expect(secureStore.store.size).toBe(0);

      useAuthStore.getState().resetAuthStore();

      const storage2 = new RememberMeStorageAdapter({
        driver: secureStore.driver,
        initialRememberMe: false,
      });
      const repo2 = new LocalPrototypeAuthRepository({ storage: storage2 });

      const bootResult = await executeBootstrapAuth({
        authRepository: repo2,
        libraryRepository: libraryRepo,
        queryClient,
      });
      expect(bootResult.status).toBe('guest');
      expect(useAuthStore.getState().status).toBe('guest');
      expect(useAuthStore.getState().activeScopeId).toBe('guest');
    });

    it('cold-restarts RememberMeStorageAdapter without initialRememberMe flag for ON and OFF', async () => {
      const secureStore = createMockSecureStore();
      const libraryRepo = new SqliteLibraryRepository(new MemorySqliteDriver());
      const queryClient = createAppQueryClient();

      const storage1 = new RememberMeStorageAdapter({ driver: secureStore.driver });
      const repo1 = new LocalPrototypeAuthRepository({ storage: storage1 });

      const signInOn = await executeSignIn({
        email: 'demo@mangux.app',
        password: 'password123',
        rememberMe: true,
        authRepository: repo1,
        libraryRepository: libraryRepo,
        queryClient,
      });
      expect(signInOn.result.ok).toBe(true);
      expect(secureStore.store.get('mangux_auth_remember_me_flag_v1')).toBe('1');

      useAuthStore.getState().resetAuthStore();

      const coldStorageOn = new RememberMeStorageAdapter({ driver: secureStore.driver });
      const coldRepoOn = new LocalPrototypeAuthRepository({ storage: coldStorageOn });
      const coldBootOn = await executeBootstrapAuth({
        authRepository: coldRepoOn,
        libraryRepository: libraryRepo,
        queryClient,
      });
      expect(coldBootOn.status).toBe('authenticated');
      expect(coldStorageOn.isRememberMeEnabled()).toBe(true);
      expect(useAuthStore.getState().status).toBe('authenticated');

      await executeSignOut({
        authRepository: coldRepoOn,
        libraryRepository: libraryRepo,
        queryClient,
      });

      const storageOff1 = new RememberMeStorageAdapter({ driver: secureStore.driver });
      const repoOff1 = new LocalPrototypeAuthRepository({ storage: storageOff1 });
      await executeSignIn({
        email: 'demo@mangux.app',
        password: 'password123',
        rememberMe: false,
        authRepository: repoOff1,
        libraryRepository: libraryRepo,
        queryClient,
      });

      useAuthStore.getState().resetAuthStore();

      const coldStorageOff = new RememberMeStorageAdapter({ driver: secureStore.driver });
      const coldRepoOff = new LocalPrototypeAuthRepository({ storage: coldStorageOff });
      const coldBootOff = await executeBootstrapAuth({
        authRepository: coldRepoOff,
        libraryRepository: libraryRepo,
        queryClient,
      });
      expect(coldBootOff.status).toBe('guest');
      expect(coldStorageOff.isRememberMeEnabled()).toBe(false);
      expect(useAuthStore.getState().status).toBe('guest');
    });

    it('bootstraps RememberMeStorageAdapter before calling Supabase getSession on cold start', async () => {
      const secureStore = createMockSecureStore();
      const firstStorage = new RememberMeStorageAdapter({ driver: secureStore.driver });
      await firstStorage.setRememberMe(true);
      await firstStorage.setItem('sb-session', 'persisted');

      const coldStorage = new RememberMeStorageAdapter({ driver: secureStore.driver });
      const client = createManguxSupabaseClient({
        url: 'https://example.supabase.co',
        publishableKey: 'sb_publishable_test_key',
        storage: coldStorage,
      });
      expect(client).not.toBeNull();
      if (client === null) {
        return;
      }

      let rememberedDuringGetSession = false;
      const getSessionSpy = jest.spyOn(client.auth, 'getSession').mockImplementation(async () => {
        rememberedDuringGetSession = coldStorage.isRememberMeEnabled();
        return {
          data: {
            session: {
              access_token: 'tok-cold-1',
              refresh_token: 'ref-cold-1',
              expires_in: 3600,
              expires_at: Math.floor(Date.now() / 1000) + 3600,
              token_type: 'bearer',
              user: {
                id: 'supa-user-1',
                email: 'supa@mangux.app',
                app_metadata: {},
                user_metadata: {},
                aud: 'authenticated',
                created_at: '2026-11-26T00:00:00.000Z',
              },
            },
          },
          error: null,
        };
      });

      const supaRepo = new SupabaseAuthRepository({ client, storage: coldStorage });
      const boot = await supaRepo.bootstrap();
      expect(getSessionSpy).toHaveBeenCalledTimes(1);
      expect(rememberedDuringGetSession).toBe(true);
      expect(boot.status).toBe('authenticated');
      if (boot.status === 'authenticated') {
        expect(boot.session.userId).toBe('supa-user-1');
        expect(boot.session.rememberMe).toBe(true);
      }
      await supaRepo.stopAutoRefresh();
    });
  });

  describe('Callback parsing, operation types, idempotency, and expired recovery', () => {
    it('parses all separate callback operation types and sanitizes internal return routes', () => {
      const signup = parseAuthCallbackUrl(
        'mangux://auth/callback?type=signup&token_hash=tok_signup_1&returnTo=/profile',
      );
      expect(signup.ok).toBe(true);
      if (signup.ok) {
        expect(signup.callback.type).toBe('signup');
        expect(signup.callback.returnTo).toBe('/profile');
      }

      const recovery = parseAuthCallbackUrl(
        'https://mangux.app/auth/callback#type=recovery&access_token=a1&refresh_token=r1',
      );
      expect(recovery.ok).toBe(true);
      if (recovery.ok) {
        expect(recovery.callback.type).toBe('recovery');
        expect(recovery.callback.accessToken).toBe('a1');
      }

      const magiclink = parseAuthCallbackUrl(
        'mangux://auth/callback?type=magiclink&code=code_magic_1&returnTo=https://evil.example',
      );
      expect(magiclink.ok).toBe(true);
      if (magiclink.ok) {
        expect(magiclink.callback.type).toBe('magiclink');
        expect(magiclink.callback.returnTo).toBeNull();
      }

      const emailChange = parseAuthCallbackUrl(
        'mangux://auth/callback?type=email_change&token_hash=tok_email_1',
      );
      expect(emailChange.ok).toBe(true);
      if (emailChange.ok) {
        expect(emailChange.callback.type).toBe('email_change');
      }

      expect(sanitizeInternalReturnRoute('//evil.com/steal')).toBeNull();
      expect(sanitizeInternalReturnRoute('/media/m-1')).toBe('/media/m-1');
    });

    it('classifies expired and malformed callback links with clear recovery actions', () => {
      const expired = parseAuthCallbackUrl(
        'mangux://auth/callback?type=recovery&error=access_denied&error_code=otp_expired',
      );
      expect(expired.ok).toBe(false);
      if (!expired.ok) {
        expect(expired.reason).toBe('expired');
        expect(expired.callbackType).toBe('recovery');
        expect(expired.recoveryAction).toBe('requestNewLink');
      }

      const malformed = parseAuthCallbackUrl('mangux://auth/callback?type=unknown_op');
      expect(malformed.ok).toBe(false);
      if (!malformed.ok) {
        expect(malformed.reason).toBe('malformed');
        expect(malformed.recoveryAction).toBe('backToSignIn');
      }
    });

    it('deduplicates replayed callbacks so the same token never runs twice', async () => {
      const libraryRepo = new SqliteLibraryRepository(new MemorySqliteDriver());
      const queryClient = createAppQueryClient();
      const authRepo = new LocalPrototypeAuthRepository();
      const verifySpy = jest.spyOn(authRepo, 'verifyCallback');
      const deduplicator = new CallbackDeduplicator<AuthActionResult<VerifyCallbackOutcome>>();

      const callbackUrl = 'mangux://auth/callback?type=recovery&token_hash=rec_tok_42';

      const first = await executeAuthCallback({
        input: callbackUrl,
        authRepository: authRepo,
        libraryRepository: libraryRepo,
        deduplicator,
        queryClient,
      });
      const second = await executeAuthCallback({
        input: callbackUrl,
        authRepository: authRepo,
        libraryRepository: libraryRepo,
        deduplicator,
        queryClient,
      });

      expect(first.status).toBe('verified');
      expect(second.status).toBe('verified');
      if (first.status === 'verified' && second.status === 'verified') {
        expect(first.deduplicated).toBe(false);
        expect(first.outcome.requiresPasswordUpdate).toBe(true);
        expect(second.deduplicated).toBe(true);
      }
      expect(verifySpy).toHaveBeenCalledTimes(1);
    });

    it('does not permanently cache transient network/timeout callback errors so retries succeed', async () => {
      const libraryRepo = new SqliteLibraryRepository(new MemorySqliteDriver());
      const queryClient = createAppQueryClient();
      const authRepo = new LocalPrototypeAuthRepository();
      const deduplicator = new CallbackDeduplicator<AuthActionResult<VerifyCallbackOutcome>>();
      const callbackUrl = 'mangux://auth/callback?type=signup&token_hash=signup_tok_retry_1';

      authRepo.setNetworkOffline(true);
      const offlineAttempt = await executeAuthCallback({
        input: callbackUrl,
        authRepository: authRepo,
        libraryRepository: libraryRepo,
        deduplicator,
        queryClient,
      });
      expect(offlineAttempt.status).toBe('failed');
      if (offlineAttempt.status === 'failed') {
        expect(offlineAttempt.failureReason).toBe('network');
        expect(offlineAttempt.recoveryAction).toBe('retry');
        expect(offlineAttempt.error.retryable).toBe(true);
      }

      authRepo.setNetworkOffline(false);
      const retryAttempt = await executeAuthCallback({
        input: callbackUrl,
        authRepository: authRepo,
        libraryRepository: libraryRepo,
        deduplicator,
        queryClient,
      });
      expect(retryAttempt.status).toBe('verified');
      if (retryAttempt.status === 'verified') {
        expect(retryAttempt.deduplicated).toBe(false);
      }
    });

    it('caches non-retryable callback failures and differentiates expired, invalid, and replayed states', async () => {
      const libraryRepo = new SqliteLibraryRepository(new MemorySqliteDriver());
      const queryClient = createAppQueryClient();
      const authRepo = new LocalPrototypeAuthRepository();
      const verifySpy = jest.spyOn(authRepo, 'verifyCallback');
      const deduplicator = new CallbackDeduplicator<AuthActionResult<VerifyCallbackOutcome>>();

      const expiredOutcome = await executeAuthCallback({
        input: 'mangux://auth/callback?type=signup&token_hash=expired_tok_1',
        authRepository: authRepo,
        libraryRepository: libraryRepo,
        deduplicator,
        queryClient,
      });
      const expiredReplayOutcome = await executeAuthCallback({
        input: 'mangux://auth/callback?type=signup&token_hash=expired_tok_1',
        authRepository: authRepo,
        libraryRepository: libraryRepo,
        deduplicator,
        queryClient,
      });
      expect(expiredOutcome.status).toBe('failed');
      expect(expiredReplayOutcome.status).toBe('failed');
      if (expiredOutcome.status === 'failed') {
        expect(expiredOutcome.failureReason).toBe('expired');
        expect(expiredOutcome.recoveryAction).toBe('requestNewLink');
      }
      expect(verifySpy).toHaveBeenCalledTimes(1);

      const invalidOutcome = await executeAuthCallback({
        input: 'mangux://auth/callback?type=unknown_type&token_hash=abc',
        authRepository: authRepo,
        libraryRepository: libraryRepo,
        deduplicator,
        queryClient,
      });
      expect(invalidOutcome.status).toBe('invalid');
      if (invalidOutcome.status === 'invalid') {
        expect(invalidOutcome.failureReason).toBe('invalid');
      }

      const freshFirst = await executeAuthCallback({
        input: 'mangux://auth/callback?type=signup&token_hash=one_time_tok_1',
        authRepository: authRepo,
        libraryRepository: libraryRepo,
        deduplicator: new CallbackDeduplicator<AuthActionResult<VerifyCallbackOutcome>>(),
        queryClient,
      });
      expect(freshFirst.status).toBe('verified');

      const serverReplayed = await executeAuthCallback({
        input: 'mangux://auth/callback?type=signup&token_hash=one_time_tok_1',
        authRepository: authRepo,
        libraryRepository: libraryRepo,
        deduplicator: new CallbackDeduplicator<AuthActionResult<VerifyCallbackOutcome>>(),
        queryClient,
      });
      expect(serverReplayed.status).toBe('failed');
      if (serverReplayed.status === 'failed') {
        expect(serverReplayed.failureReason).toBe('replayed');
      }
    });
  });

  describe('SupabaseAuthRepository event deduplication and resendVerification', () => {
    it('deduplicates consecutive identical auth state events across signIn/verifyCallback/signOut and onAuthStateChange', async () => {
      const secureStore = createMockSecureStore();
      const storage = new RememberMeStorageAdapter({ driver: secureStore.driver });
      const client = createManguxSupabaseClient({
        url: 'https://example.supabase.co',
        publishableKey: 'sb_publishable_test_key',
        storage,
      });
      expect(client).not.toBeNull();
      if (client === null) {
        return;
      }

      type AuthChangeCallback = Parameters<typeof client.auth.onAuthStateChange>[0];
      let capturedOnAuthChange: AuthChangeCallback | null = null;
      const unsubscribeMock = jest.fn();
      jest.spyOn(client.auth, 'onAuthStateChange').mockImplementation((callback) => {
        capturedOnAuthChange = callback;
        return {
          data: {
            subscription: {
              id: 'sub-1',
              callback,
              unsubscribe: unsubscribeMock,
            },
          },
        };
      });

      const sessionObj: Session = {
        access_token: 'access-1',
        refresh_token: 'refresh-1',
        expires_in: 3600,
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        token_type: 'bearer',
        user: {
          id: 'user-dedupe-1',
          email: 'dedupe@mangux.app',
          app_metadata: {},
          user_metadata: {},
          aud: 'authenticated',
          created_at: '2026-11-26T00:00:00.000Z',
        },
      };

      jest.spyOn(client.auth, 'signInWithPassword').mockImplementation(async () => {
        if (capturedOnAuthChange !== null) {
          capturedOnAuthChange('SIGNED_IN', sessionObj);
        }
        return {
          data: {
            user: sessionObj.user,
            session: sessionObj,
          },
          error: null,
        };
      });

      jest.spyOn(client.auth, 'signOut').mockImplementation(async () => {
        if (capturedOnAuthChange !== null) {
          capturedOnAuthChange('SIGNED_OUT', null);
        }
        return { error: null };
      });

      const repo = new SupabaseAuthRepository({ client, storage });
      const events: string[] = [];
      const unsubscribe = repo.subscribeAuthChanges((event) => {
        if (event.kind === 'signedOut') {
          events.push('signedOut');
        } else if (event.kind === 'signedIn' || event.kind === 'tokenRefreshed') {
          events.push(`${event.kind}:${event.session.userId}`);
        }
      });

      await repo.signInWithPassword({
        email: 'dedupe@mangux.app',
        password: 'password123',
        rememberMe: false,
      });
      if (capturedOnAuthChange !== null) {
        const invokeCallback: AuthChangeCallback = capturedOnAuthChange;
        invokeCallback('SIGNED_IN', sessionObj);
        invokeCallback('TOKEN_REFRESHED', {
          ...sessionObj,
          access_token: 'access-2',
        });
        invokeCallback('TOKEN_REFRESHED', {
          ...sessionObj,
          access_token: 'access-2',
        });
      }

      await repo.signOut();
      if (capturedOnAuthChange !== null) {
        const invokeCallback: AuthChangeCallback = capturedOnAuthChange;
        invokeCallback('SIGNED_OUT', null);
      }

      expect(events).toEqual([
        'signedIn:user-dedupe-1',
        'tokenRefreshed:user-dedupe-1',
        'signedOut',
      ]);

      unsubscribe();
      expect(unsubscribeMock).toHaveBeenCalledTimes(1);
    });

    it('calls client.auth.resend with signup type and emailRedirectTo in resendVerification', async () => {
      const secureStore = createMockSecureStore();
      const storage = new RememberMeStorageAdapter({ driver: secureStore.driver });
      const client = createManguxSupabaseClient({
        url: 'https://example.supabase.co',
        publishableKey: 'sb_publishable_test_key',
        storage,
      });
      expect(client).not.toBeNull();
      if (client === null) {
        return;
      }

      const resendSpy = jest.spyOn(client.auth, 'resend').mockResolvedValue({
        data: { user: null, session: null, messageId: 'msg-1' },
        error: null,
      });

      const repo = new SupabaseAuthRepository({ client, storage });
      const okResult = await repo.resendVerification(
        '  verify@mangux.app  ',
        'https://mangux.app/auth/callback',
      );
      expect(okResult).toEqual({ ok: true, data: undefined });
      expect(resendSpy).toHaveBeenCalledWith({
        type: 'signup',
        email: 'verify@mangux.app',
        options: { emailRedirectTo: 'https://mangux.app/auth/callback' },
      });

      resendSpy.mockResolvedValueOnce({
        data: { user: null, session: null },
        error: new AuthError('network down', 503, 'network'),
      });
      const failResult = await repo.resendVerification('verify@mangux.app');
      expect(failResult.ok).toBe(false);
      if (!failResult.ok) {
        expect(failResult.error.kind).toBe('network');
      }
    });
  });

  describe('Two-account isolation on switch and sign-out', () => {
    it('clears query cache, isolates pending outbox per account, and notifies pending count on sign-out', async () => {
      const libraryRepo = new SqliteLibraryRepository(new MemorySqliteDriver());
      await libraryRepo.initialize();
      const queryClient = createAppQueryClient();

      const authRepo = new LocalPrototypeAuthRepository({
        accounts: [
          {
            userId: 'user-a',
            email: 'a@mangux.app',
            password: 'passwordA',
            verified: true,
          },
          {
            userId: 'user-b',
            email: 'b@mangux.app',
            password: 'passwordB',
            verified: true,
          },
        ],
      });

      await executeSignIn({
        email: 'a@mangux.app',
        password: 'passwordA',
        rememberMe: false,
        authRepository: authRepo,
        libraryRepository: libraryRepo,
        queryClient,
      });

      const scopeA = useAuthStore.getState().activeScopeId;
      expect(scopeA).toBe('user:user-a');

      queryClient.setQueryData(['library', scopeA], { secret: 'account-a-data' });

      await libraryRepo.addOrGetEntry({
        scopeId: scopeA,
        media: {
          mediaId: 'movie-1',
          mediaKind: 'movie',
          trackingFormat: 'movie',
          title: 'Account A Film',
          posterUrl: null,
          totalUnits: 1,
          releaseStatus: 'completed',
          runtimeMinutes: 120,
          isManual: false,
        },
      });

      const outboxABefore = await libraryRepo.listOutbox(scopeA, 'pending');
      expect(outboxABefore.length).toBeGreaterThan(0);

      const signOutOutcome = await executeSignOut({
        authRepository: authRepo,
        libraryRepository: libraryRepo,
        queryClient,
      });
      expect(signOutOutcome.ok).toBe(true);
      expect(signOutOutcome.previousPendingOutboxCount).toBe(outboxABefore.length);
      expect(useAuthStore.getState().activeScopeId).toBe('guest');
      expect(queryClient.getQueryData(['library', scopeA])).toBeUndefined();

      const guestEntries = await libraryRepo.listEntries('guest');
      const guestOutbox = await libraryRepo.listOutbox('guest');
      expect(guestEntries).toHaveLength(0);
      expect(guestOutbox).toHaveLength(0);

      await executeSignIn({
        email: 'b@mangux.app',
        password: 'passwordB',
        rememberMe: false,
        authRepository: authRepo,
        libraryRepository: libraryRepo,
        queryClient,
      });

      const scopeB = useAuthStore.getState().activeScopeId;
      expect(scopeB).toBe('user:user-b');
      expect(await libraryRepo.listEntries(scopeB)).toHaveLength(0);
      expect(await libraryRepo.listOutbox(scopeB)).toHaveLength(0);

      const outboxAPreserved = await libraryRepo.listOutbox(scopeA, 'pending');
      expect(outboxAPreserved).toHaveLength(outboxABefore.length);
    });
  });

  describe('Network outage vs reauthRequired distinction', () => {
    it('keeps active session during transient network failure without forcing reauthRequired', async () => {
      const secureStore = createMockSecureStore();
      const libraryRepo = new SqliteLibraryRepository(new MemorySqliteDriver());
      const queryClient = createAppQueryClient();
      const storage = new RememberMeStorageAdapter({
        driver: secureStore.driver,
        initialRememberMe: true,
      });
      const authRepo = new LocalPrototypeAuthRepository({ storage });

      await executeSignIn({
        email: 'demo@mangux.app',
        password: 'password123',
        rememberMe: true,
        authRepository: authRepo,
        libraryRepository: libraryRepo,
        queryClient,
      });

      authRepo.setNetworkOffline(true);
      const bootOffline = await executeBootstrapAuth({
        authRepository: authRepo,
        libraryRepository: libraryRepo,
        queryClient,
      });
      expect(bootOffline.status).toBe('networkError');
      expect(useAuthStore.getState().status).toBe('authenticated');
      expect(useAuthStore.getState().activeScopeId).toBe('user:proto-user-1');
      expect(useAuthStore.getState().lastAuthError?.kind).toBe('network');
    });

    it('transitions to reauthRequired when storage is unreadable or session is explicitly rejected', async () => {
      const secureStore = createMockSecureStore();
      const libraryRepo = new SqliteLibraryRepository(new MemorySqliteDriver());
      const queryClient = createAppQueryClient();

      let storageFailed = false;
      const storage = new RememberMeStorageAdapter({
        driver: secureStore.driver,
        initialRememberMe: true,
        onStorageError: () => {
          storageFailed = true;
        },
      });
      const authRepo = new LocalPrototypeAuthRepository({ storage });

      await executeSignIn({
        email: 'demo@mangux.app',
        password: 'password123',
        rememberMe: true,
        authRepository: authRepo,
        libraryRepository: libraryRepo,
        queryClient,
      });

      secureStore.setLocked(true);
      await storage.getItem('mangux_local_auth_session_v1');
      expect(storageFailed).toBe(true);
      authRepo.setStorageUnreadable(true);

      const lockedBoot = await executeBootstrapAuth({
        authRepository: authRepo,
        libraryRepository: libraryRepo,
        queryClient,
      });
      expect(lockedBoot.status).toBe('reauthRequired');
      expect(useAuthStore.getState().status).toBe('reauthRequired');

      authRepo.setStorageUnreadable(false);
      secureStore.setLocked(false);
      authRepo.setSessionRejected(true);
      const rejectedBoot = await executeBootstrapAuth({
        authRepository: authRepo,
        libraryRepository: libraryRepo,
        queryClient,
      });
      expect(rejectedBoot.status).toBe('reauthRequired');
      expect(useAuthStore.getState().status).toBe('reauthRequired');

      expect(classifyAuthError(new Error('Failed to fetch')).kind).toBe('network');
      expect(classifyAuthError(new Error('refresh_token_not_found')).kind).toBe('reauthRequired');
    });
  });

  describe('Guest merge adapter resolution and UUID batch IDs', () => {
    beforeEach(() => {
      mockDefaultGuestMergeAdapterState.current = null;
    });

    it('returns explicit adapter when provided regardless of appEnv or catalogMode', () => {
      const explicitAdapter: GuestMergeRemoteAdapter = {
        async commitBatch(payload: GuestMergeCommitPayload) {
          return {
            status: 'committed',
            batchId: payload.batchId,
            alreadyApplied: false,
            committedEntries: payload.entries,
            committedUnits: payload.unitProgress,
            committedManualMedia: payload.manualMedia,
          };
        },
      };

      const resolved = resolveGuestMergeAdapter(explicitAdapter, {
        catalogMode: 'remote',
        appEnv: 'production',
      });
      expect(resolved).toBe(explicitAdapter);
    });

    it('returns default Supabase guest merge adapter when available even in production or remote mode', () => {
      const supabaseAdapter: GuestMergeRemoteAdapter = {
        async commitBatch(payload: GuestMergeCommitPayload) {
          return {
            status: 'committed',
            batchId: payload.batchId,
            alreadyApplied: false,
            committedEntries: payload.entries,
            committedUnits: payload.unitProgress,
            committedManualMedia: payload.manualMedia,
          };
        },
      };
      mockDefaultGuestMergeAdapterState.current = supabaseAdapter;

      const resolved = resolveGuestMergeAdapter(undefined, {
        catalogMode: 'remote',
        appEnv: 'production',
      });
      expect(resolved).toBe(supabaseAdapter);
    });

    it('uses local prototype merge adapter only in prototype + development without Supabase', async () => {
      const batchId = createUuid();
      expect(isValidUuid(batchId)).toBe(true);

      const adapter = resolveGuestMergeAdapter(undefined, {
        catalogMode: 'prototype',
        appEnv: 'development',
      });
      const result = await adapter.commitBatch({
        accountScopeId: 'user:user-a',
        batchId,
        entries: [],
        unitProgress: [],
        manualMedia: [],
      });

      expect(result).toEqual({
        status: 'committed',
        batchId,
        alreadyApplied: false,
        committedEntries: [],
        committedUnits: [],
        committedManualMedia: [],
      });
    });

    it('returns failing adapter and preserves guest data in staging, production, or remote mode without Supabase', async () => {
      const nonPrototypeConfigs: readonly Pick<AppConfig, 'catalogMode' | 'appEnv'>[] = [
        { catalogMode: 'prototype', appEnv: 'staging' },
        { catalogMode: 'prototype', appEnv: 'production' },
        { catalogMode: 'remote', appEnv: 'development' },
        { catalogMode: 'remote', appEnv: 'production' },
      ];

      for (const config of nonPrototypeConfigs) {
        const libraryRepo = new SqliteLibraryRepository(new MemorySqliteDriver());
        await libraryRepo.initialize();
        await libraryRepo.addOrGetEntry({
          scopeId: 'guest',
          media: {
            mediaId: 'guest-anime-1',
            mediaKind: 'anime',
            trackingFormat: 'episode',
            title: 'Guest Anime',
            posterUrl: null,
            totalUnits: 12,
            releaseStatus: 'completed',
            runtimeMinutes: 24,
            isManual: false,
          },
        });

        const adapter = resolveGuestMergeAdapter(undefined, config);
        const batchId = createUuid();
        expect(isValidUuid(batchId)).toBe(true);

        const outcome = await executeGuestMerge(
          libraryRepo,
          'user:user-a',
          batchId,
          { conflictChoices: {}, includeManualMediaIds: [] },
          adapter,
        );

        expect(outcome).toEqual({
          status: 'failed',
          error: {
            kind: 'network',
            messageKey: 'errors:network',
            retryable: true,
          },
          guestPreserved: true,
        });
        expect(await libraryRepo.listEntries('guest')).toHaveLength(1);
        expect(await libraryRepo.listEntries('user:user-a')).toHaveLength(0);
      }
    });
  });

  describe('OAuth callback parsing, signInWithOAuth, and AgePolicy', () => {
    it('parses OAuth PKCE code and hash token callbacks when type parameter is omitted', () => {
      const codeCallback = parseAuthCallbackUrl(
        'mangux-dev://auth/callback?code=pkce_code_abc&returnTo=/discover',
      );
      expect(codeCallback.ok).toBe(true);
      if (codeCallback.ok) {
        expect(codeCallback.callback.type).toBe('oauth');
        expect(codeCallback.callback.code).toBe('pkce_code_abc');
        expect(codeCallback.callback.returnTo).toBe('/discover');
      }

      const tokenCallback = parseAuthCallbackUrl(
        'mangux-dev://auth/callback#access_token=oauth_access_1&refresh_token=oauth_refresh_1',
      );
      expect(tokenCallback.ok).toBe(true);
      if (tokenCallback.ok) {
        expect(tokenCallback.callback.type).toBe('oauth');
        expect(tokenCallback.callback.accessToken).toBe('oauth_access_1');
        expect(tokenCallback.callback.refreshToken).toBe('oauth_refresh_1');
      }
    });

    it('completes Supabase signInWithOAuth via WebBrowser + PKCE exchange and handles user cancellation cleanly', async () => {
      const secureStore = createMockSecureStore();
      const storage = new RememberMeStorageAdapter({ driver: secureStore.driver });
      const client = createManguxSupabaseClient({
        url: 'https://example.supabase.co',
        publishableKey: 'sb_publishable_test_key',
        storage,
      });
      expect(client).not.toBeNull();
      if (client === null) {
        return;
      }

      const oauthSession: Session = {
        access_token: 'oauth-access-1',
        refresh_token: 'oauth-refresh-1',
        expires_in: 3600,
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        token_type: 'bearer',
        user: {
          id: 'oauth-user-1',
          email: 'oauth@mangux.app',
          app_metadata: { provider: 'google' },
          user_metadata: {},
          aud: 'authenticated',
          created_at: '2026-11-29T00:00:00.000Z',
        },
      };

      const signInOAuthSpy = jest.spyOn(client.auth, 'signInWithOAuth').mockResolvedValue({
        data: {
          provider: 'google',
          url: 'https://accounts.google.com/o/oauth2/v2/auth?state=1',
        },
        error: null,
      });

      const exchangeSpy = jest.spyOn(client.auth, 'exchangeCodeForSession').mockResolvedValue({
        data: {
          user: oauthSession.user,
          session: oauthSession,
        },
        error: null,
      });

      const rpcSpy = jest.spyOn(client, 'rpc').mockResolvedValue({
        data: {
          birthDate: null,
          isAdult: false,
          requiresBirthDate: true,
          safeMode: true,
          safeModeLocked: false,
        },
        error: null,
        count: null,
        status: 200,
        statusText: 'OK',
      });

      mockOpenAuthSessionAsync.mockResolvedValueOnce({
        type: 'cancel',
      });

      const libraryRepo = new SqliteLibraryRepository(new MemorySqliteDriver());
      const queryClient = createAppQueryClient();
      const repo = new SupabaseAuthRepository({ client, storage });

      const cancelled = await executeSignInWithOAuth({
        provider: 'google',
        rememberMe: true,
        authRepository: repo,
        libraryRepository: libraryRepo,
        queryClient,
      });
      expect(cancelled.result.ok).toBe(false);
      if (!cancelled.result.ok) {
        expect(cancelled.result.error.kind).toBe('aborted');
      }
      expect(useAuthStore.getState().status).toBe('booting');
      expect(useAuthStore.getState().lastAuthError).toBeNull();
      expect(exchangeSpy).not.toHaveBeenCalled();

      mockOpenAuthSessionAsync.mockResolvedValueOnce({
        type: 'success',
        url: 'mangux-dev://auth/callback?code=pkce_google_99',
      });

      const succeeded = await executeSignInWithOAuth({
        provider: 'google',
        rememberMe: true,
        authRepository: repo,
        libraryRepository: libraryRepo,
        queryClient,
      });
      expect(signInOAuthSpy).toHaveBeenCalledWith({
        provider: 'google',
        options: {
          redirectTo: 'mangux-dev://auth/callback',
          skipBrowserRedirect: true,
        },
      });
      expect(exchangeSpy).toHaveBeenCalledWith('pkce_google_99');
      expect(rpcSpy).toHaveBeenCalledWith('get_my_age_policy');
      expect(succeeded.result.ok).toBe(true);
      expect(useAuthStore.getState().status).toBe('authenticated');
      expect(useAuthStore.getState().userId).toBe('oauth-user-1');
      expect(useAgePolicyStore.getState().requiresBirthDate).toBe(true);
      expect(useAgePolicyStore.getState().accountSafeMode).toBe(true);
    });

    it('validates birthDate ISO dates, calculates age boundaries, and enforces <18 safeMode lock vs 18+ toggle', async () => {
      const refDate = new Date('2026-11-29T12:00:00Z');
      expect(parseBirthDateIso('2000-02-29', refDate)).toBe('2000-02-29');
      expect(parseBirthDateIso('2001-02-29', refDate)).toBeNull();
      expect(parseBirthDateIso('1899-12-31', refDate)).toBeNull();
      expect(parseBirthDateIso('2026-11-30', refDate)).toBeNull();
      expect(parseBirthDateIso('2026-10-01', refDate)).toBeNull();

      expect(calculateAge('2008-11-29', refDate)).toBe(18);
      expect(calculateAge('2008-11-30', refDate)).toBe(17);
      expect(isAdultAge('2008-11-29', refDate)).toBe(true);
      expect(isAdultAge('2008-11-30', refDate)).toBe(false);

      const libraryRepo = new SqliteLibraryRepository(new MemorySqliteDriver());
      const queryClient = createAppQueryClient();
      const authRepo = new LocalPrototypeAuthRepository({
        accounts: [
          {
            userId: 'minor-user',
            email: 'minor@mangux.app',
            password: 'password123',
            verified: true,
          },
          {
            userId: 'adult-user',
            email: 'adult@mangux.app',
            password: 'password123',
            verified: true,
          },
        ],
      });

      await executeSignIn({
        email: 'minor@mangux.app',
        password: 'password123',
        rememberMe: false,
        authRepository: authRepo,
        libraryRepository: libraryRepo,
        queryClient,
      });

      const minorDobRes = await authRepo.setBirthDate('2012-05-10');
      expect(minorDobRes.ok).toBe(true);
      if (minorDobRes.ok) {
        expect(minorDobRes.data.isAdult).toBe(false);
        expect(minorDobRes.data.safeMode).toBe(true);
        expect(minorDobRes.data.safeModeLocked).toBe(true);
        useAgePolicyStore.getState().applyAccountAgePolicy(minorDobRes.data);
      }

      const minorUnlockAttempt = await authRepo.setSafeMode(false);
      expect(minorUnlockAttempt.ok).toBe(true);
      if (minorUnlockAttempt.ok) {
        expect(minorUnlockAttempt.data.safeMode).toBe(true);
        expect(minorUnlockAttempt.data.safeModeLocked).toBe(true);
        useAgePolicyStore.getState().applyAccountAgePolicy(minorUnlockAttempt.data);
      }
      expect(
        resolveEffectiveSafeMode({
          authStatus: useAuthStore.getState().status,
          guestShowAdultContent: useAgePolicyStore.getState().guestShowAdultContent,
          accountSafeMode: useAgePolicyStore.getState().accountSafeMode,
          accountSafeModeLocked: useAgePolicyStore.getState().accountSafeModeLocked,
        }),
      ).toBe(true);

      await executeSignOut({
        authRepository: authRepo,
        libraryRepository: libraryRepo,
        queryClient,
      });
      expect(useAgePolicyStore.getState().accountBirthDate).toBeNull();
      expect(useAgePolicyStore.getState().accountSafeModeLocked).toBe(false);
      expect(useAgePolicyStore.getState().accountSafeMode).toBe(true);

      await executeSignIn({
        email: 'adult@mangux.app',
        password: 'password123',
        rememberMe: false,
        authRepository: authRepo,
        libraryRepository: libraryRepo,
        queryClient,
      });

      const adultDobRes = await authRepo.setBirthDate('1998-04-15');
      expect(adultDobRes.ok).toBe(true);
      if (adultDobRes.ok) {
        expect(adultDobRes.data.isAdult).toBe(true);
        expect(adultDobRes.data.safeModeLocked).toBe(false);
        useAgePolicyStore.getState().applyAccountAgePolicy(adultDobRes.data);
      }

      const adultDisable = await authRepo.setSafeMode(false);
      expect(adultDisable.ok).toBe(true);
      if (adultDisable.ok) {
        expect(adultDisable.data.safeMode).toBe(false);
        expect(adultDisable.data.safeModeLocked).toBe(false);
        useAgePolicyStore.getState().applyAccountAgePolicy(adultDisable.data);
      }
      expect(
        resolveEffectiveSafeMode({
          authStatus: useAuthStore.getState().status,
          guestShowAdultContent: useAgePolicyStore.getState().guestShowAdultContent,
          accountSafeMode: useAgePolicyStore.getState().accountSafeMode,
          accountSafeModeLocked: useAgePolicyStore.getState().accountSafeModeLocked,
        }),
      ).toBe(false);

      const adultEnable = await authRepo.setSafeMode(true);
      expect(adultEnable.ok).toBe(true);
      if (adultEnable.ok) {
        expect(adultEnable.data.safeMode).toBe(true);
      }
    });

    it('defaults guest safeMode to true until guest explicitly opts in to adult content', () => {
      expect(useAgePolicyStore.getState().guestShowAdultContent).toBe(false);
      expect(
        resolveEffectiveSafeMode({
          authStatus: 'guest',
          guestShowAdultContent: useAgePolicyStore.getState().guestShowAdultContent,
          accountSafeMode: false,
          accountSafeModeLocked: false,
        }),
      ).toBe(true);

      useAgePolicyStore.getState().setGuestShowAdultContent(true);
      expect(
        resolveEffectiveSafeMode({
          authStatus: 'guest',
          guestShowAdultContent: useAgePolicyStore.getState().guestShowAdultContent,
          accountSafeMode: true,
          accountSafeModeLocked: true,
        }),
      ).toBe(false);
    });

    it('passes birth_date metadata during Supabase signUpWithPassword and invokes set_user_birth_date when immediate session is returned', async () => {
      const secureStore = createMockSecureStore();
      const storage = new RememberMeStorageAdapter({ driver: secureStore.driver });
      const client = createManguxSupabaseClient({
        url: 'https://example.supabase.co',
        publishableKey: 'sb_publishable_test_key',
        storage,
      });
      expect(client).not.toBeNull();
      if (client === null) {
        return;
      }

      const immediateSession: Session = {
        access_token: 'signup-access-1',
        refresh_token: 'signup-refresh-1',
        expires_in: 3600,
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        token_type: 'bearer',
        user: {
          id: 'signup-user-1',
          email: 'new@mangux.app',
          app_metadata: {},
          user_metadata: { birth_date: '2001-09-12' },
          aud: 'authenticated',
          created_at: '2026-11-29T00:00:00.000Z',
        },
      };

      const signUpSpy = jest.spyOn(client.auth, 'signUp').mockResolvedValue({
        data: {
          user: immediateSession.user,
          session: immediateSession,
        },
        error: null,
      });
      const rpcSpy = jest.spyOn(client, 'rpc').mockResolvedValue({
        data: {
          birthDate: '2001-09-12',
          isAdult: true,
          safeMode: true,
          safeModeLocked: false,
        },
        error: null,
        count: null,
        status: 200,
        statusText: 'OK',
      });

      const repo = new SupabaseAuthRepository({ client, storage });
      const outcome = await repo.signUpWithPassword({
        email: 'new@mangux.app',
        password: 'password123',
        birthDate: '2001-09-12',
      });

      expect(outcome.ok).toBe(true);
      expect(signUpSpy).toHaveBeenCalledWith({
        email: 'new@mangux.app',
        password: 'password123',
        options: {
          data: { birth_date: '2001-09-12' },
        },
      });
      expect(rpcSpy).toHaveBeenCalledWith('set_user_birth_date', {
        p_birth_date: '2001-09-12',
      });
    });
  });
});
