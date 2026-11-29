import type { PressableStateCallbackType } from 'react-native';

import type { AccentColor, DarkSurface, LightSurface, ThemeMode } from '@/types';

export type ResolvedThemeMode = 'dark' | 'light';
export type ResolvedSurface = DarkSurface | LightSurface;
export type ReduceMotionPreference = 'system' | 'on' | 'off';
export type LargeTextScale = 'default' | 'large' | 'extraLarge';
export type TierColorKey =
  | 'crimson'
  | 'coral'
  | 'amber'
  | 'emerald'
  | 'sky'
  | 'indigo'
  | 'violet'
  | 'slate';

export const TIER_COLOR_KEYS: readonly TierColorKey[] = [
  'crimson',
  'coral',
  'amber',
  'emerald',
  'sky',
  'indigo',
  'violet',
  'slate',
];

export interface TierSwatchToken {
  readonly background: string;
  readonly text: string;
  readonly border: string;
}

export type TierColorPalette = Readonly<Record<TierColorKey, TierSwatchToken>>;

export type RatingTierKey =
  | 'absoluteCinema'
  | 'awesome'
  | 'great'
  | 'good'
  | 'regular'
  | 'bad'
  | 'garbage'
  | 'unrated';

export const RATING_TIER_KEYS: readonly RatingTierKey[] = [
  'absoluteCinema',
  'awesome',
  'great',
  'good',
  'regular',
  'bad',
  'garbage',
  'unrated',
];

export const RATED_TIER_KEYS: readonly Exclude<RatingTierKey, 'unrated'>[] = [
  'absoluteCinema',
  'awesome',
  'great',
  'good',
  'regular',
  'bad',
  'garbage',
];

export interface RatingTierSwatchToken {
  readonly background: string;
  readonly text: string;
  readonly border: string;
  readonly dot: string;
}

export type RatingTierPalette = Readonly<Record<RatingTierKey, RatingTierSwatchToken>>;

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
  readonly borderSubtle: string;
  readonly borderHover: string;
  readonly surfaceHover: string;
  readonly accent: string;
  readonly accentText: string;
  readonly onAccent: string;
  readonly focus: string;
  readonly danger: string;
  readonly success: string;
  readonly warning: string;
  readonly accentSoft: string;
  readonly accentSoftBorder: string;
  readonly tabBar: string;
  readonly tabBarBorder: string;
  readonly dangerSoft: string;
  readonly dangerSoftBorder: string;
  readonly successSoft: string;
  readonly successSoftBorder: string;
  readonly warningSoft: string;
  readonly heroActionBg: string;
  readonly heroActionText: string;
  readonly scrimActionBg: string;
  readonly scrimActionText: string;
  readonly heroFallbackBg: string;
  readonly heroFallbackWarm: string;
  readonly heroFallbackCool: string;
  readonly progressTrack: string;
  readonly sheetBackground: string;
  readonly sheetBorder: string;
  readonly bannerBg: string;
  readonly bannerBorder: string;
  readonly pillOverlayBg: string;
  readonly switchTrackOff: string;
  readonly switchThumb: string;
  readonly metricPanelBg: string;
  readonly metricPanelBorder: string;
  readonly chartColors: readonly [string, string, string, string, string, string];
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
  readonly letterSpacing?: number;
}

export interface ThemeTypographyTokens {
  readonly display: TypographyScaleToken;
  readonly headline: TypographyScaleToken;
  readonly headlineMedium: TypographyScaleToken;
  readonly title: TypographyScaleToken;
  readonly sectionTitle: TypographyScaleToken;
  readonly subtitle: TypographyScaleToken;
  readonly body: TypographyScaleToken;
  readonly bodyStrong: TypographyScaleToken;
  readonly caption: TypographyScaleToken;
  readonly micro: TypographyScaleToken;
  readonly label: TypographyScaleToken;
  readonly eyebrow: TypographyScaleToken;
}

