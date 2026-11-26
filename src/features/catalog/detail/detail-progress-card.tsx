import type { ReactElement } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import {
  Badge,
  Button,
  ErrorBanner,
  Select,
  Switch,
  TextInput,
  type SelectOption,
} from '@/components/ui';
import { internalScoreToUi } from '@/features/library';
import { formatLocalizedNumber } from '@/i18n';
import { useTheme } from '@/theme';
import type { TrackingStatus, UiLanguage, UserMediaEntry } from '@/types';

const TRACKING_STATUS_LIST: readonly TrackingStatus[] = [
  'planned',
  'inProgress',
  'completed',
  'paused',
  'dropped',
];

const SCORE_OPTIONS_VALUES: readonly string[] = [
  'unrated',
  '0',
  '0.5',
  '1',
  '1.5',
  '2',
  '2.5',
  '3',
  '3.5',
  '4',
  '4.5',
  '5',
  '5.5',
  '6',
  '6.5',
  '7',
  '7.5',
  '8',
  '8.5',
  '9',
  '9.5',
  '10',
];

export interface DetailProgressCardProps {
  readonly entry: UserMediaEntry | null;
  readonly hasChapterUnits: boolean;
  readonly activeRunCompletedCount: number;
  readonly uiLanguage: UiLanguage;
  readonly isMutating: boolean;
  readonly mutationErrorMessage: string | null;
  readonly lastActionId: string | null;
  readonly noteDraft: string;
  readonly chapterCounterDraft: string;
  readonly chapterLabelDraft: string;
  readonly volumeCounterDraft: string;
  readonly onChangeNoteDraft: (text: string) => void;
  readonly onChangeChapterCounterDraft: (text: string) => void;
  readonly onChangeChapterLabelDraft: (text: string) => void;
  readonly onChangeVolumeCounterDraft: (text: string) => void;
  readonly onClearError: () => void;
  readonly onAddToList: () => void;
  readonly onUndoLast: () => void;
  readonly onStatusChange: (status: TrackingStatus) => void;
  readonly onCompleteMovie: () => void;
  readonly onIncrement: () => void;
  readonly onStartRewatch: () => void;
  readonly onSaveChapterCounter: (chapterCount: number, volumeCount: number) => void;
  readonly onSaveChapterLabel: (lastLabel: string, volumeCount: number) => void;
  readonly onScoreChange: (rawValue: string) => void;
  readonly onFavoriteChange: (isFavorite: boolean) => void;
  readonly onShowcaseChange: (showInShowcase: boolean) => void;
  readonly onSaveNote: () => void;
  readonly onRequestDelete: () => void;
}

