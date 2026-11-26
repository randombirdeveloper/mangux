import { useEffect, useState, type ReactElement } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { HeadBar } from '@/components/head-bar';
import { EmptyState } from '@/components/ui';
import { useTheme } from '@/theme';

import type { AuthCallbackType } from './callback';
import type { VerifyCallbackOutcome } from './repository';
import { useAuth, type HandleCallbackOutcome } from './use-auth';

export interface AuthCallbackScreenProps {
  readonly rawUrl?: string;
  readonly params?: Record<string, string | undefined>;
  readonly onSuccess?: (outcome: VerifyCallbackOutcome, returnRoute: string | null) => void;
  readonly onNavigateSignIn?: () => void;
  readonly onNavigateResetPassword?: (callbackType: AuthCallbackType | null) => void;
  readonly onBack?: () => void;
}

export function AuthCallbackScreen({
  rawUrl,
  params,
  onSuccess,
  onNavigateSignIn,
  onNavigateResetPassword,
  onBack,
}: AuthCallbackScreenProps): ReactElement {
  const { t } = useTranslation(['auth', 'navigation', 'common']);
  const { colors, spacing, typography } = useTheme();
  const { handleAuthCallback, consumePendingReturnRoute } = useAuth();

  const [state, setState] = useState<'verifying' | 'verified' | 'error'>('verifying');
  const [failedCallbackType, setFailedCallbackType] = useState<AuthCallbackType | null>(null);

  useEffect(() => {
    let active = true;
    const input: string | Record<string, string | undefined> =
      rawUrl !== undefined ? rawUrl : (params ?? {});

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

      setFailedCallbackType(outcome.callbackType);
      setState('error');
    };

    void verify();

    return () => {
      active = false;
    };
  }, [rawUrl, params, handleAuthCallback, consumePendingReturnRoute, onSuccess]);

  return (
    <View style={[styles.container, { backgroundColor: colors.surface }]}>
      <HeadBar
        title={t('navigation:screens.authCallback')}
        showBack={onBack !== undefined}
        {...(onBack !== undefined ? { onBack } : {})}
      />
      <View style={[styles.content, { padding: spacing.lg, gap: spacing.md }]}>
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
          <EmptyState
            title={t('auth:callback.expiredTitle')}
            description={t('auth:callback.expiredBody')}
            {...(onNavigateResetPassword !== undefined
              ? {
                  primaryAction: {
                    label: t('auth:callback.requestNewLink'),
                    onPress: () => onNavigateResetPassword(failedCallbackType),
                  },
                }
              : {})}
            {...(onNavigateSignIn !== undefined
              ? {
                  secondaryAction: {
                    label: t('auth:callback.backToSignIn'),
                    onPress: onNavigateSignIn,
                  },
                }
              : {})}
            testID="auth-callback-error"
          />
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    flex: 1,
    justifyContent: 'center',
  },
  centered: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
