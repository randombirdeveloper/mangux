import type { ReactElement } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import {
  ActionCard,
  ErrorBanner,
  IconButton,
  ProgressBar,
  SectionHeader,
  type IoniconName,
} from '@/components/ui';
import {
  computeEntryProgressPercent,
  formatEntryProgressText,
} from '@/features/library';
import { useProgressSummaryTranslator } from '@/features/library/use-track-progress';
import { useTheme } from '@/theme';
import type { TrackingStatus, UiLanguage, UserMediaEntry } from '@/types';

export interface DetailProgressCardProps {
  readonly entry: UserMediaEntry | null;
  readonly hasChapterUnits: boolean;
  readonly activeRunCompletedCount: number;
  readonly currentSeasonNumber?: number | null;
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
  readonly onOpenEditor?: () => void;
}

const CHEVRON_FORWARD_ICON: IoniconName = 'chevron-forward';

export function DetailProgressCard({
  entry,
  activeRunCompletedCount,
  currentSeasonNumber = null,
  isMutating,
  mutationErrorMessage,
  lastActionId,
  onClearError,
  onAddToList,
  onUndoLast,
  onCompleteMovie,
  onIncrement,
  onOpenEditor,
}: DetailProgressCardProps): ReactElement {
  const { t } = useTranslation(['common', 'catalog', 'library']);
  const { colors, typography, highContrast } = useTheme();
  const progressTranslator = useProgressSummaryTranslator();

  if (entry === null) {
    return (
      <View style={styles.section}>
        <SectionHeader title={t('catalog:detail.yourTracking')} />
        {mutationErrorMessage !== null ? (
          <ErrorBanner
            tone="danger"
            message={mutationErrorMessage}
            onDismiss={onClearError}
          />
        ) : null}
        <ActionCard
          iconName="bookmark-outline"
          title={t('catalog:detail.addToListTitle')}
          description={t('catalog:detail.addToListSubtitle')}
          onPress={onAddToList}
          disabled={isMutating}
          testID="detail-add-to-list-card"
        />
      </View>
    );
  }

  const progressPercent = computeEntryProgressPercent(entry, activeRunCompletedCount);
  const progressSummary = formatEntryProgressText({
    entry,
    activeRunCompletedCount,
    currentSeasonNumber,
    t: progressTranslator,
  });

  const isChapterLabelMode =
    entry.trackingFormat === 'chapter' && entry.chapterProgress.mode === 'label';

  const handleQuickAction = () => {
    if (entry.trackingFormat === 'movie') {
      onCompleteMovie();
      return;
    }
    if (isChapterLabelMode) {
      if (onOpenEditor !== undefined) {
        onOpenEditor();
      } else {
        onIncrement();
      }
      return;
    }
    onIncrement();
  };

  const quickActionIcon: IoniconName = isMutating
    ? 'ellipsis-horizontal'
    : entry.trackingFormat === 'movie'
      ? 'checkmark'
      : isChapterLabelMode
        ? 'create-outline'
        : 'add';

  const quickActionA11y =
    entry.trackingFormat === 'movie'
      ? t('library:actions.markWatched')
      : isChapterLabelMode
        ? t('catalog:home.continueOpenEditor')
        : t('library:actions.increment');

  return (
    <View style={styles.section}>
      <SectionHeader
        title={t('catalog:detail.yourTracking')}
        {...(onOpenEditor !== undefined
          ? {
              actionLabel: t('catalog:detail.editTracking'),
              actionIconName: CHEVRON_FORWARD_ICON,
              onAction: onOpenEditor,
            }
          : {})}
      />

      {mutationErrorMessage !== null ? (
        <ErrorBanner
          tone="danger"
          message={mutationErrorMessage}
          onDismiss={onClearError}
        />
      ) : null}

      <View
        style={[
          styles.trackingCard,
          {
            backgroundColor: colors.surfaceRaised,
            borderColor: highContrast ? colors.border : colors.borderSubtle,
            borderWidth: highContrast ? 2 : 1,
          },
        ]}
      >
        <View style={styles.trackingTopRow}>
          <View style={styles.trackingMeta}>
            <Text
              style={{
                color: colors.text,
                fontSize: typography.subtitle.fontSize,
                lineHeight: typography.subtitle.lineHeight,
                fontWeight: '700',
              }}
              numberOfLines={1}
            >
              {t(`library:statuses.${entry.status}`)}
            </Text>
            <Text
              style={{
                color: colors.muted,
                fontSize: typography.micro.fontSize,
                lineHeight: typography.micro.lineHeight,
              }}
              numberOfLines={1}
            >
              {progressSummary}
            </Text>
          </View>

          <View style={styles.trackingActions}>
            {lastActionId !== null ? (
              <IconButton
                iconName="arrow-undo-outline"
                variant="default"
                size="sm"
                disabled={isMutating}
                onPress={onUndoLast}
                accessibilityLabel={t('common:actions.undo')}
              />
            ) : null}
            <IconButton
              iconName={quickActionIcon}
              variant="tinted"
              size="md"
              disabled={isMutating || (isChapterLabelMode && onOpenEditor === undefined)}
              onPress={handleQuickAction}
              accessibilityLabel={quickActionA11y}
              {...(isChapterLabelMode ? { testID: 'detail-progress-open-editor-button' } : {})}
            />
          </View>
        </View>

        <ProgressBar value={progressPercent} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    width: '100%',
    gap: 11,
  },
  trackingCard: {
    width: '100%',
    borderRadius: 15,
    padding: 13,
    gap: 8,
  },
  trackingTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  trackingMeta: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  trackingActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
});
