import { useCallback, useEffect, useRef, useState } from 'react';
import { createAppError, type AppError } from '@/types';
import {
  addItems,
  addTier,
  applyCanonicalMerge,
  createUndoSnapshot,
  moveItem,
  moveTier,
  removeItem,
  removeTier,
  renameBoard,
  renameTier,
  setDescription,
  setTierColor,
  undoLastLocalEdit,
  type AddTierItemsResult,
  type AddTierRowInput,
  type CanonicalMergeResult,
} from './commands';
import type { ResolveTierConflictOptions } from './repository';
import { toTierAppError, useTierListsRepository } from './tier-list-context';
import type {
  TierBoardDocument,
  TierBoardRecord,
  TierColorKey,
  TierConflictResolutionChoice,
  TierUndoSnapshot,
} from './types';

export interface UseTierBoardEditorOptions {
  readonly enabled?: boolean;
}

export interface UseTierBoardEditorState {
  readonly board: TierBoardRecord | null;
  readonly document: TierBoardDocument | null;
  readonly localEditCounter: number;
  readonly canUndo: boolean;
  readonly isLoading: boolean;
  readonly isSaving: boolean;
  readonly error: AppError | null;
  readonly refresh: () => Promise<void>;
  readonly renameBoard: (title: string) => Promise<TierBoardRecord>;
  readonly setDescription: (description: string) => Promise<TierBoardRecord>;
  readonly addTier: (input: AddTierRowInput) => Promise<TierBoardRecord>;
  readonly renameTier: (tierId: string, label: string) => Promise<TierBoardRecord>;
  readonly setTierColor: (tierId: string, colorKey: TierColorKey) => Promise<TierBoardRecord>;
  readonly moveTier: (
    tierId: string,
    beforeTierId: string | null,
    expectedEditCounter?: number,
  ) => Promise<TierBoardRecord | null>;
  readonly removeTier: (tierId: string) => Promise<TierBoardRecord>;
  readonly addItems: (mediaIds: readonly string[]) => Promise<AddTierItemsResult>;
  readonly moveItem: (
    itemId: string,
    targetTierId: string | null,
    beforeItemId: string | null,
    expectedEditCounter?: number,
  ) => Promise<TierBoardRecord | null>;
  readonly removeItem: (itemId: string) => Promise<TierBoardRecord>;
  readonly applyCanonicalMerge: (
    canonicalMap: ReadonlyMap<string, string | null>,
  ) => Promise<CanonicalMergeResult | null>;
  readonly undoLastEdit: () => Promise<TierBoardRecord>;
  readonly resolveConflict: (
    choice: TierConflictResolutionChoice,
    options?: ResolveTierConflictOptions,
  ) => Promise<TierBoardRecord | null>;
  readonly clearError: () => void;
}

