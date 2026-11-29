import type { ReactElement, ReactNode } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme';

import { SymbolBlock } from './action-card';
import type { IoniconName } from './brand-mark';
import { Button } from './button';

export interface EmptyStateProps {
  readonly title: string;
  readonly description?: string;
  readonly icon?: ReactNode;
  readonly iconName?: IoniconName;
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
  iconName,
  primaryAction,
  secondaryAction,
  testID,
  style,
}: EmptyStateProps): ReactElement {
  const { colors, typography } = useTheme();

  return (
    <View testID={testID} style={[styles.container, style]}>
      {icon !== undefined ? (
        <View>{icon}</View>
      ) : iconName !== undefined ? (
        <SymbolBlock iconName={iconName} size="lg" tone="accent" />
      ) : null}
      <Text
        accessibilityRole="header"
        style={{
          color: colors.text,
          fontSize: typography.sectionTitle.fontSize,
          lineHeight: typography.sectionTitle.lineHeight,
          fontWeight: typography.sectionTitle.fontWeight,
          textAlign: 'center',
        }}
      >
        {title}
      </Text>
      {description !== undefined ? (
        <Text
          style={{
            color: colors.muted,
            fontSize: typography.caption.fontSize,
            lineHeight: typography.caption.lineHeight,
            textAlign: 'center',
          }}
        >
          {description}
        </Text>
      ) : null}
      {primaryAction !== undefined ? (
        <View style={styles.primaryWrap}>
          <Button
            label={primaryAction.label}
            onPress={primaryAction.onPress}
            variant="primary"
          />
        </View>
      ) : null}
      {secondaryAction !== undefined ? (
        <Button
          label={secondaryAction.label}
          onPress={secondaryAction.onPress}
          variant="ghost"
          size="sm"
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    minHeight: 280,
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    padding: 16,
    gap: 10,
  },
  primaryWrap: {
    marginTop: 4,
  },
});
