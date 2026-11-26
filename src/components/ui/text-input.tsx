import { useState, type ReactElement } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput as RnTextInput,
  View,
  type KeyboardTypeOptions,
  type ReturnKeyTypeOptions,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useTranslation } from 'react-i18next';

import { useTheme } from '@/theme';

export interface TextInputProps {
  readonly label: string;
  readonly value: string;
  readonly onChangeText: (text: string) => void;
  readonly placeholder?: string;
  readonly error?: string | null;
  readonly hint?: string;
  readonly secureTextEntry?: boolean;
  readonly multiline?: boolean;
  readonly numberOfLines?: number;
  readonly editable?: boolean;
  readonly clearable?: boolean;
  readonly autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  readonly autoCorrect?: boolean;
  readonly keyboardType?: KeyboardTypeOptions;
  readonly returnKeyType?: ReturnKeyTypeOptions;
  readonly onSubmitEditing?: () => void;
  readonly accessibilityLabel?: string;
  readonly testID?: string;
  readonly style?: StyleProp<ViewStyle>;
}

const MIN_TOUCH_TARGET = 44;

export function TextInput({
  label,
  value,
  onChangeText,
  placeholder,
  error = null,
  hint,
  secureTextEntry = false,
  multiline = false,
  numberOfLines = 1,
  editable = true,
  clearable = false,
  autoCapitalize = 'sentences',
  autoCorrect = true,
  keyboardType = 'default',
  returnKeyType = 'done',
  onSubmitEditing,
  accessibilityLabel,
  testID,
  style,
}: TextInputProps): ReactElement {
  const { t } = useTranslation('common');
  const { colors, radii, spacing, typography, highContrast } = useTheme();
  const [focused, setFocused] = useState(false);

  const hasError = error !== null && error.length > 0;
  const borderColor = hasError
    ? colors.danger
    : focused
      ? colors.focus
      : colors.border;

  return (
    <View style={[styles.wrapper, { gap: spacing.xxs }, style]}>
      <Text
        style={{
          color: colors.text,
          fontSize: typography.bodyStrong.fontSize,
          lineHeight: typography.bodyStrong.lineHeight,
          fontWeight: typography.bodyStrong.fontWeight,
        }}
      >
        {label}
      </Text>
      <View
        style={[
          styles.inputRow,
          {
            backgroundColor: colors.surfaceRaised,
            borderColor,
            borderWidth: focused || highContrast ? 2 : 1,
            borderRadius: radii.md,
            minHeight: MIN_TOUCH_TARGET,
            paddingHorizontal: spacing.sm,
          },
        ]}
      >
        <RnTextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={colors.muted}
          secureTextEntry={secureTextEntry}
          multiline={multiline}
          numberOfLines={multiline ? numberOfLines : 1}
          editable={editable}
          autoCapitalize={autoCapitalize}
          autoCorrect={autoCorrect}
          keyboardType={keyboardType}
          returnKeyType={returnKeyType}
          onSubmitEditing={onSubmitEditing}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          accessibilityLabel={accessibilityLabel ?? label}
          testID={testID}
          style={[
            styles.input,
            {
              color: colors.text,
              fontSize: typography.body.fontSize,
              lineHeight: typography.body.lineHeight,
              paddingVertical: spacing.xs,
              minHeight: multiline ? MIN_TOUCH_TARGET * 2 : MIN_TOUCH_TARGET,
              textAlignVertical: multiline ? 'top' : 'center',
            },
          ]}
        />
        {clearable && value.length > 0 && editable ? (
          <Pressable
            onPress={() => onChangeText('')}
            accessibilityRole="button"
            accessibilityLabel={t('a11y.clearInput')}
            style={styles.clearButton}
          >
            <Text
              style={{
                color: colors.muted,
                fontSize: typography.bodyStrong.fontSize,
                fontWeight: typography.bodyStrong.fontWeight,
              }}
            >
              ×
            </Text>
          </Pressable>
        ) : null}
      </View>
      {hasError ? (
        <Text
          accessibilityRole="alert"
          style={{
            color: colors.danger,
            fontSize: typography.caption.fontSize,
            lineHeight: typography.caption.lineHeight,
          }}
        >
          {error}
        </Text>
      ) : hint !== undefined ? (
        <Text
          style={{
            color: colors.muted,
            fontSize: typography.caption.fontSize,
            lineHeight: typography.caption.lineHeight,
          }}
        >
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    width: '100%',
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  input: {
    flex: 1,
  },
  clearButton: {
    minWidth: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
