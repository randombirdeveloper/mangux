import * as SecureStore from 'expo-secure-store';
import { z } from 'zod';

const CHUNK_MANIFEST_PREFIX = '__mangux_chunked_v1__:';
const KEY_REGISTRY_STORAGE_KEY = 'mangux_auth_persisted_keys_v1';
const REMEMBER_ME_FLAG_STORAGE_KEY = 'mangux_auth_remember_me_flag_v1';
const DEFAULT_MAX_CHUNK_BYTES = 1800;

const stringArraySchema = z.array(z.string());

export type StorageErrorReason = 'reauthRequired';

export interface SecureStoreDriver {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

export interface SupabaseAuthStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export interface RememberMeStorageOptions {
  readonly driver?: SecureStoreDriver;
  readonly initialRememberMe?: boolean;
  readonly maxChunkBytes?: number;
  readonly onStorageError?: (reason: StorageErrorReason) => void;
}

function createWebStorageDriver(): SecureStoreDriver {
  const memoryFallback = new Map<string, string>();
  const getLocalStorage = (): Storage | null => {
    try {
      if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
        return globalThis.localStorage;
      }
    } catch {
      return null;
    }
    return null;
  };

  return {
    async getItemAsync(key: string): Promise<string | null> {
      const storage = getLocalStorage();
      if (storage !== null) {
        try {
          return storage.getItem(key);
        } catch {
          return memoryFallback.get(key) ?? null;
        }
      }
      return memoryFallback.get(key) ?? null;
    },
    async setItemAsync(key: string, value: string): Promise<void> {
      memoryFallback.set(key, value);
      const storage = getLocalStorage();
      if (storage !== null) {
        try {
          storage.setItem(key, value);
        } catch {
          return;
        }
      }
    },
    async deleteItemAsync(key: string): Promise<void> {
      memoryFallback.delete(key);
      const storage = getLocalStorage();
      if (storage !== null) {
        try {
          storage.removeItem(key);
        } catch {
          return;
        }
      }
    },
  };
}

function isWebRuntime(): boolean {
  return typeof window !== 'undefined' && typeof document !== 'undefined';
}

export function createExpoSecureStoreDriver(): SecureStoreDriver {
  if (isWebRuntime()) {
    return createWebStorageDriver();
  }
  return {
    getItemAsync: (key: string) => SecureStore.getItemAsync(key),
    setItemAsync: (key: string, value: string) => SecureStore.setItemAsync(key, value),
    deleteItemAsync: (key: string) => SecureStore.deleteItemAsync(key),
  };
}

function sanitizeStorageKey(rawKey: string): string {
  const sanitized = rawKey.replace(/[^a-zA-Z0-9._-]/g, '_');
  return sanitized.length > 0 ? sanitized : 'mangux_empty_key';
}

function chunkKeyFor(baseKey: string, index: number): string {
  return `${baseKey}__c${index}`;
}

function measureUtf8Bytes(input: string): number {
  return new TextEncoder().encode(input).length;
}

function splitUtf8Chunks(value: string, maxChunkBytes: number): string[] {
  if (measureUtf8Bytes(value) <= maxChunkBytes) {
    return [value];
  }
  const chunks: string[] = [];
  let current = '';
  let currentBytes = 0;
  for (const char of value) {
    const charBytes = measureUtf8Bytes(char);
    if (currentBytes + charBytes > maxChunkBytes && current.length > 0) {
      chunks.push(current);
      current = char;
      currentBytes = charBytes;
    } else {
      current += char;
      currentBytes += charBytes;
    }
  }
  if (current.length > 0) {
    chunks.push(current);
  }
  return chunks;
}

function parseChunkManifest(raw: string): number | null {
  if (!raw.startsWith(CHUNK_MANIFEST_PREFIX)) {
    return null;
  }
  const countText = raw.slice(CHUNK_MANIFEST_PREFIX.length);
  if (!/^\d+$/.test(countText)) {
    return null;
  }
  const count = Number.parseInt(countText, 10);
  return Number.isSafeInteger(count) && count > 0 ? count : null;
}