export interface ResolvedTheme {
  readonly mode: ResolvedThemeMode;
  readonly surfaceKey: ResolvedSurface;
  readonly accentKey: AccentColor;
  readonly highContrast: boolean;
  readonly textScale: LargeTextScale;
  readonly textScaleMultiplier: number;
  readonly colors: ThemeColorTokens;
  readonly tierColors: TierColorPalette;
  readonly ratingTierColors: RatingTierPalette;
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
  readonly borderSubtle: string;
  readonly danger: string;
  readonly success: string;
  readonly warning: string;
  readonly tabBar: string;
  readonly tabBarBorder: string;
  readonly dangerSoft: string;
  readonly dangerSoftBorder: string;
  readonly successSoft: string;
  readonly successSoftBorder: string;
  readonly warningSoft: string;
  readonly progressTrack: string;
  readonly sheetBackground: string;
  readonly sheetBorder: string;
  readonly bannerBg: string;
  readonly bannerBorder: string;
  readonly switchTrackOff: string;
  readonly switchThumb: string;
  readonly metricPanelBg: string;
  readonly metricPanelBorder: string;
}

interface AccentPalette {
  readonly accent: string;
  readonly accentText: string;
  readonly onAccent: string;
  readonly focus: string;
  readonly accentSoft: string;
  readonly accentSoftBorder: string;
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
    surfaceRaised: '#15151B',
    surfaceOverlay: '#1B1B22',
    text: '#F7F4F4',
    muted: '#AAA8B3',
    border: '#6C6A78',
    borderSubtle: '#2B2A34',
    danger: '#FF6B7A',
    success: '#8CDBB8',
    warning: '#FFC780',
    tabBar: '#111015',
    tabBarBorder: '#2A2631',
    dangerSoft: '#21131A',
    dangerSoftBorder: '#49232F',
    successSoft: '#142A23',
    successSoftBorder: '#294638',
    warningSoft: '#302319',
    progressTrack: '#3C343E',
    sheetBackground: '#151219',
    sheetBorder: '#433747',
    bannerBg: '#1A161F',
    bannerBorder: '#3B2F40',
    switchTrackOff: '#3B3844',
    switchThumb: '#E0DBE3',
    metricPanelBg: '#221827',
    metricPanelBorder: '#4A3549',
  },
  graphite: {
    surface: '#20232B',
    surfaceRaised: '#2B2F3A',
    surfaceOverlay: '#333845',
    text: '#F7F8FA',
    muted: '#B4BCCB',
    border: '#7A8399',
    borderSubtle: '#323643',
    danger: '#FF7A87',
    success: '#5EEAD4',
    warning: '#FCD34D',
    tabBar: '#1A1C23',
    tabBarBorder: '#323643',
    dangerSoft: '#341D26',
    dangerSoftBorder: '#5C3140',
    successSoft: '#1A3530',
    successSoftBorder: '#2D544C',
    warningSoft: '#3A2E1B',
    progressTrack: '#3D4250',
    sheetBackground: '#232630',
    sheetBorder: '#3D4252',
    bannerBg: '#262A36',
    bannerBorder: '#3B4152',
    switchTrackOff: '#464B5B',
    switchThumb: '#E5E8F0',
    metricPanelBg: '#272B38',
    metricPanelBorder: '#454B60',
  },
};

