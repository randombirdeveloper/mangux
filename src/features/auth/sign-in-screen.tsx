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

import { HeadBar } from '@/components/head-bar';
import {
  BrandWordmark,
  Button,
  Checkbox,
  ErrorBanner,
  ScrimGradient,
  TextInput,
  type IoniconName,
} from '@/components/ui';
import type { GuestMergeRemoteAdapter } from '@/features/library';
import { useTheme } from '@/theme';
import type { AppError } from '@/types';

import { GuestMergeModal } from './guest-merge-modal';
import type { OAuthProviderId } from './repository';
import { useAuth } from './use-auth';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function AuthBanner(): ReactElement {
  const { colors, highContrast } = useTheme();

  return (
    <View
      style={[
        bannerStyles.container,
        {
          backgroundColor: colors.metricPanelBg,
          borderColor: highContrast ? colors.border : colors.metricPanelBorder,
          borderWidth: highContrast ? 2 : 1,
        },
      ]}
    >
      <View
        pointerEvents="none"
        style={[
          bannerStyles.glow,
          { backgroundColor: colors.accentSoft },
        ]}
      />
      <ScrimGradient variant="card" surfaceColor={colors.metricPanelBg} />
      <BrandWordmark />
    </View>
  );
}

const bannerStyles = StyleSheet.create({
  container: {
    minHeight: 154,
    borderRadius: 17,
    overflow: 'hidden',
    position: 'relative',
    justifyContent: 'flex-end',
    padding: 13,
  },
  glow: {
    position: 'absolute',
    top: -32,
    right: -24,
    width: 180,
    height: 180,
    borderRadius: 90,
    opacity: 0.55,
  },
});

export type AuthErrorTranslationKey =
  | 'errors:network'
  | 'errors:timeout'
  | 'errors:aborted'
  | 'errors:rateLimited'
  | 'errors:unauthorized'
  | 'errors:reauthRequired'
  | 'errors:validation'
  | 'errors:storage'
  | 'errors:ageRestricted'
  | 'errors:unknown';

export function getAuthErrorTranslationKey(error: AppError): AuthErrorTranslationKey {
  if (error.messageKey === 'errors:ageRestricted') {
    return 'errors:ageRestricted';
  }
  switch (error.kind) {
    case 'network':
      return 'errors:network';
    case 'timeout':
      return 'errors:timeout';
    case 'aborted':
      return 'errors:aborted';
    case 'rateLimited':
      return 'errors:rateLimited';
    case 'unauthorized':
      return 'errors:unauthorized';
    case 'reauthRequired':
      return 'errors:reauthRequired';
    case 'validation':
      return 'errors:validation';
    case 'storage':
      return 'errors:storage';
    default:
      return 'errors:unknown';
  }
}

const OAUTH_PROVIDER_ORDER = ['google', 'facebook', 'apple', 'discord'] as const;

const OAUTH_PROVIDER_ICONS: Record<OAuthProviderId, IoniconName> = {
  google: 'logo-google',
  facebook: 'logo-facebook',
  apple: 'logo-apple',
  discord: 'logo-discord',
};

export interface OAuthProviderSectionProps {
  readonly activeProvider: OAuthProviderId | null;
  readonly disabled?: boolean;
  readonly cancelled?: boolean;
  readonly onSelectProvider: (provider: OAuthProviderId) => void;
  readonly onDismissCancelled?: () => void;
}

export function OAuthProviderSection({
  activeProvider,
  disabled = false,
  cancelled = false,
  onSelectProvider,
  onDismissCancelled,
}: OAuthProviderSectionProps): ReactElement {
  const { t } = useTranslation(['auth']);
  const { colors, typography } = useTheme();

  return (
    <View style={oauthStyles.section}>
      <View style={oauthStyles.dividerRow}>
        <View style={[oauthStyles.dividerLine, { backgroundColor: colors.borderSubtle }]} />
        <Text
          style={{
            color: colors.muted,
            fontSize: typography.micro.fontSize,
            lineHeight: typography.micro.lineHeight,
            fontWeight: '600',
          }}
        >
          {t('auth:oauth.divider')}
        </Text>
        <View style={[oauthStyles.dividerLine, { backgroundColor: colors.borderSubtle }]} />
      </View>

      {cancelled ? (
        <ErrorBanner
          message={t('auth:oauth.cancelled')}
          tone="info"
          iconName="information-circle-outline"
          {...(onDismissCancelled !== undefined ? { onDismiss: onDismissCancelled } : {})}
          testID="auth-oauth-cancelled-banner"
        />
      ) : null}

      <View style={oauthStyles.list}>
        {OAUTH_PROVIDER_ORDER.map((provider) => {
          const providerName = t(`auth:oauth.providers.${provider}`);
          const label = t('auth:oauth.continueWith', { provider: providerName });
          const isCurrent = activeProvider === provider;
          return (
            <Button
              key={provider}
              label={label}
              onPress={() => onSelectProvider(provider)}
              variant="secondary"
              size="md"
              fullWidth
              loading={isCurrent}
              disabled={disabled || (activeProvider !== null && !isCurrent)}
              leftSlot={<Ionicons name={OAUTH_PROVIDER_ICONS[provider]} size={18} color={colors.text} />}
              accessibilityLabel={label}
              testID={`auth-oauth-${provider}`}
            />
          );
        })}
      </View>
    </View>
  );
}

