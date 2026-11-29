import Ionicons from '@expo/vector-icons/Ionicons';
import type { ReactElement, ReactNode } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { isPressableHovered, useTheme } from '@/theme';

import type { IoniconName } from './brand-mark';

export interface ChipProps {
  readonly label: string;
  readonly selected?: boolean;
  readonly onPress?: () => void;
  readonly iconName?: IoniconName;
  readonly badgeCount?: number;
  readonly disabled?: boolean;
  readonly accessibilityLabel?: string;
  readonly testID?: string;
  readonly style?: StyleProp<ViewStyle>;
}

export interface ChipRowProps {
  readonly children: ReactNode;
  readonly accessibilityLabel?: string;
  readonly testID?: string;
  readonly style?: StyleProp<ViewStyle>;
}

export interface SegmentedControlOption<T extends string> {
  readonly value: T;
  readonly label: string;
  readonly badgeCount?: number;
}

export interface SegmentedControlProps<T extends string> {
  readonly options: readonly SegmentedControlOption<T>[];
  readonly value: T;
  readonly onChange: (value: T) => void;
  readonly accessibilityLabel?: string;
  readonly testID?: string;
  readonly style?: StyleProp<ViewStyle>;
}

export function Chip({
  label,
  selected = false,
  onPress,
  iconName,
  badgeCount,
  disabled = false,
  accessibilityLabel,
  testID,
  style,
}: ChipProps): ReactElement {
  const { colors, typography, highContrast, reduceMotion } = useTheme();

  const textLabel = badgeCount !== undefined ? `${label} ${badgeCount}` : label;
  const textColor = selected
    ? colors.accentText
    : highContrast
      ? colors.text
      : colors.muted;

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || onPress === undefined}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? textLabel}
      accessibilityState={{ selected, disabled: disabled || onPress === undefined }}
      testID={testID}
      style={(state) => {
        const hovered = !disabled && isPressableHovered(state);
        return [
          styles.chip,
          {
            backgroundColor: selected
              ? colors.accentSoft
              : hovered
                ? colors.surfaceOverlay
                : colors.surfaceRaised,
            borderColor: selected
              ? highContrast
                ? colors.focus
                : colors.accentSoftBorder
              : hovered
                ? colors.borderHover
                : highContrast
                  ? colors.border
                  : colors.borderSubtle,
            borderWidth: highContrast ? 2 : 1,
            opacity: disabled ? 0.5 : state.pressed ? 0.84 : 1,
            transform: reduceMotion ? undefined : [{ scale: state.pressed ? 0.97 : 1 }],
          },
          style,
        ];
      }}
    >
      {iconName !== undefined ? (
        <Ionicons name={iconName} size={16} color={textColor} />
      ) : null}
      <Text
        style={{
          color: textColor,
          fontSize: typography.micro.fontSize,
          lineHeight: typography.micro.lineHeight,
          fontWeight: '600',
        }}
        numberOfLines={1}
      >
        {textLabel}
      </Text>
    </Pressable>
  );
}

export function ChipRow({
  children,
  accessibilityLabel,
  testID,
  style,
}: ChipRowProps): ReactElement {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityLabel={accessibilityLabel}
      testID={testID}
      contentContainerStyle={styles.chipRowContent}
      style={style}
    >
      {children}
    </ScrollView>
  );
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
  testID,
  style,
}: SegmentedControlProps<T>): ReactElement {
  const { colors, typography, highContrast, reduceMotion } = useTheme();

  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      testID={testID}
      style={[
        styles.segmentedOuter,
        {
          backgroundColor: colors.surface,
          borderColor: highContrast ? colors.border : colors.borderSubtle,
          borderWidth: highContrast ? 2 : 1,
        },
        style,
      ]}
    >
      {options.map((option) => {
        const selected = option.value === value;
        const displayLabel =
          option.badgeCount !== undefined ? `${option.label} ${option.badgeCount}` : option.label;
        return (
          <Pressable
            key={option.value}
            onPress={() => onChange(option.value)}
            accessibilityRole="tab"
            accessibilityLabel={displayLabel}
            accessibilityState={{ selected }}
            style={(state) => {
              const hovered = isPressableHovered(state);
              return [
                styles.segmentedItem,
                {
                  backgroundColor: selected
                    ? colors.surfaceOverlay
                    : hovered
                      ? colors.surfaceHover
                      : 'transparent',
                  borderColor: selected
                    ? highContrast
                      ? colors.focus
                      : colors.borderSubtle
                    : 'transparent',
                  borderWidth: selected ? 1 : 0,
                  opacity: state.pressed ? 0.86 : 1,
                  transform: reduceMotion ? undefined : [{ scale: state.pressed ? 0.98 : 1 }],
                },
              ];
            }}
          >
            <Text
              style={{
                color: selected ? colors.text : colors.muted,
                fontSize: typography.micro.fontSize,
                lineHeight: typography.micro.lineHeight,
                fontWeight: selected ? '700' : '600',
                textAlign: 'center',
              }}
            >
              {displayLabel}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    minHeight: 44,
    minWidth: 44,
    paddingVertical: 8,
    paddingHorizontal: 11,
    borderRadius: 9,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    flexShrink: 0,
  },
  chipRowContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingVertical: 2,
  },
  segmentedOuter: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    padding: 4,
    borderRadius: 13,
    gap: 4,
  },
  segmentedItem: {
    flex: 1,
    minHeight: 44,
    minWidth: 88,
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
