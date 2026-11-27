export function resolveCarouselImagePolicy(noStore: boolean): {
  readonly cachePolicy: 'none' | 'memory-disk';
  readonly prefetchEnabled: boolean;
} {
  return {
    cachePolicy: noStore ? 'none' : 'memory-disk',
    prefetchEnabled: !noStore,
  };
}
