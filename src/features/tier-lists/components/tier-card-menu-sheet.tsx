import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState, type ReactElement } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { MediaCard } from '@/components/media-card';
import { ActionCard, Button, Chip, ChipRow, Sheet } from '@/components/ui';
import { useTheme } from '@/theme';
import type { TierBoardKind, TierItem, TierRow } from '../types';
import type { HydratedTierCardMeta } from './tier-board-canvas';

export interface TierCardMenuSheetProps {
  readonly visible: boolean;
  readonly item: TierItem | null;
  readonly itemTitle: string;
  readonly itemMeta?: HydratedTierCardMeta;
  readonly boardKind: TierBoardKind;
  readonly tiers: readonly TierRow[];
  readonly groupItems: readonly TierItem[];
  readonly poolCount: number;
  readonly groupItemCounts: ReadonlyMap<string, number>;
  readonly onClose: () => void;
  readonly onMoveItem: (
    itemId: string,
    targetTierId: string | null,
    beforeItemId: string | null,
  ) => Promise<void>;
  readonly onRemoveItem: (itemId: string) => Promise<void>;
  readonly onOpenDetail?: (mediaId: string) => void;
  readonly testID?: string;
}

export function TierCardMenuSheet({
  visible,
  item,
  itemTitle,
  itemMeta,
  boardKind,
  tiers,
  groupItems,
  poolCount,
  groupItemCounts,
  onClose,
  onMoveItem,
  onRemoveItem,
  onOpenDetail,
  testID,
}: TierCardMenuSheetProps): ReactElement {
  const { t } = useTranslation(['tierLists', 'common']);
  const { colors } = useTheme();
  const [tierSelectorOpen, setTierSelectorOpen] = useState(false);

  useEffect(() => {
    if (!visible) {
      setTierSelectorOpen(false);
    }
  }, [visible]);

  const sortedTiers = [...tiers].sort((left, right) => left.position - right.position);
  const currentIndex =
    item !== null ? groupItems.findIndex((entry) => entry.id === item.id) : -1;
  const canMoveEarlier = currentIndex > 0;
  const canMoveLater = currentIndex >= 0 && currentIndex < groupItems.length - 1;
  const currentTier =
    item !== null && item.tierId !== null
      ? sortedTiers.find((tier) => tier.id === item.tierId) ?? null
      : null;
  const currentGroupName =
    currentTier !== null ? currentTier.label : t('tierLists:editor.unrankedPool');

  const subtitleText =
    currentTier !== null && currentIndex >= 0
      ? `${currentTier.label} · ${currentIndex + 1}`
      : currentGroupName;

  const handleMoveToGroup = async (
    targetTierId: string | null,
    targetGroupName: string,
    targetCount: number,
  ): Promise<void> => {
    if (item === null) {
      return;
    }
    await onMoveItem(item.id, targetTierId, null);
    const nextPosition = item.tierId === targetTierId ? targetCount : targetCount + 1;
    AccessibilityInfo.announceForAccessibility(
      t('tierLists:a11y.movedToGroup', {
        title: itemTitle,
        group: targetGroupName,
        position: nextPosition,
      }),
    );
    onClose();
  };

  const handleMoveEarlier = async (): Promise<void> => {
    if (item === null || !canMoveEarlier) {
      return;
    }
    const previousItem = groupItems[currentIndex - 1];
    if (previousItem === undefined) {
      return;
    }
    await onMoveItem(item.id, item.tierId, previousItem.id);
    AccessibilityInfo.announceForAccessibility(
      t('tierLists:a11y.reorderedInGroup', {
        title: itemTitle,
        group: currentGroupName,
        position: currentIndex,
      }),
    );
    onClose();
  };

  const handleMoveLater = async (): Promise<void> => {
    if (item === null || !canMoveLater) {
      return;
    }
    const afterNextItem = groupItems[currentIndex + 2] ?? null;
    await onMoveItem(item.id, item.tierId, afterNextItem?.id ?? null);
    AccessibilityInfo.announceForAccessibility(
      t('tierLists:a11y.reorderedInGroup', {
        title: itemTitle,
        group: currentGroupName,
        position: currentIndex + 2,
      }),
    );
    onClose();
  };

  const handleRemove = async (): Promise<void> => {
    if (item === null) {
      return;
    }
    await onRemoveItem(item.id);
    AccessibilityInfo.announceForAccessibility(
      t('tierLists:a11y.itemRemoved', { title: itemTitle }),
    );
    onClose();
  };

  return (
    <Sheet
      visible={visible && item !== null}
      title={t('tierLists:editor.itemMenuTitle')}
      onClose={onClose}
      testID={testID ?? 'tier-card-menu-sheet'}
    >
      {item !== null ? (
        <View style={{ gap: 11 }}>
          <MediaCard
            id={item.mediaId ?? item.id}
            title={itemTitle}
            kind={itemMeta?.kind ?? 'movie'}
            posterUrl={itemMeta?.posterUrl ?? null}
            noStoreImage={itemMeta?.noStoreImage ?? false}
            subtitle={subtitleText}
            layout="resume"
            {...(item.mediaId !== null && onOpenDetail !== undefined
              ? {
                  onPress: () => {
                    const mediaId = item.mediaId;
                    if (mediaId !== null) {
                      onClose();
                      onOpenDetail(mediaId);
                    }
                  },
                }
              : {})}
          />

          {boardKind === 'list' ? (
            <View style={{ gap: 8 }}>
              <ActionCard
                iconName="folder-open-outline"
                title={t('tierLists:editor.moveToTier')}
                description={t('tierLists:editor.moveToTierSubtitle')}
                onPress={() => setTierSelectorOpen((prev) => !prev)}
                rightSlot={
                  <Ionicons
                    name={tierSelectorOpen ? 'chevron-down' : 'chevron-forward'}
                    size={18}
                    color={colors.muted}
                  />
                }
                testID="card-menu-move-to-tier-toggle"
              />

              {tierSelectorOpen ? (
                <ChipRow accessibilityLabel={t('tierLists:editor.moveToTier')}>
                  {sortedTiers.map((tier) => {
                    const isCurrent = item.tierId === tier.id;
                    const count = groupItemCounts.get(tier.id) ?? 0;
                    return (
                      <Chip
                        key={tier.id}
                        label={tier.label}
                        selected={isCurrent}
                        disabled={isCurrent}
                        onPress={() => {
                          void handleMoveToGroup(tier.id, tier.label, count);
                        }}
                        testID={`card-menu-move-tier-${tier.id}`}
                      />
                    );
                  })}
                </ChipRow>
              ) : null}
            </View>
          ) : null}

          <View style={styles.reorderRow}>
            <Button
              label={t('tierLists:editor.moveBefore')}
              variant="secondary"
              leftSlot={<Ionicons name="arrow-up" size={18} color={colors.text} />}
              disabled={!canMoveEarlier}
              onPress={() => {
                void handleMoveEarlier();
              }}
              style={styles.reorderButton}
              testID="card-menu-move-earlier"
            />
            <Button
              label={t('tierLists:editor.moveAfter')}
              variant="secondary"
              leftSlot={<Ionicons name="arrow-down" size={18} color={colors.text} />}
              disabled={!canMoveLater}
              onPress={() => {
                void handleMoveLater();
              }}
              style={styles.reorderButton}
              testID="card-menu-move-later"
            />
          </View>

          {boardKind === 'list' && item.tierId !== null ? (
            <Button
              label={t('tierLists:editor.moveToUnranked')}
              variant="secondary"
              leftSlot={<Ionicons name="archive-outline" size={18} color={colors.text} />}
              fullWidth
              onPress={() => {
                void handleMoveToGroup(
                  null,
                  t('tierLists:editor.unrankedPool'),
                  poolCount,
                );
              }}
              testID="card-menu-move-unranked"
            />
          ) : null}

          <Button
            label={t('tierLists:editor.removeFromList')}
            variant="danger"
            leftSlot={
              <Ionicons name="remove-circle-outline" size={18} color={colors.accentText} />
            }
            fullWidth
            onPress={() => {
              void handleRemove();
            }}
            testID="card-menu-remove"
          />
        </View>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  reorderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  reorderButton: {
    flex: 1,
  },
});
