import type { AccentColor, DarkSurface, LightSurface, ThemeMode } from '@/types';

export type ResolvedThemeMode = 'dark' | 'light';
export type ResolvedSurface = DarkSurface | LightSurface;
export type ReduceMotionPreference = 'system' | 'on' | 'off';
export type LargeTextScale = 'default' | 'large' | 'extraLarge';

export interface ThemeColorTokens {
  readonly surface: string;
  readonly surfaceRaised: string;
  readonly surfaceOverlay: string;
  readonly scrim: string;
  readonly onScrim: string;
  readonly onScrimMuted: string;
  readonly text: string;
  readonly muted: string;
  readonly border: string;
  readonly accent: string;
  readonly accentText: string;
  readonly onAccent: string;
  readonly focus: string;
  readonly danger: string;
  readonly success: string;
  readonly warning: string;
}

export interface ThemeSpacingTokens {
  readonly xxs: number;
  readonly xs: number;
  readonly sm: number;
  readonly md: number;
  readonly lg: number;
  readonly xl: number;
  readonly xxl: number;
}

export interface ThemeRadiiTokens {
  readonly xs: number;
  readonly sm: number;
  readonly md: number;
  readonly lg: number;
  readonly xl: number;
  readonly pill: number;
}

export interface TypographyScaleToken {
  readonly fontSize: number;
  readonly lineHeight: number;
  readonly fontWeight: '400' | '500' | '600' | '700';
}

export interface ThemeTypographyTokens {
  readonly display: TypographyScaleToken;
  readonly title: TypographyScaleToken;
  readonly subtitle: TypographyScaleToken;
  readonly body: TypographyScaleToken;
  readonly bodyStrong: TypographyScaleToken;
  readonly caption: TypographyScaleToken;
  readonly label: TypographyScaleToken;
}

export interface ResolvedTheme {
  readonly mode: ResolvedThemeMode;
  readonly surfaceKey: ResolvedSurface;
  readonly accentKey: AccentColor;
  readonly highContrast: boolean;
  readonly textScale: LargeTextScale;
  readonly textScaleMultiplier: number;
  readonly colors: ThemeColorTokens;
  readonly spacing: ThemeSpacingTokens;
  readonly radii: ThemeRadiiTokens;
  readonly typography: ThemeTypographyTokens;
}

export interface ThemeResolutionInput {
  readonly mode: ThemeMode;
  readonly systemColorScheme: ResolvedThemeMode;
  readonly darkSurface: DarkSurface;
  readonly lightSurface: LightSurface;
  readonly accent: AccentColor;
  readonly highContrast: boolean;
  readonly largeTextScale: LargeTextScale;
}

interface SurfacePalette {
  readonly surface: string;
  readonly surfaceRaised: string;
  readonly surfaceOverlay: string;
  readonly text: string;
  readonly muted: string;
  readonly border: string;
  readonly danger: string;
  readonly success: string;
  readonly warning: string;
}

interface AccentPalette {
  readonly accent: string;
  readonly accentText: string;
  readonly onAccent: string;
  readonly focus: string;
}

export const DARK_SURFACE_HEX: Readonly<Record<DarkSurface, string>> = {
  black: '#0B0B0F',
  graphite: '#20232B',
};

export const LIGHT_SURFACE_HEX: Readonly<Record<LightSurface, string>> = {
  cloud: '#EEF3F8',
  light: '#FFFFFF',
};

const DARK_SURFACES: Readonly<Record<DarkSurface, SurfacePalette>> = {
  black: {
    surface: '#0B0B0F',
    surfaceRaised: '#16171F',
    surfaceOverlay: '#1E202B',
    text: '#F7F8FA',
    muted: '#A7AEBD',
    border: '#666D7E',
    danger: '#FF6B7A',
    success: '#4ADE80',
    warning: '#FBBF24',
  },
  graphite: {
    surface: '#20232B',
    surfaceRaised: '#2B2F3A',
    surfaceOverlay: '#333845',
    text: '#F7F8FA',
    muted: '#B4BCCB',
    border: '#7A8399',
    danger: '#FF7A87',
    success: '#5EEAD4',
    warning: '#FCD34D',
  },
};

const DARK_SURFACES_HIGH_CONTRAST: Readonly<Record<DarkSurface, SurfacePalette>> = {
  black: {
    surface: '#0B0B0F',
    surfaceRaised: '#14151C',
    surfaceOverlay: '#1C1E28',
    text: '#FFFFFF',
    muted: '#D6DBE6',
    border: '#9BA5BA',
    danger: '#FF8A96',
    success: '#6EE7B7',
    warning: '#FDE047',
  },
  graphite: {
    surface: '#20232B',
    surfaceRaised: '#292D37',
    surfaceOverlay: '#313643',
    text: '#FFFFFF',
    muted: '#E0E5EF',
    border: '#A9B3C7',
    danger: '#FF949F',
    success: '#7FFFD4',
    warning: '#FEF08A',
  },
};

