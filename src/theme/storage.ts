import type { StateStorage } from 'zustand/middleware';

interface AsyncStorageLike {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

const memoryFallback = new Map<string, string>();
let cachedStorage: AsyncStorageLike | null | undefined = undefined;

function isJestEnvironment(): boolean {
  return typeof process !== 'undefined' && Boolean(process.env?.JEST_WORKER_ID);
}

function isAsyncStorageLike(value: unknown): value is AsyncStorageLike {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = Object.entries(value);
  const methods = new Map(candidate);
  return (
    typeof methods.get('getItem') === 'function' &&
    typeof methods.get('setItem') === 'function' &&
    typeof methods.get('removeItem') === 'function'
  );
}

async function loadNativeStorage(): Promise<AsyncStorageLike | null> {
  if (cachedStorage !== undefined) {
    return cachedStorage;
  }
  if (isJestEnvironment()) {
    cachedStorage = null;
    return null;
  }
  try {
    const mod: unknown = await import('@react-native-async-storage/async-storage');
    if (typeof mod === 'object' && mod !== null && 'default' in mod) {
      const defaultExport = Reflect.get(mod, 'default');
      if (isAsyncStorageLike(defaultExport)) {
        cachedStorage = defaultExport;
        return cachedStorage;
      }
    }
    if (isAsyncStorageLike(mod)) {
      cachedStorage = mod;
      return cachedStorage;
    }
  } catch {
    cachedStorage = null;
    return null;
  }
  cachedStorage = null;
  return null;
}

export function createSafeAsyncStorage(): StateStorage {
  return {
    getItem: async (name: string): Promise<string | null> => {
      const storage = await loadNativeStorage();
      if (storage !== null) {
        try {
          return await storage.getItem(name);
        } catch {
          return memoryFallback.get(name) ?? null;
        }
      }
      return memoryFallback.get(name) ?? null;
    },
    setItem: async (name: string, value: string): Promise<void> => {
      memoryFallback.set(name, value);
      const storage = await loadNativeStorage();
      if (storage !== null) {
        try {
          await storage.setItem(name, value);
        } catch {
          return;
        }
      }
    },
    removeItem: async (name: string): Promise<void> => {
      memoryFallback.delete(name);
      const storage = await loadNativeStorage();
      if (storage !== null) {
        try {
          await storage.removeItem(name);
        } catch {
          return;
        }
      }
    },
  };
}