export function useTierBoardEditor(
  scopeId: string,
  boardId: string,
  options: UseTierBoardEditorOptions = {},
): UseTierBoardEditorState {
  const repository = useTierListsRepository();
  const enabled = options.enabled ?? true;

  const [board, setBoard] = useState<TierBoardRecord | null>(null);
  const [localEditCounter, setLocalEditCounter] = useState(0);
  const [undoSnapshot, setUndoSnapshot] = useState<TierUndoSnapshot | null>(null);
  const [isLoading, setIsLoading] = useState(enabled);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<AppError | null>(null);

  const scopeRef = useRef(scopeId);
  const boardIdRef = useRef(boardId);
  const generationRef = useRef(0);
  const editCounterRef = useRef(0);

  scopeRef.current = scopeId;
  boardIdRef.current = boardId;

  const loadBoard = useCallback(
    async (targetScopeId: string, targetBoardId: string, generation: number): Promise<void> => {
      if (!enabled || targetBoardId.trim().length === 0) {
        setBoard(null);
        setIsLoading(false);
        return;
      }
      setIsLoading(true);
      try {
        await repository.initialize();
        const loaded = await repository.getBoard(targetScopeId, targetBoardId);
        if (
          generationRef.current !== generation ||
          scopeRef.current !== targetScopeId ||
          boardIdRef.current !== targetBoardId
        ) {
          return;
        }
        setBoard(loaded);
      } catch (caught) {
        if (
          generationRef.current === generation &&
          scopeRef.current === targetScopeId &&
          boardIdRef.current === targetBoardId
        ) {
          setError(toTierAppError(caught));
        }
      } finally {
        if (
          generationRef.current === generation &&
          scopeRef.current === targetScopeId &&
          boardIdRef.current === targetBoardId
        ) {
          setIsLoading(false);
        }
      }
    },
    [enabled, repository],
  );

  useEffect(() => {
    generationRef.current += 1;
    const generation = generationRef.current;
    setUndoSnapshot(null);
    editCounterRef.current = 0;
    setLocalEditCounter(0);
    setError(null);

    if (!enabled || boardId.trim().length === 0) {
      setBoard(null);
      setIsLoading(false);
      return;
    }

    void loadBoard(scopeId, boardId, generation);

    const unsubscribe = repository.subscribeScope((changedScopeId) => {
      if (changedScopeId === scopeId && generationRef.current === generation) {
        void loadBoard(scopeId, boardId, generation);
      }
    });

    return () => {
      unsubscribe();
    };
  }, [boardId, enabled, loadBoard, repository, scopeId]);

  const commitDocumentTransform = useCallback(
    async (
      transform: (current: TierBoardDocument) => TierBoardDocument,
      options?: { readonly recordUndo?: boolean; readonly expectedEditCounter?: number },
    ): Promise<TierBoardRecord> => {
      const targetScope = scopeId;
      const targetBoardId = boardId;
      const generation = generationRef.current;

      if (
        options?.expectedEditCounter !== undefined &&
        options.expectedEditCounter !== editCounterRef.current
      ) {
        throw new Error('tierLists:errors.staleEditCounter');
      }

      setIsSaving(true);
      setError(null);
      try {
        await repository.initialize();
        const latest = await repository.getBoard(targetScope, targetBoardId);
        if (latest === null || latest.document === null || latest.isDeleted) {
          const notFound = createAppError({
            kind: 'notFound',
            messageKey: 'tierLists:errors.boardNotFound',
            retryable: false,
          });
          setError(notFound);
          throw new Error(notFound.messageKey);
        }

        if (
          generationRef.current !== generation ||
          scopeRef.current !== targetScope ||
          boardIdRef.current !== targetBoardId
        ) {
          throw new Error('tierLists:errors.staleScope');
        }

        const previousDoc = latest.document;
        const nextDoc = transform(previousDoc);
        const saved = await repository.saveBoardDraft({
          scopeId: targetScope,
          document: nextDoc,
        });

        if (
          generationRef.current === generation &&
          scopeRef.current === targetScope &&
          boardIdRef.current === targetBoardId
        ) {
          editCounterRef.current += 1;
          setLocalEditCounter(editCounterRef.current);
          setBoard(saved);
          if (options?.recordUndo === false) {
            setUndoSnapshot(null);
          } else {
            setUndoSnapshot(createUndoSnapshot(previousDoc));
          }
        }

        return saved;
      } catch (caught) {
        if (generationRef.current === generation) {
          setError(toTierAppError(caught));
        }
        throw caught;
      } finally {
        if (generationRef.current === generation) {
          setIsSaving(false);
        }
      }
    },
    [boardId, repository, scopeId],
  );

  const currentDocument = board?.document ?? null;
  const canUndo =
    undoSnapshot !== null &&
    currentDocument !== null &&
    currentDocument.id === undoSnapshot.previousDocument.id &&
    currentDocument.draftRevision === undoSnapshot.expectedDraftRevision;

  return {
    board,
    document: currentDocument,
    localEditCounter,
    canUndo,
    isLoading,
    isSaving,
    error,
    refresh: async () => {
      await loadBoard(scopeId, boardId, generationRef.current);
    },
    renameBoard: (title) => commitDocumentTransform((doc) => renameBoard(doc, title)),
    setDescription: (description) =>
      commitDocumentTransform((doc) => setDescription(doc, description)),
    addTier: (input) => commitDocumentTransform((doc) => addTier(doc, input)),
    renameTier: (tierId, label) => commitDocumentTransform((doc) => renameTier(doc, tierId, label)),
    setTierColor: (tierId, colorKey) =>
      commitDocumentTransform((doc) => setTierColor(doc, tierId, colorKey)),
    moveTier: async (tierId, beforeTierId, expectedEditCounter) => {
      if (
        expectedEditCounter !== undefined &&
        expectedEditCounter !== editCounterRef.current
      ) {
        return null;
      }
      return commitDocumentTransform((doc) => moveTier(doc, tierId, beforeTierId), {
        ...(expectedEditCounter !== undefined ? { expectedEditCounter } : {}),
      });
    },
    removeTier: (tierId) => commitDocumentTransform((doc) => removeTier(doc, tierId)),
    addItems: async (mediaIds) => {
      let batchResult: AddTierItemsResult | null = null;
      await commitDocumentTransform((doc) => {
        const result = addItems(doc, mediaIds);
        batchResult = result;
        return result.document;
      });
      if (batchResult === null) {
        throw new Error('tierLists:errors.addItemsFailed');
      }
      return batchResult;
    },
    moveItem: async (itemId, targetTierId, beforeItemId, expectedEditCounter) => {
      if (
        expectedEditCounter !== undefined &&
        expectedEditCounter !== editCounterRef.current
      ) {
        return null;
      }
      return commitDocumentTransform(
        (doc) => moveItem(doc, itemId, targetTierId, beforeItemId),
        {
          ...(expectedEditCounter !== undefined ? { expectedEditCounter } : {}),
        },
      );
    },
    removeItem: (itemId) => commitDocumentTransform((doc) => removeItem(doc, itemId)),
    applyCanonicalMerge: async (canonicalMap) => {
      let mergeResult: CanonicalMergeResult | null = null;
      await repository.initialize();
      const latest = await repository.getBoard(scopeId, boardId);
      if (latest === null || latest.document === null || latest.isDeleted) {
        return null;
      }
      const computed = applyCanonicalMerge(latest.document, canonicalMap);
      mergeResult = computed;
      if (!computed.changed) {
        return computed;
      }
      await commitDocumentTransform(() => computed.document, { recordUndo: false });
      return mergeResult;
    },
    undoLastEdit: () =>
      commitDocumentTransform((doc) => undoLastLocalEdit(doc, undoSnapshot), {
        recordUndo: false,
      }),
    resolveConflict: async (choice, resolveOptions) => {
      setIsSaving(true);
      setError(null);
      try {
        await repository.initialize();
        const resolved = await repository.resolveConflict(scopeId, boardId, choice, resolveOptions);
        setUndoSnapshot(null);
        setBoard(resolved);
        return resolved;
      } catch (caught) {
        setError(toTierAppError(caught));
        throw caught;
      } finally {
        setIsSaving(false);
      }
    },
    clearError: () => {
      setError(null);
    },
  };
}
