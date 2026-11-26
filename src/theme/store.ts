import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import type { AccentColor, DarkSurface, LightSurface, ThemeMode } from '@/types';

import { createSafeAsyncStorage } from './storage';
import type { LargeTextScale, ReduceMotionPreference } from './tokens';

export interface ThemePreferencesState {
  readonly mode: ThemeMode;
  readonly darkSurface: DarkSurface;
  readonly lightSurface: LightSurface;
  readonly accent: AccentColor;
  readonly highContrast: boolean;
  readonly reduceMotion: ReduceMotionPreference;
  readonly largeTextScale: LargeTextScale;
  readonly setMode: (mode: ThemeMode) => void;
  readonly setDarkSurface: (surface: DarkSurface) => void;
  readonly setLightSurface: (surface: LightSurface) => void;
  readonly setAccent: (accent: AccentColor) => void;
  readonly setHighContrast: (enabled: boolean) => void;
  readonly setReduceMotion: (preference: ReduceMotionPreference) => void;
  readonly setLargeTextScale: (scale: LargeTextScale) => void;
  readonly resetThemePreferences: () => void;
}

export interface PersistedThemePreferences {
  readonly mode: ThemeMode;
  readonly darkSurface: DarkSurface;
  readonly lightSurface: LightSurface;
  readonly accent: AccentColor;
  readonly highContrast: boolean;
  readonly reduceMotion: ReduceMotionPreference;
  readonly largeTextScale: LargeTextScale;
}

export const INITIAL_THEME_PREFERENCES: PersistedThemePreferences = {
  mode: 'dark',
  darkSurface: 'black',
  lightSurface: 'light',
  accent: 'red',
  highContrast: false,
  reduceMotion: 'system',
  largeTextScale: 'default',
};

export const THEME_STORAGE_KEY = 'mangux.theme.preferences.v1';

export const useThemePreferencesStore = create<ThemePreferencesState>()(
  persist(
    (set) => ({
      ...INITIAL_THEME_PREFERENCES,
      setMode: (mode) => set({ mode }),
      setDarkSurface: (darkSurface) => set({ darkSurface }),
      setLightSurface: (lightSurface) => set({ lightSurface }),
      setAccent: (accent) => set({ accent }),
      setHighContrast: (highContrast) => set({ highContrast }),
      setReduceMotion: (reduceMotion) => set({ reduceMotion }),
      setLargeTextScale: (largeTextScale) => set({ largeTextScale }),
      resetThemePreferences: () => set({ ...INITIAL_THEME_PREFERENCES }),
    }),
    {
      name: THEME_STORAGE_KEY,
      storage: createJSONStorage(() => createSafeAsyncStorage()),
      partialize: (state): PersistedThemePreferences => ({
        mode: state.mode,
        darkSurface: state.darkSurface,
        lightSurface: state.lightSurface,
        accent: state.accent,
        highContrast: state.highContrast,
        reduceMotion: state.reduceMotion,
        largeTextScale: state.largeTextScale,
      }),
    },
  ),
);

export function useThemePreferences(): ThemePreferencesState {
  return useThemePreferencesStore();
}
