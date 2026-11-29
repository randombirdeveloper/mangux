import Ionicons from '@expo/vector-icons/Ionicons';
import type { ReactElement } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useTheme } from '@/theme';

import type { IoniconName } from './brand-mark';
import { Button } from './button';

export type ErrorBannerTone = 'danger' | 'warning' | 'info';

export interface ErrorBannerProps {
  readonly message: string;
  readonly title?: string;
  readonly tone?: ErrorBannerTone;
  readonly iconName?: IoniconName;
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
  iconName,
  retryLabel,
  onRetry,
  onDismiss,
  testID,
  style,
}: ErrorBannerProps): ReactElement {
  const { t } = useTranslation('common');
  const { colors, spacing, typography, highContrast } = useTheme();

  const backgroundColor =
    tone === 'warning'
      ? colors.warningSoft
      : tone === 'info'
        ? colors.bannerBg
        : colors.dangerSoft;

  const borderColor =
    tone === 'warning'
      ? highContrast
        ? colors.warning
        : colors.bannerBorder
      : tone === 'info'
        ? highContrast
          ? colors.focus
          : colors.bannerBorder
        : highContrast
          ? colors.danger
          : colors.dangerSoftBorder;

  const accentColor =
    tone === 'warning'
      ? colors.warning
      : tone === 'info'
        ? colors.accentText
        : colors.danger;

  const resolvedIcon: IoniconName =
    iconName ??
    (tone === 'warning'
      ? 'warning-outline'
      : tone === 'info'
        ? 'information-circle-outline'
        : 'alert-circle-outline');

  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      testID={testID}
      style={[
        styles.container,
        {
          backgroundColor,
          borderColor,
          borderWidth: highContrast ? 2 : 1,
        },
        style,
      ]}
    >
      <View style={styles.mainRow}>
        <Ionicons name={resolvedIcon} size={19} color={accentColor} />
        <View style={styles.textBlock}>
          {title !== undefined ? (
            <Text
              style={{
                color: accentColor,
                fontSize: typography.caption.fontSize,
                lineHeight: typography.caption.lineHeight,
                fontWeight: '700',
              }}
            >
              {title}
            </Text>
          ) : null}
          <Text
            style={{
              color: colors.text,
              fontSize: typography.micro.fontSize,
              lineHeight: typography.micro.lineHeight,
            }}
          >
            {message}
          </Text>
        </View>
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
    borderRadius: 13,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
  mainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  textBlock: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
  },
});
