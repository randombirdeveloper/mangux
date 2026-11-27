import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { useQuery, type QueryClient } from '@tanstack/react-query';
import { getIsOnline, subscribeConnectivity } from '@/lib/network';
import { appQueryClient } from '@/lib/query';
import { createUuid, isValidUuid } from '@/lib/storage';
import { createAppError, type AppError } from '@/types';
import type {
  PublicTierBlockResult,
  PublicTierBoardLookupResult,
  PublicTierReportResult,
  TierListsRemotePort,
} from './repository';
import {
  toTierAppError,
  usePublicTierBoardPort,
  useTierListsRemotePort,
  useTierListsRepository,
} from './tier-list-context';
import type {
  PublicTierBoardDto,
  TierBoardKind,
  TierBoardRecord,
  TierReportReasonCode,
} from './types';

const PUBLIC_REVALIDATION_INTERVAL_MS = 30_000;

export function getPublicTierBoardQueryKey(
  kind: TierBoardKind,
  shareId: string,
): readonly ['publicTierBoard', TierBoardKind, string] {
  return ['publicTierBoard', kind, shareId];
}

export interface UsePublicTierBoardOptions {
  readonly enabled?: boolean;
  readonly isOnline?: (() => boolean) | undefined;
  readonly queryClient?: QueryClient | undefined;
  readonly remotePort?: TierListsRemotePort | null | undefined;
}

export interface ClonePublicTemplateOptions {
  readonly scopeId: string;
  readonly newBoardId?: string;
}

export interface UsePublicTierBoardState {
  readonly board: PublicTierBoardDto | null;
  readonly status: 'loading' | 'found' | 'notFound' | 'offline' | 'error';
  readonly isLoading: boolean;
  readonly isFetching: boolean;
  readonly isCloning: boolean;
  readonly isSubmittingModeration: boolean;
  readonly isAuthorBlocked: boolean;
  readonly error: AppError | null;
  readonly refresh: () => Promise<void>;
  readonly cloneTemplate: (options: ClonePublicTemplateOptions) => Promise<TierBoardRecord>;
  readonly reportBoard: (reasonCode: TierReportReasonCode) => Promise<PublicTierReportResult>;
  readonly blockAuthor: () => Promise<PublicTierBlockResult>;
}

