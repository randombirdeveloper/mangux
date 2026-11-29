import Ionicons from '@expo/vector-icons/Ionicons';
import { useCallback, useMemo, useState, type ReactElement } from 'react';
import { StyleSheet, Text, View } from 'react-native';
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
  Skeleton,
  TextInput,
  Toast,
} from '@/components/ui';
import { useTheme } from '@/theme';
import { MediaPickerSheet } from './components/media-picker-sheet';
import { PublishPreviewSheet } from './components/publish-preview-sheet';
import { TierBoardCanvas, useHydratedTierCards } from './components/tier-board-canvas';
import { TierCardMenuSheet } from './components/tier-card-menu-sheet';
import { TierConflictModal } from './components/tier-conflict-modal';
import { TierRowEditorSheet } from './components/tier-row-editor-sheet';
import {
  getUnicodeCodePointLength,
  hasControlCharacters,
  normalizeTierText,
} from './schemas';
import {
  TIER_BOARD_DESCRIPTION_MAX_LENGTH,
  TIER_BOARD_MAX_TIERS,
  TIER_BOARD_TITLE_MAX_LENGTH,
  TIER_COLOR_KEYS,
  TIER_ROW_LABEL_MAX_LENGTH,
  type TierBoardKind,
  type TierBoardRecord,
  type TierItem,
  type TierRow,
} from './types';
import { useTierBoardEditor } from './use-tier-board-editor';
import { useTierLists } from './use-tier-lists';

export interface TierBoardEditorScreenProps {
  readonly scopeId: string;
  readonly boardId: string;
  readonly isAuthenticated: boolean;
  readonly isOnline: boolean;
  readonly onBack?: () => void;
  readonly onOpenMedia?: (mediaId: string) => void;
  readonly onOpenPublicBoard?: (kind: TierBoardKind, shareId: string) => void;
  readonly onRequireSignIn?: () => void;
  readonly onDeleted?: () => void;
  readonly onSavedAsNewCopy?: (board: TierBoardRecord) => void;
  readonly testID?: string;
}

