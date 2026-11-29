import Ionicons from '@expo/vector-icons/Ionicons';
import { useState, type ReactElement } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Dialog, ErrorBanner, TextInput } from '@/components/ui';
import { useTheme } from '@/theme';

import { parseBirthDateIso } from './age-policy';
import { useAuth } from './use-auth';

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MIN_BIRTH_YEAR = 1900;

export function formatBirthDateInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 4) {
    return digits;
  }
  if (digits.length <= 6) {
    return `${digits.slice(0, 4)}-${digits.slice(4)}`;
  }
  return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
}

export type BirthDateValidationErrorKey =
  | 'auth:validation.birthDateRequired'
  | 'auth:validation.birthDateInvalid'
  | 'auth:validation.birthDateFuture';

export type ValidateBirthDateResult =
  | { readonly ok: true; readonly value: string }
  | { readonly ok: false; readonly errorKey: BirthDateValidationErrorKey };

export function validateBirthDateInput(
  raw: string,
  now: Date = new Date(),
): ValidateBirthDateResult {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: false, errorKey: 'auth:validation.birthDateRequired' };
  }

  const parsed = parseBirthDateIso(trimmed, now);
  if (parsed !== null) {
    return { ok: true, value: parsed };
  }

  const match = ISO_DATE_PATTERN.exec(trimmed);
  if (match !== null) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (year >= MIN_BIRTH_YEAR && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      const candidate = new Date(Date.UTC(year, month - 1, day));
      if (
        candidate.getUTCFullYear() === year &&
        candidate.getUTCMonth() === month - 1 &&
        candidate.getUTCDate() === day
      ) {
        const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
        if (candidate.getTime() > todayUtc) {
          return { ok: false, errorKey: 'auth:validation.birthDateFuture' };
        }
      }
    }
  }

  return { ok: false, errorKey: 'auth:validation.birthDateInvalid' };
}

export interface BirthDateGateModalProps {
  readonly visible: boolean;
  readonly onCompleted?: () => void;
}

export function BirthDateGateModal({
  visible,
  onCompleted,
}: BirthDateGateModalProps): ReactElement {
  const { t } = useTranslation(['auth', 'errors']);
  const { colors } = useTheme();
  const { setBirthDate, clearAuthError } = useAuth();

  const [birthDateInput, setBirthDateInput] = useState('');
  const [birthDateError, setBirthDateError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (): Promise<void> => {
    clearAuthError();
    setSubmitError(null);

    const validation = validateBirthDateInput(birthDateInput);
    if (!validation.ok) {
      setBirthDateError(t(validation.errorKey));
      return;
    }

    setBirthDateError(null);
    setSubmitting(true);
    try {
      const result = await setBirthDate(validation.value);
      if (result.ok) {
        setBirthDateInput('');
        if (onCompleted !== undefined) {
          onCompleted();
        }
        return;
      }

      if (result.error.kind === 'network') {
        setSubmitError(t('errors:network'));
      } else if (result.error.kind === 'timeout') {
        setSubmitError(t('errors:timeout'));
      } else if (result.error.kind === 'validation') {
        setSubmitError(t('auth:validation.birthDateInvalid'));
      } else if (result.error.kind === 'reauthRequired' || result.error.kind === 'unauthorized') {
        setSubmitError(t('errors:reauthRequired'));
      } else {
        setSubmitError(t('errors:unknown'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      visible={visible}
      title={t('auth:birthDateGate.title')}
      description={t('auth:birthDateGate.subtitle')}
      onClose={() => undefined}
      primaryAction={{
        label: t('auth:birthDateGate.submit'),
        onPress: () => {
          void handleSubmit();
        },
        loading: submitting,
        disabled: submitting,
      }}
      testID="birth-date-gate-modal"
    >
      <View style={styles.body}>
        {submitError !== null ? (
          <ErrorBanner
            message={submitError}
            tone="danger"
            onDismiss={() => setSubmitError(null)}
            testID="birth-date-gate-error"
          />
        ) : null}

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
          hint={t('auth:birthDateGate.privacyHint')}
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
          testID="birth-date-gate-input"
        />
      </View>
    </Dialog>
  );
}

const styles = StyleSheet.create({
  body: {
    gap: 12,
  },
});
