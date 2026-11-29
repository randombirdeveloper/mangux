import { useEffect, useRef, type ReactElement } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/theme';

export interface ToastProps {
  readonly visible: boolean;
  readonly message: string;
  readonly actionLabel?: string;
  readonly onAction?: () => void;
  readonly onDismiss: () => void;
  readonly durationMs?: number;
  readonly testID?: string;
}

const DEFAULT_DURATION_MS = 4500;
const MIN_TOUCH_TARGET = 44;

export function Toast({
  visible,
  message,
  actionLabel,
  onAction,
  onDismiss,
  durationMs = DEFAULT_DURATION_MS,
  testID,
}: ToastProps): ReactElement | null {
  const { colors, radii, spacing, typography, reduceMotion, highContrast } = useTheme();
  const insets = useSafeAreaInsets();
  const onDismissRef = useRef(onDismiss);
  onDismissRef.current = onDismiss;

  const opacity = useSharedValue(reduceMotion ? 1 : 0);
  const translateY = useSharedValue(reduceMotion ? 0 : 16);

  useEffect(() => {
    if (!visible) {
      cancelAnimation(opacity);
      cancelAnimation(translateY);
      opacity.value = reduceMotion ? 1 : 0;
      translateY.value = reduceMotion ? 0 : 16;
      return;
    }

    if (reduceMotion) {
      opacity.value = 1;
      translateY.value = 0;
    } else {
      opacity.value = withTiming(1, { duration: 180 });
      translateY.value = withTiming(0, { duration: 180 });
    }

    if (durationMs <= 0) {
      return;
    }

    const timer = setTimeout(() => {
      onDismissRef.current();
    }, durationMs);

    return () => {
      clearTimeout(timer);
      cancelAnimation(opacity);
      cancelAnimation(translateY);
    };
  }, [visible, message, durationMs, opacity, translateY, reduceMotion]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: translateY.value }],
  }));

  if (!visible) {
    return null;
  }

  const content = (
    <View
      testID={testID}
      accessibilityLiveRegion="polite"
      style={[
        styles.toastCard,
        {
          backgroundColor: colors.surfaceOverlay,
          borderColor: highContrast ? colors.focus : colors.borderSubtle,
          borderWidth: highContrast ? 2 : 1,
          borderRadius: radii.lg,
          paddingHorizontal: spacing.md,
          paddingVertical: spacing.sm,
          gap: spacing.sm,
        },
      ]}
    >
      <Text
        style={[
          styles.message,
          {
            color: colors.text,
            fontSize: typography.body.fontSize,
            lineHeight: typography.body.lineHeight,
          },
        ]}
      >
        {message}
      </Text>
      {actionLabel !== undefined && onAction !== undefined ? (
        <Pressable
          onPress={onAction}
          accessibilityRole="button"
          accessibilityLabel={actionLabel}
          testID={testID !== undefined ? `${testID}-action` : undefined}
          style={[
            styles.actionButton,
            {
              paddingHorizontal: spacing.sm,
              borderRadius: radii.sm,
            },
          ]}
        >
          <Text
            style={{
              color: colors.accentText,
              fontSize: typography.bodyStrong.fontSize,
              lineHeight: typography.bodyStrong.lineHeight,
              fontWeight: typography.bodyStrong.fontWeight,
            }}
          >
            {actionLabel}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );

  return (
    <View
      pointerEvents="box-none"
      accessibilityLiveRegion="polite"
      style={[
        styles.wrapper,
        {
          bottom: Math.max(insets.bottom, spacing.md) + spacing.xs,
          left: spacing.md,
          right: spacing.md,
        },
      ]}
    >
      {reduceMotion ? content : <Animated.View style={animatedStyle}>{content}</Animated.View>}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    zIndex: 50,
  },
  toastCard: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    ...(Platform.OS === 'android'
      ? {
          elevation: 6,
        }
      : {
          shadowColor: '#000000',
          shadowOpacity: 0.25,
          shadowRadius: 8,
          shadowOffset: { width: 0, height: 4 },
        }),
  },
  message: {
    flex: 1,
    minWidth: '60%',
  },
  actionButton: {
    maxWidth: '100%',
    minHeight: MIN_TOUCH_TARGET,
    minWidth: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
