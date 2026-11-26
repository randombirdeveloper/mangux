import type { ReactElement } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useTheme } from '@/theme';

import { Button } from './button';

export type ErrorBannerTone = 'danger' | 'warning' | 'info';

export interface ErrorBannerProps {
  readonly message: string;
  readonly title?: string;
  readonly tone?: ErrorBannerTone;
  readonly retryLabel?: string;
  readonly onRetry?: () => void;
  readonly onDismiss?: () => void;
  readonly testID?: string;
  readonly style?: StyleProp<ViewStyle>;
}

export function ErrorBanner({
  message,
  title,
  tone = 'danger',
  retryLabel,
  onRetry,
  onDismiss,
  testID,
  style,
}: ErrorBannerProps): ReactElement {
  const { t } = useTranslation('common');
  const { colors, radii, spacing, typography, highContrast } = useTheme();

  const accentColor =
    tone === 'warning'
      ? colors.warning
      : tone === 'info'
        ? colors.accentText
        : colors.danger;

  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      testID={testID}
      style={[
        styles.container,
        {
          backgroundColor: colors.surfaceRaised,
          borderColor: accentColor,
          borderWidth: highContrast ? 2 : 1.5,
          borderRadius: radii.md,
          padding: spacing.md,
          gap: spacing.sm,
        },
        style,
      ]}
    >
      <View style={{ gap: spacing.xxs }}>
        {title !== undefined ? (
          <Text
            style={{
              color: accentColor,
              fontSize: typography.bodyStrong.fontSize,
              lineHeight: typography.bodyStrong.lineHeight,
              fontWeight: typography.bodyStrong.fontWeight,
            }}
          >
            {title}
          </Text>
        ) : null}
        <Text
          style={{
            color: colors.text,
            fontSize: typography.body.fontSize,
            lineHeight: typography.body.lineHeight,
          }}
        >
          {message}
        </Text>
      </View>
      {onRetry !== undefined || onDismiss !== undefined ? (
        <View style={[styles.actions, { gap: spacing.xs }]}>
          {onRetry !== undefined ? (
            <Button
              label={retryLabel ?? t('actions.retry')}
              onPress={onRetry}
              variant="outline"
              size="sm"
            />
          ) : null}
          {onDismiss !== undefined ? (
            <Button
              label={t('actions.close')}
              onPress={onDismiss}
              variant="ghost"
              size="sm"
              accessibilityLabel={t('a11y.dismissBanner')}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
  },
});
