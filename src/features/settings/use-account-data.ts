import type { QueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';

import {
  useAuthRepository,
  useAuthStore,
  type AuthRepository,
} from '@/features/auth';
import {
  isGuestScope,
  notifyLibraryScopeChanged,
  useLibraryRepository,
  type LibraryRepository,
  type ScopeExportData,
} from '@/features/library';
import {
  useProfileRepository,
  type OwnerProfileRecord,
  type ProfileRepository,
} from '@/features/profile';
import { calculateUserStats, type UserStatsSummary } from '@/features/stats';
import {
  useTierListsRepository,
  type TierListsRepository,
  type TierScopeExportData,
} from '@/features/tier-lists/core';
import { useLanguagePreferences } from '@/i18n';
import { appQueryClient, clearScopedQueryCache } from '@/lib/query';
import { useThemePreferences } from '@/theme';
import { createAppError, type AppError } from '@/types';

import {
  AccountDataRemoteError,
  createDefaultAccountDataRemoteAdapter,
  type AccountDataRemoteAdapter,
  type AccountDeletionRequestResult,
  type AccountDeletionStatusResult,
} from './account-data-remote';
import {
  deliverExportJson,
  type ExportDeliveryPorts,
  type ExportDeliveryResult,
} from './export-delivery';

export type AccountExportStatus = 'idle' | 'pending' | 'ready' | 'error';
export type AccountDeletionStatus = 'idle' | 'pending' | 'completed' | 'error';

export const ACCOUNT_DELETION_CONFIRMATION_WORD = 'DELETE';

export interface AccountExportPreferencesSnapshot {
  readonly uiLanguage: string;
  readonly contentLanguage: string;
  readonly discoveryRegion: string;
  readonly themeMode: string;
  readonly darkSurface: string;
  readonly lightSurface: string;
  readonly accentColor: string;
  readonly highContrast: boolean;
  readonly reduceMotion: string;
  readonly largeTextScale: string;
}

export interface AccountDataExportSections {
  readonly profile: OwnerProfileRecord | null;
  readonly preferences: AccountExportPreferencesSnapshot | null;
  readonly entries: ScopeExportData['entries'];
  readonly unitProgress: ScopeExportData['unitProgress'];
  readonly manualMedia: ScopeExportData['manualMedia'];
  readonly stats: UserStatsSummary;
  readonly tierBoards?: TierScopeExportData['boards'];
}

export interface AccountDataExportEnvelope {
  readonly schemaVersion: 1;
  readonly exportedAt: string;
  readonly scopeType: 'guest' | 'account';
  readonly snapshotSource: 'localSqlite' | 'serverExport';
  readonly hasUnsyncedLocalChanges: boolean;
  readonly pendingOutboxCount: number;
  readonly sections: AccountDataExportSections;
  readonly scopeId: string;
  readonly entries: ScopeExportData['entries'];
  readonly unitProgress: ScopeExportData['unitProgress'];
  readonly manualMedia: ScopeExportData['manualMedia'];
}

function createVersionedExportEnvelope(input: {
  readonly scopeId: string;
  readonly exportedAt: string;
  readonly snapshotSource: 'localSqlite' | 'serverExport';
  readonly hasUnsyncedLocalChanges: boolean;
  readonly pendingOutboxCount: number;
  readonly sections: AccountDataExportSections;
}): AccountDataExportEnvelope {
  const envelope: AccountDataExportEnvelope = {
    schemaVersion: 1,
    exportedAt: input.exportedAt,
    scopeType: isGuestScope(input.scopeId) ? 'guest' : 'account',
    snapshotSource: input.snapshotSource,
    hasUnsyncedLocalChanges: input.hasUnsyncedLocalChanges,
    pendingOutboxCount: input.pendingOutboxCount,
    sections: input.sections,
    scopeId: input.scopeId,
    entries: input.sections.entries,
    unitProgress: input.sections.unitProgress,
    manualMedia: input.sections.manualMedia,
  };

  Object.defineProperties(envelope, {
    scopeId: {
      enumerable: false,
      configurable: true,
      get: () => input.scopeId,
    },
    entries: {
      enumerable: false,
      configurable: true,
      get: () => envelope.sections.entries,
    },
    unitProgress: {
      enumerable: false,
      configurable: true,
      get: () => envelope.sections.unitProgress,
    },
    manualMedia: {
      enumerable: false,
      configurable: true,
      get: () => envelope.sections.manualMedia,
    },
  });

  return envelope;
}

export interface BuildAccountDataExportOptions {
  readonly scopeId: string;
  readonly libraryRepository: LibraryRepository;
  readonly tierListsRepository?: TierListsRepository | null | undefined;
  readonly userId?: string | null | undefined;
  readonly remoteAdapter?: AccountDataRemoteAdapter | null | undefined;
  readonly profileRepository?: ProfileRepository | null | undefined;
  readonly preferences?: AccountExportPreferencesSnapshot | null | undefined;
}

export async function buildAccountDataExport(
  options: BuildAccountDataExportOptions,
): Promise<AccountDataExportEnvelope> {
  let snapshotSource: 'localSqlite' | 'serverExport' = 'localSqlite';

  if (
    options.userId !== undefined &&
    options.userId !== null &&
    options.remoteAdapter !== undefined &&
    options.remoteAdapter !== null
  ) {
    const exportRequest = await options.remoteAdapter.requestExport();
    if (
      exportRequest.status === 'completed' &&
      options.remoteAdapter.downloadAccountExport !== undefined
    ) {
      const downloaded = await options.remoteAdapter.downloadAccountExport(exportRequest.requestId);
      if (downloaded.status === 'ready') {
        snapshotSource = 'serverExport';
      }
    }
  }

  await options.libraryRepository.initialize();
  const [raw, fullEntries, fullUnits, outboxSummary] = await Promise.all([
    options.libraryRepository.exportScopeData(options.scopeId),
    options.libraryRepository.listEntries(options.scopeId),
    options.libraryRepository.listUnitProgress(options.scopeId),
    options.libraryRepository.getOutboxSummary(options.scopeId),
  ]);

  let tierBoards: TierScopeExportData['boards'] | undefined;
  if (options.tierListsRepository !== undefined && options.tierListsRepository !== null) {
    await options.tierListsRepository.initialize();
    const tierExport = await options.tierListsRepository.exportScopeData(options.scopeId);
    tierBoards = tierExport.boards;
  }

  let profile: OwnerProfileRecord | null = null;
  if (
    options.userId !== undefined &&
    options.userId !== null &&
    options.profileRepository !== undefined &&
    options.profileRepository !== null
  ) {
    try {
      profile = await options.profileRepository.getOwnerProfile(options.userId);
    } catch {
      profile = null;
    }
  }

  const stats = calculateUserStats(fullEntries, fullUnits);
  const pendingOutboxCount = outboxSummary.pendingCount;
  const hasUnsyncedLocalChanges =
    outboxSummary.pendingCount > 0 ||
    outboxSummary.failedCount > 0 ||
    outboxSummary.conflictCount > 0;

  return createVersionedExportEnvelope({
    scopeId: raw.scopeId,
    exportedAt: raw.exportedAt,
    snapshotSource,
    hasUnsyncedLocalChanges,
    pendingOutboxCount,
    sections: {
      profile,
      preferences: options.preferences ?? null,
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
      stats,
      ...(tierBoards !== undefined ? { tierBoards } : {}),
    },
  });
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
  readonly tierListsRepository?: TierListsRepository | null | undefined;
  readonly queryClient?: QueryClient | undefined;
  readonly remoteAdapter?: AccountDataRemoteAdapter | null | undefined;
}

export type ExecuteAccountDeletionResult =
  | {
      readonly ok: true;
      readonly purgedScopeId: string;
      readonly publicProfileClosed: boolean;
      readonly statusToken?: string | null | undefined;
      readonly statusExpiresAt?: string | null | undefined;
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
    let statusToken: string | null | undefined;
    let statusExpiresAt: string | null | undefined;

    if (options.userId !== null) {
      if (options.remoteAdapter !== undefined && options.remoteAdapter !== null) {
        let remoteResult: AccountDeletionRequestResult;
        try {
          remoteResult = await options.remoteAdapter.requestDeletion(
            options.confirmation.confirmationText.trim().toUpperCase(),
          );
        } catch (error) {
          return {
            ok: false,
            error:
              error instanceof AccountDataRemoteError
                ? error.appError
                : createAppError({
                    kind: 'network',
                    messageKey: 'errors:network',
                    retryable: true,
                  }),
          };
        }
        if (!remoteResult.profileClosed) {
          return {
            ok: false,
            error: createAppError({
              kind: 'network',
              messageKey: 'errors:network',
              retryable: true,
            }),
          };
        }
        statusToken = remoteResult.statusToken;
        statusExpiresAt = remoteResult.statusExpiresAt;
      }
      await options.profileRepository.closePublicProfile(options.userId);
      publicProfileClosed = true;
    }

    await options.libraryRepository.initialize();
    await options.libraryRepository.purgeScopeData(options.activeScopeId);
    notifyLibraryScopeChanged(options.activeScopeId);

    if (options.tierListsRepository !== undefined && options.tierListsRepository !== null) {
      await options.tierListsRepository.initialize();
      await options.tierListsRepository.purgeScopeData(options.activeScopeId);
    }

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
      ...(statusToken !== undefined ? { statusToken } : {}),
      ...(statusExpiresAt !== undefined ? { statusExpiresAt } : {}),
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
  readonly exportData: AccountDataExportEnvelope | null;
  readonly exportDeliveryResult: ExportDeliveryResult | null;
  readonly exportError: AppError | null;
  readonly deletionStatus: AccountDeletionStatus;
  readonly deletionError: AppError | null;
  readonly deletionStatusToken: string | null;
  readonly deletionStatusExpiresAt: string | null;
  readonly startExport: (ports?: ExportDeliveryPorts) => Promise<AccountDataExportEnvelope | null>;
  readonly deleteAccount: (
    confirmation: AccountDeletionConfirmation,
  ) => Promise<ExecuteAccountDeletionResult>;
  readonly checkDeletionStatus: (statusToken?: string) => Promise<AccountDeletionStatusResult | null>;
  readonly resetExportState: () => void;
}

export function useAccountData(): UseAccountDataResult {
  const authRepository = useAuthRepository();
  const libraryRepository = useLibraryRepository();
  const profileRepository = useProfileRepository();
  const tierListsRepository = useTierListsRepository();
  const remoteAdapter = createDefaultAccountDataRemoteAdapter();

  const userId = useAuthStore((state) => state.userId);
  const activeScopeId = useAuthStore((state) => state.activeScopeId);

  const {
    mode: themeMode,
    darkSurface,
    lightSurface,
    accent: accentColor,
    highContrast,
    reduceMotion,
    largeTextScale,
  } = useThemePreferences();
  const { uiLanguage, contentLanguage, discoveryRegion } = useLanguagePreferences();

  const [exportStatus, setExportStatus] = useState<AccountExportStatus>('idle');
  const [exportData, setExportData] = useState<AccountDataExportEnvelope | null>(null);
  const [exportDeliveryResult, setExportDeliveryResult] = useState<ExportDeliveryResult | null>(
    null,
  );
  const [exportError, setExportError] = useState<AppError | null>(null);

  const [deletionStatus, setDeletionStatus] = useState<AccountDeletionStatus>('idle');
  const [deletionError, setDeletionError] = useState<AppError | null>(null);
  const [deletionStatusToken, setDeletionStatusToken] = useState<string | null>(null);
  const [deletionStatusExpiresAt, setDeletionStatusExpiresAt] = useState<string | null>(null);

  const startExport = useCallback(
    async (ports?: ExportDeliveryPorts): Promise<AccountDataExportEnvelope | null> => {
      setExportStatus('pending');
      setExportError(null);
      setExportData(null);
      setExportDeliveryResult(null);

      try {
        const data = await buildAccountDataExport({
          scopeId: activeScopeId,
          libraryRepository,
          tierListsRepository,
          userId,
          remoteAdapter,
          profileRepository,
          preferences: {
            uiLanguage,
            contentLanguage,
            discoveryRegion,
            themeMode,
            darkSurface,
            lightSurface,
            accentColor,
            highContrast,
            reduceMotion,
            largeTextScale,
          },
        });
        const delivery = await deliverExportJson(data, ports);
        setExportData(data);
        setExportDeliveryResult(delivery);
        setExportStatus('ready');
        return data;
      } catch (error) {
        const appError =
          error instanceof AccountDataRemoteError
            ? error.appError
            : createAppError({
                kind: 'storage',
                messageKey: 'errors:storage',
                retryable: false,
              });
        setExportError(appError);
        setExportStatus('error');
        return null;
      }
    },
    [
      accentColor,
      activeScopeId,
      contentLanguage,
      darkSurface,
      discoveryRegion,
      highContrast,
      largeTextScale,
      libraryRepository,
      lightSurface,
      profileRepository,
      reduceMotion,
      remoteAdapter,
      themeMode,
      tierListsRepository,
      uiLanguage,
      userId,
    ],
  );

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
        tierListsRepository,
        remoteAdapter,
      });

      if (!result.ok) {
        setDeletionError(result.error);
        setDeletionStatus('error');
        return result;
      }

      setDeletionStatusToken(result.statusToken ?? null);
      setDeletionStatusExpiresAt(result.statusExpiresAt ?? null);
      setDeletionStatus('completed');
      return result;
    },
    [
      activeScopeId,
      authRepository,
      libraryRepository,
      profileRepository,
      remoteAdapter,
      tierListsRepository,
      userId,
    ],
  );

  const checkDeletionStatus = useCallback(
    async (statusToken?: string): Promise<AccountDeletionStatusResult | null> => {
      const token = statusToken ?? deletionStatusToken;
      if (token === null || token.length === 0 || remoteAdapter?.checkDeletionStatus === undefined) {
        return null;
      }
      return remoteAdapter.checkDeletionStatus(token);
    },
    [deletionStatusToken, remoteAdapter],
  );

  const resetExportState = useCallback(() => {
    setExportStatus('idle');
    setExportData(null);
    setExportDeliveryResult(null);
    setExportError(null);
  }, []);

  return {
    exportStatus,
    exportData,
    exportDeliveryResult,
    exportError,
    deletionStatus,
    deletionError,
    deletionStatusToken,
    deletionStatusExpiresAt,
    startExport,
    deleteAccount,
    checkDeletionStatus,
    resetExportState,
  };
}
