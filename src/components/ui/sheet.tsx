import type { ReactElement, ReactNode } from 'react';
import {
  Modal,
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
  const { colors, radii, spacing, textScaleMultiplier, reduceMotion, highContrast } = useTheme();
  const insets = useSafeAreaInsets();
  const titleFontSize = Math.round(24 * Math.min(textScaleMultiplier, 1.2));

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
        <View
          accessibilityViewIsModal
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
                  fontSize: titleFontSize,
                  lineHeight: Math.round(titleFontSize * 1.12),
                },
              ]}
              numberOfLines={2}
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
            contentContainerStyle={styles.bodyContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {children}
          </ScrollView>
          {footer !== undefined ? <View style={styles.footer}>{footer}</View> : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    maxHeight: '88%',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
  },
  handle: {
    width: 35,
    height: 4,
    alignSelf: 'center',
    marginBottom: 9,
  },
  header: {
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
  bodyContent: {
    paddingHorizontal: 20,
    paddingBottom: 14,
    gap: 11,
  },
  footer: {
    paddingHorizontal: 20,
    paddingTop: 10,
  },
});
