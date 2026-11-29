import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState, type ReactElement } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { HeadBar } from '@/components/head-bar';
import { BrandMark, Button, ErrorBanner, SymbolBlock, TextInput } from '@/components/ui';
import { useTheme } from '@/theme';

import type { AuthCallbackType } from './callback';
import type { VerifyCallbackOutcome } from './repository';
import {
  useAuth,
  type AuthCallbackFailureReason,
  type HandleCallbackOutcome,
} from './use-auth';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface AuthCallbackScreenProps {
  readonly rawUrl?: string;
  readonly params?: Record<string, string | undefined>;
  readonly redirectTo?: string;
  readonly onSuccess?: (outcome: VerifyCallbackOutcome, returnRoute: string | null) => void;
  readonly onNavigateSignIn?: () => void;
  readonly onNavigateResetPassword?: (callbackType: AuthCallbackType | null) => void;
  readonly onBack?: () => void;
}

export function AuthCallbackScreen({
  rawUrl,
  params,
  redirectTo,
  onSuccess,
  onNavigateSignIn,
  onNavigateResetPassword,
  onBack,
}: AuthCallbackScreenProps): ReactElement {
  const { t } = useTranslation(['auth', 'navigation', 'common', 'errors']);
  const { colors, spacing, typography, highContrast } = useTheme();
  const insets = useSafeAreaInsets();
  const { handleAuthCallback, consumePendingReturnRoute, resendVerification, clearAuthError } =
    useAuth();

  const [state, setState] = useState<'verifying' | 'verified' | 'error'>('verifying');
  const [failureReason, setFailureReason] = useState<AuthCallbackFailureReason>('invalid');
  const [failedCallbackType, setFailedCallbackType] = useState<AuthCallbackType | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [resendEmail, setResendEmail] = useState('');
  const [resendEmailError, setResendEmailError] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
  const [resendSent, setResendSent] = useState(false);
  const [resendErrorMessage, setResendErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const input: string | Record<string, string | undefined> =
      rawUrl !== undefined ? rawUrl : (params ?? {});

    setState('verifying');
    setResendSent(false);
    setResendErrorMessage(null);

    const verify = async (): Promise<void> => {
      const outcome: HandleCallbackOutcome = await handleAuthCallback(input);
      if (!active) {
        return;
      }
      if (outcome.status === 'verified') {
        setState('verified');
        const returnRoute = outcome.returnTo ?? consumePendingReturnRoute();
        if (onSuccess !== undefined) {
          onSuccess(outcome.outcome, returnRoute);
        }
        return;
      }

      setFailureReason(outcome.failureReason);
      setFailedCallbackType(outcome.callbackType);
      setState('error');
    };

    void verify();

    return () => {
      active = false;
    };
  }, [rawUrl, params, attempt, handleAuthCallback, consumePendingReturnRoute, onSuccess]);

  const handleRetry = (): void => {
    clearAuthError();
    setAttempt((current) => current + 1);
  };

  const handleResendVerification = async (): Promise<void> => {
    clearAuthError();
    setResendErrorMessage(null);
    const trimmed = resendEmail.trim();
    if (trimmed.length === 0) {
      setResendEmailError(t('auth:validation.emailRequired'));
      return;
    }
    if (!EMAIL_PATTERN.test(trimmed)) {
      setResendEmailError(t('auth:validation.emailInvalid'));
      return;
    }
    setResendEmailError(null);
    setResending(true);
    try {
      const result = await resendVerification(trimmed, redirectTo);
      if (result.ok) {
        setResendSent(true);
      } else {
        setResendErrorMessage(
          result.error.kind === 'network'
            ? t('errors:network')
            : result.error.kind === 'rateLimited'
              ? t('errors:rateLimited')
              : t('errors:unknown'),
        );
      }
    } finally {
      setResending(false);
    }
  };

  const canResendVerification =
    failureReason === 'expired' &&
    (failedCallbackType === 'signup' || failedCallbackType === 'email_change');

  const errorCopy = (() => {
    switch (failureReason) {
      case 'expired':
        return {
          title: t('auth:callback.expiredTitle'),
          description: t('auth:callback.expiredBody'),
        };
      case 'replayed':
        return {
          title: t('auth:callback.replayedTitle'),
          description: t('auth:callback.replayedBody'),
        };
      case 'network':
        return {
          title: t('auth:callback.networkTitle'),
          description: t('auth:callback.networkBody'),
        };
      case 'invalid':
        return {
          title: t('auth:callback.invalidTitle'),
          description: t('auth:callback.invalidBody'),
        };
    }
  })();

  const primaryAction = (() => {
    if (failureReason === 'network') {
      return {
        label: t('auth:callback.retryAction'),
        onPress: handleRetry,
        withRefreshIcon: true,
      };
    }
    if (failedCallbackType === 'recovery' && onNavigateResetPassword !== undefined) {
      return {
        label: t('auth:callback.requestNewLink'),
        onPress: () => onNavigateResetPassword('recovery'),
        withRefreshIcon: true,
      };
    }
    if (failureReason === 'expired' && failedCallbackType === 'magiclink' && onNavigateResetPassword !== undefined) {
      return {
        label: t('auth:callback.requestNewLink'),
        onPress: () => onNavigateResetPassword(failedCallbackType),
        withRefreshIcon: true,
      };
    }
    if (!canResendVerification && onNavigateSignIn !== undefined) {
      return {
        label: t('common:actions.backToSignIn'),
        onPress: onNavigateSignIn,
        withRefreshIcon: false,
      };
    }
    return undefined;
  })();

  const secondaryAction = (() => {
    if (primaryAction !== undefined && primaryAction.withRefreshIcon && onNavigateSignIn !== undefined) {
      return {
        label: t('common:actions.backToSignIn'),
        onPress: onNavigateSignIn,
      };
    }
    if (canResendVerification && onNavigateSignIn !== undefined) {
      return {
        label: t('common:actions.backToSignIn'),
        onPress: onNavigateSignIn,
      };
    }
    return undefined;
  })();

  return (
    <View style={[styles.container, { backgroundColor: colors.surface }]}>
      <HeadBar
        title={t('auth:callbackHeaderLabel')}
        showBack={onBack !== undefined}
        {...(onBack !== undefined ? { onBack } : {})}
      />
      <KeyboardAvoidingView
        style={styles.container}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={[
            styles.content,
            {
              paddingHorizontal: 20,
              paddingTop: 8,
              paddingBottom: 28,
              gap: 16,
            },
            state !== 'error' ? styles.centeredScroll : undefined,
          ]}
          keyboardShouldPersistTaps="handled"
        >
          {state === 'verifying' ? (
            <View style={[styles.centered, { gap: spacing.md }]} testID="auth-callback-verifying">
              <ActivityIndicator size="large" color={colors.accent} />
              <Text
                style={{
                  color: colors.text,
                  fontSize: typography.bodyStrong.fontSize,
                  lineHeight: typography.bodyStrong.lineHeight,
                  fontWeight: typography.bodyStrong.fontWeight,
                }}
              >
                {t('auth:callback.verifying')}
              </Text>
            </View>
          ) : null}

          {state === 'verified' ? (
            <View style={[styles.centered, { gap: spacing.sm }]} testID="auth-callback-verified">
              <Text
                style={{
                  color: colors.success,
                  fontSize: typography.subtitle.fontSize,
                  lineHeight: typography.subtitle.lineHeight,
                  fontWeight: typography.subtitle.fontWeight,
                  textAlign: 'center',
                }}
              >
                {t('auth:callback.success')}
              </Text>
            </View>
          ) : null}

          {state === 'error' ? (
            <View style={styles.noticeCenter} testID={`auth-callback-failure-${failureReason}`}>
              <View style={styles.noticeHeader} testID="auth-callback-error">
                <BrandMark size="lg" iconName="disc-outline" />
                <Text
                  style={{
                    color: colors.accentText,
                    fontSize: 10,
                    lineHeight: 14,
                    fontWeight: '700',
                    letterSpacing: 1.5,
                    textTransform: 'uppercase',
                  }}
                >
                  {t('auth:callback.eyebrow')}
                </Text>
                <Text
                  accessibilityRole="header"
                  style={{
                    color: colors.text,
                    fontSize: typography.headline.fontSize,
                    lineHeight: typography.headline.lineHeight,
                    fontWeight: '700',
                    letterSpacing: -1.3,
                  }}
                >
                  {errorCopy.title}
                </Text>
                <Text
                  style={{
                    color: colors.muted,
                    fontSize: typography.caption.fontSize,
                    lineHeight: typography.caption.lineHeight,
                  }}
                >
                  {errorCopy.description}
                </Text>
              </View>

              <View
                style={[
                  styles.infoCard,
                  {
                    backgroundColor: colors.surfaceRaised,
                    borderColor: highContrast ? colors.border : colors.borderSubtle,
                    borderWidth: highContrast ? 2 : 1,
                  },
                ]}
              >
                <SymbolBlock iconName="mail-outline" />
                <View style={styles.infoCardMeta}>
                  <Text
                    style={{
                      color: colors.text,
                      fontSize: typography.bodyStrong.fontSize,
                      fontWeight: '700',
                    }}
                  >
                    {t('auth:callback.cardTitle')}
                  </Text>
                  <Text
                    style={{
                      color: colors.muted,
                      fontSize: typography.micro.fontSize,
                      lineHeight: typography.micro.lineHeight,
                    }}
                  >
                    {t('auth:callback.cardBody')}
                  </Text>
                </View>
              </View>

              {canResendVerification ? (
                <View
                  style={[
                    styles.resendCard,
                    {
                      backgroundColor: colors.surfaceRaised,
                      borderColor: highContrast ? colors.border : colors.borderSubtle,
                      borderWidth: highContrast ? 2 : 1,
                    },
                  ]}
                  testID="auth-callback-resend-card"
                >
                  {resendErrorMessage !== null ? (
                    <ErrorBanner message={resendErrorMessage} testID="auth-callback-resend-error" />
                  ) : null}

                  <TextInput
                    label={t('auth:signIn.emailLabel')}
                    placeholder={t('auth:signIn.emailPlaceholder')}
                    value={resendEmail}
                    onChangeText={(nextText) => {
                      setResendEmail(nextText);
                      setResendEmailError(null);
                      setResendSent(false);
                    }}
                    error={resendEmailError}
                    rightSlot={<Ionicons name="mail-outline" size={20} color={colors.muted} />}
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoCorrect={false}
                    testID="auth-callback-resend-email"
                  />

                  <Button
                    label={t('auth:callback.resendVerification')}
                    onPress={() => {
                      void handleResendVerification();
                    }}
                    loading={resending}
                    fullWidth
                    testID="auth-callback-resend-button"
                  />

                  {resendSent ? (
                    <Text
                      testID="auth-callback-resend-success"
                      style={{
                        color: colors.success,
                        fontSize: typography.caption.fontSize,
                        lineHeight: typography.caption.lineHeight,
                        textAlign: 'center',
                      }}
                    >
                      {t('auth:callback.resendSuccess')}
                    </Text>
                  ) : null}
                </View>
              ) : null}
            </View>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>

      {state === 'error' && (primaryAction !== undefined || secondaryAction !== undefined) ? (
        <View
          style={[
            styles.dock,
            {
              backgroundColor: colors.surface,
              borderTopColor: colors.borderSubtle,
              paddingBottom: Math.max(insets.bottom, 12),
            },
          ]}
        >
          {primaryAction !== undefined ? (
            <Button
              label={primaryAction.label}
              onPress={primaryAction.onPress}
              variant="primary"
              {...(primaryAction.withRefreshIcon
                ? { leftSlot: <Ionicons name="refresh" size={18} color={colors.onAccent} /> }
                : {})}
              style={styles.dockPrimary}
            />
          ) : null}
          {secondaryAction !== undefined ? (
            <Button
              label={secondaryAction.label}
              onPress={secondaryAction.onPress}
              variant="secondary"
              style={primaryAction === undefined ? styles.dockPrimary : undefined}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
  },
  centeredScroll: {
    justifyContent: 'center',
  },
  centered: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  noticeCenter: {
    marginTop: 36,
    gap: 14,
  },
  noticeHeader: {
    gap: 10,
    alignItems: 'flex-start',
  },
  infoCard: {
    width: '100%',
    borderRadius: 15,
    padding: 13,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  infoCardMeta: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  resendCard: {
    width: '100%',
    borderRadius: 15,
    padding: 13,
    gap: 10,
  },
  dock: {
    borderTopWidth: 1,
    paddingHorizontal: 20,
    paddingTop: 10,
    flexDirection: 'row',
    gap: 8,
  },
  dockPrimary: {
    flex: 1,
  },
});
