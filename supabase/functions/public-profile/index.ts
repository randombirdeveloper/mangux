import {
  createServiceMisconfiguredResponse,
  readEnv,
  resolveEdgeEnvironment,
} from '../_shared/env.ts';
import { SupabaseRestClient } from '../_shared/supabase-admin.ts';
import {
  handlePublicProfileRequest,
  type PublicProfileDeps,
  type PublicProfileLookupPort,
} from './handler.ts';
import {
  SupabaseAccountDeletionAdapter,
  SupabasePublicProfileLookup,
} from './supabase-lookup.ts';
import { DEFAULT_APP_LINK_CONFIG, type AppLinkConfig } from './well-known.ts';

const emptyLookup: PublicProfileLookupPort = {
  async findByHandle() {
    return null;
  },
};

function resolveAppLinkConfig(
  envReader: (key: string) => string | undefined,
): AppLinkConfig {
  const iosTeamId = envReader('APPLE_TEAM_ID') ?? DEFAULT_APP_LINK_CONFIG.iosTeamId;
  const iosBundleId = envReader('IOS_BUNDLE_ID') ?? DEFAULT_APP_LINK_CONFIG.iosBundleId;
  const androidPackageName =
    envReader('ANDROID_PACKAGE_NAME') ?? DEFAULT_APP_LINK_CONFIG.androidPackageName;
  const rawFingerprints = envReader('ANDROID_SHA256_CERT_FINGERPRINTS');
  const parsedFingerprints =
    rawFingerprints !== undefined
      ? rawFingerprints
          .split(',')
          .map((item) => item.trim())
          .filter((item) => item.length > 0)
      : [];

  return {
    iosTeamId,
    iosBundleId,
    androidPackageName,
    androidSha256Fingerprints:
      parsedFingerprints.length > 0
        ? parsedFingerprints
        : DEFAULT_APP_LINK_CONFIG.androidSha256Fingerprints,
  };
}

function resolveRuntimeDeps(
  envReader: (key: string) => string | undefined,
): PublicProfileDeps | Response {
  const edgeEnv = resolveEdgeEnvironment(envReader);
  const supabaseUrl = envReader('SUPABASE_URL');
  const serviceRoleKey = envReader('SUPABASE_SERVICE_ROLE_KEY');
  const anonKey = envReader('SUPABASE_ANON_KEY');
  const appLinkConfig = resolveAppLinkConfig(envReader);

  if (supabaseUrl === undefined || serviceRoleKey === undefined) {
    if (edgeEnv === 'staging' || edgeEnv === 'production') {
      const missing: string[] = [];
      if (supabaseUrl === undefined) {
        missing.push('SUPABASE_URL');
      }
      if (serviceRoleKey === undefined) {
        missing.push('SUPABASE_SERVICE_ROLE_KEY');
      }
      return createServiceMisconfiguredResponse('public-profile', missing);
    }

    return {
      lookup: emptyLookup,
      appLinkConfig,
    };
  }

  const client = new SupabaseRestClient({
    supabaseUrl,
    serviceRoleKey,
    anonKey,
  });

  return {
    lookup: new SupabasePublicProfileLookup(client),
    accountDeletion: new SupabaseAccountDeletionAdapter(client),
    appLinkConfig,
  };
}

export function createPublicProfileFetchHandler(
  deps?: PublicProfileDeps,
  envReader: (key: string) => string | undefined = readEnv,
) {
  return (request: Request): Promise<Response> => {
    if (deps !== undefined) {
      return handlePublicProfileRequest(request, deps);
    }
    const resolved = resolveRuntimeDeps(envReader);
    if (resolved instanceof Response) {
      return Promise.resolve(resolved);
    }
    return handlePublicProfileRequest(request, resolved);
  };
}

export default {
  fetch: createPublicProfileFetchHandler(),
};
