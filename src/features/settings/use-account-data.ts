import type { QueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';

import {
  useAuthRepository,
  useAuthStore,
  type AuthRepository,
} from '@/features/auth';
import {
  notifyLibraryScopeChanged,
  useLibraryRepository,
  type LibraryRepository,
  type ScopeExportData,
} from '@/features/library';
import { useProfileRepository, type ProfileRepository } from '@/features/profile';
import { appQueryClient, clearScopedQueryCache } from '@/lib/query';
import { createAppError, type AppError } from '@/types';

export type AccountExportStatus = 'idle' | 'pending' | 'ready' | 'error';
export type AccountDeletionStatus = 'idle' | 'pending' | 'completed' | 'error';

export const ACCOUNT_DELETION_CONFIRMATION_WORD = 'DELETE';

export interface BuildAccountDataExportOptions {
  readonly scopeId: string;
  readonly libraryRepository: LibraryRepository;
}

export async function buildAccountDataExport(
  options: BuildAccountDataExportOptions,
): Promise<ScopeExportData> {
  await options.libraryRepository.initialize();
  const raw = await options.libraryRepository.exportScopeData(options.scopeId);

  return {
    exportedAt: raw.exportedAt,
    scopeId: raw.scopeId,
    entries: raw.entries.map((entry) => ({
      mediaId: entry.mediaId,
      mediaKind: entry.mediaKind,
      trackingFormat: entry.trackingFormat,
      title: entry.title,
      status: entry.status,
      score: entry.score,
      isFavorite: entry.isFavorite,
      privateNote: entry.privateNote,
      showInShowcase: entry.showInShowcase,
      runCount: entry.runCount,
      chapterProgress: entry.chapterProgress,
      isManual: entry.isManual,
      updatedAt: entry.updatedAt,
    })),
    unitProgress: raw.unitProgress.map((unit) => ({
      mediaId: unit.mediaId,
      unitId: unit.unitId,
      runId: unit.runId,
      unitType: unit.unitType,
      runtimeMinutes: unit.runtimeMinutes,
      runtimeIsEstimate: unit.runtimeIsEstimate,
      completedAt: unit.completedAt,
      undoneAt: unit.undoneAt,
    })),
    manualMedia: raw.manualMedia.map((manual) => ({
      id: manual.id,
      kind: manual.kind,
      title: manual.title,
      totalUnits: manual.totalUnits,
      runtimeMinutes: manual.runtimeMinutes,
      lastChapterLabel: manual.lastChapterLabel,
      releaseStatus: manual.releaseStatus,
    })),
  };
}

export interface AccountDeletionConfirmation {
  readonly confirmed: boolean;
  readonly confirmationText: string;
}

export function isAccountDeletionConfirmed(input: AccountDeletionConfirmation): boolean {
  return (
    input.confirmed &&
    input.confirmationText.trim().toUpperCase() === ACCOUNT_DELETION_CONFIRMATION_WORD
  );
}

export interface ExecuteAccountDeletionOptions {
  readonly confirmation: AccountDeletionConfirmation;
  readonly userId: string | null;
  readonly activeScopeId: string;
  readonly authRepository: AuthRepository;
  readonly libraryRepository: LibraryRepository;
  readonly profileRepository: ProfileRepository;
  readonly queryClient?: QueryClient;
}

export type ExecuteAccountDeletionResult =
  | {
      readonly ok: true;
      readonly purgedScopeId: string;
      readonly publicProfileClosed: boolean;
    }
  | {
      readonly ok: false;
      readonly error: AppError;
    };

export async function executeAccountDeletion(
  options: ExecuteAccountDeletionOptions,
): Promise<ExecuteAccountDeletionResult> {
  if (!isAccountDeletionConfirmed(options.confirmation)) {
    return {
      ok: false,
      error: createAppError({
        kind: 'validation',
        messageKey: 'errors:validation',
        field: 'confirmation',
        retryable: false,
      }),
    };
  }

  try {
    let publicProfileClosed = false;
    if (options.userId !== null) {
      await options.profileRepository.closePublicProfile(options.userId);
      publicProfileClosed = true;
    }

    await options.libraryRepository.initialize();
    await options.libraryRepository.purgeScopeData(options.activeScopeId);
    notifyLibraryScopeChanged(options.activeScopeId);

    await clearScopedQueryCache(options.queryClient ?? appQueryClient);

    if (options.userId !== null) {
      await options.authRepository.signOut();
      await options.authRepository.clearAuthStorage();
      useAuthStore.getState().setGuest({ rememberMe: false });
    }

    return {
      ok: true,
      purgedScopeId: options.activeScopeId,
      publicProfileClosed,
    };
  } catch {
    return {
      ok: false,
      error: createAppError({
        kind: 'storage',
        messageKey: 'errors:storage',
        retryable: false,
      }),
    };
  }
}

export interface UseAccountDataResult {
  readonly exportStatus: AccountExportStatus;
  readonly exportData: ScopeExportData | null;
  readonly exportError: AppError | null;
  readonly deletionStatus: AccountDeletionStatus;
  readonly deletionError: AppError | null;
  readonly startExport: () => Promise<ScopeExportData | null>;
  readonly deleteAccount: (
    confirmation: AccountDeletionConfirmation,
  ) => Promise<ExecuteAccountDeletionResult>;
  readonly resetExportState: () => void;
}

export function useAccountData(): UseAccountDataResult {
  const authRepository = useAuthRepository();
  const libraryRepository = useLibraryRepository();
  const profileRepository = useProfileRepository();

  const userId = useAuthStore((state) => state.userId);
  const activeScopeId = useAuthStore((state) => state.activeScopeId);

  const [exportStatus, setExportStatus] = useState<AccountExportStatus>('idle');
  const [exportData, setExportData] = useState<ScopeExportData | null>(null);
  const [exportError, setExportError] = useState<AppError | null>(null);

  const [deletionStatus, setDeletionStatus] = useState<AccountDeletionStatus>('idle');
  const [deletionError, setDeletionError] = useState<AppError | null>(null);

  const startExport = useCallback(async (): Promise<ScopeExportData | null> => {
    setExportStatus('pending');
    setExportError(null);
    setExportData(null);

    try {
      const data = await buildAccountDataExport({
        scopeId: activeScopeId,
        libraryRepository,
      });
      setExportData(data);
      setExportStatus('ready');
      return data;
    } catch {
      const storageError = createAppError({
        kind: 'storage',
        messageKey: 'errors:storage',
        retryable: false,
      });
      setExportError(storageError);
      setExportStatus('error');
      return null;
    }
  }, [activeScopeId, libraryRepository]);

  const deleteAccount = useCallback(
    async (
      confirmation: AccountDeletionConfirmation,
    ): Promise<ExecuteAccountDeletionResult> => {
      setDeletionStatus('pending');
      setDeletionError(null);

      const result = await executeAccountDeletion({
        confirmation,
        userId,
        activeScopeId,
        authRepository,
        libraryRepository,
        profileRepository,
      });

      if (!result.ok) {
        setDeletionError(result.error);
        setDeletionStatus('error');
        return result;
      }

      setDeletionStatus('completed');
      return result;
    },
    [activeScopeId, authRepository, libraryRepository, profileRepository, userId],
  );

  const resetExportState = useCallback(() => {
    setExportStatus('idle');
    setExportData(null);
    setExportError(null);
  }, []);

  return {
    exportStatus,
    exportData,
    exportError,
    deletionStatus,
    deletionError,
    startExport,
    deleteAccount,
    resetExportState,
  };
}
