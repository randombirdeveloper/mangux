import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import type { ReactElement, ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/theme';

export interface HeadBarProps {
  readonly title: string;
  readonly subtitle?: string;
  readonly showBack?: boolean;
  readonly onBack?: () => void;
  readonly showSearchAction?: boolean;
  readonly onSearchPress?: () => void;
  readonly rightSlot?: ReactNode;
  readonly testID?: string;
}

const MIN_TOUCH_TARGET = 44;

export function HeadBar({
  title,
  subtitle,
  showBack = false,
  onBack,
  showSearchAction = false,
  onSearchPress,
  rightSlot,
  testID,
}: HeadBarProps): ReactElement {
  const router = useRouter();
  const { t } = useTranslation('common');
  const { colors, radii, spacing, typography, highContrast } = useTheme();
  const insets = useSafeAreaInsets();

  const handleBack = () => {
    if (onBack !== undefined) {
      onBack();
      return;
    }
    if (router.canGoBack()) {
      router.back();
    }
  };

  const handleSearch = () => {
    if (onSearchPress !== undefined) {
      onSearchPress();
      return;
    }
    router.navigate('/(tabs)/search');
  };

  return (
    <View
      testID={testID}
      style={[
        styles.container,
        {
          backgroundColor: colors.surface,
          borderBottomColor: colors.border,
          borderBottomWidth: highContrast ? 2 : 1,
          paddingTop: Math.max(insets.top, spacing.xs),
          paddingHorizontal: spacing.md,
          paddingBottom: spacing.sm,
        },
      ]}
    >
      <View style={[styles.row, { gap: spacing.xs }]}>
        {showBack ? (
          <Pressable
            onPress={handleBack}
            accessibilityRole="button"
            accessibilityLabel={t('a11y.backButton')}
            style={[
              styles.iconButton,
              {
                borderRadius: radii.pill,
                backgroundColor: colors.surfaceRaised,
                borderColor: colors.border,
                borderWidth: highContrast ? 1.5 : 1,
              },
            ]}
          >
            <Ionicons name="chevron-back" size={22} color={colors.text} />
          </Pressable>
        ) : null}

        <View style={styles.titleBlock}>
          <Text
            accessibilityRole="header"
            style={{
              color: colors.text,
              fontSize: typography.title.fontSize,
              lineHeight: typography.title.lineHeight,
              fontWeight: typography.title.fontWeight,
            }}
            numberOfLines={1}
          >
            {title}
          </Text>
          {subtitle !== undefined ? (
            <Text
              style={{
                color: colors.muted,
                fontSize: typography.caption.fontSize,
                lineHeight: typography.caption.lineHeight,
              }}
              numberOfLines={1}
            >
              {subtitle}
            </Text>
          ) : null}
        </View>

        <View style={[styles.rightActions, { gap: spacing.xs }]}>
          {showSearchAction ? (
            <Pressable
              onPress={handleSearch}
              accessibilityRole="button"
              accessibilityLabel={t('a11y.openSearch')}
              style={[
                styles.iconButton,
                {
                  borderRadius: radii.pill,
                  backgroundColor: colors.surfaceRaised,
                  borderColor: colors.border,
                  borderWidth: highContrast ? 1.5 : 1,
                },
              ]}
            >
              <Ionicons name="search" size={20} color={colors.text} />
            </Pressable>
          ) : null}
          {rightSlot !== undefined ? <View>{rightSlot}</View> : null}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: MIN_TOUCH_TARGET,
  },
  titleBlock: {
    flex: 1,
    gap: 2,
  },
  rightActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconButton: {
    minWidth: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
