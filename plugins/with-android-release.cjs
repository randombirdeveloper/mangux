const { withAppBuildGradle, withGradleProperties } = require('expo/config-plugins');

const releaseProperties = {
  'android.enableMinifyInReleaseBuilds': 'true',
  'android.enableShrinkResourcesInReleaseBuilds': 'true',
  'android.r8.optimizedResourceShrinking': 'true',
  'android.enableBundleCompression': 'true',
  'android.enablePngCrunchInReleaseBuilds': 'true',
  'expo.useLegacyPackaging': 'true',
  reactNativeArchitectures: 'armeabi-v7a,arm64-v8a,x86_64',
};

module.exports = function withAndroidRelease(config) {
  config = withGradleProperties(config, (mod) => {
    mod.modResults = mod.modResults.filter(
      (entry) => entry.type !== 'property' || !(entry.key in releaseProperties),
    );
    for (const [key, value] of Object.entries(releaseProperties)) {
      mod.modResults.push({ type: 'property', key, value });
    }
    return mod;
  });

  return withAppBuildGradle(config, (mod) => {
    if (mod.modResults.language !== 'groovy') {
      throw new Error('Mangux Android release configuration requires Groovy build.gradle.');
    }
    let contents = mod.modResults.contents.replaceAll(
      'getDefaultProguardFile("proguard-android-optimize.txt")',
      'getDefaultProguardFile("proguard-android.txt")',
    );
    const splitBlock = `
android {
    splits {
        abi {
            enable = (findProperty('mangux.splitApks') ?: 'false').toBoolean()
            reset()
            include "arm64-v8a", "armeabi-v7a", "x86_64"
            universalApk false
        }
    }
}
`;
    const existingBlock = /\nandroid \{\s+splits \{\s+abi \{[^{}]*mangux\.splitApks[^{}]*\}\s*\}\s*\}\s*/;
    contents = existingBlock.test(contents)
      ? contents.replace(existingBlock, splitBlock)
      : contents + splitBlock;
    mod.modResults.contents = contents;
    return mod;
  });
};
