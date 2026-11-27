export interface AppLinkConfig {
  readonly iosTeamId: string;
  readonly iosBundleId: string;
  readonly androidPackageName: string;
  readonly androidSha256Fingerprints: readonly string[];
}

export const DEFAULT_APP_LINK_CONFIG: AppLinkConfig = {
  iosTeamId: 'MANGUXTEAM',
  iosBundleId: 'app.mangux.mobile',
  androidPackageName: 'app.mangux.mobile',
  androidSha256Fingerprints: [
    '00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00:00',
  ],
};

export interface AppleAppSiteAssociation {
  readonly applinks: {
    readonly details: readonly {
      readonly appIDs: readonly string[];
      readonly components: readonly {
        readonly '/': string;
      }[];
    }[];
  };
}

export interface AndroidAssetLinkStatement {
  readonly relation: readonly string[];
  readonly target: {
    readonly namespace: 'android_app';
    readonly package_name: string;
    readonly sha256_cert_fingerprints: readonly string[];
  };
}

export function buildAppleAppSiteAssociation(
  config: AppLinkConfig = DEFAULT_APP_LINK_CONFIG,
): AppleAppSiteAssociation {
  return {
    applinks: {
      details: [
        {
          appIDs: [`${config.iosTeamId}.${config.iosBundleId}`],
          components: [
            { '/': '/u/*' },
            { '/': '/media/*' },
            { '/': '/t/*' },
            { '/': '/templates/*' },
            { '/': '/auth/callback' },
          ],
        },
      ],
    },
  };
}

export function buildAndroidAssetLinks(
  config: AppLinkConfig = DEFAULT_APP_LINK_CONFIG,
): readonly AndroidAssetLinkStatement[] {
  return [
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: config.androidPackageName,
        sha256_cert_fingerprints: [...config.androidSha256Fingerprints],
      },
    },
  ];
}
