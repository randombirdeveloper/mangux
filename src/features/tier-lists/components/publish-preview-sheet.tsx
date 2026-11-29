import Ionicons from '@expo/vector-icons/Ionicons';
import * as Clipboard from 'expo-clipboard';
import { Image } from 'expo-image';
import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { Share, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import {
  Badge,
  Button,
  Checkbox,
  Dialog,
  ErrorBanner,
  Sheet,
  Skeleton,
} from '@/components/ui';
import { resolveAppErrorTranslation } from '@/features/catalog';
import { buildPublicTierListUrl, buildPublicTierTemplateUrl } from '@/lib/config';
import { resolveCatalogImageSource } from '@/lib/media/catalog-image-source';
import { useTheme } from '@/theme';
import type { PublicTierCardDto, TierBoardKind, TierBoardRecord } from '../types';
import { useTierSharing } from '../use-tier-sharing';

export interface PublishPreviewSheetProps {
  readonly visible: boolean;
  readonly board: TierBoardRecord | null;
  readonly scopeId: string;
  readonly isAuthenticated: boolean;
  readonly isOnline: boolean;
  readonly onClose: () => void;
  readonly onPublished?: (updated: TierBoardRecord) => void;
  readonly onUnpublished?: (updated: TierBoardRecord | null) => void;
  readonly onOpenPublicPreview?: (kind: TierBoardKind, shareId: string) => void;
  readonly onRequireSignIn?: () => void;
  readonly testID?: string;
}

const COVER_SLOTS: readonly number[] = [0, 1, 2];

export function PublishPreviewSheet({
  visible,
  board,
  scopeId,
  isAuthenticated,
  isOnline,
  onClose,
  onPublished,
  onUnpublished,
  onOpenPublicPreview,
  onRequireSignIn,
  testID,
}: PublishPreviewSheetProps): ReactElement {
  const { t } = useTranslation(['tierLists', 'common', 'errors', 'navigation']);
  const { theme, colors, radii, spacing, typography, highContrast, textScaleMultiplier } =
    useTheme();
  const sharing = useTierSharing(scopeId);

  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [unpublishDialogVisible, setUnpublishDialogVisible] = useState(false);
  const [copiedFeedback, setCopiedFeedback] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, []);

  const boardId = board?.boardId ?? '';
  const hasConflict = board?.conflict !== null;

  useEffect(() => {
    if (!visible) {
      setAcceptedTerms(false);
      setUnpublishDialogVisible(false);
      setCopiedFeedback(false);
      sharing.clearPreview();
      sharing.clearError();
      return;
    }
    if (boardId.length > 0 && isAuthenticated && isOnline && !hasConflict) {
      void sharing.previewPublication(boardId).catch(() => undefined);
    }
  }, [boardId, hasConflict, isAuthenticated, isOnline, visible]);

  const publication = board?.publication ?? null;
  const boardKind: TierBoardKind =
    board?.document?.kind ?? board?.serverSnapshot?.document.kind ?? 'list';
  const boardTitle =
    board?.document?.title ?? board?.serverSnapshot?.document.title ?? '';

  const publicUrl =
    publication !== null
      ? boardKind === 'template'
        ? buildPublicTierTemplateUrl(publication.shareId)
        : buildPublicTierListUrl(publication.shareId)
      : null;

  const translateSharingError = (): string | null => {
    if (sharing.error === null) {
      return null;
    }
    if (sharing.error.messageKey.startsWith('tierLists:')) {
      return sharing.error.messageKey;
    }
    const descriptor = resolveAppErrorTranslation(sharing.error);
    if (descriptor.key === 'rateLimitedWithRetry' && descriptor.seconds !== undefined) {
      return t('errors:rateLimitedWithRetry', { seconds: descriptor.seconds });
    }
    return t(`errors:${descriptor.key}`);
  };

  const resolveErrorText = (): string | null => {
    if (sharing.error === null) {
      return null;
    }
    const key = sharing.error.messageKey;
    if (key === 'tierLists:errors.previewChanged') {
      return t('tierLists:errors.previewChanged');
    }
    if (key === 'tierLists:errors.revisionConflict') {
      return t('tierLists:errors.revisionConflict');
    }
    if (key === 'tierLists:errors.resolveConflictFirst') {
      return t('tierLists:errors.resolveConflictFirst');
    }
    if (key === 'tierLists:errors.authRequiredForSharing') {
      return t('tierLists:publish.signInRequired');
    }
    if (key === 'tierLists:errors.unavailable') {
      return t('tierLists:errors.unavailable');
    }
    return translateSharingError();
  };

  const handlePublish = async (): Promise<void> => {
    if (board === null || sharing.preview === null) {
      return;
    }
    const updated = await sharing.publishBoard(
      board.boardId,
      sharing.preview.previewFingerprint,
    );
    onPublished?.(updated);
  };

  const handleConfirmUnpublish = async (): Promise<void> => {
    if (board === null || publication === null) {
      return;
    }
    const updated = await sharing.unpublishBoard(board.boardId, publication.shareId);
    setUnpublishDialogVisible(false);
    onUnpublished?.(updated);
  };

  const handleCopyLink = async (): Promise<void> => {
    if (publicUrl === null) {
      return;
    }
    await Clipboard.setStringAsync(publicUrl);
    setCopiedFeedback(true);
    if (copyTimerRef.current !== null) {
      clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = setTimeout(() => {
      setCopiedFeedback(false);
      copyTimerRef.current = null;
    }, 2000);
  };

  const handleShareLink = async (): Promise<void> => {
    if (publicUrl === null) {
      return;
    }
    await Share.share({
      title: boardTitle,
      message: t('tierLists:publish.shareMessage', {
        title: boardTitle,
        url: publicUrl,
      }),
      url: publicUrl,
    });
  };

  const resolvedError = resolveErrorText();
  const preview = sharing.preview;
  const hasManualWarning =
    preview !== null &&
    preview.excludedIneligibleCount > 0 &&
    preview.warnings.includes('privateMediaExcluded');
  const hasPolicyWarning =
    preview !== null &&
    preview.excludedIneligibleCount > 0 &&
    (preview.warnings.includes('ineligibleMediaExcluded') || !hasManualWarning);

  const previewCoverCards = useMemo<readonly PublicTierCardDto[]>(() => {
    if (preview === null) {
      return [];
    }
    const collected: PublicTierCardDto[] = [];
    const sortedTiers = [...preview.tiers].sort((left, right) => left.position - right.position);
    for (const tier of sortedTiers) {
      const sortedItems = [...tier.items].sort((left, right) => left.position - right.position);
      for (const item of sortedItems) {
        collected.push(item);
        if (collected.length >= 3) {
          return collected;
        }
      }
    }
    for (const poolItem of preview.poolItems) {
      collected.push(poolItem);
      if (collected.length >= 3) {
        return collected;
      }
    }
    return collected;
  }, [preview]);

  const publishableItemCount = useMemo(() => {
    if (preview !== null) {
      const tierCount = preview.tiers.reduce((sum, tier) => sum + tier.items.length, 0);
      return tierCount + preview.poolItems.length;
    }
    const doc = board?.document ?? board?.serverSnapshot?.document ?? null;
    return doc?.items.length ?? 0;
  }, [board, preview]);

  const tierCount =
    preview?.tiers.length ??
    board?.document?.tiers.length ??
    board?.serverSnapshot?.document.tiers.length ??
    0;

  const previewTiers =
    preview?.tiers ??
    board?.document?.tiers ??
    board?.serverSnapshot?.document.tiers ??
    [];

  const cardTitleFontSize = Math.round(19 * Math.min(textScaleMultiplier, 1.2));

  return (
    <>
      <Sheet
        visible={visible && board !== null}
        title={t('tierLists:publish.sheetTitle')}
        onClose={onClose}
        testID={testID ?? 'publish-preview-sheet'}
        footer={
          preview !== null ? (
            <Button
              label={
                publication !== null
                  ? t('tierLists:publish.publishChanges')
                  : t('tierLists:publish.actions.publish')
              }
              variant="primary"
              leftSlot={<Ionicons name="globe-outline" size={18} color={colors.onAccent} />}
              disabled={!acceptedTerms || !preview.canPublish || sharing.isPublishing}
              loading={sharing.isPublishing}
              fullWidth
              onPress={() => {
                void handlePublish();
              }}
              testID="publish-submit-button"
            />
          ) : undefined
        }
      >
        {board !== null ? (
          <View style={{ gap: 11 }}>
            <Text
              style={{
                color: colors.muted,
                fontSize: typography.body.fontSize - 1,
                lineHeight: typography.body.lineHeight - 1,
              }}
            >
              {t('tierLists:publish.ugcTermsBody')}
            </Text>

            <View
              style={[
                styles.boardCard,
                {
                  backgroundColor: colors.surfaceRaised,
                  borderColor: highContrast ? colors.border : colors.borderSubtle,
                  borderWidth: highContrast ? 2 : 1,
                },
              ]}
            >
              <View style={[styles.boardCovers, { backgroundColor: colors.surfaceOverlay }]}>
                {COVER_SLOTS.map((slotIndex) => {
                  const card = previewCoverCards[slotIndex];
                  const tierForSlot =
                    previewTiers[slotIndex % Math.max(previewTiers.length, 1)];
                  const swatch =
                    tierForSlot !== undefined
                      ? theme.tierColors[tierForSlot.colorKey]
                      : undefined;
                  return (
                    <View
                      key={`pub-cover-${slotIndex}`}
                      style={[
                        styles.coverSlot,
                        { backgroundColor: swatch?.background ?? colors.surfaceOverlay },
                      ]}
                    >
                      {card !== undefined &&
                      card.posterUrl !== null &&
                      card.posterUrl.length > 0 ? (
                        <Image
                          source={resolveCatalogImageSource(card.posterUrl)}
                          style={StyleSheet.absoluteFill}
                          contentFit="cover"
                          cachePolicy="none"
                          accessibilityLabel={card.title}
                        />
                      ) : card !== undefined ? (
                        <View
                          style={[
                            styles.coverFallback,
                            { backgroundColor: colors.surfaceOverlay },
                          ]}
                        >
                          <Ionicons name="film-outline" size={18} color={colors.muted} />
                        </View>
                      ) : null}
                    </View>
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
                  {boardTitle}
                </Text>
                <Ionicons name="open-outline" size={18} color={colors.muted} />
              </View>

              <View style={styles.metaRow}>
                <Text
                  style={{
                    color: colors.muted,
                    fontSize: typography.micro.fontSize,
                    lineHeight: typography.micro.lineHeight,
                  }}
                >
                  {t('tierLists:publish.publishableCount', {
                    tiers: tierCount,
                    items: publishableItemCount,
                  })}
                </Text>
                <Badge
                  label={
                    publication !== null
                      ? t('tierLists:hub.status.public')
                      : t('tierLists:hub.status.private')
                  }
                  tone={publication !== null ? 'softAccent' : 'neutral'}
                  iconName={publication !== null ? 'globe-outline' : 'lock-closed-outline'}
                />
              </View>
            </View>

            {!isAuthenticated ? (
              <ErrorBanner
                message={t('tierLists:publish.signInRequired')}
                tone="warning"
                {...(onRequireSignIn !== undefined
                  ? {
                      retryLabel: t('navigation:screens.signIn'),
                      onRetry: () => {
                        onClose();
                        onRequireSignIn();
                      },
                    }
                  : {})}
                testID="publish-sign-in-notice"
              />
            ) : !isOnline ? (
              <ErrorBanner
                message={t('tierLists:publish.offlineDisabled')}
                tone="warning"
                testID="publish-offline-notice"
              />
            ) : hasConflict ? (
              <ErrorBanner
                message={t('tierLists:errors.resolveConflictFirst')}
                tone="danger"
                testID="publish-conflict-notice"
              />
            ) : null}

            {sharing.isUncertain ? (
              <ErrorBanner
                message={t('errors:timeout')}
                tone="warning"
                retryLabel={t('common:actions.retry')}
                onRetry={() => {
                  void sharing.previewPublication(board.boardId);
                }}
                testID="publish-uncertain-banner"
              />
            ) : null}

            {resolvedError !== null ? (
              <ErrorBanner
                message={resolvedError}
                tone="danger"
                onDismiss={sharing.clearError}
                {...(isAuthenticated && isOnline && !hasConflict
                  ? {
                      onRetry: () => {
                        void sharing.previewPublication(board.boardId);
                      },
                    }
                  : {})}
                testID="publish-error-banner"
              />
            ) : null}

            {sharing.isPreviewing ? (
              <View style={{ gap: spacing.xs }}>
                <Skeleton width="100%" height={76} radius={radii.md} />
                <Skeleton width="100%" height={56} radius={radii.md} />
              </View>
            ) : null}

            {preview !== null ? (
              <View style={{ gap: 11 }}>
                {preview.excludedUnrankedCount > 0 ? (
                  <ErrorBanner
                    message={t('tierLists:publish.unrankedExcludedBanner', {
                      count: preview.excludedUnrankedCount,
                    })}
                    tone="info"
                    testID="publish-warning-unranked"
                  />
                ) : null}

                {hasManualWarning ? (
                  <ErrorBanner
                    message={t('tierLists:publish.warnings.manualExcluded', {
                      count: preview.excludedIneligibleCount,
                    })}
                    tone="warning"
                    testID="publish-warning-manual"
                  />
                ) : null}

                {hasPolicyWarning ? (
                  <ErrorBanner
                    message={t('tierLists:publish.warnings.policyExcluded', {
                      count: preview.excludedIneligibleCount,
                    })}
                    tone="warning"
                    testID="publish-warning-policy"
                  />
                ) : null}

                {preview.warnings.includes('noEligibleRankedItems') ? (
                  <ErrorBanner
                    message={t('tierLists:publicView.emptyCardsNotice')}
                    tone="warning"
                  />
                ) : null}

                <Checkbox
                  checked={acceptedTerms}
                  onToggle={() => setAcceptedTerms((prev) => !prev)}
                  label={t('tierLists:publish.termsCheckbox')}
                  testID="publish-ugc-terms-switch"
                />
              </View>
            ) : null}

            {publication !== null && publicUrl !== null ? (
              <View
                style={[
                  styles.shareCard,
                  {
                    backgroundColor: colors.surfaceRaised,
                    borderColor: colors.borderSubtle,
                    borderWidth: highContrast ? 2 : 1,
                    borderRadius: radii.md,
                    padding: spacing.md,
                    gap: spacing.xs,
                  },
                ]}
              >
                <Text
                  selectable
                  style={{
                    color: colors.muted,
                    fontSize: typography.caption.fontSize,
                    lineHeight: typography.caption.lineHeight,
                  }}
                  testID="publish-public-url"
                >
                  {publicUrl}
                </Text>

                {copiedFeedback ? (
                  <Text
                    style={{
                      color: colors.success,
                      fontSize: typography.caption.fontSize,
                      fontWeight: '600',
                    }}
                    testID="publish-copy-success"
                  >
                    {t('tierLists:publish.copySuccess')}
                  </Text>
                ) : null}

                <View style={[styles.shareActions, { gap: spacing.xs }]}>
                  <Button
                    label={
                      copiedFeedback
                        ? t('common:actions.copied')
                        : t('tierLists:publish.actions.copyLink')
                    }
                    variant="outline"
                    size="sm"
                    onPress={() => {
                      void handleCopyLink();
                    }}
                    style={styles.shareButton}
                    testID="publish-copy-link-button"
                  />
                  <Button
                    label={t('tierLists:publish.actions.shareLink')}
                    variant="secondary"
                    size="sm"
                    onPress={() => {
                      void handleShareLink();
                    }}
                    style={styles.shareButton}
                    testID="publish-share-link-button"
                  />
                </View>

                {onOpenPublicPreview !== undefined ? (
                  <Button
                    label={t('tierLists:publish.previewPublic')}
                    variant="outline"
                    size="sm"
                    fullWidth
                    onPress={() => {
                      onClose();
                      onOpenPublicPreview(boardKind, publication.shareId);
                    }}
                    testID="publish-open-public-button"
                  />
                ) : null}

                <Button
                  label={t('tierLists:publish.actions.unpublish')}
                  variant="danger"
                  size="sm"
                  disabled={!isOnline || !isAuthenticated || sharing.isUnpublishing}
                  loading={sharing.isUnpublishing}
                  fullWidth
                  onPress={() => setUnpublishDialogVisible(true)}
                  testID="publish-unpublish-button"
                />
              </View>
            ) : null}
          </View>
        ) : null}
      </Sheet>

      <Dialog
        visible={unpublishDialogVisible}
        title={t('tierLists:publish.unpublishConfirmTitle')}
        description={t('tierLists:publish.unpublishConfirmBody')}
        onClose={() => setUnpublishDialogVisible(false)}
        primaryAction={{
          label: t('tierLists:publish.actions.unpublish'),
          destructive: true,
          loading: sharing.isUnpublishing,
          onPress: () => {
            void handleConfirmUnpublish();
          },
        }}
        secondaryAction={{
          label: t('common:actions.cancel'),
          onPress: () => setUnpublishDialogVisible(false),
        }}
        testID="publish-unpublish-dialog"
      />
    </>
  );
}

const styles = StyleSheet.create({
  boardCard: {
    width: '100%',
    borderRadius: 15,
    padding: 10,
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
  shareCard: {
    width: '100%',
  },
  shareActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  shareButton: {
    flex: 1,
  },
});
