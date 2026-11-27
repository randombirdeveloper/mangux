import { useState, type ReactElement } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Badge, Button, ErrorBanner, Sheet } from '@/components/ui';
import { useTheme } from '@/theme';
import { chapterProgressModeSchema, trackingStatusSchema } from '@/types';

import { internalScoreToUi } from './rules';
import type {
  ConflictField,
  ConflictResolutionChoice,
  EntryConflictRecord,
  FieldConflict,
} from './types';

export interface ConflictResolutionModalProps {
  readonly visible: boolean;
  readonly conflict: EntryConflictRecord | null;
  readonly onResolve: (choice: ConflictResolutionChoice) => Promise<void>;
  readonly onClose: () => void;
}

export function ConflictResolutionModal({
  visible,
  conflict,
  onResolve,
  onClose,
}: ConflictResolutionModalProps): ReactElement {
  const { t } = useTranslation(['library', 'common', 'errors']);
  const { colors, spacing, typography, highContrast } = useTheme();
  const [submittingChoice, setSubmittingChoice] = useState<ConflictResolutionChoice | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const formatFieldTitle = (fieldConflict: FieldConflict): string => {
    const field: ConflictField = fieldConflict.field;
    if (field === 'score') {
      return t('library:editor.scoreLabel');
    }
    if (field === 'status') {
      return t('library:editor.statusLabel');
    }
    if (field === 'privateNote') {
      return t('library:editor.privateNoteLabel');
    }
    if (field === 'chapterProgress') {
      return t('library:editor.chapterModeLabel');
    }
    const unitSuffix = fieldConflict.unitId !== undefined ? ` (${fieldConflict.unitId})` : '';
    return `${t('library:editor.chapterModeLabel')}${unitSuffix}`;
  };

  const formatFieldValue = (field: ConflictField, rawValue: unknown): string => {
    if (rawValue === null || rawValue === undefined) {
      if (field === 'score') {
        return t('library:editor.scoreUnrated');
      }
      return t('common:states.empty');
    }

    if (field === 'score' && typeof rawValue === 'number') {
      const uiScore = internalScoreToUi(rawValue);
      return uiScore === null ? t('library:editor.scoreUnrated') : `${uiScore} / 10`;
    }

    if (field === 'status') {
      const parsedStatus = trackingStatusSchema.safeParse(rawValue);
      if (parsedStatus.success) {
        return t(`library:statuses.${parsedStatus.data}`);
      }
    }

    if (field === 'chapterProgress') {
      const parsedChapter = chapterProgressModeSchema.safeParse(rawValue);
      if (parsedChapter.success) {
        if (parsedChapter.data.mode === 'counter') {
          return String(parsedChapter.data.chapterCount);
        }
        if (parsedChapter.data.mode === 'label') {
          return parsedChapter.data.lastLabel;
        }
        return String(parsedChapter.data.completedUnitIds.length);
      }
    }

    if (field === 'unitProgress' && typeof rawValue === 'object' && rawValue !== null) {
      const completed = Reflect.get(rawValue, 'completed');
      if (typeof completed === 'boolean') {
        return completed ? t('library:statuses.completed') : t('common:actions.undo');
      }
    }

    if (
      typeof rawValue === 'string' ||
      typeof rawValue === 'number' ||
      typeof rawValue === 'boolean'
    ) {
      return String(rawValue);
    }

    return JSON.stringify(rawValue);
  };

  const handleChoose = async (choice: ConflictResolutionChoice): Promise<void> => {
    setErrorMessage(null);
    setSubmittingChoice(choice);
    try {
      await onResolve(choice);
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
      title={t('library:conflict.title')}
      onClose={onClose}
      testID="conflict-resolution-modal"
      footer={
        <View style={[styles.footerRow, { gap: spacing.xs }]}>
          <Button
            label={t('library:conflict.keepLocal')}
            onPress={() => {
              void handleChoose('keepLocal');
            }}
            variant="secondary"
            loading={submittingChoice === 'keepLocal'}
            disabled={submittingChoice !== null}
            style={styles.footerButton}
            testID="conflict-keep-local-button"
          />
          <Button
            label={t('library:conflict.useServer')}
            onPress={() => {
              void handleChoose('keepServer');
            }}
            variant="primary"
            loading={submittingChoice === 'keepServer'}
            disabled={submittingChoice !== null}
            style={styles.footerButton}
            testID="conflict-keep-server-button"
          />
        </View>
      }
    >
      {conflict !== null ? (
        <View style={{ gap: 12 }}>
          <View
            style={[
              styles.headerCard,
              {
                backgroundColor: colors.surfaceRaised,
                borderColor: highContrast ? colors.border : colors.borderSubtle,
                borderWidth: highContrast ? 2 : 1,
              },
            ]}
          >
            <View style={styles.headerMeta}>
              <Text
                style={{
                  color: colors.text,
                  fontSize: typography.bodyStrong.fontSize,
                  lineHeight: typography.bodyStrong.lineHeight,
                  fontWeight: '700',
                  flex: 1,
                }}
                numberOfLines={2}
              >
                {conflict.serverEntry.snapshotTitle}
              </Text>
              <Badge
                label={t('common:states.conflict')}
                tone="danger"
                iconName="alert-circle-outline"
              />
            </View>
            <Text
              style={{
                color: colors.muted,
                fontSize: typography.caption.fontSize,
                lineHeight: typography.caption.lineHeight,
              }}
            >
              {t('library:conflict.description')}
            </Text>
          </View>

          {errorMessage !== null ? (
            <ErrorBanner
              message={errorMessage}
              tone="danger"
              onDismiss={() => setErrorMessage(null)}
            />
          ) : null}

          <View style={{ gap: 10 }}>
            {conflict.conflicts.map((item, index) => {
              const key = `${item.field}-${item.runId ?? 'all'}-${item.unitId ?? index}`;
              const localFormatted = formatFieldValue(item.field, item.localValue);
              const serverFormatted = formatFieldValue(item.field, item.serverValue);
              return (
                <View
                  key={key}
                  style={[
                    styles.conflictCard,
                    {
                      backgroundColor: colors.surfaceRaised,
                      borderColor: highContrast ? colors.border : colors.borderSubtle,
                      borderWidth: highContrast ? 2 : 1,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: colors.text,
                      fontSize: typography.caption.fontSize + 1,
                      lineHeight: typography.caption.lineHeight,
                      fontWeight: '700',
                    }}
                  >
                    {formatFieldTitle(item)}
                  </Text>
                  <View
                    style={[
                      styles.valuePill,
                      {
                        backgroundColor: colors.surfaceOverlay,
                        borderColor: colors.borderSubtle,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color: colors.text,
                        fontSize: typography.caption.fontSize,
                        lineHeight: typography.caption.lineHeight,
                      }}
                    >
                      {t('library:conflict.localValue', { value: localFormatted })}
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.valuePill,
                      {
                        backgroundColor: colors.accentSoft,
                        borderColor: colors.accentSoftBorder,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color: colors.accentText,
                        fontSize: typography.caption.fontSize,
                        lineHeight: typography.caption.lineHeight,
                        fontWeight: '600',
                      }}
                    >
                      {t('library:conflict.serverValue', { value: serverFormatted })}
                    </Text>
                  </View>
                </View>
              );
            })}
          </View>
        </View>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  headerCard: {
    borderRadius: 15,
    padding: 13,
    gap: 8,
  },
  headerMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  conflictCard: {
    width: '100%',
    borderRadius: 15,
    padding: 13,
    gap: 8,
  },
  valuePill: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  footerButton: {
    flex: 1,
  },
});
