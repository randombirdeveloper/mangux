jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));

jest.mock('expo-clipboard', () => ({
  setStringAsync: jest.fn(async () => true),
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

import {
  LocalPrototypeAuthRepository,
  executeSignIn,
  useAuthStore,
} from '@/features/auth';
import { SqliteLibraryRepository } from '@/features/library';
import { InMemoryProfileRepository } from '@/features/profile';
import { createAppQueryClient } from '@/lib/query';
import { MemorySqliteDriver } from '@/lib/storage';
import { RememberMeStorageAdapter, type SecureStoreDriver } from '@/lib/supabase';

import {
  ACCOUNT_DELETION_CONFIRMATION_WORD,
  buildAccountDataExport,
  executeAccountDeletion,
} from './use-account-data';

function createMemorySecureStore(): {
  driver: SecureStoreDriver;
  store: Map<string, string>;
} {
  const store = new Map<string, string>();
  const driver: SecureStoreDriver = {
    async getItemAsync(key: string): Promise<string | null> {
      return store.get(key) ?? null;
    },
    async setItemAsync(key: string, value: string): Promise<void> {
      store.set(key, value);
    },
    async deleteItemAsync(key: string): Promise<void> {
      store.delete(key);
    },
  };
  return { driver, store };
}

describe('Settings account data export and deletion', () => {
  beforeEach(() => {
    useAuthStore.getState().resetAuthStore();
  });

  it('exports only the requested account scope and permitted fields without leaking other accounts', async () => {
    const libraryRepo = new SqliteLibraryRepository(new MemorySqliteDriver());
    await libraryRepo.initialize();

    await libraryRepo.addOrGetEntry({
      scopeId: 'user:alice',
      media: {
        mediaId: 'alice-movie-1',
        mediaKind: 'movie',
        trackingFormat: 'movie',
        title: 'Alice Movie',
        posterUrl: null,
        totalUnits: 1,
        releaseStatus: 'completed',
        runtimeMinutes: 110,
        isManual: false,
      },
    });
    await libraryRepo.setPrivateNote({
      scopeId: 'user:alice',
      mediaId: 'alice-movie-1',
      privateNote: 'Alice personal note',
    });

    await libraryRepo.addOrGetEntry({
      scopeId: 'user:bob',
      media: {
        mediaId: 'bob-movie-2',
        mediaKind: 'movie',
        trackingFormat: 'movie',
        title: 'Bob Secret Movie',
        posterUrl: null,
        totalUnits: 1,
        releaseStatus: 'completed',
        runtimeMinutes: 95,
        isManual: false,
      },
    });

    const aliceExport = await buildAccountDataExport({
      scopeId: 'user:alice',
      libraryRepository: libraryRepo,
    });

    expect(aliceExport.scopeId).toBe('user:alice');
    expect(aliceExport.entries).toHaveLength(1);
    expect(aliceExport.entries[0]?.mediaId).toBe('alice-movie-1');
    expect(aliceExport.entries[0]?.privateNote).toBe('Alice personal note');
    expect(aliceExport.entries.some((entry) => entry.mediaId === 'bob-movie-2')).toBe(false);

    const exportKeys = Object.keys(aliceExport);
    expect(exportKeys.sort()).toEqual([
      'entries',
      'exportedAt',
      'manualMedia',
      'scopeId',
      'unitProgress',
    ]);

    const firstEntry = aliceExport.entries[0];
    expect(firstEntry).toBeDefined();
    if (firstEntry !== undefined) {
      const entryKeys = Object.keys(firstEntry);
      expect(entryKeys).not.toContain('scopeId');
      expect(entryKeys).not.toContain('syncState');
      expect(entryKeys).not.toContain('revision');
      expect(entryKeys).not.toContain('activeRunId');
    }
  });

  it('requires explicit confirmation before deleting account and leaves data intact when unconfirmed', async () => {
    const secureStore = createMemorySecureStore();
    const storage = new RememberMeStorageAdapter({
      driver: secureStore.driver,
      initialRememberMe: true,
    });
    const authRepo = new LocalPrototypeAuthRepository({ storage });
    const libraryRepo = new SqliteLibraryRepository(new MemorySqliteDriver());
    const profileRepo = new InMemoryProfileRepository();
    const queryClient = createAppQueryClient();

    await executeSignIn({
      email: 'demo@mangux.app',
      password: 'password123',
      rememberMe: true,
      authRepository: authRepo,
      libraryRepository: libraryRepo,
      queryClient,
    });

    const scopeId = useAuthStore.getState().activeScopeId;
    const userId = useAuthStore.getState().userId;

    await profileRepo.updateProfile(
      userId ?? 'proto-user-1',
      {
        displayName: 'Demo User',
        handle: 'demo_public',
        bio: 'Public bio',
        visibility: 'public',
        showStats: true,
        showShowcase: true,
        showcaseMediaIds: [],
      },
      {
        isOnline: true,
        showcaseCandidates: [],
        stats: null,
        attributions: [],
      },
    );

    await libraryRepo.addOrGetEntry({
      scopeId,
      media: {
        mediaId: 'm-del-1',
        mediaKind: 'anime',
        trackingFormat: 'episode',
        title: 'Demo Anime',
        posterUrl: null,
        totalUnits: 12,
        releaseStatus: 'completed',
        runtimeMinutes: 24,
        isManual: false,
      },
    });

    const rejected = await executeAccountDeletion({
      confirmation: { confirmed: true, confirmationText: 'NOPE' },
      userId,
      activeScopeId: scopeId,
      authRepository: authRepo,
      libraryRepository: libraryRepo,
      profileRepository: profileRepo,
      queryClient,
    });
    expect(rejected.ok).toBe(false);
    expect((await profileRepo.getPublicProfileByHandle('demo_public')).status).toBe('available');
    expect(await libraryRepo.listEntries(scopeId)).toHaveLength(1);
  });

  it('closes public profile immediately, purges sensitive local scope, clears cache and auth storage on confirmed deletion', async () => {
    const secureStore = createMemorySecureStore();
    const storage = new RememberMeStorageAdapter({
      driver: secureStore.driver,
      initialRememberMe: true,
    });
    const authRepo = new LocalPrototypeAuthRepository({ storage });
    const libraryRepo = new SqliteLibraryRepository(new MemorySqliteDriver());
    const profileRepo = new InMemoryProfileRepository();
    const queryClient = createAppQueryClient();

    await executeSignIn({
      email: 'demo@mangux.app',
      password: 'password123',
      rememberMe: true,
      authRepository: authRepo,
      libraryRepository: libraryRepo,
      queryClient,
    });

    const scopeId = useAuthStore.getState().activeScopeId;
    const userId = useAuthStore.getState().userId;
    expect(secureStore.store.size).toBeGreaterThan(0);

    queryClient.setQueryData(['profile', scopeId], { cached: true });

    await profileRepo.updateProfile(
      userId ?? 'proto-user-1',
      {
        displayName: 'Demo User',
        handle: 'demo_public',
        bio: 'Public bio',
        visibility: 'public',
        showStats: true,
        showShowcase: true,
        showcaseMediaIds: [],
      },
      {
        isOnline: true,
        showcaseCandidates: [],
        stats: null,
        attributions: [],
      },
    );

    await libraryRepo.addOrGetEntry({
      scopeId,
      media: {
        mediaId: 'm-del-1',
        mediaKind: 'anime',
        trackingFormat: 'episode',
        title: 'Demo Anime',
        posterUrl: null,
        totalUnits: 12,
        releaseStatus: 'completed',
        runtimeMinutes: 24,
        isManual: false,
      },
    });
    await libraryRepo.addOrGetEntry({
      scopeId: 'user:other-user',
      media: {
        mediaId: 'm-other-1',
        mediaKind: 'movie',
        trackingFormat: 'movie',
        title: 'Other Account Movie',
        posterUrl: null,
        totalUnits: 1,
        releaseStatus: 'completed',
        runtimeMinutes: 100,
        isManual: false,
      },
    });

    const result = await executeAccountDeletion({
      confirmation: {
        confirmed: true,
        confirmationText: ACCOUNT_DELETION_CONFIRMATION_WORD,
      },
      userId,
      activeScopeId: scopeId,
      authRepository: authRepo,
      libraryRepository: libraryRepo,
      profileRepository: profileRepo,
      queryClient,
    });

    expect(result).toEqual({
      ok: true,
      purgedScopeId: scopeId,
      publicProfileClosed: true,
    });

    expect(await profileRepo.getPublicProfileByHandle('demo_public')).toEqual({
      status: 'unavailable',
    });
    expect(await profileRepo.isHandleRetired('demo_public')).toBe(true);
    expect(await libraryRepo.listEntries(scopeId)).toHaveLength(0);
    expect(await libraryRepo.listOutbox(scopeId)).toHaveLength(0);
    expect(await libraryRepo.listEntries('user:other-user')).toHaveLength(1);
    expect(queryClient.getQueryData(['profile', scopeId])).toBeUndefined();
    expect(secureStore.store.size).toBe(0);
    expect(useAuthStore.getState().status).toBe('guest');
    expect(useAuthStore.getState().activeScopeId).toBe('guest');
  });
});
