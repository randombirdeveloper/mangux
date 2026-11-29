import type { ReactElement } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useTheme } from '@/theme';

export interface SwitchProps {
  readonly label: string;
  readonly description?: string;
  readonly value: boolean;
  readonly onValueChange: (next: boolean) => void;
  readonly compact?: boolean;
  readonly disabled?: boolean;
  readonly testID?: string;
  readonly style?: StyleProp<ViewStyle>;
}

const MIN_TOUCH_TARGET = 44;
const TRACK_WIDTH = 38;
const TRACK_HEIGHT = 22;
const THUMB_SIZE = 16;

export function Switch({
  label,
  description,
  value,
  onValueChange,
  compact = false,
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
          minWidth: MIN_TOUCH_TARGET,
          gap: compact ? spacing.xs : spacing.md,
          opacity: disabled ? 0.5 : 1,
        },
        style,
      ]}
    >
      {!compact ? (
        <View style={styles.textBlock}>
          <Text
            style={{
              color: colors.text,
              fontSize: typography.caption.fontSize + 1,
              lineHeight: typography.caption.lineHeight,
              fontWeight: '600',
            }}
          >
            {label}
          </Text>
          {description !== undefined ? (
            <Text
              style={{
                color: colors.muted,
                fontSize: typography.micro.fontSize,
                lineHeight: typography.micro.lineHeight,
              }}
            >
              {description}
            </Text>
          ) : null}
        </View>
      ) : null}
      <View
        style={[
          styles.track,
          {
            width: TRACK_WIDTH,
            height: TRACK_HEIGHT,
            borderRadius: radii.pill,
            backgroundColor: value ? colors.accent : colors.switchTrackOff,
            borderColor: highContrast ? (value ? colors.focus : colors.border) : 'transparent',
            borderWidth: highContrast ? 1.5 : 0,
            justifyContent: 'center',
            paddingHorizontal: 3,
            alignItems: value ? 'flex-end' : 'flex-start',
          },
        ]}
      >
        <View
          style={{
            width: THUMB_SIZE,
            height: THUMB_SIZE,
            borderRadius: radii.pill,
            backgroundColor: value ? colors.onAccent : colors.switchThumb,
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
