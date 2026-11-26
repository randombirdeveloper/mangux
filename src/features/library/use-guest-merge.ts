import { useCallback, useEffect, useState } from 'react';
import { createAppError, type AppError } from '@/types';
import {
  executeGuestMerge,
  previewGuestMerge,
  type ExecuteGuestMergeResult,
  type GuestMergeRemoteAdapter,
} from './guest-merge';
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

export function useGuestMerge(
  accountScopeId: string | null,
  remoteAdapter: GuestMergeRemoteAdapter,
): UseGuestMergeState {
  const repository = useLibraryRepository();
  const [preview, setPreview] = useState<GuestMergePreview | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isCommitting, setIsCommitting] = useState(false);
  const [error, setError] = useState<AppError | null>(null);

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
      try {
        const result = await executeGuestMerge(
          repository,
          accountScopeId,
          batchId,
          resolutions,
          remoteAdapter,
        );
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
