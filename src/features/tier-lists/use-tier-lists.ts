import { useCallback, useEffect, useRef, useState } from 'react';
import { getIsOnline } from '@/lib/network';
import { createUuid } from '@/lib/storage';
import { createAppError, type AppError } from '@/types';
import {
  cloneTemplateToBoard,
  createBoard,
  createTemplateFromBoard,
  duplicateBoard as duplicateBoardDocument,
  type CreateTierBoardInput,
} from './commands';
import type {
  ListTierBoardsFilter,
  ResolveTierConflictOptions,
  TierListsRemotePort,
} from './repository';
import {
  toTierAppError,
  useTierListsRemotePort,
  useTierListsRepository,
} from './tier-list-context';
import type {
  TierBoardKind,
  TierBoardRecord,
  TierConflictResolutionChoice,
  TierOutboxSummary,
} from './types';

const EMPTY_OUTBOX_SUMMARY: TierOutboxSummary = {
  pendingCount: 0,
  failedCount: 0,
  conflictCount: 0,
};

export interface UseTierListsOptions {
  readonly kind?: TierBoardKind;
  readonly enabled?: boolean;
  readonly isOnline?: (() => boolean) | undefined;
  readonly remotePort?: TierListsRemotePort | null | undefined;
}

export interface UseTierListsState {
  readonly boards: readonly TierBoardRecord[];
  readonly lists: readonly TierBoardRecord[];
  readonly templates: readonly TierBoardRecord[];
  readonly outboxSummary: TierOutboxSummary;
  readonly isLoading: boolean;
  readonly isMutating: boolean;
  readonly error: AppError | null;
  readonly refresh: () => Promise<void>;
  readonly createBoard: (
    input: Omit<CreateTierBoardInput, 'now' | 'generateId'>,
  ) => Promise<TierBoardRecord>;
  readonly duplicateBoard: (
    sourceBoardId: string,
    options?: { readonly title?: string },
  ) => Promise<TierBoardRecord>;
  readonly createTemplateFromBoard: (
    sourceBoardId: string,
    options: {
      readonly title: string;
      readonly description?: string;
      readonly includeMediaIds?: readonly string[];
    },
  ) => Promise<TierBoardRecord>;
  readonly cloneTemplateToBoard: (
    templateBoardId: string,
    options?: { readonly title?: string },
  ) => Promise<TierBoardRecord>;
  readonly deleteBoard: (boardId: string) => Promise<void>;
  readonly resolveConflict: (
    boardId: string,
    choice: TierConflictResolutionChoice,
    options?: ResolveTierConflictOptions,
  ) => Promise<TierBoardRecord | null>;
  readonly clearError: () => void;
}

