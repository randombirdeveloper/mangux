import createAppConfig from '../../../app.config';
import {
  buildPublicProfileUrl,
  buildPublicTierListUrl,
  buildPublicTierTemplateUrl,
  getAppConfig,
  getRemoteCatalogConfigIssue,
  isPrototypeCatalogAllowed,
  isRemoteCatalogConfigured,
  isSupabaseConfigured,
  parseAppConfig,
  type AppConfig,
} from './env';

const ENV_KEYS: readonly string[] = [
  'EXPO_PUBLIC_APP_ENV',
  'EXPO_PUBLIC_CATALOG_MODE',
  'EXPO_PUBLIC_TMDB_MODE',
  'EXPO_PUBLIC_APP_SCHEME',
  'EXPO_PUBLIC_SUPABASE_URL',
  'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
  'EXPO_PUBLIC_CATALOG_API_URL',
  'EXPO_PUBLIC_PUBLIC_PROFILE_BASE_URL',
  'EXPO_PUBLIC_ACCOUNT_DELETION_URL',
  'EXPO_PUBLIC_TIER_SHARING_ENABLED',
  'EXPO_PUBLIC_PUBLIC_TIERS_API_URL',
  'EXPO_PUBLIC_TELEMETRY_URL',
];

describe('app config env parsing', () => {
  const savedEnv = new Map<string, string | undefined>();

  beforeEach(() => {
    for (const key of ENV_KEYS) {
      savedEnv.set(key, process.env[key]);
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const key of ENV_KEYS) {
      const previous = savedEnv.get(key);
      if (previous === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = previous;
      }
    }
    savedEnv.clear();
  });

  it('uses safe defaults when env input is empty or whitespace', () => {
    const config = parseAppConfig({
      EXPO_PUBLIC_APP_ENV: '   ',
      EXPO_PUBLIC_CATALOG_MODE: '',
      EXPO_PUBLIC_APP_SCHEME: '  ',
      EXPO_PUBLIC_SUPABASE_URL: '  ',
      EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: '',
      EXPO_PUBLIC_CATALOG_API_URL: undefined,
      EXPO_PUBLIC_PUBLIC_PROFILE_BASE_URL: '   ',
      EXPO_PUBLIC_ACCOUNT_DELETION_URL: ' ',
      EXPO_PUBLIC_TIER_SHARING_ENABLED: ' ',
      EXPO_PUBLIC_PUBLIC_TIERS_API_URL: '  ',
      EXPO_PUBLIC_TELEMETRY_URL: '   ',
    });

    expect(config).toEqual({
      appEnv: 'development',
      catalogMode: 'prototype',
      tmdbMode: 'disabled',
      appScheme: 'mangux-dev',
      supabaseUrl: null,
      supabasePublishableKey: null,
      catalogApiUrl: null,
      publicProfileBaseUrl: 'https://mangux.app',
      accountDeletionUrl: 'https://mangux.app/delete-account',
      tierSharingEnabled: true,
      publicTiersApiUrl: 'https://mangux.app',
      telemetryUrl: null,
    });
  });

  it('parses valid explicit configuration and strips trailing slashes from profile base url', () => {
    const config = parseAppConfig({
      EXPO_PUBLIC_APP_ENV: 'staging',
      EXPO_PUBLIC_CATALOG_MODE: 'remote',
      EXPO_PUBLIC_TMDB_MODE: 'index',
      EXPO_PUBLIC_APP_SCHEME: 'mangux-custom',
      EXPO_PUBLIC_SUPABASE_URL: ' https://example.supabase.co ',
      EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: ' sb_publishable_test_key ',
      EXPO_PUBLIC_CATALOG_API_URL: 'https://catalog.mangux.app/api',
      EXPO_PUBLIC_PUBLIC_PROFILE_BASE_URL: 'https://profiles.mangux.app///',
      EXPO_PUBLIC_ACCOUNT_DELETION_URL: 'https://profiles.mangux.app/privacy/delete',
      EXPO_PUBLIC_TIER_SHARING_ENABLED: 'false',
      EXPO_PUBLIC_PUBLIC_TIERS_API_URL: 'https://tiers.mangux.app/v1///',
      EXPO_PUBLIC_TELEMETRY_URL: ' https://telemetry.mangux.app/ingest ',
    });

    expect(config).toEqual({
      appEnv: 'staging',
      catalogMode: 'remote',
      tmdbMode: 'index',
      appScheme: 'mangux-custom',
      supabaseUrl: 'https://example.supabase.co',
      supabasePublishableKey: 'sb_publishable_test_key',
      catalogApiUrl: 'https://catalog.mangux.app/api',
      publicProfileBaseUrl: 'https://profiles.mangux.app',
      accountDeletionUrl: 'https://profiles.mangux.app/privacy/delete',
      tierSharingEnabled: false,
      publicTiersApiUrl: 'https://tiers.mangux.app/v1',
      telemetryUrl: 'https://telemetry.mangux.app/ingest',
    });
  });

  it('rejects invalid URLs, schemes, and unknown environment names', () => {
    expect(() =>
      parseAppConfig({
        EXPO_PUBLIC_APP_ENV: 'qa',
      }),
    ).toThrow();

    expect(() =>
      parseAppConfig({
        EXPO_PUBLIC_SUPABASE_URL: 'not-a-valid-url',
      }),
    ).toThrow();

    expect(() =>
      parseAppConfig({
        EXPO_PUBLIC_ACCOUNT_DELETION_URL: 'not-a-url',
      }),
    ).toThrow();

    expect(() =>
      parseAppConfig({
        EXPO_PUBLIC_PUBLIC_TIERS_API_URL: 'not-a-url',
      }),
    ).toThrow();

    expect(() =>
      parseAppConfig({
        EXPO_PUBLIC_TIER_SHARING_ENABLED: 'maybe',
      }),
    ).toThrow();

    expect(() =>
      parseAppConfig({
        EXPO_PUBLIC_APP_SCHEME: '123-invalid',
      }),
    ).toThrow();

    expect(() =>
      parseAppConfig({
        EXPO_PUBLIC_TELEMETRY_URL: 'not-a-url',
      }),
    ).toThrow();
  });

  it('reads configuration directly from process.env in getAppConfig', () => {
    process.env.EXPO_PUBLIC_APP_ENV = 'production';
    process.env.EXPO_PUBLIC_CATALOG_MODE = 'remote';
    process.env.EXPO_PUBLIC_SUPABASE_URL = 'https://prod.supabase.co';
    process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_prod';
    process.env.EXPO_PUBLIC_CATALOG_API_URL = 'https://api.mangux.app';
    process.env.EXPO_PUBLIC_PUBLIC_PROFILE_BASE_URL = 'https://mangux.app/';
    process.env.EXPO_PUBLIC_TIER_SHARING_ENABLED = '0';
    process.env.EXPO_PUBLIC_PUBLIC_TIERS_API_URL = 'https://tiers.mangux.app/';
    process.env.EXPO_PUBLIC_TELEMETRY_URL = 'https://telemetry.mangux.app/v1/events';

    const config = getAppConfig();

    expect(config).toEqual({
      appEnv: 'production',
      catalogMode: 'remote',
      tmdbMode: 'disabled',
      appScheme: 'mangux',
      supabaseUrl: 'https://prod.supabase.co',
      supabasePublishableKey: 'sb_publishable_prod',
      catalogApiUrl: 'https://api.mangux.app',
      publicProfileBaseUrl: 'https://mangux.app',
      accountDeletionUrl: 'https://mangux.app/delete-account',
      tierSharingEnabled: false,
      publicTiersApiUrl: 'https://tiers.mangux.app',
      telemetryUrl: 'https://telemetry.mangux.app/v1/events',
    });
  });

  it('checks Supabase and remote catalog configuration completeness', () => {
    const base: AppConfig = {
      appEnv: 'development',
      catalogMode: 'prototype',
      appScheme: 'mangux-dev',
      supabaseUrl: null,
      supabasePublishableKey: null,
      catalogApiUrl: null,
      publicProfileBaseUrl: 'https://mangux.app',
      accountDeletionUrl: 'https://mangux.app/delete-account',
      tierSharingEnabled: true,
      publicTiersApiUrl: 'https://mangux.app',
    };

    expect(isSupabaseConfigured(base)).toBe(false);
    expect(
      isSupabaseConfigured({
        ...base,
        supabaseUrl: 'https://example.supabase.co',
      }),
    ).toBe(false);
    expect(
      isSupabaseConfigured({
        ...base,
        supabaseUrl: 'https://example.supabase.co',
        supabasePublishableKey: 'sb_publishable_123',
      }),
    ).toBe(true);

    expect(isRemoteCatalogConfigured(base)).toBe(false);
    expect(
      isRemoteCatalogConfigured({
        ...base,
        catalogMode: 'remote',
      }),
    ).toBe(false);
    expect(
      isRemoteCatalogConfigured({
        ...base,
        catalogMode: 'prototype',
        catalogApiUrl: 'https://catalog.mangux.app',
      }),
    ).toBe(false);
    expect(
      isRemoteCatalogConfigured({
        ...base,
        catalogMode: 'remote',
        catalogApiUrl: 'https://catalog.mangux.app',
      }),
    ).toBe(true);
  });

  it('enforces prototype catalog restriction and detects remote catalog issues', () => {
    const devPrototype = parseAppConfig({
      EXPO_PUBLIC_APP_ENV: 'development',
      EXPO_PUBLIC_CATALOG_MODE: 'prototype',
    });
    expect(isPrototypeCatalogAllowed(devPrototype)).toBe(true);
    expect(getRemoteCatalogConfigIssue(devPrototype)).toBeNull();

    const stagingPrototype = parseAppConfig({
      EXPO_PUBLIC_APP_ENV: 'staging',
      EXPO_PUBLIC_CATALOG_MODE: 'prototype',
    });
    expect(stagingPrototype.appScheme).toBe('mangux-staging');
    expect(isPrototypeCatalogAllowed(stagingPrototype)).toBe(false);
    expect(getRemoteCatalogConfigIssue(stagingPrototype)).toBe('prototype_disallowed_in_env');

    const prodPrototype = parseAppConfig({
      EXPO_PUBLIC_APP_ENV: 'production',
      EXPO_PUBLIC_CATALOG_MODE: 'prototype',
    });
    expect(prodPrototype.appScheme).toBe('mangux');
    expect(isPrototypeCatalogAllowed(prodPrototype)).toBe(false);
    expect(getRemoteCatalogConfigIssue(prodPrototype)).toBe('prototype_disallowed_in_env');

    const stagingMissingApi = parseAppConfig({
      EXPO_PUBLIC_APP_ENV: 'staging',
      EXPO_PUBLIC_CATALOG_MODE: 'remote',
    });
    expect(getRemoteCatalogConfigIssue(stagingMissingApi)).toBe('missing_catalog_api_url');

    const prodValidRemote = parseAppConfig({
      EXPO_PUBLIC_APP_ENV: 'production',
      EXPO_PUBLIC_CATALOG_MODE: 'remote',
      EXPO_PUBLIC_CATALOG_API_URL: 'https://api.mangux.app',
    });
    expect(getRemoteCatalogConfigIssue(prodValidRemote)).toBeNull();
  });

  it('builds public profile and tier URLs cleanly with normalized segments', () => {
    const config: AppConfig = {
      appEnv: 'development',
      catalogMode: 'prototype',
      appScheme: 'mangux-dev',
      supabaseUrl: null,
      supabasePublishableKey: null,
      catalogApiUrl: null,
      publicProfileBaseUrl: 'https://share.mangux.app',
      accountDeletionUrl: 'https://share.mangux.app/delete-account',
      tierSharingEnabled: true,
      publicTiersApiUrl: 'https://share.mangux.app',
    };

    expect(buildPublicProfileUrl('@@alice_01 ', config)).toBe(
      'https://share.mangux.app/u/alice_01',
    );
    expect(buildPublicProfileUrl('user name', config)).toBe(
      'https://share.mangux.app/u/user%20name',
    );
    expect(buildPublicTierListUrl(' 550e8400-e29b-41d4-a716-446655440000 ', config)).toBe(
      'https://share.mangux.app/t/550e8400-e29b-41d4-a716-446655440000',
    );
    expect(buildPublicTierTemplateUrl(' 550e8400-e29b-41d4-a716-446655440000 ', config)).toBe(
      'https://share.mangux.app/templates/550e8400-e29b-41d4-a716-446655440000',
    );
  });
});

