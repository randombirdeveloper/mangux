import { resolvePrototypeArtworkKey } from './prototype-artwork';

describe('resolvePrototypeArtworkKey', () => {
  it('maps prototype poster and backdrop placeholders to the same local artwork', () => {
    expect(
      resolvePrototypeArtworkKey(
        'https://prototype.mangux.invalid/posters/proto-series-galata.jpg',
      ),
    ).toBe('galata');
    expect(
      resolvePrototypeArtworkKey(
        'https://prototype.mangux.invalid/backdrops/proto-series-galata.jpg',
      ),
    ).toBe('galata');
  });

  it('leaves unknown and non-prototype image URLs untouched', () => {
    expect(resolvePrototypeArtworkKey('https://images.example/poster.jpg')).toBeNull();
    expect(
      resolvePrototypeArtworkKey(
        'https://live.example/posters/proto-series-galata.jpg',
      ),
    ).toBeNull();
    expect(
      resolvePrototypeArtworkKey(
        'https://prototype.mangux.invalid/posters/proto-movie-m.jpg',
      ),
    ).toBeNull();
  });
});
