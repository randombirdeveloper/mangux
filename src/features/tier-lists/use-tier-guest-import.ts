import { useCallback, useEffect, useRef, useState } from 'react';
import { getIsOnline } from '@/lib/network';
import { createUuid } from '@/lib/storage';
import { createAppError, type AppError } from '@/types';
import type { TierListsRemotePort } from './repository';
import {
  toTierAppError,
  useTierListsRemotePort,
  useTierListsRepository,
} from './tier-list-context';
import type { GuestTierImportPreview, TierBoardDocument, TierBoardRecord } from './types';

export interface UseTierGuestImportOptions {
  readonly mappedManualMediaIds?: ReadonlySet<string>;
  readonly remotePort?: TierListsRemotePort | null | undefined;
  readonly isOnline?: (() => boolean) | undefined;
}

export type TierGuestImportResult =
  | {
      readonly status: 'committed';
      readonly importedBoards: readonly TierBoardRecord[];
      readonly failedBoardIds: readonly string[];
      readonly operationId: string;
    }
  | {
      readonly status: 'skipped';
    }
  | {
      readonly status: 'failed';
      readonly error: AppError;
    };

export interface UseTierGuestImportState {
  readonly preview: GuestTierImportPreview | null;
  readonly hasGuestBoards: boolean;
  readonly isLoading: boolean;
  readonly isImporting: boolean;
  readonly error: AppError | null;
  readonly refreshPreview: () => Promise<void>;
  readonly commitImport: (selectedBoardIds?: readonly string[]) => Promise<TierGuestImportResult>;
  readonly skipImport: () => TierGuestImportResult;
}

interface ImportAttemptRecord {
  readonly signature: string;
  readonly operationId: string;
  readonly failed: boolean;
}

export function useTierGuestImport(
  accountScopeId: string | null,
  options: UseTierGuestImportOptions = {},
): UseTierGuestImportState {
  const repository = useTierListsRepository();
  const contextRemotePort = useTierListsRemotePort();
  const remotePort = options.remotePort !== undefined ? options.remotePort : contextRemotePort;
  const checkIsOnline = options.isOnline ?? getIsOnline;
  const mappedManualMediaIds = options.mappedManualMediaIds;

  const [preview, setPreview] = useState<GuestTierImportPreview | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  const lastAttemptRef = useRef<ImportAttemptRecord | null>(null);

  const refreshPreview = useCallback(async () => {
    if (accountScopeId === null || accountScopeId === 'guest') {
      setPreview(null);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      await repository.initialize();
      const loaded = await repository.getGuestImportPreview(accountScopeId, mappedManualMediaIds);
      setPreview(loaded);
    } catch (caught) {
      setError(toTierAppError(caught));
    } finally {
      setIsLoading(false);
    }
  }, [accountScopeId, mappedManualMediaIds, repository]);

  useEffect(() => {
    void refreshPreview();
  }, [refreshPreview]);

  const commitImport = useCallback(
    async (selectedBoardIds?: readonly string[]): Promise<TierGuestImportResult> => {
      if (accountScopeId === null || accountScopeId === 'guest') {
        return { status: 'skipped' };
      }
      if (!checkIsOnline() || remotePort === null) {
        const netErr = createAppError({
          kind: 'network',
          messageKey: 'errors:network',
          retryable: true,
        });
        setError(netErr);
        return { status: 'failed', error: netErr };
      }

      setIsImporting(true);
      setError(null);
      try {
        await repository.initialize();
        const currentPreview = await repository.getGuestImportPreview(
          accountScopeId,
          mappedManualMediaIds,
        );
        const eligibleSet = new Set(currentPreview.importableBoardIds);
        const requestedIds =
          selectedBoardIds !== undefined
            ? selectedBoardIds.filter((id) => eligibleSet.has(id))
            : [...currentPreview.importableBoardIds];

        if (requestedIds.length === 0) {
          return { status: 'skipped' };
        }

        const guestBoards = await repository.listBoards('guest', { includeDeleted: false });
        const boardsToImport: TierBoardDocument[] = [];
        const requestedSet = new Set(requestedIds);
        for (const record of guestBoards) {
          if (requestedSet.has(record.boardId) && record.document !== null) {
            boardsToImport.push(record.document);
          }
        }

        if (boardsToImport.length === 0) {
          return { status: 'skipped' };
        }

        const signature = `${accountScopeId}:${boardsToImport
          .map((board) => `${board.id}@${board.draftRevision}`)
          .sort()
          .join(',')}`;
        const prev = lastAttemptRef.current;
        const operationId =
          prev !== null && prev.signature === signature && prev.failed
            ? prev.operationId
            : createUuid();

        const remoteResult = await remotePort.importGuestBoards({
          scopeId: accountScopeId,
          operationId,
          boards: boardsToImport,
        });

        if (remoteResult.status !== 'applied') {
          lastAttemptRef.current = { signature, operationId, failed: true };
          const failureError =
            remoteResult.status === 'aborted' || remoteResult.status === 'accountDeleted'
              ? createAppError({
                  kind: 'network',
                  messageKey: 'errors:network',
                  retryable: true,
                })
              : remoteResult.error;
          setError(failureError);
          return { status: 'failed', error: failureError };
        }

        lastAttemptRef.current = { signature, operationId, failed: false };
        const importedRecords: TierBoardRecord[] = [];
        for (const snapshot of remoteResult.importedBoards) {
          const saved = await repository.applyServerBoardDetail(accountScopeId, snapshot);
          await repository.markGuestBoardImported(snapshot.document.id);
          importedRecords.push(saved);
        }

        await refreshPreview();

        return {
          status: 'committed',
          importedBoards: importedRecords,
          failedBoardIds: remoteResult.failedBoardIds,
          operationId,
        };
      } catch (caught) {
        const appError = toTierAppError(caught);
        setError(appError);
        return { status: 'failed', error: appError };
      } finally {
        setIsImporting(false);
      }
    },
    [
      accountScopeId,
      checkIsOnline,
      mappedManualMediaIds,
      refreshPreview,
      remotePort,
      repository,
    ],
  );

  const skipImport = useCallback((): TierGuestImportResult => {
    return { status: 'skipped' };
  }, []);

  const hasGuestBoards = preview !== null && preview.candidates.length > 0;

  return {
    preview,
    hasGuestBoards,
    isLoading,
    isImporting,
    error,
    refreshPreview,
    commitImport,
    skipImport,
  };
}
