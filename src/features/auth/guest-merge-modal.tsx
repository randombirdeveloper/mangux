import { useMemo, useState, type ReactElement } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Badge, Button, ErrorBanner, Sheet, Switch } from '@/components/ui';
import {
  createDefaultGuestMergeRemoteAdapter,
  useGuestMerge,
  type ExecuteGuestMergeResult,
  type GuestConflictChoice,
  type GuestMergeCommitPayload,
  type GuestMergeRemoteAdapter,
} from '@/features/library';
import { appConfig, type AppConfig } from '@/lib/config';
import { createUuid } from '@/lib/storage';
import { useTheme } from '@/theme';
import { createAppError } from '@/types';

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
  const { t } = useTranslation(['auth', 'common', 'errors']);
  const { colors, radii, spacing, typography, highContrast } = useTheme();
  const resolvedAdapter = resolveGuestMergeAdapter(remoteAdapter);

  const { preview, isLoading, isCommitting, error, commitMerge, skipMerge } = useGuestMerge(
    visible ? accountScopeId : null,
    resolvedAdapter,
  );

  const [conflictChoices, setConflictChoices] = useState<Record<string, GuestConflictChoice>>({});
  const [excludedManualIds, setExcludedManualIds] = useState<Record<string, boolean>>({});

  const batchId = useMemo(() => {
    void accountScopeId;
    void visible;
    return createUuid();
  }, [accountScopeId, visible]);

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
    onSkipped();
    onClose();
  };

  const handleConfirm = async (): Promise<void> => {
    if (preview === null) {
      handleSkip();
      return;
    }

    const resolvedConflicts: Record<string, GuestConflictChoice> = {};
    for (const conflict of preview.conflicts) {
      resolvedConflicts[conflict.mediaId] = conflictChoices[conflict.mediaId] ?? 'keepAccount';
    }

    const includeManualMediaIds = preview.manualEntries
      .filter((entry) => excludedManualIds[entry.mediaId] !== true)
      .map((entry) => entry.mediaId);

    const result = await commitMerge(batchId, {
      conflictChoices: resolvedConflicts,
      includeManualMediaIds,
    });

    if (result.status === 'committed') {
      onCompleted(result);
      onClose();
    }
  };

  const errorMessage =
    error !== null
      ? error.kind === 'network'
        ? t('errors:network')
        : error.kind === 'storage'
          ? t('errors:storage')
          : t('errors:unknown')
      : null;

  return (
    <Sheet
      visible={visible}
      title={t('auth:guestMerge.title')}
      onClose={handleSkip}
      testID="guest-merge-modal"
      footer={
        <View style={[styles.footerActions, { gap: spacing.xs }]}>
          <Button
            label={
              isCommitting ? t('auth:guestMerge.committing') : t('auth:guestMerge.confirmMerge')
            }
            onPress={() => {
              void handleConfirm();
            }}
            loading={isCommitting}
            disabled={isLoading || isCommitting}
            fullWidth
            testID="guest-merge-confirm"
          />
          <Button
            label={t('auth:guestMerge.skipMerge')}
            onPress={handleSkip}
            variant="outline"
            disabled={isCommitting}
            fullWidth
            testID="guest-merge-skip"
          />
          <Text
            style={{
              color: colors.muted,
              fontSize: typography.caption.fontSize,
              lineHeight: typography.caption.lineHeight,
              textAlign: 'center',
            }}
          >
            {t('auth:guestMerge.skipHint')}
          </Text>
        </View>
      }
    >
      <Text
        style={{
          color: colors.muted,
          fontSize: typography.body.fontSize,
          lineHeight: typography.body.lineHeight,
        }}
      >
        {t('auth:guestMerge.subtitle', { account: accountLabel })}
      </Text>

      {errorMessage !== null ? <ErrorBanner message={errorMessage} tone="danger" /> : null}

      {isLoading ? (
        <Text
          style={{
            color: colors.muted,
            fontSize: typography.body.fontSize,
            lineHeight: typography.body.lineHeight,
          }}
        >
          {t('common:states.loading')}
        </Text>
      ) : null}

      {preview !== null ? (
        <View style={{ gap: spacing.md }}>
          <View
            style={[
              styles.summaryBox,
              {
                backgroundColor: colors.surfaceRaised,
                borderColor: colors.border,
                borderWidth: highContrast ? 2 : 1,
                borderRadius: radii.md,
                padding: spacing.md,
                gap: spacing.xs,
              },
            ]}
          >
            {preview.newEntries.length > 0 ? (
              <Text
                style={{
                  color: colors.text,
                  fontSize: typography.bodyStrong.fontSize,
                  lineHeight: typography.bodyStrong.lineHeight,
                  fontWeight: typography.bodyStrong.fontWeight,
                }}
              >
                {t('auth:guestMerge.newEntries', { count: preview.newEntries.length })}
              </Text>
            ) : null}
            {preview.autoMergeableMatches.length > 0 ? (
              <Text
                style={{
                  color: colors.text,
                  fontSize: typography.body.fontSize,
                  lineHeight: typography.body.lineHeight,
                }}
              >
                {t('auth:guestMerge.matchedEntries', {
                  count: preview.autoMergeableMatches.length,
                })}
              </Text>
            ) : null}
            {preview.conflicts.length > 0 ? (
              <Text
                style={{
                  color: colors.warning,
                  fontSize: typography.bodyStrong.fontSize,
                  lineHeight: typography.bodyStrong.lineHeight,
                  fontWeight: typography.bodyStrong.fontWeight,
                }}
              >
                {t('auth:guestMerge.conflicts', { count: preview.conflicts.length })}
              </Text>
            ) : null}
          </View>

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
                    borderColor: colors.border,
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
  footerActions: {
    width: '100%',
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
