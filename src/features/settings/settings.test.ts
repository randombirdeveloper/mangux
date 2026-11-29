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

import {
  INITIAL_AGE_POLICY_STATE,
  LocalPrototypeAuthRepository,
  executeSignIn,
  hydrateAccountAgePolicy,
  resolveEffectiveSafeMode,
  useAgePolicyStore,
  useAuthStore,
} from '@/features/auth';
import { SqliteLibraryRepository } from '@/features/library';
import { InMemoryProfileRepository } from '@/features/profile';
import { SqliteTierListRepository, createBoard } from '@/features/tier-lists/core';
import { createAppQueryClient } from '@/lib/query';
import { MemorySqliteDriver } from '@/lib/storage';
import {
  RememberMeStorageAdapter,
  createManguxSupabaseClient,
  type SecureStoreDriver,
} from '@/lib/supabase';

import {
  AccountDataRemoteError,
  SupabaseAccountDataRemoteAdapter,
  createDefaultAccountDataRemoteAdapter,
  type AccountDataRemoteAdapter,
  type AccountDataRpcClient,
} from './account-data-remote';
import {
  cleanupStaleExportTempFiles,
  deliverExportJson,
  type ExportFileSystemPort,
} from './export-delivery';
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
      'exportedAt',
      'hasUnsyncedLocalChanges',
      'pendingOutboxCount',
      'schemaVersion',
      'scopeType',
      'sections',
      'snapshotSource',
    ]);
    expect(aliceExport.schemaVersion).toBe(1);
    expect(aliceExport.scopeType).toBe('account');
    expect(aliceExport.snapshotSource).toBe('localSqlite');
    expect(aliceExport.hasUnsyncedLocalChanges).toBe(true);
    expect(aliceExport.pendingOutboxCount).toBe(2);
    expect(Object.keys(aliceExport.sections).sort()).toEqual([
      'entries',
      'manualMedia',
      'preferences',
      'profile',
      'stats',
      'unitProgress',
    ]);
    expect(aliceExport.sections.entries).toHaveLength(1);
    expect(aliceExport.sections.stats.countsByKind.movie).toBe(1);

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

  it('validates Supabase account export and deletion RPC responses and maps RPC errors', async () => {
    const mockClient: AccountDataRpcClient = {
      async rpc(
        fn: string,
        params?: { readonly p_confirmation?: string; readonly p_status_token?: string },
      ) {
        if (fn === 'request_account_export') {
          return {
            data: {
              requestId: 'exp-1',
              status: 'pending',
              requestedAt: '2026-11-26T00:00:00Z',
            },
            error: null,
          };
        }
        if (fn === 'get_account_deletion_status') {
          if (params?.p_status_token === 'valid-token') {
            return {
              data: {
                found: true,
                status: 'completed',
                requestedAt: '2026-11-26T00:01:00Z',
                completedAt: '2026-11-26T00:05:00Z',
                expiresAt: '2026-12-26T00:01:00Z',
              },
              error: null,
            };
          }
          return { data: { found: false }, error: null };
        }
        return {
          data: {
            requestId: 'del-1',
            status: 'pending',
            profileClosed: params?.p_confirmation === 'DELETE',
            requestedAt: '2026-11-26T00:01:00Z',
            statusToken: 'valid-token',
            statusExpiresAt: '2026-12-26T00:01:00Z',
          },
          error: null,
        };
      },
      from: () => ({
        select: () => ({
          eq: (_col, val) => ({
            maybeSingle: async () =>
              val === 'exp-ready'
                ? {
                    data: {
                      id: 'exp-ready',
                      status: 'completed',
                      storage_object_path: 'user-1/exp-ready.json',
                    },
                    error: null,
                  }
                : {
                    data: {
                      id: val,
                      status: 'pending',
                      storage_object_path: null,
                    },
                    error: null,
                  },
          }),
        }),
      }),
      storage: {
        from: () => ({
          download: async () => ({
            data: JSON.stringify({ schemaVersion: 1, sections: {} }),
            error: null,
          }),
        }),
      },
    };

    const adapter = new SupabaseAccountDataRemoteAdapter(mockClient);
    await expect(adapter.requestExport()).resolves.toEqual({
      requestId: 'exp-1',
      status: 'pending',
      requestedAt: '2026-11-26T00:00:00Z',
    });
    await expect(adapter.downloadAccountExport('exp-pending')).resolves.toEqual({
      status: 'pending',
      exportStatus: 'pending',
    });
    await expect(adapter.downloadAccountExport('exp-ready')).resolves.toEqual({
      status: 'ready',
      payload: { schemaVersion: 1, sections: {} },
    });
    await expect(adapter.requestDeletion('DELETE')).resolves.toEqual({
      requestId: 'del-1',
      status: 'pending',
      profileClosed: true,
      requestedAt: '2026-11-26T00:01:00Z',
      statusToken: 'valid-token',
      statusExpiresAt: '2026-12-26T00:01:00Z',
    });
    await expect(adapter.checkDeletionStatus('valid-token')).resolves.toEqual({
      found: true,
      status: 'completed',
      requestedAt: '2026-11-26T00:01:00Z',
      completedAt: '2026-11-26T00:05:00Z',
      expiresAt: '2026-12-26T00:01:00Z',
    });
    await expect(adapter.checkDeletionStatus('missing')).resolves.toEqual({
      found: false,
    });

    const unauthorizedClient: AccountDataRpcClient = {
      async rpc() {
        return { data: null, error: { message: 'UNAUTHORIZED' } };
      },
    };
    const unauthorizedAdapter = new SupabaseAccountDataRemoteAdapter(unauthorizedClient);
    await expect(unauthorizedAdapter.requestExport()).rejects.toMatchObject({
      appError: { kind: 'reauthRequired', messageKey: 'errors:reauthRequired', retryable: false },
    });

    const invalidConfirmationClient: AccountDataRpcClient = {
      async rpc() {
        return { data: null, error: { message: 'INVALID_DELETION_CONFIRMATION' } };
      },
    };
    const invalidAdapter = new SupabaseAccountDataRemoteAdapter(invalidConfirmationClient);
    await expect(invalidAdapter.requestDeletion('WRONG')).rejects.toMatchObject({
      appError: {
        kind: 'validation',
        messageKey: 'errors:validation',
        field: 'confirmation',
        retryable: false,
      },
    });

    const malformedPayloadClient: AccountDataRpcClient = {
      async rpc() {
        return { data: { unexpected: true }, error: null };
      },
    };
    const malformedAdapter = new SupabaseAccountDataRemoteAdapter(malformedPayloadClient);
    await expect(malformedAdapter.requestExport()).rejects.toMatchObject({
      appError: { kind: 'network', messageKey: 'errors:network', retryable: true },
    });

    const networkRejectClient: AccountDataRpcClient = {
      async rpc() {
        throw new Error('Failed to fetch');
      },
    };
    const networkAdapter = new SupabaseAccountDataRemoteAdapter(networkRejectClient);
    await expect(networkAdapter.requestDeletion('DELETE')).rejects.toMatchObject({
      appError: { kind: 'network', messageKey: 'errors:network', retryable: true },
    });

    expect(createDefaultAccountDataRemoteAdapter(null)).toBeNull();
    const realTypedClient = createManguxSupabaseClient({
      url: 'https://example.supabase.co',
      publishableKey: 'sb_publishable_test_key',
    });
    expect(createDefaultAccountDataRemoteAdapter(realTypedClient)).toBeInstanceOf(
      SupabaseAccountDataRemoteAdapter,
    );
    await realTypedClient?.auth.stopAutoRefresh();
  });

  it('calls remote export RPC before local export only when authenticated userId and remoteAdapter exist', async () => {
    const libraryRepo = new SqliteLibraryRepository(new MemorySqliteDriver());
    await libraryRepo.initialize();

    const requestExport = jest.fn(async () => ({
      requestId: 'exp-auth-1',
      status: 'pending',
      requestedAt: '2026-11-26T00:00:00Z',
    }));
    const remoteAdapter: AccountDataRemoteAdapter = {
      requestExport,
      requestDeletion: jest.fn(async () => ({
        requestId: 'del-unused',
        status: 'pending',
        profileClosed: true,
        requestedAt: '2026-11-26T00:00:00Z',
      })),
    };

    await buildAccountDataExport({
      scopeId: 'guest',
      libraryRepository: libraryRepo,
      userId: null,
      remoteAdapter,
    });
    expect(requestExport).not.toHaveBeenCalled();

    await buildAccountDataExport({
      scopeId: 'user:alice',
      libraryRepository: libraryRepo,
      userId: 'alice',
      remoteAdapter,
    });
    expect(requestExport).toHaveBeenCalledTimes(1);
  });

  it('preserves local scope, profile, cache, and auth session when remote deletion RPC fails or returns profileClosed false', async () => {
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
    queryClient.setQueryData(['profile', scopeId], { cached: true });

    await profileRepo.updateProfile(
      userId ?? 'proto-user-1',
      {
        displayName: 'Demo User',
        handle: 'demo_keep',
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
        mediaId: 'm-keep-1',
        mediaKind: 'anime',
        trackingFormat: 'episode',
        title: 'Keep Anime',
        posterUrl: null,
        totalUnits: 12,
        releaseStatus: 'completed',
        runtimeMinutes: 24,
        isManual: false,
      },
    });

    const failingAdapter: AccountDataRemoteAdapter = {
      requestExport: jest.fn(async () => ({
        requestId: 'exp-1',
        status: 'pending',
        requestedAt: '2026-11-26T00:00:00Z',
      })),
      requestDeletion: jest.fn(async () => {
        throw new AccountDataRemoteError({
          kind: 'reauthRequired',
          messageKey: 'errors:reauthRequired',
          retryable: false,
        });
      }),
    };

    const failedResult = await executeAccountDeletion({
      confirmation: {
        confirmed: true,
        confirmationText: '  delete  ',
      },
      userId,
      activeScopeId: scopeId,
      authRepository: authRepo,
      libraryRepository: libraryRepo,
      profileRepository: profileRepo,
      queryClient,
      remoteAdapter: failingAdapter,
    });

    expect(failingAdapter.requestDeletion).toHaveBeenCalledWith('DELETE');
    expect(failedResult).toEqual({
      ok: false,
      error: {
        kind: 'reauthRequired',
        messageKey: 'errors:reauthRequired',
        retryable: false,
      },
    });
    expect((await profileRepo.getPublicProfileByHandle('demo_keep')).status).toBe('available');
    expect(await profileRepo.isHandleRetired('demo_keep')).toBe(false);
    expect(await libraryRepo.listEntries(scopeId)).toHaveLength(1);
    expect(queryClient.getQueryData(['profile', scopeId])).toEqual({ cached: true });
    expect(secureStore.store.size).toBeGreaterThan(0);
    expect(useAuthStore.getState().status).toBe('authenticated');

    const unclosedAdapter: AccountDataRemoteAdapter = {
      requestExport: failingAdapter.requestExport,
      requestDeletion: jest.fn(async () => ({
        requestId: 'del-2',
        status: 'pending',
        profileClosed: false,
        requestedAt: '2026-11-26T00:00:00Z',
      })),
    };

    const unclosedResult = await executeAccountDeletion({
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
      remoteAdapter: unclosedAdapter,
    });

    expect(unclosedResult.ok).toBe(false);
    expect((await profileRepo.getPublicProfileByHandle('demo_keep')).status).toBe('available');
    expect(await libraryRepo.listEntries(scopeId)).toHaveLength(1);
    expect(useAuthStore.getState().status).toBe('authenticated');

    queryClient.clear();
  });

  it('delivers export JSON across native file share, Share.share fallback, web download, and sweeps stale temp files', async () => {
    const files = new Map<string, string>([
      ['file:///cache/mangux-export-old-1.json', '{}'],
      ['file:///cache/mangux-export-old-2.json', '{}'],
      ['file:///cache/unrelated-image.png', 'png'],
    ]);

    const fileSystemPort: ExportFileSystemPort = {
      cacheDirectory: 'file:///cache/',
      async writeAsStringAsync(fileUri, contents) {
        files.set(fileUri, contents);
      },
      async readDirectoryAsync(dirUri) {
        const names: string[] = [];
        for (const key of files.keys()) {
          if (key.startsWith(dirUri)) {
            names.push(key.slice(dirUri.length));
          }
        }
        return names;
      },
      async deleteAsync(fileUri) {
        files.delete(fileUri);
      },
    };

    const sweptCount = await cleanupStaleExportTempFiles({
      platformOs: 'ios',
      fileSystem: fileSystemPort,
    });
    expect(sweptCount).toBe(2);
    expect(files.has('file:///cache/unrelated-image.png')).toBe(true);
    expect(files.size).toBe(1);

    const sharedUrls: string[] = [];
    const nativeFileRes = await deliverExportJson(
      { schemaVersion: 1, hello: 'world' },
      {
        platformOs: 'ios',
        fileSystem: fileSystemPort,
        sharing: {
          isAvailableAsync: async () => true,
          shareAsync: async (url) => {
            sharedUrls.push(url);
            expect(files.has(url)).toBe(true);
          },
        },
        nowMs: () => 123456,
      },
    );
    expect(nativeFileRes).toEqual({
      delivered: true,
      channel: 'nativeFileShare',
      fileName: 'mangux-export-123456.json',
    });
    expect(sharedUrls).toEqual(['file:///cache/mangux-export-123456.json']);
    expect(files.has('file:///cache/mangux-export-123456.json')).toBe(false);

    await expect(
      deliverExportJson(
        { schemaVersion: 1 },
        {
          platformOs: 'android',
          fileSystem: fileSystemPort,
          sharing: {
            isAvailableAsync: async () => true,
            shareAsync: async () => {
              throw new Error('Share sheet failed');
            },
          },
          nowMs: () => 222222,
        },
      ),
    ).rejects.toThrow('Share sheet failed');
    expect(files.has('file:///cache/mangux-export-222222.json')).toBe(false);

    const fallbackMessages: string[] = [];
    const fallbackRes = await deliverExportJson(
      { schemaVersion: 1, fallback: true },
      {
        platformOs: 'ios',
        fileSystem: fileSystemPort,
        sharing: {
          isAvailableAsync: async () => false,
          shareAsync: async () => undefined,
        },
        nativeShare: async (input) => {
          fallbackMessages.push(input.message);
        },
        nowMs: () => 333333,
      },
    );
    expect(fallbackRes.channel).toBe('nativeTextShare');
    expect(fallbackMessages[0]).toContain('"fallback": true');

    const webDownloads: Array<{ readonly json: string; readonly name: string }> = [];
    const webRes = await deliverExportJson(
      { schemaVersion: 1, web: true },
      {
        platformOs: 'web',
        webDownload: (json, name) => {
          webDownloads.push({ json, name });
        },
        nowMs: () => 444444,
      },
    );
    expect(webRes).toEqual({
      delivered: true,
      channel: 'webDownload',
      fileName: 'mangux-export-444444.json',
    });
    expect(webDownloads[0]?.json).toContain('"web": true');
  });

  it('exports and purges scope-isolated tier boards alongside account library data', async () => {
    const sharedDriver = new MemorySqliteDriver();
    const libraryRepo = new SqliteLibraryRepository(sharedDriver);
    const tierRepo = new SqliteTierListRepository(sharedDriver);
    const secureStore = createMemorySecureStore();
    const storage = new RememberMeStorageAdapter({
      driver: secureStore.driver,
      initialRememberMe: true,
    });
    const authRepo = new LocalPrototypeAuthRepository({ storage });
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

    await tierRepo.initialize();
    const aliceDoc = createBoard({
      kind: 'list',
      title: 'Alice Tier Board',
      now: () => '2026-11-26T00:00:00.000Z',
    });
    await tierRepo.saveBoardDraft({ scopeId, document: aliceDoc });

    const otherDoc = createBoard({
      kind: 'list',
      title: 'Other Account Board',
      now: () => '2026-11-26T00:00:00.000Z',
    });
    await tierRepo.saveBoardDraft({ scopeId: 'user:other-tier-user', document: otherDoc });

    const exported = await buildAccountDataExport({
      scopeId,
      libraryRepository: libraryRepo,
      tierListsRepository: tierRepo,
    });

    expect(exported.sections.tierBoards).toHaveLength(1);
    expect(exported.sections.tierBoards?.[0]?.title).toBe('Alice Tier Board');
    expect(
      exported.sections.tierBoards?.some((board) => board.title === 'Other Account Board'),
    ).toBe(false);

    const deletionResult = await executeAccountDeletion({
      confirmation: {
        confirmed: true,
        confirmationText: ACCOUNT_DELETION_CONFIRMATION_WORD,
      },
      userId,
      activeScopeId: scopeId,
      authRepository: authRepo,
      libraryRepository: libraryRepo,
      profileRepository: profileRepo,
      tierListsRepository: tierRepo,
      queryClient,
    });

    expect(deletionResult.ok).toBe(true);
    expect(await tierRepo.listBoards(scopeId)).toHaveLength(0);
    expect(await tierRepo.listOutbox(scopeId)).toHaveLength(0);
    expect(await tierRepo.listBoards('user:other-tier-user')).toHaveLength(1);
  });
});