const DARK_SURFACES_HIGH_CONTRAST: Readonly<Record<DarkSurface, SurfacePalette>> = {
  black: {
    surface: '#0B0B0F',
    surfaceRaised: '#13131A',
    surfaceOverlay: '#1A1A22',
    text: '#FFFFFF',
    muted: '#D6DBE6',
    border: '#9BA5BA',
    borderSubtle: '#9BA5BA',
    danger: '#FF8A96',
    success: '#6EE7B7',
    warning: '#FDE047',
    tabBar: '#0B0B0F',
    tabBarBorder: '#9BA5BA',
    dangerSoft: '#2A121C',
    dangerSoftBorder: '#FF8A96',
    successSoft: '#102C22',
    successSoftBorder: '#6EE7B7',
    warningSoft: '#2F260E',
    progressTrack: '#4A4E5D',
    sheetBackground: '#13131A',
    sheetBorder: '#9BA5BA',
    bannerBg: '#16161F',
    bannerBorder: '#9BA5BA',
    switchTrackOff: '#4B5060',
    switchThumb: '#FFFFFF',
    metricPanelBg: '#1B1824',
    metricPanelBorder: '#9BA5BA',
  },
  graphite: {
    surface: '#20232B',
    surfaceRaised: '#292D37',
    surfaceOverlay: '#313643',
    text: '#FFFFFF',
    muted: '#E0E5EF',
    border: '#A9B3C7',
    borderSubtle: '#A9B3C7',
    danger: '#FF949F',
    success: '#7FFFD4',
    warning: '#FEF08A',
    tabBar: '#20232B',
    tabBarBorder: '#A9B3C7',
    dangerSoft: '#381B25',
    dangerSoftBorder: '#FF949F',
    successSoft: '#16352E',
    successSoftBorder: '#7FFFD4',
    warningSoft: '#3B3014',
    progressTrack: '#52586A',
    sheetBackground: '#262A34',
    sheetBorder: '#A9B3C7',
    bannerBg: '#292D37',
    bannerBorder: '#A9B3C7',
    switchTrackOff: '#555C6E',
    switchThumb: '#FFFFFF',
    metricPanelBg: '#292D3A',
    metricPanelBorder: '#A9B3C7',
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
    borderSubtle: '#CFD8E3',
    danger: '#B91C1C',
    success: '#15803D',
    warning: '#9A5B04',
    tabBar: '#F7FAFD',
    tabBarBorder: '#CFD8E3',
    dangerSoft: '#FEE2E2',
    dangerSoftBorder: '#FCA5A5',
    successSoft: '#DCFCE7',
    successSoftBorder: '#86EFAC',
    warningSoft: '#FEF3C7',
    progressTrack: '#D8E0EA',
    sheetBackground: '#FFFFFF',
    sheetBorder: '#CFD8E3',
    bannerBg: '#F1F5F9',
    bannerBorder: '#CBD5E1',
    switchTrackOff: '#CBD5E1',
    switchThumb: '#FFFFFF',
    metricPanelBg: '#F5F8FC',
    metricPanelBorder: '#CBD5E1',
  },
  light: {
    surface: '#FFFFFF',
    surfaceRaised: '#F3F6FA',
    surfaceOverlay: '#E7EDF5',
    text: '#10141C',
    muted: '#475264',
    border: '#6E7B91',
    borderSubtle: '#D6DEE8',
    danger: '#B91C1C',
    success: '#15803D',
    warning: '#9A5B04',
    tabBar: '#FFFFFF',
    tabBarBorder: '#D6DEE8',
    dangerSoft: '#FEE2E2',
    dangerSoftBorder: '#FCA5A5',
    successSoft: '#DCFCE7',
    successSoftBorder: '#86EFAC',
    warningSoft: '#FEF3C7',
    progressTrack: '#DCE4EE',
    sheetBackground: '#FFFFFF',
    sheetBorder: '#D6DEE8',
    bannerBg: '#F3F6FA',
    bannerBorder: '#D6DEE8',
    switchTrackOff: '#CBD5E1',
    switchThumb: '#FFFFFF',
    metricPanelBg: '#F3F6FA',
    metricPanelBorder: '#D6DEE8',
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
    borderSubtle: '#445064',
    danger: '#991B1B',
    success: '#14532D',
    warning: '#78350F',
    tabBar: '#EEF3F8',
    tabBarBorder: '#445064',
    dangerSoft: '#FECACA',
    dangerSoftBorder: '#991B1B',
    successSoft: '#BBF7D0',
    successSoftBorder: '#14532D',
    warningSoft: '#FDE68A',
    progressTrack: '#CBD5E1',
    sheetBackground: '#FFFFFF',
    sheetBorder: '#445064',
    bannerBg: '#F2F5F9',
    bannerBorder: '#445064',
    switchTrackOff: '#94A3B8',
    switchThumb: '#FFFFFF',
    metricPanelBg: '#F2F5F9',
    metricPanelBorder: '#445064',
  },
  light: {
    surface: '#FFFFFF',
    surfaceRaised: '#F2F5F9',
    surfaceOverlay: '#E2E8F0',
    text: '#05070A',
    muted: '#252E3B',
    border: '#445064',
    borderSubtle: '#445064',
    danger: '#991B1B',
    success: '#14532D',
    warning: '#78350F',
    tabBar: '#FFFFFF',
    tabBarBorder: '#445064',
    dangerSoft: '#FECACA',
    dangerSoftBorder: '#991B1B',
    successSoft: '#BBF7D0',
    successSoftBorder: '#14532D',
    warningSoft: '#FDE68A',
    progressTrack: '#CBD5E1',
    sheetBackground: '#FFFFFF',
    sheetBorder: '#445064',
    bannerBg: '#F2F5F9',
    bannerBorder: '#445064',
    switchTrackOff: '#94A3B8',
    switchThumb: '#FFFFFF',
    metricPanelBg: '#F2F5F9',
    metricPanelBorder: '#445064',
  },
};

