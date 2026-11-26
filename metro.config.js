const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

const existingAssetExts = config.resolver?.assetExts ?? [];

config.resolver = {
  ...config.resolver,
  assetExts: existingAssetExts.includes('wasm') ? existingAssetExts : [...existingAssetExts, 'wasm'],
  extraNodeModules: {
    ...config.resolver.extraNodeModules,
    '@': path.resolve(__dirname, 'src'),
  },
};

module.exports = config;
