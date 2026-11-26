import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { createSafeAsyncStorage } from '@/theme/storage';
import type { UiLanguage } from '@/types';

import type { ContentLanguage, DiscoveryRegion } from './formatters';

export interface PersistedLanguagePreferences {
  readonly uiLanguage: UiLanguage;
  readonly hasExplicitUiLanguage: boolean;
  readonly contentLanguage: ContentLanguage;
  readonly discoveryRegion: DiscoveryRegion;
}

export interface LanguagePreferencesState extends PersistedLanguagePreferences {
  readonly setUiLanguage: (language: UiLanguage) => void;
  readonly setContentLanguage: (language: ContentLanguage) => void;
  readonly setDiscoveryRegion: (region: DiscoveryRegion) => void;
  readonly hydrateDeviceUiLanguage: (deviceLocaleTag: string | null) => void;
  readonly resetLanguagePreferences: () => void;
}

export function normalizeSupportedUiLanguage(localeTag: string | null | undefined): UiLanguage | null {
  if (!localeTag) {
    return null;
  }
  const primary = localeTag.trim().toLowerCase().split(/[-_]/)[0];
  if (primary === 'tr') {
    return 'tr';
  }
  if (primary === 'en') {
    return 'en';
  }
  return null;
}

export function resolveInitialUiLanguage(
  savedLanguage: UiLanguage | null,
  deviceLocaleTag: string | null,
): UiLanguage {
  if (savedLanguage !== null) {
    return savedLanguage;
  }
  const fromDevice = normalizeSupportedUiLanguage(deviceLocaleTag);
  if (fromDevice !== null) {
    return fromDevice;
  }
  return 'en';
}

export const INITIAL_LANGUAGE_PREFERENCES: PersistedLanguagePreferences = {
  uiLanguage: 'en',
  hasExplicitUiLanguage: false,
  contentLanguage: 'tr',
  discoveryRegion: 'TR',
};

export const LANGUAGE_STORAGE_KEY = 'mangux.language.preferences.v1';

export const useLanguagePreferencesStore = create<LanguagePreferencesState>()(
  persist(
    (set, get) => ({
      ...INITIAL_LANGUAGE_PREFERENCES,
      setUiLanguage: (uiLanguage) =>
        set({
          uiLanguage,
          hasExplicitUiLanguage: true,
        }),
      setContentLanguage: (contentLanguage) => set({ contentLanguage }),
      setDiscoveryRegion: (discoveryRegion) => set({ discoveryRegion }),
      hydrateDeviceUiLanguage: (deviceLocaleTag) => {
        if (get().hasExplicitUiLanguage) {
          return;
        }
        const resolved = resolveInitialUiLanguage(null, deviceLocaleTag);
        set({ uiLanguage: resolved });
      },
      resetLanguagePreferences: () => set({ ...INITIAL_LANGUAGE_PREFERENCES }),
    }),
    {
      name: LANGUAGE_STORAGE_KEY,
      storage: createJSONStorage(() => createSafeAsyncStorage()),
      partialize: (state): PersistedLanguagePreferences => ({
        uiLanguage: state.uiLanguage,
        hasExplicitUiLanguage: state.hasExplicitUiLanguage,
        contentLanguage: state.contentLanguage,
        discoveryRegion: state.discoveryRegion,
      }),
    },
  ),
);

export function useLanguagePreferences(): LanguagePreferencesState {
  return useLanguagePreferencesStore();
}