const DARK_ACCENTS: Readonly<Record<AccentColor, AccentPalette>> = {
  red: {
    accent: '#D72D4C',
    accentText: '#FF8B9E',
    onAccent: '#FFFFFF',
    focus: '#FF8B9E',
    accentSoft: '#331B26',
    accentSoftBorder: '#5C3443',
  },
  blue: {
    accent: '#2563EB',
    accentText: '#7FB5FF',
    onAccent: '#FFFFFF',
    focus: '#93C5FD',
    accentSoft: '#1C2A44',
    accentSoftBorder: '#2E4A7D',
  },
  cyan: {
    accent: '#22D3EE',
    accentText: '#67E8F9',
    onAccent: '#071318',
    focus: '#A5F3FC',
    accentSoft: '#14303A',
    accentSoftBorder: '#235B6E',
  },
  orange: {
    accent: '#FB923C',
    accentText: '#FDBA74',
    onAccent: '#140B03',
    focus: '#FED7AA',
    accentSoft: '#3A2416',
    accentSoftBorder: '#663D22',
  },
};

const DARK_ACCENTS_HIGH_CONTRAST: Readonly<Record<AccentColor, AccentPalette>> = {
  red: {
    accent: '#E11D48',
    accentText: '#FF9AA5',
    onAccent: '#FFFFFF',
    focus: '#FFB3BC',
    accentSoft: '#331B26',
    accentSoftBorder: '#FFB3BC',
  },
  blue: {
    accent: '#1D4ED8',
    accentText: '#93C5FD',
    onAccent: '#FFFFFF',
    focus: '#BFDBFE',
    accentSoft: '#1C2A44',
    accentSoftBorder: '#BFDBFE',
  },
  cyan: {
    accent: '#38E0F8',
    accentText: '#A5F3FC',
    onAccent: '#040B0F',
    focus: '#CFFAFE',
    accentSoft: '#14303A',
    accentSoftBorder: '#CFFAFE',
  },
  orange: {
    accent: '#FDBA74',
    accentText: '#FED7AA',
    onAccent: '#0F0702',
    focus: '#FFEDD5',
    accentSoft: '#3A2416',
    accentSoftBorder: '#FFEDD5',
  },
};

const LIGHT_ACCENTS: Readonly<Record<AccentColor, AccentPalette>> = {
  red: {
    accent: '#C81E32',
    accentText: '#B41A2C',
    onAccent: '#FFFFFF',
    focus: '#9F1224',
    accentSoft: '#FDE8EC',
    accentSoftBorder: '#F5B5C1',
  },
  blue: {
    accent: '#1D4ED8',
    accentText: '#1E40AF',
    onAccent: '#FFFFFF',
    focus: '#1E3A8A',
    accentSoft: '#E8F0FE',
    accentSoftBorder: '#A9C7FA',
  },
  cyan: {
    accent: '#0E7490',
    accentText: '#155E75',
    onAccent: '#FFFFFF',
    focus: '#164E63',
    accentSoft: '#E2F6FA',
    accentSoftBorder: '#97D9E8',
  },
  orange: {
    accent: '#C2410C',
    accentText: '#9A3412',
    onAccent: '#FFFFFF',
    focus: '#7C2D12',
    accentSoft: '#FFF0E5',
    accentSoftBorder: '#F7C29B',
  },
};

