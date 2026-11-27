import { useCallback, useRef, useState } from 'react';
import { getIsOnline } from '@/lib/network';
import { createUuid } from '@/lib/storage';
import { createAppError, type AppError } from '@/types';
import type { TierListsRemotePort, TierListsRepository } from './repository';
import {
  toTierAppError,
  useTierListsRemotePort,
  useTierListsRepository,
} from './tier-list-context';
import type { TierBoardRecord, TierPublicationPreview } from './types';

export interface UseTierSharingOptions {
  readonly isOnline?: (() => boolean) | undefined;
  readonly remotePort?: TierListsRemotePort | null | undefined;
}

export interface UseTierSharingState {
  readonly preview: TierPublicationPreview | null;
  readonly isPreviewing: boolean;
  readonly isPublishing: boolean;
  readonly isUnpublishing: boolean;
  readonly isUncertain: boolean;
  readonly error: AppError | null;
  readonly previewPublication: (boardId: string) => Promise<TierPublicationPreview>;
  readonly publishBoard: (
    boardId: string,
    previewFingerprint: string,
  ) => Promise<TierBoardRecord>;
  readonly unpublishBoard: (
    boardId: string,
    expectedShareId: string,
  ) => Promise<TierBoardRecord | null>;
  readonly clearPreview: () => void;
  readonly clearError: () => void;
}

async function flushBoardPendingSaves(
  repository: TierListsRepository,
  remotePort: TierListsRemotePort,
  scopeId: string,
  boardId: string,
): Promise<TierBoardRecord> {
  const outbox = await repository.listOutbox(scopeId, { boardId });
  for (const op of outbox) {
    if (op.state === 'conflict') {
      throw new Error('tierLists:errors.resolveConflictFirst');
    }
    if (op.state === 'failed') {
      throw new Error(op.lastError ?? 'tierLists:errors.syncFailed');
    }
    const locked = await repository.markOutboxInFlight(scopeId, op.operationId);
    if (locked === null) {
      continue;
    }
    if (locked.operationKind === 'save') {
      const saveResult = await remotePort.saveBoard({
        scopeId,
        operationId: locked.operationId,
        boardId: locked.boardId,
        expectedRevision: locked.expectedRevision,
        payloadJson: locked.payloadJson,
      });
      if (saveResult.status === 'applied') {
        await repository.markOutboxOperationSucceeded(scopeId, locked.operationId, {
          kind: 'save',
          snapshot: saveResult.board,
        });
        continue;
      }
      if (saveResult.status === 'conflict') {
        const localBoard = await repository.getBoard(scopeId, boardId);
        await repository.markBoardConflict(scopeId, locked.operationId, {
          boardId,
          reason: saveResult.reason,
          serverRevision: saveResult.serverRevision,
          serverSnapshot: saveResult.serverBoard,
          localDraft: localBoard?.document ?? null,
          operationId: locked.operationId,
          detectedAt: new Date().toISOString(),
        });
        throw new Error('tierLists:errors.revisionConflict');
      }
      if (saveResult.status === 'rejected') {
        await repository.markOutboxOperationFailed(
          scopeId,
          locked.operationId,
          saveResult.error.messageKey,
        );
        throw new Error(saveResult.error.messageKey);
      }
      if (saveResult.status === 'authError') {
        throw new Error(saveResult.error.messageKey);
      }
      if (saveResult.status === 'rateLimited' || saveResult.status === 'retryableError') {
        throw new Error(saveResult.error.messageKey);
      }
      throw new Error('tierLists:errors.unavailable');
    }
  }

  const latest = await repository.getBoard(scopeId, boardId);
  if (latest === null || latest.document === null || latest.isDeleted) {
    throw new Error('tierLists:errors.boardNotFound');
  }
  return latest;
}

