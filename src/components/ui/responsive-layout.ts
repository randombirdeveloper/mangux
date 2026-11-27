import { useWindowDimensions } from 'react-native';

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
}

const MAX_CONTENT_WIDTH = 1200;

export function computeResponsiveLayout(windowWidth: number): ResponsiveLayoutMetrics {
  const safeWidth = Math.max(320, windowWidth);
  const breakpoint: ResponsiveBreakpoint =
    safeWidth >= 1024 ? 'desktop' : safeWidth >= 768 ? 'tablet' : 'mobile';
  const isWide = breakpoint !== 'mobile';
  const isDesktop = breakpoint === 'desktop';
  const contentWidth = Math.min(safeWidth, MAX_CONTENT_WIDTH);
  const horizontalInset = breakpoint === 'desktop' ? 32 : breakpoint === 'tablet' ? 24 : 20;
  const heroHeight = breakpoint === 'desktop' ? 404 : breakpoint === 'tablet' ? 352 : 288;
  const compactHeroHeight = breakpoint === 'desktop' ? 310 : breakpoint === 'tablet' ? 276 : 224;
  const shelfCardWidth = breakpoint === 'desktop' ? 156 : breakpoint === 'tablet' ? 140 : 112;
  const resumeCardWidth =
    breakpoint === 'desktop'
      ? 348
      : breakpoint === 'tablet'
        ? 320
        : Math.max(240, contentWidth - horizontalInset * 2 - 24);
  const quickLaunchColumns: 1 | 3 = isWide ? 3 : 1;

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
  };
}

export function useResponsiveLayout(): ResponsiveLayoutMetrics {
  const { width } = useWindowDimensions();
  return computeResponsiveLayout(width);
}
