type AppEnv = 'development' | 'staging' | 'production';

interface EnvPreset {
  readonly name: string;
  readonly scheme: string;
  readonly bundleIdentifier: string;
  readonly androidPackage: string;
  readonly defaultHost: string;
  readonly defaultBaseUrl: string;
}

const ENV_PRESETS: Record<AppEnv, EnvPreset> = {
  development: {
    name: 'Mangux Dev',
    scheme: 'mangux-dev',
    bundleIdentifier: 'app.mangux.mobile.dev',
    androidPackage: 'app.mangux.mobile.dev',
    defaultHost: 'staging.mangux.app',
    defaultBaseUrl: 'https://staging.mangux.app',
  },
  staging: {
    name: 'Mangux Staging',
    scheme: 'mangux-staging',
    bundleIdentifier: 'app.mangux.mobile.staging',
    androidPackage: 'app.mangux.mobile.staging',
    defaultHost: 'staging.mangux.app',
    defaultBaseUrl: 'https://staging.mangux.app',
  },
  production: {
    name: 'Mangux',
    scheme: 'mangux',
    bundleIdentifier: 'app.mangux.mobile',
    androidPackage: 'app.mangux.mobile',
    defaultHost: 'mangux.app',
    defaultBaseUrl: 'https://mangux.app',
  },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function resolveAppEnv(raw: string | undefined): AppEnv {
  const trimmed = raw?.trim();
  if (trimmed === 'production') {
    return 'production';
  }
  if (trimmed === 'staging') {
    return 'staging';
  }
  return 'development';
}

function resolveBaseUrl(raw: string | undefined, fallbackUrl: string): string {
  if (raw === undefined) {
    return fallbackUrl;
  }
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (trimmed.length === 0) {
    return fallbackUrl;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.origin;
  } catch {
    return fallbackUrl;
  }
}

function resolveHost(raw: string | undefined, fallbackHost: string): string {
  if (raw === undefined) {
    return fallbackHost;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return fallbackHost;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.hostname.length > 0 ? parsed.hostname : fallbackHost;
  } catch {
    return fallbackHost;
  }
}

export default function createAppConfig({
  config,
}: {
  config: Record<string, unknown>;
}): Record<string, unknown> {
  const appEnv = resolveAppEnv(process.env.EXPO_PUBLIC_APP_ENV);
  const preset = ENV_PRESETS[appEnv];
  const rawBaseUrl = process.env.EXPO_PUBLIC_PUBLIC_PROFILE_BASE_URL;
  const host =
    appEnv === 'production'
      ? preset.defaultHost
      : resolveHost(rawBaseUrl, preset.defaultHost);
  const publicProfileBaseUrl = resolveBaseUrl(rawBaseUrl, preset.defaultBaseUrl);

  const existingIos = isRecord(config.ios) ? config.ios : {};
  const existingAndroid = isRecord(config.android) ? config.android : {};
  const existingExtra = isRecord(config.extra) ? config.extra : {};
  const existingPlugins = Array.isArray(config.plugins) ? config.plugins : [];
  const hasWebBrowserPlugin = existingPlugins.some(
    (plugin) =>
      plugin === 'expo-web-browser' ||
      (Array.isArray(plugin) && plugin[0] === 'expo-web-browser'),
  );
  const plugins = hasWebBrowserPlugin
    ? existingPlugins
    : [...existingPlugins, 'expo-web-browser'];

  return {
    ...config,
    name: preset.name,
    scheme: preset.scheme,
    plugins,
    ios: {
      ...existingIos,
      bundleIdentifier: preset.bundleIdentifier,
      associatedDomains: [`applinks:${host}`],
    },
    android: {
      ...existingAndroid,
      package: preset.androidPackage,
      intentFilters: [
        {
          action: 'VIEW',
          autoVerify: true,
          data: [
            {
              scheme: 'https',
              host,
              pathPrefix: '/u/',
            },
            {
              scheme: 'https',
              host,
              pathPrefix: '/media/',
            },
            {
              scheme: 'https',
              host,
              pathPrefix: '/t/',
            },
            {
              scheme: 'https',
              host,
              pathPrefix: '/templates/',
            },
            {
              scheme: 'https',
              host,
              pathPrefix: '/auth/callback',
            },
          ],
          category: ['BROWSABLE', 'DEFAULT'],
        },
      ],
    },
    extra: {
      ...existingExtra,
      appEnv,
      appScheme: preset.scheme,
      publicProfileBaseUrl,
    },
  };
}
