import Ionicons from '@expo/vector-icons/Ionicons';
import { useMemo, useState, type ReactElement } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Badge, Button, ErrorBanner, Sheet, Switch } from '@/components/ui';
import {
  canonicalizeJson,
  createDefaultGuestMergeRemoteAdapter,
  useGuestMerge,
  useLibraryRepository,
  type ExecuteGuestMergeResult,
  type GuestConflictChoice,
  type GuestMergeCommitPayload,
  type GuestMergeRemoteAdapter,
} from '@/features/library';
import { useTierGuestImport } from '@/features/tier-lists/core';
import { formatLocalizedNumber } from '@/i18n';
import { appConfig, type AppConfig } from '@/lib/config';
import { createUuid } from '@/lib/storage';
import { useTheme } from '@/theme';
import { createAppError, type UiLanguage } from '@/types';

function resolveUiLocale(language: string): UiLanguage {
  return language.startsWith('tr') ? 'tr' : 'en';
}

const DEFAULT_LOCAL_GUEST_MERGE_ADAPTER: GuestMergeRemoteAdapter = {
  async commitBatch(payload: GuestMergeCommitPayload) {
    return {
      status: 'committed',
      batchId: payload.batchId,
      alreadyApplied: false,
      committedEntries: payload.entries,
      committedUnits: payload.unitProgress,
      committedManualMedia: payload.manualMedia,
    };
  },
};

const FAILING_GUEST_MERGE_ADAPTER: GuestMergeRemoteAdapter = {
  async commitBatch() {
    return {
      status: 'failed',
      error: createAppError({
        kind: 'network',
        messageKey: 'errors:network',
        retryable: true,
      }),
    };
  },
};

export function resolveGuestMergeAdapter(
  explicitAdapter?: GuestMergeRemoteAdapter,
  config: Pick<AppConfig, 'catalogMode' | 'appEnv'> = appConfig,
): GuestMergeRemoteAdapter {
  if (explicitAdapter !== undefined) {
    return explicitAdapter;
  }

  const defaultAdapter = createDefaultGuestMergeRemoteAdapter();
  if (defaultAdapter !== null) {
    return defaultAdapter;
  }

  if (config.catalogMode === 'prototype' && config.appEnv === 'development') {
    return DEFAULT_LOCAL_GUEST_MERGE_ADAPTER;
  }

  return FAILING_GUEST_MERGE_ADAPTER;
}

export interface GuestMergeModalProps {
  readonly visible: boolean;
  readonly accountScopeId: string | null;
  readonly accountLabel: string;
  readonly remoteAdapter?: GuestMergeRemoteAdapter;
  readonly onCompleted: (result: ExecuteGuestMergeResult) => void;
  readonly onSkipped: () => void;
  readonly onClose: () => void;
}

