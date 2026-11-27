import { useEffect, useState, type ReactElement } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Badge, Button, ErrorBanner, Sheet, TextInput } from '@/components/ui';
import { useTheme } from '@/theme';
import type { ResolveTierConflictOptions } from '../repository';
import {
  getUnicodeCodePointLength,
  hasControlCharacters,
  normalizeTierText,
} from '../schemas';
import {
  TIER_BOARD_TITLE_MAX_LENGTH,
  type TierConflictRecord,
  type TierConflictResolutionChoice,
} from '../types';

export interface TierConflictModalProps {
  readonly visible: boolean;
  readonly boardTitle: string;
  readonly conflict: TierConflictRecord | null;
  readonly onResolve: (
    choice: TierConflictResolutionChoice,
    options?: ResolveTierConflictOptions,
  ) => Promise<void>;
  readonly onClose: () => void;
  readonly testID?: string;
}

export function TierConflictModal({
  visible,
  boardTitle,
  conflict,
  onResolve,
  onClose,
  testID,
}: TierConflictModalProps): ReactElement {
  const { t } = useTranslation(['tierLists', 'common', 'errors']);
  const { colors, spacing, typography } = useTheme();

  const [copyTitleDraft, setCopyTitleDraft] = useState('');
  const [titleError, setTitleError] = useState<string | null>(null);
  const [submittingChoice, setSubmittingChoice] =
    useState<TierConflictResolutionChoice | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (visible) {
      const baseTitle = conflict?.localDraft?.title ?? boardTitle;
      const derived = `${baseTitle}`.slice(0, TIER_BOARD_TITLE_MAX_LENGTH);
      setCopyTitleDraft(derived);
      setTitleError(null);
      setErrorMessage(null);
    }
  }, [boardTitle, conflict, visible]);

  const isDeletedOnServer = conflict?.reason === 'deletedOnServer';

  const handleResolve = async (choice: TierConflictResolutionChoice): Promise<void> => {
    setErrorMessage(null);
    let options: ResolveTierConflictOptions | undefined;

    if (choice === 'saveLocalAsNewPrivate') {
      const normalized = normalizeTierText(copyTitleDraft);
      if (hasControlCharacters(normalized)) {
        setTitleError(t('tierLists:editor.validation.controlCharsNotAllowed'));
        return;
      }
      const length = getUnicodeCodePointLength(normalized);
      if (length === 0) {
        setTitleError(t('tierLists:editor.validation.titleRequired'));
        return;
      }
      if (length > TIER_BOARD_TITLE_MAX_LENGTH) {
        setTitleError(
          t('tierLists:editor.validation.titleTooLong', { max: TIER_BOARD_TITLE_MAX_LENGTH }),
        );
        return;
      }
      options = { newTitle: normalized };
    }

    setSubmittingChoice(choice);
    try {
      await onResolve(choice, options);
      onClose();
    } catch {
      setErrorMessage(t('errors:saveFailed'));
    } finally {
      setSubmittingChoice(null);
    }
  };

  return (
    <Sheet
      visible={visible && conflict !== null}
      title={t('tierLists:conflict.title')}
      onClose={onClose}
      testID={testID ?? 'tier-conflict-modal'}
    >
      {conflict !== null ? (
        <View style={{ gap: spacing.md }}>
          <View style={styles.headerRow}>
            <Text
              style={{
                color: colors.text,
                fontSize: typography.bodyStrong.fontSize,
                fontWeight: typography.bodyStrong.fontWeight,
                flex: 1,
              }}
              numberOfLines={2}
            >
              {boardTitle}
            </Text>
            <Badge label={t('common:states.conflict')} tone="danger" />
          </View>

          <Text
            style={{
              color: colors.muted,
              fontSize: typography.body.fontSize,
              lineHeight: typography.body.lineHeight,
            }}
          >
            {isDeletedOnServer
              ? t('tierLists:errors.boardDeletedOnServer')
              : t('tierLists:conflict.description')}
          </Text>

          {errorMessage !== null ? (
            <ErrorBanner
              message={errorMessage}
              tone="danger"
              onDismiss={() => setErrorMessage(null)}
            />
          ) : null}

          {conflict.localDraft !== null ? (
            <TextInput
              label={t('tierLists:create.titleLabel')}
              value={copyTitleDraft}
              onChangeText={(next) => {
                setCopyTitleDraft(next);
                setTitleError(null);
              }}
              error={titleError}
              editable={submittingChoice === null}
              testID="tier-conflict-copy-title-input"
            />
          ) : null}

          <View style={{ gap: spacing.xs }}>
            <Button
              label={t('tierLists:conflict.useServer')}
              variant="primary"
              loading={submittingChoice === 'useServer'}
              disabled={submittingChoice !== null}
              fullWidth
              onPress={() => {
                void handleResolve('useServer');
              }}
              testID="tier-conflict-use-server"
            />

            {conflict.localDraft !== null ? (
              <Button
                label={t('tierLists:conflict.saveLocalCopy')}
                variant="secondary"
                loading={submittingChoice === 'saveLocalAsNewPrivate'}
                disabled={submittingChoice !== null}
                fullWidth
                onPress={() => {
                  void handleResolve('saveLocalAsNewPrivate');
                }}
                testID="tier-conflict-save-local-copy"
              />
            ) : null}

            {!isDeletedOnServer ? (
              <Button
                label={t('tierLists:conflict.keepEditing')}
                variant="outline"
                loading={submittingChoice === 'keepEditingOnServer'}
                disabled={submittingChoice !== null}
                fullWidth
                onPress={() => {
                  void handleResolve('keepEditingOnServer');
                }}
                testID="tier-conflict-keep-editing"
              />
            ) : null}
          </View>
        </View>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
});