describe('Settings 18+ adult content filter policy', () => {
  beforeEach(() => {
    useAuthStore.getState().resetAuthStore();
    useAgePolicyStore.setState(INITIAL_AGE_POLICY_STATE);
  });

  it('hides 18+ content by default for guests and allows toggling visibility', () => {
    expect(useAgePolicyStore.getState().guestShowAdultContent).toBe(false);
    expect(
      resolveEffectiveSafeMode({
        authStatus: 'guest',
        guestShowAdultContent: useAgePolicyStore.getState().guestShowAdultContent,
        accountSafeMode: useAgePolicyStore.getState().accountSafeMode,
        accountSafeModeLocked: useAgePolicyStore.getState().accountSafeModeLocked,
      }),
    ).toBe(true);

    useAgePolicyStore.getState().setGuestShowAdultContent(true);
    expect(useAgePolicyStore.getState().guestShowAdultContent).toBe(true);
    expect(
      resolveEffectiveSafeMode({
        authStatus: 'guest',
        guestShowAdultContent: useAgePolicyStore.getState().guestShowAdultContent,
        accountSafeMode: useAgePolicyStore.getState().accountSafeMode,
        accountSafeModeLocked: useAgePolicyStore.getState().accountSafeModeLocked,
      }),
    ).toBe(false);

    useAgePolicyStore.getState().setGuestShowAdultContent(false);
    expect(
      resolveEffectiveSafeMode({
        authStatus: 'guest',
        guestShowAdultContent: useAgePolicyStore.getState().guestShowAdultContent,
        accountSafeMode: useAgePolicyStore.getState().accountSafeMode,
        accountSafeModeLocked: useAgePolicyStore.getState().accountSafeModeLocked,
      }),
    ).toBe(true);
  });

  it('locks safe mode for accounts under 18 and prevents unlocking 18+ content', async () => {
    const secureStore = createMemorySecureStore();
    const storage = new RememberMeStorageAdapter({
      driver: secureStore.driver,
      initialRememberMe: true,
    });
    const authRepo = new LocalPrototypeAuthRepository({ storage });
    const libraryRepo = new SqliteLibraryRepository(new MemorySqliteDriver());
    const queryClient = createAppQueryClient();

    await authRepo.signUpWithPassword({
      email: 'minor@mangux.app',
      password: 'password123',
      birthDate: '2012-06-15',
    });

    await executeSignIn({
      email: 'minor@mangux.app',
      password: 'password123',
      rememberMe: true,
      authRepository: authRepo,
      libraryRepository: libraryRepo,
      queryClient,
    });

    const policyState = useAgePolicyStore.getState();
    expect(policyState.accountSafeModeLocked).toBe(true);
    expect(policyState.accountSafeMode).toBe(true);
    expect(policyState.requiresBirthDate).toBe(false);
    expect(
      resolveEffectiveSafeMode({
        authStatus: 'authenticated',
        guestShowAdultContent: true,
        accountSafeMode: policyState.accountSafeMode,
        accountSafeModeLocked: policyState.accountSafeModeLocked,
      }),
    ).toBe(true);

    const unlockAttempt = await authRepo.setSafeMode(false);
    expect(unlockAttempt.ok).toBe(true);
    if (unlockAttempt.ok) {
      useAgePolicyStore.getState().applyAccountAgePolicy(unlockAttempt.data);
    }

    const updated = useAgePolicyStore.getState();
    expect(updated.accountSafeModeLocked).toBe(true);
    expect(updated.accountSafeMode).toBe(true);
    expect(
      resolveEffectiveSafeMode({
        authStatus: 'authenticated',
        guestShowAdultContent: true,
        accountSafeMode: updated.accountSafeMode,
        accountSafeModeLocked: updated.accountSafeModeLocked,
      }),
    ).toBe(true);

    queryClient.clear();
  });

  it('allows 18+ accounts to toggle safe mode on and off', async () => {
    const secureStore = createMemorySecureStore();
    const storage = new RememberMeStorageAdapter({
      driver: secureStore.driver,
      initialRememberMe: true,
    });
    const authRepo = new LocalPrototypeAuthRepository({ storage });
    const libraryRepo = new SqliteLibraryRepository(new MemorySqliteDriver());
    const queryClient = createAppQueryClient();

    await authRepo.signUpWithPassword({
      email: 'adult@mangux.app',
      password: 'password123',
      birthDate: '1998-04-10',
    });

    await executeSignIn({
      email: 'adult@mangux.app',
      password: 'password123',
      rememberMe: true,
      authRepository: authRepo,
      libraryRepository: libraryRepo,
      queryClient,
    });

    await hydrateAccountAgePolicy(authRepo);
    expect(useAgePolicyStore.getState().accountSafeModeLocked).toBe(false);
    expect(useAgePolicyStore.getState().accountSafeMode).toBe(true);
    expect(
      resolveEffectiveSafeMode({
        authStatus: 'authenticated',
        guestShowAdultContent: false,
        accountSafeMode: useAgePolicyStore.getState().accountSafeMode,
        accountSafeModeLocked: useAgePolicyStore.getState().accountSafeModeLocked,
      }),
    ).toBe(true);

    const showAdultResult = await authRepo.setSafeMode(false);
    expect(showAdultResult.ok).toBe(true);
    if (showAdultResult.ok) {
      useAgePolicyStore.getState().applyAccountAgePolicy(showAdultResult.data);
    }
    expect(useAgePolicyStore.getState().accountSafeMode).toBe(false);
    expect(
      resolveEffectiveSafeMode({
        authStatus: 'authenticated',
        guestShowAdultContent: false,
        accountSafeMode: useAgePolicyStore.getState().accountSafeMode,
        accountSafeModeLocked: useAgePolicyStore.getState().accountSafeModeLocked,
      }),
    ).toBe(false);

    const hideAdultResult = await authRepo.setSafeMode(true);
    expect(hideAdultResult.ok).toBe(true);
    if (hideAdultResult.ok) {
      useAgePolicyStore.getState().applyAccountAgePolicy(hideAdultResult.data);
    }
    expect(useAgePolicyStore.getState().accountSafeMode).toBe(true);
    expect(
      resolveEffectiveSafeMode({
        authStatus: 'authenticated',
        guestShowAdultContent: true,
        accountSafeMode: useAgePolicyStore.getState().accountSafeMode,
        accountSafeModeLocked: useAgePolicyStore.getState().accountSafeModeLocked,
      }),
    ).toBe(true);

    queryClient.clear();
  });
});
