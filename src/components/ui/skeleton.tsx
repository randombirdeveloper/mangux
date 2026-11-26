import { useEffect, type ReactElement } from 'react';
import { StyleSheet, View, type DimensionValue, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { useTheme } from '@/theme';

export interface SkeletonProps {
  readonly width: DimensionValue;
  readonly height: number;
  readonly radius?: number;
  readonly testID?: string;
  readonly style?: StyleProp<ViewStyle>;
}

export function Skeleton({
  width,
  height,
  radius,
  testID,
  style,
}: SkeletonProps): ReactElement {
  const { colors, radii, reduceMotion } = useTheme();
  const opacity = useSharedValue(reduceMotion ? 0.75 : 0.45);

  useEffect(() => {
    if (reduceMotion) {
      cancelAnimation(opacity);
      opacity.value = 0.75;
      return;
    }
    opacity.value = withRepeat(withTiming(0.85, { duration: 750 }), -1, true);
    return () => {
      cancelAnimation(opacity);
    };
  }, [opacity, reduceMotion]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
  }));

  if (reduceMotion) {
    return (
      <View
        testID={testID}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[
          styles.box,
          {
            width,
            height,
            borderRadius: radius ?? radii.sm,
            backgroundColor: colors.surfaceRaised,
            opacity: 0.75,
          },
          style,
        ]}
      />
    );
  }

  return (
    <Animated.View
      testID={testID}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.box,
        {
          width,
          height,
          borderRadius: radius ?? radii.sm,
          backgroundColor: colors.surfaceRaised,
        },
        animatedStyle,
        style,
      ]}
    />
  );
}

const styles = StyleSheet.create({
  box: {
    overflow: 'hidden',
  },
});