export function GuestMergeModal({
  visible,
  accountScopeId,
  accountLabel,
  remoteAdapter,
  onCompleted,
  onSkipped,
  onClose,
}: GuestMergeModalProps): ReactElement {
  const { t, i18n } = useTranslation(['auth', 'common', 'errors', 'tierLists']);
  const { colors, radii, spacing, typography, highContrast } = useTheme();
  const locale = resolveUiLocale(i18n.language);
  const resolvedAdapter = resolveGuestMergeAdapter(remoteAdapter);
  void useLibraryRepository;

  const { preview, isLoading, isCommitting, error, commitMerge, skipMerge } = useGuestMerge(
    visible ? accountScopeId : null,
    resolvedAdapter,
  );
  const tierImport = useTierGuestImport(visible ? accountScopeId : null);

  const [conflictChoices, setConflictChoices] = useState<Record<string, GuestConflictChoice>>({});
  const [excludedManualIds, setExcludedManualIds] = useState<Record<string, boolean>>({});
  const [failedResolutionEpoch, setFailedResolutionEpoch] = useState(0);

  const resolutionSignature = useMemo(
    () =>
      canonicalizeJson({
        conflictChoices,
        excludedManualIds,
      }),
    [conflictChoices, excludedManualIds],
  );

  const batchId = useMemo(() => {
    void accountScopeId;
    void visible;
    void resolutionSignature;
    void failedResolutionEpoch;
    return createUuid();
  }, [accountScopeId, visible, resolutionSignature, failedResolutionEpoch]);

  const handleSelectConflictChoice = (mediaId: string, choice: GuestConflictChoice): void => {
    setConflictChoices((prev) => ({
      ...prev,
      [mediaId]: choice,
    }));
  };

  const handleToggleManual = (mediaId: string, include: boolean): void => {
    setExcludedManualIds((prev) => ({
      ...prev,
      [mediaId]: !include,
    }));
  };

  const handleSkip = (): void => {
    skipMerge();
    tierImport.skipImport();
    onSkipped();
    onClose();
  };

  const handleConfirm = async (): Promise<void> => {
    const hasLibraryEntries =
      preview !== null &&
      (preview.newEntries.length > 0 ||
        preview.autoMergeableMatches.length > 0 ||
        preview.conflicts.length > 0 ||
        preview.manualEntries.length > 0);

    if (!hasLibraryEntries && !tierImport.hasGuestBoards) {
      handleSkip();
      return;
    }

    let mergeResult: ExecuteGuestMergeResult = {
      status: 'committed',
      batchId,
      alreadyApplied: false,
      mergedEntryCount: 0,
      guestCleared: true,
    };

    if (hasLibraryEntries && preview !== null) {
      const resolvedConflicts: Record<string, GuestConflictChoice> = {};
      for (const conflict of preview.conflicts) {
        resolvedConflicts[conflict.mediaId] = conflictChoices[conflict.mediaId] ?? 'keepAccount';
      }

      const includeManualMediaIds = preview.manualEntries
        .filter((entry) => excludedManualIds[entry.mediaId] !== true)
        .map((entry) => entry.mediaId);

      mergeResult = await commitMerge(batchId, {
        conflictChoices: resolvedConflicts,
        includeManualMediaIds,
      });

      if (mergeResult.status !== 'committed') {
        if (mergeResult.status === 'failed' && mergeResult.error.kind === 'conflict') {
          setFailedResolutionEpoch((prev) => prev + 1);
        }
        return;
      }
    }

    if (tierImport.hasGuestBoards) {
      const tierResult = await tierImport.commitImport();
      if (tierResult.status === 'failed') {
        return;
      }
    }

    onCompleted(mergeResult);
    onClose();
  };

  const activeError = error ?? tierImport.error;
  const combinedLoading = isLoading || tierImport.isLoading;
  const combinedCommitting = isCommitting || tierImport.isImporting;

  const errorMessage =
    activeError !== null
      ? activeError.kind === 'network'
        ? t('errors:network')
        : activeError.kind === 'storage'
          ? t('errors:storage')
          : t('errors:unknown')
      : null;

  const newEntriesCount = preview?.newEntries.length ?? 0;
  const matchedEntriesCount = preview?.autoMergeableMatches.length ?? 0;
  const tierBoardsCount = tierImport.preview?.candidates.length ?? 0;

  return (
    <Sheet
      visible={visible}
      title={t('auth:guestMerge.title')}
      onClose={handleSkip}
      testID="guest-merge-modal"
      footer={
        <View style={styles.footerSplit}>
          <Button
            label={t('auth:guestMerge.skipCta')}
            onPress={handleSkip}
            variant="secondary"
            disabled={combinedCommitting}
            style={styles.footerButton}
            testID="guest-merge-skip"
          />
          <Button
            label={
              combinedCommitting
                ? t('auth:guestMerge.committing')
                : t('auth:guestMerge.confirmCta')
            }
            onPress={() => {
              void handleConfirm();
            }}
            variant="primary"
            leftSlot={<Ionicons name="sync" size={18} color={colors.onAccent} />}
            loading={combinedCommitting}
            disabled={combinedLoading || combinedCommitting}
            style={styles.footerButton}
            testID="guest-merge-confirm"
          />
        </View>
      }
    >
      <Text
        style={{
          color: colors.muted,
          fontSize: typography.caption.fontSize,
          lineHeight: typography.caption.lineHeight,
        }}
      >
        {t('auth:guestMerge.subtitle', { account: accountLabel })}
      </Text>

      {errorMessage !== null ? <ErrorBanner message={errorMessage} tone="danger" /> : null}

      {combinedLoading ? (
        <Text
          style={{
            color: colors.muted,
            fontSize: typography.caption.fontSize,
            lineHeight: typography.caption.lineHeight,
          }}
        >
          {t('common:states.loading')}
        </Text>
      ) : (
        <View
          style={[
            styles.settingsPanel,
            {
              backgroundColor: colors.surfaceRaised,
              borderColor: highContrast ? colors.border : colors.borderSubtle,
              borderWidth: highContrast ? 2 : 1,
            },
          ]}
        >
          <View style={styles.panelRow}>
            <Ionicons name="add-circle-outline" size={18} color={colors.accentText} />
            <Text
              style={{
                flex: 1,
                color: colors.text,
                fontSize: typography.caption.fontSize,
                lineHeight: typography.caption.lineHeight,
              }}
            >
              {t('auth:guestMerge.newRecordsRow')}
            </Text>
            <Text
              style={{
                color: colors.text,
                fontSize: typography.caption.fontSize,
                fontWeight: '700',
                fontVariant: ['tabular-nums'],
              }}
            >
              {formatLocalizedNumber(newEntriesCount, locale)}
            </Text>
          </View>

          <View style={[styles.divider, { backgroundColor: colors.borderSubtle }]} />

          <View style={styles.panelRow}>
            <Ionicons name="git-merge-outline" size={18} color={colors.accentText} />
            <Text
              style={{
                flex: 1,
                color: colors.text,
                fontSize: typography.caption.fontSize,
                lineHeight: typography.caption.lineHeight,
              }}
            >
              {t('auth:guestMerge.matchedRow')}
            </Text>
            <Text
              style={{
                color: colors.text,
                fontSize: typography.caption.fontSize,
                fontWeight: '700',
                fontVariant: ['tabular-nums'],
              }}
            >
              {formatLocalizedNumber(matchedEntriesCount, locale)}
            </Text>
          </View>

          <View style={[styles.divider, { backgroundColor: colors.borderSubtle }]} />

          <View style={styles.panelRow}>
            <Ionicons name="bar-chart-outline" size={18} color={colors.accentText} />
            <Text
              style={{
                flex: 1,
                color: colors.text,
                fontSize: typography.caption.fontSize,
                lineHeight: typography.caption.lineHeight,
              }}
            >
              {t('auth:guestMerge.tierListsRow')}
            </Text>
            <Text
              style={{
                color: colors.text,
                fontSize: typography.caption.fontSize,
                fontWeight: '700',
                fontVariant: ['tabular-nums'],
              }}
            >
              {formatLocalizedNumber(tierBoardsCount, locale)}
            </Text>
          </View>
        </View>
      )}

      <ErrorBanner
        message={t('auth:guestMerge.skipBanner')}
        tone="info"
        iconName="information-circle-outline"
      />

      {tierImport.hasGuestBoards && tierImport.preview !== null ? (
        <View
          style={[
            styles.summaryBox,
            {
              backgroundColor: colors.surfaceRaised,
              borderColor: highContrast ? colors.border : colors.borderSubtle,
              borderWidth: highContrast ? 2 : 1,
              borderRadius: 15,
              padding: 13,
              gap: spacing.xs,
            },
          ]}
          testID="guest-merge-tier-summary"
        >
          <Text
            style={{
              color: colors.text,
              fontSize: typography.caption.fontSize + 1,
              fontWeight: '700',
            }}
          >
            {t('tierLists:integration.guestMergeSummary', {
              count: tierImport.preview.candidates.length,
            })}
          </Text>
          {tierImport.preview.candidates.map((candidate) => (
            <View key={candidate.boardId} style={[styles.conflictHeader, { gap: spacing.xs }]}>
              <Text
                style={{
                  color: colors.text,
                  fontSize: typography.caption.fontSize,
                  flex: 1,
                }}
                numberOfLines={1}
              >
                {candidate.title}
              </Text>
              {!candidate.eligibleForImport || candidate.missingManualMediaIds.length > 0 ? (
                <Badge label={t('common:badges.manual')} tone="warning" />
              ) : null}
            </View>
          ))}
        </View>
      ) : null}

      {preview !== null && (preview.conflicts.length > 0 || preview.manualEntries.length > 0) ? (
        <View style={{ gap: 10 }}>
          {preview.conflicts.length > 0 ? (
            <Text
              style={{
                color: colors.warning,
                fontSize: typography.caption.fontSize,
                fontWeight: '700',
              }}
            >
              {t('auth:guestMerge.conflicts', { count: preview.conflicts.length })}
            </Text>
          ) : null}

          {preview.conflicts.map((conflict) => {
            const selected = conflictChoices[conflict.mediaId] ?? 'keepAccount';
            return (
              <View
                key={conflict.mediaId}
                style={[
                  styles.conflictCard,
                  {
                    backgroundColor: colors.surfaceRaised,
                    borderColor: colors.warning,
                    borderWidth: highContrast ? 2 : 1,
                    borderRadius: radii.md,
                    padding: spacing.md,
                    gap: spacing.sm,
                  },
                ]}
              >
                <View style={[styles.conflictHeader, { gap: spacing.xs }]}>
                  <Text
                    style={{
                      color: colors.text,
                      fontSize: typography.bodyStrong.fontSize,
                      lineHeight: typography.bodyStrong.lineHeight,
                      fontWeight: typography.bodyStrong.fontWeight,
                      flex: 1,
                    }}
                  >
                    {conflict.guestEntry.snapshotTitle}
                  </Text>
                  <Badge label={t('common:states.conflict')} tone="warning" />
                </View>

                <View style={[styles.choiceRow, { gap: spacing.xs }]}>
                  <Button
                    label={t('auth:guestMerge.keepGuestChoice')}
                    onPress={() => handleSelectConflictChoice(conflict.mediaId, 'keepGuest')}
                    variant={selected === 'keepGuest' ? 'primary' : 'outline'}
                    size="sm"
                    style={styles.choiceButton}
                  />
                  <Button
                    label={t('auth:guestMerge.keepAccountChoice')}
                    onPress={() => handleSelectConflictChoice(conflict.mediaId, 'keepAccount')}
                    variant={selected === 'keepAccount' ? 'primary' : 'outline'}
                    size="sm"
                    style={styles.choiceButton}
                  />
                </View>
              </View>
            );
          })}

          {preview.manualEntries.map((manualEntry) => {
            const included = excludedManualIds[manualEntry.mediaId] !== true;
            return (
              <View
                key={manualEntry.mediaId}
                style={[
                  styles.manualCard,
                  {
                    backgroundColor: colors.surfaceRaised,
                    borderColor: highContrast ? colors.border : colors.borderSubtle,
                    borderWidth: highContrast ? 2 : 1,
                    borderRadius: radii.md,
                    padding: spacing.sm,
                  },
                ]}
              >
                <Switch
                  label={manualEntry.snapshotTitle}
                  description={t('common:badges.manual')}
                  value={included}
                  onValueChange={(next) => handleToggleManual(manualEntry.mediaId, next)}
                />
              </View>
            );
          })}
        </View>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  footerSplit: {
    flexDirection: 'row',
    gap: 8,
  },
  footerButton: {
    flex: 1,
  },
  settingsPanel: {
    borderRadius: 15,
    paddingHorizontal: 13,
  },
  panelRow: {
    minHeight: 45,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
  },
  divider: {
    height: 1,
  },
  summaryBox: {
    width: '100%',
  },
  conflictCard: {
    width: '100%',
  },
  conflictHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  choiceRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  choiceButton: {
    flex: 1,
  },
  manualCard: {
    width: '100%',
  },
});
