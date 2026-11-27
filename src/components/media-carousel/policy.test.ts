import { resolveCarouselImagePolicy } from './policy';

describe('resolveCarouselImagePolicy', () => {
  it('does not cache or prefetch images when the source is no-store', () => {
    expect(resolveCarouselImagePolicy(true)).toEqual({
      cachePolicy: 'none',
      prefetchEnabled: false,
    });
  });

  it('keeps normal image caching and prefetching for cacheable sources', () => {
    expect(resolveCarouselImagePolicy(false)).toEqual({
      cachePolicy: 'memory-disk',
      prefetchEnabled: true,
    });
  });
});