const LIGHT_SURFACES: Readonly<Record<LightSurface, SurfacePalette>> = {
  cloud: {
    surface: '#EEF3F8',
    surfaceRaised: '#FFFFFF',
    surfaceOverlay: '#E2E9F2',
    text: '#10141C',
    muted: '#475264',
    border: '#6B788E',
    danger: '#B91C1C',
    success: '#15803D',
    warning: '#9A5B04',
  },
  light: {
    surface: '#FFFFFF',
    surfaceRaised: '#F3F6FA',
    surfaceOverlay: '#E7EDF5',
    text: '#10141C',
    muted: '#475264',
    border: '#6E7B91',
    danger: '#B91C1C',
    success: '#15803D',
    warning: '#9A5B04',
  },
};

const LIGHT_SURFACES_HIGH_CONTRAST: Readonly<Record<LightSurface, SurfacePalette>> = {
  cloud: {
    surface: '#EEF3F8',
    surfaceRaised: '#FFFFFF',
    surfaceOverlay: '#DCE5F0',
    text: '#05070A',
    muted: '#252E3B',
    border: '#445064',
    danger: '#991B1B',
    success: '#14532D',
    warning: '#78350F',
  },
  light: {
    surface: '#FFFFFF',
    surfaceRaised: '#F2F5F9',
    surfaceOverlay: '#E2E8F0',
    text: '#05070A',
    muted: '#252E3B',
    border: '#445064',
    danger: '#991B1B',
    success: '#14532D',
    warning: '#78350F',
  },
};

const DARK_ACCENTS: Readonly<Record<AccentColor, AccentPalette>> = {
  red: {
    accent: '#D92638',
    accentText: '#FF7A88',
    onAccent: '#FFFFFF',
    focus: '#FF8A96',
  },
  blue: {
    accent: '#2563EB',
    accentText: '#7FB5FF',
    onAccent: '#FFFFFF',
    focus: '#93C5FD',
  },
  cyan: {
    accent: '#22D3EE',
    accentText: '#67E8F9',
    onAccent: '#071318',
    focus: '#A5F3FC',
  },
  orange: {
    accent: '#FB923C',
    accentText: '#FDBA74',
    onAccent: '#140B03',
    focus: '#FED7AA',
  },
};

const DARK_ACCENTS_HIGH_CONTRAST: Readonly<Record<AccentColor, AccentPalette>> = {
  red: {
    accent: '#E11D48',
    accentText: '#FF9AA5',
    onAccent: '#FFFFFF',
    focus: '#FFB3BC',
  },
  blue: {
    accent: '#1D4ED8',
    accentText: '#93C5FD',
    onAccent: '#FFFFFF',
    focus: '#BFDBFE',
  },
  cyan: {
    accent: '#38E0F8',
    accentText: '#A5F3FC',
    onAccent: '#040B0F',
    focus: '#CFFAFE',
  },
  orange: {
    accent: '#FDBA74',
    accentText: '#FED7AA',
    onAccent: '#0F0702',
    focus: '#FFEDD5',
  },
};

const LIGHT_ACCENTS: Readonly<Record<AccentColor, AccentPalette>> = {
  red: {
    accent: '#C81E32',
    accentText: '#B41A2C',
    onAccent: '#FFFFFF',
    focus: '#9F1224',
  },
  blue: {
    accent: '#1D4ED8',
    accentText: '#1E40AF',
    onAccent: '#FFFFFF',
    focus: '#1E3A8A',
  },
  cyan: {
    accent: '#0E7490',
    accentText: '#155E75',
    onAccent: '#FFFFFF',
    focus: '#164E63',
  },
  orange: {
    accent: '#C2410C',
    accentText: '#9A3412',
    onAccent: '#FFFFFF',
    focus: '#7C2D12',
  },
};

const LIGHT_ACCENTS_HIGH_CONTRAST: Readonly<Record<AccentColor, AccentPalette>> = {
  red: {
    accent: '#9F1224',
    accentText: '#881322',
    onAccent: '#FFFFFF',
    focus: '#700F1B',
  },
  blue: {
    accent: '#1E3A8A',
    accentText: '#172554',
    onAccent: '#FFFFFF',
    focus: '#172554',
  },
  cyan: {
    accent: '#155E75',
    accentText: '#164E63',
    onAccent: '#FFFFFF',
    focus: '#083344',
  },
  orange: {
    accent: '#9A3412',
    accentText: '#7C2D12',
    onAccent: '#FFFFFF',
    focus: '#431407',
  },
};

export const THEME_SPACING: ThemeSpacingTokens = {
  xxs: 4,
  xs: 8,
  sm: 12,
  md: 16,
  lg: 20,
  xl: 24,
  xxl: 32,
};

