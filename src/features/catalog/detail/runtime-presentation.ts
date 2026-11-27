import type { MediaKind } from '@/types';

export type RuntimePresentation =
  | { readonly kind: 'total'; readonly minutes: number }
  | { readonly kind: 'episode'; readonly minutes: number }
  | null;

export function resolveRuntimePresentation(input: {
  readonly mediaKind: MediaKind | null;
  readonly runtimeMinutes: number | null | undefined;
  readonly averageUnitRuntimeMinutes: number | null | undefined;
}): RuntimePresentation {
  if (input.runtimeMinutes !== null && input.runtimeMinutes !== undefined) {
    return { kind: 'total', minutes: input.runtimeMinutes };
  }
  if (input.mediaKind === 'series' || input.mediaKind === 'anime') {
    return input.averageUnitRuntimeMinutes !== null && input.averageUnitRuntimeMinutes !== undefined
      ? { kind: 'episode', minutes: input.averageUnitRuntimeMinutes }
      : null;
  }
  return null;
}
