import type { ReactElement, ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { useTheme } from '@/theme';

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps {
  readonly label: string;
  readonly onPress: () => void;
  readonly variant?: ButtonVariant;
  readonly size?: ButtonSize;
  readonly disabled?: boolean;
  readonly loading?: boolean;
  readonly fullWidth?: boolean;
  readonly leftSlot?: ReactNode;
  readonly rightSlot?: ReactNode;
  readonly accessibilityLabel?: string;
  readonly accessibilityHint?: string;
  readonly testID?: string;
  readonly style?: StyleProp<ViewStyle>;
}

const MIN_TOUCH_TARGET = 44;

export function Button({
  label,
  onPress,
  variant = 'primary',
  size = 'md',
  disabled = false,
  loading = false,
  fullWidth = false,
  leftSlot,
  rightSlot,
  accessibilityLabel,
  accessibilityHint,
  testID,
  style,
}: ButtonProps): ReactElement {
  const { colors, radii, spacing, typography, highContrast } = useTheme();
  const isDisabled = disabled || loading;

  const backgroundColor =
    variant === 'primary'
      ? colors.accent
      : variant === 'secondary'
        ? colors.surfaceRaised
        : variant === 'danger'
          ? colors.danger
          : 'transparent';

  const textColor =
    variant === 'primary'
      ? colors.onAccent
      : variant === 'danger'
        ? colors.surface
        : variant === 'ghost'
          ? colors.accentText
          : colors.text;

  const borderColor =
    variant === 'outline'
      ? colors.border
      : variant === 'secondary'
        ? colors.border
        : variant === 'primary' && highContrast
          ? colors.focus
          : 'transparent';

  const borderWidth =
    variant === 'outline' || variant === 'secondary' || (variant === 'primary' && highContrast)
      ? highContrast
        ? 2
        : 1
      : 0;

  const paddingHorizontal =
    size === 'sm' ? spacing.sm : size === 'lg' ? spacing.xl : spacing.md;
  const paddingVertical =
    size === 'sm' ? spacing.xs : size === 'lg' ? spacing.md : spacing.sm;

  const fontSpec = size === 'sm' ? typography.label : typography.bodyStrong;

  return (
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      testID={testID}
      style={({ pressed }) => [
        styles.base,
        {
          backgroundColor,
          borderColor,
          borderWidth,
          borderRadius: radii.md,
          paddingHorizontal,
          paddingVertical,
          minHeight: MIN_TOUCH_TARGET,
          opacity: isDisabled ? 0.5 : pressed ? 0.85 : 1,
          alignSelf: fullWidth ? 'stretch' : 'auto',
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={textColor} />
      ) : (
        <View style={[styles.content, { gap: spacing.xs }]}>
          {leftSlot !== undefined ? <View>{leftSlot}</View> : null}
          <Text
            style={{
              color: textColor,
              fontSize: fontSpec.fontSize,
              lineHeight: fontSpec.lineHeight,
              fontWeight: fontSpec.fontWeight,
              textAlign: 'center',
            }}
            numberOfLines={2}
          >
            {label}
          </Text>
          {rightSlot !== undefined ? <View>{rightSlot}</View> : null}
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
