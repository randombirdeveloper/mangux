import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';

import type { UiLanguage } from '@/types';

import {
  I18N_NAMESPACES,
  i18nResources,
  type I18nNamespace,
  type TranslationResources,
} from './resources';
import {
  normalizeSupportedUiLanguage,
  resolveInitialUiLanguage,
  useLanguagePreferencesStore,
} from './store';

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'common';
    resources: TranslationResources;
  }
}

export const i18n = i18next.createInstance();

function isJestEnvironment(): boolean {
  return typeof process !== 'undefined' && Boolean(process.env?.JEST_WORKER_ID);
}

export function detectFallbackLocaleTag(): string | null {
  try {
    const resolved = Intl.DateTimeFormat().resolvedOptions().locale;
    return typeof resolved === 'string' && resolved.length > 0 ? resolved : null;
  } catch {
    return null;
  }
}

function extractFirstExpoLocaleTag(mod: unknown): string | null {
  if (typeof mod !== 'object' || mod === null || !('getLocales' in mod)) {
    return null;
  }
  const getLocalesFn = Reflect.get(mod, 'getLocales');
  if (typeof getLocalesFn !== 'function') {
    return null;
  }
  const locales: unknown = getLocalesFn();
  if (!Array.isArray(locales) || locales.length === 0) {
    return null;
  }
  const first: unknown = locales[0];
  if (typeof first !== 'object' || first === null) {
    return null;
  }
  const languageTag = Reflect.get(first, 'languageTag');
  if (typeof languageTag === 'string' && languageTag.length > 0) {
    return languageTag;
  }
  const languageCode = Reflect.get(first, 'languageCode');
  if (typeof languageCode === 'string' && languageCode.length > 0) {
    return languageCode;
  }
  return null;
}

export async function detectDeviceLocaleTag(): Promise<string | null> {
  if (!isJestEnvironment()) {
    try {
      const mod: unknown = await import('expo-localization');
      const expoLocale = extractFirstExpoLocaleTag(mod);
      if (expoLocale !== null) {
        return expoLocale;
      }
    } catch {
      return detectFallbackLocaleTag();
    }
  }
  return detectFallbackLocaleTag();
}

export async function detectDeviceUiLanguage(): Promise<UiLanguage> {
  const tag = await detectDeviceLocaleTag();
  return normalizeSupportedUiLanguage(tag) ?? 'en';
}

let initialized = false;

export function ensureI18nInitialized(initialLanguage?: UiLanguage): typeof i18n {
  if (initialized) {
    return i18n;
  }
  const state = useLanguagePreferencesStore.getState();
  const lng =
    initialLanguage ??
    resolveInitialUiLanguage(
      state.hasExplicitUiLanguage ? state.uiLanguage : null,
      detectFallbackLocaleTag(),
    );
  initialized = true;
  void i18n.use(initReactI18next).init({
    resources: i18nResources,
    lng,
    fallbackLng: 'en',
    defaultNS: 'common',
    ns: [...I18N_NAMESPACES],
    interpolation: {
      escapeValue: false,
    },
    compatibilityJSON: 'v4',
    returnNull: false,
    initImmediate: false,
  });
  return i18n;
}

export async function initI18n(): Promise<typeof i18n> {
  ensureI18nInitialized();
  const state = useLanguagePreferencesStore.getState();
  if (!state.hasExplicitUiLanguage) {
    const deviceTag = await detectDeviceLocaleTag();
    state.hydrateDeviceUiLanguage(deviceTag);
    const resolved = useLanguagePreferencesStore.getState().uiLanguage;
    if (i18n.language !== resolved) {
      await i18n.changeLanguage(resolved);
    }
  } else if (i18n.language !== state.uiLanguage) {
    await i18n.changeLanguage(state.uiLanguage);
  }
  return i18n;
}

export async function changeUiLanguage(language: UiLanguage): Promise<void> {
  ensureI18nInitialized(language);
  useLanguagePreferencesStore.getState().setUiLanguage(language);
  await i18n.changeLanguage(language);
}

ensureI18nInitialized();

export {
  contentLanguageSchema,
  discoveryRegionSchema,
  formatDurationMinutes,
  formatLocalizedDate,
  formatLocalizedNumber,
  resolveMediaOverview,
  resolveMediaTitle,
} from './formatters';
export type { ContentLanguage, DiscoveryRegion } from './formatters';
export { I18N_NAMESPACES, i18nResources };
export type { I18nNamespace, TranslationResources };
export {
  INITIAL_LANGUAGE_PREFERENCES,
  LANGUAGE_STORAGE_KEY,
  normalizeSupportedUiLanguage,
  resolveInitialUiLanguage,
  useLanguagePreferences,
  useLanguagePreferencesStore,
} from './store';
export type { LanguagePreferencesState, PersistedLanguagePreferences } from './store';
