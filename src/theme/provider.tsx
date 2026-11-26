import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { AccessibilityInfo, useColorScheme } from 'react-native';

import { useThemePreferencesStore } from './store';
import {
  DEFAULT_THEME,
  resolveReduceMotion,
  resolveTheme,
} from './tokens';
import type {
  ResolvedSurface,
  ResolvedTheme,
  ResolvedThemeMode,
  ThemeColorTokens,
  ThemeRadiiTokens,
  ThemeSpacingTokens,
  ThemeTypographyTokens,
} from './tokens';

export interface ThemeContextValue {
  readonly theme: ResolvedTheme;
  readonly colors: ThemeColorTokens;
  readonly spacing: ThemeSpacingTokens;
  readonly radii: ThemeRadiiTokens;
  readonly typography: ThemeTypographyTokens;
  readonly resolvedMode: ResolvedThemeMode;
  readonly resolvedSurface: ResolvedSurface;
  readonly reduceMotion: boolean;
  readonly highContrast: boolean;
  readonly textScaleMultiplier: number;
}

const DEFAULT_THEME_CONTEXT: ThemeContextValue = {
  theme: DEFAULT_THEME,
  colors: DEFAULT_THEME.colors,
  spacing: DEFAULT_THEME.spacing,
  radii: DEFAULT_THEME.radii,
  typography: DEFAULT_THEME.typography,
  resolvedMode: DEFAULT_THEME.mode,
  resolvedSurface: DEFAULT_THEME.surfaceKey,
  reduceMotion: false,
  highContrast: DEFAULT_THEME.highContrast,
  textScaleMultiplier: DEFAULT_THEME.textScaleMultiplier,
};

const ThemeContext = createContext<ThemeContextValue>(DEFAULT_THEME_CONTEXT);

export interface ThemeProviderProps {
  readonly children: ReactNode;
}

export function ThemeProvider({ children }: ThemeProviderProps): ReactElement {
  const rawSystemScheme = useColorScheme();
  const systemColorScheme: ResolvedThemeMode = rawSystemScheme === 'light' ? 'light' : 'dark';
  const [systemReduceMotion, setSystemReduceMotion] = useState(false);

  const mode = useThemePreferencesStore((state) => state.mode);
  const darkSurface = useThemePreferencesStore((state) => state.darkSurface);
  const lightSurface = useThemePreferencesStore((state) => state.lightSurface);
  const accent = useThemePreferencesStore((state) => state.accent);
  const highContrast = useThemePreferencesStore((state) => state.highContrast);
  const reduceMotionPref = useThemePreferencesStore((state) => state.reduceMotion);
  const largeTextScale = useThemePreferencesStore((state) => state.largeTextScale);

  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (active) {
          setSystemReduceMotion(enabled);
        }
      })
      .catch(() => {
        return;
      });
    const subscription = AccessibilityInfo.addEventListener(
      'reduceMotionChanged',
      (enabled) => {
        setSystemReduceMotion(enabled);
      },
    );
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  const value = useMemo<ThemeContextValue>(() => {
    const resolved = resolveTheme({
      mode,
      systemColorScheme,
      darkSurface,
      lightSurface,
      accent,
      highContrast,
      largeTextScale,
    });
    const effectiveReduceMotion = resolveReduceMotion(reduceMotionPref, systemReduceMotion);
    return {
      theme: resolved,
      colors: resolved.colors,
      spacing: resolved.spacing,
      radii: resolved.radii,
      typography: resolved.typography,
      resolvedMode: resolved.mode,
      resolvedSurface: resolved.surfaceKey,
      reduceMotion: effectiveReduceMotion,
      highContrast: resolved.highContrast,
      textScaleMultiplier: resolved.textScaleMultiplier,
    };
  }, [
    mode,
    systemColorScheme,
    darkSurface,
    lightSurface,
    accent,
    highContrast,
    largeTextScale,
    reduceMotionPref,
    systemReduceMotion,
  ]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