export function usePublicTierBoard(
  kind: TierBoardKind,
  shareId: string,
  options: UsePublicTierBoardOptions = {},
): UsePublicTierBoardState {
  const publicPort = usePublicTierBoardPort();
  const repository = useTierListsRepository();
  const contextRemotePort = useTierListsRemotePort();
  const remotePort = options.remotePort !== undefined ? options.remotePort : contextRemotePort;
  const queryClient = options.queryClient ?? appQueryClient;
  const checkIsOnline = options.isOnline ?? getIsOnline;

  const [online, setOnline] = useState<boolean>(() => checkIsOnline());
  const [isCloning, setIsCloning] = useState(false);
  const [isSubmittingModeration, setIsSubmittingModeration] = useState(false);
  const [isAuthorBlocked, setIsAuthorBlocked] = useState(false);
  const [cloneError, setCloneError] = useState<AppError | null>(null);
  const cloneAttemptRef = useRef<{
    readonly key: string;
    readonly operationId: string;
    readonly newBoardId: string;
  } | null>(null);

  const normalizedShareId = shareId.trim();
  const hasValidShareId = isValidUuid(normalizedShareId);
  const enabled = (options.enabled ?? true) && hasValidShareId && online;
  const queryKey = getPublicTierBoardQueryKey(kind, normalizedShareId);

  useEffect(() => {
    const unsubscribe = subscribeConnectivity((nextOnline) => {
      setOnline(nextOnline);
      if (!nextOnline) {
        queryClient.removeQueries({ queryKey });
      }
    });
    return unsubscribe;
  }, [queryClient, queryKey]);

  const query = useQuery<PublicTierBoardLookupResult, AppError>({
    queryKey,
    enabled,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchInterval: enabled ? PUBLIC_REVALIDATION_INTERVAL_MS : false,
    queryFn: async ({ signal }) => {
      const result = await publicPort.fetchPublicBoard(kind, normalizedShareId, signal);
      if (result.status === 'notFound') {
        queryClient.removeQueries({ queryKey });
      }
      return result;
    },
  }, queryClient);

  useEffect(() => {
    if (!enabled) {
      return;
    }
    const subscription = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState === 'active' && checkIsOnline()) {
        void query.refetch();
      }
    });
    return () => {
      subscription.remove();
    };
  }, [checkIsOnline, enabled, query]);

  const refresh = useCallback(async () => {
    if (!checkIsOnline()) {
      setOnline(false);
      queryClient.removeQueries({ queryKey });
      return;
    }
    await query.refetch();
  }, [checkIsOnline, query, queryClient, queryKey]);

  const data = query.data;
  const board = online && data !== undefined && data.status === 'found' ? data.board : null;

  const cloneTemplate = useCallback(
    async (cloneOptions: ClonePublicTemplateOptions): Promise<TierBoardRecord> => {
      if (board === null || board.kind !== 'template' || board.copyVersion === null) {
        const unavailable = createAppError({
          kind: 'notFound',
          messageKey: 'tierLists:errors.templateUnavailable',
          retryable: false,
        });
        setCloneError(unavailable);
        throw new Error(unavailable.messageKey);
      }
      if (cloneOptions.scopeId === 'guest') {
        const authErr = createAppError({
          kind: 'reauthRequired',
          messageKey: 'tierLists:errors.authRequiredForClone',
          retryable: false,
        });
        setCloneError(authErr);
        throw new Error(authErr.messageKey);
      }
      if (!checkIsOnline() || remotePort === null) {
        const netErr = createAppError({
          kind: 'network',
          messageKey: 'errors:network',
          retryable: true,
        });
        setCloneError(netErr);
        throw new Error(netErr.messageKey);
      }

      setIsCloning(true);
      setCloneError(null);
      const attemptKey = `${cloneOptions.scopeId}:${board.shareId}:${board.copyVersion}`;
      const existingAttempt = cloneAttemptRef.current;
      const operationId =
        existingAttempt !== null && existingAttempt.key === attemptKey
          ? existingAttempt.operationId
          : createUuid();
      const newBoardId =
        existingAttempt !== null && existingAttempt.key === attemptKey
          ? existingAttempt.newBoardId
          : (cloneOptions.newBoardId ?? createUuid());
      cloneAttemptRef.current = { key: attemptKey, operationId, newBoardId };

      try {
        await repository.initialize();
        const result = await remotePort.clonePublicTemplate({
          scopeId: cloneOptions.scopeId,
          operationId,
          shareId: board.shareId,
          copyVersion: board.copyVersion,
          newBoardId,
        });

        if (result.status === 'applied') {
          cloneAttemptRef.current = null;
          return await repository.applyServerBoardDetail(cloneOptions.scopeId, result.board);
        }

        if (result.status !== 'aborted' && result.status !== 'accountDeleted') {
          if (result.status === 'rejected') {
            cloneAttemptRef.current = null;
          }
          setCloneError(result.error);
          throw new Error(result.error.messageKey);
        }
        throw new Error('tierLists:errors.unavailable');
      } catch (caught) {
        setCloneError((prev) => prev ?? toTierAppError(caught));
        throw caught;
      } finally {
        setIsCloning(false);
      }
    },
    [board, checkIsOnline, remotePort, repository],
  );

  const reportBoard = useCallback(
    async (reasonCode: TierReportReasonCode): Promise<PublicTierReportResult> => {
      if (!hasValidShareId || !checkIsOnline()) {
        return {
          status: 'error',
          error: createAppError({
            kind: 'network',
            messageKey: 'errors:network',
            retryable: true,
          }),
        };
      }
      if (publicPort.reportPublicBoard === undefined) {
        return {
          status: 'error',
          error: createAppError({
            kind: 'network',
            messageKey: 'tierLists:errors.unavailable',
            retryable: true,
          }),
        };
      }
      setIsSubmittingModeration(true);
      try {
        return await publicPort.reportPublicBoard({
          shareId: normalizedShareId,
          reasonCode,
          operationId: createUuid(),
        });
      } finally {
        setIsSubmittingModeration(false);
      }
    },
    [checkIsOnline, hasValidShareId, normalizedShareId, publicPort],
  );

  const blockAuthor = useCallback(async (): Promise<PublicTierBlockResult> => {
    if (!hasValidShareId || !checkIsOnline()) {
      return {
        status: 'error',
        error: createAppError({
          kind: 'network',
          messageKey: 'errors:network',
          retryable: true,
        }),
      };
    }
    if (publicPort.blockAuthorByShare === undefined) {
      return {
        status: 'error',
        error: createAppError({
          kind: 'network',
          messageKey: 'tierLists:errors.unavailable',
          retryable: true,
        }),
      };
    }
    setIsSubmittingModeration(true);
    try {
      const result = await publicPort.blockAuthorByShare(normalizedShareId);
      if (result.status === 'blocked') {
        setIsAuthorBlocked(true);
        queryClient.removeQueries({ queryKey });
      }
      return result;
    } finally {
      setIsSubmittingModeration(false);
    }
  }, [checkIsOnline, hasValidShareId, normalizedShareId, publicPort, queryClient, queryKey]);

  let resolvedStatus: UsePublicTierBoardState['status'] = 'loading';
  let resolvedError: AppError | null = cloneError;

  if (!hasValidShareId || isAuthorBlocked) {
    resolvedStatus = 'notFound';
  } else if (!online) {
    resolvedStatus = 'offline';
  } else if (query.isLoading) {
    resolvedStatus = 'loading';
  } else if (data?.status === 'found') {
    resolvedStatus = 'found';
  } else if (data?.status === 'notFound') {
    resolvedStatus = 'notFound';
  } else if (data?.status === 'rateLimited' || data?.status === 'error') {
    resolvedStatus = 'error';
    resolvedError = data.error;
  } else if (query.error !== null) {
    resolvedStatus = 'error';
    resolvedError = query.error;
  }

  return {
    board: isAuthorBlocked ? null : board,
    status: resolvedStatus,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isCloning,
    isSubmittingModeration,
    isAuthorBlocked,
    error: resolvedError,
    refresh,
    cloneTemplate,
    reportBoard,
    blockAuthor,
  };
}
