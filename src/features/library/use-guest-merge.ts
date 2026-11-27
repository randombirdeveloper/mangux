import { useCallback, useEffect, useRef, useState } from 'react';
import { createUuid } from '@/lib/storage';
import { createAppError, type AppError } from '@/types';
import {
  executeGuestMerge,
  previewGuestMerge,
  type ExecuteGuestMergeResult,
  type GuestMergeRemoteAdapter,
} from './guest-merge';
import { canonicalizeJson } from './rules';
import {
  GUEST_SCOPE_ID,
  isGuestScope,
  type GuestMergePreview,
  type GuestMergeResolutions,
} from './types';
import { notifyLibraryScopeChanged, useLibraryRepository } from './use-library';

export interface UseGuestMergeState {
  readonly preview: GuestMergePreview | null;
  readonly hasGuestRecords: boolean;
  readonly isLoading: boolean;
  readonly isCommitting: boolean;
  readonly error: AppError | null;
  readonly refreshPreview: () => Promise<void>;
  readonly commitMerge: (
    batchId: string,
    resolutions: GuestMergeResolutions,
  ) => Promise<ExecuteGuestMergeResult>;
  readonly skipMerge: () => ExecuteGuestMergeResult;
}

export interface GuestMergeAttemptRecord {
  readonly batchId: string;
  readonly signature: string;
  readonly failed: boolean;
}

export function computeGuestMergeResolutionSignature(resolutions: GuestMergeResolutions): string {
  return canonicalizeJson({
    conflictChoices: resolutions.conflictChoices,
    includeManualMediaIds: [...resolutions.includeManualMediaIds].sort(),
  });
}

export function resolveEffectiveMergeBatchId(
  previousAttempt: GuestMergeAttemptRecord | null,
  requestedBatchId: string,
  resolutions: GuestMergeResolutions,
  nextUuid: () => string = createUuid,
): { readonly batchId: string; readonly signature: string; readonly rotated: boolean } {
  const signature = computeGuestMergeResolutionSignature(resolutions);
  if (
    previousAttempt !== null &&
    previousAttempt.batchId === requestedBatchId &&
    previousAttempt.failed &&
    previousAttempt.signature !== signature
  ) {
    return {
      batchId: nextUuid(),
      signature,
      rotated: true,
    };
  }
  return {
    batchId: requestedBatchId,
    signature,
    rotated: false,
  };
}

export function useGuestMerge(
  accountScopeId: string | null,
  remoteAdapter: GuestMergeRemoteAdapter,
): UseGuestMergeState {
  const repository = useLibraryRepository();
  const [preview, setPreview] = useState<GuestMergePreview | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isCommitting, setIsCommitting] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  const lastAttemptRef = useRef<GuestMergeAttemptRecord | null>(null);

  const refreshPreview = useCallback(async () => {
    if (accountScopeId === null || isGuestScope(accountScopeId)) {
      setPreview(null);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      await repository.initialize();
      const [guestSnapshot, accountSnapshot] = await Promise.all([
        repository.getScopeSnapshot(GUEST_SCOPE_ID),
        repository.getScopeSnapshot(accountScopeId),
      ]);
      setPreview(previewGuestMerge(guestSnapshot, accountSnapshot));
    } catch {
      setError(
        createAppError({
          kind: 'storage',
          messageKey: 'errors.guestMergePreviewFailed',
          retryable: false,
        }),
      );
    } finally {
      setIsLoading(false);
    }
  }, [accountScopeId, repository]);

  useEffect(() => {
    void refreshPreview();
  }, [refreshPreview]);

  const commitMerge = useCallback(
    async (
      batchId: string,
      resolutions: GuestMergeResolutions,
    ): Promise<ExecuteGuestMergeResult> => {
      if (accountScopeId === null || isGuestScope(accountScopeId)) {
        return { status: 'skipped', guestPreserved: true };
      }
      setIsCommitting(true);
      setError(null);
      const { batchId: effectiveBatchId, signature: resolutionSignature } =
        resolveEffectiveMergeBatchId(lastAttemptRef.current, batchId, resolutions);
      try {
        const result = await executeGuestMerge(
          repository,
          accountScopeId,
          effectiveBatchId,
          resolutions,
          remoteAdapter,
        );
        lastAttemptRef.current = {
          batchId: effectiveBatchId,
          signature: resolutionSignature,
          failed: result.status === 'failed',
        };
        if (result.status === 'failed') {
          setError(result.error);
        } else if (result.status === 'committed') {
          notifyLibraryScopeChanged(GUEST_SCOPE_ID);
          notifyLibraryScopeChanged(accountScopeId);
          setPreview(null);
        }
        return result;
      } finally {
        setIsCommitting(false);
      }
    },
    [accountScopeId, remoteAdapter, repository],
  );

  const skipMerge = useCallback((): ExecuteGuestMergeResult => {
    return { status: 'skipped', guestPreserved: true };
  }, []);

  const hasGuestRecords =
    preview !== null &&
    (preview.newEntries.length > 0 ||
      preview.autoMergeableMatches.length > 0 ||
      preview.conflicts.length > 0 ||
      preview.manualEntries.length > 0);

  return {
    preview,
    hasGuestRecords,
    isLoading,
    isCommitting,
    error,
    refreshPreview,
    commitMerge,
    skipMerge,
  };
}