export class RememberMeStorageAdapter implements SupabaseAuthStorage {
  private readonly driver: SecureStoreDriver;
  private readonly maxChunkBytes: number;
  private readonly onStorageError: ((reason: StorageErrorReason) => void) | undefined;
  private readonly explicitInitialRememberMe: boolean | undefined;
  private readonly storageErrorListeners = new Set<(reason: StorageErrorReason) => void>();
  private readonly memoryStore = new Map<string, string>();
  private rememberMe: boolean;

  constructor(options: RememberMeStorageOptions = {}) {
    this.driver = options.driver ?? createExpoSecureStoreDriver();
    this.explicitInitialRememberMe = options.initialRememberMe;
    this.rememberMe = options.initialRememberMe ?? false;
    this.maxChunkBytes = Math.max(64, options.maxChunkBytes ?? DEFAULT_MAX_CHUNK_BYTES);
    this.onStorageError = options.onStorageError;
  }

  public isRememberMeEnabled(): boolean {
    return this.rememberMe;
  }

  public async bootstrapFromDriver(): Promise<boolean> {
    try {
      const flag = await this.driver.getItemAsync(REMEMBER_ME_FLAG_STORAGE_KEY);
      if (flag === '1') {
        this.rememberMe = true;
        return true;
      }
      if (this.explicitInitialRememberMe === true) {
        this.rememberMe = true;
        return true;
      }
      this.rememberMe = false;
      await this.clearPersistedKeys();
      return false;
    } catch {
      this.emitStorageError();
      if (this.explicitInitialRememberMe !== true) {
        this.rememberMe = false;
      }
      return this.rememberMe;
    }
  }

  public async setRememberMe(enabled: boolean): Promise<void> {
    this.rememberMe = enabled;
    if (!enabled) {
      await this.clearPersistedKeys();
      return;
    }
    try {
      await this.driver.setItemAsync(REMEMBER_ME_FLAG_STORAGE_KEY, '1');
    } catch {
      this.emitStorageError();
    }
    for (const [key, value] of this.memoryStore.entries()) {
      await this.writeToSecureStore(key, value);
    }
  }

  public async getItem(key: string): Promise<string | null> {
    if (!this.rememberMe) {
      return this.memoryStore.get(key) ?? null;
    }
    try {
      const safeKey = sanitizeStorageKey(key);
      const raw = await this.driver.getItemAsync(safeKey);
      if (raw === null) {
        return null;
      }
      const chunkCount = parseChunkManifest(raw);
      if (chunkCount === null) {
        this.memoryStore.set(key, raw);
        return raw;
      }
      const parts: string[] = [];
      for (let i = 0; i < chunkCount; i += 1) {
        const part = await this.driver.getItemAsync(chunkKeyFor(safeKey, i));
        if (part === null) {
          this.memoryStore.delete(key);
          this.emitStorageError();
          return null;
        }
        parts.push(part);
      }
      const assembled = parts.join('');
      this.memoryStore.set(key, assembled);
      return assembled;
    } catch {
      this.memoryStore.delete(key);
      this.emitStorageError();
      return null;
    }
  }

  public async setItem(key: string, value: string): Promise<void> {
    this.memoryStore.set(key, value);
    if (!this.rememberMe) {
      await this.deleteFromSecureStoreQuietly(key);
      return;
    }
    await this.writeToSecureStore(key, value);
  }

  public async removeItem(key: string): Promise<void> {
    this.memoryStore.delete(key);
    await this.deleteFromSecureStoreQuietly(key);
  }

  public async clearPersistedKeys(): Promise<void> {
    const keysToDelete = new Set<string>(this.memoryStore.keys());
    try {
      const persistedKeys = await this.readPersistedRegistry();
      for (const key of persistedKeys) {
        keysToDelete.add(key);
      }
    } catch {
      this.emitStorageError();
    }
    for (const key of keysToDelete) {
      await this.deleteFromSecureStoreQuietly(key);
    }
    try {
      await this.driver.deleteItemAsync(KEY_REGISTRY_STORAGE_KEY);
    } catch {
      this.emitStorageError();
    }
    try {
      await this.driver.deleteItemAsync(REMEMBER_ME_FLAG_STORAGE_KEY);
    } catch {
      this.emitStorageError();
    }
  }

