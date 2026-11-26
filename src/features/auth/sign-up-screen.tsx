import { useState, type ReactElement } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { HeadBar } from '@/components/head-bar';
import { Button, EmptyState, ErrorBanner, TextInput } from '@/components/ui';
import { useTheme } from '@/theme';

import { useAuth } from './use-auth';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 8;

export interface SignUpScreenProps {
  readonly redirectTo?: string;
  readonly onAuthenticated?: (returnRoute: string | null) => void;
  readonly onNavigateSignIn?: () => void;
  readonly onContinueAsGuest?: () => void;
  readonly onBack?: () => void;
}

export function SignUpScreen({
  redirectTo,
  onAuthenticated,
  onNavigateSignIn,
  onContinueAsGuest,
  onBack,
}: SignUpScreenProps): ReactElement {
  const { t } = useTranslation(['auth', 'common', 'errors']);
  const { colors, spacing, typography } = useTheme();
  const {
    lastAuthError,
    signUp,
    resendVerification,
    continueAsGuest,
    consumePendingReturnRoute,
    clearAuthError,
  } = useAuth();

  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [verificationEmail, setVerificationEmail] = useState<string | null>(null);

  const handleSubmit = async (): Promise<void> => {
    clearAuthError();
    const trimmedEmail = emailInput.trim();
    let hasError = false;

    if (trimmedEmail.length === 0) {
      setEmailError(t('auth:validation.emailRequired'));
      hasError = true;
    } else if (!EMAIL_PATTERN.test(trimmedEmail)) {
      setEmailError(t('auth:validation.emailInvalid'));
      hasError = true;
    } else {
      setEmailError(null);
    }

    if (passwordInput.length === 0) {
      setPasswordError(t('auth:validation.passwordRequired'));
      hasError = true;
    } else if (passwordInput.length < MIN_PASSWORD_LENGTH) {
      setPasswordError(t('auth:validation.passwordTooShort'));
      hasError = true;
    } else {
      setPasswordError(null);
    }

    if (confirmPasswordInput !== passwordInput) {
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
      const outcome = await signUp(trimmedEmail, passwordInput, redirectTo);
      if (outcome.ok) {
        if (outcome.data.verificationRequired) {
          setVerificationEmail(outcome.data.email);
        } else if (onAuthenticated !== undefined) {
          onAuthenticated(consumePendingReturnRoute());
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleResend = async (): Promise<void> => {
    if (verificationEmail === null) {
      return;
    }
    setResending(true);
    try {
      await resendVerification(verificationEmail, redirectTo);
    } finally {
      setResending(false);
    }
  };

  const handleGuestContinue = async (): Promise<void> => {
    await continueAsGuest();
    if (onContinueAsGuest !== undefined) {
      onContinueAsGuest();
    }
  };

  const errorBannerText =
    lastAuthError !== null
      ? lastAuthError.kind === 'network'
        ? t('errors:network')
        : lastAuthError.kind === 'validation'
          ? t('errors:validation')
          : lastAuthError.kind === 'rateLimited'
            ? t('errors:rateLimited')
            : t('errors:unknown')
      : null;

  return (
    <View style={[styles.container, { backgroundColor: colors.surface }]}>
      <HeadBar
        title={t('auth:signUp.title')}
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
          {verificationEmail !== null ? (
            <EmptyState
              title={t('auth:signUp.verificationSentTitle')}
              description={t('auth:signUp.verificationSentBody', { email: verificationEmail })}
              primaryAction={{
                label: t('auth:callback.requestNewLink'),
                onPress: () => {
                  if (!resending) {
                    void handleResend();
                  }
                },
              }}
              {...(onNavigateSignIn !== undefined
                ? {
                    secondaryAction: {
                      label: t('auth:callback.backToSignIn'),
                      onPress: onNavigateSignIn,
                    },
                  }
                : {})}
              testID="sign-up-verification-sent"
            />
          ) : (
            <>
              <Text
                style={{
                  color: colors.muted,
                  fontSize: typography.body.fontSize,
                  lineHeight: typography.body.lineHeight,
                }}
              >
                {t('auth:signUp.subtitle')}
              </Text>

              {errorBannerText !== null ? (
                <ErrorBanner
                  message={errorBannerText}
                  tone="danger"
                  onDismiss={clearAuthError}
                  testID="sign-up-error-banner"
                />
              ) : null}

              <TextInput
                label={t('auth:signUp.emailLabel')}
                value={emailInput}
                onChangeText={(text) => {
                  setEmailInput(text);
                  if (emailError !== null) {
                    setEmailError(null);
                  }
                }}
                placeholder={t('auth:signUp.emailPlaceholder')}
                error={emailError}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                returnKeyType="next"
                testID="sign-up-email-input"
              />

              <TextInput
                label={t('auth:signUp.passwordLabel')}
                value={passwordInput}
                onChangeText={(text) => {
                  setPasswordInput(text);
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
                testID="sign-up-password-input"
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
                  void handleSubmit();
                }}
                testID="sign-up-confirm-password-input"
              />

              <Button
                label={t('auth:signUp.submit')}
                onPress={() => {
                  void handleSubmit();
                }}
                loading={submitting}
                fullWidth
                testID="sign-up-submit"
              />

              {onNavigateSignIn !== undefined ? (
                <View style={[styles.switchRow, { gap: spacing.xs }]}>
                  <Text
                    style={{
                      color: colors.muted,
                      fontSize: typography.body.fontSize,
                      lineHeight: typography.body.lineHeight,
                    }}
                  >
                    {t('auth:signUp.hasAccount')}
                  </Text>
                  <Button
                    label={t('auth:signUp.goToSignIn')}
                    onPress={onNavigateSignIn}
                    variant="ghost"
                    size="sm"
                    testID="sign-up-go-to-sign-in"
                  />
                </View>
              ) : null}

              <Button
                label={t('auth:signIn.continueAsGuest')}
                onPress={() => {
                  void handleGuestContinue();
                }}
                variant="outline"
                fullWidth
                testID="sign-up-continue-guest"
              />
            </>
          )}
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
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
  },
});
