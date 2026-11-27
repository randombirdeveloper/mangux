import type { ReactElement } from 'react';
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

export interface TabOption<T extends string> {
  readonly value: T;
  readonly label: string;
  readonly badgeCount?: number;
}

export type TabsVariant = 'chips' | 'segmented';

export interface TabsProps<T extends string> {
  readonly options: readonly TabOption<T>[];
  readonly value: T;
  readonly onChange: (value: T) => void;
  readonly variant?: TabsVariant;
  readonly scrollable?: boolean;
  readonly accessibilityLabel?: string;
  readonly testID?: string;
  readonly style?: StyleProp<ViewStyle>;
}

export function Tabs<T extends string>({
  options,
  value,
  onChange,
  variant = 'chips',
  scrollable = true,
  accessibilityLabel,
  testID,
  style,
}: TabsProps<T>): ReactElement {
  const { colors, typography, highContrast, reduceMotion } = useTheme();

  if (variant === 'segmented') {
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
            option.badgeCount !== undefined
              ? `${option.label} ${option.badgeCount}`
              : option.label;
          return (
            <Pressable
              key={option.value}
              onPress={() => onChange(option.value)}
              hitSlop={{ top: 4, bottom: 4 }}
              accessibilityRole="tab"
              accessibilityLabel={displayLabel}
              accessibilityState={{ selected }}
              style={(state) => {
                const hovered = isPressableHovered(state);
                return [
                  styles.segmentedTab,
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
                numberOfLines={1}
              >
                {displayLabel}
              </Text>
            </Pressable>
          );
        })}
      </View>
    );
  }

  const items = options.map((option) => {
    const selected = option.value === value;
    const displayLabel =
      option.badgeCount !== undefined
        ? `${option.label} ${option.badgeCount}`
        : option.label;
    return (
      <Pressable
        key={option.value}
        onPress={() => onChange(option.value)}
        hitSlop={{ top: 4, bottom: 4 }}
        accessibilityRole="tab"
        accessibilityLabel={displayLabel}
        accessibilityState={{ selected }}
        style={(state) => {
          const hovered = isPressableHovered(state);
          return [
            styles.chipTab,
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
              opacity: state.pressed ? 0.86 : 1,
              transform: reduceMotion
                ? undefined
                : [{ scale: state.pressed ? 0.98 : hovered ? 1.015 : 1 }],
            },
          ];
        }}
      >
        <Text
          style={{
            color: selected
              ? colors.accentText
              : highContrast
                ? colors.text
                : colors.muted,
            fontSize: typography.micro.fontSize,
            lineHeight: typography.micro.lineHeight,
            fontWeight: '600',
          }}
          numberOfLines={1}
        >
          {displayLabel}
        </Text>
      </Pressable>
    );
  });

  if (scrollable) {
    return (
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        accessibilityRole="tablist"
        accessibilityLabel={accessibilityLabel}
        testID={testID}
        contentContainerStyle={styles.row}
        style={style}
      >
        {items}
      </ScrollView>
    );
  }

  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      testID={testID}
      style={[styles.row, { flexWrap: 'wrap' }, style]}
    >
      {items}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingVertical: 2,
  },
  chipTab: {
    minHeight: 36,
    paddingHorizontal: 11,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentedOuter: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: 13,
    gap: 4,
  },
  segmentedTab: {
    flex: 1,
    minHeight: 34,
    paddingHorizontal: 8,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
