import type { ReactElement, ReactNode } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme';

import { Button } from './button';

export interface EmptyStateProps {
  readonly title: string;
  readonly description?: string;
  readonly icon?: ReactNode;
  readonly primaryAction?: {
    readonly label: string;
    readonly onPress: () => void;
  };
  readonly secondaryAction?: {
    readonly label: string;
    readonly onPress: () => void;
  };
  readonly testID?: string;
  readonly style?: StyleProp<ViewStyle>;
}

export function EmptyState({
  title,
  description,
  icon,
  primaryAction,
  secondaryAction,
  testID,
  style,
}: EmptyStateProps): ReactElement {
  const { colors, radii, spacing, typography, highContrast } = useTheme();

  return (
    <View
      testID={testID}
      style={[
        styles.container,
        {
          backgroundColor: colors.surfaceRaised,
          borderColor: colors.border,
          borderWidth: highContrast ? 2 : 1,
          borderRadius: radii.lg,
          padding: spacing.xl,
          gap: spacing.sm,
        },
        style,
      ]}
    >
      {icon !== undefined ? <View>{icon}</View> : null}
      <Text
        accessibilityRole="header"
        style={{
          color: colors.text,
          fontSize: typography.subtitle.fontSize,
          lineHeight: typography.subtitle.lineHeight,
          fontWeight: typography.subtitle.fontWeight,
          textAlign: 'center',
        }}
      >
        {title}
      </Text>
      {description !== undefined ? (
        <Text
          style={{
            color: colors.muted,
            fontSize: typography.body.fontSize,
            lineHeight: typography.body.lineHeight,
            textAlign: 'center',
          }}
        >
          {description}
        </Text>
      ) : null}
      {primaryAction !== undefined || secondaryAction !== undefined ? (
        <View style={[styles.actions, { gap: spacing.sm, marginTop: spacing.xs }]}>
          {primaryAction !== undefined ? (
            <Button
              label={primaryAction.label}
              onPress={primaryAction.onPress}
              variant="primary"
            />
          ) : null}
          {secondaryAction !== undefined ? (
            <Button
              label={secondaryAction.label}
              onPress={secondaryAction.onPress}
              variant="outline"
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
  },
});