const LIGHT_ACCENTS_HIGH_CONTRAST: Readonly<Record<AccentColor, AccentPalette>> = {
  red: {
    accent: '#9F1224',
    accentText: '#881322',
    onAccent: '#FFFFFF',
    focus: '#700F1B',
    accentSoft: '#FDE8EC',
    accentSoftBorder: '#881322',
  },
  blue: {
    accent: '#1E3A8A',
    accentText: '#172554',
    onAccent: '#FFFFFF',
    focus: '#172554',
    accentSoft: '#E8F0FE',
    accentSoftBorder: '#172554',
  },
  cyan: {
    accent: '#155E75',
    accentText: '#164E63',
    onAccent: '#FFFFFF',
    focus: '#083344',
    accentSoft: '#E2F6FA',
    accentSoftBorder: '#164E63',
  },
  orange: {
    accent: '#9A3412',
    accentText: '#7C2D12',
    onAccent: '#FFFFFF',
    focus: '#431407',
    accentSoft: '#FFF0E5',
    accentSoftBorder: '#7C2D12',
  },
};

const DARK_TIER_COLORS: TierColorPalette = {
  crimson: {
    background: '#4E2433',
    text: '#FF92A6',
    border: '#FF92A6',
  },
  coral: {
    background: '#492D28',
    text: '#FFB185',
    border: '#FFB185',
  },
  amber: {
    background: '#473A28',
    text: '#F7D485',
    border: '#F7D485',
  },
  emerald: {
    background: '#254235',
    text: '#91DAB7',
    border: '#91DAB7',
  },
  sky: {
    background: '#1D374A',
    text: '#8ED5FA',
    border: '#8ED5FA',
  },
  indigo: {
    background: '#303651',
    text: '#A8B5F6',
    border: '#A8B5F6',
  },
  violet: {
    background: '#3B284E',
    text: '#D4AEFA',
    border: '#D4AEFA',
  },
  slate: {
    background: '#2B3240',
    text: '#CBD5E1',
    border: '#CBD5E1',
  },
};

const DARK_TIER_COLORS_HIGH_CONTRAST: TierColorPalette = {
  crimson: {
    background: '#991B2B',
    text: '#FFFFFF',
    border: '#FCA5A5',
  },
  coral: {
    background: '#9A3412',
    text: '#FFFFFF',
    border: '#FDBA74',
  },
  amber: {
    background: '#FDE047',
    text: '#05070A',
    border: '#FEF08A',
  },
  emerald: {
    background: '#065F46',
    text: '#FFFFFF',
    border: '#6EE7B7',
  },
  sky: {
    background: '#075985',
    text: '#FFFFFF',
    border: '#7DD3FC',
  },
  indigo: {
    background: '#3730A3',
    text: '#FFFFFF',
    border: '#A5B4FC',
  },
  violet: {
    background: '#5B21B6',
    text: '#FFFFFF',
    border: '#C4B5FD',
  },
  slate: {
    background: '#1E293B',
    text: '#FFFFFF',
    border: '#CBD5E1',
  },
};

