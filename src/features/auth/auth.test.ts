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

jest.mock('@expo/vector-icons', () => ({
  Ionicons: 'Ionicons',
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

import { SqliteLibraryRepository } from '@/features/library';
import { createAppQueryClient } from '@/lib/query';
import { MemorySqliteDriver } from '@/lib/storage';
import { RememberMeStorageAdapter, type SecureStoreDriver } from '@/lib/supabase';

import {
  CallbackDeduplicator,
  parseAuthCallbackUrl,
  sanitizeInternalReturnRoute,
} from './callback';
import { classifyAuthError, type AuthActionResult, type VerifyCallbackOutcome } from './repository';
import { useAuthStore } from './store';
import { LocalPrototypeAuthRepository } from './supabase-auth-repository';
import {
  executeAuthCallback,
  executeBootstrapAuth,
  executeSignIn,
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
});
