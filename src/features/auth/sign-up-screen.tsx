import Ionicons from '@expo/vector-icons/Ionicons';
import { useState, type ReactElement } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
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

import { formatBirthDateInput, validateBirthDateInput } from './birth-date-gate-modal';
import type { OAuthProviderId } from './repository';
import {
  AuthBanner,
  OAuthProviderSection,
  getAuthErrorTranslationKey,
} from './sign-in-screen';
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
  const { colors, typography, highContrast } = useTheme();
  const insets = useSafeAreaInsets();
  const {
    lastAuthError,
    signUp,
    signInWithOAuth,
    resendVerification,
    continueAsGuest,
    consumePendingReturnRoute,
    clearAuthError,
  } = useAuth();

  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [birthDateInput, setBirthDateInput] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [birthDateError, setBirthDateError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [activeOAuthProvider, setActiveOAuthProvider] = useState<OAuthProviderId | null>(null);
  const [oauthCancelled, setOauthCancelled] = useState(false);
  const [resending, setResending] = useState(false);
  const [verificationEmail, setVerificationEmail] = useState<string | null>(null);

  const handleSubmit = async (): Promise<void> => {
    clearAuthError();
    setOauthCancelled(false);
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

    const birthDateValidation = validateBirthDateInput(birthDateInput);
    if (!birthDateValidation.ok) {
      setBirthDateError(t(birthDateValidation.errorKey));
      hasError = true;
    } else {
      setBirthDateError(null);
    }

    if (hasError || !birthDateValidation.ok) {
      return;
    }

    setSubmitting(true);
    try {
      const outcome = await signUp(
        trimmedEmail,
        passwordInput,
        redirectTo,
        birthDateValidation.value,
      );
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

  const handleOAuthSignIn = async (provider: OAuthProviderId): Promise<void> => {
    clearAuthError();
    setOauthCancelled(false);
    setActiveOAuthProvider(provider);
    try {
      const outcome = await signInWithOAuth(provider, true, redirectTo);
      if (!outcome.result.ok) {
        if (outcome.result.error.kind === 'aborted') {
          setOauthCancelled(true);
        }
        return;
      }
      if (!outcome.hasGuestRecords && onAuthenticated !== undefined) {
        onAuthenticated(consumePendingReturnRoute());
      }
    } finally {
      setActiveOAuthProvider(null);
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
    lastAuthError !== null ? t(getAuthErrorTranslationKey(lastAuthError)) : null;

  const backAction = onNavigateSignIn ?? onBack;

  return (
    <View style={[styles.container, { backgroundColor: colors.surface }]}>
      <HeadBar
        title={t('auth:headerLabel')}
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
            { paddingHorizontal: 20, paddingTop: 5, paddingBottom: 28, gap: 14 },
          ]}
          keyboardShouldPersistTaps="handled"
        >
          {verificationEmail !== null ? (
            <View style={styles.noticeCenter} testID="sign-up-verification-sent">
              <BrandMark size="lg" iconName="mail-open-outline" />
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
                {t('auth:emailSent.signUpEyebrow')}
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
                {t('auth:emailSent.title')}
              </Text>
              <Text
                style={{
                  color: colors.muted,
                  fontSize: typography.caption.fontSize,
                  lineHeight: typography.caption.lineHeight,
                }}
              >
                {t('auth:emailSent.signUpBody')}
              </Text>

              <View
                style={[
                  styles.emailCard,
                  {
                    backgroundColor: colors.surfaceRaised,
                    borderColor: highContrast ? colors.border : colors.borderSubtle,
                    borderWidth: highContrast ? 2 : 1,
                  },
                ]}
              >
                <SymbolBlock iconName="mail-outline" />
                <View style={styles.emailCardMeta}>
                  <Text
                    style={{
                      color: colors.text,
                      fontSize: typography.bodyStrong.fontSize,
                      fontWeight: '700',
                    }}
                    numberOfLines={1}
                  >
                    {verificationEmail}
                  </Text>
                  <Text
                    style={{
                      color: colors.muted,
                      fontSize: typography.micro.fontSize,
                      lineHeight: typography.micro.lineHeight,
                    }}
                  >
                    {t('auth:emailSent.inboxHint')}
                  </Text>
                </View>
              </View>

              <Pressable
                onPress={() => {
                  if (!resending) {
                    void handleResend();
                  }
                }}
                disabled={resending}
                hitSlop={6}
                accessibilityRole="button"
                style={[styles.resendRow, { opacity: resending ? 0.55 : 1 }]}
              >
                <Text
                  style={{
                    color: colors.accentText,
                    fontSize: typography.micro.fontSize,
                    fontWeight: '700',
                  }}
                >
                  {t('auth:emailSent.resendLink')}
                </Text>
                <Ionicons name="refresh" size={16} color={colors.accentText} />
              </Pressable>
            </View>
          ) : (
            <>
              <AuthBanner />

              <View style={styles.leadBlock}>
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
                  {t('auth:signUp.title')}
                </Text>
                <Text
                  style={{
                    color: colors.muted,
                    fontSize: typography.caption.fontSize,
                    lineHeight: typography.caption.lineHeight,
                  }}
                >
                  {t('auth:signUp.subtitle')}
                </Text>
              </View>

              {errorBannerText !== null ? (
                <ErrorBanner
                  message={errorBannerText}
                  tone="danger"
                  onDismiss={clearAuthError}
                  testID="sign-up-error-banner"
                />
              ) : null}

              <View style={styles.formBlock}>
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
                  rightSlot={<Ionicons name="mail-outline" size={20} color={colors.muted} />}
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
                  showPasswordToggle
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
                  showPasswordToggle
                  autoCapitalize="none"
                  autoCorrect={false}
                  returnKeyType="next"
                  testID="sign-up-confirm-password-input"
                />

                <TextInput
                  label={t('auth:signUp.birthDateLabel')}
                  value={birthDateInput}
                  onChangeText={(text) => {
                    setBirthDateInput(formatBirthDateInput(text));
                    if (birthDateError !== null) {
                      setBirthDateError(null);
                    }
                  }}
                  placeholder={t('auth:signUp.birthDatePlaceholder')}
                  hint={t('auth:signUp.birthDateHint')}
                  error={birthDateError}
                  rightSlot={<Ionicons name="calendar-outline" size={20} color={colors.muted} />}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="numbers-and-punctuation"
                  maxLength={10}
                  returnKeyType="done"
                  onSubmitEditing={() => {
                    void handleSubmit();
                  }}
                  testID="sign-up-birth-date-input"
                />

                <Button
                  label={t('auth:signUp.submit')}
                  onPress={() => {
                    void handleSubmit();
                  }}
                  variant="primary"
                  leftSlot={<Ionicons name="arrow-forward" size={19} color={colors.onAccent} />}
                  loading={submitting}
                  disabled={activeOAuthProvider !== null}
                  fullWidth
                  testID="sign-up-submit"
                />
              </View>

              <OAuthProviderSection
                activeProvider={activeOAuthProvider}
                disabled={submitting}
                cancelled={oauthCancelled}
                onSelectProvider={(provider) => {
                  void handleOAuthSignIn(provider);
                }}
                onDismissCancelled={() => setOauthCancelled(false)}
              />

              <View style={styles.footerBlock}>
                {onNavigateSignIn !== undefined ? (
                  <View style={styles.switchRow}>
                    <Text
                      style={{
                        color: colors.muted,
                        fontSize: typography.micro.fontSize,
                      }}
                    >
                      {t('auth:signUp.hasAccount')}
                    </Text>
                    <Pressable
                      onPress={onNavigateSignIn}
                      hitSlop={6}
                      accessibilityRole="button"
                      testID="sign-up-go-to-sign-in"
                      style={styles.inlineLinkHit}
                    >
                      <Text
                        style={{
                          color: colors.accentText,
                          fontSize: typography.micro.fontSize,
                          fontWeight: '700',
                        }}
                      >
                        {t('auth:signUp.signInLink')}
                      </Text>
                    </Pressable>
                  </View>
                ) : null}

                <Button
                  label={t('auth:signIn.guestContinue')}
                  onPress={() => {
                    void handleGuestContinue();
                  }}
                  variant="secondary"
                  fullWidth
                  testID="sign-up-continue-guest"
                />
              </View>
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      {verificationEmail !== null && backAction !== undefined ? (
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
          <Button
            label={t('common:actions.backToSignIn')}
            onPress={backAction}
            variant="primary"
            leftSlot={<Ionicons name="arrow-back" size={19} color={colors.onAccent} />}
            fullWidth
          />
        </View>
      ) : null}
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
  leadBlock: {
    gap: 6,
  },
  formBlock: {
    gap: 12,
  },
  inlineLinkHit: {
    minHeight: 36,
    justifyContent: 'center',
  },
  footerBlock: {
    alignItems: 'center',
    gap: 10,
    marginTop: 4,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: 5,
  },
  noticeCenter: {
    marginTop: 36,
    gap: 12,
    alignItems: 'flex-start',
  },
  emailCard: {
    width: '100%',
    borderRadius: 15,
    padding: 13,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 6,
  },
  emailCardMeta: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  resendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 36,
  },
  dock: {
    borderTopWidth: 1,
    paddingHorizontal: 20,
    paddingTop: 10,
  },
});
