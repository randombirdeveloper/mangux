import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState, type ReactElement } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Button, Checkbox, ErrorBanner, Sheet } from '@/components/ui';
import { resolveAppErrorTranslation } from '@/features/catalog';
import { useTheme } from '@/theme';
import type { PublicTierBlockResult, PublicTierReportResult } from '../repository';
import type { TierReportReasonCode } from '../types';

export interface ReportBlockSheetProps {
  readonly visible: boolean;
  readonly isAuthenticated: boolean;
  readonly isSubmitting: boolean;
  readonly onClose: () => void;
  readonly onReport: (reasonCode: TierReportReasonCode) => Promise<PublicTierReportResult>;
  readonly onBlockAuthor: () => Promise<PublicTierBlockResult>;
  readonly onRequireSignIn?: () => void;
  readonly testID?: string;
}

const DISPLAY_REPORT_REASONS: readonly TierReportReasonCode[] = [
  'spam',
  'harassment',
  'nsfw',
  'copyright',
  'other',
];

const REASON_TO_I18N_KEY: Readonly<
  Record<
    TierReportReasonCode,
    | 'publicView.reportReasons.spam'
    | 'publicView.reportReasons.harassment'
    | 'publicView.reportReasons.inappropriate'
    | 'publicView.reportReasons.copyright'
    | 'publicView.reportReasons.other'
  >
> = {
  spam: 'publicView.reportReasons.spam',
  harassment: 'publicView.reportReasons.harassment',
  hate: 'publicView.reportReasons.harassment',
  nsfw: 'publicView.reportReasons.inappropriate',
  impersonation: 'publicView.reportReasons.spam',
  copyright: 'publicView.reportReasons.copyright',
  other: 'publicView.reportReasons.other',
};

