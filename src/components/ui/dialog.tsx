import type { ReactElement, ReactNode } from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useTranslation } from 'react-i18next';

import { useTheme } from '@/theme';

import { Button } from './button';

export interface DialogProps {
  readonly visible: boolean;
  readonly title: string;
  readonly description?: string;
  readonly onClose: () => void;
  readonly children?: ReactNode;
  readonly primaryAction?: {
    readonly label: string;
    readonly onPress: () => void;
    readonly destructive?: boolean;
    readonly loading?: boolean;
    readonly disabled?: boolean;
  };
  readonly secondaryAction?: {
    readonly label: string;
    readonly onPress: () => void;
  };
  readonly testID?: string;
}

export function Dialog({
  visible,
  title,
  description,
  onClose,
  children,
  primaryAction,
  secondaryAction,
  testID,
}: DialogProps): ReactElement {
  const { t } = useTranslation('common');
  const { colors, radii, spacing, typography, reduceMotion, highContrast } = useTheme();

  return (
    <Modal
      visible={visible}
      transparent
      animationType={reduceMotion ? 'none' : 'fade'}
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <View style={[styles.backdrop, { backgroundColor: colors.scrim }]}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={t('a11y.closeModal')}
        />
        <View
          accessibilityViewIsModal
          testID={testID}
          style={[
            styles.card,
            {
              backgroundColor: colors.surfaceRaised,
              borderColor: colors.borderSubtle,
              borderWidth: highContrast ? 2 : 1,
              borderRadius: radii.lg,
              padding: spacing.lg,
              gap: spacing.md,
            },
          ]}
        >
          <View style={{ gap: spacing.xs }}>
            <Text
              accessibilityRole="header"
              style={{
                color: colors.text,
                fontSize: typography.subtitle.fontSize,
                lineHeight: typography.subtitle.lineHeight,
                fontWeight: typography.subtitle.fontWeight,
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
                }}
              >
                {description}
              </Text>
            ) : null}
          </View>
          {children !== undefined ? <View>{children}</View> : null}
          {primaryAction !== undefined || secondaryAction !== undefined ? (
            <View style={[styles.actions, { gap: spacing.sm }]}>
              {secondaryAction !== undefined ? (
                <Button
                  label={secondaryAction.label}
                  onPress={secondaryAction.onPress}
                  variant="outline"
                />
              ) : null}
              {primaryAction !== undefined ? (
                <Button
                  label={primaryAction.label}
                  onPress={primaryAction.onPress}
                  variant={primaryAction.destructive ? 'danger' : 'primary'}
                  loading={primaryAction.loading ?? false}
                  disabled={primaryAction.disabled ?? false}
                />
              ) : null}
            </View>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 440,
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    flexWrap: 'wrap',
  },
});
