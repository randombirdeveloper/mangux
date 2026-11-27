import { useCallback, useEffect, useRef, useState } from 'react';
import type { LayoutChangeEvent } from 'react-native';
import {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';

import {
  computeSnakeIndicatorTarget,
  type BottomTabRouteName,
  type TabMeasurement,
} from './indicator-math';

export {
  BOTTOM_TAB_ORDER,
  computeCapsuleBounds,
  computeSnakeIndicatorTarget,
  DEFAULT_CAPSULE_INSET_HORIZONTAL,
  DEFAULT_SNAKE_LEAD_DURATION_MS,
  DEFAULT_SNAKE_TRAIL_DELAY_MS,
  DEFAULT_SNAKE_TRAIL_DURATION_MS,
  isBottomTabRouteName,
} from './indicator-math';
export type {
  BottomTabRouteName,
  IndicatorSegment,
  SnakeIndicatorOptions,
  SnakeIndicatorTarget,
  TabMeasurement,
} from './indicator-math';

export interface UseTabIndicatorParams {
  readonly activeTab: BottomTabRouteName;
  readonly reduceMotion: boolean;
}

export interface TabIndicatorAnimatedStyle {
  transform: { translateX: number }[];
  width: number;
}

export interface UseTabIndicatorResult {
  readonly isMeasured: boolean;
  readonly handleTabLayout: (tab: BottomTabRouteName, event: LayoutChangeEvent) => void;
  readonly indicatorAnimatedStyle: TabIndicatorAnimatedStyle;
}

const SNAKE_EASING = Easing.bezier(0.22, 1, 0.36, 1);

export function useTabIndicator({
  activeTab,
  reduceMotion,
}: UseTabIndicatorParams): UseTabIndicatorResult {
  const [measurements, setMeasurements] = useState<Partial<Record<BottomTabRouteName, TabMeasurement>>>({});
  const hasPlacedOnceRef = useRef(false);
  const previousTabRef = useRef<BottomTabRouteName>(activeTab);

  const leftEdge = useSharedValue(0);
  const rightEdge = useSharedValue(0);

  const handleTabLayout = useCallback((tab: BottomTabRouteName, event: LayoutChangeEvent) => {
    const { x, width } = event.nativeEvent.layout;
    setMeasurements((prev) => {
      const existing = prev[tab];
      if (
        existing !== undefined &&
        Math.abs(existing.x - x) < 0.5 &&
        Math.abs(existing.width - width) < 0.5
      ) {
        return prev;
      }
      return {
        ...prev,
        [tab]: { x, width },
      };
    });
  }, []);

  const activeMeasurement = measurements[activeTab];
  const isMeasured = activeMeasurement !== undefined && activeMeasurement.width > 0;

  useEffect(() => {
    if (activeMeasurement === undefined || activeMeasurement.width <= 0) {
      return;
    }

    const isTabSwitch = previousTabRef.current !== activeTab;
    previousTabRef.current = activeTab;

    const currentSegment = hasPlacedOnceRef.current
      ? { left: leftEdge.value, right: rightEdge.value }
      : null;

    const target = computeSnakeIndicatorTarget(currentSegment, activeMeasurement, {
      reduceMotion: reduceMotion || (!isTabSwitch && hasPlacedOnceRef.current),
      isInitialMeasurement: !hasPlacedOnceRef.current,
    });

    if (target === null) {
      return;
    }

    hasPlacedOnceRef.current = true;

    if (target.instant) {
      cancelAnimation(leftEdge);
      cancelAnimation(rightEdge);
      leftEdge.value = target.left;
      rightEdge.value = target.right;
      return;
    }

    const leftAnim = withTiming(target.left, {
      duration: target.leftDurationMs,
      easing: SNAKE_EASING,
    });
    const rightAnim = withTiming(target.right, {
      duration: target.rightDurationMs,
      easing: SNAKE_EASING,
    });

    leftEdge.value =
      target.leftDelayMs > 0 ? withDelay(target.leftDelayMs, leftAnim) : leftAnim;
    rightEdge.value =
      target.rightDelayMs > 0 ? withDelay(target.rightDelayMs, rightAnim) : rightAnim;
  }, [activeMeasurement, activeTab, leftEdge, reduceMotion, rightEdge]);

  const indicatorAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: leftEdge.value }],
    width: Math.max(0, rightEdge.value - leftEdge.value),
  }));

  return {
    isMeasured,
    handleTabLayout,
    indicatorAnimatedStyle,
  };
}