export const THEME_RADII: ThemeRadiiTokens = {
  xs: 6,
  sm: 10,
  md: 14,
  lg: 18,
  xl: 24,
  pill: 999,
};

export const TEXT_SCALE_MULTIPLIERS: Readonly<Record<LargeTextScale, number>> = {
  default: 1,
  large: 1.15,
  extraLarge: 1.3,
};

export function getTextScaleMultiplier(scale: LargeTextScale): number {
  return TEXT_SCALE_MULTIPLIERS[scale];
}

function scaleFont(base: number, multiplier: number): number {
  return Math.round(base * multiplier);
}

export function buildTypographyTokens(multiplier: number): ThemeTypographyTokens {
  return {
    display: {
      fontSize: scaleFont(28, multiplier),
      lineHeight: scaleFont(34, multiplier),
      fontWeight: '700',
    },
    title: {
      fontSize: scaleFont(22, multiplier),
      lineHeight: scaleFont(28, multiplier),
      fontWeight: '700',
    },
    subtitle: {
      fontSize: scaleFont(17, multiplier),
      lineHeight: scaleFont(23, multiplier),
      fontWeight: '600',
    },
    body: {
      fontSize: scaleFont(15, multiplier),
      lineHeight: scaleFont(22, multiplier),
      fontWeight: '400',
    },
    bodyStrong: {
      fontSize: scaleFont(15, multiplier),
      lineHeight: scaleFont(22, multiplier),
      fontWeight: '600',
    },
    caption: {
      fontSize: scaleFont(13, multiplier),
      lineHeight: scaleFont(18, multiplier),
      fontWeight: '400',
    },
    label: {
      fontSize: scaleFont(12, multiplier),
      lineHeight: scaleFont(16, multiplier),
      fontWeight: '600',
    },
  };
}

export function resolveThemeMode(
  mode: ThemeMode,
  systemColorScheme: ResolvedThemeMode,
): ResolvedThemeMode {
  if (mode === 'system') {
    return systemColorScheme;
  }
  return mode;
}

export function resolveReduceMotion(
  preference: ReduceMotionPreference,
  systemReduceMotion: boolean,
): boolean {
  if (preference === 'on') {
    return true;
  }
  if (preference === 'off') {
    return false;
  }
  return systemReduceMotion;
}

export function resolveTheme(input: ThemeResolutionInput): ResolvedTheme {
  const resolvedMode = resolveThemeMode(input.mode, input.systemColorScheme);
  const surfaceKey: ResolvedSurface =
    resolvedMode === 'dark' ? input.darkSurface : input.lightSurface;

  const surfacePalette =
    resolvedMode === 'dark'
      ? input.highContrast
        ? DARK_SURFACES_HIGH_CONTRAST[input.darkSurface]
        : DARK_SURFACES[input.darkSurface]
      : input.highContrast
        ? LIGHT_SURFACES_HIGH_CONTRAST[input.lightSurface]
        : LIGHT_SURFACES[input.lightSurface];

  const accentPalette =
    resolvedMode === 'dark'
      ? input.highContrast
        ? DARK_ACCENTS_HIGH_CONTRAST[input.accent]
        : DARK_ACCENTS[input.accent]
      : input.highContrast
        ? LIGHT_ACCENTS_HIGH_CONTRAST[input.accent]
        : LIGHT_ACCENTS[input.accent];

  const multiplier = getTextScaleMultiplier(input.largeTextScale);

  return {
    mode: resolvedMode,
    surfaceKey,
    accentKey: input.accent,
    highContrast: input.highContrast,
    textScale: input.largeTextScale,
    textScaleMultiplier: multiplier,
    colors: {
      surface: surfacePalette.surface,
      surfaceRaised: surfacePalette.surfaceRaised,
      surfaceOverlay: surfacePalette.surfaceOverlay,
      scrim: 'rgba(11, 11, 15, 0.72)',
      onScrim: '#FFFFFF',
      onScrimMuted: '#E5E7EB',
      text: surfacePalette.text,
      muted: surfacePalette.muted,
      border: surfacePalette.border,
      accent: accentPalette.accent,
      accentText: accentPalette.accentText,
      onAccent: accentPalette.onAccent,
      focus: accentPalette.focus,
      danger: surfacePalette.danger,
      success: surfacePalette.success,
      warning: surfacePalette.warning,
    },
    spacing: THEME_SPACING,
    radii: THEME_RADII,
    typography: buildTypographyTokens(multiplier),
  };
}

export const DEFAULT_THEME_RESOLUTION_INPUT: ThemeResolutionInput = {
  mode: 'dark',
  systemColorScheme: 'dark',
  darkSurface: 'black',
  lightSurface: 'light',
  accent: 'red',
  highContrast: false,
  largeTextScale: 'default',
};

export const DEFAULT_THEME: ResolvedTheme = resolveTheme(DEFAULT_THEME_RESOLUTION_INPUT);