export function TierBoardEditorScreen({
  scopeId,
  boardId,
  isAuthenticated,
  isOnline,
  onBack,
  onOpenMedia,
  onOpenPublicBoard,
  onRequireSignIn,
  onDeleted,
  onSavedAsNewCopy,
  testID,
}: TierBoardEditorScreenProps): ReactElement {
  const { t } = useTranslation(['tierLists', 'common', 'errors']);
  const { colors, radii, spacing, typography, highContrast, textScaleMultiplier } = useTheme();
  const insets = useSafeAreaInsets();

  const editor = useTierBoardEditor(scopeId, boardId);
  const tierLists = useTierLists(scopeId, { enabled: false });

  const board = editor.board;
  const doc = editor.document;

  const hydratedCards = useHydratedTierCards(doc?.items ?? [], scopeId);

  const [activeMenuItem, setActiveMenuItem] = useState<TierItem | null>(null);
  const [activeTierId, setActiveTierId] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [conflictOpen, setConflictOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [addTierDialogOpen, setAddTierDialogOpen] = useState(false);
  const [newTierLabelDraft, setNewTierLabelDraft] = useState('');
  const [newTierLabelError, setNewTierLabelError] = useState<string | null>(null);
  const [detailsDialogOpen, setDetailsDialogOpen] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [descriptionDraft, setDescriptionDraft] = useState('');
  const [titleDraftError, setTitleDraftError] = useState<string | null>(null);
  const [descriptionDraftError, setDescriptionDraftError] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const orderedTiers = useMemo<readonly TierRow[]>(() => {
    if (doc === null) {
      return [];
    }
    return [...doc.tiers].sort((left, right) => left.position - right.position);
  }, [doc]);

  const activeTier = useMemo<TierRow | null>(() => {
    if (activeTierId === null) {
      return null;
    }
    return orderedTiers.find((tier) => tier.id === activeTierId) ?? null;
  }, [activeTierId, orderedTiers]);

  const existingMediaIds = useMemo<ReadonlySet<string>>(() => {
    const set = new Set<string>();
    if (doc !== null) {
      for (const item of doc.items) {
        if (item.mediaId !== null) {
          set.add(item.mediaId);
        }
      }
    }
    return set;
  }, [doc]);

  const groupItemCounts = useMemo<ReadonlyMap<string, number>>(() => {
    const counts = new Map<string, number>();
    if (doc !== null) {
      for (const item of doc.items) {
        if (item.tierId !== null) {
          counts.set(item.tierId, (counts.get(item.tierId) ?? 0) + 1);
        }
      }
    }
    return counts;
  }, [doc]);

  const poolItems = useMemo<readonly TierItem[]>(() => {
    if (doc === null) {
      return [];
    }
    return doc.items
      .filter((item) => item.tierId === null)
      .sort((left, right) => left.position - right.position);
  }, [doc]);

  const menuGroupItems = useMemo<readonly TierItem[]>(() => {
    if (doc === null || activeMenuItem === null) {
      return [];
    }
    return doc.items
      .filter((item) => item.tierId === activeMenuItem.tierId)
      .sort((left, right) => left.position - right.position);
  }, [activeMenuItem, doc]);

  const handleOpenDetailsDialog = useCallback(() => {
    if (doc === null) {
      return;
    }
    setTitleDraft(doc.title);
    setDescriptionDraft(doc.description);
    setTitleDraftError(null);
    setDescriptionDraftError(null);
    setDetailsDialogOpen(true);
  }, [doc]);

  const handleSaveDetails = useCallback(async () => {
    if (doc === null) {
      return;
    }
    const normalizedTitle = normalizeTierText(titleDraft);
    const normalizedDescription = normalizeTierText(descriptionDraft);

    if (hasControlCharacters(normalizedTitle)) {
      setTitleDraftError(t('tierLists:editor.validation.controlCharsNotAllowed'));
      return;
    }
    const titleLen = getUnicodeCodePointLength(normalizedTitle);
    if (titleLen === 0) {
      setTitleDraftError(t('tierLists:editor.validation.titleRequired'));
      return;
    }
    if (titleLen > TIER_BOARD_TITLE_MAX_LENGTH) {
      setTitleDraftError(
        t('tierLists:editor.validation.titleTooLong', { max: TIER_BOARD_TITLE_MAX_LENGTH }),
      );
      return;
    }

    if (hasControlCharacters(normalizedDescription)) {
      setDescriptionDraftError(t('tierLists:editor.validation.controlCharsNotAllowed'));
      return;
    }
    if (getUnicodeCodePointLength(normalizedDescription) > TIER_BOARD_DESCRIPTION_MAX_LENGTH) {
      setDescriptionDraftError(
        t('tierLists:editor.validation.descriptionTooLong', {
          max: TIER_BOARD_DESCRIPTION_MAX_LENGTH,
        }),
      );
      return;
    }

    if (normalizedTitle !== doc.title) {
      await editor.renameBoard(normalizedTitle);
    }
    if (normalizedDescription !== doc.description) {
      await editor.setDescription(normalizedDescription);
    }
    setDetailsDialogOpen(false);
  }, [descriptionDraft, doc, editor, t, titleDraft]);

  const handleOpenAddTier = useCallback(() => {
    if (orderedTiers.length >= TIER_BOARD_MAX_TIERS) {
      setToastMessage(t('tierLists:editor.limits.maxTiers', { max: TIER_BOARD_MAX_TIERS }));
      return;
    }
    setNewTierLabelDraft('');
    setNewTierLabelError(null);
    setAddTierDialogOpen(true);
  }, [orderedTiers.length, t]);

  const handleConfirmAddTier = useCallback(async () => {
    const normalized = normalizeTierText(newTierLabelDraft);
    if (hasControlCharacters(normalized)) {
      setNewTierLabelError(t('tierLists:editor.validation.controlCharsNotAllowed'));
      return;
    }
    const len = getUnicodeCodePointLength(normalized);
    if (len === 0) {
      setNewTierLabelError(t('tierLists:editor.validation.tierLabelRequired'));
      return;
    }
    if (len > TIER_ROW_LABEL_MAX_LENGTH) {
      setNewTierLabelError(
        t('tierLists:editor.validation.tierLabelTooLong', {
          max: TIER_ROW_LABEL_MAX_LENGTH,
        }),
      );
      return;
    }
    const nextColor =
      TIER_COLOR_KEYS[orderedTiers.length % TIER_COLOR_KEYS.length] ?? 'slate';
    await editor.addTier({ label: normalized, colorKey: nextColor });
    setAddTierDialogOpen(false);
  }, [editor, newTierLabelDraft, orderedTiers.length, t]);

  const handleConfirmDeleteBoard = useCallback(async () => {
    if (board === null) {
      return;
    }
    await tierLists.deleteBoard(board.boardId);
    setDeleteDialogOpen(false);
    onDeleted?.();
  }, [board, onDeleted, tierLists]);

  const handleMoveItemCanvas = useCallback(
    (
      itemId: string,
      targetTierId: string | null,
      beforeItemId: string | null,
      dragStartEditCounter: number,
    ) => {
      void editor
        .moveItem(itemId, targetTierId, beforeItemId, dragStartEditCounter)
        .catch(() => {
          setToastMessage(t('tierLists:errors.staleEditCounter'));
        });
    },
    [editor, t],
  );

  const handleMoveTierCanvas = useCallback(
    (tierId: string, beforeTierId: string | null, dragStartEditCounter: number) => {
      void editor.moveTier(tierId, beforeTierId, dragStartEditCounter).catch(() => {
        setToastMessage(t('tierLists:errors.staleEditCounter'));
      });
    },
    [editor, t],
  );

  if (editor.isLoading) {
    return (
      <View
        style={[styles.container, { backgroundColor: colors.surface }]}
        testID={testID ?? 'tier-board-editor-screen'}
      >
        <HeadBar
          title={t('tierLists:title')}
          showBack={onBack !== undefined}
          {...(onBack !== undefined ? { onBack } : {})}
        />
        <View style={{ padding: spacing.md, gap: spacing.sm }}>
          <Skeleton width="100%" height={80} radius={radii.lg} />
          <Skeleton width="100%" height={220} radius={radii.lg} />
        </View>
      </View>
    );
  }

  if (board === null || doc === null || board.isDeleted) {
    return (
      <View
        style={[styles.container, { backgroundColor: colors.surface }]}
        testID={testID ?? 'tier-board-editor-screen'}
      >
        <HeadBar
          title={t('tierLists:title')}
          showBack={onBack !== undefined}
          {...(onBack !== undefined ? { onBack } : {})}
        />
        <View style={[styles.fallbackBody, { padding: spacing.md }]}>
          <EmptyState
            title={t('tierLists:errors.boardNotFound')}
            description={t('tierLists:publicView.unavailableBody')}
            {...(onBack !== undefined
              ? {
                  primaryAction: {
                    label: t('common:actions.back'),
                    onPress: onBack,
                  },
                }
              : {})}
          />
        </View>
      </View>
    );
  }

  const saveStatusText = editor.isSaving
    ? t('tierLists:editor.saveStates.saving')
    : !isOnline
      ? t('tierLists:editor.saveStates.offline')
      : board.syncStatus === 'pending'
        ? t('tierLists:editor.saveStates.pending')
        : t('tierLists:editor.saveStates.saved');

  const activeMenuMeta =
    activeMenuItem !== null ? hydratedCards.get(activeMenuItem.id) : undefined;
  const activeMenuTitle =
    activeMenuItem !== null
      ? (activeMenuMeta?.title ??
          activeMenuItem.mediaId ??
          t('common:states.unknown'))
      : '';

  const headlineFontSize = Math.round(33 * Math.min(textScaleMultiplier, 1.2));
  const headlineLineHeight = Math.round(36 * Math.min(textScaleMultiplier, 1.2));

  const headerBadgeLabel =
    doc.kind === 'template'
      ? t('tierLists:hub.status.template')
      : board.visibility === 'public'
        ? t('tierLists:hub.status.public')
        : t('tierLists:hub.status.private');
  const headerBadgeIcon =
    doc.kind === 'template'
      ? 'grid-outline'
      : board.visibility === 'public'
        ? 'globe-outline'
        : 'lock-closed-outline';

  const listHeader = (
    <View style={styles.listHeader}>
      <View style={styles.statusRow}>
        <Badge label={headerBadgeLabel} tone="softAccent" iconName={headerBadgeIcon} />
        <View style={styles.saveStatus}>
          <Ionicons
            name={
              editor.isSaving
                ? 'sync-outline'
                : !isOnline
                  ? 'cloud-offline-outline'
                  : 'checkmark-circle'
            }
            size={15}
            color={colors.success}
          />
          <Text
            style={{
              color: colors.success,
              fontSize: 11,
              fontWeight: '600',
            }}
          >
            {saveStatusText}
          </Text>
        </View>
      </View>

      <Text
        accessibilityRole="header"
        style={{
          color: colors.text,
          fontSize: headlineFontSize,
          lineHeight: headlineLineHeight,
          fontWeight: '700',
          letterSpacing: -1.1,
        }}
      >
        {doc.title}
      </Text>

      <Text
        style={{
          color: colors.muted,
          fontSize: typography.body.fontSize - 1,
          lineHeight: typography.body.lineHeight - 1,
        }}
      >
        {doc.kind === 'template'
          ? t('tierLists:editor.subtitleTemplate')
          : t('tierLists:editor.subtitleList')}
      </Text>

      <View style={styles.boardActions}>
        <Button
          label={t('tierLists:editor.addMedia')}
          variant="primary"
          size="sm"
          leftSlot={<Ionicons name="add" size={17} color={colors.onAccent} />}
          onPress={() => setPickerOpen(true)}
          style={styles.boardActionButton}
          testID="tier-editor-add-media-button"
        />
        <Button
          label={t('tierLists:editor.addTier')}
          variant="secondary"
          size="sm"
          onPress={handleOpenAddTier}
          style={styles.boardActionButton}
          testID="tier-editor-add-tier-button"
        />
        <Button
          label={
            doc.kind === 'template'
              ? t('tierLists:editor.templateInfo')
              : t('tierLists:editor.boardInfo')
          }
          variant="secondary"
          size="sm"
          onPress={handleOpenDetailsDialog}
          style={styles.boardActionButton}
          testID="tier-editor-edit-details-button"
        />
      </View>
    </View>
  );

  return (
    <View
      style={[styles.container, { backgroundColor: colors.surface }]}
      testID={testID ?? 'tier-board-editor-screen'}
    >
      <HeadBar
        title={
          doc.kind === 'template'
            ? t('tierLists:editor.headerTemplate')
            : t('tierLists:editor.headerList')
        }
        showBack={onBack !== undefined}
        {...(onBack !== undefined ? { onBack } : {})}
        rightSlot={
          <IconButton
            iconName="arrow-undo"
            variant="flat"
            size="sm"
            accessibilityLabel={t('tierLists:editor.undo')}
            disabled={!editor.canUndo || editor.isSaving}
            onPress={() => {
              void editor.undoLastEdit();
            }}
            testID="tier-editor-undo-button"
          />
        }
      />

      {board.conflict !== null ? (
        <View style={{ paddingHorizontal: 20, paddingTop: spacing.xs }}>
          <ErrorBanner
            message={t('tierLists:conflict.description')}
            tone="danger"
            retryLabel={t('tierLists:conflict.title')}
            onRetry={() => setConflictOpen(true)}
            testID="tier-editor-conflict-banner"
          />
        </View>
      ) : null}

      {editor.error !== null ? (
        <View style={{ paddingHorizontal: 20, paddingTop: spacing.xs }}>
          <ErrorBanner
            message={t('errors:saveFailed')}
            tone="danger"
            onDismiss={editor.clearError}
          />
        </View>
      ) : null}

      <TierBoardCanvas
        document={doc}
        scopeId={scopeId}
        localEditCounter={editor.localEditCounter}
        hydratedCards={hydratedCards}
        listHeader={listHeader}
        onMoveItem={handleMoveItemCanvas}
        onMoveTier={handleMoveTierCanvas}
        onPressCardMenu={(item) => setActiveMenuItem(item)}
        {...(onOpenMedia !== undefined ? { onPressCardDetail: onOpenMedia } : {})}
        onPressTierEdit={(tier) => setActiveTierId(tier.id)}
        testID="tier-editor-canvas"
      />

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
          label={
            board.visibility === 'public'
              ? t('tierLists:editor.manageSharing')
              : t('tierLists:editor.publishAndShare')
          }
          variant="primary"
          fullWidth
          leftSlot={<Ionicons name="share-social-outline" size={19} color={colors.onAccent} />}
          onPress={() => setPublishOpen(true)}
          testID="tier-editor-publish-button"
        />
      </View>

      <TierCardMenuSheet
        visible={activeMenuItem !== null}
        item={activeMenuItem}
        itemTitle={activeMenuTitle}
        {...(activeMenuMeta !== undefined ? { itemMeta: activeMenuMeta } : {})}
        boardKind={doc.kind}
        tiers={orderedTiers}
        groupItems={menuGroupItems}
        poolCount={poolItems.length}
        groupItemCounts={groupItemCounts}
        onClose={() => setActiveMenuItem(null)}
        onMoveItem={async (itemId, targetTierId, beforeItemId) => {
          await editor.moveItem(itemId, targetTierId, beforeItemId);
        }}
        onRemoveItem={async (itemId) => {
          await editor.removeItem(itemId);
        }}
        {...(onOpenMedia !== undefined ? { onOpenDetail: onOpenMedia } : {})}
      />

      <TierRowEditorSheet
        visible={activeTier !== null}
        tier={activeTier}
        orderedTiers={orderedTiers}
        onClose={() => setActiveTierId(null)}
        onRenameTier={async (tierId, label) => {
          await editor.renameTier(tierId, label);
        }}
        onSetTierColor={async (tierId, colorKey) => {
          await editor.setTierColor(tierId, colorKey);
        }}
        onMoveTier={async (tierId, beforeTierId) => {
          await editor.moveTier(tierId, beforeTierId);
        }}
        onDeleteTier={async (tierId) => {
          await editor.removeTier(tierId);
        }}
      />

      <MediaPickerSheet
        visible={pickerOpen}
        scopeId={scopeId}
        existingMediaIds={existingMediaIds}
        onClose={() => setPickerOpen(false)}
        onAddItems={(mediaIds) => editor.addItems(mediaIds)}
      />

      <PublishPreviewSheet
        visible={publishOpen}
        board={board}
        scopeId={scopeId}
        isAuthenticated={isAuthenticated}
        isOnline={isOnline}
        onClose={() => setPublishOpen(false)}
        onPublished={() => {
          void editor.refresh();
        }}
        onUnpublished={() => {
          void editor.refresh();
        }}
        {...(onOpenPublicBoard !== undefined ? { onOpenPublicPreview: onOpenPublicBoard } : {})}
        {...(onRequireSignIn !== undefined ? { onRequireSignIn } : {})}
      />

      <TierConflictModal
        visible={conflictOpen}
        boardTitle={doc.title}
        conflict={board.conflict}
        onResolve={async (choice, options) => {
          const resolved = await editor.resolveConflict(choice, options);
          if (resolved !== null && resolved.boardId !== board.boardId) {
            onSavedAsNewCopy?.(resolved);
          }
        }}
        onClose={() => setConflictOpen(false)}
      />

      <Dialog
        visible={addTierDialogOpen}
        title={t('tierLists:editor.addTier')}
        onClose={() => setAddTierDialogOpen(false)}
        primaryAction={{
          label: t('common:actions.add'),
          loading: editor.isSaving,
          onPress: () => {
            void handleConfirmAddTier();
          },
        }}
        secondaryAction={{
          label: t('common:actions.cancel'),
          onPress: () => setAddTierDialogOpen(false),
        }}
        testID="tier-editor-add-tier-dialog"
      >
        <TextInput
          label={t('tierLists:editor.tierLabelLabel')}
          value={newTierLabelDraft}
          onChangeText={(next) => {
            setNewTierLabelDraft(next);
            setNewTierLabelError(null);
          }}
          placeholder={t('tierLists:editor.tierLabelPlaceholder')}
          error={newTierLabelError}
          onSubmitEditing={() => {
            void handleConfirmAddTier();
          }}
          testID="tier-editor-add-tier-input"
        />
      </Dialog>

      <Dialog
        visible={detailsDialogOpen}
        title={
          doc.kind === 'template'
            ? t('tierLists:editor.templateInfo')
            : t('tierLists:editor.boardInfo')
        }
        onClose={() => setDetailsDialogOpen(false)}
        primaryAction={{
          label: t('common:actions.save'),
          loading: editor.isSaving,
          onPress: () => {
            void handleSaveDetails();
          },
        }}
        secondaryAction={{
          label: t('common:actions.cancel'),
          onPress: () => setDetailsDialogOpen(false),
        }}
        testID="tier-editor-details-dialog"
      >
        <View style={{ gap: spacing.sm }}>
          <TextInput
            label={t('tierLists:create.titleLabel')}
            value={titleDraft}
            onChangeText={(next) => {
              setTitleDraft(next);
              setTitleDraftError(null);
            }}
            error={titleDraftError}
            testID="tier-editor-title-input"
          />
          <TextInput
            label={t('tierLists:create.descriptionLabel')}
            value={descriptionDraft}
            onChangeText={(next) => {
              setDescriptionDraft(next);
              setDescriptionDraftError(null);
            }}
            multiline
            numberOfLines={3}
            error={descriptionDraftError}
            testID="tier-editor-description-input"
          />
          <Button
            label={t('tierLists:hub.actions.delete')}
            variant="danger"
            size="sm"
            fullWidth
            leftSlot={
              <Ionicons
                name="trash-outline"
                size={16}
                color={highContrast ? colors.danger : colors.accentText}
              />
            }
            onPress={() => {
              setDetailsDialogOpen(false);
              setDeleteDialogOpen(true);
            }}
            testID="tier-editor-delete-button"
          />
        </View>
      </Dialog>

      <Dialog
        visible={deleteDialogOpen}
        title={t('tierLists:publish.deleteConfirmTitle')}
        description={t('tierLists:publish.deleteConfirmBody')}
        onClose={() => setDeleteDialogOpen(false)}
        primaryAction={{
          label: t('common:actions.delete'),
          destructive: true,
          loading: tierLists.isMutating,
          onPress: () => {
            void handleConfirmDeleteBoard();
          },
        }}
        secondaryAction={{
          label: t('common:actions.cancel'),
          onPress: () => setDeleteDialogOpen(false),
        }}
        testID="tier-editor-delete-dialog"
      />

      <Toast
        visible={toastMessage !== null}
        message={toastMessage ?? ''}
        onDismiss={() => setToastMessage(null)}
        testID="tier-editor-toast"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  fallbackBody: {
    flex: 1,
    justifyContent: 'center',
  },
  listHeader: {
    gap: 7,
    marginBottom: 12,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flexWrap: 'wrap',
  },
  saveStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  boardActions: {
    flexDirection: 'row',
    gap: 6,
    marginTop: 5,
  },
  boardActionButton: {
    flex: 1,
    minWidth: 0,
  },
  dock: {
    paddingHorizontal: 20,
    paddingTop: 10,
  },
});
