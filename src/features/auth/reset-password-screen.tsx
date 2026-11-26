import { useState, type ReactElement } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { HeadBar } from '@/components/head-bar';
import { Button, EmptyState, ErrorBanner, TextInput } from '@/components/ui';
import { useTheme } from '@/theme';

import { useAuth } from './use-auth';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 8;

export interface ResetPasswordScreenProps {
  readonly mode?: 'request' | 'update';
  readonly redirectTo?: string;
  readonly onBackToSignIn?: () => void;
  readonly onPasswordUpdated?: () => void;
  readonly onBack?: () => void;
}

export function ResetPasswordScreen({
  mode = 'request',
  redirectTo,
  onBackToSignIn,
  onPasswordUpdated,
  onBack,
}: ResetPasswordScreenProps): ReactElement {
  const { t } = useTranslation(['auth', 'common', 'errors']);
  const { colors, spacing, typography } = useTheme();
  const { lastAuthError, requestPasswordReset, updatePassword, clearAuthError } = useAuth();

  const [emailInput, setEmailInput] = useState('');
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [updated, setUpdated] = useState(false);

  const handleRequestReset = async (): Promise<void> => {
    clearAuthError();
    const trimmedEmail = emailInput.trim();
    if (trimmedEmail.length === 0) {
      setEmailError(t('auth:validation.emailRequired'));
      return;
    }
    if (!EMAIL_PATTERN.test(trimmedEmail)) {
      setEmailError(t('auth:validation.emailInvalid'));
      return;
    }
    setEmailError(null);
    setSubmitting(true);
    try {
      const result = await requestPasswordReset(trimmedEmail, redirectTo);
      if (result.ok) {
        setSent(true);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdatePassword = async (): Promise<void> => {
    clearAuthError();
    let hasError = false;
    if (newPasswordInput.length === 0) {
      setPasswordError(t('auth:validation.passwordRequired'));
      hasError = true;
    } else if (newPasswordInput.length < MIN_PASSWORD_LENGTH) {
      setPasswordError(t('auth:validation.passwordTooShort'));
      hasError = true;
    } else {
      setPasswordError(null);
    }

    if (confirmPasswordInput !== newPasswordInput) {
      setConfirmError(t('auth:validation.passwordsDoNotMatch'));
      hasError = true;
    } else {
      setConfirmError(null);
    }

    if (hasError) {
      return;
    }

    setSubmitting(true);
    try {
      const result = await updatePassword(newPasswordInput);
      if (result.ok) {
        setUpdated(true);
        if (onPasswordUpdated !== undefined) {
          onPasswordUpdated();
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  const errorBannerText =
    lastAuthError !== null
      ? lastAuthError.kind === 'network'
        ? t('errors:network')
        : lastAuthError.kind === 'reauthRequired'
          ? t('errors:reauthRequired')
          : lastAuthError.kind === 'rateLimited'
            ? t('errors:rateLimited')
            : t('errors:unknown')
      : null;

  return (
    <View style={[styles.container, { backgroundColor: colors.surface }]}>
      <HeadBar
        title={t('auth:resetPassword.title')}
        showBack={onBack !== undefined}
        {...(onBack !== undefined ? { onBack } : {})}
      />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            { padding: spacing.md, gap: spacing.md },
          ]}
          keyboardShouldPersistTaps="handled"
        >
          {errorBannerText !== null ? (
            <ErrorBanner
              message={errorBannerText}
              tone="danger"
              onDismiss={clearAuthError}
              testID="reset-password-error-banner"
            />
          ) : null}

          {mode === 'request' && sent ? (
            <EmptyState
              title={t('auth:resetPassword.sentTitle')}
              description={t('auth:resetPassword.sentBody')}
              {...(onBackToSignIn !== undefined
                ? {
                    primaryAction: {
                      label: t('auth:callback.backToSignIn'),
                      onPress: onBackToSignIn,
                    },
                  }
                : {})}
              testID="reset-password-sent"
            />
          ) : null}

          {mode === 'request' && !sent ? (
            <>
              <Text
                style={{
                  color: colors.muted,
                  fontSize: typography.body.fontSize,
                  lineHeight: typography.body.lineHeight,
                }}
              >
                {t('auth:resetPassword.subtitle')}
              </Text>

              <TextInput
                label={t('auth:signIn.emailLabel')}
                value={emailInput}
                onChangeText={(text) => {
                  setEmailInput(text);
                  if (emailError !== null) {
                    setEmailError(null);
                  }
                }}
                placeholder={t('auth:signIn.emailPlaceholder')}
                error={emailError}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                returnKeyType="done"
                onSubmitEditing={() => {
                  void handleRequestReset();
                }}
                testID="reset-password-email-input"
              />

              <Button
                label={t('auth:resetPassword.submit')}
                onPress={() => {
                  void handleRequestReset();
                }}
                loading={submitting}
                fullWidth
                testID="reset-password-submit"
              />

              {onBackToSignIn !== undefined ? (
                <Button
                  label={t('auth:callback.backToSignIn')}
                  onPress={onBackToSignIn}
                  variant="ghost"
                  fullWidth
                  testID="reset-password-back-sign-in"
                />
              ) : null}
            </>
          ) : null}

          {mode === 'update' && updated ? (
            <EmptyState
              title={t('auth:callback.success')}
              {...(onBackToSignIn !== undefined
                ? {
                    primaryAction: {
                      label: t('auth:callback.backToSignIn'),
                      onPress: onBackToSignIn,
                    },
                  }
                : {})}
              testID="reset-password-updated"
            />
          ) : null}

          {mode === 'update' && !updated ? (
            <>
              <TextInput
                label={t('auth:resetPassword.newPasswordLabel')}
                value={newPasswordInput}
                onChangeText={(text) => {
                  setNewPasswordInput(text);
                  if (passwordError !== null) {
                    setPasswordError(null);
                  }
                }}
                placeholder={t('auth:signUp.passwordPlaceholder')}
                error={passwordError}
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="next"
                testID="reset-password-new-input"
              />

              <TextInput
                label={t('auth:signUp.confirmPasswordLabel')}
                value={confirmPasswordInput}
                onChangeText={(text) => {
                  setConfirmPasswordInput(text);
                  if (confirmError !== null) {
                    setConfirmError(null);
                  }
                }}
                placeholder={t('auth:signUp.confirmPasswordPlaceholder')}
                error={confirmError}
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="done"
                onSubmitEditing={() => {
                  void handleUpdatePassword();
                }}
                testID="reset-password-confirm-input"
              />

              <Button
                label={t('auth:resetPassword.updatePasswordSubmit')}
                onPress={() => {
                  void handleUpdatePassword();
                }}
                loading={submitting}
                fullWidth
                testID="reset-password-update-submit"
              />
            </>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
  },
});
