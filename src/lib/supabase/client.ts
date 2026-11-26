import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { Database } from './database.types';
import { RememberMeStorageAdapter, type SupabaseAuthStorage } from './session-storage';

export type TypedSupabaseClient = SupabaseClient<Database>;

export interface SupabaseClientConfig {
  readonly url?: string | undefined;
  readonly publishableKey?: string | undefined;
  readonly storage?: SupabaseAuthStorage | undefined;
}

const supabaseConfigSchema = z.object({
  url: z.string().url(),
  publishableKey: z.string().min(1),
});

const jwtPayloadSchema = z.object({
  role: z.string().optional(),
});

function isForbiddenServiceRoleKey(key: string): boolean {
  if (key.startsWith('sb_secret_')) {
    return true;
  }
  const segments = key.split('.');
  if (segments.length !== 3) {
    return false;
  }
  const payloadSegment = segments[1];
  if (payloadSegment === undefined) {
    return false;
  }
  try {
    const normalized = payloadSegment.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), '=');
    const decoded =
      typeof atob === 'function'
        ? atob(padded)
        : Buffer.from(padded, 'base64').toString('utf8');
    const parsedJson: unknown = JSON.parse(decoded);
    const parsed = jwtPayloadSchema.safeParse(parsedJson);
    return parsed.success && parsed.data.role === 'service_role';
  } catch {
    return false;
  }
}

function readPublicEnvConfig(): { url: string | undefined; publishableKey: string | undefined } {
  const url =
    typeof process !== 'undefined' ? process.env.EXPO_PUBLIC_SUPABASE_URL : undefined;
  const publishableKey =
    (typeof process !== 'undefined'
      ? process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY
      : undefined) ??
    (typeof process !== 'undefined' ? process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY : undefined);
  return { url, publishableKey };
}

export function createManguxSupabaseClient(
  config: SupabaseClientConfig = {},
): TypedSupabaseClient | null {
  const envConfig = readPublicEnvConfig();
  const rawUrl = config.url ?? envConfig.url;
  const rawKey = config.publishableKey ?? envConfig.publishableKey;

  const parsed = supabaseConfigSchema.safeParse({
    url: rawUrl,
    publishableKey: rawKey,
  });

  if (!parsed.success) {
    return null;
  }

  if (isForbiddenServiceRoleKey(parsed.data.publishableKey)) {
    throw new Error('SUPABASE_CLIENT_MUST_USE_PUBLISHABLE_KEY');
  }

  const storage = config.storage ?? new RememberMeStorageAdapter({ initialRememberMe: false });

  return createClient<Database>(parsed.data.url, parsed.data.publishableKey, {
    auth: {
      storage,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
    },
  });
}

let cachedClient: TypedSupabaseClient | null | undefined;
let cachedStorage: RememberMeStorageAdapter | undefined;

export function getSharedAuthStorage(): RememberMeStorageAdapter {
  if (cachedStorage === undefined) {
    cachedStorage = new RememberMeStorageAdapter({ initialRememberMe: false });
  }
  return cachedStorage;
}

export function getSupabaseClient(): TypedSupabaseClient | null {
  if (cachedClient === undefined) {
    cachedClient = createManguxSupabaseClient({
      storage: getSharedAuthStorage(),
    });
  }
  return cachedClient;
}

export function resetSupabaseClientCache(): void {
  cachedClient = undefined;
}
