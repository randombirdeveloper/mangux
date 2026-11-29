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
import {
  BrandMark,
  Button,
  EmptyState,
  ErrorBanner,
  SymbolBlock,
  TextInput,
} from '@/components/ui';
import { useTheme } from '@/theme';

import { AuthBanner } from './sign-in-screen';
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
  const { colors, typography, highContrast } = useTheme();
  const insets = useSafeAreaInsets();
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

  const isSentNotice = mode === 'request' && sent;
  const dockBackAction = onBackToSignIn ?? onBack;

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
          {errorBannerText !== null ? (
            <ErrorBanner
              message={errorBannerText}
              tone="danger"
              onDismiss={clearAuthError}
              testID="reset-password-error-banner"
            />
          ) : null}

          {isSentNotice ? (
            <View style={styles.noticeCenter} testID="reset-password-sent">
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
                {t('auth:emailSent.resetEyebrow')}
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
                {t('auth:emailSent.resetBody')}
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
                    {emailInput.trim()}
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
                  if (!submitting) {
                    void handleRequestReset();
                  }
                }}
                disabled={submitting}
                hitSlop={6}
                accessibilityRole="button"
                style={[styles.resendRow, { opacity: submitting ? 0.55 : 1 }]}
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
          ) : null}

          {mode === 'request' && !sent ? (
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
                  {t('auth:resetPassword.title')}
                </Text>
                <Text
                  style={{
                    color: colors.muted,
                    fontSize: typography.caption.fontSize,
                    lineHeight: typography.caption.lineHeight,
                  }}
                >
                  {t('auth:resetPassword.subtitle')}
                </Text>
              </View>

              <View style={styles.formBlock}>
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
                  rightSlot={<Ionicons name="mail-outline" size={20} color={colors.muted} />}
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
                  label={t('auth:resetPassword.sendLink')}
                  onPress={() => {
                    void handleRequestReset();
                  }}
                  variant="primary"
                  leftSlot={<Ionicons name="mail-outline" size={19} color={colors.onAccent} />}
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
              </View>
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
                  {t('auth:resetPassword.newPasswordLabel')}
                </Text>
              </View>

              <View style={styles.formBlock}>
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
                  showPasswordToggle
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
                  showPasswordToggle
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
                  variant="primary"
                  loading={submitting}
                  fullWidth
                  testID="reset-password-update-submit"
                />
              </View>
            </>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>

      {isSentNotice && dockBackAction !== undefined ? (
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
            onPress={dockBackAction}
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
