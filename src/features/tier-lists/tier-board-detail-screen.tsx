import Ionicons from '@expo/vector-icons/Ionicons';
import { useCallback, useState, type ReactElement } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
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
} from '@/components/ui';
import { useTheme } from '@/theme';
import { PublishPreviewSheet } from './components/publish-preview-sheet';
import { TierBoardCanvas } from './components/tier-board-canvas';
import { TierConflictModal } from './components/tier-conflict-modal';
import type { TierBoardKind, TierBoardRecord } from './types';
import { useTierBoardEditor } from './use-tier-board-editor';
import { useTierLists } from './use-tier-lists';

export interface TierBoardDetailScreenProps {
  readonly scopeId: string;
  readonly boardId: string;
  readonly isAuthenticated: boolean;
  readonly isOnline: boolean;
  readonly onBack?: () => void;
  readonly onEdit: (boardId: string, kind: TierBoardKind) => void;
  readonly onCreatedCopy: (board: TierBoardRecord) => void;
  readonly onOpenMedia?: (mediaId: string) => void;
  readonly onOpenPublicBoard?: (kind: TierBoardKind, shareId: string) => void;
  readonly onRequireSignIn?: () => void;
  readonly onDeleted?: () => void;
  readonly testID?: string;
}

export function TierBoardDetailScreen({
  scopeId,
  boardId,
  isAuthenticated,
  isOnline,
  onBack,
  onEdit,
  onCreatedCopy,
  onOpenMedia,
  onOpenPublicBoard,
  onRequireSignIn,
  onDeleted,
  testID,
}: TierBoardDetailScreenProps): ReactElement {
  const { t } = useTranslation(['tierLists', 'common', 'errors']);
  const { colors, radii, spacing, typography, highContrast, textScaleMultiplier } = useTheme();
  const insets = useSafeAreaInsets();

  const editor = useTierBoardEditor(scopeId, boardId);
  const tierLists = useTierLists(scopeId, { enabled: false });

  const [publishSheetOpen, setPublishSheetOpen] = useState(false);
  const [conflictModalOpen, setConflictModalOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

  const board = editor.board;
  const doc = editor.document;

  const handleDuplicate = useCallback(async () => {
    if (board === null) {
      return;
    }
    const copy = await tierLists.duplicateBoard(board.boardId);
    onCreatedCopy(copy);
  }, [board, onCreatedCopy, tierLists]);

  const handleUseTemplate = useCallback(async () => {
    if (board === null) {
      return;
    }
    const cloned = await tierLists.cloneTemplateToBoard(board.boardId);
    onCreatedCopy(cloned);
  }, [board, onCreatedCopy, tierLists]);

  const handleMakeTemplate = useCallback(async () => {
    if (board === null || doc === null) {
      return;
    }
    const template = await tierLists.createTemplateFromBoard(board.boardId, {
      title: doc.title,
      description: doc.description,
    });
    onCreatedCopy(template);
  }, [board, doc, onCreatedCopy, tierLists]);

  const handleConfirmDelete = useCallback(async () => {
    if (board === null) {
      return;
    }
    await tierLists.deleteBoard(board.boardId);
    setDeleteDialogOpen(false);
    onDeleted?.();
  }, [board, onDeleted, tierLists]);

  if (editor.isLoading) {
    return (
      <View
        style={[styles.container, { backgroundColor: colors.surface }]}
        testID={testID ?? 'tier-board-detail-screen'}
      >
        <HeadBar
          title={t('tierLists:title')}
          showBack={onBack !== undefined}
          {...(onBack !== undefined ? { onBack } : {})}
        />
        <View style={{ padding: spacing.md, gap: spacing.sm }}>
          <Skeleton width="100%" height={120} radius={radii.lg} />
          <Skeleton width="100%" height={180} radius={radii.lg} />
        </View>
      </View>
    );
  }

  if (board === null || doc === null || board.isDeleted) {
    return (
      <View
        style={[styles.container, { backgroundColor: colors.surface }]}
        testID={testID ?? 'tier-board-detail-screen'}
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

  const headlineFontSize = Math.round(33 * Math.min(textScaleMultiplier, 1.2));
  const headlineLineHeight = Math.round(36 * Math.min(textScaleMultiplier, 1.2));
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

  const headerSection = (
    <View style={styles.listHeader}>
      {board.conflict !== null ? (
        <ErrorBanner
          message={t('tierLists:conflict.description')}
          tone="danger"
          retryLabel={t('tierLists:conflict.title')}
          onRetry={() => setConflictModalOpen(true)}
          testID="tier-detail-conflict-banner"
        />
      ) : null}

      <View style={styles.metaRow}>
        <Badge
          label={
            board.visibility === 'public'
              ? t('tierLists:hub.status.public')
              : t('tierLists:hub.status.private')
          }
          tone="softAccent"
          iconName={board.visibility === 'public' ? 'globe-outline' : 'lock-closed-outline'}
        />
        <Text
          style={{
            color: colors.muted,
            fontSize: typography.micro.fontSize,
            lineHeight: typography.micro.lineHeight,
          }}
        >
          {countsLabel}
        </Text>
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

      {doc.description.length > 0 ? (
        <Text
          style={{
            color: colors.muted,
            fontSize: typography.body.fontSize - 1,
            lineHeight: typography.body.lineHeight - 1,
          }}
        >
          {doc.description}
        </Text>
      ) : null}

      <View style={styles.boardActions}>
        <Button
          label={t('tierLists:hub.actions.share')}
          variant="secondary"
          size="sm"
          leftSlot={<Ionicons name="share-social-outline" size={16} color={colors.text} />}
          onPress={() => setPublishSheetOpen(true)}
          style={styles.boardActionButton}
          testID="tier-detail-share-button"
        />
        <Button
          label={t('tierLists:hub.actions.duplicate')}
          variant="secondary"
          size="sm"
          leftSlot={<Ionicons name="copy-outline" size={16} color={colors.text} />}
          onPress={() => {
            void handleDuplicate();
          }}
          style={styles.boardActionButton}
          testID="tier-detail-duplicate-button"
        />
        {doc.kind === 'template' ? (
          <Button
            label={t('tierLists:hub.actions.useTemplate')}
            variant="secondary"
            size="sm"
            onPress={() => {
              void handleUseTemplate();
            }}
            style={styles.boardActionButton}
            testID="tier-detail-use-template-button"
          />
        ) : (
          <Button
            label={t('tierLists:detail.makeTemplate')}
            variant="secondary"
            size="sm"
            onPress={() => {
              void handleMakeTemplate();
            }}
            style={styles.boardActionButton}
            testID="tier-detail-make-template-button"
          />
        )}
      </View>
    </View>
  );

  const footerSection = (
    <View style={styles.footerActions}>
      {board.publication !== null && onOpenPublicBoard !== undefined ? (
        <Pressable
          onPress={() => {
            const shareId = board.publication?.shareId;
            if (shareId !== undefined) {
              onOpenPublicBoard(doc.kind, shareId);
            }
          }}
          accessibilityRole="button"
          testID="tier-detail-open-public-button"
          style={styles.footerLink}
        >
          <Ionicons name="open-outline" size={15} color={colors.accentText} />
          <Text
            style={{
              color: colors.accentText,
              fontSize: typography.micro.fontSize,
              fontWeight: '700',
            }}
          >
            {t('tierLists:hub.actions.previewPublic')}
          </Text>
        </Pressable>
      ) : null}

      <Pressable
        onPress={() => setDeleteDialogOpen(true)}
        accessibilityRole="button"
        testID="tier-detail-delete-button"
        style={styles.footerLink}
      >
        <Ionicons name="trash-outline" size={15} color={colors.danger} />
        <Text
          style={{
            color: colors.danger,
            fontSize: typography.micro.fontSize,
            fontWeight: '700',
          }}
        >
          {t('tierLists:hub.actions.delete')}
        </Text>
      </Pressable>
    </View>
  );

  return (
    <View
      style={[styles.container, { backgroundColor: colors.surface }]}
      testID={testID ?? 'tier-board-detail-screen'}
    >
      <HeadBar
        title={t('tierLists:title')}
        showBack={onBack !== undefined}
        {...(onBack !== undefined ? { onBack } : {})}
        rightSlot={
          <IconButton
            iconName="ellipsis-horizontal"
            variant="flat"
            size="sm"
            accessibilityLabel={t('tierLists:detail.optionsA11y')}
            onPress={() => setPublishSheetOpen(true)}
            testID="tier-detail-header-options-button"
          />
        }
      />

      <TierBoardCanvas
        document={doc}
        scopeId={scopeId}
        localEditCounter={editor.localEditCounter}
        readOnly
        {...(onOpenMedia !== undefined ? { onPressCardDetail: onOpenMedia } : {})}
        listHeader={headerSection}
        listFooter={footerSection}
        testID="tier-detail-canvas"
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
          label={t('tierLists:detail.editListDock')}
          variant="primary"
          fullWidth
          leftSlot={<Ionicons name="create-outline" size={18} color={colors.onAccent} />}
          onPress={() => onEdit(board.boardId, doc.kind)}
          testID="tier-detail-edit-button"
        />
      </View>

      <PublishPreviewSheet
        visible={publishSheetOpen}
        board={board}
        scopeId={scopeId}
        isAuthenticated={isAuthenticated}
        isOnline={isOnline}
        onClose={() => setPublishSheetOpen(false)}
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
        visible={conflictModalOpen}
        boardTitle={doc.title}
        conflict={board.conflict}
        onResolve={async (choice, options) => {
          const resolved = await editor.resolveConflict(choice, options);
          if (resolved !== null && resolved.boardId !== board.boardId) {
            onCreatedCopy(resolved);
          }
        }}
        onClose={() => setConflictModalOpen(false)}
      />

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
            void handleConfirmDelete();
          },
        }}
        secondaryAction={{
          label: t('common:actions.cancel'),
          onPress: () => setDeleteDialogOpen(false),
        }}
        testID="tier-detail-delete-dialog"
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
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 10,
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
  footerActions: {
    marginTop: 18,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 16,
  },
  footerLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 32,
  },
  dock: {
    paddingHorizontal: 20,
    paddingTop: 10,
  },
});
