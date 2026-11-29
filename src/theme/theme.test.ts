import type { AccentColor, DarkSurface, LightSurface } from '@/types';

import {
  contrastRatio,
  WCAG_HIGH_CONTRAST_TEXT_RATIO,
  WCAG_NORMAL_TEXT_RATIO,
  WCAG_UI_COMPONENT_RATIO,
} from './contrast';
import { INITIAL_THEME_PREFERENCES, useThemePreferencesStore } from './store';
import {
  DARK_SURFACE_HEX,
  DEFAULT_THEME,
  LIGHT_SURFACE_HEX,
  RATED_TIER_KEYS,
  RATING_TIER_KEYS,
  resolveReduceMotion,
  resolveTheme,
  TIER_COLOR_KEYS,
} from './tokens';

const DARK_SURFACES: readonly DarkSurface[] = ['black', 'graphite'];
const LIGHT_SURFACES: readonly LightSurface[] = ['cloud', 'light'];
const ACCENTS: readonly AccentColor[] = ['red', 'blue', 'cyan', 'orange'];
const HIGH_CONTRAST_OPTIONS: readonly boolean[] = [false, true];

describe('theme tokens and WCAG contrast', () => {
  beforeEach(() => {
    useThemePreferencesStore.getState().resetThemePreferences();
  });

  test('startup default theme is dark + black + red with exact hex surfaces', () => {
    expect(INITIAL_THEME_PREFERENCES.mode).toBe('dark');
    expect(INITIAL_THEME_PREFERENCES.darkSurface).toBe('black');
    expect(INITIAL_THEME_PREFERENCES.accent).toBe('red');
    expect(DEFAULT_THEME.mode).toBe('dark');
    expect(DEFAULT_THEME.surfaceKey).toBe('black');
    expect(DEFAULT_THEME.accentKey).toBe('red');
    expect(DEFAULT_THEME.colors.surface).toBe('#0B0B0F');
    expect(DEFAULT_THEME.colors.borderSubtle).toBe('#2B2A34');
    expect(DARK_SURFACE_HEX.black).toBe('#0B0B0F');
    expect(DARK_SURFACE_HEX.graphite).toBe('#20232B');
    expect(LIGHT_SURFACE_HEX.cloud).toBe('#EEF3F8');
    expect(LIGHT_SURFACE_HEX.light).toBe('#FFFFFF');
  });

  test('system mode resolves to saved darkSurface or lightSurface while preserving the other choice', () => {
    const store = useThemePreferencesStore.getState();
    store.setDarkSurface('graphite');
    store.setLightSurface('cloud');
    store.setMode('system');

    const current = useThemePreferencesStore.getState();
    expect(current.darkSurface).toBe('graphite');
    expect(current.lightSurface).toBe('cloud');

    const systemDark = resolveTheme({
      mode: current.mode,
      systemColorScheme: 'dark',
      darkSurface: current.darkSurface,
      lightSurface: current.lightSurface,
      accent: current.accent,
      highContrast: current.highContrast,
      largeTextScale: current.largeTextScale,
    });
    expect(systemDark.mode).toBe('dark');
    expect(systemDark.surfaceKey).toBe('graphite');
    expect(systemDark.colors.surface).toBe('#20232B');

    const systemLight = resolveTheme({
      mode: current.mode,
      systemColorScheme: 'light',
      darkSurface: current.darkSurface,
      lightSurface: current.lightSurface,
      accent: current.accent,
      highContrast: current.highContrast,
      largeTextScale: current.largeTextScale,
    });
    expect(systemLight.mode).toBe('light');
    expect(systemLight.surfaceKey).toBe('cloud');
    expect(systemLight.colors.surface).toBe('#EEF3F8');
  });

  test('reduce motion resolution respects explicit overrides and system fallback', () => {
    expect(resolveReduceMotion('on', false)).toBe(true);
    expect(resolveReduceMotion('off', true)).toBe(false);
    expect(resolveReduceMotion('system', true)).toBe(true);
    expect(resolveReduceMotion('system', false)).toBe(false);
  });

  test('largeTextScale scales typography cleanly', () => {
    const standard = resolveTheme({
      mode: 'dark',
      systemColorScheme: 'dark',
      darkSurface: 'black',
      lightSurface: 'light',
      accent: 'red',
      highContrast: false,
      largeTextScale: 'default',
    });
    const extraLarge = resolveTheme({
      mode: 'dark',
      systemColorScheme: 'dark',
      darkSurface: 'black',
      lightSurface: 'light',
      accent: 'red',
      highContrast: false,
      largeTextScale: 'extraLarge',
    });
    expect(extraLarge.textScaleMultiplier).toBeGreaterThan(standard.textScaleMultiplier);
    expect(extraLarge.typography.body.fontSize).toBeGreaterThan(standard.typography.body.fontSize);
  });

  test('every dark mode surface + accent + highContrast combination meets WCAG contrast thresholds', () => {
    for (const darkSurface of DARK_SURFACES) {
      for (const accent of ACCENTS) {
        for (const highContrast of HIGH_CONTRAST_OPTIONS) {
          const theme = resolveTheme({
            mode: 'dark',
            systemColorScheme: 'dark',
            darkSurface,
            lightSurface: 'light',
            accent,
            highContrast,
            largeTextScale: 'default',
          });
          const { colors } = theme;
          const minText = highContrast ? WCAG_HIGH_CONTRAST_TEXT_RATIO : WCAG_NORMAL_TEXT_RATIO;

          expect(contrastRatio(colors.text, colors.surface)).toBeGreaterThanOrEqual(minText);
          expect(contrastRatio(colors.text, colors.surfaceRaised)).toBeGreaterThanOrEqual(minText);
          expect(contrastRatio(colors.onAccent, colors.accent)).toBeGreaterThanOrEqual(
            WCAG_NORMAL_TEXT_RATIO,
          );
          expect(contrastRatio(colors.accentText, colors.surface)).toBeGreaterThanOrEqual(
            WCAG_NORMAL_TEXT_RATIO,
          );
          expect(contrastRatio(colors.accentText, colors.surfaceRaised)).toBeGreaterThanOrEqual(
            WCAG_NORMAL_TEXT_RATIO,
          );
          expect(contrastRatio(colors.accentText, colors.accentSoft)).toBeGreaterThanOrEqual(
            WCAG_NORMAL_TEXT_RATIO,
          );
          expect(contrastRatio(colors.danger, colors.dangerSoft)).toBeGreaterThanOrEqual(
            WCAG_NORMAL_TEXT_RATIO,
          );
          expect(contrastRatio(colors.muted, colors.surface)).toBeGreaterThanOrEqual(
            WCAG_NORMAL_TEXT_RATIO,
          );
          expect(contrastRatio(colors.muted, colors.surfaceRaised)).toBeGreaterThanOrEqual(
            WCAG_NORMAL_TEXT_RATIO,
          );
          expect(contrastRatio(colors.border, colors.surface)).toBeGreaterThanOrEqual(
            WCAG_UI_COMPONENT_RATIO,
          );
          expect(contrastRatio(colors.border, colors.surfaceRaised)).toBeGreaterThanOrEqual(
            WCAG_UI_COMPONENT_RATIO,
          );
          expect(contrastRatio(colors.danger, colors.surface)).toBeGreaterThanOrEqual(
            WCAG_UI_COMPONENT_RATIO,
          );
          expect(contrastRatio(colors.success, colors.surface)).toBeGreaterThanOrEqual(
            WCAG_UI_COMPONENT_RATIO,
          );
          expect(contrastRatio(colors.warning, colors.surface)).toBeGreaterThanOrEqual(
            WCAG_UI_COMPONENT_RATIO,
          );
          expect(contrastRatio(colors.heroActionText, colors.heroActionBg)).toBeGreaterThanOrEqual(
            WCAG_NORMAL_TEXT_RATIO,
          );
          expect(contrastRatio(colors.heroActionBg, colors.surface)).toBeGreaterThanOrEqual(
            WCAG_UI_COMPONENT_RATIO,
          );
          expect(
            contrastRatio(colors.scrimActionText, colors.scrimActionBg),
          ).toBeGreaterThanOrEqual(WCAG_NORMAL_TEXT_RATIO);
          for (const key of TIER_COLOR_KEYS) {
            const swatch = theme.tierColors[key];
            expect(contrastRatio(swatch.text, swatch.background)).toBeGreaterThanOrEqual(minText);
            expect(contrastRatio(swatch.border, colors.surface)).toBeGreaterThanOrEqual(
              WCAG_UI_COMPONENT_RATIO,
            );
          }
          for (const key of RATING_TIER_KEYS) {
            const swatch = theme.ratingTierColors[key];
            expect(contrastRatio(swatch.text, swatch.background)).toBeGreaterThanOrEqual(minText);
            expect(contrastRatio(swatch.border, colors.surface)).toBeGreaterThanOrEqual(
              WCAG_UI_COMPONENT_RATIO,
            );
            expect(contrastRatio(swatch.dot, colors.surface)).toBeGreaterThanOrEqual(
              WCAG_UI_COMPONENT_RATIO,
            );
          }
        }
      }
    }
  });

  test('every light mode surface + accent + highContrast combination meets WCAG contrast thresholds', () => {
    for (const lightSurface of LIGHT_SURFACES) {
      for (const accent of ACCENTS) {
        for (const highContrast of HIGH_CONTRAST_OPTIONS) {
          const theme = resolveTheme({
            mode: 'light',
            systemColorScheme: 'light',
            darkSurface: 'black',
            lightSurface,
            accent,
            highContrast,
            largeTextScale: 'default',
          });
          const { colors } = theme;
          const minText = highContrast ? WCAG_HIGH_CONTRAST_TEXT_RATIO : WCAG_NORMAL_TEXT_RATIO;

          expect(contrastRatio(colors.text, colors.surface)).toBeGreaterThanOrEqual(minText);
          expect(contrastRatio(colors.text, colors.surfaceRaised)).toBeGreaterThanOrEqual(minText);
          expect(contrastRatio(colors.onAccent, colors.accent)).toBeGreaterThanOrEqual(
            WCAG_NORMAL_TEXT_RATIO,
          );
          expect(contrastRatio(colors.accentText, colors.surface)).toBeGreaterThanOrEqual(
            WCAG_NORMAL_TEXT_RATIO,
          );
          expect(contrastRatio(colors.accentText, colors.surfaceRaised)).toBeGreaterThanOrEqual(
            WCAG_NORMAL_TEXT_RATIO,
          );
          expect(contrastRatio(colors.accentText, colors.accentSoft)).toBeGreaterThanOrEqual(
            WCAG_NORMAL_TEXT_RATIO,
          );
          expect(contrastRatio(colors.danger, colors.dangerSoft)).toBeGreaterThanOrEqual(
            WCAG_NORMAL_TEXT_RATIO,
          );
          expect(contrastRatio(colors.muted, colors.surface)).toBeGreaterThanOrEqual(
            WCAG_NORMAL_TEXT_RATIO,
          );
          expect(contrastRatio(colors.muted, colors.surfaceRaised)).toBeGreaterThanOrEqual(
            WCAG_NORMAL_TEXT_RATIO,
          );
          expect(contrastRatio(colors.border, colors.surface)).toBeGreaterThanOrEqual(
            WCAG_UI_COMPONENT_RATIO,
          );
          expect(contrastRatio(colors.border, colors.surfaceRaised)).toBeGreaterThanOrEqual(
            WCAG_UI_COMPONENT_RATIO,
          );
          expect(contrastRatio(colors.danger, colors.surface)).toBeGreaterThanOrEqual(
            WCAG_UI_COMPONENT_RATIO,
          );
          expect(contrastRatio(colors.success, colors.surface)).toBeGreaterThanOrEqual(
            WCAG_UI_COMPONENT_RATIO,
          );
          expect(contrastRatio(colors.warning, colors.surface)).toBeGreaterThanOrEqual(
            WCAG_UI_COMPONENT_RATIO,
          );
          expect(contrastRatio(colors.heroActionText, colors.heroActionBg)).toBeGreaterThanOrEqual(
            WCAG_NORMAL_TEXT_RATIO,
          );
          expect(contrastRatio(colors.heroActionBg, colors.surface)).toBeGreaterThanOrEqual(
            WCAG_UI_COMPONENT_RATIO,
          );
          expect(
            contrastRatio(colors.scrimActionText, colors.scrimActionBg),
          ).toBeGreaterThanOrEqual(WCAG_NORMAL_TEXT_RATIO);
          for (const key of TIER_COLOR_KEYS) {
            const swatch = theme.tierColors[key];
            expect(contrastRatio(swatch.text, swatch.background)).toBeGreaterThanOrEqual(minText);
            expect(contrastRatio(swatch.border, colors.surface)).toBeGreaterThanOrEqual(
              WCAG_UI_COMPONENT_RATIO,
            );
          }
          for (const key of RATING_TIER_KEYS) {
            const swatch = theme.ratingTierColors[key];
            expect(contrastRatio(swatch.text, swatch.background)).toBeGreaterThanOrEqual(minText);
            expect(contrastRatio(swatch.border, colors.surface)).toBeGreaterThanOrEqual(
              WCAG_UI_COMPONENT_RATIO,
            );
            expect(contrastRatio(swatch.dot, colors.surface)).toBeGreaterThanOrEqual(
              WCAG_UI_COMPONENT_RATIO,
            );
          }
        }
      }
    }
  });

  test('secondary text stays readable on the panels and overlays that render it', () => {
    for (const mode of ['dark', 'light'] as const) {
      for (const darkSurface of DARK_SURFACES) {
        for (const lightSurface of LIGHT_SURFACES) {
          for (const accent of ACCENTS) {
            for (const highContrast of HIGH_CONTRAST_OPTIONS) {
              const { colors } = resolveTheme({
                mode,
                systemColorScheme: mode,
                darkSurface,
                lightSurface,
                accent,
                highContrast,
                largeTextScale: 'default',
              });
              for (const background of [
                colors.surface,
                colors.surfaceRaised,
                colors.surfaceOverlay,
                colors.sheetBackground,
                colors.metricPanelBg,
                colors.bannerBg,
              ]) {
                expect(contrastRatio(colors.muted, background)).toBeGreaterThanOrEqual(
                  WCAG_NORMAL_TEXT_RATIO,
                );
              }
            }
          }
        }
      }
    }
  });

  test('rating tier key constants expose 7 rated tiers plus unrated', () => {
    expect(RATED_TIER_KEYS).toEqual([
      'absoluteCinema',
      'awesome',
      'great',
      'good',
      'regular',
      'bad',
      'garbage',
    ]);
    expect(RATING_TIER_KEYS).toEqual([...RATED_TIER_KEYS, 'unrated']);
  });
});
