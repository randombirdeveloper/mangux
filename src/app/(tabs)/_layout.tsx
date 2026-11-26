import { Tabs } from 'expo-router';
import type { ComponentProps, ReactElement } from 'react';

import {
  BottomBar,
  resolveActiveBottomTab,
  type BottomTabRouteName,
} from '@/components/bottom-bar';
import { useTheme } from '@/theme';

type TabBarCallbackProps = Parameters<NonNullable<ComponentProps<typeof Tabs>['tabBar']>>[0];

function renderBottomBar({ state, navigation }: TabBarCallbackProps): ReactElement {
  const activeRoute = state.routes[state.index];
  const activeTab = resolveActiveBottomTab(activeRoute?.name);

  const handleSelectTab = (tab: BottomTabRouteName): void => {
    const targetRoute = state.routes.find((route) => route.name === tab);
    if (targetRoute === undefined) {
      return;
    }
    const event = navigation.emit({
      type: 'tabPress',
      target: targetRoute.key,
      canPreventDefault: true,
    });
    if (!event.defaultPrevented && activeRoute?.key !== targetRoute.key) {
      navigation.navigate(targetRoute.name);
    }
  };

  return <BottomBar activeTab={activeTab} onSelectTab={handleSelectTab} testID="main-bottom-bar" />;
}

export default function TabsLayout(): ReactElement {
  const { colors } = useTheme();

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: colors.surface },
      }}
      tabBar={renderBottomBar}
    >
      <Tabs.Screen name="index" />
      <Tabs.Screen name="discover" />
      <Tabs.Screen name="search" />
      <Tabs.Screen name="library" />
      <Tabs.Screen name="profile" />
    </Tabs>
  );
}
