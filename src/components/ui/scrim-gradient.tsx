import type { ReactElement } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { DARK_SURFACE_HEX, useTheme } from '@/theme';

export type ScrimGradientVariant = 'hero' | 'detail' | 'card' | 'spotlight';

export interface ScrimGradientProps {
  readonly variant?: ScrimGradientVariant | undefined;
  readonly surfaceColor?: string | undefined;
  readonly style?: StyleProp<ViewStyle> | undefined;
}

export function ScrimGradient({
  variant = 'hero',
  surfaceColor,
  style,
}: ScrimGradientProps): ReactElement {
  const { colors } = useTheme();
  const baseColor =
    surfaceColor ?? (variant === 'detail' ? colors.surface : DARK_SURFACE_HEX.black);

  if (variant === 'card') {
    return (
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, style]}>
        <View style={[styles.band, { height: '55%', backgroundColor: baseColor, opacity: 0.25 }]} />
        <View style={[styles.band, { height: '30%', backgroundColor: baseColor, opacity: 0.65 }]} />
      </View>
    );
  }

  if (variant === 'detail') {
    return (
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, style]}>
        <View style={[styles.topBand, { height: '24%', backgroundColor: baseColor, opacity: 0.28 }]} />
        <View style={[styles.band, { height: '72%', backgroundColor: baseColor, opacity: 0.16 }]} />
        <View style={[styles.band, { height: '50%', backgroundColor: baseColor, opacity: 0.48 }]} />
        <View style={[styles.band, { height: '30%', backgroundColor: baseColor, opacity: 0.84 }]} />
        <View style={[styles.band, { height: '14%', backgroundColor: baseColor, opacity: 0.98 }]} />
      </View>
    );
  }

  if (variant === 'spotlight') {
    return (
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, style]}>
        <View style={[styles.topBand, { height: '24%', backgroundColor: baseColor, opacity: 0.22 }]} />
        <View style={[styles.leftBand, { width: '72%', backgroundColor: baseColor, opacity: 0.28 }]} />
        <View style={[styles.leftBand, { width: '54%', backgroundColor: baseColor, opacity: 0.52 }]} />
        <View style={[styles.leftBand, { width: '36%', backgroundColor: baseColor, opacity: 0.72 }]} />
        <View style={[styles.band, { height: '58%', backgroundColor: baseColor, opacity: 0.22 }]} />
        <View style={[styles.band, { height: '32%', backgroundColor: baseColor, opacity: 0.56 }]} />
        <View style={[styles.band, { height: '16%', backgroundColor: baseColor, opacity: 0.88 }]} />
      </View>
    );
  }

  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, style]}>
      <View style={[styles.topBand, { height: '28%', backgroundColor: baseColor, opacity: 0.26 }]} />
      <View style={[styles.band, { height: '74%', backgroundColor: baseColor, opacity: 0.18 }]} />
      <View style={[styles.band, { height: '52%', backgroundColor: baseColor, opacity: 0.45 }]} />
      <View style={[styles.band, { height: '32%', backgroundColor: baseColor, opacity: 0.78 }]} />
      <View style={[styles.band, { height: '14%', backgroundColor: baseColor, opacity: 0.96 }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  topBand: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  leftBand: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
  },
  band: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
  },
});
