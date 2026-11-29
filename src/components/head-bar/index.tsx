import { useRouter } from 'expo-router';
import type { ReactElement, ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BrandWordmark, IconButton, useResponsiveLayout } from '@/components/ui';
import { HEAD_BAR_MIN_HEIGHT, useTheme } from '@/theme';

export interface HeadBarProps {
  readonly title: string;
  readonly subtitle?: string;
  readonly showWordmark?: boolean;
  readonly showBack?: boolean;
  readonly onBack?: () => void;
  readonly showSearchAction?: boolean;
  readonly onSearchPress?: () => void;
  readonly rightSlot?: ReactNode;
  readonly testID?: string;
}

export function HeadBar({
  title,
  subtitle,
  showWordmark = false,
  showBack = false,
  onBack,
  showSearchAction = false,
  onSearchPress,
  rightSlot,
  testID,
}: HeadBarProps): ReactElement {
  const router = useRouter();
  const { t } = useTranslation('common');
  const { colors, spacing, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const layout = useResponsiveLayout();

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
          paddingTop: Math.max(insets.top, spacing.xs),
          paddingHorizontal: layout.horizontalInset,
          paddingBottom: spacing.xs,
        },
      ]}
    >
      <View
        style={[
          styles.row,
          { maxWidth: layout.contentWidth - layout.horizontalInset * 2, gap: spacing.xs },
        ]}
      >
        {showBack ? (
          <IconButton
            iconName="arrow-back"
            variant="flat"
            size="sm"
            onPress={handleBack}
            accessibilityLabel={t('a11y.backButton')}
          />
        ) : null}

        {showWordmark ? (
          <View style={styles.titleBlock}>
            <BrandWordmark />
          </View>
        ) : (
          <View style={styles.titleBlock}>
            <Text
              accessibilityRole="header"
              style={{
                color: colors.text,
                fontSize: typography.subtitle.fontSize,
                lineHeight: typography.subtitle.lineHeight,
                fontWeight: '700',
                letterSpacing: -0.3,
              }}
            >
              {title}
            </Text>
            {subtitle !== undefined ? (
              <Text
                style={{
                  color: colors.muted,
                  fontSize: typography.micro.fontSize,
                  lineHeight: typography.micro.lineHeight,
                }}
              >
                {subtitle}
              </Text>
            ) : null}
          </View>
        )}

        <View style={[styles.rightActions, { gap: spacing.xs }]}>
          {showSearchAction ? (
            <IconButton
              iconName="search"
              variant="default"
              size="md"
              onPress={handleSearch}
              accessibilityLabel={t('a11y.openSearch')}
            />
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
    minHeight: HEAD_BAR_MIN_HEIGHT,
    width: '100%',
    alignSelf: 'center',
  },
  titleBlock: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  rightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 0,
  },
});