export function useTierSharing(
  scopeId: string,
  options: UseTierSharingOptions = {},
): UseTierSharingState {
  const repository = useTierListsRepository();
  const contextRemotePort = useTierListsRemotePort();
  const remotePort = options.remotePort !== undefined ? options.remotePort : contextRemotePort;
  const checkIsOnline = options.isOnline ?? getIsOnline;

  const [preview, setPreview] = useState<TierPublicationPreview | null>(null);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [isUnpublishing, setIsUnpublishing] = useState(false);
  const [isUncertain, setIsUncertain] = useState(false);
  const [error, setError] = useState<AppError | null>(null);

  const publishOperationIdsRef = useRef<Map<string, string>>(new Map());
  const unpublishOperationIdsRef = useRef<Map<string, string>>(new Map());

  const ensureOnlineRemote = useCallback((): TierListsRemotePort => {
    if (scopeId === 'guest') {
      const authError = createAppError({
        kind: 'reauthRequired',
        messageKey: 'tierLists:errors.authRequiredForSharing',
        retryable: false,
      });
      setError(authError);
      throw new Error(authError.messageKey);
    }
    if (!checkIsOnline() || remotePort === null) {
      const networkError = createAppError({
        kind: 'network',
        messageKey: 'errors:network',
        retryable: true,
      });
      setError(networkError);
      throw new Error(networkError.messageKey);
    }
    return remotePort;
  }, [checkIsOnline, remotePort, scopeId]);

  const previewPublication = useCallback(
    async (boardId: string): Promise<TierPublicationPreview> => {
      setIsPreviewing(true);
      setError(null);
      try {
        const port = ensureOnlineRemote();
        await repository.initialize();
        await flushBoardPendingSaves(repository, port, scopeId, boardId);

        const result = await port.previewPublication({ scopeId, boardId });
        if (result.status !== 'ok') {
          if (result.status !== 'aborted' && result.status !== 'accountDeleted') {
            setError(result.error);
            throw new Error(result.error.messageKey);
          }
          throw new Error('tierLists:errors.unavailable');
        }

        setPreview(result.preview);
        return result.preview;
      } catch (caught) {
        setError((prev) => prev ?? toTierAppError(caught));
        throw caught;
      } finally {
        setIsPreviewing(false);
      }
    },
    [ensureOnlineRemote, repository, scopeId],
  );

  const publishBoard = useCallback(
    async (boardId: string, previewFingerprint: string): Promise<TierBoardRecord> => {
      setIsPublishing(true);
      setError(null);
      const opKey = `${scopeId}:${boardId}:${previewFingerprint}`;
      const operationId = publishOperationIdsRef.current.get(opKey) ?? createUuid();
      publishOperationIdsRef.current.set(opKey, operationId);

      try {
        const port = ensureOnlineRemote();
        await repository.initialize();
        const latestBoard = await flushBoardPendingSaves(repository, port, scopeId, boardId);

        const result = await port.publishBoard({
          scopeId,
          operationId,
          boardId,
          expectedRevision: latestBoard.serverRevision,
          previewFingerprint,
        });

        if (result.status === 'applied') {
          publishOperationIdsRef.current.delete(opKey);
          setIsUncertain(false);
          const updated = await repository.applyPublicationChange(scopeId, boardId, result.board);
          if (updated === null) {
            throw new Error('tierLists:errors.boardNotFound');
          }
          return updated;
        }

        if (result.status === 'conflict' || result.status === 'rejected') {
          publishOperationIdsRef.current.delete(opKey);
          setIsUncertain(false);
          setError(result.error);
          throw new Error(result.error.messageKey);
        }

        if (result.status === 'rateLimited' || result.status === 'retryableError') {
          setIsUncertain(true);
          setError(result.error);
          throw new Error(result.error.messageKey);
        }

        if (result.status === 'authError') {
          setError(result.error);
          throw new Error(result.error.messageKey);
        }

        throw new Error('tierLists:errors.unavailable');
      } catch (caught) {
        setError((prev) => prev ?? toTierAppError(caught));
        throw caught;
      } finally {
        setIsPublishing(false);
      }
    },
    [ensureOnlineRemote, repository, scopeId],
  );

  const unpublishBoard = useCallback(
    async (boardId: string, expectedShareId: string): Promise<TierBoardRecord | null> => {
      setIsUnpublishing(true);
      setError(null);
      const opKey = `${scopeId}:${boardId}:${expectedShareId}`;
      const operationId = unpublishOperationIdsRef.current.get(opKey) ?? createUuid();
      unpublishOperationIdsRef.current.set(opKey, operationId);

      try {
        const port = ensureOnlineRemote();
        await repository.initialize();

        const result = await port.unpublishBoard({
          scopeId,
          operationId,
          boardId,
          expectedShareId,
        });

        if (result.status === 'applied') {
          unpublishOperationIdsRef.current.delete(opKey);
          setIsUncertain(false);
          return await repository.applyPublicationChange(scopeId, boardId, result.board);
        }

        if (result.status === 'conflict' || result.status === 'rejected') {
          unpublishOperationIdsRef.current.delete(opKey);
          setIsUncertain(false);
          setError(result.error);
          throw new Error(result.error.messageKey);
        }

        if (result.status === 'rateLimited' || result.status === 'retryableError') {
          setIsUncertain(true);
          setError(result.error);
          throw new Error(result.error.messageKey);
        }

        if (result.status === 'authError') {
          setError(result.error);
          throw new Error(result.error.messageKey);
        }

        throw new Error('tierLists:errors.unavailable');
      } catch (caught) {
        setError((prev) => prev ?? toTierAppError(caught));
        throw caught;
      } finally {
        setIsUnpublishing(false);
      }
    },
    [ensureOnlineRemote, repository, scopeId],
  );

  return {
    preview,
    isPreviewing,
    isPublishing,
    isUnpublishing,
    isUncertain,
    error,
    previewPublication,
    publishBoard,
    unpublishBoard,
    clearPreview: () => {
      setPreview(null);
    },
    clearError: () => {
      setError(null);
      setIsUncertain(false);
    },
  };
}
