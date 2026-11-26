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

import { useTheme } from '@/theme';

export interface TabOption<T extends string> {
  readonly value: T;
  readonly label: string;
  readonly badgeCount?: number;
}

export interface TabsProps<T extends string> {
  readonly options: readonly TabOption<T>[];
  readonly value: T;
  readonly onChange: (value: T) => void;
  readonly scrollable?: boolean;
  readonly accessibilityLabel?: string;
  readonly testID?: string;
  readonly style?: StyleProp<ViewStyle>;
}

const MIN_TOUCH_TARGET = 44;

export function Tabs<T extends string>({
  options,
  value,
  onChange,
  scrollable = true,
  accessibilityLabel,
  testID,
  style,
}: TabsProps<T>): ReactElement {
  const { colors, radii, spacing, typography, highContrast } = useTheme();

  const items = options.map((option) => {
    const selected = option.value === value;
    return (
      <Pressable
        key={option.value}
        onPress={() => onChange(option.value)}
        accessibilityRole="tab"
        accessibilityLabel={option.label}
        accessibilityState={{ selected }}
        style={[
          styles.tab,
          {
            minHeight: MIN_TOUCH_TARGET,
            paddingHorizontal: spacing.md,
            borderRadius: radii.pill,
            backgroundColor: selected ? colors.accent : colors.surfaceRaised,
            borderColor: selected ? colors.accent : colors.border,
            borderWidth: highContrast ? 2 : 1,
          },
        ]}
      >
        <Text
          style={{
            color: selected ? colors.onAccent : colors.text,
            fontSize: typography.bodyStrong.fontSize,
            lineHeight: typography.bodyStrong.lineHeight,
            fontWeight: typography.bodyStrong.fontWeight,
          }}
          numberOfLines={1}
        >
          {option.badgeCount !== undefined
            ? `${option.label} (${option.badgeCount})`
            : option.label}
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
        contentContainerStyle={[styles.row, { gap: spacing.xs }]}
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
      style={[styles.row, { gap: spacing.xs, flexWrap: 'wrap' }, style]}
    >
      {items}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  tab: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
