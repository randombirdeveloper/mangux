import { useEffect, useState, type ReactElement } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import {
  Badge,
  Button,
  ErrorBanner,
  Sheet,
  Tabs,
  TextInput,
  type TabOption,
} from '@/components/ui';
import { useTheme } from '@/theme';
import type { PrimaryMediaKind, UserMediaEntry } from '@/types';

import type { ManualMediaInput } from './types';
import { useTrackProgress } from './use-track-progress';

export interface ManualMediaModalProps {
  readonly visible: boolean;
  readonly scopeId: string;
  readonly initialTitle?: string;
  readonly onClose: () => void;
  readonly onCreated?: (entry: UserMediaEntry) => void;
}

const PRIMARY_MEDIA_KINDS: readonly PrimaryMediaKind[] = [
  'movie',
  'series',
  'anime',
  'manga',
  'manhwa',
];

function parseOptionalPositiveInt(
  raw: string,
): { readonly ok: true; readonly value: number | null } | { readonly ok: false } {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: true, value: null };
  }
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    return { ok: false };
  }
  return { ok: true, value: parsed };
}

function parseOptionalPositiveNumber(
  raw: string,
): { readonly ok: true; readonly value: number | null } | { readonly ok: false } {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: true, value: null };
  }
  const parsed = Number(trimmed.replace(',', '.'));
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return { ok: false };
  }
  return { ok: true, value: parsed };
}

