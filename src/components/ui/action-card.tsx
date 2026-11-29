import Ionicons from '@expo/vector-icons/Ionicons';
import type { ReactElement, ReactNode } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { isPressableHovered, useTheme } from '@/theme';

import type { IoniconName } from './brand-mark';

export interface SymbolBlockProps {
  readonly iconName: IoniconName;
  readonly size?: 'sm' | 'md' | 'lg';
  readonly tone?: 'accent' | 'neutral';
  readonly color?: string;
  readonly style?: StyleProp<ViewStyle>;
}

export interface ActionCardProps {
  readonly iconName: IoniconName;
  readonly title: string;
  readonly description?: string;
  readonly onPress?: () => void;
  readonly tone?: 'accent' | 'neutral';
  readonly rightSlot?: ReactNode;
  readonly disabled?: boolean;
  readonly accessibilityLabel?: string;
  readonly testID?: string;
  readonly style?: StyleProp<ViewStyle>;
}

export function SymbolBlock({
  iconName,
  size = 'md',
  tone = 'accent',
  color,
  style,
}: SymbolBlockProps): ReactElement {
  const { colors } = useTheme();

  const dimensions = size === 'lg' ? 60 : size === 'sm' ? 30 : 36;
  const borderRadius = size === 'lg' ? 16 : size === 'sm' ? 9 : 10;
  const iconSize = size === 'lg' ? 30 : size === 'sm' ? 17 : 20;

  const backgroundColor = tone === 'neutral' ? colors.surfaceOverlay : colors.accentSoft;
  const resolvedColor =
    color ?? (tone === 'neutral' ? colors.text : colors.accentText);

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.symbolBlock,
        {
          width: dimensions,
          height: dimensions,
          borderRadius,
          backgroundColor,
        },
        style,
      ]}
    >
      <Ionicons name={iconName} size={iconSize} color={resolvedColor} />
    </View>
  );
}

export function ActionCard({
  iconName,
  title,
  description,
  onPress,
  tone = 'accent',
  rightSlot,
  disabled = false,
  accessibilityLabel,
  testID,
  style,
}: ActionCardProps): ReactElement {
  const { colors, typography, highContrast, reduceMotion } = useTheme();

  const innerContent = (
    <>
      <SymbolBlock iconName={iconName} tone={tone} size="md" />
      <View style={styles.textBlock}>
        <Text
          style={{
            color: colors.text,
            fontSize: typography.caption.fontSize + 1,
            lineHeight: typography.caption.lineHeight,
            fontWeight: '700',
          }}
          numberOfLines={2}
        >
          {title}
        </Text>
        {description !== undefined && description.length > 0 ? (
          <Text
            style={{
              color: colors.muted,
              fontSize: typography.micro.fontSize,
              lineHeight: typography.micro.lineHeight,
            }}
            numberOfLines={2}
          >
            {description}
          </Text>
        ) : null}
      </View>
      {rightSlot !== undefined ? (
        <View>{rightSlot}</View>
      ) : onPress !== undefined ? (
        <Ionicons name="chevron-forward" size={18} color={colors.muted} />
      ) : null}
    </>
  );

  if (onPress === undefined) {
    return (
      <View
        testID={testID}
        style={[
          styles.card,
          {
            backgroundColor: colors.surfaceRaised,
            borderColor: highContrast ? colors.border : colors.borderSubtle,
            borderWidth: highContrast ? 2 : 1,
          },
          style,
        ]}
      >
        {innerContent}
      </View>
    );
  }

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={
        accessibilityLabel ?? (description !== undefined ? `${title}. ${description}` : title)
      }
      accessibilityState={{ disabled }}
      testID={testID}
      style={(state) => {
        const hovered = !disabled && isPressableHovered(state);
        return [
          styles.card,
          {
            backgroundColor: hovered ? colors.surfaceOverlay : colors.surfaceRaised,
            borderColor: hovered
              ? colors.borderHover
              : highContrast
                ? colors.border
                : colors.borderSubtle,
            borderWidth: highContrast ? 2 : 1,
            opacity: disabled ? 0.5 : state.pressed ? 0.86 : 1,
            transform: reduceMotion ? undefined : [{ scale: state.pressed ? 0.985 : 1 }],
          },
          style,
        ];
      }}
    >
      {innerContent}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  symbolBlock: {
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 11,
    borderRadius: 13,
    minHeight: 50,
  },
  textBlock: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
});
