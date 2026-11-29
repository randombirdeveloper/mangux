import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { useCallback, useMemo, useState, type ReactElement } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View, type ListRenderItemInfo } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { HeadBar } from '@/components/head-bar';
import {
  Badge,
  Button,
  Dialog,
  EmptyState,
  ErrorBanner,
  IconButton,
  SectionHeader,
  SegmentedControl,
  Skeleton,
  type SegmentedControlOption,
} from '@/components/ui';
import { isPressableHovered, useTheme } from '@/theme';
import { resolveCatalogImageSource } from '@/lib/media/catalog-image-source';
import { useHydratedTierCards, type HydratedTierCardMeta } from './components/tier-board-canvas';
import { TierConflictModal } from './components/tier-conflict-modal';
import type { ResolveTierConflictOptions } from './repository';
import type {
  TierBoardDocument,
  TierBoardKind,
  TierBoardRecord,
  TierConflictResolutionChoice,
  TierItem,
} from './types';
import { useTierLists } from './use-tier-lists';

export interface TierListsHubScreenProps {
  readonly scopeId: string;
  readonly onBack?: () => void;
  readonly onCreateNew: (kind: TierBoardKind) => void;
  readonly onOpenBoard: (boardId: string, kind: TierBoardKind) => void;
  readonly onEditBoard: (boardId: string, kind: TierBoardKind) => void;
  readonly onOpenPublicBoard?: (kind: TierBoardKind, shareId: string) => void;
  readonly testID?: string;
}

const SKELETON_KEYS: readonly string[] = ['hub-sk-1', 'hub-sk-2', 'hub-sk-3'];
const COVER_SLOT_INDICES: readonly number[] = [0, 1, 2];

function getTopCoverItems(doc: TierBoardDocument): readonly TierItem[] {
  const sortedTiers = [...doc.tiers].sort((left, right) => left.position - right.position);
  const tierRankMap = new Map<string, number>();
  sortedTiers.forEach((tier, index) => {
    tierRankMap.set(tier.id, index);
  });

  const sortedItems = [...doc.items].sort((left, right) => {
    const leftRank =
      left.tierId !== null ? (tierRankMap.get(left.tierId) ?? Number.MAX_SAFE_INTEGER) : Number.MAX_SAFE_INTEGER;
    const rightRank =
      right.tierId !== null ? (tierRankMap.get(right.tierId) ?? Number.MAX_SAFE_INTEGER) : Number.MAX_SAFE_INTEGER;
    if (leftRank !== rightRank) {
      return leftRank - rightRank;
    }
    return left.position - right.position;
  });

  return sortedItems.slice(0, 3);
}