export function ManualMediaModal({
  visible,
  scopeId,
  initialTitle,
  onClose,
  onCreated,
}: ManualMediaModalProps): ReactElement {
  const { t } = useTranslation(['library', 'common', 'errors']);
  const { colors, spacing, typography } = useTheme();
  const { createManualMedia, isMutating } = useTrackProgress(scopeId);

  const [kind, setKind] = useState<PrimaryMediaKind>('movie');
  const [title, setTitle] = useState(initialTitle ?? '');
  const [totalUnitsText, setTotalUnitsText] = useState('');
  const [runtimeText, setRuntimeText] = useState('');
  const [lastChapterLabel, setLastChapterLabel] = useState('');
  const [titleError, setTitleError] = useState<string | null>(null);
  const [totalUnitsError, setTotalUnitsError] = useState<string | null>(null);
  const [runtimeError, setRuntimeError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (visible && initialTitle !== undefined && title.trim().length === 0) {
      setTitle(initialTitle);
    }
  }, [visible, initialTitle, title]);

  const kindOptions: readonly TabOption<PrimaryMediaKind>[] = PRIMARY_MEDIA_KINDS.map(
    (itemKind) => ({
      value: itemKind,
      label: t(`common:mediaKinds.${itemKind}`),
    }),
  );

  const isReadingKind = kind === 'manga' || kind === 'manhwa';
  const showTotalUnits = kind !== 'movie';
  const showRuntime = kind === 'movie' || kind === 'series' || kind === 'anime';

  const resetForm = (): void => {
    setKind('movie');
    setTitle('');
    setTotalUnitsText('');
    setRuntimeText('');
    setLastChapterLabel('');
    setTitleError(null);
    setTotalUnitsError(null);
    setRuntimeError(null);
    setSubmitError(null);
  };

  const handleClose = (): void => {
    setSubmitError(null);
    setTitleError(null);
    setTotalUnitsError(null);
    setRuntimeError(null);
    onClose();
  };

  const handleSave = async (): Promise<void> => {
    setTitleError(null);
    setTotalUnitsError(null);
    setRuntimeError(null);
    setSubmitError(null);

    const trimmedTitle = title.trim();
    if (trimmedTitle.length === 0) {
      setTitleError(t('errors:validation'));
      return;
    }

    const totalUnitsParsed = showTotalUnits
      ? parseOptionalPositiveInt(totalUnitsText)
      : { ok: true, value: null };
    if (!totalUnitsParsed.ok) {
      setTotalUnitsError(t('errors:validation'));
      return;
    }

    const runtimeParsed = showRuntime
      ? parseOptionalPositiveNumber(runtimeText)
      : { ok: true, value: null };
    if (!runtimeParsed.ok) {
      setRuntimeError(t('errors:validation'));
      return;
    }

    const trimmedChapterLabel = lastChapterLabel.trim();
    const input: ManualMediaInput = {
      kind,
      title: trimmedTitle,
      totalUnits: totalUnitsParsed.value,
      runtimeMinutes: runtimeParsed.value,
      lastChapterLabel:
        isReadingKind && trimmedChapterLabel.length > 0 ? trimmedChapterLabel : null,
    };

    try {
      const created = await createManualMedia({ input });
      resetForm();
      if (onCreated !== undefined) {
        onCreated(created.entry);
      }
      onClose();
    } catch {
      setSubmitError(t('errors:saveFailed'));
    }
  };

  return (
    <Sheet
      visible={visible}
      title={t('library:manual.title')}
      onClose={handleClose}
      testID="manual-media-modal"
      footer={
        <View style={[styles.footerRow, { gap: spacing.sm }]}>
          <Button
            label={t('common:actions.cancel')}
            onPress={handleClose}
            variant="outline"
            disabled={isMutating}
            style={styles.footerButton}
          />
          <Button
            label={t('library:manual.saveButton')}
            onPress={() => {
              void handleSave();
            }}
            variant="primary"
            loading={isMutating}
            style={styles.footerButton}
            testID="manual-media-save-button"
          />
        </View>
      }
    >
      <View
        style={[
          styles.privacyBox,
          {
            backgroundColor: colors.surfaceRaised,
            borderColor: colors.border,
            padding: spacing.sm,
            gap: spacing.xs,
          },
        ]}
      >
        <View style={styles.privacyHeader}>
          <Badge label={t('common:badges.private')} tone="neutral" />
          <Badge label={t('common:badges.manual')} tone="accent" />
        </View>
        <Text
          style={{
            color: colors.muted,
            fontSize: typography.caption.fontSize,
            lineHeight: typography.caption.lineHeight,
          }}
        >
          {t('library:manual.subtitle')}
        </Text>
      </View>

      {submitError !== null ? (
        <ErrorBanner
          message={submitError}
          tone="danger"
          onDismiss={() => setSubmitError(null)}
          testID="manual-media-error-banner"
        />
      ) : null}

      <View style={{ gap: spacing.xs }}>
        <Text
          style={{
            color: colors.text,
            fontSize: typography.bodyStrong.fontSize,
            lineHeight: typography.bodyStrong.lineHeight,
            fontWeight: typography.bodyStrong.fontWeight,
          }}
        >
          {t('library:manual.kindLabel')}
        </Text>
        <Tabs
          options={kindOptions}
          value={kind}
          onChange={setKind}
          accessibilityLabel={t('library:manual.kindLabel')}
          testID="manual-media-kind-tabs"
        />
      </View>

      <TextInput
        label={t('library:manual.titleLabel')}
        value={title}
        onChangeText={(next) => {
          setTitle(next);
          if (titleError !== null) {
            setTitleError(null);
          }
        }}
        placeholder={t('library:manual.titlePlaceholder')}
        error={titleError}
        clearable
        testID="manual-media-title-input"
      />

      {showTotalUnits ? (
        <TextInput
          label={t('library:manual.totalUnitsLabel')}
          value={totalUnitsText}
          onChangeText={(next) => {
            setTotalUnitsText(next);
            if (totalUnitsError !== null) {
              setTotalUnitsError(null);
            }
          }}
          placeholder={t('library:manual.totalUnitsPlaceholder')}
          keyboardType="number-pad"
          error={totalUnitsError}
          testID="manual-media-total-units-input"
        />
      ) : null}

      {showRuntime ? (
        <TextInput
          label={t('library:manual.runtimeLabel')}
          value={runtimeText}
          onChangeText={(next) => {
            setRuntimeText(next);
            if (runtimeError !== null) {
              setRuntimeError(null);
            }
          }}
          placeholder={t('library:manual.runtimePlaceholder')}
          keyboardType="decimal-pad"
          error={runtimeError}
          testID="manual-media-runtime-input"
        />
      ) : null}

      {isReadingKind ? (
        <TextInput
          label={t('library:editor.chapterLabelInput')}
          value={lastChapterLabel}
          onChangeText={setLastChapterLabel}
          placeholder={t('library:editor.chapterLabelInput')}
          clearable
          testID="manual-media-chapter-label-input"
        />
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  privacyBox: {
    borderWidth: 1,
    borderRadius: 12,
  },
  privacyHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  footerButton: {
    flex: 1,
  },
});
