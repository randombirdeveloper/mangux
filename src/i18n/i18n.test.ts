import {
  formatDurationMinutes,
  formatLocalizedDate,
  formatLocalizedNumber,
  resolveMediaOverview,
  resolveMediaTitle,
} from './formatters';
import { changeUiLanguage, ensureI18nInitialized, i18n } from './index';
import { I18N_NAMESPACES, i18nResources } from './resources';
import {
  normalizeSupportedUiLanguage,
  resolveInitialUiLanguage,
  useLanguagePreferencesStore,
} from './store';

describe('i18n resources, language fallback, and formatters', () => {
  beforeEach(() => {
    useLanguagePreferencesStore.getState().resetLanguagePreferences();
    ensureI18nInitialized('en');
  });

  test('loads all 13 namespaces for both tr and en including TMDB attribution notice', async () => {
    expect(I18N_NAMESPACES).toHaveLength(13);
    for (const ns of I18N_NAMESPACES) {
      expect(i18nResources.tr[ns]).toBeDefined();
      expect(i18nResources.en[ns]).toBeDefined();
    }

    await changeUiLanguage('en');
    expect(i18n.t('credits:tmdb.notice')).toBe(
      'This product uses the TMDB API but is not endorsed or certified by TMDB.',
    );
    expect(i18n.t('tierLists:title')).toBe('Tier Lists');

    await changeUiLanguage('tr');
    expect(i18n.t('credits:tmdb.notice')).toContain('TMDB');
    expect(i18n.t('navigation:tabs.home')).toBe('Ana Sayfa');
    expect(i18n.t('tierLists:title')).toBe('Tier Listeler');
  });

  test('supports pluralization in both tr and en', async () => {
    await changeUiLanguage('en');
    expect(i18n.t('common:units.episode', { count: 1 })).toBe('1 episode');
    expect(i18n.t('common:units.episode', { count: 4 })).toBe('4 episodes');
    expect(i18n.t('tierLists:picker.addSelected', { count: 1 })).toBe('Add 1 selected');
    expect(i18n.t('tierLists:picker.addSelected', { count: 3 })).toBe('Add 3 selected');

    await changeUiLanguage('tr');
    expect(i18n.t('common:units.episode', { count: 1 })).toBe('1 bölüm');
    expect(i18n.t('common:units.episode', { count: 4 })).toBe('4 bölüm');
    expect(i18n.t('tierLists:picker.addSelected', { count: 1 })).toBe('1 eseri ekle');
    expect(i18n.t('tierLists:picker.addSelected', { count: 3 })).toBe('3 eseri ekle');
  });

  test('resolves UI language fallback saved -> device -> en', () => {
    expect(resolveInitialUiLanguage('tr', 'en-US')).toBe('tr');
    expect(resolveInitialUiLanguage(null, 'tr-TR')).toBe('tr');
    expect(resolveInitialUiLanguage(null, 'en-GB')).toBe('en');
    expect(resolveInitialUiLanguage(null, 'ja-JP')).toBe('en');
    expect(resolveInitialUiLanguage(null, null)).toBe('en');
    expect(normalizeSupportedUiLanguage('tr_TR')).toBe('tr');
    expect(normalizeSupportedUiLanguage('fr-FR')).toBeNull();
  });

  test('keeps UI language, content language, and discovery region independent', async () => {
    const store = useLanguagePreferencesStore.getState();
    await changeUiLanguage('en');
    store.setContentLanguage('original');
    store.setDiscoveryRegion('JP');

    const current = useLanguagePreferencesStore.getState();
    expect(current.uiLanguage).toBe('en');
    expect(current.contentLanguage).toBe('original');
    expect(current.discoveryRegion).toBe('JP');

    await changeUiLanguage('tr');
    const afterUiSwitch = useLanguagePreferencesStore.getState();
    expect(afterUiSwitch.uiLanguage).toBe('tr');
    expect(afterUiSwitch.contentLanguage).toBe('original');
    expect(afterUiSwitch.discoveryRegion).toBe('JP');
  });

  test('resolves media title using contentLanguage -> original -> permitted fallback', () => {
    const fullTitles = {
      tr: 'Kızıl Ufuk',
      en: 'Crimson Horizon',
      original: 'Akai Chiheisen',
    };
    expect(resolveMediaTitle(fullTitles, 'tr')).toBe('Kızıl Ufuk');
    expect(resolveMediaTitle(fullTitles, 'en')).toBe('Crimson Horizon');
    expect(resolveMediaTitle(fullTitles, 'original')).toBe('Akai Chiheisen');

    const missingTr = {
      en: 'Crimson Horizon',
      original: 'Akai Chiheisen',
    };
    expect(resolveMediaTitle(missingTr, 'tr')).toBe('Akai Chiheisen');

    const missingEn = {
      tr: 'Kızıl Ufuk',
      original: 'Akai Chiheisen',
    };
    expect(resolveMediaTitle(missingEn, 'en')).toBe('Akai Chiheisen');
  });

  test('resolves media overview with fallback', () => {
    expect(resolveMediaOverview({ tr: 'Özet', en: 'Overview' }, 'tr')).toBe('Özet');
    expect(resolveMediaOverview({ en: 'Overview' }, 'tr')).toBe('Overview');
    expect(resolveMediaOverview({}, 'en')).toBeNull();
  });

  test('formats durations, numbers, and dates using Intl', () => {
    expect(formatDurationMinutes(149, 'en')).toBe('2h 29m');
    expect(formatDurationMinutes(149, 'tr')).toBe('2 sa 29 dk');
    expect(formatDurationMinutes(45, 'en')).toBe('45m');
    expect(formatDurationMinutes(120, 'tr')).toBe('2 sa');
    expect(formatDurationMinutes(0, 'en')).toBe('0m');

    expect(formatLocalizedNumber(1250, 'en')).toContain('1');
    expect(formatLocalizedNumber(1250, 'tr')).toContain('1');

    const formattedEn = formatLocalizedDate('2025-04-15T00:00:00Z', 'en');
    const formattedTr = formatLocalizedDate('2025-04-15T00:00:00Z', 'tr');
    expect(formattedEn).toContain('2025');
    expect(formattedTr).toContain('2025');
  });
});
