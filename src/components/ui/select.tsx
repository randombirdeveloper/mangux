import Ionicons from '@expo/vector-icons/Ionicons';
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

import { isPressableHovered, useTheme } from '@/theme';

import type { IoniconName } from './brand-mark';
import { Sheet } from './sheet';

export interface SelectOption<T extends string> {
  readonly value: T;
  readonly label: string;
  readonly description?: string;
}

export type SelectVariant = 'field' | 'row';

export interface SelectProps<T extends string> {
  readonly label: string;
  readonly value: T;
  readonly options: readonly SelectOption<T>[];
  readonly onChange: (value: T) => void;
  readonly placeholder?: string;
  readonly variant?: SelectVariant;
  readonly iconName?: IoniconName;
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
  variant = 'field',
  iconName,
  disabled = false,
  testID,
  style,
}: SelectProps<T>): ReactElement {
  const { t } = useTranslation('common');
  const { colors, spacing, typography, highContrast } = useTheme();
  const [open, setOpen] = useState(false);

  const selectedOption = options.find((item) => item.value === value);
  const displayLabel = selectedOption?.label ?? placeholder ?? '';

  const sheetElement = (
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
              style={(state) => {
                const hovered = isPressableHovered(state);
                return [
                  styles.optionRow,
                  {
                    minHeight: MIN_TOUCH_TARGET,
                    paddingHorizontal: spacing.md,
                    paddingVertical: spacing.sm,
                    borderRadius: 12,
                    backgroundColor: selected
                      ? colors.accentSoft
                      : hovered
                        ? colors.surfaceHover
                        : colors.surfaceRaised,
                    borderColor: selected
                      ? highContrast
                        ? colors.focus
                        : colors.accentSoftBorder
                      : hovered
                        ? colors.borderHover
                        : colors.borderSubtle,
                    borderWidth: highContrast ? 2 : 1,
                  },
                ];
              }}
            >
              <View style={styles.optionTextBlock}>
                <Text
                  style={{
                    color: selected ? colors.accentText : colors.text,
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
                      color: colors.muted,
                      fontSize: typography.micro.fontSize,
                      lineHeight: typography.micro.lineHeight,
                    }}
                  >
                    {option.description}
                  </Text>
                ) : null}
              </View>
              {selected ? (
                <Ionicons name="checkmark" size={19} color={colors.accentText} />
              ) : null}
            </Pressable>
          );
        })}
      </View>
    </Sheet>
  );

  if (variant === 'row') {
    return (
      <View style={style}>
        <Pressable
          onPress={() => setOpen(true)}
          disabled={disabled}
          accessibilityRole="button"
          accessibilityLabel={`${label}: ${displayLabel}`}
          accessibilityState={{ disabled, expanded: open }}
          testID={testID}
          style={(state) => {
            const hovered = !disabled && isPressableHovered(state);
            return [
              styles.inlineRow,
              {
                opacity: disabled ? 0.5 : state.pressed ? 0.8 : hovered ? 0.9 : 1,
              },
            ];
          }}
        >
          {iconName !== undefined ? (
            <Ionicons name={iconName} size={18} color={colors.accentText} />
          ) : null}
          <Text
            style={[
              styles.inlineLabel,
              {
                color: colors.text,
                fontSize: typography.caption.fontSize,
                lineHeight: typography.caption.lineHeight,
              },
            ]}
            numberOfLines={1}
          >
            {label}
          </Text>
          <View style={styles.inlineValueGroup}>
            <Text
              style={{
                color: colors.muted,
                fontSize: typography.micro.fontSize,
                lineHeight: typography.micro.lineHeight,
              }}
              numberOfLines={1}
            >
              {displayLabel}
            </Text>
            <Ionicons name="chevron-down" size={16} color={colors.muted} />
          </View>
        </Pressable>
        {sheetElement}
      </View>
    );
  }

  return (
    <View style={[styles.wrapper, { gap: 6 }, style]}>
      <Text
        style={{
          color: colors.text,
          fontSize: typography.label.fontSize,
          lineHeight: typography.label.lineHeight,
          fontWeight: '700',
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
        style={(state) => {
          const hovered = !disabled && isPressableHovered(state);
          return [
            styles.trigger,
            {
              backgroundColor: hovered ? colors.surfaceOverlay : colors.surfaceRaised,
              borderColor: hovered
                ? colors.borderHover
                : highContrast
                  ? colors.border
                  : colors.borderSubtle,
              borderWidth: highContrast ? 2 : 1,
              borderRadius: 12,
              minHeight: 47,
              paddingHorizontal: 12,
              opacity: disabled ? 0.5 : state.pressed ? 0.88 : 1,
            },
          ];
        }}
      >
        {iconName !== undefined ? (
          <Ionicons name={iconName} size={18} color={colors.muted} />
        ) : null}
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
        <Ionicons name="chevron-down" size={18} color={colors.muted} />
      </Pressable>
      {sheetElement}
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
    gap: 9,
  },
  triggerText: {
    flex: 1,
  },
  inlineRow: {
    minHeight: 45,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
  },
  inlineLabel: {
    flex: 1,
  },
  inlineValueGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginLeft: 'auto',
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
