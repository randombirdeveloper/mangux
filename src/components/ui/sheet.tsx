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

import { IconButton } from './icon-button';

export interface SheetProps {
  readonly visible: boolean;
  readonly title: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
  readonly footer?: ReactNode;
  readonly testID?: string;
}

export function Sheet({
  visible,
  title,
  onClose,
  children,
  footer,
  testID,
}: SheetProps): ReactElement {
  const { t } = useTranslation('common');
  const { colors, radii, spacing, typography, reduceMotion, highContrast } = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <Modal
      visible={visible}
      transparent
      animationType={reduceMotion ? 'none' : 'slide'}
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <View style={[styles.backdrop, { backgroundColor: colors.scrim }]}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={t('a11y.closeSheet')}
        />
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          pointerEvents="box-none"
          style={[
            styles.keyboardArea,
            {
              paddingTop: Math.max(insets.top, spacing.md),
              paddingLeft: insets.left,
              paddingRight: insets.right,
            },
          ]}
        >
          <View
            accessibilityViewIsModal
            onAccessibilityEscape={onClose}
            testID={testID}
            style={[
              styles.sheet,
              {
                backgroundColor: colors.sheetBackground,
                borderColor: highContrast ? colors.border : colors.sheetBorder,
                borderTopWidth: highContrast ? 2 : 1,
                borderLeftWidth: highContrast ? 2 : 1,
                borderRightWidth: highContrast ? 2 : 1,
                paddingTop: spacing.xs,
                paddingBottom: Math.max(insets.bottom, spacing.md),
                borderTopLeftRadius: radii.xl,
                borderTopRightRadius: radii.xl,
              },
            ]}
          >
            <View
              style={[
                styles.handle,
                {
                  backgroundColor: colors.borderSubtle,
                  borderRadius: radii.pill,
                },
              ]}
            />
            <View style={styles.header}>
              <Text
                accessibilityRole="header"
                style={[
                  styles.title,
                  {
                    color: colors.text,
                    fontSize: typography.title.fontSize,
                    lineHeight: typography.title.lineHeight,
                  },
                ]}
              >
                {title}
              </Text>
              <IconButton
                iconName="close"
                variant="flat"
                size="sm"
                onPress={onClose}
                accessibilityLabel={t('a11y.closeSheet')}
              />
            </View>
            <ScrollView
              style={styles.body}
              contentContainerStyle={styles.bodyContent}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
            >
              {children}
            </ScrollView>
            {footer !== undefined ? <View style={styles.footer}>{footer}</View> : null}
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
    justifyContent: 'flex-end',
  },
  sheet: {
    width: '100%',
    maxWidth: 640,
    maxHeight: '100%',
    alignSelf: 'center',
    flexShrink: 1,
  },
  handle: {
    width: 35,
    height: 4,
    alignSelf: 'center',
    marginBottom: 9,
  },
  header: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingBottom: 10,
    gap: 8,
  },
  title: {
    flex: 1,
    fontWeight: '700',
    letterSpacing: -0.7,
  },
  body: {
    flexShrink: 1,
  },
  bodyContent: {
    paddingHorizontal: 20,
    paddingBottom: 14,
    gap: 11,
  },
  footer: {
    flexShrink: 0,
    paddingHorizontal: 20,
    paddingTop: 10,
  },
});