export function ReportBlockSheet({
  visible,
  isAuthenticated,
  isSubmitting,
  onClose,
  onReport,
  onBlockAuthor,
  onRequireSignIn,
  testID,
}: ReportBlockSheetProps): ReactElement {
  const { t } = useTranslation(['tierLists', 'common', 'errors', 'navigation']);
  const { colors, typography, highContrast } = useTheme();

  const [selectedReason, setSelectedReason] = useState<TierReportReasonCode>('spam');
  const [submitted, setSubmitted] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [blockSignInNotice, setBlockSignInNotice] = useState(false);

  useEffect(() => {
    if (visible) {
      setSelectedReason('spam');
      setSubmitted(false);
      setErrorMessage(null);
      setBlockSignInNotice(false);
    }
  }, [visible]);

  const handleSubmitReport = async (): Promise<void> => {
    setErrorMessage(null);
    const result = await onReport(selectedReason);
    if (result.status === 'submitted') {
      setSubmitted(true);
      return;
    }
    if (result.status === 'notFound') {
      setErrorMessage(t('tierLists:publicView.unavailableBody'));
      return;
    }
    const descriptor = resolveAppErrorTranslation(result.error);
    if (descriptor.key === 'rateLimitedWithRetry' && descriptor.seconds !== undefined) {
      setErrorMessage(t('errors:rateLimitedWithRetry', { seconds: descriptor.seconds }));
      return;
    }
    setErrorMessage(t(`errors:${descriptor.key}`));
  };

  const handleBlockAuthor = async (): Promise<void> => {
    if (!isAuthenticated) {
      setBlockSignInNotice(true);
      return;
    }
    setErrorMessage(null);
    const result = await onBlockAuthor();
    if (result.status === 'blocked') {
      onClose();
      return;
    }
    if (result.status === 'authRequired') {
      setBlockSignInNotice(true);
      return;
    }
    if (result.status === 'notFound') {
      setErrorMessage(t('tierLists:publicView.unavailableBody'));
      return;
    }
    const descriptor = resolveAppErrorTranslation(result.error);
    if (descriptor.key === 'rateLimitedWithRetry' && descriptor.seconds !== undefined) {
      setErrorMessage(t('errors:rateLimitedWithRetry', { seconds: descriptor.seconds }));
      return;
    }
    setErrorMessage(t(`errors:${descriptor.key}`));
  };

  return (
    <Sheet
      visible={visible}
      title={t('tierLists:report.sheetTitle')}
      onClose={onClose}
      testID={testID ?? 'report-block-sheet'}
      footer={
        !submitted ? (
          <Button
            label={t('tierLists:report.submitReport')}
            leftSlot={<Ionicons name="flag-outline" size={18} color={colors.onAccent} />}
            onPress={() => {
              void handleSubmitReport();
            }}
            loading={isSubmitting}
            fullWidth
            testID="report-submit-button"
          />
        ) : (
          <Button
            label={t('common:actions.done')}
            onPress={onClose}
            fullWidth
            testID="report-done-button"
          />
        )
      }
    >
      <View style={{ gap: 11 }}>
        {errorMessage !== null ? (
          <ErrorBanner
            message={errorMessage}
            tone="danger"
            onDismiss={() => setErrorMessage(null)}
          />
        ) : null}

        {submitted ? (
          <ErrorBanner
            message={t('tierLists:publicView.reportSubmitted')}
            tone="info"
            testID="report-submitted-banner"
          />
        ) : (
          <>
            <Text
              style={{
                color: colors.muted,
                fontSize: typography.body.fontSize - 1,
                lineHeight: typography.body.lineHeight - 1,
              }}
            >
              {t('tierLists:report.selectReasonCopy')}
            </Text>

            <View
              style={[
                styles.settingsPanel,
                {
                  backgroundColor: colors.surfaceRaised,
                  borderColor: highContrast ? colors.border : colors.borderSubtle,
                  borderWidth: highContrast ? 2 : 1,
                },
              ]}
            >
              {DISPLAY_REPORT_REASONS.map((code, index) => {
                const selected = selectedReason === code;
                const reasonLabel = t(`tierLists:${REASON_TO_I18N_KEY[code]}`);
                const isLast = index === DISPLAY_REPORT_REASONS.length - 1;
                return (
                  <Pressable
                    key={code}
                    onPress={() => setSelectedReason(code)}
                    accessibilityRole="radio"
                    accessibilityLabel={
                      selected
                        ? t('common:a11y.selectedOption', { label: reasonLabel })
                        : t('common:a11y.selectOption', { label: reasonLabel })
                    }
                    accessibilityState={{ selected }}
                    testID={`report-reason-${code}`}
                    style={[
                      styles.settingRow,
                      {
                        borderBottomColor: colors.borderSubtle,
                        borderBottomWidth: isLast ? 0 : 1,
                      },
                    ]}
                  >
                    <Ionicons name="flag-outline" size={18} color={colors.accentText} />
                    <Text
                      style={{
                        color: colors.text,
                        fontSize: 13,
                        lineHeight: 18,
                        flex: 1,
                      }}
                    >
                      {reasonLabel}
                    </Text>
                    <Checkbox
                      checked={selected}
                      onToggle={() => setSelectedReason(code)}
                      accessibilityLabel={reasonLabel}
                    />
                  </Pressable>
                );
              })}
            </View>
          </>
        )}

        {blockSignInNotice ? (
          <ErrorBanner
            message={t('errors:unauthorized')}
            tone="warning"
            {...(onRequireSignIn !== undefined
              ? {
                  retryLabel: t('navigation:screens.signIn'),
                  onRetry: () => {
                    onClose();
                    onRequireSignIn();
                  },
                }
              : {})}
            testID="block-author-signin-notice"
          />
        ) : null}

        <Pressable
          onPress={() => {
            void handleBlockAuthor();
          }}
          disabled={isSubmitting}
          accessibilityRole="button"
          testID="block-author-button"
          style={styles.blockLink}
        >
          <Text
            style={{
              color: colors.accentText,
              fontSize: 12,
              fontWeight: '700',
            }}
          >
            {t('tierLists:report.blockAuthorLink')}
          </Text>
        </Pressable>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  settingsPanel: {
    borderRadius: 15,
    paddingHorizontal: 12,
  },
  settingRow: {
    minHeight: 45,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  blockLink: {
    alignSelf: 'flex-start',
    minHeight: 28,
    justifyContent: 'center',
  },
});
