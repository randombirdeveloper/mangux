import {
  BOTTOM_TAB_ORDER,
  computeCapsuleBounds,
  computeSnakeIndicatorTarget,
  DEFAULT_SNAKE_LEAD_DURATION_MS,
  DEFAULT_SNAKE_TRAIL_DELAY_MS,
  DEFAULT_SNAKE_TRAIL_DURATION_MS,
  isBottomTabRouteName,
} from './indicator-math';

describe('bottom bar snake indicator geometry and motion rules', () => {
  test('defines five tabs in the exact product order', () => {
    expect(BOTTOM_TAB_ORDER).toEqual([
      'index',
      'discover',
      'search',
      'library',
      'profile',
    ]);
    expect(isBottomTabRouteName('index')).toBe(true);
    expect(isBottomTabRouteName('discover')).toBe(true);
    expect(isBottomTabRouteName('search')).toBe(true);
    expect(isBottomTabRouteName('library')).toBe(true);
    expect(isBottomTabRouteName('profile')).toBe(true);
    expect(isBottomTabRouteName('settings')).toBe(false);
  });

  test('returns null before physical layout measurement is available', () => {
    expect(computeSnakeIndicatorTarget(null, undefined)).toBeNull();
    expect(computeSnakeIndicatorTarget(null, { x: 0, width: 0 })).toBeNull();
  });

  test('snaps immediately on initial measurement', () => {
    const target = computeSnakeIndicatorTarget(null, { x: 10, width: 80 });
    expect(target).not.toBeNull();
    if (target === null) {
      return;
    }
    expect(target.instant).toBe(true);
    expect(target.leftDurationMs).toBe(0);
    expect(target.rightDurationMs).toBe(0);
    expect(target.left).toBe(16);
    expect(target.right).toBe(84);
    expect(target.width).toBe(68);
  });

  test('leads with right edge and trails with left edge when moving right within 240-320ms', () => {
    const start = computeCapsuleBounds({ x: 0, width: 80 });
    const target = computeSnakeIndicatorTarget(start, { x: 160, width: 80 });
    expect(target).not.toBeNull();
    if (target === null) {
      return;
    }
    expect(target.instant).toBe(false);
    expect(target.direction).toBe('right');
    expect(target.rightDurationMs).toBe(DEFAULT_SNAKE_LEAD_DURATION_MS);
    expect(target.rightDelayMs).toBe(0);
    expect(target.leftDurationMs).toBe(DEFAULT_SNAKE_TRAIL_DURATION_MS);
    expect(target.leftDelayMs).toBe(DEFAULT_SNAKE_TRAIL_DELAY_MS);
    const totalTrailMs = target.leftDurationMs + target.leftDelayMs;
    expect(totalTrailMs).toBeGreaterThanOrEqual(240);
    expect(totalTrailMs).toBeLessThanOrEqual(320);
  });

  test('leads with left edge and trails with right edge when moving left', () => {
    const start = computeCapsuleBounds({ x: 240, width: 80 });
    const target = computeSnakeIndicatorTarget(start, { x: 80, width: 80 });
    expect(target).not.toBeNull();
    if (target === null) {
      return;
    }
    expect(target.instant).toBe(false);
    expect(target.direction).toBe('left');
    expect(target.leftDurationMs).toBe(DEFAULT_SNAKE_LEAD_DURATION_MS);
    expect(target.leftDelayMs).toBe(0);
    expect(target.rightDurationMs).toBe(DEFAULT_SNAKE_TRAIL_DURATION_MS);
    expect(target.rightDelayMs).toBe(DEFAULT_SNAKE_TRAIL_DELAY_MS);
  });

  test('retargets cleanly from mid-flight position on rapid taps', () => {
    const midFlight = { left: 40, right: 200 };
    const reversedTarget = computeSnakeIndicatorTarget(midFlight, { x: 0, width: 70 });
    expect(reversedTarget).not.toBeNull();
    if (reversedTarget === null) {
      return;
    }
    expect(reversedTarget.direction).toBe('left');
    expect(reversedTarget.left).toBe(6);
    expect(reversedTarget.right).toBe(64);
  });

  test('snaps instantaneously when Reduce Motion is enabled', () => {
    const start = computeCapsuleBounds({ x: 0, width: 80 });
    const target = computeSnakeIndicatorTarget(
      start,
      { x: 320, width: 80 },
      { reduceMotion: true },
    );
    expect(target).not.toBeNull();
    if (target === null) {
      return;
    }
    expect(target.instant).toBe(true);
    expect(target.leftDurationMs).toBe(0);
    expect(target.rightDurationMs).toBe(0);
    expect(target.leftDelayMs).toBe(0);
    expect(target.rightDelayMs).toBe(0);
  });

  test('uses physical coordinates safely for RTL layouts and orientation changes', () => {
    const rtlStart = computeCapsuleBounds({ x: 320, width: 80 });
    const rtlNext = computeSnakeIndicatorTarget(rtlStart, { x: 240, width: 80 });
    expect(rtlNext).not.toBeNull();
    if (rtlNext === null) {
      return;
    }
    expect(rtlNext.direction).toBe('left');
    expect(rtlNext.left).toBe(246);
    expect(rtlNext.right).toBe(314);
  });
});