const LIGHT_TIER_COLORS: TierColorPalette = {
  crimson: {
    background: '#FEE2E2',
    text: '#881322',
    border: '#DC2626',
  },
  coral: {
    background: '#FFEDD5',
    text: '#9A3412',
    border: '#EA580C',
  },
  amber: {
    background: '#FEF3C7',
    text: '#78350F',
    border: '#B45309',
  },
  emerald: {
    background: '#D1FAE5',
    text: '#065F46',
    border: '#047857',
  },
  sky: {
    background: '#E0F2FE',
    text: '#075985',
    border: '#0369A1',
  },
  indigo: {
    background: '#E0E7FF',
    text: '#312E81',
    border: '#4338CA',
  },
  violet: {
    background: '#EDE9FE',
    text: '#4C1D95',
    border: '#6D28D9',
  },
  slate: {
    background: '#E2E8F0',
    text: '#1E293B',
    border: '#475569',
  },
};

const LIGHT_TIER_COLORS_HIGH_CONTRAST: TierColorPalette = {
  crimson: {
    background: '#FECACA',
    text: '#5E0B15',
    border: '#991B1B',
  },
  coral: {
    background: '#FED7AA',
    text: '#5C1D09',
    border: '#9A3412',
  },
  amber: {
    background: '#FDE68A',
    text: '#451A03',
    border: '#78350F',
  },
  emerald: {
    background: '#A7F3D0',
    text: '#064E3B',
    border: '#065F46',
  },
  sky: {
    background: '#BAE6FD',
    text: '#0C4A6E',
    border: '#075985',
  },
  indigo: {
    background: '#C7D2FE',
    text: '#1E1B4B',
    border: '#312E81',
  },
  violet: {
    background: '#DDD6FE',
    text: '#2E1065',
    border: '#4C1D95',
  },
  slate: {
    background: '#CBD5E1',
    text: '#0F172A',
    border: '#334155',
  },
};

const DARK_RATING_TIER_COLORS: RatingTierPalette = {
  absoluteCinema: {
    background: '#1D64C8',
    text: '#FFFFFF',
    border: '#60A5FA',
    dot: '#58A6FF',
  },
  awesome: {
    background: '#1F5E34',
    text: '#FFFFFF',
    border: '#47B568',
    dot: '#3DA85C',
  },
  great: {
    background: '#54B865',
    text: '#08140B',
    border: '#7AD689',
    dot: '#54B865',
  },
  good: {
    background: '#F4D35E',
    text: '#141004',
    border: '#FCE588',
    dot: '#F4D35E',
  },
  regular: {
    background: '#E5953A',
    text: '#160C02',
    border: '#F5B76E',
    dot: '#E5953A',
  },
  bad: {
    background: '#C93B34',
    text: '#FFFFFF',
    border: '#F87171',
    dot: '#EF5350',
  },
  garbage: {
    background: '#6D3B8E',
    text: '#FFFFFF',
    border: '#C084FC',
    dot: '#A66DD4',
  },
  unrated: {
    background: '#252832',
    text: '#B4BCCB',
    border: '#7A8399',
    dot: '#8E97AD',
  },
};

const DARK_RATING_TIER_COLORS_HIGH_CONTRAST: RatingTierPalette = {
  absoluteCinema: {
    background: '#0E448A',
    text: '#FFFFFF',
    border: '#93C5FD',
    dot: '#79B8FF',
  },
  awesome: {
    background: '#154C28',
    text: '#FFFFFF',
    border: '#86EFAC',
    dot: '#5CC97A',
  },
  great: {
    background: '#65C975',
    text: '#050E07',
    border: '#A7F3B5',
    dot: '#65C975',
  },
  good: {
    background: '#F9DF74',
    text: '#0B0802',
    border: '#FEF08A',
    dot: '#F9DF74',
  },
  regular: {
    background: '#F0A44B',
    text: '#0D0701',
    border: '#FED7AA',
    dot: '#F0A44B',
  },
  bad: {
    background: '#9E1C17',
    text: '#FFFFFF',
    border: '#FCA5A5',
    dot: '#FF706B',
  },
  garbage: {
    background: '#58297A',
    text: '#FFFFFF',
    border: '#D8B4FE',
    dot: '#BE8AF0',
  },
  unrated: {
    background: '#1B1E26',
    text: '#E5EAF2',
    border: '#A9B3C7',
    dot: '#B8C1D4',
  },
};

