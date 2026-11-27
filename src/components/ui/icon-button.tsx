import { Ionicons } from '@expo/vector-icons';
import type { ReactElement } from 'react';
import { Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

import { isPressableHovered, useTheme } from '@/theme';

import type { IoniconName } from './brand-mark';

export type IconButtonVariant = 'default' | 'flat' | 'tinted';
export type IconButtonSize = 'md' | 'sm';

export interface IconButtonProps {
  readonly iconName: IoniconName;
  readonly accessibilityLabel: string;
  readonly onPress?: () => void;
  readonly variant?: IconButtonVariant;
  readonly size?: IconButtonSize;
  readonly disabled?: boolean;
  readonly accessibilityHint?: string;
  readonly accessibilitySelected?: boolean;
  readonly testID?: string;
  readonly style?: StyleProp<ViewStyle>;
}

export function IconButton({
  iconName,
  accessibilityLabel,
  onPress,
  variant = 'default',
  size = 'md',
  disabled = false,
  accessibilityHint,
  accessibilitySelected,
  testID,
  style,
}: IconButtonProps): ReactElement {
  const { colors, highContrast, reduceMotion } = useTheme();
  const isSmall = size === 'sm';
  const boxSize = isSmall ? 36 : 44;
  const borderRadius = isSmall ? 10 : 13;
  const iconSize = isSmall ? 19 : 21;

  const baseBackground =
    variant === 'tinted'
      ? colors.accentSoft
      : variant === 'flat'
        ? 'transparent'
        : colors.surfaceRaised;

  const baseBorder =
    variant === 'tinted'
      ? highContrast
        ? colors.focus
        : colors.accentSoftBorder
      : variant === 'flat'
        ? 'transparent'
        : highContrast
          ? colors.border
          : colors.borderSubtle;

  const iconColor = variant === 'tinted' ? colors.accentText : colors.text;

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || onPress === undefined}
      hitSlop={isSmall ? 4 : undefined}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={{
        disabled: disabled || onPress === undefined,
        ...(accessibilitySelected !== undefined ? { selected: accessibilitySelected } : {}),
      }}
      testID={testID}
      style={(state) => {
        const hovered = !disabled && isPressableHovered(state);
        const backgroundColor = hovered
          ? variant === 'tinted'
            ? colors.accentSoft
            : variant === 'flat'
              ? colors.surfaceHover
              : colors.surfaceOverlay
          : baseBackground;
        const borderColor = hovered && variant === 'default' ? colors.borderHover : baseBorder;

        return [
          styles.base,
          {
            width: boxSize,
            height: boxSize,
            borderRadius,
            backgroundColor,
            borderColor,
            borderWidth: variant === 'flat' && !highContrast ? 0 : highContrast ? 1.5 : 1,
            opacity: disabled ? 0.48 : state.pressed ? 0.82 : 1,
            transform: reduceMotion
              ? undefined
              : [{ scale: state.pressed ? 0.94 : hovered ? 1.04 : 1 }],
          },
          style,
        ];
      }}
    >
      <Ionicons name={iconName} size={iconSize} color={iconColor} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
});
