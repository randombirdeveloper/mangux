jest.mock('react-native', () => ({
  useWindowDimensions: jest.fn(),
}));

import { computeResponsiveLayout } from './responsive-layout';

describe('responsive content bounds', () => {
  test.each([240, 280, 320, 360, 390, 430, 767, 768, 1024, 1280, 1920])(
    'cards fit inside the padded content at width %s for every text scale',
    (width) => {
      for (const textScale of [1, 1.15, 1.3, 2]) {
        const layout = computeResponsiveLayout(width, textScale);
        const available = layout.contentWidth - layout.horizontalInset * 2;
        const occupied =
          layout.gridCardWidth * layout.gridColumns + layout.gridGap * (layout.gridColumns - 1);

        expect(layout.contentWidth).toBeLessThanOrEqual(width);
        expect(layout.contentWidth).toBeLessThanOrEqual(layout.maxContentWidth);
        expect(layout.gridColumns).toBeGreaterThanOrEqual(1);
        expect(layout.gridColumns).toBeLessThanOrEqual(6);
        expect(layout.gridCardWidth).toBeGreaterThan(0);
        expect(occupied).toBeCloseTo(available, 8);
        expect(layout.resumeCardWidth).toBeLessThanOrEqual(available);
        if (layout.gridColumns > 1) {
          expect(layout.gridCardWidth).toBeGreaterThanOrEqual(132 * textScale);
        }
      }
    },
  );

  test('large text reduces columns instead of overflowing a narrow screen', () => {
    const normal = computeResponsiveLayout(320);
    const large = computeResponsiveLayout(320, 1.3);

    expect(large.gridColumns).toBeLessThan(normal.gridColumns);
    expect(large.gridCardWidth).toBeGreaterThan(normal.gridCardWidth);
  });

  test('desktop grids use the content bound instead of stretching posters with the window', () => {
    const desktop = computeResponsiveLayout(1280);
    const wideDesktop = computeResponsiveLayout(2560);

    expect(wideDesktop.gridCardWidth).toBe(desktop.gridCardWidth);
    expect(wideDesktop.gridColumns).toBe(desktop.gridColumns);
  });

  test.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])(
    'invalid window measurement %s keeps finite usable metrics',
    (width) => {
      const layout = computeResponsiveLayout(width);

      expect(Number.isFinite(layout.gridCardWidth)).toBe(true);
      expect(layout.gridCardWidth).toBeGreaterThan(0);
      expect(layout.resumeCardWidth).toBeGreaterThan(0);
    },
  );
});
