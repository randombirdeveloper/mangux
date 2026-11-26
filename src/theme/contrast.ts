export interface RgbColor {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

const HEX_SHORT_LENGTH = 3;
const HEX_LONG_LENGTH = 6;

export function parseHexColor(hex: string): RgbColor {
  const cleaned = hex.trim().replace(/^#/, '');
  let normalized = cleaned;
  if (cleaned.length === HEX_SHORT_LENGTH) {
    normalized = cleaned
      .split('')
      .map((ch) => ch + ch)
      .join('');
  }
  if (normalized.length !== HEX_LONG_LENGTH || !/^[0-9a-fA-F]{6}$/.test(normalized)) {
    throw new Error(`Invalid hex color: ${hex}`);
  }
  const r = Number.parseInt(normalized.slice(0, 2), 16);
  const g = Number.parseInt(normalized.slice(2, 4), 16);
  const b = Number.parseInt(normalized.slice(4, 6), 16);
  return { r, g, b };
}

function linearizeChannel(channel255: number): number {
  const srgb = channel255 / 255;
  if (srgb <= 0.04045) {
    return srgb / 12.92;
  }
  return Math.pow((srgb + 0.055) / 1.055, 2.4);
}

export function relativeLuminance(hex: string): number {
  const { r, g, b } = parseHexColor(hex);
  const rLin = linearizeChannel(r);
  const gLin = linearizeChannel(g);
  const bLin = linearizeChannel(b);
  return 0.2126 * rLin + 0.7152 * gLin + 0.0722 * bLin;
}

export function contrastRatio(foregroundHex: string, backgroundHex: string): number {
  const lumA = relativeLuminance(foregroundHex);
  const lumB = relativeLuminance(backgroundHex);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

export const WCAG_NORMAL_TEXT_RATIO = 4.5;
export const WCAG_UI_COMPONENT_RATIO = 3.0;
export const WCAG_HIGH_CONTRAST_TEXT_RATIO = 7.0;

export function meetsWcagNormalText(foregroundHex: string, backgroundHex: string): boolean {
  return contrastRatio(foregroundHex, backgroundHex) >= WCAG_NORMAL_TEXT_RATIO;
}

export function meetsWcagUiComponent(foregroundHex: string, backgroundHex: string): boolean {
  return contrastRatio(foregroundHex, backgroundHex) >= WCAG_UI_COMPONENT_RATIO;
}
