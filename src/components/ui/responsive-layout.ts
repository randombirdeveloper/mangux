import { useWindowDimensions } from 'react-native';

import { THEME_SPACING } from '@/theme/tokens';

export type ResponsiveBreakpoint = 'mobile' | 'tablet' | 'desktop';

export interface ResponsiveLayoutMetrics {
  readonly windowWidth: number;
  readonly breakpoint: ResponsiveBreakpoint;
  readonly isWide: boolean;
  readonly isDesktop: boolean;
  readonly maxContentWidth: number;
  readonly contentWidth: number;
  readonly horizontalInset: number;
  readonly heroHeight: number;
  readonly compactHeroHeight: number;
  readonly shelfCardWidth: number;
  readonly resumeCardWidth: number;
  readonly quickLaunchColumns: 1 | 3;
  readonly gridColumns: number;
  readonly gridCardWidth: number;
  readonly gridGap: number;
}

const MAX_CONTENT_WIDTH = 1200;

export function computeResponsiveLayout(
  windowWidth: number,
  textScaleMultiplier = 1,
): ResponsiveLayoutMetrics {
  const safeWidth = Number.isFinite(windowWidth) ? Math.max(1, windowWidth) : 320;
  const breakpoint: ResponsiveBreakpoint =
    safeWidth >= 1024 ? 'desktop' : safeWidth >= 768 ? 'tablet' : 'mobile';
  const isWide = breakpoint !== 'mobile';
  const isDesktop = breakpoint === 'desktop';
  const contentWidth = Math.min(safeWidth, MAX_CONTENT_WIDTH);
  const horizontalInset = Math.min(
    breakpoint === 'desktop'
      ? THEME_SPACING.xxl
      : breakpoint === 'tablet'
        ? THEME_SPACING.xl
        : THEME_SPACING.lg,
    contentWidth / 4,
  );
  const heroHeight = breakpoint === 'desktop' ? 404 : breakpoint === 'tablet' ? 352 : 288;
  const compactHeroHeight = breakpoint === 'desktop' ? 310 : breakpoint === 'tablet' ? 276 : 224;
  const shelfCardWidth = breakpoint === 'desktop' ? 156 : breakpoint === 'tablet' ? 140 : 112;
  const resumeCardWidth =
    breakpoint === 'desktop'
      ? 348
      : breakpoint === 'tablet'
        ? 320
        : Math.max(1, contentWidth - horizontalInset * 2 - THEME_SPACING.xl);
  const quickLaunchColumns: 1 | 3 = isWide ? 3 : 1;
  const gridGap = THEME_SPACING.sm;
  const gridWidth = contentWidth - horizontalInset * 2;
  const textScale = Number.isFinite(textScaleMultiplier) ? Math.max(1, textScaleMultiplier) : 1;
  const fittingColumns = Math.max(1, Math.floor((gridWidth + gridGap) / (132 * textScale + gridGap)));
  const gridColumns = Math.min(
    6,
    fittingColumns,
    Math.max(2, Math.floor((gridWidth + gridGap) / (170 * textScale + gridGap))),
  );
  const gridCardWidth = (gridWidth - gridGap * (gridColumns - 1)) / gridColumns;

  return {
    windowWidth: safeWidth,
    breakpoint,
    isWide,
    isDesktop,
    maxContentWidth: MAX_CONTENT_WIDTH,
    contentWidth,
    horizontalInset,
    heroHeight,
    compactHeroHeight,
    shelfCardWidth,
    resumeCardWidth,
    quickLaunchColumns,
    gridColumns,
    gridCardWidth,
    gridGap,
  };
}

export function useResponsiveLayout(textScaleMultiplier = 1): ResponsiveLayoutMetrics {
  const { width, fontScale } = useWindowDimensions();
  return computeResponsiveLayout(width, textScaleMultiplier * fontScale);
}