export function DetailProgressCard({
  entry,
  hasChapterUnits,
  activeRunCompletedCount,
  uiLanguage,
  isMutating,
  mutationErrorMessage,
  lastActionId,
  noteDraft,
  chapterCounterDraft,
  chapterLabelDraft,
  volumeCounterDraft,
  onChangeNoteDraft,
  onChangeChapterCounterDraft,
  onChangeChapterLabelDraft,
  onChangeVolumeCounterDraft,
  onClearError,
  onAddToList,
  onUndoLast,
  onStatusChange,
  onCompleteMovie,
  onIncrement,
  onStartRewatch,
  onSaveChapterCounter,
  onSaveChapterLabel,
  onScoreChange,
  onFavoriteChange,
  onShowcaseChange,
  onSaveNote,
  onRequestDelete,
}: DetailProgressCardProps): ReactElement {
  const { t } = useTranslation(['common', 'catalog', 'library']);
  const { colors, radii, spacing, typography, highContrast } = useTheme();

  const statusOptions: readonly SelectOption<TrackingStatus>[] = TRACKING_STATUS_LIST.map(
    (status) => ({
      value: status,
      label: t(`library:statuses.${status}`),
    }),
  );

  const scoreOptions: readonly SelectOption<string>[] = SCORE_OPTIONS_VALUES.map((val) => ({
    value: val,
    label:
      val === 'unrated'
        ? t('library:editor.scoreUnrated')
        : t('common:units.scoreOutOf', {
            score: formatLocalizedNumber(Number.parseFloat(val), uiLanguage, {
              maximumFractionDigits: 1,
            }),
            scale: formatLocalizedNumber(10, uiLanguage, { maximumFractionDigits: 0 }),
          }),
  }));

  const currentScoreValue =
    entry === null || entry.score === null
      ? 'unrated'
      : String(internalScoreToUi(entry.score) ?? 'unrated');

  return (
    <View
      style={[
        styles.sectionCard,
        {
          backgroundColor: colors.surfaceRaised,
          borderColor: colors.border,
          borderWidth: highContrast ? 2 : 1,
          borderRadius: radii.lg,
          padding: spacing.md,
          gap: spacing.md,
        },
      ]}
    >
      <View style={styles.sectionHeaderRow}>
        <Text
          accessibilityRole="header"
          style={{
            color: colors.text,
            fontSize: typography.subtitle.fontSize,
            lineHeight: typography.subtitle.lineHeight,
            fontWeight: typography.subtitle.fontWeight,
            flex: 1,
          }}
        >
          {t('catalog:detail.yourTracking')}
        </Text>
        {lastActionId !== null ? (
          <Button
            label={t('common:actions.undo')}
            variant="outline"
            size="sm"
            onPress={onUndoLast}
            disabled={isMutating}
          />
        ) : null}
      </View>

      {mutationErrorMessage !== null ? (
        <ErrorBanner
          tone="danger"
          message={mutationErrorMessage}
          onDismiss={onClearError}
        />
      ) : null}

      {entry === null ? (
        <Button
          label={t('catalog:detail.addToList')}
          variant="primary"
          fullWidth
          loading={isMutating}
          onPress={onAddToList}
        />
      ) : (
        <View style={{ gap: spacing.md }}>
          <Select
            label={t('library:editor.statusLabel')}
            value={entry.status}
            options={statusOptions}
            onChange={onStatusChange}
            disabled={isMutating}
          />

          <View style={[styles.actionRow, { gap: spacing.xs }]}>
            {entry.trackingFormat === 'movie' ? (
              <>
                <Button
                  label={t('library:actions.markWatched')}
                  variant="primary"
                  size="sm"
                  loading={isMutating}
                  onPress={onCompleteMovie}
                />
                <Button
                  label={t('library:actions.startRewatch')}
                  variant="outline"
                  size="sm"
                  disabled={isMutating}
                  onPress={onStartRewatch}
                />
                <Badge
                  label={t('library:progress.runLabel', { run: entry.runCount })}
                  tone="neutral"
                />
              </>
            ) : entry.trackingFormat === 'episode' ? (
              <>
                <Button
                  label={t('library:actions.increment')}
                  variant="primary"
                  size="sm"
                  loading={isMutating}
                  onPress={onIncrement}
                />
                <Button
                  label={t('library:actions.startRewatch')}
                  variant="outline"
                  size="sm"
                  disabled={isMutating}
                  onPress={onStartRewatch}
                />
                <Badge
                  label={
                    entry.snapshotTotalUnits !== null
                      ? t('library:progress.unitOfTotal', {
                          completed: activeRunCompletedCount,
                          total: entry.snapshotTotalUnits,
                        })
                      : t('library:progress.unitUnknownTotal', {
                          completed: activeRunCompletedCount,
                        })
                  }
                  tone="accent"
                />
                <Badge
                  label={t('library:progress.runLabel', { run: entry.runCount })}
                  tone="neutral"
                />
              </>
            ) : (
              <>
                {entry.chapterProgress.mode !== 'label' ? (
                  <Button
                    label={t('library:actions.increment')}
                    variant="primary"
                    size="sm"
                    loading={isMutating}
                    onPress={onIncrement}
                  />
                ) : null}
                <Badge
                  label={
                    entry.chapterProgress.mode === 'label'
                      ? t('library:progress.chapterLabel', {
                          label: entry.chapterProgress.lastLabel,
                        })
                      : entry.snapshotTotalUnits !== null
                        ? t('library:progress.unitOfTotal', {
                            completed:
                              entry.chapterProgress.mode === 'counter'
                                ? entry.chapterProgress.chapterCount
                                : entry.chapterProgress.completedUnitIds.length,
                            total: entry.snapshotTotalUnits,
                          })
                        : t('library:progress.unitUnknownTotal', {
                            completed:
                              entry.chapterProgress.mode === 'counter'
                                ? entry.chapterProgress.chapterCount
                                : entry.chapterProgress.completedUnitIds.length,
                          })
                  }
                  tone="accent"
                />
              </>
            )}
          </View>

          {entry.trackingFormat === 'chapter' && !hasChapterUnits ? (
            <View style={{ gap: spacing.sm }}>
              <TextInput
                label={t('library:editor.chapterCounterLabel')}
                value={chapterCounterDraft}
                onChangeText={onChangeChapterCounterDraft}
                keyboardType="decimal-pad"
              />
              <TextInput
                label={t('library:editor.volumeCounterLabel')}
                value={volumeCounterDraft}
                onChangeText={onChangeVolumeCounterDraft}
                keyboardType="number-pad"
              />
              <Button
                label={t('common:actions.save')}
                variant="secondary"
                size="sm"
                disabled={isMutating}
                onPress={() => {
                  const parsedChapter = Number.parseFloat(chapterCounterDraft);
                  const parsedVolume = Number.parseInt(volumeCounterDraft, 10);
                  if (Number.isFinite(parsedChapter) && parsedChapter >= 0) {
                    onSaveChapterCounter(
                      parsedChapter,
                      Number.isFinite(parsedVolume) && parsedVolume >= 0 ? parsedVolume : 0,
                    );
                  }
                }}
              />
              <TextInput
                label={t('library:editor.chapterLabelInput')}
                value={chapterLabelDraft}
                onChangeText={onChangeChapterLabelDraft}
              />
              <Button
                label={t('common:actions.apply')}
                variant="outline"
                size="sm"
                disabled={isMutating || chapterLabelDraft.trim().length === 0}
                onPress={() => {
                  const parsedVolume = Number.parseInt(volumeCounterDraft, 10);
                  onSaveChapterLabel(
                    chapterLabelDraft,
                    Number.isFinite(parsedVolume) && parsedVolume >= 0 ? parsedVolume : 0,
                  );
                }}
              />
            </View>
          ) : null}

          <Select
            label={t('library:editor.scoreLabel')}
            value={currentScoreValue}
            options={scoreOptions}
            onChange={onScoreChange}
            disabled={isMutating}
          />

          <Switch
            label={t('library:editor.favoriteLabel')}
            value={entry.isFavorite}
            onValueChange={onFavoriteChange}
            disabled={isMutating}
          />

          <Switch
            label={t('library:editor.showcaseLabel')}
            value={entry.showInShowcase}
            onValueChange={onShowcaseChange}
            disabled={isMutating || entry.isManual}
          />

          <View style={{ gap: spacing.xs }}>
            <TextInput
              label={t('library:editor.privateNoteLabel')}
              value={noteDraft}
              onChangeText={onChangeNoteDraft}
              placeholder={t('library:editor.privateNotePlaceholder')}
              multiline
              numberOfLines={3}
            />
            <Button
              label={t('common:actions.save')}
              variant="secondary"
              size="sm"
              disabled={isMutating}
              onPress={onSaveNote}
            />
          </View>

          <Button
            label={t('library:actions.removeEntry')}
            variant="danger"
            size="sm"
            disabled={isMutating}
            onPress={onRequestDelete}
          />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  sectionCard: {
    width: '100%',
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  actionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
  },
});
