import { useState, type ReactElement } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { HeadBar } from '@/components/head-bar';
import { Button, ErrorBanner, Switch, TextInput } from '@/components/ui';
import type { GuestMergeRemoteAdapter } from '@/features/library';
import { useTheme } from '@/theme';
import type { AppError } from '@/types';

import { GuestMergeModal } from './guest-merge-modal';
import { useAuth } from './use-auth';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function resolveAuthErrorMessage(
  error: AppError,
  translate: (key: string) => string,
): string {
  switch (error.kind) {
    case 'network':
      return translate('errors:network');
    case 'timeout':
      return translate('errors:timeout');
    case 'aborted':
      return translate('errors:aborted');
    case 'rateLimited':
      return translate('errors:rateLimited');
    case 'unauthorized':
      return translate('errors:unauthorized');
    case 'reauthRequired':
      return translate('errors:reauthRequired');
    case 'validation':
      return translate('errors:validation');
    case 'storage':
      return translate('errors:storage');
    default:
      return translate('errors:unknown');
  }
}

export interface SignInScreenProps {
  readonly returnTo?: string;
  readonly guestMergeAdapter?: GuestMergeRemoteAdapter;
  readonly onAuthenticated?: (returnRoute: string | null) => void;
  readonly onNavigateSignUp?: () => void;
  readonly onNavigateResetPassword?: () => void;
  readonly onContinueAsGuest?: () => void;
  readonly onBack?: () => void;
}

export function SignInScreen({
  returnTo,
  guestMergeAdapter,
  onAuthenticated,
  onNavigateSignUp,
  onNavigateResetPassword,
  onContinueAsGuest,
  onBack,
}: SignInScreenProps): ReactElement {
  const { t } = useTranslation(['auth', 'common', 'errors']);
  const { colors, spacing, typography } = useTheme();
  const {
    status,
    email: activeEmail,
    activeScopeId,
    rememberMe: storedRememberMe,
    pendingGuestMerge,
    lastAuthError,
    signIn,
    continueAsGuest,
    setPendingReturnRoute,
    consumePendingReturnRoute,
    dismissGuestMerge,
    clearAuthError,
  } = useAuth();

  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [rememberMe, setRememberMe] = useState(storedRememberMe);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const finishAuthFlow = (): void => {
    const targetRoute = returnTo ?? consumePendingReturnRoute();
    if (onAuthenticated !== undefined) {
      onAuthenticated(targetRoute);
    }
  };

  const handleSubmit = async (): Promise<void> => {
    clearAuthError();
    const trimmedEmail = emailInput.trim();
    let hasValidationError = false;

    if (trimmedEmail.length === 0) {
      setEmailError(t('auth:validation.emailRequired'));
      hasValidationError = true;
    } else if (!EMAIL_PATTERN.test(trimmedEmail)) {
      setEmailError(t('auth:validation.emailInvalid'));
      hasValidationError = true;
    } else {
      setEmailError(null);
    }

    if (passwordInput.length === 0) {
      setPasswordError(t('auth:validation.passwordRequired'));
      hasValidationError = true;
    } else {
      setPasswordError(null);
    }

    if (hasValidationError) {
      return;
    }

    if (returnTo !== undefined) {
      setPendingReturnRoute(returnTo);
    }

    setSubmitting(true);
    try {
      const outcome = await signIn(trimmedEmail, passwordInput, rememberMe);
      if (outcome.result.ok && !outcome.hasGuestRecords) {
        finishAuthFlow();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleGuestContinue = async (): Promise<void> => {
    await continueAsGuest();
    if (onContinueAsGuest !== undefined) {
      onContinueAsGuest();
    }
  };

  const bannerMessage =
    lastAuthError !== null
      ? resolveAuthErrorMessage(lastAuthError, (key) => {
          switch (key) {
            case 'errors:network':
              return t('errors:network');
            case 'errors:timeout':
              return t('errors:timeout');
            case 'errors:aborted':
              return t('errors:aborted');
            case 'errors:rateLimited':
              return t('errors:rateLimited');
            case 'errors:unauthorized':
              return t('errors:unauthorized');
            case 'errors:reauthRequired':
              return t('errors:reauthRequired');
            case 'errors:validation':
              return t('errors:validation');
            case 'errors:storage':
              return t('errors:storage');
            default:
              return t('errors:unknown');
          }
        })
      : null;

  return (
    <View style={[styles.container, { backgroundColor: colors.surface }]}>
      <HeadBar
        title={t('auth:signIn.title')}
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
          <Text
            style={{
              color: colors.muted,
              fontSize: typography.body.fontSize,
              lineHeight: typography.body.lineHeight,
            }}
          >
            {t('auth:signIn.subtitle')}
          </Text>

          {status === 'reauthRequired' ? (
            <ErrorBanner
              title={t('auth:reauth.title')}
              message={t('auth:reauth.description')}
              tone="warning"
              testID="sign-in-reauth-banner"
            />
          ) : null}

          {bannerMessage !== null && status !== 'reauthRequired' ? (
            <ErrorBanner
              message={bannerMessage}
              tone="danger"
              onDismiss={clearAuthError}
              testID="sign-in-error-banner"
            />
          ) : null}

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
            returnKeyType="next"
            testID="sign-in-email-input"
          />

          <TextInput
            label={t('auth:signIn.passwordLabel')}
            value={passwordInput}
            onChangeText={(text) => {
              setPasswordInput(text);
              if (passwordError !== null) {
                setPasswordError(null);
              }
            }}
            placeholder={t('auth:signIn.passwordPlaceholder')}
            error={passwordError}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="done"
            onSubmitEditing={() => {
              void handleSubmit();
            }}
            testID="sign-in-password-input"
          />

          <Switch
            label={t('auth:signIn.rememberMe')}
            description={t('auth:signIn.rememberMeHint')}
            value={rememberMe}
            onValueChange={setRememberMe}
            testID="sign-in-remember-me"
          />

          <Button
            label={t('auth:signIn.submit')}
            onPress={() => {
              void handleSubmit();
            }}
            loading={submitting}
            fullWidth
            testID="sign-in-submit"
          />

          {onNavigateResetPassword !== undefined ? (
            <Button
              label={t('auth:signIn.forgotPassword')}
              onPress={onNavigateResetPassword}
              variant="ghost"
              fullWidth
              testID="sign-in-forgot-password"
            />
          ) : null}

          {onNavigateSignUp !== undefined ? (
            <View style={[styles.switchRow, { gap: spacing.xs }]}>
              <Text
                style={{
                  color: colors.muted,
                  fontSize: typography.body.fontSize,
                  lineHeight: typography.body.lineHeight,
                }}
              >
                {t('auth:signIn.noAccount')}
              </Text>
              <Button
                label={t('auth:signIn.goToSignUp')}
                onPress={onNavigateSignUp}
                variant="ghost"
                size="sm"
                testID="sign-in-go-to-sign-up"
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
            testID="sign-in-continue-guest"
          />
        </ScrollView>
      </KeyboardAvoidingView>

      <GuestMergeModal
        visible={pendingGuestMerge && status === 'authenticated'}
        accountScopeId={activeScopeId}
        accountLabel={activeEmail ?? emailInput}
        {...(guestMergeAdapter !== undefined ? { remoteAdapter: guestMergeAdapter } : {})}
        onCompleted={() => {
          dismissGuestMerge();
          finishAuthFlow();
        }}
        onSkipped={() => {
          dismissGuestMerge();
          finishAuthFlow();
        }}
        onClose={() => {
          dismissGuestMerge();
        }}
      />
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
