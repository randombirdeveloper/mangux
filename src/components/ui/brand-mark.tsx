import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps, ReactElement } from 'react';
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

export type IoniconName = ComponentProps<typeof Ionicons>['name'];

export interface BrandMarkProps {
  readonly size?: 'sm' | 'lg';
  readonly iconName?: IoniconName;
  readonly style?: StyleProp<ViewStyle>;
  readonly testID?: string;
}

export interface BrandWordmarkProps {
  readonly size?: 'sm' | 'lg';
  readonly iconName?: IoniconName;
  readonly onPress?: () => void;
  readonly accessibilityLabel?: string;
  readonly style?: StyleProp<ViewStyle>;
  readonly testID?: string;
}

export function BrandMark({
  size = 'sm',
  iconName = 'disc-outline',
  style,
  testID,
}: BrandMarkProps): ReactElement {
  const { colors, textScaleMultiplier } = useTheme();
  const isLarge = size === 'lg';
  const boxSize = Math.round((isLarge ? 55 : 30) * Math.min(textScaleMultiplier, 1.15));
  const borderRadius = isLarge ? 17 : 10;
  const iconSize = Math.round((isLarge ? 34 : 20) * Math.min(textScaleMultiplier, 1.15));

  return (
    <View
      testID={testID}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.mark,
        {
          width: boxSize,
          height: boxSize,
          borderRadius,
          backgroundColor: colors.accent,
        },
        style,
      ]}
    >
      <View style={styles.markGlyph}>
        <Ionicons name={iconName} size={iconSize} color={colors.onAccent} />
      </View>
    </View>
  );
}

export function BrandWordmark({
  size = 'sm',
  iconName = 'disc-outline',
  onPress,
  accessibilityLabel,
  style,
  testID,
}: BrandWordmarkProps): ReactElement {
  const { t } = useTranslation('common');
  const { colors, textScaleMultiplier, reduceMotion } = useTheme();
  const isLarge = size === 'lg';
  const fontSize = Math.round((isLarge ? 30 : 26) * Math.min(textScaleMultiplier, 1.2));

  const content = (
    <View style={[styles.wordmarkRow, style]}>
      <BrandMark size={size} iconName={iconName} />
      <Text
        style={[
          styles.wordmarkText,
          {
            color: colors.text,
            fontSize,
            lineHeight: Math.round(fontSize * 1.08),
          },
        ]}
        numberOfLines={1}
      >
        {t('appName')}
      </Text>
    </View>
  );

  if (onPress !== undefined) {
    return (
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? t('appName')}
        testID={testID}
        style={(state) => {
          const hovered = isPressableHovered(state);
          return [
            styles.wordmarkPressable,
            {
              opacity: state.pressed ? 0.84 : hovered ? 0.92 : 1,
              transform: reduceMotion ? undefined : [{ scale: state.pressed ? 0.98 : 1 }],
            },
          ];
        }}
      >
        {content}
      </Pressable>
    );
  }

  return (
    <View
      accessible
      accessibilityRole="header"
      accessibilityLabel={accessibilityLabel ?? t('appName')}
      testID={testID}
    >
      {content}
    </View>
  );
}

const styles = StyleSheet.create({
  mark: {
    alignItems: 'center',
    justifyContent: 'center',
    transform: [{ rotate: '-9deg' }],
  },
  markGlyph: {
    transform: [{ rotate: '9deg' }],
  },
  wordmarkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  wordmarkPressable: {
    alignSelf: 'flex-start',
  },
  wordmarkText: {
    fontWeight: '700',
    letterSpacing: -1.1,
  },
});
