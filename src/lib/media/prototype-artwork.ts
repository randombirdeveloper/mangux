export type PrototypeArtworkKey =
  | 'istanbul'
  | 'clock'
  | 'galata'
  | 'obsidian'
  | 'ink'
  | 'etoile'
  | 'ledger'
  | 'fjord'
  | 'garden';

const prototypeArtworkByMediaId: Readonly<Record<string, PrototypeArtworkKey>> = {
  'proto-movie-istanbul-100': 'istanbul',
  'proto-anime-crimson-clockwork': 'clock',
  'proto-series-galata': 'galata',
  'proto-manhwa-obsidian-tower': 'obsidian',
  'proto-manga-ink-blade': 'ink',
  'proto-movie-etoile': 'etoile',
  'proto-manhwa-crimson-ledger': 'ledger',
  'proto-series-iron-fjord': 'fjord',
  'proto-manga-glass-garden': 'garden',
};

export function resolvePrototypeArtworkKey(imageUrl: string | null): PrototypeArtworkKey | null {
  if (imageUrl === null) {
    return null;
  }
  const match = /^https:\/\/prototype\.mangux\.invalid\/(?:posters|backdrops)\/(proto-[a-z0-9-]+)\.jpg$/u.exec(imageUrl);
  const mediaId = match?.[1];
  return mediaId === undefined ? null : prototypeArtworkByMediaId[mediaId] ?? null;
}
