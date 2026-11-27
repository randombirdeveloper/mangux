import { resolveRuntimePresentation } from './runtime-presentation';

describe('resolveRuntimePresentation', () => {
  it('shows movie runtime as a total duration even if average unit runtime exists', () => {
    expect(
      resolveRuntimePresentation({
        mediaKind: 'movie',
        runtimeMinutes: 100,
        averageUnitRuntimeMinutes: 100,
      }),
    ).toEqual({ kind: 'total', minutes: 100 });
  });

  it('preserves known total runtime for anime films', () => {
    expect(
      resolveRuntimePresentation({
        mediaKind: 'anime',
        runtimeMinutes: 112,
        averageUnitRuntimeMinutes: 112,
      }),
    ).toEqual({ kind: 'total', minutes: 112 });
  });

  it('uses episode runtime as a fallback when an episodic title has no total runtime', () => {
    expect(
      resolveRuntimePresentation({
        mediaKind: 'series',
        runtimeMinutes: null,
        averageUnitRuntimeMinutes: 42,
      }),
    ).toEqual({ kind: 'episode', minutes: 42 });
  });
});
