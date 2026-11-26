import {
  buildPublicProfileUrl,
  getAppConfig,
  isRemoteCatalogConfigured,
  isSupabaseConfigured,
  parseAppConfig,
  type AppConfig,
} from './env';

const ENV_KEYS: readonly string[] = [
  'EXPO_PUBLIC_APP_ENV',
  'EXPO_PUBLIC_CATALOG_MODE',
  'EXPO_PUBLIC_SUPABASE_URL',
  'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
  'EXPO_PUBLIC_CATALOG_API_URL',
  'EXPO_PUBLIC_PUBLIC_PROFILE_BASE_URL',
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
      EXPO_PUBLIC_SUPABASE_URL: '  ',
      EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: '',
      EXPO_PUBLIC_CATALOG_API_URL: undefined,
      EXPO_PUBLIC_PUBLIC_PROFILE_BASE_URL: '   ',
    });

    expect(config).toEqual({
      appEnv: 'development',
      catalogMode: 'prototype',
      supabaseUrl: null,
      supabasePublishableKey: null,
      catalogApiUrl: null,
      publicProfileBaseUrl: 'https://mangux.app',
    });
  });

  it('parses valid explicit configuration and strips trailing slashes from profile base url', () => {
    const config = parseAppConfig({
      EXPO_PUBLIC_APP_ENV: 'staging',
      EXPO_PUBLIC_CATALOG_MODE: 'remote',
      EXPO_PUBLIC_SUPABASE_URL: ' https://example.supabase.co ',
      EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: ' sb_publishable_test_key ',
      EXPO_PUBLIC_CATALOG_API_URL: 'https://catalog.mangux.app/api',
      EXPO_PUBLIC_PUBLIC_PROFILE_BASE_URL: 'https://profiles.mangux.app///',
    });

    expect(config).toEqual({
      appEnv: 'staging',
      catalogMode: 'remote',
      supabaseUrl: 'https://example.supabase.co',
      supabasePublishableKey: 'sb_publishable_test_key',
      catalogApiUrl: 'https://catalog.mangux.app/api',
      publicProfileBaseUrl: 'https://profiles.mangux.app',
    });
  });

  it('rejects invalid URLs and unknown environment names', () => {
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
  });

  it('reads configuration directly from process.env in getAppConfig', () => {
    process.env.EXPO_PUBLIC_APP_ENV = 'production';
    process.env.EXPO_PUBLIC_CATALOG_MODE = 'remote';
    process.env.EXPO_PUBLIC_SUPABASE_URL = 'https://prod.supabase.co';
    process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_prod';
    process.env.EXPO_PUBLIC_CATALOG_API_URL = 'https://api.mangux.app';
    process.env.EXPO_PUBLIC_PUBLIC_PROFILE_BASE_URL = 'https://mangux.app/';

    const config = getAppConfig();

    expect(config).toEqual({
      appEnv: 'production',
      catalogMode: 'remote',
      supabaseUrl: 'https://prod.supabase.co',
      supabasePublishableKey: 'sb_publishable_prod',
      catalogApiUrl: 'https://api.mangux.app',
      publicProfileBaseUrl: 'https://mangux.app',
    });
  });

  it('checks Supabase and remote catalog configuration completeness', () => {
    const base: AppConfig = {
      appEnv: 'development',
      catalogMode: 'prototype',
      supabaseUrl: null,
      supabasePublishableKey: null,
      catalogApiUrl: null,
      publicProfileBaseUrl: 'https://mangux.app',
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

  it('builds public profile URLs cleanly with normalized handles', () => {
    const config: AppConfig = {
      appEnv: 'development',
      catalogMode: 'prototype',
      supabaseUrl: null,
      supabasePublishableKey: null,
      catalogApiUrl: null,
      publicProfileBaseUrl: 'https://share.mangux.app',
    };

    expect(buildPublicProfileUrl('@@alice_01 ', config)).toBe(
      'https://share.mangux.app/u/alice_01',
    );
    expect(buildPublicProfileUrl('user name', config)).toBe(
      'https://share.mangux.app/u/user%20name',
    );
  });
});
