import type { ReactElement } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useTheme } from '@/theme';

export interface SwitchProps {
  readonly label: string;
  readonly description?: string;
  readonly value: boolean;
  readonly onValueChange: (next: boolean) => void;
  readonly disabled?: boolean;
  readonly testID?: string;
  readonly style?: StyleProp<ViewStyle>;
}

const MIN_TOUCH_TARGET = 44;
const TRACK_WIDTH = 52;
const TRACK_HEIGHT = 30;
const THUMB_SIZE = 24;

export function Switch({
  label,
  description,
  value,
  onValueChange,
  disabled = false,
  testID,
  style,
}: SwitchProps): ReactElement {
  const { t } = useTranslation('common');
  const { colors, radii, spacing, typography, highContrast } = useTheme();

  return (
    <Pressable
      onPress={() => onValueChange(!value)}
      disabled={disabled}
      accessibilityRole="switch"
      accessibilityLabel={t('a11y.toggleSwitch', { label })}
      accessibilityState={{ checked: value, disabled }}
      testID={testID}
      style={[
        styles.row,
        {
          minHeight: MIN_TOUCH_TARGET,
          gap: spacing.md,
          opacity: disabled ? 0.5 : 1,
        },
        style,
      ]}
    >
      <View style={styles.textBlock}>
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
        {description !== undefined ? (
          <Text
            style={{
              color: colors.muted,
              fontSize: typography.caption.fontSize,
              lineHeight: typography.caption.lineHeight,
            }}
          >
            {description}
          </Text>
        ) : null}
      </View>
      <View
        style={[
          styles.track,
          {
            width: TRACK_WIDTH,
            height: TRACK_HEIGHT,
            borderRadius: radii.pill,
            backgroundColor: value ? colors.accent : colors.surfaceRaised,
            borderColor: value ? colors.accent : colors.border,
            borderWidth: highContrast ? 2 : 1.5,
            justifyContent: 'center',
            paddingHorizontal: 2,
            alignItems: value ? 'flex-end' : 'flex-start',
          },
        ]}
      >
        <View
          style={{
            width: THUMB_SIZE,
            height: THUMB_SIZE,
            borderRadius: radii.pill,
            backgroundColor: value ? colors.onAccent : colors.text,
          }}
        />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  textBlock: {
    flex: 1,
    gap: 2,
  },
  track: {
    flexShrink: 0,
  },
});
