export type BottomTabRouteName = 'index' | 'discover' | 'search' | 'library' | 'profile';

export const BOTTOM_TAB_ORDER: readonly BottomTabRouteName[] = [
  'index',
  'discover',
  'search',
  'library',
  'profile',
];

export function isBottomTabRouteName(value: string): value is BottomTabRouteName {
  return (
    value === 'index' ||
    value === 'discover' ||
    value === 'search' ||
    value === 'library' ||
    value === 'profile'
  );
}

export interface TabMeasurement {
  readonly x: number;
  readonly width: number;
}

export interface IndicatorSegment {
  readonly left: number;
  readonly right: number;
}

export interface SnakeIndicatorTarget {
  readonly left: number;
  readonly right: number;
  readonly width: number;
  readonly leftDurationMs: number;
  readonly rightDurationMs: number;
  readonly leftDelayMs: number;
  readonly rightDelayMs: number;
  readonly instant: boolean;
  readonly direction: 'left' | 'right' | 'none';
}

export interface SnakeIndicatorOptions {
  readonly insetHorizontal?: number;
  readonly leadDurationMs?: number;
  readonly trailDurationMs?: number;
  readonly trailDelayMs?: number;
  readonly reduceMotion?: boolean;
  readonly isInitialMeasurement?: boolean;
}

export const DEFAULT_SNAKE_LEAD_DURATION_MS = 190;
export const DEFAULT_SNAKE_TRAIL_DURATION_MS = 280;
export const DEFAULT_SNAKE_TRAIL_DELAY_MS = 35;
export const DEFAULT_CAPSULE_INSET_HORIZONTAL = 6;

export function computeCapsuleBounds(
  measurement: TabMeasurement,
  insetHorizontal: number = DEFAULT_CAPSULE_INSET_HORIZONTAL,
): IndicatorSegment {
  const safeWidth = Math.max(0, measurement.width);
  const effectiveInset = Math.min(insetHorizontal, safeWidth / 4);
  const left = measurement.x + effectiveInset;
  const right = measurement.x + safeWidth - effectiveInset;
  return {
    left,
    right: Math.max(left, right),
  };
}

export function computeSnakeIndicatorTarget(
  current: IndicatorSegment | null,
  targetMeasurement: TabMeasurement | undefined,
  options: SnakeIndicatorOptions = {},
): SnakeIndicatorTarget | null {
  if (targetMeasurement === undefined || targetMeasurement.width <= 0) {
    return null;
  }

  const insetHorizontal = options.insetHorizontal ?? DEFAULT_CAPSULE_INSET_HORIZONTAL;
  const leadDurationMs = options.leadDurationMs ?? DEFAULT_SNAKE_LEAD_DURATION_MS;
  const trailDurationMs = options.trailDurationMs ?? DEFAULT_SNAKE_TRAIL_DURATION_MS;
  const trailDelayMs = options.trailDelayMs ?? DEFAULT_SNAKE_TRAIL_DELAY_MS;
  const reduceMotion = options.reduceMotion ?? false;
  const isInitialMeasurement = options.isInitialMeasurement ?? current === null;

  const target = computeCapsuleBounds(targetMeasurement, insetHorizontal);
  const width = Math.max(0, target.right - target.left);

  if (reduceMotion || isInitialMeasurement || current === null) {
    return {
      left: target.left,
      right: target.right,
      width,
      leftDurationMs: 0,
      rightDurationMs: 0,
      leftDelayMs: 0,
      rightDelayMs: 0,
      instant: true,
      direction: 'none',
    };
  }

  const currentCenter = (current.left + current.right) / 2;
  const targetCenter = (target.left + target.right) / 2;

  if (Math.abs(targetCenter - currentCenter) < 0.5) {
    const unchanged =
      Math.abs(target.left - current.left) < 0.5 &&
      Math.abs(target.right - current.right) < 0.5;
    return {
      left: target.left,
      right: target.right,
      width,
      leftDurationMs: unchanged ? 0 : leadDurationMs,
      rightDurationMs: unchanged ? 0 : leadDurationMs,
      leftDelayMs: 0,
      rightDelayMs: 0,
      instant: unchanged,
      direction: 'none',
    };
  }

  if (targetCenter > currentCenter) {
    return {
      left: target.left,
      right: target.right,
      width,
      leftDurationMs: trailDurationMs,
      rightDurationMs: leadDurationMs,
      leftDelayMs: trailDelayMs,
      rightDelayMs: 0,
      instant: false,
      direction: 'right',
    };
  }

  return {
    left: target.left,
    right: target.right,
    width,
    leftDurationMs: leadDurationMs,
    rightDurationMs: trailDurationMs,
    leftDelayMs: 0,
    rightDelayMs: trailDelayMs,
    instant: false,
    direction: 'left',
  };
}