function CoverSlot({
  meta,
  fallbackColor,
  fallbackTextColor,
  fallbackLabel,
}: {
  readonly meta: HydratedTierCardMeta | undefined;
  readonly fallbackColor: string;
  readonly fallbackTextColor: string;
  readonly fallbackLabel: string | null;
}): ReactElement {
  const { colors } = useTheme();
  const [imageError, setImageError] = useState(false);

  const hasPoster =
    meta !== undefined &&
    meta.posterUrl !== null &&
    meta.posterUrl.length > 0 &&
    !imageError;

  return (
    <View style={[styles.coverSlot, { backgroundColor: fallbackColor }]}>
      {hasPoster && meta.posterUrl !== null ? (
        <Image
          source={resolveCatalogImageSource(meta.posterUrl)}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          cachePolicy={meta.noStoreImage ? 'none' : 'memory-disk'}
          onError={() => setImageError(true)}
          accessibilityLabel={meta.title}
        />
      ) : meta !== undefined ? (
        <View style={[styles.coverFallback, { backgroundColor: colors.surfaceOverlay }]}>
          <Ionicons name="film-outline" size={20} color={colors.muted} />
        </View>
      ) : fallbackLabel !== null ? (
        <View style={styles.coverFallback}>
          <Text
            style={{
              color: fallbackTextColor,
              fontSize: 13,
              fontWeight: '700',
              opacity: 0.75,
            }}
            numberOfLines={1}
          >
            {fallbackLabel}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

export function TierListsHubScreen({
  scopeId,
  onBack,
  onCreateNew,
  onOpenBoard,
  onEditBoard: _onEditBoard,
  onOpenPublicBoard: _onOpenPublicBoard,
  testID,
}: TierListsHubScreenProps): ReactElement {
  const { t } = useTranslation(['tierLists', 'library', 'common', 'errors']);
  const { theme, colors, spacing, typography, highContrast, reduceMotion, textScaleMultiplier } =
    useTheme();
  const insets = useSafeAreaInsets();

  const [activeTab, setActiveTab] = useState<TierBoardKind>('list');
  const [deleteTarget, setDeleteTarget] = useState<TierBoardRecord | null>(null);
  const [conflictTarget, setConflictTarget] = useState<TierBoardRecord | null>(null);

  const tierLists = useTierLists(scopeId);

  const tabOptions: readonly SegmentedControlOption<TierBoardKind>[] = useMemo(
    () => [
      {
        value: 'list',
        label: t('tierLists:hub.myListsTab'),
        badgeCount: tierLists.lists.length,
      },
      {
        value: 'template',
        label: t('tierLists:hub.templatesTab'),
        badgeCount: tierLists.templates.length,
      },
    ],
    [t, tierLists.lists.length, tierLists.templates.length],
  );

  const activeItems = activeTab === 'list' ? tierLists.lists : tierLists.templates;

  const { previewItemsByBoard, allPreviewItems } = useMemo(() => {
    const byBoard = new Map<string, readonly TierItem[]>();
    const combined: TierItem[] = [];
    for (const board of activeItems) {
      const doc = board.document ?? board.serverSnapshot?.document ?? null;
      if (doc === null) {
        continue;
      }
      const top = getTopCoverItems(doc);
      byBoard.set(board.boardId, top);
      for (const item of top) {
        combined.push(item);
      }
    }
    return { previewItemsByBoard: byBoard, allPreviewItems: combined };
  }, [activeItems]);

  const hydratedCoverCards = useHydratedTierCards(allPreviewItems, scopeId);

  const handleConfirmDelete = useCallback(async () => {
    if (deleteTarget === null) {
      return;
    }
    await tierLists.deleteBoard(deleteTarget.boardId);
    setDeleteTarget(null);
  }, [deleteTarget, tierLists]);

  const handleResolveConflict = useCallback(
    async (
      choice: TierConflictResolutionChoice,
      options?: ResolveTierConflictOptions,
    ) => {
      if (conflictTarget === null) {
        return;
      }
      await tierLists.resolveConflict(conflictTarget.boardId, choice, options);
      setConflictTarget(null);
    },
    [conflictTarget, tierLists],
  );

  const headlineFontSize = Math.round(38 * Math.min(textScaleMultiplier, 1.2));
  const headlineLineHeight = Math.round(40 * Math.min(textScaleMultiplier, 1.2));
  const cardTitleFontSize = Math.round(19 * Math.min(textScaleMultiplier, 1.2));

  const renderBoardCard = useCallback(
    ({ item }: ListRenderItemInfo<TierBoardRecord>) => {
      const doc = item.document ?? item.serverSnapshot?.document ?? null;
      if (doc === null) {
        return null;
      }
      const coverItems = previewItemsByBoard.get(item.boardId) ?? [];
      const sortedTiers = [...doc.tiers].sort((left, right) => left.position - right.position);
      const countsLabel =
        doc.kind === 'template'
          ? t('tierLists:hub.tiersAndStarterItems', {
              tiers: doc.tiers.length,
              items: doc.items.length,
            })
          : t('tierLists:hub.tiersAndItems', {
              tiers: doc.tiers.length,
              items: doc.items.length,
            });

      return (
        <View
          style={[
            styles.boardCard,
            {
              backgroundColor: colors.surfaceRaised,
              borderColor:
                item.conflict !== null
                  ? colors.danger
                  : colors.borderSubtle,
              borderWidth: highContrast || item.conflict !== null ? 2 : 1,
            },
          ]}
        >
          <Pressable
            onPress={() => onOpenBoard(item.boardId, doc.kind)}
            onLongPress={() => setDeleteTarget(item)}
            accessibilityRole="button"
            accessibilityLabel={doc.title}
            accessibilityActions={[
              { name: 'delete', label: t('tierLists:hub.actions.delete') },
            ]}
            onAccessibilityAction={(event) => {
              if (event.nativeEvent.actionName === 'delete') {
                setDeleteTarget(item);
              }
            }}
            testID={`tier-hub-card-${item.boardId}`}
            style={(state) => {
              const hovered = isPressableHovered(state);
              return [
                styles.boardCardMain,
                {
                  opacity: state.pressed ? 0.9 : hovered ? 0.94 : 1,
                  transform: reduceMotion ? undefined : [{ scale: hovered ? 1.006 : 1 }],
                },
              ];
            }}
          >
            <View style={[styles.boardCovers, { backgroundColor: colors.surfaceOverlay }]}>
              {COVER_SLOT_INDICES.map((slotIndex) => {
                const coverItem = coverItems[slotIndex];
                const tierForSlot = sortedTiers[slotIndex % Math.max(sortedTiers.length, 1)];
                const tierSwatch =
                  tierForSlot !== undefined ? theme.tierColors[tierForSlot.colorKey] : undefined;
                const fallbackColor = tierSwatch?.background ?? colors.surfaceOverlay;
                const fallbackTextColor = tierSwatch?.text ?? colors.muted;
                const meta =
                  coverItem !== undefined ? hydratedCoverCards.get(coverItem.id) : undefined;
                return (
                  <CoverSlot
                    key={`${item.boardId}-slot-${slotIndex}`}
                    meta={meta}
                    fallbackColor={fallbackColor}
                    fallbackTextColor={fallbackTextColor}
                    fallbackLabel={
                      doc.items.length === 0 && tierForSlot !== undefined ? tierForSlot.label : null
                    }
                  />
                );
              })}
            </View>

            <View style={styles.titleRow}>
              <Text
                style={{
                  flex: 1,
                  color: colors.text,
                  fontSize: cardTitleFontSize,
                  lineHeight: Math.round(cardTitleFontSize * 1.2),
                  fontWeight: '700',
                  letterSpacing: -0.5,
                }}
                numberOfLines={1}
              >
                {doc.title}
              </Text>
              <Ionicons name="open-outline" size={18} color={colors.muted} />
            </View>
          </Pressable>

          <View style={styles.metaRow}>
            <Text
              style={{
                color: colors.muted,
                fontSize: typography.micro.fontSize,
                lineHeight: typography.micro.lineHeight,
                flexShrink: 1,
              }}
              numberOfLines={1}
            >
              {countsLabel}
            </Text>

            <View style={styles.metaBadges}>
              <Badge
                label={
                  item.visibility === 'public'
                    ? t('tierLists:hub.status.public')
                    : t('tierLists:hub.status.private')
                }
                tone={item.visibility === 'public' ? 'softAccent' : 'neutral'}
                iconName={item.visibility === 'public' ? 'globe-outline' : 'lock-closed-outline'}
              />
              {item.conflict !== null ? (
                <Pressable
                  onPress={() => setConflictTarget(item)}
                  accessibilityRole="button"
                  accessibilityLabel={t('tierLists:conflict.title')}
                  testID={`tier-hub-conflict-${item.boardId}`}
                >
                  <Badge
                    label={t('tierLists:hub.status.conflict')}
                    tone="danger"
                    iconName="alert-circle-outline"
                  />
                </Pressable>
              ) : null}
              <IconButton
                iconName="trash-outline"
                size="sm"
                variant="flat"
                accessibilityLabel={`${t('tierLists:hub.actions.delete')}: ${doc.title}`}
                onPress={() => setDeleteTarget(item)}
                testID={`tier-hub-delete-${item.boardId}`}
              />
            </View>
          </View>
        </View>
      );
    },
    [
      cardTitleFontSize,
      colors.borderSubtle,
      colors.danger,
      colors.muted,
      colors.surfaceOverlay,
      colors.surfaceRaised,
      colors.text,
      highContrast,
      hydratedCoverCards,
      onOpenBoard,
      previewItemsByBoard,
      reduceMotion,
      t,
      theme.tierColors,
      typography.micro.fontSize,
      typography.micro.lineHeight,
    ],
  );

  const listHeader = (
    <View style={styles.headerBlock}>
      <View style={styles.lead}>
        <Text
          accessibilityRole="header"
          style={{
            color: colors.text,
            fontSize: headlineFontSize,
            lineHeight: headlineLineHeight,
            fontWeight: '700',
            letterSpacing: -1.4,
          }}
        >
          {t('tierLists:title')}
        </Text>
        <Text
          style={{
            color: colors.muted,
            fontSize: typography.body.fontSize - 1,
            lineHeight: typography.body.lineHeight - 1,
          }}
        >
          {t('tierLists:hub.subtitle')}
        </Text>
      </View>

      <SegmentedControl
        options={tabOptions}
        value={activeTab}
        onChange={setActiveTab}
        testID="tier-hub-tabs"
      />

      <SectionHeader
        title={
          activeTab === 'list'
            ? t('tierLists:hub.myListsTab')
            : t('tierLists:hub.templatesTab')
        }
        style={styles.sectionHeader}
      />

      {tierLists.error !== null ? (
        <View style={{ marginBottom: spacing.xs }}>
          <ErrorBanner
            message={t('tierLists:errors.storageFailed')}
            tone="danger"
            onRetry={() => {
              void tierLists.refresh();
            }}
            onDismiss={tierLists.clearError}
          />
        </View>
      ) : null}
    </View>
  );

  const conflictTitle =
    conflictTarget?.document?.title ?? conflictTarget?.serverSnapshot?.document.title ?? '';

  return (
    <View
      style={[styles.container, { backgroundColor: colors.surface }]}
      testID={testID ?? 'tier-lists-hub-screen'}
    >
      <HeadBar
        title={t('library:title')}
        showBack={onBack !== undefined}
        {...(onBack !== undefined ? { onBack } : {})}
      />

      <View style={styles.body}>
        {tierLists.isLoading ? (
          <View style={styles.scrollPad}>
            {listHeader}
            <View style={{ gap: spacing.sm }}>
              {SKELETON_KEYS.map((key) => (
                <Skeleton key={key} width="100%" height={164} radius={15} />
              ))}
            </View>
          </View>
        ) : activeItems.length === 0 ? (
          <View style={styles.scrollPad}>
            {listHeader}
            <EmptyState
              title={
                activeTab === 'list'
                  ? t('tierLists:hub.empty.listsTitle')
                  : t('tierLists:hub.empty.templatesTitle')
              }
              description={
                activeTab === 'list'
                  ? t('tierLists:hub.empty.listsDescription')
                  : t('tierLists:hub.empty.templatesDescription')
              }
              primaryAction={{
                label:
                  activeTab === 'list'
                    ? t('tierLists:hub.empty.listsCta')
                    : t('tierLists:hub.empty.templatesCta'),
                onPress: () => onCreateNew(activeTab),
              }}
              testID="tier-hub-empty-state"
            />
          </View>
        ) : (
          <FlatList
            data={activeItems}
            keyExtractor={(item) => item.boardId}
            renderItem={renderBoardCard}
            ListHeaderComponent={listHeader}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.listContent}
          />
        )}
      </View>

      <View
        style={[
          styles.dock,
          {
            backgroundColor: colors.surface,
            borderTopColor: colors.borderSubtle,
            borderTopWidth: highContrast ? 2 : 1,
            paddingBottom: Math.max(insets.bottom, 10),
          },
        ]}
      >
        <Button
          label={t('tierLists:hub.createNewDock')}
          variant="primary"
          fullWidth
          leftSlot={<Ionicons name="add" size={19} color={colors.onAccent} />}
          onPress={() => onCreateNew(activeTab)}
          testID="tier-hub-create-button"
        />
      </View>

      <Dialog
        visible={deleteTarget !== null}
        title={t('tierLists:publish.deleteConfirmTitle')}
        description={t('tierLists:publish.deleteConfirmBody')}
        onClose={() => setDeleteTarget(null)}
        primaryAction={{
          label: t('common:actions.delete'),
          destructive: true,
          loading: tierLists.isMutating,
          onPress: () => {
            void handleConfirmDelete();
          },
        }}
        secondaryAction={{
          label: t('common:actions.cancel'),
          onPress: () => setDeleteTarget(null),
        }}
        testID="tier-hub-delete-dialog"
      />

      <TierConflictModal
        visible={conflictTarget !== null}
        boardTitle={conflictTitle}
        conflict={conflictTarget?.conflict ?? null}
        onResolve={handleResolveConflict}
        onClose={() => setConflictTarget(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  body: {
    flex: 1,
  },
  scrollPad: {
    flex: 1,
    paddingHorizontal: 20,
  },
  listContent: {
    paddingHorizontal: 20,
    paddingBottom: 20,
    gap: 10,
  },
  headerBlock: {
    gap: 14,
    paddingTop: 8,
  },
  lead: {
    gap: 8,
    marginBottom: 4,
  },
  sectionHeader: {
    marginTop: 4,
    marginBottom: 2,
  },
  boardCard: {
    width: '100%',
    borderRadius: 15,
    padding: 10,
  },
  boardCardMain: {
    width: '100%',
  },
  boardCovers: {
    height: 95,
    flexDirection: 'row',
    gap: 3,
    borderRadius: 9,
    overflow: 'hidden',
  },
  coverSlot: {
    flex: 1,
    height: '100%',
    position: 'relative',
    overflow: 'hidden',
  },
  coverFallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 8,
    marginBottom: 3,
  },
  metaRow: {
    marginTop: 5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  metaBadges: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  dock: {
    paddingHorizontal: 20,
    paddingTop: 10,
  },
});
