import Ionicons from '@expo/vector-icons/Ionicons';
import type { ReactElement } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme';

import type { IoniconName } from './brand-mark';

export type BadgeTone =
  | 'neutral'
  | 'accent'
  | 'softAccent'
  | 'success'
  | 'warning'
  | 'danger'
  | 'overlay';

export interface BadgeProps {
  readonly label: string;
  readonly tone?: BadgeTone;
  readonly iconName?: IoniconName;
  readonly accessibilityLabel?: string;
  readonly testID?: string;
  readonly style?: StyleProp<ViewStyle>;
}

export function Badge({
  label,
  tone = 'neutral',
  iconName,
  accessibilityLabel,
  testID,
  style,
}: BadgeProps): ReactElement {
  const { colors, textScaleMultiplier, highContrast } = useTheme();

  const backgroundColor =
    tone === 'accent'
      ? colors.accent
      : tone === 'softAccent'
        ? colors.accentSoft
        : tone === 'success'
          ? colors.successSoft
          : tone === 'warning'
            ? colors.warningSoft
            : tone === 'danger'
              ? colors.dangerSoft
              : tone === 'overlay'
                ? colors.pillOverlayBg
                : colors.surfaceRaised;

  const textColor =
    tone === 'accent'
      ? colors.onAccent
      : tone === 'softAccent'
        ? colors.accentText
        : tone === 'success'
          ? colors.success
          : tone === 'warning'
            ? colors.warning
            : tone === 'danger'
              ? colors.danger
              : tone === 'overlay'
                ? colors.onScrim
                : colors.text;

  const borderColor =
    tone === 'accent'
      ? colors.accent
      : tone === 'softAccent'
        ? highContrast
          ? colors.focus
          : colors.accentSoftBorder
        : tone === 'success'
          ? highContrast
            ? colors.success
            : colors.successSoftBorder
          : tone === 'warning'
            ? highContrast
              ? colors.warning
              : colors.borderSubtle
            : tone === 'danger'
              ? highContrast
                ? colors.danger
                : colors.dangerSoftBorder
              : tone === 'overlay'
                ? highContrast
                  ? colors.onScrim
                  : 'transparent'
                : highContrast
                  ? colors.border
                  : colors.borderSubtle;

  const fontSize = Math.round(11 * Math.min(textScaleMultiplier, 1.25));

  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={accessibilityLabel ?? label}
      testID={testID}
      style={[
        styles.container,
        {
          backgroundColor,
          borderColor,
          borderWidth: tone === 'overlay' && !highContrast ? 0 : highContrast ? 1.5 : 1,
        },
        style,
      ]}
    >
      {iconName !== undefined ? (
        <Ionicons name={iconName} size={12} color={textColor} />
      ) : null}
      <Text
        style={{
          color: textColor,
          fontSize,
          lineHeight: Math.round(fontSize * 1.25),
          fontWeight: '700',
        }}
        numberOfLines={1}
      >
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderRadius: 7,
    paddingHorizontal: 7,
    paddingVertical: 4,
  },
});
