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
  const {
    EXPO_PUBLIC_APP_ENV: rawAppEnv,
    EXPO_PUBLIC_CATALOG_MODE: rawCatalogMode,
    EXPO_PUBLIC_SUPABASE_URL: rawSupabaseUrl,
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: rawSupabasePublishableKey,
    EXPO_PUBLIC_CATALOG_API_URL: rawCatalogApiUrl,
    EXPO_PUBLIC_PUBLIC_PROFILE_BASE_URL: rawPublicProfileBaseUrl,
  } = raw;

  const {
    EXPO_PUBLIC_APP_ENV: appEnv,
    EXPO_PUBLIC_CATALOG_MODE: catalogMode,
    EXPO_PUBLIC_SUPABASE_URL: supabaseUrl,
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: supabasePublishableKey,
    EXPO_PUBLIC_CATALOG_API_URL: catalogApiUrl,
    EXPO_PUBLIC_PUBLIC_PROFILE_BASE_URL: publicProfileBaseUrl,
  } = rawEnvSchema.parse({
    EXPO_PUBLIC_APP_ENV: normalizeEmptyToUndefined(rawAppEnv),
    EXPO_PUBLIC_CATALOG_MODE: normalizeEmptyToUndefined(rawCatalogMode),
    EXPO_PUBLIC_SUPABASE_URL: rawSupabaseUrl,
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: rawSupabasePublishableKey,
    EXPO_PUBLIC_CATALOG_API_URL: rawCatalogApiUrl,
    EXPO_PUBLIC_PUBLIC_PROFILE_BASE_URL: rawPublicProfileBaseUrl,
  });

  return {
    appEnv,
    catalogMode,
    supabaseUrl,
    supabasePublishableKey,
    catalogApiUrl,
    publicProfileBaseUrl,
  };
}

function readProcessEnv(): RawEnvInput {
  return {
    EXPO_PUBLIC_APP_ENV:
      typeof process !== 'undefined' ? process.env.EXPO_PUBLIC_APP_ENV : undefined,
    EXPO_PUBLIC_CATALOG_MODE:
      typeof process !== 'undefined' ? process.env.EXPO_PUBLIC_CATALOG_MODE : undefined,
    EXPO_PUBLIC_SUPABASE_URL:
      typeof process !== 'undefined' ? process.env.EXPO_PUBLIC_SUPABASE_URL : undefined,
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY:
      typeof process !== 'undefined'
        ? process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY
        : undefined,
    EXPO_PUBLIC_CATALOG_API_URL:
      typeof process !== 'undefined' ? process.env.EXPO_PUBLIC_CATALOG_API_URL : undefined,
    EXPO_PUBLIC_PUBLIC_PROFILE_BASE_URL:
      typeof process !== 'undefined'
        ? process.env.EXPO_PUBLIC_PUBLIC_PROFILE_BASE_URL
        : undefined,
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
