import type { ReactElement } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme';

export type BadgeTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';

export interface BadgeProps {
  readonly label: string;
  readonly tone?: BadgeTone;
  readonly accessibilityLabel?: string;
  readonly testID?: string;
  readonly style?: StyleProp<ViewStyle>;
}

export function Badge({
  label,
  tone = 'neutral',
  accessibilityLabel,
  testID,
  style,
}: BadgeProps): ReactElement {
  const { colors, radii, spacing, typography, highContrast } = useTheme();

  const backgroundColor =
    tone === 'accent' ? colors.accent : colors.surfaceRaised;

  const textColor =
    tone === 'accent'
      ? colors.onAccent
      : tone === 'success'
        ? colors.success
        : tone === 'warning'
          ? colors.warning
          : tone === 'danger'
            ? colors.danger
            : colors.text;

  const borderColor =
    tone === 'accent'
      ? colors.accent
      : tone === 'success'
        ? colors.success
        : tone === 'warning'
          ? colors.warning
          : tone === 'danger'
            ? colors.danger
            : colors.border;

  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={accessibilityLabel ?? label}
      testID={testID}
      style={[
        styles.container,
        {
          backgroundColor,
          borderColor,
          borderWidth: highContrast ? 1.5 : 1,
          borderRadius: radii.pill,
          paddingHorizontal: spacing.xs,
          paddingVertical: spacing.xxs,
        },
        style,
      ]}
    >
      <Text
        style={{
          color: textColor,
          fontSize: typography.label.fontSize,
          lineHeight: typography.label.lineHeight,
          fontWeight: typography.label.fontWeight,
        }}
        numberOfLines={1}
      >
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignSelf: 'flex-start',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
