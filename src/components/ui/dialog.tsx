import type { ReactElement, ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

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
  const insets = useSafeAreaInsets();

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
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          pointerEvents="box-none"
          style={[
            styles.keyboardArea,
            {
              paddingTop: Math.max(insets.top, spacing.lg),
              paddingBottom: Math.max(insets.bottom, spacing.lg),
              paddingLeft: Math.max(insets.left, spacing.lg),
              paddingRight: Math.max(insets.right, spacing.lg),
            },
          ]}
        >
          <View
            accessibilityViewIsModal
            onAccessibilityEscape={onClose}
            testID={testID}
            style={[
              styles.card,
              {
                backgroundColor: colors.surfaceRaised,
                borderColor: highContrast ? colors.border : colors.borderSubtle,
                borderWidth: highContrast ? 2 : 1,
                borderRadius: radii.lg,
                padding: spacing.lg,
                gap: spacing.md,
              },
            ]}
          >
            <ScrollView
              style={styles.body}
              contentContainerStyle={{ gap: spacing.md }}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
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
            </ScrollView>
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
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
  },
  keyboardArea: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    width: '100%',
    maxWidth: 440,
    maxHeight: '100%',
    flexShrink: 1,
  },
  body: {
    flexShrink: 1,
  },
  actions: {
    flexShrink: 0,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    flexWrap: 'wrap',
  },
});