export function useTierLists(
  scopeId: string,
  options: UseTierListsOptions = {},
): UseTierListsState {
  const repository = useTierListsRepository();
  const contextRemotePort = useTierListsRemotePort();
  const remotePort = options.remotePort !== undefined ? options.remotePort : contextRemotePort;
  const checkIsOnline = options.isOnline ?? getIsOnline;
  const enabled = options.enabled ?? true;
  const kindFilter = options.kind;

  const [boards, setBoards] = useState<readonly TierBoardRecord[]>([]);
  const [outboxSummary, setOutboxSummary] = useState<TierOutboxSummary>(EMPTY_OUTBOX_SUMMARY);
  const [isLoading, setIsLoading] = useState(enabled);
  const [isMutating, setIsMutating] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  const activeScopeRef = useRef(scopeId);
  const generationRef = useRef(0);
  const pendingPublicDeletesRef = useRef<Map<string, string>>(new Map());

  activeScopeRef.current = scopeId;

  const loadBoards = useCallback(
    async (targetScopeId: string, generation: number): Promise<void> => {
      if (!enabled) {
        setIsLoading(false);
        return;
      }
      setIsLoading(true);
      try {
        await repository.initialize();
        const filter: ListTierBoardsFilter =
          kindFilter !== undefined ? { kind: kindFilter } : {};
        const [loadedBoards, summary] = await Promise.all([
          repository.listBoards(targetScopeId, filter),
          repository.getOutboxSummary(targetScopeId),
        ]);
        if (generationRef.current !== generation || activeScopeRef.current !== targetScopeId) {
          return;
        }
        setBoards(loadedBoards);
        setOutboxSummary(summary);
      } catch (caught) {
        if (generationRef.current === generation && activeScopeRef.current === targetScopeId) {
          setError(toTierAppError(caught));
        }
      } finally {
        if (generationRef.current === generation && activeScopeRef.current === targetScopeId) {
          setIsLoading(false);
        }
      }
    },
    [enabled, kindFilter, repository],
  );

  useEffect(() => {
    generationRef.current += 1;
    const generation = generationRef.current;

    if (!enabled) {
      setBoards([]);
      setOutboxSummary(EMPTY_OUTBOX_SUMMARY);
      setIsLoading(false);
      setError(null);
      return;
    }

    void loadBoards(scopeId, generation);

    const unsubscribe = repository.subscribeScope((changedScopeId) => {
      if (changedScopeId === scopeId && generationRef.current === generation) {
        void loadBoards(scopeId, generation);
      }
    });

    return () => {
      unsubscribe();
    };
  }, [enabled, loadBoards, repository, scopeId]);

  const refresh = useCallback(async () => {
    await loadBoards(scopeId, generationRef.current);
  }, [loadBoards, scopeId]);

  const createNewBoard = useCallback(
    async (
      input: Omit<CreateTierBoardInput, 'now' | 'generateId'>,
    ): Promise<TierBoardRecord> => {
      setIsMutating(true);
      setError(null);
      try {
        await repository.initialize();
        const doc = createBoard(input);
        return await repository.saveBoardDraft({ scopeId, document: doc });
      } catch (caught) {
        const appError = toTierAppError(caught);
        setError(appError);
        throw caught;
      } finally {
        setIsMutating(false);
      }
    },
    [repository, scopeId],
  );

  const duplicateExistingBoard = useCallback(
    async (
      sourceBoardId: string,
      dupOptions?: { readonly title?: string },
    ): Promise<TierBoardRecord> => {
      setIsMutating(true);
      setError(null);
      try {
        await repository.initialize();
        const source = await repository.getBoard(scopeId, sourceBoardId);
        if (source === null || source.document === null) {
          const notFound = createAppError({
            kind: 'notFound',
            messageKey: 'tierLists:errors.boardNotFound',
            retryable: false,
          });
          setError(notFound);
          throw new Error(notFound.messageKey);
        }
        const doc = duplicateBoardDocument(source.document, dupOptions);
        return await repository.saveBoardDraft({ scopeId, document: doc });
      } catch (caught) {
        setError(toTierAppError(caught));
        throw caught;
      } finally {
        setIsMutating(false);
      }
    },
    [repository, scopeId],
  );

  const createTemplate = useCallback(
    async (
      sourceBoardId: string,
      templateOptions: {
        readonly title: string;
        readonly description?: string;
        readonly includeMediaIds?: readonly string[];
      },
    ): Promise<TierBoardRecord> => {
      setIsMutating(true);
      setError(null);
      try {
        await repository.initialize();
        const source = await repository.getBoard(scopeId, sourceBoardId);
        if (source === null || source.document === null) {
          const notFound = createAppError({
            kind: 'notFound',
            messageKey: 'tierLists:errors.boardNotFound',
            retryable: false,
          });
          setError(notFound);
          throw new Error(notFound.messageKey);
        }
        const doc = createTemplateFromBoard(source.document, templateOptions);
        return await repository.saveBoardDraft({ scopeId, document: doc });
      } catch (caught) {
        setError(toTierAppError(caught));
        throw caught;
      } finally {
        setIsMutating(false);
      }
    },
    [repository, scopeId],
  );

  const cloneTemplate = useCallback(
    async (
      templateBoardId: string,
      cloneOptions?: { readonly title?: string },
    ): Promise<TierBoardRecord> => {
      setIsMutating(true);
      setError(null);
      try {
        await repository.initialize();
        const source = await repository.getBoard(scopeId, templateBoardId);
        if (source === null || source.document === null) {
          const notFound = createAppError({
            kind: 'notFound',
            messageKey: 'tierLists:errors.boardNotFound',
            retryable: false,
          });
          setError(notFound);
          throw new Error(notFound.messageKey);
        }
        const doc = cloneTemplateToBoard(source.document, cloneOptions);
        return await repository.saveBoardDraft({ scopeId, document: doc });
      } catch (caught) {
        setError(toTierAppError(caught));
        throw caught;
      } finally {
        setIsMutating(false);
      }
    },
    [repository, scopeId],
  );

  const deleteExistingBoard = useCallback(
    async (boardId: string): Promise<void> => {
      setIsMutating(true);
      setError(null);
      try {
        await repository.initialize();
        const record = await repository.getBoard(scopeId, boardId);
        if (record === null || record.isDeleted) {
          return;
        }

        if (record.publication !== null) {
          if (!checkIsOnline() || remotePort === null) {
            const offlineError = createAppError({
              kind: 'network',
              messageKey: 'tierLists:errors.publicDeleteRequiresOnline',
              retryable: true,
            });
            setError(offlineError);
            throw new Error(offlineError.messageKey);
          }

          const deleteKey = `${scopeId}:${boardId}`;
          const operationId = pendingPublicDeletesRef.current.get(deleteKey) ?? createUuid();
          pendingPublicDeletesRef.current.set(deleteKey, operationId);

          const result = await remotePort.deleteBoard({
            scopeId,
            operationId,
            boardId,
            expectedRevision: record.serverRevision,
          });

          if (result.status !== 'applied' && result.status !== 'alreadyDeleted') {
            if (result.status === 'conflict') {
              const conflictError = createAppError({
                kind: 'conflict',
                messageKey: 'tierLists:errors.revisionConflict',
                field: 'revision',
                serverRevision: result.serverRevision,
                retryable: false,
              });
              setError(conflictError);
              throw new Error(conflictError.messageKey);
            }
            if (result.status !== 'aborted' && result.status !== 'accountDeleted') {
              setError(result.error);
              throw new Error(result.error.messageKey);
            }
            return;
          }

          pendingPublicDeletesRef.current.delete(deleteKey);
          const deletedAt =
            result.status === 'applied' ? result.deletedAt : new Date().toISOString();
          await repository.deleteBoard({ scopeId, boardId, operationId });
          await repository.markOutboxOperationSucceeded(scopeId, operationId, {
            kind: 'delete',
            deletedAt,
          });
          return;
        }

        await repository.deleteBoard({ scopeId, boardId });
      } catch (caught) {
        setError((prev) => prev ?? toTierAppError(caught));
        throw caught;
      } finally {
        setIsMutating(false);
      }
    },
    [checkIsOnline, remotePort, repository, scopeId],
  );

  const resolveConflict = useCallback(
    async (
      boardId: string,
      choice: TierConflictResolutionChoice,
      resolveOptions?: ResolveTierConflictOptions,
    ): Promise<TierBoardRecord | null> => {
      setIsMutating(true);
      setError(null);
      try {
        await repository.initialize();
        return await repository.resolveConflict(scopeId, boardId, choice, resolveOptions);
      } catch (caught) {
        setError(toTierAppError(caught));
        throw caught;
      } finally {
        setIsMutating(false);
      }
    },
    [repository, scopeId],
  );

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  const lists = boards.filter(
    (board) => (board.document?.kind ?? board.serverSnapshot?.document.kind) === 'list',
  );
  const templates = boards.filter(
    (board) => (board.document?.kind ?? board.serverSnapshot?.document.kind) === 'template',
  );

  return {
    boards,
    lists,
    templates,
    outboxSummary,
    isLoading,
    isMutating,
    error,
    refresh,
    createBoard: createNewBoard,
    duplicateBoard: duplicateExistingBoard,
    createTemplateFromBoard: createTemplate,
    cloneTemplateToBoard: cloneTemplate,
    deleteBoard: deleteExistingBoard,
    resolveConflict,
    clearError,
  };
}
