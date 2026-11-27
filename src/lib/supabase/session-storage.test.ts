jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));

import {
  createManguxSupabaseClient,
  RememberMeStorageAdapter,
  type SecureStoreDriver,
  type StorageErrorReason,
} from './index';

function createMemorySecureStoreDriver(): {
  driver: SecureStoreDriver;
  store: Map<string, string>;
  setLocked: (locked: boolean) => void;
} {
  const store = new Map<string, string>();
  let locked = false;

  const assertUnlocked = (): void => {
    if (locked) {
      throw new Error('KEYCHAIN_LOCKED');
    }
  };

  const driver: SecureStoreDriver = {
    async getItemAsync(key: string): Promise<string | null> {
      assertUnlocked();
      return store.get(key) ?? null;
    },
    async setItemAsync(key: string, value: string): Promise<void> {
      assertUnlocked();
      const bytes = new TextEncoder().encode(value).length;
      if (bytes > 2048) {
        throw new Error(`VALUE_EXCEEDS_2048_BYTES:${bytes}`);
      }
      store.set(key, value);
    },
    async deleteItemAsync(key: string): Promise<void> {
      assertUnlocked();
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

describe('RememberMeStorageAdapter', () => {
  it('chunks payloads larger than 2048 bytes safely and restores them across process restarts', async () => {
    const mock = createMemorySecureStoreDriver();
    const errors: StorageErrorReason[] = [];

    const firstProcess = new RememberMeStorageAdapter({
      driver: mock.driver,
      initialRememberMe: true,
      maxChunkBytes: 1500,
      onStorageError: (reason) => errors.push(reason),
    });

    const largeSession = JSON.stringify({
      access_token: 'ğşıöçİ'.repeat(500),
      refresh_token: 'r'.repeat(1200),
      user: { id: 'u-1' },
    });

    expect(new TextEncoder().encode(largeSession).length).toBeGreaterThan(2048);

    await firstProcess.setItem('sb-mangux-auth-token', largeSession);
    expect(mock.store.size).toBeGreaterThan(2);

    for (const storedValue of mock.store.values()) {
      expect(new TextEncoder().encode(storedValue).length).toBeLessThanOrEqual(2048);
    }

    const restartedProcess = new RememberMeStorageAdapter({
      driver: mock.driver,
      initialRememberMe: true,
      maxChunkBytes: 1500,
      onStorageError: (reason) => errors.push(reason),
    });

    const restored = await restartedProcess.getItem('sb-mangux-auth-token');
    expect(restored).toBe(largeSession);
    expect(errors).toEqual([]);
  });

  it('keeps session only in memory when rememberMe is false and loses it on restart', async () => {
    const mock = createMemorySecureStoreDriver();
    const adapter = new RememberMeStorageAdapter({
      driver: mock.driver,
      initialRememberMe: false,
    });

    await adapter.setItem('sb-mangux-auth-token', 'ephemeral-session');
    expect(mock.store.size).toBe(0);
    expect(await adapter.getItem('sb-mangux-auth-token')).toBe('ephemeral-session');

    const restarted = new RememberMeStorageAdapter({
      driver: mock.driver,
      initialRememberMe: false,
    });
    expect(await restarted.getItem('sb-mangux-auth-token')).toBeNull();
  });

  it('immediately wipes persisted SecureStore keys and chunks when toggling rememberMe to false', async () => {
    const mock = createMemorySecureStoreDriver();
    const adapter = new RememberMeStorageAdapter({
      driver: mock.driver,
      initialRememberMe: true,
      maxChunkBytes: 500,
    });

    const payload = 'x'.repeat(2600);
    await adapter.setItem('sb-mangux-auth-token', payload);
    expect(mock.store.size).toBeGreaterThan(4);

    await adapter.setRememberMe(false);
    expect(mock.store.size).toBe(0);
    expect(await adapter.getItem('sb-mangux-auth-token')).toBe(payload);

    const restarted = new RememberMeStorageAdapter({
      driver: mock.driver,
      initialRememberMe: true,
      maxChunkBytes: 500,
    });
    expect(await restarted.getItem('sb-mangux-auth-token')).toBeNull();
  });

  it('emits reauthRequired and returns null when SecureStore is locked or corrupted', async () => {
    const mock = createMemorySecureStoreDriver();
    const errors: StorageErrorReason[] = [];
    const adapter = new RememberMeStorageAdapter({
      driver: mock.driver,
      initialRememberMe: true,
      maxChunkBytes: 400,
      onStorageError: (reason) => errors.push(reason),
    });

    await adapter.setItem('sb-mangux-auth-token', 'a'.repeat(1000));

    mock.setLocked(true);
    const lockedRead = await adapter.getItem('sb-mangux-auth-token');
    expect(lockedRead).toBeNull();
    expect(errors).toEqual(['reauthRequired']);

    mock.setLocked(false);
    mock.store.delete('sb-mangux-auth-token__c1');
    const corruptRead = await adapter.getItem('sb-mangux-auth-token');
    expect(corruptRead).toBeNull();
    expect(errors).toEqual(['reauthRequired', 'reauthRequired']);
  });

  it('cleans up leftover chunks when a previously chunked value shrinks to a single chunk', async () => {
    const mock = createMemorySecureStoreDriver();
    const adapter = new RememberMeStorageAdapter({
      driver: mock.driver,
      initialRememberMe: true,
      maxChunkBytes: 300,
    });

    await adapter.setItem('sb-session', 'z'.repeat(1200));
    expect(mock.store.has('sb-session__c0')).toBe(true);
    expect(mock.store.has('sb-session__c3')).toBe(true);

    await adapter.setItem('sb-session', 'small');
    expect(mock.store.has('sb-session__c0')).toBe(false);
    expect(mock.store.has('sb-session__c3')).toBe(false);
    expect(await adapter.getItem('sb-session')).toBe('small');
  });

  it('restores rememberMe state on cold restart via bootstrapFromDriver without initialRememberMe', async () => {
    const mock = createMemorySecureStoreDriver();
    const initialAdapter = new RememberMeStorageAdapter({ driver: mock.driver });

    await initialAdapter.setRememberMe(true);
    await initialAdapter.setItem('sb-mangux-auth-token', 'persisted-cold-session');
    expect(mock.store.get('mangux_auth_remember_me_flag_v1')).toBe('1');

    const coldRestartedOn = new RememberMeStorageAdapter({ driver: mock.driver });
    expect(coldRestartedOn.isRememberMeEnabled()).toBe(false);
    expect(await coldRestartedOn.bootstrapFromDriver()).toBe(true);
    expect(coldRestartedOn.isRememberMeEnabled()).toBe(true);
    expect(await coldRestartedOn.getItem('sb-mangux-auth-token')).toBe('persisted-cold-session');

    await coldRestartedOn.setRememberMe(false);
    expect(mock.store.has('mangux_auth_remember_me_flag_v1')).toBe(false);
    expect(mock.store.size).toBe(0);

    const coldRestartedOff = new RememberMeStorageAdapter({ driver: mock.driver });
    expect(await coldRestartedOff.bootstrapFromDriver()).toBe(false);
    expect(coldRestartedOff.isRememberMeEnabled()).toBe(false);
    expect(await coldRestartedOff.getItem('sb-mangux-auth-token')).toBeNull();
  });

  it('clears orphaned persisted keys during bootstrapFromDriver when rememberMe flag is missing', async () => {
    const mock = createMemorySecureStoreDriver();
    const writer = new RememberMeStorageAdapter({
      driver: mock.driver,
      initialRememberMe: true,
    });
    await writer.setItem('sb-orphaned-key', 'stale-token');
    expect(mock.store.has('sb-orphaned-key')).toBe(true);
    expect(mock.store.has('mangux_auth_remember_me_flag_v1')).toBe(false);

    const restarted = new RememberMeStorageAdapter({ driver: mock.driver });
    expect(await restarted.bootstrapFromDriver()).toBe(false);
    expect(mock.store.size).toBe(0);
    expect(await restarted.getItem('sb-orphaned-key')).toBeNull();
  });
});

describe('createManguxSupabaseClient', () => {
  it('returns null cleanly when environment variables are unconfigured', () => {
    const client = createManguxSupabaseClient({ url: undefined, publishableKey: undefined });
    expect(client).toBeNull();
  });

  it('rejects service_role JWTs and secret keys', () => {
    const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url');
    const fakeServiceJwt = `${header}.${payload}.sig`;

    expect(() =>
      createManguxSupabaseClient({
        url: 'https://example.supabase.co',
        publishableKey: fakeServiceJwt,
      }),
    ).toThrow('SUPABASE_CLIENT_MUST_USE_PUBLISHABLE_KEY');

    expect(() =>
      createManguxSupabaseClient({
        url: 'https://example.supabase.co',
        publishableKey: 'sb_secret_forbidden',
      }),
    ).toThrow('SUPABASE_CLIENT_MUST_USE_PUBLISHABLE_KEY');
  });

  it('creates a typed client with a valid publishable key', () => {
    const mock = createMemorySecureStoreDriver();
    const storage = new RememberMeStorageAdapter({ driver: mock.driver, initialRememberMe: false });
    const client = createManguxSupabaseClient({
      url: 'https://example.supabase.co',
      publishableKey: 'sb_publishable_valid_key',
      storage,
    });
    expect(client).not.toBeNull();
  });
});
