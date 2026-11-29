import Ionicons from '@expo/vector-icons/Ionicons';
import { useState, type ReactElement, type ReactNode } from 'react';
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

import type { IoniconName } from './brand-mark';

export interface TextInputProps {
  readonly label: string;
  readonly value: string;
  readonly onChangeText: (text: string) => void;
  readonly placeholder?: string;
  readonly error?: string | null;
  readonly hint?: string;
  readonly secureTextEntry?: boolean;
  readonly showPasswordToggle?: boolean;
  readonly hideLabel?: boolean;
  readonly leftIconName?: IoniconName;
  readonly rightSlot?: ReactNode;
  readonly multiline?: boolean;
  readonly numberOfLines?: number;
  readonly maxLength?: number;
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
  showPasswordToggle = false,
  hideLabel = false,
  leftIconName,
  rightSlot,
  multiline = false,
  numberOfLines = 1,
  maxLength,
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
  const { colors, spacing, typography, highContrast } = useTheme();
  const [focused, setFocused] = useState(false);
  const [revealed, setRevealed] = useState(false);

  const hasError = error !== null && error.length > 0;
  const borderColor = hasError
    ? colors.danger
    : focused
      ? highContrast
        ? colors.focus
        : colors.accentText
      : highContrast
        ? colors.border
        : colors.borderSubtle;

  const isSecure = secureTextEntry && !revealed;

  return (
    <View style={[styles.wrapper, { gap: 6 }, style]}>
      {!hideLabel ? (
        <Text
          style={{
            color: colors.text,
            fontSize: typography.label.fontSize,
            lineHeight: typography.label.lineHeight,
            fontWeight: '700',
          }}
        >
          {label}
        </Text>
      ) : null}
      <View
        style={[
          styles.inputRow,
          {
            backgroundColor: colors.surfaceRaised,
            borderColor,
            borderWidth: focused || highContrast ? 2 : 1,
            borderRadius: 12,
            minHeight: multiline ? 70 : 47,
            paddingHorizontal: 12,
            paddingVertical: multiline ? 10 : 0,
            alignItems: multiline ? 'flex-start' : 'center',
            gap: 9,
          },
        ]}
      >
        {leftIconName !== undefined ? (
          <Ionicons
            name={leftIconName}
            size={20}
            color={focused ? colors.accentText : colors.muted}
            style={multiline ? { marginTop: 2 } : undefined}
          />
        ) : null}
        <RnTextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={colors.muted}
          secureTextEntry={isSecure}
          multiline={multiline}
          numberOfLines={multiline ? numberOfLines : 1}
          {...(maxLength !== undefined ? { maxLength } : {})}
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
              minHeight: multiline ? 54 : MIN_TOUCH_TARGET,
              textAlignVertical: multiline ? 'top' : 'center',
            },
          ]}
        />
        {clearable && value.length > 0 && editable ? (
          <Pressable
            onPress={() => onChangeText('')}
            accessibilityRole="button"
            accessibilityLabel={t('a11y.clearInput')}
            style={styles.inlineButton}
          >
            <Ionicons name="close-circle" size={18} color={colors.muted} />
          </Pressable>
        ) : null}
        {secureTextEntry && showPasswordToggle ? (
          <Pressable
            onPress={() => setRevealed((prev) => !prev)}
            accessibilityRole="button"
            accessibilityLabel={t('a11y.toggleSwitch', { label })}
            accessibilityState={{ checked: revealed }}
            style={styles.inlineButton}
          >
            <Ionicons
              name={revealed ? 'eye-off-outline' : 'eye-outline'}
              size={20}
              color={colors.muted}
            />
          </Pressable>
        ) : null}
        {rightSlot !== undefined ? <View>{rightSlot}</View> : null}
      </View>
      {hasError ? (
        <Text
          accessibilityRole="alert"
          style={{
            color: colors.danger,
            fontSize: typography.micro.fontSize,
            lineHeight: typography.micro.lineHeight,
          }}
        >
          {error}
        </Text>
      ) : hint !== undefined ? (
        <Text
          style={{
            color: colors.muted,
            fontSize: typography.micro.fontSize,
            lineHeight: typography.micro.lineHeight,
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
  },
  input: {
    flex: 1,
    minWidth: 0,
  },
  inlineButton: {
    minWidth: 36,
    minHeight: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
