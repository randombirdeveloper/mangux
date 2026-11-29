import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { MediaCard } from '@/components/media-card';
import {
  Button,
  Chip,
  ChipRow,
  EmptyState,
  ErrorBanner,
  Select,
  Sheet,
  Skeleton,
  type SelectOption,
} from '@/components/ui';
import { useTheme } from '@/theme';
import { addItems, moveItem } from '../commands';
import { toTierAppError, useTierListsRepository } from '../tier-list-context';
import type { TierBoardRecord, TierItem, TierRow } from '../types';
import { useTierLists } from '../use-tier-lists';
import { useHydratedTierCards } from './tier-board-canvas';

export interface AddToTierListSheetProps {
  readonly visible: boolean;
  readonly scopeId: string;
  readonly mediaId: string;
  readonly mediaTitle: string;
  readonly onClose: () => void;
  readonly onAdded?: (boardId: string, boardTitle: string) => void;
  readonly onCreateNewBoard?: () => void;
}

export function AddToTierListSheet({
  visible,
  scopeId,
  mediaId,
  mediaTitle,
  onClose,
  onAdded,
  onCreateNewBoard,
}: AddToTierListSheetProps): ReactElement {
  const { t } = useTranslation(['tierLists', 'common', 'errors']);
  const { colors, radii, spacing, typography } = useTheme();
  const repository = useTierListsRepository();
  const { lists, isLoading, error } = useTierLists(scopeId, {
    kind: 'list',
    enabled: visible,
  });

  const previewItems = useMemo<readonly TierItem[]>(
    () =>
      visible && mediaId.length > 0
        ? [{ id: 'add-preview', mediaId, tierId: null, position: 0 }]
        : [],
    [mediaId, visible],
  );
  const hydratedCards = useHydratedTierCards(previewItems, scopeId);
  const previewMeta = hydratedCards.get('add-preview');

  const [selectedBoardId, setSelectedBoardId] = useState('');
  const [selectedTierId, setSelectedTierId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) {
      setSelectedBoardId('');
      setSelectedTierId(null);
      setSubmitting(false);
      setActionError(null);
    }
  }, [visible]);

  const eligibleLists = useMemo<readonly TierBoardRecord[]>(
    () =>
      lists.filter((board) => {
        const doc = board.document;
        if (doc === null) {
          return false;
        }
        return !doc.items.some((item) => item.mediaId === mediaId);
      }),
    [lists, mediaId],
  );

  const boardOptions = useMemo<readonly SelectOption<string>[]>(
    () =>
      lists
        .filter((board) => board.document !== null)
        .map((board) => {
          const doc = board.document;
          const title = doc?.title ?? board.boardId;
          const alreadyIn =
            doc !== null && doc !== undefined
              ? doc.items.some((item) => item.mediaId === mediaId)
              : false;
          return {
            value: board.boardId,
            label: title,
            ...(alreadyIn ? { description: t('tierLists:picker.inListBadge') } : {}),
          };
        }),
    [lists, mediaId, t],
  );

  useEffect(() => {
    if (!visible || lists.length === 0) {
      return;
    }
    const currentExists = lists.some((b) => b.boardId === selectedBoardId);
    if (!currentExists) {
      const firstEligible = eligibleLists[0] ?? lists[0];
      if (firstEligible !== undefined) {
        setSelectedBoardId(firstEligible.boardId);
      }
    }
  }, [eligibleLists, lists, selectedBoardId, visible]);

  const selectedBoard = useMemo<TierBoardRecord | null>(
    () => lists.find((board) => board.boardId === selectedBoardId) ?? null,
    [lists, selectedBoardId],
  );

  const selectedDoc = selectedBoard?.document ?? null;
  const sortedSelectedTiers = useMemo<readonly TierRow[]>(
    () =>
      selectedDoc !== null
        ? [...selectedDoc.tiers].sort((left, right) => left.position - right.position)
        : [],
    [selectedDoc],
  );

  useEffect(() => {
    if (sortedSelectedTiers.length === 0) {
      setSelectedTierId(null);
      return;
    }
    const exists =
      selectedTierId === null || sortedSelectedTiers.some((tier) => tier.id === selectedTierId);
    if (!exists || selectedTierId === null) {
      const firstTier = sortedSelectedTiers[0];
      if (firstTier !== undefined) {
        setSelectedTierId(firstTier.id);
      }
    }
  }, [selectedBoardId, sortedSelectedTiers]);

  const alreadyInSelectedBoard =
    selectedDoc !== null && selectedDoc.items.some((item) => item.mediaId === mediaId);

  const handleAddToBoard = async (): Promise<void> => {
    if (selectedBoard === null || alreadyInSelectedBoard) {
      return;
    }
    setSubmitting(true);
    setActionError(null);
    try {
      await repository.initialize();
      const latest = await repository.getBoard(scopeId, selectedBoard.boardId);
      if (latest === null || latest.document === null || latest.isDeleted) {
        setActionError(t('tierLists:errors.boardNotFound'));
        return;
      }

      const addedResult = addItems(latest.document, [mediaId]);
      let finalDoc = addedResult.document;
      const createdItem = addedResult.addedItems[0];

      if (createdItem !== undefined && selectedTierId !== null) {
        finalDoc = moveItem(finalDoc, createdItem.id, selectedTierId, null);
      }

      if (finalDoc !== latest.document) {
        await repository.saveBoardDraft({
          scopeId,
          document: finalDoc,
        });
      }

      const boardTitle = latest.document.title;
      onAdded?.(selectedBoard.boardId, boardTitle);
      onClose();
    } catch (caught) {
      const appErr = toTierAppError(caught);
      setActionError(
        appErr.messageKey === 'tierLists:errors.itemLimitReached'
          ? t('tierLists:errors.itemLimitReached')
          : t('tierLists:errors.addItemsFailed'),
      );
    } finally {
      setSubmitting(false);
    }
  };

  const resolvedTitle =
    mediaTitle.trim().length > 0 ? mediaTitle : (previewMeta?.title ?? mediaId);
  const resolvedKind = previewMeta?.kind ?? 'movie';
  const kindLabel = t(`common:mediaKinds.${resolvedKind}`);
  const subtitleText =
    previewMeta?.releaseYear !== undefined && previewMeta.releaseYear !== null
      ? `${kindLabel} · ${previewMeta.releaseYear}`
      : kindLabel;

  return (
    <Sheet
      visible={visible}
      title={t('tierLists:integration.addToTierList')}
      onClose={onClose}
      testID="add-to-tier-list-sheet"
      footer={
        lists.length > 0 ? (
          <Button
            label={t('tierLists:integration.addToTierList')}
            variant="primary"
            leftSlot={<Ionicons name="add" size={18} color={colors.onAccent} />}
            disabled={selectedBoard === null || alreadyInSelectedBoard || submitting}
            loading={submitting}
            fullWidth
            onPress={() => {
              void handleAddToBoard();
            }}
            testID="add-to-tier-submit-button"
          />
        ) : undefined
      }
    >
      <View style={{ gap: 11 }}>
        <MediaCard
          id={mediaId}
          title={resolvedTitle}
          kind={resolvedKind}
          posterUrl={previewMeta?.posterUrl ?? null}
          noStoreImage={previewMeta?.noStoreImage ?? false}
          subtitle={subtitleText}
          layout="resume"
        />

        {actionError !== null ? (
          <ErrorBanner
            message={actionError}
            tone="danger"
            onDismiss={() => setActionError(null)}
          />
        ) : null}

        {error !== null ? (
          <ErrorBanner message={t('tierLists:errors.storageFailed')} tone="danger" />
        ) : null}

        {isLoading ? (
          <View style={{ gap: spacing.xs }}>
            <Skeleton width="100%" height={56} radius={radii.md} />
            <Skeleton width="100%" height={44} radius={radii.md} />
          </View>
        ) : lists.length === 0 ? (
          <EmptyState
            title={t('tierLists:hub.empty.listsTitle')}
            description={t('tierLists:hub.empty.listsDescription')}
            {...(onCreateNewBoard !== undefined
              ? {
                  primaryAction: {
                    label: t('tierLists:hub.empty.listsCta'),
                    onPress: () => {
                      onClose();
                      onCreateNewBoard();
                    },
                  },
                }
              : {})}
            testID="add-to-tier-empty"
          />
        ) : (
          <View style={{ gap: 11 }}>
            <Select
              label={t('tierLists:integration.selectBoardTitle')}
              value={selectedBoardId}
              options={boardOptions}
              onChange={(nextId) => {
                setSelectedBoardId(nextId);
                setSelectedTierId(null);
              }}
              testID="add-to-tier-board-select"
            />

            {alreadyInSelectedBoard ? (
              <ErrorBanner
                message={t('tierLists:errors.duplicateMediaInBoard')}
                tone="info"
              />
            ) : null}

            <View style={styles.tierGroup}>
              <Text
                style={{
                  color: colors.text,
                  fontSize: typography.label.fontSize,
                  lineHeight: typography.label.lineHeight,
                  fontWeight: '700',
                }}
              >
                {t('tierLists:integration.selectTierTitle')}
              </Text>
              <ChipRow>
                {sortedSelectedTiers.map((tier) => (
                  <Chip
                    key={tier.id}
                    label={tier.label}
                    selected={selectedTierId === tier.id}
                    onPress={() => setSelectedTierId(tier.id)}
                    testID={`add-to-tier-option-${tier.id}`}
                  />
                ))}
                <Chip
                  label={t('tierLists:editor.unrankedPool')}
                  selected={selectedTierId === null}
                  onPress={() => setSelectedTierId(null)}
                  testID="add-to-tier-option-unranked"
                />
              </ChipRow>
            </View>

            {onCreateNewBoard !== undefined ? (
              <Button
                label={t('tierLists:hub.createNew')}
                variant="ghost"
                size="sm"
                onPress={() => {
                  onClose();
                  onCreateNewBoard();
                }}
                testID="add-to-tier-create-new"
              />
            ) : null}
          </View>
        )}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  tierGroup: {
    gap: 6,
  },
});
