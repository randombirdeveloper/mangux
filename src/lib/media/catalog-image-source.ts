import type { ImageSource } from 'expo-image';

import { resolvePrototypeArtworkKey } from './prototype-artwork';

const prototypeArtworkSources: Readonly<
  Record<NonNullable<ReturnType<typeof resolvePrototypeArtworkKey>>, number>
> = {
  istanbul: require('./assets/istanbul.webp'),
  clock: require('./assets/clock.webp'),
  galata: require('./assets/galata.webp'),
  obsidian: require('./assets/obsidian.webp'),
  ink: require('./assets/ink.webp'),
  etoile: require('./assets/etoile.webp'),
  ledger: require('./assets/ledger.webp'),
  fjord: require('./assets/fjord.webp'),
  garden: require('./assets/garden.webp'),
};

export function resolveCatalogImageSource(imageUrl: string): ImageSource | number {
  const artworkKey = resolvePrototypeArtworkKey(imageUrl);
  return artworkKey === null ? { uri: imageUrl } : prototypeArtworkSources[artworkKey];
}