const oauthStyles = StyleSheet.create({
  section: {
    gap: 12,
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  dividerLine: {
    flex: 1,
    height: 1,
  },
  list: {
    gap: 8,
  },
});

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
  const { colors, typography } = useTheme();
  const {
    status,
    email: activeEmail,
    activeScopeId,
    rememberMe: storedRememberMe,
    pendingGuestMerge,
    lastAuthError,
    signIn,
    signInWithOAuth,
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
  const [activeOAuthProvider, setActiveOAuthProvider] = useState<OAuthProviderId | null>(null);
  const [oauthCancelled, setOauthCancelled] = useState(false);

  const finishAuthFlow = (): void => {
    const targetRoute = returnTo ?? consumePendingReturnRoute();
    if (onAuthenticated !== undefined) {
      onAuthenticated(targetRoute);
    }
  };

  const handleSubmit = async (): Promise<void> => {
    clearAuthError();
    setOauthCancelled(false);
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

  const handleOAuthSignIn = async (provider: OAuthProviderId): Promise<void> => {
    clearAuthError();
    setOauthCancelled(false);
    if (returnTo !== undefined) {
      setPendingReturnRoute(returnTo);
    }

    setActiveOAuthProvider(provider);
    try {
      const outcome = await signInWithOAuth(provider, rememberMe);
      if (!outcome.result.ok) {
        if (outcome.result.error.kind === 'aborted') {
          setOauthCancelled(true);
        }
        return;
      }
      if (!outcome.hasGuestRecords) {
        finishAuthFlow();
      }
    } finally {
      setActiveOAuthProvider(null);
    }
  };

  const handleGuestContinue = async (): Promise<void> => {
    await continueAsGuest();
    if (onContinueAsGuest !== undefined) {
      onContinueAsGuest();
    }
  };

  const bannerMessage =
    lastAuthError !== null ? t(getAuthErrorTranslationKey(lastAuthError)) : null;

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
              {t('auth:signIn.title')}
            </Text>
            <Text
              style={{
                color: colors.muted,
                fontSize: typography.caption.fontSize,
                lineHeight: typography.caption.lineHeight,
              }}
            >
              {t('auth:signIn.subtitle')}
            </Text>
          </View>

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
              showPasswordToggle
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="done"
              onSubmitEditing={() => {
                void handleSubmit();
              }}
              testID="sign-in-password-input"
            />

            <View style={styles.optionsRow}>
              <Checkbox
                checked={rememberMe}
                onToggle={() => setRememberMe(!rememberMe)}
                label={t('auth:signIn.rememberMe')}
                testID="sign-in-remember-me"
              />
              {onNavigateResetPassword !== undefined ? (
                <Pressable
                  onPress={onNavigateResetPassword}
                  hitSlop={6}
                  accessibilityRole="button"
                  testID="sign-in-forgot-password"
                  style={styles.inlineLinkHit}
                >
                  <Text
                    style={{
                      color: colors.accentText,
                      fontSize: typography.micro.fontSize,
                      fontWeight: '700',
                    }}
                  >
                    {t('auth:signIn.forgotPassword')}
                  </Text>
                </Pressable>
              ) : null}
            </View>

            <Button
              label={t('auth:signIn.submit')}
              onPress={() => {
                void handleSubmit();
              }}
              variant="primary"
              leftSlot={<Ionicons name="arrow-forward" size={19} color={colors.onAccent} />}
              loading={submitting}
              disabled={activeOAuthProvider !== null}
              fullWidth
              testID="sign-in-submit"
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
            {onNavigateSignUp !== undefined ? (
              <View style={styles.switchRow}>
                <Text
                  style={{
                    color: colors.muted,
                    fontSize: typography.micro.fontSize,
                  }}
                >
                  {t('auth:signIn.noAccount')}
                </Text>
                <Pressable
                  onPress={onNavigateSignUp}
                  hitSlop={6}
                  accessibilityRole="button"
                  testID="sign-in-go-to-sign-up"
                  style={styles.inlineLinkHit}
                >
                  <Text
                    style={{
                      color: colors.accentText,
                      fontSize: typography.micro.fontSize,
                      fontWeight: '700',
                    }}
                  >
                    {t('auth:signIn.createAccount')}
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
              testID="sign-in-continue-guest"
            />
          </View>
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
  leadBlock: {
    gap: 6,
  },
  formBlock: {
    gap: 12,
  },
  optionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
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
});
