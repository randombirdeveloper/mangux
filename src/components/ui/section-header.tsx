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

export interface SectionHeaderProps {
  readonly title: string;
  readonly iconName?: IoniconName;
  readonly iconColor?: string;
  readonly actionLabel?: string;
  readonly onAction?: () => void;
  readonly actionIconName?: IoniconName;
  readonly meta?: string;
  readonly rightSlot?: ReactNode;
  readonly testID?: string;
  readonly style?: StyleProp<ViewStyle>;
}

export function SectionHeader({
  title,
  iconName,
  iconColor,
  actionLabel,
  onAction,
  actionIconName,
  meta,
  rightSlot,
  testID,
  style,
}: SectionHeaderProps): ReactElement {
  const { colors, typography } = useTheme();

  return (
    <View testID={testID} style={[styles.container, style]}>
      <View style={styles.titleRow}>
        {iconName !== undefined ? (
          <Ionicons
            name={iconName}
            size={20}
            color={iconColor ?? colors.accentText}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          />
        ) : null}
        <Text
          accessibilityRole="header"
          style={[
            styles.title,
            {
              color: colors.text,
              fontSize: typography.sectionTitle.fontSize,
              lineHeight: typography.sectionTitle.lineHeight,
              fontWeight: typography.sectionTitle.fontWeight,
            },
          ]}
        >
          {title}
        </Text>
      </View>
      {rightSlot !== undefined ? (
        <View style={styles.right}>{rightSlot}</View>
      ) : actionLabel !== undefined && onAction !== undefined ? (
        <Pressable
          onPress={onAction}
          accessibilityRole="button"
          accessibilityLabel={actionLabel}
          style={(state) => {
            const hovered = isPressableHovered(state);
            return [
              styles.actionLink,
              {
                opacity: state.pressed ? 0.72 : hovered ? 0.85 : 1,
              },
            ];
          }}
        >
          <Text
            style={{
              color: colors.accentText,
              fontSize: typography.micro.fontSize,
              lineHeight: typography.micro.lineHeight,
              fontWeight: '700',
              flexShrink: 1,
            }}
          >
            {actionLabel}
          </Text>
          {actionIconName !== undefined ? (
            <Ionicons name={actionIconName} size={16} color={colors.accentText} />
          ) : null}
        </Pressable>
      ) : meta !== undefined ? (
        <Text
          style={{
            color: colors.muted,
            fontSize: typography.micro.fontSize,
            lineHeight: typography.micro.lineHeight,
          }}
          numberOfLines={1}
        >
          {meta}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  titleRow: {
    flex: 1,
    minWidth: '50%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    flexShrink: 1,
    minWidth: 0,
    letterSpacing: -0.5,
  },
  right: {
    flexShrink: 0,
  },
  actionLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 44,
    minWidth: 44,
    maxWidth: '100%',
    flexShrink: 0,
  },
});
