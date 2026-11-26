import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps, ReactElement } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/theme';

import {
  BOTTOM_TAB_ORDER,
  isBottomTabRouteName,
  useTabIndicator,
  type BottomTabRouteName,
} from './use-tab-indicator';

export {
  BOTTOM_TAB_ORDER,
  computeCapsuleBounds,
  computeSnakeIndicatorTarget,
  isBottomTabRouteName,
  useTabIndicator,
} from './use-tab-indicator';
export type {
  BottomTabRouteName,
  IndicatorSegment,
  SnakeIndicatorOptions,
  SnakeIndicatorTarget,
  TabMeasurement,
  UseTabIndicatorParams,
  UseTabIndicatorResult,
} from './use-tab-indicator';

type IoniconName = ComponentProps<typeof Ionicons>['name'];

interface TabVisualConfig {
  readonly routeName: BottomTabRouteName;
  readonly labelKey:
    | 'tabs.home'
    | 'tabs.discover'
    | 'tabs.search'
    | 'tabs.library'
    | 'tabs.profile';
  readonly a11yKey:
    | 'tabA11y.home'
    | 'tabA11y.discover'
    | 'tabA11y.search'
    | 'tabA11y.library'
    | 'tabA11y.profile';
  readonly icon: IoniconName;
  readonly activeIcon: IoniconName;
}

export const BOTTOM_TAB_ITEMS: readonly TabVisualConfig[] = [
  {
    routeName: 'index',
    labelKey: 'tabs.home',
    a11yKey: 'tabA11y.home',
    icon: 'home-outline',
    activeIcon: 'home',
  },
  {
    routeName: 'discover',
    labelKey: 'tabs.discover',
    a11yKey: 'tabA11y.discover',
    icon: 'compass-outline',
    activeIcon: 'compass',
  },
  {
    routeName: 'search',
    labelKey: 'tabs.search',
    a11yKey: 'tabA11y.search',
    icon: 'search-outline',
    activeIcon: 'search',
  },
  {
    routeName: 'library',
    labelKey: 'tabs.library',
    a11yKey: 'tabA11y.library',
    icon: 'bookmarks-outline',
    activeIcon: 'bookmarks',
  },
  {
    routeName: 'profile',
    labelKey: 'tabs.profile',
    a11yKey: 'tabA11y.profile',
    icon: 'person-outline',
    activeIcon: 'person',
  },
];

export interface BottomBarProps {
  readonly activeTab: BottomTabRouteName;
  readonly onSelectTab: (tab: BottomTabRouteName) => void;
  readonly badges?: Partial<Record<BottomTabRouteName, number>>;
  readonly testID?: string;
}

const MIN_TOUCH_TARGET = 48;

export function BottomBar({
  activeTab,
  onSelectTab,
  badges,
  testID,
}: BottomBarProps): ReactElement {
  const { t } = useTranslation('navigation');
  const { colors, radii, spacing, typography, reduceMotion, highContrast } = useTheme();
  const insets = useSafeAreaInsets();

  const { isMeasured, handleTabLayout, indicatorAnimatedStyle } = useTabIndicator({
    activeTab,
    reduceMotion,
  });

  const orderedItems = BOTTOM_TAB_ORDER.map((routeName) => {
    const found = BOTTOM_TAB_ITEMS.find((item) => item.routeName === routeName);
    return found ?? BOTTOM_TAB_ITEMS[0];
  }).filter((item): item is TabVisualConfig => item !== undefined);

  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={t('tabA11y.barLabel')}
      testID={testID}
      style={[
        styles.outer,
        {
          backgroundColor: colors.surfaceRaised,
          borderTopColor: colors.border,
          borderTopWidth: highContrast ? 2 : 1,
          paddingBottom: Math.max(insets.bottom, spacing.xs),
          paddingTop: spacing.xs,
          paddingHorizontal: spacing.xs,
        },
      ]}
    >
      <View style={styles.trackRow}>
        {isMeasured ? (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.capsule,
              {
                backgroundColor: colors.accent,
                borderRadius: radii.pill,
                borderWidth: highContrast ? 1.5 : 0,
                borderColor: colors.focus,
              },
              indicatorAnimatedStyle,
            ]}
          />
        ) : null}
        {orderedItems.map((item) => {
          const selected = item.routeName === activeTab;
          const badgeCount = badges?.[item.routeName];
          const label = t(item.labelKey);
          const a11yLabel = t(item.a11yKey);
          const contentColor =
            selected && isMeasured
              ? colors.onAccent
              : selected
                ? colors.accentText
                : colors.muted;

          return (
            <Pressable
              key={item.routeName}
              onLayout={(event) => handleTabLayout(item.routeName, event)}
              onPress={() => onSelectTab(item.routeName)}
              accessibilityRole="tab"
              accessibilityLabel={
                badgeCount !== undefined && badgeCount > 0
                  ? `${a11yLabel} (${badgeCount})`
                  : a11yLabel
              }
              accessibilityState={{ selected }}
              testID={`bottom-tab-${item.routeName}`}
              style={[
                styles.tabButton,
                {
                  minHeight: MIN_TOUCH_TARGET,
                  paddingHorizontal: spacing.xxs,
                  paddingVertical: spacing.xxs,
                  borderRadius: radii.pill,
                  backgroundColor:
                    selected && !isMeasured ? colors.surfaceOverlay : 'transparent',
                },
              ]}
            >
              <View style={styles.iconContainer}>
                <Ionicons
                  name={selected ? item.activeIcon : item.icon}
                  size={20}
                  color={contentColor}
                />
                {badgeCount !== undefined && badgeCount > 0 ? (
                  <View
                    style={[
                      styles.badgeDot,
                      {
                        backgroundColor: selected ? colors.onAccent : colors.accent,
                        borderColor: colors.surfaceRaised,
                      },
                    ]}
                  />
                ) : null}
              </View>
              <Text
                style={{
                  color: contentColor,
                  fontSize: Math.min(typography.label.fontSize, 13),
                  lineHeight: Math.min(typography.label.lineHeight, 17),
                  fontWeight: selected ? '700' : '500',
                  textAlign: 'center',
                }}
                numberOfLines={1}
                ellipsizeMode="tail"
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function resolveActiveBottomTab(routeName: string | undefined): BottomTabRouteName {
  if (routeName !== undefined && isBottomTabRouteName(routeName)) {
    return routeName;
  }
  return 'index';
}

const styles = StyleSheet.create({
  outer: {
    width: '100%',
  },
  trackRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    position: 'relative',
  },
  capsule: {
    position: 'absolute',
    top: 2,
    bottom: 2,
    left: 0,
  },
  tabButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  iconContainer: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeDot: {
    position: 'absolute',
    top: -2,
    right: -6,
    width: 8,
    height: 8,
    borderRadius: 4,
    borderWidth: 1,
  },
});