const LIGHT_RATING_TIER_COLORS: RatingTierPalette = {
  absoluteCinema: {
    background: '#1D64C8',
    text: '#FFFFFF',
    border: '#134896',
    dot: '#1D64C8',
  },
  awesome: {
    background: '#1F5E34',
    text: '#FFFFFF',
    border: '#144324',
    dot: '#1F5E34',
  },
  great: {
    background: '#54B865',
    text: '#08140B',
    border: '#1E7A32',
    dot: '#25853B',
  },
  good: {
    background: '#F4D35E',
    text: '#141004',
    border: '#8A6500',
    dot: '#9E7400',
  },
  regular: {
    background: '#E5953A',
    text: '#160C02',
    border: '#9A4D06',
    dot: '#B55D08',
  },
  bad: {
    background: '#C93B34',
    text: '#FFFFFF',
    border: '#991B1B',
    dot: '#C93B34',
  },
  garbage: {
    background: '#6D3B8E',
    text: '#FFFFFF',
    border: '#4F256B',
    dot: '#6D3B8E',
  },
  unrated: {
    background: '#DCE3EC',
    text: '#334155',
    border: '#64748B',
    dot: '#64748B',
  },
};

const LIGHT_RATING_TIER_COLORS_HIGH_CONTRAST: RatingTierPalette = {
  absoluteCinema: {
    background: '#0E448A',
    text: '#FFFFFF',
    border: '#0A3166',
    dot: '#0E448A',
  },
  awesome: {
    background: '#134424',
    text: '#FFFFFF',
    border: '#0C2E18',
    dot: '#134424',
  },
  great: {
    background: '#6ED07E',
    text: '#040A05',
    border: '#145924',
    dot: '#1A6E2D',
  },
  good: {
    background: '#F7DA6B',
    text: '#0A0801',
    border: '#6B4D00',
    dot: '#7D5B00',
  },
  regular: {
    background: '#ED9E42',
    text: '#0B0501',
    border: '#7A3A04',
    dot: '#914605',
  },
  bad: {
    background: '#991B1B',
    text: '#FFFFFF',
    border: '#701111',
    dot: '#991B1B',
  },
  garbage: {
    background: '#532473',
    text: '#FFFFFF',
    border: '#3B1754',
    dot: '#532473',
  },
  unrated: {
    background: '#CBD5E1',
    text: '#0F172A',
    border: '#445064',
    dot: '#445064',
  },
};

const DARK_CHART_COLORS: readonly [string, string, string, string, string, string] = [
  '#FF8B9E',
  '#C9A8F0',
  '#FFBD85',
  '#8CDBB8',
  '#A8B5F6',
  '#8ED5FA',
];