  public clearMemoryOnly(): void {
    this.memoryStore.clear();
  }

  public subscribeStorageError(listener: (reason: StorageErrorReason) => void): () => void {
    this.storageErrorListeners.add(listener);
    return () => {
      this.storageErrorListeners.delete(listener);
    };
  }

  private emitStorageError(): void {
    if (this.onStorageError !== undefined) {
      this.onStorageError('reauthRequired');
    }
    for (const listener of this.storageErrorListeners) {
      listener('reauthRequired');
    }
  }

  private async writeToSecureStore(key: string, value: string): Promise<void> {
    const safeKey = sanitizeStorageKey(key);
    try {
      const existingRaw = await this.driver.getItemAsync(safeKey);
      const previousChunks = existingRaw !== null ? parseChunkManifest(existingRaw) : null;
      const chunks = splitUtf8Chunks(value, this.maxChunkBytes);

      if (chunks.length === 1) {
        const single = chunks[0];
        if (single !== undefined) {
          await this.driver.setItemAsync(safeKey, single);
        }
        if (previousChunks !== null) {
          for (let i = 0; i < previousChunks; i += 1) {
            await this.driver.deleteItemAsync(chunkKeyFor(safeKey, i));
          }
        }
      } else {
        for (let i = 0; i < chunks.length; i += 1) {
          const chunk = chunks[i];
          if (chunk !== undefined) {
            await this.driver.setItemAsync(chunkKeyFor(safeKey, i), chunk);
          }
        }
        await this.driver.setItemAsync(safeKey, `${CHUNK_MANIFEST_PREFIX}${chunks.length}`);
        if (previousChunks !== null && previousChunks > chunks.length) {
          for (let i = chunks.length; i < previousChunks; i += 1) {
            await this.driver.deleteItemAsync(chunkKeyFor(safeKey, i));
          }
        }
      }
      await this.addToPersistedRegistry(key);
    } catch {
      this.emitStorageError();
    }
  }

  private async deleteFromSecureStoreQuietly(key: string): Promise<void> {
    const safeKey = sanitizeStorageKey(key);
    try {
      const existingRaw = await this.driver.getItemAsync(safeKey);
      const chunkCount = existingRaw !== null ? parseChunkManifest(existingRaw) : null;
      if (chunkCount !== null) {
        for (let i = 0; i < chunkCount; i += 1) {
          await this.driver.deleteItemAsync(chunkKeyFor(safeKey, i));
        }
      }
      await this.driver.deleteItemAsync(safeKey);
      await this.removeFromPersistedRegistry(key);
    } catch {
      return;
    }
  }

  private async readPersistedRegistry(): Promise<string[]> {
    const raw = await this.driver.getItemAsync(KEY_REGISTRY_STORAGE_KEY);
    if (raw === null) {
      return [];
    }
    const parsedJson: unknown = JSON.parse(raw);
    const parsed = stringArraySchema.safeParse(parsedJson);
    return parsed.success ? parsed.data : [];
  }

  private async addToPersistedRegistry(key: string): Promise<void> {
    const existing = await this.readPersistedRegistry();
    if (existing.includes(key)) {
      return;
    }
    const next = [...existing, key];
    await this.driver.setItemAsync(KEY_REGISTRY_STORAGE_KEY, JSON.stringify(next));
  }

  private async removeFromPersistedRegistry(key: string): Promise<void> {
    const existing = await this.readPersistedRegistry();
    if (!existing.includes(key)) {
      return;
    }
    const next = existing.filter((item) => item !== key);
    if (next.length === 0) {
      await this.driver.deleteItemAsync(KEY_REGISTRY_STORAGE_KEY);
      return;
    }
    await this.driver.setItemAsync(KEY_REGISTRY_STORAGE_KEY, JSON.stringify(next));
  }
}