describe('app.config.ts environment separation', () => {
  const savedAppEnv = process.env.EXPO_PUBLIC_APP_ENV;
  const savedBaseUrl = process.env.EXPO_PUBLIC_PUBLIC_PROFILE_BASE_URL;

  afterEach(() => {
    if (savedAppEnv === undefined) {
      delete process.env.EXPO_PUBLIC_APP_ENV;
    } else {
      process.env.EXPO_PUBLIC_APP_ENV = savedAppEnv;
    }
    if (savedBaseUrl === undefined) {
      delete process.env.EXPO_PUBLIC_PUBLIC_PROFILE_BASE_URL;
    } else {
      process.env.EXPO_PUBLIC_PUBLIC_PROFILE_BASE_URL = savedBaseUrl;
    }
  });

  it('produces distinct identifiers, schemes, and hosts for development, staging, and production', () => {
    const baseInput = {
      slug: 'mangux',
      ios: { supportsTablet: true },
      android: { adaptiveIcon: { backgroundColor: '#0B0B0F' } },
      extra: { preserved: true },
    };

    process.env.EXPO_PUBLIC_APP_ENV = 'development';
    delete process.env.EXPO_PUBLIC_PUBLIC_PROFILE_BASE_URL;
    const devConfig = createAppConfig({ config: baseInput });
    expect(devConfig).toMatchObject({
      name: 'Mangux Dev',
      scheme: 'mangux-dev',
      ios: {
        supportsTablet: true,
        bundleIdentifier: 'app.mangux.mobile.dev',
        associatedDomains: ['applinks:staging.mangux.app'],
      },
      android: {
        package: 'app.mangux.mobile.dev',
        intentFilters: [
          {
            data: [
              { scheme: 'https', host: 'staging.mangux.app', pathPrefix: '/u/' },
              { scheme: 'https', host: 'staging.mangux.app', pathPrefix: '/media/' },
              { scheme: 'https', host: 'staging.mangux.app', pathPrefix: '/t/' },
              { scheme: 'https', host: 'staging.mangux.app', pathPrefix: '/templates/' },
              { scheme: 'https', host: 'staging.mangux.app', pathPrefix: '/auth/callback' },
            ],
          },
        ],
      },
      extra: {
        preserved: true,
        appEnv: 'development',
        appScheme: 'mangux-dev',
        publicProfileBaseUrl: 'https://staging.mangux.app',
      },
    });

    process.env.EXPO_PUBLIC_APP_ENV = 'staging';
    process.env.EXPO_PUBLIC_PUBLIC_PROFILE_BASE_URL = 'https://preview.mangux.app/u';
    const stagingConfig = createAppConfig({ config: baseInput });
    expect(stagingConfig).toMatchObject({
      name: 'Mangux Staging',
      scheme: 'mangux-staging',
      ios: {
        bundleIdentifier: 'app.mangux.mobile.staging',
        associatedDomains: ['applinks:preview.mangux.app'],
      },
      android: {
        package: 'app.mangux.mobile.staging',
        intentFilters: [
          {
            data: [
              { scheme: 'https', host: 'preview.mangux.app', pathPrefix: '/u/' },
              { scheme: 'https', host: 'preview.mangux.app', pathPrefix: '/media/' },
              { scheme: 'https', host: 'preview.mangux.app', pathPrefix: '/t/' },
              { scheme: 'https', host: 'preview.mangux.app', pathPrefix: '/templates/' },
              { scheme: 'https', host: 'preview.mangux.app', pathPrefix: '/auth/callback' },
            ],
          },
        ],
      },
      extra: {
        appEnv: 'staging',
        appScheme: 'mangux-staging',
        publicProfileBaseUrl: 'https://preview.mangux.app',
      },
    });

    process.env.EXPO_PUBLIC_APP_ENV = 'production';
    delete process.env.EXPO_PUBLIC_PUBLIC_PROFILE_BASE_URL;
    const prodConfig = createAppConfig({ config: baseInput });
    expect(prodConfig).toMatchObject({
      name: 'Mangux',
      scheme: 'mangux',
      ios: {
        bundleIdentifier: 'app.mangux.mobile',
        associatedDomains: ['applinks:mangux.app'],
      },
      android: {
        package: 'app.mangux.mobile',
        intentFilters: [
          {
            data: [
              { scheme: 'https', host: 'mangux.app', pathPrefix: '/u/' },
              { scheme: 'https', host: 'mangux.app', pathPrefix: '/media/' },
              { scheme: 'https', host: 'mangux.app', pathPrefix: '/t/' },
              { scheme: 'https', host: 'mangux.app', pathPrefix: '/templates/' },
              { scheme: 'https', host: 'mangux.app', pathPrefix: '/auth/callback' },
            ],
          },
        ],
      },
      extra: {
        appEnv: 'production',
        appScheme: 'mangux',
        publicProfileBaseUrl: 'https://mangux.app',
      },
    });
  });
});
