import authEn from './locales/en/auth.json';
import catalogEn from './locales/en/catalog.json';
import commonEn from './locales/en/common.json';
import creditsEn from './locales/en/credits.json';
import errorsEn from './locales/en/errors.json';
import legalEn from './locales/en/legal.json';
import libraryEn from './locales/en/library.json';
import navigationEn from './locales/en/navigation.json';
import profileEn from './locales/en/profile.json';
import searchEn from './locales/en/search.json';
import settingsEn from './locales/en/settings.json';
import statsEn from './locales/en/stats.json';
import tierListsEn from './locales/en/tierLists.json';
import authTr from './locales/tr/auth.json';
import catalogTr from './locales/tr/catalog.json';
import commonTr from './locales/tr/common.json';
import creditsTr from './locales/tr/credits.json';
import errorsTr from './locales/tr/errors.json';
import legalTr from './locales/tr/legal.json';
import libraryTr from './locales/tr/library.json';
import navigationTr from './locales/tr/navigation.json';
import profileTr from './locales/tr/profile.json';
import searchTr from './locales/tr/search.json';
import settingsTr from './locales/tr/settings.json';
import statsTr from './locales/tr/stats.json';
import tierListsTr from './locales/tr/tierLists.json';

export type I18nNamespace =
  | 'common'
  | 'navigation'
  | 'catalog'
  | 'search'
  | 'library'
  | 'auth'
  | 'profile'
  | 'stats'
  | 'settings'
  | 'errors'
  | 'credits'
  | 'legal'
  | 'tierLists';

export const I18N_NAMESPACES: readonly I18nNamespace[] = [
  'common',
  'navigation',
  'catalog',
  'search',
  'library',
  'auth',
  'profile',
  'stats',
  'settings',
  'errors',
  'credits',
  'legal',
  'tierLists',
];

export const i18nResources = {
  tr: {
    common: commonTr,
    navigation: navigationTr,
    catalog: catalogTr,
    search: searchTr,
    library: libraryTr,
    auth: authTr,
    profile: profileTr,
    stats: statsTr,
    settings: settingsTr,
    errors: errorsTr,
    credits: creditsTr,
    legal: legalTr,
    tierLists: tierListsTr,
  },
  en: {
    common: commonEn,
    navigation: navigationEn,
    catalog: catalogEn,
    search: searchEn,
    library: libraryEn,
    auth: authEn,
    profile: profileEn,
    stats: statsEn,
    settings: settingsEn,
    errors: errorsEn,
    credits: creditsEn,
    legal: legalEn,
    tierLists: tierListsEn,
  },
};

export type TranslationResources = typeof i18nResources.en;
