import { z } from 'zod';

export const appEnvSchema = z.enum(['development', 'staging', 'production']);
export type AppEnv = z.infer<typeof appEnvSchema>;

export const catalogModeSchema = z.enum(['prototype', 'remote']);
export type CatalogMode = z.infer<typeof catalogModeSchema>;

export const tmdbModeSchema = z.enum(['disabled', 'live', 'cache', 'index']);
export type TmdbMode = z.infer<typeof tmdbModeSchema>;

export type RemoteCatalogConfigIssue =
  | 'missing_catalog_api_url'
  | 'prototype_disallowed_in_env'
  | null;

const DEFAULT_SCHEMES: Record<AppEnv, string> = {
  development: 'mangux-dev',
  staging: 'mangux-staging',
  production: 'mangux',
};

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

const optionalBaseUrlSchema = optionalTrimmedString
  .transform((value) => (value === null ? null : value.replace(/\/+$/, '')))
  .pipe(z.string().url().nullable());

const tierSharingEnabledSchema = z
  .string()
  .optional()
  .transform((value) => {
    const trimmed = value?.trim().toLowerCase() ?? '';
    return trimmed.length > 0 ? trimmed : 'true';
  })
  .pipe(z.enum(['true', 'false', '1', '0']))
  .transform((value) => value === 'true' || value === '1');

const optionalSchemeSchema = optionalTrimmedString.pipe(
  z
    .string()
    .regex(/^[a-z][a-z0-9+.-]*$/i)
    .nullable(),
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
  EXPO_PUBLIC_TMDB_MODE: tmdbModeSchema.optional().default('disabled'),
  EXPO_PUBLIC_APP_SCHEME: optionalSchemeSchema,
  EXPO_PUBLIC_SUPABASE_URL: optionalUrlSchema,
  EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: optionalTrimmedString,
  EXPO_PUBLIC_CATALOG_API_URL: optionalUrlSchema,
  EXPO_PUBLIC_PUBLIC_PROFILE_BASE_URL: publicProfileBaseUrlSchema,
  EXPO_PUBLIC_ACCOUNT_DELETION_URL: optionalUrlSchema,
  EXPO_PUBLIC_TIER_SHARING_ENABLED: tierSharingEnabledSchema,
  EXPO_PUBLIC_PUBLIC_TIERS_API_URL: optionalBaseUrlSchema,
  EXPO_PUBLIC_TELEMETRY_URL: optionalUrlSchema,
});

export interface AppConfig {
  readonly appEnv: AppEnv;
  readonly catalogMode: CatalogMode;
  readonly tmdbMode?: TmdbMode;
  readonly appScheme: string;
  readonly supabaseUrl: string | null;
  readonly supabasePublishableKey: string | null;
  readonly catalogApiUrl: string | null;
  readonly publicProfileBaseUrl: string;
  readonly accountDeletionUrl: string;
  readonly tierSharingEnabled?: boolean;
  readonly publicTiersApiUrl?: string;
  readonly telemetryUrl?: string | null;
}

export interface ParsedAppConfig extends AppConfig {
  readonly tmdbMode: TmdbMode;
  readonly tierSharingEnabled: boolean;
  readonly publicTiersApiUrl: string;
  readonly telemetryUrl: string | null;
}

export interface RawEnvInput {
  readonly EXPO_PUBLIC_APP_ENV?: string | undefined;
  readonly EXPO_PUBLIC_CATALOG_MODE?: string | undefined;
  readonly EXPO_PUBLIC_TMDB_MODE?: string | undefined;
  readonly EXPO_PUBLIC_APP_SCHEME?: string | undefined;
  readonly EXPO_PUBLIC_SUPABASE_URL?: string | undefined;
  readonly EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY?: string | undefined;
  readonly EXPO_PUBLIC_CATALOG_API_URL?: string | undefined;
  readonly EXPO_PUBLIC_PUBLIC_PROFILE_BASE_URL?: string | undefined;
  readonly EXPO_PUBLIC_ACCOUNT_DELETION_URL?: string | undefined;
  readonly EXPO_PUBLIC_TIER_SHARING_ENABLED?: string | undefined;
  readonly EXPO_PUBLIC_PUBLIC_TIERS_API_URL?: string | undefined;
  readonly EXPO_PUBLIC_TELEMETRY_URL?: string | undefined;
}

