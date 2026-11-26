import { z } from 'zod';

export const appEnvSchema = z.enum(['development', 'staging', 'production']);
export type AppEnv = z.infer<typeof appEnvSchema>;

export const catalogModeSchema = z.enum(['prototype', 'remote']);
export type CatalogMode = z.infer<typeof catalogModeSchema>;

const optionalTrimmedString = z
  .string()
  .optional()
  .transform((value) => {
    if (value === undefined) {
      return null;
    }
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  });

const optionalUrlSchema = optionalTrimmedString.pipe(
  z.string().url().nullable(),
);

const publicProfileBaseUrlSchema = z
  .string()
  .optional()
  .transform((value) => {
    const trimmed = value?.trim() ?? '';
    const candidate = trimmed.length > 0 ? trimmed : 'https://mangux.app';
    return candidate.replace(/\/+$/, '');
  })
  .pipe(z.string().url());

export const rawEnvSchema = z.object({
  EXPO_PUBLIC_APP_ENV: appEnvSchema.optional().default('development'),
  EXPO_PUBLIC_CATALOG_MODE: catalogModeSchema.optional().default('prototype'),
  EXPO_PUBLIC_SUPABASE_URL: optionalUrlSchema,
  EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: optionalTrimmedString,
  EXPO_PUBLIC_CATALOG_API_URL: optionalUrlSchema,
  EXPO_PUBLIC_PUBLIC_PROFILE_BASE_URL: publicProfileBaseUrlSchema,
});

export interface AppConfig {
  readonly appEnv: AppEnv;
  readonly catalogMode: CatalogMode;
  readonly supabaseUrl: string | null;
  readonly supabasePublishableKey: string | null;
  readonly catalogApiUrl: string | null;
  readonly publicProfileBaseUrl: string;
}

export interface RawEnvInput {
  readonly EXPO_PUBLIC_APP_ENV?: string | undefined;
  readonly EXPO_PUBLIC_CATALOG_MODE?: string | undefined;
  readonly EXPO_PUBLIC_SUPABASE_URL?: string | undefined;
  readonly EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY?: string | undefined;
  readonly EXPO_PUBLIC_CATALOG_API_URL?: string | undefined;
  readonly EXPO_PUBLIC_PUBLIC_PROFILE_BASE_URL?: string | undefined;
}

function normalizeEmptyToUndefined(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function parseAppConfig(raw: RawEnvInput): AppConfig {
  const parsed = rawEnvSchema.parse({
    EXPO_PUBLIC_APP_ENV: normalizeEmptyToUndefined(raw.EXPO_PUBLIC_APP_ENV),
    EXPO_PUBLIC_CATALOG_MODE: normalizeEmptyToUndefined(raw.EXPO_PUBLIC_CATALOG_MODE),
    EXPO_PUBLIC_SUPABASE_URL: raw.EXPO_PUBLIC_SUPABASE_URL,
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: raw.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    EXPO_PUBLIC_CATALOG_API_URL: raw.EXPO_PUBLIC_CATALOG_API_URL,
    EXPO_PUBLIC_PUBLIC_PROFILE_BASE_URL: raw.EXPO_PUBLIC_PUBLIC_PROFILE_BASE_URL,
  });

  return {
    appEnv: parsed.EXPO_PUBLIC_APP_ENV,
    catalogMode: parsed.EXPO_PUBLIC_CATALOG_MODE,
    supabaseUrl: parsed.EXPO_PUBLIC_SUPABASE_URL,
    supabasePublishableKey: parsed.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    catalogApiUrl: parsed.EXPO_PUBLIC_CATALOG_API_URL,
    publicProfileBaseUrl: parsed.EXPO_PUBLIC_PUBLIC_PROFILE_BASE_URL,
  };
}

function readProcessEnv(): RawEnvInput {
  const env = typeof process !== 'undefined' && process.env ? process.env : undefined;
  return {
    EXPO_PUBLIC_APP_ENV: env?.EXPO_PUBLIC_APP_ENV,
    EXPO_PUBLIC_CATALOG_MODE: env?.EXPO_PUBLIC_CATALOG_MODE,
    EXPO_PUBLIC_SUPABASE_URL: env?.EXPO_PUBLIC_SUPABASE_URL,
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: env?.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    EXPO_PUBLIC_CATALOG_API_URL: env?.EXPO_PUBLIC_CATALOG_API_URL,
    EXPO_PUBLIC_PUBLIC_PROFILE_BASE_URL: env?.EXPO_PUBLIC_PUBLIC_PROFILE_BASE_URL,
  };
}

export function getAppConfig(): AppConfig {
  return parseAppConfig(readProcessEnv());
}

export const appConfig: AppConfig = getAppConfig();

export function isSupabaseConfigured(config: AppConfig = appConfig): boolean {
  return config.supabaseUrl !== null && config.supabasePublishableKey !== null;
}

export function isRemoteCatalogConfigured(config: AppConfig = appConfig): boolean {
  return config.catalogMode === 'remote' && config.catalogApiUrl !== null;
}

export function buildPublicProfileUrl(handle: string, config: AppConfig = appConfig): string {
  const normalizedHandle = handle.trim().replace(/^@+/, '');
  return `${config.publicProfileBaseUrl}/u/${encodeURIComponent(normalizedHandle)}`;
}
