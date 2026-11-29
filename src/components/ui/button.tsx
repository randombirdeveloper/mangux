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

import { isPressableHovered, useTheme } from '@/theme';

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'outline'
  | 'ghost'
  | 'danger'
  | 'hero';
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
  const { colors, radii, spacing, typography, highContrast, reduceMotion } = useTheme();
  const isDisabled = disabled || loading;

  const backgroundColor =
    variant === 'primary'
      ? colors.accent
      : variant === 'secondary'
        ? colors.surfaceRaised
        : variant === 'danger'
          ? colors.dangerSoft
          : variant === 'hero'
            ? colors.heroActionBg
            : 'transparent';

  const textColor =
    variant === 'primary'
      ? colors.onAccent
      : variant === 'danger'
        ? colors.danger
        : variant === 'hero'
          ? colors.heroActionText
          : variant === 'ghost'
            ? colors.accentText
            : colors.text;

  const borderColor =
    variant === 'outline' || variant === 'secondary'
      ? highContrast
        ? colors.border
        : colors.borderSubtle
      : variant === 'danger'
        ? highContrast
          ? colors.danger
          : colors.dangerSoftBorder
        : variant === 'hero'
          ? highContrast
            ? colors.focus
            : colors.borderSubtle
          : variant === 'primary' && highContrast
            ? colors.focus
            : 'transparent';

  const borderWidth =
    variant === 'outline' ||
    variant === 'secondary' ||
    variant === 'danger' ||
    variant === 'hero' ||
    (variant === 'primary' && highContrast)
      ? highContrast
        ? 2
        : 1
      : 0;

  const paddingHorizontal =
    size === 'sm' ? spacing.sm : size === 'lg' ? spacing.xl : spacing.md;
  const paddingVertical =
    size === 'sm' ? spacing.xs : size === 'lg' ? spacing.md : spacing.xs;
  const minHeight = size === 'sm' ? 44 : size === 'lg' ? 50 : 46;
  const borderRadius = size === 'sm' ? radii.sm : radii.md;

  const fontSpec = size === 'sm' ? typography.label : typography.bodyStrong;
  const fontWeight = size === 'sm' ? '600' : '700';

  return (
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      testID={testID}
      style={(state) => {
        const hovered = !isDisabled && isPressableHovered(state);
        const resolvedBackground =
          hovered && (variant === 'secondary' || variant === 'outline' || variant === 'ghost')
            ? variant === 'secondary'
              ? colors.surfaceOverlay
              : colors.surfaceHover
            : backgroundColor;
        const resolvedBorderColor =
          hovered && (variant === 'outline' || variant === 'secondary' || variant === 'hero')
            ? colors.borderHover
            : borderColor;

        return [
          styles.base,
          {
            backgroundColor: resolvedBackground,
            borderColor: resolvedBorderColor,
            borderWidth,
            borderRadius,
            paddingHorizontal,
            paddingVertical,
            minHeight,
            minWidth: 44,
            opacity: isDisabled ? 0.5 : state.pressed ? 0.84 : hovered ? 0.94 : 1,
            transform: reduceMotion
              ? undefined
              : [{ scale: state.pressed ? 0.98 : hovered ? 1.015 : 1 }],
            alignSelf: fullWidth ? 'stretch' : 'auto',
          },
          style,
        ];
      }}
    >
      {loading ? (
        <ActivityIndicator size="small" color={textColor} />
      ) : (
        <View style={[styles.content, { gap: 7 }]}>
          {leftSlot !== undefined ? <View>{leftSlot}</View> : null}
          <Text
            style={{
              color: textColor,
              fontSize: fontSpec.fontSize,
              lineHeight: fontSpec.lineHeight,
              fontWeight,
              textAlign: 'center',
              flexShrink: 1,
            }}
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
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
