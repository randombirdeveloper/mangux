import Ionicons from '@expo/vector-icons/Ionicons';
import type { ReactElement } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { isPressableHovered, useTheme } from '@/theme';

export interface CheckboxProps {
  readonly checked: boolean;
  readonly onToggle?: () => void;
  readonly label?: string;
  readonly disabled?: boolean;
  readonly accessibilityLabel?: string;
  readonly testID?: string;
  readonly style?: StyleProp<ViewStyle>;
}

export function Checkbox({
  checked,
  onToggle,
  label,
  disabled = false,
  accessibilityLabel,
  testID,
  style,
}: CheckboxProps): ReactElement {
  const { colors, typography, highContrast, reduceMotion } = useTheme();

  return (
    <Pressable
      onPress={onToggle}
      disabled={disabled || onToggle === undefined}
      hitSlop={label === undefined ? 12 : 4}
      accessibilityRole="checkbox"
      accessibilityLabel={accessibilityLabel ?? label ?? ''}
      accessibilityState={{ checked, disabled: disabled || onToggle === undefined }}
      testID={testID}
      style={(state) => {
        const hovered = !disabled && isPressableHovered(state);
        return [
          styles.row,
          {
            minHeight: label !== undefined ? 44 : 20,
            opacity: disabled ? 0.5 : state.pressed ? 0.84 : hovered ? 0.94 : 1,
            transform: reduceMotion ? undefined : [{ scale: state.pressed ? 0.97 : 1 }],
          },
          style,
        ];
      }}
    >
      <View
        style={[
          styles.box,
          {
            backgroundColor: checked ? colors.accent : colors.surfaceRaised,
            borderColor: checked
              ? highContrast
                ? colors.focus
                : colors.accent
              : colors.border,
            borderWidth: highContrast ? 2 : 1,
          },
        ]}
      >
        {checked ? (
          <Ionicons name="checkmark" size={14} color={colors.onAccent} />
        ) : null}
      </View>
      {label !== undefined ? (
        <Text
          style={{
            color: colors.text,
            fontSize: typography.micro.fontSize,
            lineHeight: typography.micro.lineHeight,
          }}
        >
          {label}
        </Text>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  box: {
    width: 20,
    height: 20,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
});
