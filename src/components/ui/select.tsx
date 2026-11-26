import { useState, type ReactElement } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useTranslation } from 'react-i18next';

import { useTheme } from '@/theme';

import { Sheet } from './sheet';

export interface SelectOption<T extends string> {
  readonly value: T;
  readonly label: string;
  readonly description?: string;
}

export interface SelectProps<T extends string> {
  readonly label: string;
  readonly value: T;
  readonly options: readonly SelectOption<T>[];
  readonly onChange: (value: T) => void;
  readonly placeholder?: string;
  readonly disabled?: boolean;
  readonly testID?: string;
  readonly style?: StyleProp<ViewStyle>;
}

const MIN_TOUCH_TARGET = 44;

export function Select<T extends string>({
  label,
  value,
  options,
  onChange,
  placeholder,
  disabled = false,
  testID,
  style,
}: SelectProps<T>): ReactElement {
  const { t } = useTranslation('common');
  const { colors, radii, spacing, typography, highContrast } = useTheme();
  const [open, setOpen] = useState(false);

  const selectedOption = options.find((item) => item.value === value);
  const displayLabel = selectedOption?.label ?? placeholder ?? '';

  return (
    <View style={[styles.wrapper, { gap: spacing.xxs }, style]}>
      <Text
        style={{
          color: colors.text,
          fontSize: typography.bodyStrong.fontSize,
          lineHeight: typography.bodyStrong.lineHeight,
          fontWeight: typography.bodyStrong.fontWeight,
        }}
      >
        {label}
      </Text>
      <Pressable
        onPress={() => setOpen(true)}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${displayLabel}`}
        accessibilityState={{ disabled, expanded: open }}
        testID={testID}
        style={[
          styles.trigger,
          {
            backgroundColor: colors.surfaceRaised,
            borderColor: colors.border,
            borderWidth: highContrast ? 2 : 1,
            borderRadius: radii.md,
            minHeight: MIN_TOUCH_TARGET,
            paddingHorizontal: spacing.sm,
            paddingVertical: spacing.xs,
            opacity: disabled ? 0.5 : 1,
          },
        ]}
      >
        <Text
          style={[
            styles.triggerText,
            {
              color: selectedOption !== undefined ? colors.text : colors.muted,
              fontSize: typography.body.fontSize,
              lineHeight: typography.body.lineHeight,
            },
          ]}
          numberOfLines={1}
        >
          {displayLabel}
        </Text>
        <Text
          style={{
            color: colors.muted,
            fontSize: typography.bodyStrong.fontSize,
          }}
        >
          ▾
        </Text>
      </Pressable>
      <Sheet visible={open} title={label} onClose={() => setOpen(false)}>
        <View style={{ gap: spacing.xs }}>
          {options.map((option) => {
            const selected = option.value === value;
            return (
              <Pressable
                key={option.value}
                onPress={() => {
                  onChange(option.value);
                  setOpen(false);
                }}
                accessibilityRole="radio"
                accessibilityLabel={
                  selected
                    ? t('a11y.selectedOption', { label: option.label })
                    : t('a11y.selectOption', { label: option.label })
                }
                accessibilityState={{ selected }}
                style={[
                  styles.optionRow,
                  {
                    minHeight: MIN_TOUCH_TARGET,
                    paddingHorizontal: spacing.md,
                    paddingVertical: spacing.sm,
                    borderRadius: radii.md,
                    backgroundColor: selected ? colors.accent : colors.surfaceRaised,
                    borderColor: selected ? colors.accent : colors.border,
                    borderWidth: highContrast ? 2 : 1,
                  },
                ]}
              >
                <View style={styles.optionTextBlock}>
                  <Text
                    style={{
                      color: selected ? colors.onAccent : colors.text,
                      fontSize: typography.bodyStrong.fontSize,
                      lineHeight: typography.bodyStrong.lineHeight,
                      fontWeight: typography.bodyStrong.fontWeight,
                    }}
                  >
                    {option.label}
                  </Text>
                  {option.description !== undefined ? (
                    <Text
                      style={{
                        color: selected ? colors.onAccent : colors.muted,
                        fontSize: typography.caption.fontSize,
                        lineHeight: typography.caption.lineHeight,
                      }}
                    >
                      {option.description}
                    </Text>
                  ) : null}
                </View>
                {selected ? (
                  <Text
                    style={{
                      color: colors.onAccent,
                      fontSize: typography.bodyStrong.fontSize,
                      fontWeight: typography.bodyStrong.fontWeight,
                    }}
                  >
                    ✓
                  </Text>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    width: '100%',
  },
  trigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  triggerText: {
    flex: 1,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  optionTextBlock: {
    flex: 1,
    gap: 2,
  },
});