const LIGHT_CHART_COLORS: readonly [string, string, string, string, string, string] = [
  '#C81E32',
  '#6D28D9',
  '#C2410C',
  '#15803D',
  '#1D4ED8',
  '#0E7490',
];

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
    headline: {
      fontSize: scaleFont(36, multiplier),
      lineHeight: scaleFont(40, multiplier),
      fontWeight: '700',
      letterSpacing: -1.4,
    },
    headlineMedium: {
      fontSize: scaleFont(31, multiplier),
      lineHeight: scaleFont(35, multiplier),
      fontWeight: '700',
    },
    title: {
      fontSize: scaleFont(22, multiplier),
      lineHeight: scaleFont(28, multiplier),
      fontWeight: '700',
    },
    sectionTitle: {
      fontSize: scaleFont(20, multiplier),
      lineHeight: scaleFont(24, multiplier),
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
    micro: {
      fontSize: scaleFont(12, multiplier),
      lineHeight: scaleFont(16, multiplier),
      fontWeight: '400',
    },
    label: {
      fontSize: scaleFont(12, multiplier),
      lineHeight: scaleFont(16, multiplier),
      fontWeight: '600',
    },
    eyebrow: {
      fontSize: scaleFont(11, multiplier),
      lineHeight: scaleFont(14, multiplier),
      fontWeight: '700',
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

export function isPressableHovered(state: PressableStateCallbackType): boolean {
  return Reflect.get(state, 'hovered') === true;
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

  const tierColors =
    resolvedMode === 'dark'
      ? input.highContrast
        ? DARK_TIER_COLORS_HIGH_CONTRAST
        : DARK_TIER_COLORS
      : input.highContrast
        ? LIGHT_TIER_COLORS_HIGH_CONTRAST
        : LIGHT_TIER_COLORS;

  const ratingTierColors =
    resolvedMode === 'dark'
      ? input.highContrast
        ? DARK_RATING_TIER_COLORS_HIGH_CONTRAST
        : DARK_RATING_TIER_COLORS
      : input.highContrast
        ? LIGHT_RATING_TIER_COLORS_HIGH_CONTRAST
        : LIGHT_RATING_TIER_COLORS;

  const multiplier = getTextScaleMultiplier(input.largeTextScale);

  const borderHover = input.highContrast
    ? accentPalette.focus
    : resolvedMode === 'dark'
      ? 'rgba(255, 255, 255, 0.24)'
      : 'rgba(16, 20, 28, 0.22)';
  const surfaceHover = input.highContrast
    ? surfacePalette.surfaceOverlay
    : resolvedMode === 'dark'
      ? 'rgba(255, 255, 255, 0.06)'
      : 'rgba(16, 20, 28, 0.05)';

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
      scrim: 'rgba(0, 0, 0, 0.78)',
      onScrim: '#FFFFFF',
      onScrimMuted: '#E5E7EB',
      text: surfacePalette.text,
      muted: surfacePalette.muted,
      border: surfacePalette.border,
      borderSubtle: surfacePalette.borderSubtle,
      borderHover,
      surfaceHover,
      accent: accentPalette.accent,
      accentText: accentPalette.accentText,
      onAccent: accentPalette.onAccent,
      focus: accentPalette.focus,
      danger: surfacePalette.danger,
      success: surfacePalette.success,
      warning: surfacePalette.warning,
      accentSoft: accentPalette.accentSoft,
      accentSoftBorder: accentPalette.accentSoftBorder,
      tabBar: surfacePalette.tabBar,
      tabBarBorder: surfacePalette.tabBarBorder,
      dangerSoft: surfacePalette.dangerSoft,
      dangerSoftBorder: surfacePalette.dangerSoftBorder,
      successSoft: surfacePalette.successSoft,
      successSoftBorder: surfacePalette.successSoftBorder,
      warningSoft: surfacePalette.warningSoft,
      heroActionBg: resolvedMode === 'dark' ? '#F6EDED' : '#26131C',
      heroActionText: resolvedMode === 'dark' ? '#26131C' : '#F6EDED',
      scrimActionBg: '#F6EDED',
      scrimActionText: '#26131C',
      heroFallbackBg: resolvedMode === 'dark' ? '#1B1522' : '#EEF2F8',
      heroFallbackWarm: resolvedMode === 'dark' ? '#A14E3A' : '#E39A8A',
      heroFallbackCool: resolvedMode === 'dark' ? '#1E4251' : '#8AB8CC',
      progressTrack: surfacePalette.progressTrack,
      sheetBackground: surfacePalette.sheetBackground,
      sheetBorder: surfacePalette.sheetBorder,
      bannerBg: surfacePalette.bannerBg,
      bannerBorder: surfacePalette.bannerBorder,
      pillOverlayBg:
        resolvedMode === 'dark' ? 'rgba(20, 18, 26, 0.85)' : 'rgba(16, 20, 28, 0.84)',
      switchTrackOff: surfacePalette.switchTrackOff,
      switchThumb: surfacePalette.switchThumb,
      metricPanelBg: surfacePalette.metricPanelBg,
      metricPanelBorder: surfacePalette.metricPanelBorder,
      chartColors: resolvedMode === 'dark' ? DARK_CHART_COLORS : LIGHT_CHART_COLORS,
    },
    tierColors,
    ratingTierColors,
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