function normalizeEmptyToUndefined(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function parseAppConfig(raw: RawEnvInput): ParsedAppConfig {
  const {
    EXPO_PUBLIC_APP_ENV: rawAppEnv,
    EXPO_PUBLIC_CATALOG_MODE: rawCatalogMode,
    EXPO_PUBLIC_TMDB_MODE: rawTmdbMode,
    EXPO_PUBLIC_APP_SCHEME: rawAppScheme,
    EXPO_PUBLIC_SUPABASE_URL: rawSupabaseUrl,
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: rawSupabasePublishableKey,
    EXPO_PUBLIC_CATALOG_API_URL: rawCatalogApiUrl,
    EXPO_PUBLIC_PUBLIC_PROFILE_BASE_URL: rawPublicProfileBaseUrl,
    EXPO_PUBLIC_ACCOUNT_DELETION_URL: rawAccountDeletionUrl,
    EXPO_PUBLIC_TIER_SHARING_ENABLED: rawTierSharingEnabled,
    EXPO_PUBLIC_PUBLIC_TIERS_API_URL: rawPublicTiersApiUrl,
    EXPO_PUBLIC_TELEMETRY_URL: rawTelemetryUrl,
  } = raw;

  const {
    EXPO_PUBLIC_APP_ENV: appEnv,
    EXPO_PUBLIC_CATALOG_MODE: catalogMode,
    EXPO_PUBLIC_TMDB_MODE: tmdbMode,
    EXPO_PUBLIC_APP_SCHEME: parsedAppScheme,
    EXPO_PUBLIC_SUPABASE_URL: supabaseUrl,
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: supabasePublishableKey,
    EXPO_PUBLIC_CATALOG_API_URL: catalogApiUrl,
    EXPO_PUBLIC_PUBLIC_PROFILE_BASE_URL: publicProfileBaseUrl,
    EXPO_PUBLIC_ACCOUNT_DELETION_URL: parsedAccountDeletionUrl,
    EXPO_PUBLIC_TIER_SHARING_ENABLED: tierSharingEnabled,
    EXPO_PUBLIC_PUBLIC_TIERS_API_URL: parsedPublicTiersApiUrl,
    EXPO_PUBLIC_TELEMETRY_URL: telemetryUrl,
  } = rawEnvSchema.parse({
    EXPO_PUBLIC_APP_ENV: normalizeEmptyToUndefined(rawAppEnv),
    EXPO_PUBLIC_CATALOG_MODE: normalizeEmptyToUndefined(rawCatalogMode),
    EXPO_PUBLIC_TMDB_MODE: normalizeEmptyToUndefined(rawTmdbMode),
    EXPO_PUBLIC_APP_SCHEME: rawAppScheme,
    EXPO_PUBLIC_SUPABASE_URL: rawSupabaseUrl,
    EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: rawSupabasePublishableKey,
    EXPO_PUBLIC_CATALOG_API_URL: rawCatalogApiUrl,
    EXPO_PUBLIC_PUBLIC_PROFILE_BASE_URL: rawPublicProfileBaseUrl,
    EXPO_PUBLIC_ACCOUNT_DELETION_URL: rawAccountDeletionUrl,
    EXPO_PUBLIC_TIER_SHARING_ENABLED: rawTierSharingEnabled,
    EXPO_PUBLIC_PUBLIC_TIERS_API_URL: rawPublicTiersApiUrl,
    EXPO_PUBLIC_TELEMETRY_URL: rawTelemetryUrl,
  });

  const appScheme = parsedAppScheme ?? DEFAULT_SCHEMES[appEnv];
  const accountDeletionUrl =
    parsedAccountDeletionUrl ?? `${publicProfileBaseUrl}/delete-account`;
  const publicTiersApiUrl = parsedPublicTiersApiUrl ?? publicProfileBaseUrl;

  return {
    appEnv,
    catalogMode,
    tmdbMode,
    appScheme,
    supabaseUrl,
    supabasePublishableKey,
    catalogApiUrl,
    publicProfileBaseUrl,
    accountDeletionUrl,
    tierSharingEnabled,
    publicTiersApiUrl,
    telemetryUrl,
  };
}

function readProcessEnv(): RawEnvInput {
  return {
    EXPO_PUBLIC_APP_ENV:
      typeof process !== 'undefined' ? process.env.EXPO_PUBLIC_APP_ENV : undefined,
    EXPO_PUBLIC_CATALOG_MODE:
      typeof process !== 'undefined' ? process.env.EXPO_PUBLIC_CATALOG_MODE : undefined,
    EXPO_PUBLIC_TMDB_MODE:
      typeof process !== 'undefined' ? process.env.EXPO_PUBLIC_TMDB_MODE : undefined,
    EXPO_PUBLIC_APP_SCHEME:
      typeof process !== 'undefined' ? process.env.EXPO_PUBLIC_APP_SCHEME : undefined,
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
    EXPO_PUBLIC_ACCOUNT_DELETION_URL:
      typeof process !== 'undefined'
        ? process.env.EXPO_PUBLIC_ACCOUNT_DELETION_URL
        : undefined,
    EXPO_PUBLIC_TIER_SHARING_ENABLED:
      typeof process !== 'undefined'
        ? process.env.EXPO_PUBLIC_TIER_SHARING_ENABLED
        : undefined,
    EXPO_PUBLIC_PUBLIC_TIERS_API_URL:
      typeof process !== 'undefined'
        ? process.env.EXPO_PUBLIC_PUBLIC_TIERS_API_URL
        : undefined,
    EXPO_PUBLIC_TELEMETRY_URL:
      typeof process !== 'undefined'
        ? process.env.EXPO_PUBLIC_TELEMETRY_URL
        : undefined,
  };
}

export function getAppConfig(): ParsedAppConfig {
  return parseAppConfig(readProcessEnv());
}

export const appConfig: ParsedAppConfig = getAppConfig();

export function isSupabaseConfigured(config: AppConfig = appConfig): boolean {
  return config.supabaseUrl !== null && config.supabasePublishableKey !== null;
}

export function isRemoteCatalogConfigured(config: AppConfig = appConfig): boolean {
  return config.catalogMode === 'remote' && config.catalogApiUrl !== null;
}

export function isPrototypeCatalogAllowed(config: AppConfig = appConfig): boolean {
  return config.appEnv === 'development';
}

export function getRemoteCatalogConfigIssue(
  config: AppConfig = appConfig,
): RemoteCatalogConfigIssue {
  if (config.catalogMode === 'prototype') {
    return isPrototypeCatalogAllowed(config) ? null : 'prototype_disallowed_in_env';
  }
  return config.catalogApiUrl === null ? 'missing_catalog_api_url' : null;
}

export function buildPublicProfileUrl(handle: string, config: AppConfig = appConfig): string {
  const normalizedHandle = handle.trim().replace(/^@+/, '');
  return `${config.publicProfileBaseUrl}/u/${encodeURIComponent(normalizedHandle)}`;
}

export function buildPublicTierListUrl(shareId: string, config: AppConfig = appConfig): string {
  const normalizedShareId = shareId.trim();
  return `${config.publicProfileBaseUrl}/t/${encodeURIComponent(normalizedShareId)}`;
}

export function buildPublicTierTemplateUrl(
  shareId: string,
  config: AppConfig = appConfig,
): string {
  const normalizedShareId = shareId.trim();
  return `${config.publicProfileBaseUrl}/templates/${encodeURIComponent(normalizedShareId)}`;
}
