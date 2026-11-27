import type { ReactElement } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme';

export interface ProgressBarProps {
  readonly value: number;
  readonly color?: string;
  readonly trackColor?: string;
  readonly accessibilityLabel?: string;
  readonly height?: number;
  readonly testID?: string;
  readonly style?: StyleProp<ViewStyle>;
}

export function ProgressBar({
  value,
  color,
  trackColor,
  accessibilityLabel,
  height = 4,
  testID,
  style,
}: ProgressBarProps): ReactElement {
  const { colors, radii } = useTheme();
  const clamped = Number.isFinite(value) ? Math.max(0, Math.min(100, Math.round(value))) : 0;

  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ min: 0, max: 100, now: clamped }}
      testID={testID}
      style={[
        styles.track,
        {
          height,
          borderRadius: radii.pill,
          backgroundColor: trackColor ?? colors.progressTrack,
        },
        style,
      ]}
    >
      <View
        style={[
          styles.fill,
          {
            width: `${clamped}%`,
            borderRadius: radii.pill,
            backgroundColor: color ?? colors.accentText,
          },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    width: '100%',
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
  },
});
