import { useEffect, useState, type ReactElement } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import {
  Badge,
  Button,
  Dialog,
  ErrorBanner,
  Select,
  Sheet,
  Switch,
  Tabs,
  TextInput,
  type SelectOption,
  type TabOption,
} from '@/components/ui';
import { useTheme } from '@/theme';
import type { TrackingStatus, UserMediaEntry } from '@/types';

import { internalScoreToUi } from './rules';
import { useLibraryRepository } from './use-library';
import { useTrackProgress } from './use-track-progress';

export interface TrackingEditorSheetProps {
  readonly visible: boolean;
  readonly scopeId: string;
  readonly entry: UserMediaEntry | null;
  readonly onClose: () => void;
}

type ScoreSelectValue = 'unrated' | `${number}`;
type EditableChapterMode = 'counter' | 'label';

const TRACKING_STATUSES: readonly TrackingStatus[] = [
  'planned',
  'inProgress',
  'completed',
  'paused',
  'dropped',
];

const HALF_STEP_SCORES: readonly number[] = [
  0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10,
];

function scoreToSelectValue(score: number | null): ScoreSelectValue {
  const uiScore = internalScoreToUi(score);
  if (uiScore === null) {
    return 'unrated';
  }
  return `${uiScore}`;
}

function selectValueToUiScore(value: ScoreSelectValue): number | null {
  if (value === 'unrated') {
    return null;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function TrackingEditorSheet({
  visible,
  scopeId,
  entry,
  onClose,
}: TrackingEditorSheetProps): ReactElement {
  const { t } = useTranslation(['library', 'common', 'errors']);
  const { colors, radii, spacing, typography } = useTheme();
  const repository = useLibraryRepository();
  const {
    updateStatus,
    setScore,
    setChapterCounter,
    setChapterLabel,
    setFavorite,
    setShowcase,
    setPrivateNote,
    startRewatch,
    undoAction,
    deleteEntry,
    isMutating,
  } = useTrackProgress(scopeId);

  const [status, setStatus] = useState<TrackingStatus>('planned');
  const [scoreValue, setScoreValue] = useState<ScoreSelectValue>('unrated');
  const [chapterEditMode, setChapterEditMode] = useState<EditableChapterMode>('counter');
  const [chapterCountText, setChapterCountText] = useState('0');
  const [chapterLabelText, setChapterLabelText] = useState('');
  const [volumeCountText, setVolumeCountText] = useState('0');
  const [isFavorite, setIsFavorite] = useState(false);
  const [showInShowcase, setShowInShowcase] = useState(false);
  const [privateNote, setPrivateNoteDraft] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [deleteConfirmVisible, setDeleteConfirmVisible] = useState(false);
  const [latestActionId, setLatestActionId] = useState<string | null>(null);

  useEffect(() => {
    if (!visible || entry === null) {
      return;
    }
    setStatus(entry.status);
    setScoreValue(scoreToSelectValue(entry.score));
    setIsFavorite(entry.isFavorite);
    setShowInShowcase(entry.isManual ? false : entry.showInShowcase);
    setPrivateNoteDraft(entry.privateNote ?? '');
    setVolumeCountText(String(entry.chapterProgress.volumeCount));
    if (entry.chapterProgress.mode === 'counter') {
      setChapterEditMode('counter');
      setChapterCountText(String(entry.chapterProgress.chapterCount));
      setChapterLabelText('');
    } else if (entry.chapterProgress.mode === 'label') {
      setChapterEditMode('label');
      setChapterLabelText(entry.chapterProgress.lastLabel);
      setChapterCountText('0');
    } else {
      setChapterEditMode('counter');
      setChapterCountText(String(entry.chapterProgress.completedUnitIds.length));
      setChapterLabelText('');
    }
    setErrorMessage(null);
  }, [visible, entry?.id, entry?.revision]);

  useEffect(() => {
    let active = true;
    if (!visible || entry === null) {
      setLatestActionId(null);
      return;
    }
    const loadLatestEvent = async (): Promise<void> => {
      const events = await repository.listTrackingEvents(scopeId, entry.mediaId);
      const last = events[events.length - 1];
      if (active) {
        setLatestActionId(last !== undefined ? last.actionId : null);
      }
    };
    void loadLatestEvent();
    return () => {
      active = false;
    };
  }, [visible, entry?.mediaId, entry?.revision, repository, scopeId]);

  const statusOptions: readonly SelectOption<TrackingStatus>[] = TRACKING_STATUSES.map((item) => ({
    value: item,
    label: t(`library:statuses.${item}`),
  }));

  const scoreOptions: readonly SelectOption<ScoreSelectValue>[] = [
    {
      value: 'unrated',
      label: t('library:editor.scoreUnrated'),
    },
    ...HALF_STEP_SCORES.map((val): SelectOption<ScoreSelectValue> => ({
      value: `${val}`,
      label: `${val} / 10`,
    })),
  ];

  const chapterModeTabs: readonly TabOption<EditableChapterMode>[] = [
    { value: 'counter', label: t('library:editor.chapterCounterLabel') },
    { value: 'label', label: t('library:editor.chapterLabelInput') },
  ];

  const handleSave = async (): Promise<void> => {
    if (entry === null) {
      return;
    }
    setErrorMessage(null);

    const parsedVolume = Number(volumeCountText.trim());
    if (
      entry.trackingFormat === 'chapter' &&
      (!Number.isInteger(parsedVolume) || parsedVolume < 0)
    ) {
      setErrorMessage(t('errors:validation'));
      return;
    }

    const parsedChapterCount = Number(chapterCountText.trim().replace(',', '.'));
    if (
      entry.trackingFormat === 'chapter' &&
      entry.chapterProgress.mode !== 'units' &&
      chapterEditMode === 'counter' &&
      (!Number.isFinite(parsedChapterCount) || parsedChapterCount < 0)
    ) {
      setErrorMessage(t('errors:validation'));
      return;
    }

    if (
      entry.trackingFormat === 'chapter' &&
      entry.chapterProgress.mode !== 'units' &&
      chapterEditMode === 'label' &&
      chapterLabelText.trim().length === 0
    ) {
      setErrorMessage(t('errors:validation'));
      return;
    }

    try {
      if (status !== entry.status) {
        await updateStatus({ mediaId: entry.mediaId, status });
      }

      const nextUiScore = selectValueToUiScore(scoreValue);
      const currentUiScore = internalScoreToUi(entry.score);
      if (nextUiScore !== currentUiScore) {
        await setScore({ mediaId: entry.mediaId, uiScore: nextUiScore });
      }

      if (entry.trackingFormat === 'chapter' && entry.chapterProgress.mode !== 'units') {
        if (chapterEditMode === 'counter') {
          const needsUpdate =
            entry.chapterProgress.mode !== 'counter' ||
            entry.chapterProgress.chapterCount !== parsedChapterCount ||
            entry.chapterProgress.volumeCount !== parsedVolume;
          if (needsUpdate) {
            await setChapterCounter({
              mediaId: entry.mediaId,
              chapterCount: parsedChapterCount,
              volumeCount: parsedVolume,
              confirmResume: true,
            });
          }
        } else {
          const trimmedLabel = chapterLabelText.trim();
          const needsUpdate =
            entry.chapterProgress.mode !== 'label' ||
            entry.chapterProgress.lastLabel !== trimmedLabel ||
            entry.chapterProgress.volumeCount !== parsedVolume;
          if (needsUpdate) {
            await setChapterLabel({
              mediaId: entry.mediaId,
              lastLabel: trimmedLabel,
              volumeCount: parsedVolume,
              confirmResume: true,
            });
          }
        }
      }

      if (isFavorite !== entry.isFavorite) {
        await setFavorite({ mediaId: entry.mediaId, isFavorite });
      }

      if (!entry.isManual && showInShowcase !== entry.showInShowcase) {
        await setShowcase({ mediaId: entry.mediaId, showInShowcase });
      }

      const normalizedNote = privateNote.trim().length > 0 ? privateNote : null;
      if (normalizedNote !== entry.privateNote) {
        await setPrivateNote({ mediaId: entry.mediaId, privateNote: normalizedNote });
      }

      onClose();
    } catch {
      setErrorMessage(t('errors:saveFailed'));
    }
  };

  const handleStartRewatch = async (): Promise<void> => {
    if (entry === null) {
      return;
    }
    setErrorMessage(null);
    try {
      await startRewatch({ mediaId: entry.mediaId });
      onClose();
    } catch {
      setErrorMessage(t('errors:saveFailed'));
    }
  };

  const handleUndoLast = async (): Promise<void> => {
    if (latestActionId === null) {
      return;
    }
    setErrorMessage(null);
    try {
      const result = await undoAction({ actionId: latestActionId });
      if (result.outcome === 'conflict') {
        setErrorMessage(t('errors:conflict'));
        return;
      }
      if (result.outcome === 'notFound') {
        setErrorMessage(t('errors:notFound'));
        return;
      }
      onClose();
    } catch {
      setErrorMessage(t('errors:saveFailed'));
    }
  };

  const handleConfirmDelete = async (): Promise<void> => {
    if (entry === null) {
      return;
    }
    setErrorMessage(null);
    try {
      await deleteEntry({ mediaId: entry.mediaId });
      setDeleteConfirmVisible(false);
      onClose();
    } catch {
      setDeleteConfirmVisible(false);
      setErrorMessage(t('errors:saveFailed'));
    }
  };

  return (
    <>
      <Sheet
        visible={visible && entry !== null}
        title={entry !== null ? entry.snapshotTitle : t('library:editor.title')}
        onClose={onClose}
        testID="tracking-editor-sheet"
        footer={
          <View style={[styles.footerRow, { gap: spacing.sm }]}>
            <Button
              label={t('common:actions.cancel')}
              onPress={onClose}
              variant="outline"
              disabled={isMutating}
              style={styles.footerButton}
            />
            <Button
              label={t('common:actions.save')}
              onPress={() => {
                void handleSave();
              }}
              variant="primary"
              loading={isMutating}
              style={styles.footerButton}
              testID="tracking-editor-save-button"
            />
          </View>
        }
      >
        {entry !== null ? (
          <View style={{ gap: spacing.md }}>
            <View style={[styles.metaBadges, { gap: spacing.xs }]}>
              <Badge label={t(`common:mediaKinds.${entry.mediaKind}`)} tone="neutral" />
              <Badge
                label={t('library:progress.runLabel', { run: entry.runCount })}
                tone="accent"
              />
              {entry.isManual ? <Badge label={t('common:badges.manual')} tone="neutral" /> : null}
            </View>

            {errorMessage !== null ? (
              <ErrorBanner
                message={errorMessage}
                tone="danger"
                onDismiss={() => setErrorMessage(null)}
                testID="tracking-editor-error-banner"
              />
            ) : null}

            <Select
              label={t('library:editor.statusLabel')}
              value={status}
              options={statusOptions}
              onChange={setStatus}
              testID="tracking-editor-status-select"
            />

            <Select
              label={t('library:editor.scoreLabel')}
              value={scoreValue}
              options={scoreOptions}
              onChange={setScoreValue}
              testID="tracking-editor-score-select"
            />

            {entry.trackingFormat === 'chapter' && entry.chapterProgress.mode !== 'units' ? (
              <View
                style={[
                  styles.sectionBox,
                  {
                    backgroundColor: colors.surfaceRaised,
                    borderColor: colors.border,
                    borderRadius: radii.md,
                    padding: spacing.sm,
                    gap: spacing.sm,
                  },
                ]}
              >
                <Text
                  style={{
                    color: colors.text,
                    fontSize: typography.bodyStrong.fontSize,
                    lineHeight: typography.bodyStrong.lineHeight,
                    fontWeight: typography.bodyStrong.fontWeight,
                  }}
                >
                  {t('library:editor.chapterModeLabel')}
                </Text>
                <Tabs
                  options={chapterModeTabs}
                  value={chapterEditMode}
                  onChange={setChapterEditMode}
                  accessibilityLabel={t('library:editor.chapterModeLabel')}
                />
                {chapterEditMode === 'counter' ? (
                  <TextInput
                    label={t('library:editor.chapterCounterLabel')}
                    value={chapterCountText}
                    onChangeText={setChapterCountText}
                    keyboardType="decimal-pad"
                    testID="tracking-editor-chapter-counter-input"
                  />
                ) : (
                  <TextInput
                    label={t('library:editor.chapterLabelInput')}
                    value={chapterLabelText}
                    onChangeText={setChapterLabelText}
                    clearable
                    testID="tracking-editor-chapter-label-input"
                  />
                )}
                <TextInput
                  label={t('library:editor.volumeCounterLabel')}
                  value={volumeCountText}
                  onChangeText={setVolumeCountText}
                  keyboardType="number-pad"
                  testID="tracking-editor-volume-counter-input"
                />
              </View>
            ) : null}

            <Switch
              label={t('library:editor.favoriteLabel')}
              value={isFavorite}
              onValueChange={setIsFavorite}
              testID="tracking-editor-favorite-switch"
            />

            <Switch
              label={t('library:editor.showcaseLabel')}
              {...(entry.isManual ? { description: t('library:manual.subtitle') } : {})}
              value={entry.isManual ? false : showInShowcase}
              onValueChange={setShowInShowcase}
              disabled={entry.isManual}
              testID="tracking-editor-showcase-switch"
            />

            <TextInput
              label={t('library:editor.privateNoteLabel')}
              value={privateNote}
              onChangeText={setPrivateNoteDraft}
              placeholder={t('library:editor.privateNotePlaceholder')}
              multiline
              numberOfLines={3}
              clearable
              testID="tracking-editor-note-input"
            />

            <View style={[styles.secondaryActions, { gap: spacing.xs }]}>
              {entry.trackingFormat !== 'chapter' ? (
                <Button
                  label={t('library:actions.startRewatch')}
                  onPress={() => {
                    void handleStartRewatch();
                  }}
                  variant="secondary"
                  disabled={isMutating}
                  testID="tracking-editor-rewatch-button"
                />
              ) : null}

              {latestActionId !== null ? (
                <Button
                  label={t('common:actions.undo')}
                  onPress={() => {
                    void handleUndoLast();
                  }}
                  variant="outline"
                  disabled={isMutating}
                  testID="tracking-editor-undo-button"
                />
              ) : null}

              <Button
                label={t('library:actions.removeEntry')}
                onPress={() => setDeleteConfirmVisible(true)}
                variant="danger"
                disabled={isMutating}
                testID="tracking-editor-delete-button"
              />
            </View>
          </View>
        ) : null}
      </Sheet>

      <Dialog
        visible={deleteConfirmVisible}
        title={t('library:editor.deleteConfirmTitle')}
        description={t('library:editor.deleteConfirmBody')}
        onClose={() => setDeleteConfirmVisible(false)}
        primaryAction={{
          label: t('common:actions.delete'),
          onPress: () => {
            void handleConfirmDelete();
          },
          destructive: true,
          loading: isMutating,
        }}
        secondaryAction={{
          label: t('common:actions.cancel'),
          onPress: () => setDeleteConfirmVisible(false),
        }}
        testID="tracking-editor-delete-dialog"
      />
    </>
  );
}

const styles = StyleSheet.create({
  metaBadges: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
  },
  sectionBox: {
    borderWidth: 1,
  },
  secondaryActions: {
    flexDirection: 'column',
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  footerButton: {
    flex: 1,
  },
});
