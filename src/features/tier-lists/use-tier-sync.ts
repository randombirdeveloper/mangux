import { useCallback, useEffect, useRef, useState } from 'react';
import type { QueryClient } from '@tanstack/react-query';
import { getIsOnline } from '@/lib/network';
import { subscribeSyncLifecycle } from '@/lib/network/sync-lifecycle';
import type { AppError } from '@/types';
import type { TierListsRemotePort } from './repository';
import { TierSyncOrchestrator, type TierSyncCycleResult } from './sync-orchestrator';
import { useTierListsRemotePort, useTierListsRepository } from './tier-list-context';
import type { TierOutboxSummary } from './types';

export type TierSyncStatus = 'idle' | 'syncing' | 'synced' | 'offline' | 'error';

export interface UseTierSyncOptions {
  readonly activeScopeId: string;
  readonly isAuthenticated: boolean;
  readonly remotePort?: TierListsRemotePort | null | undefined;
  readonly queryClient?: QueryClient | undefined;
  readonly isOnline?: (() => boolean) | undefined;
  readonly onAuthError?: ((error: AppError) => void) | undefined;
  readonly onAccountDeleted?: ((scopeId: string) => void | Promise<void>) | undefined;
}

export interface UseTierSyncState {
  readonly syncStatus: TierSyncStatus;
  readonly isSyncing: boolean;
  readonly outboxSummary: TierOutboxSummary;
  readonly lastSyncedAt: string | null;
  readonly error: AppError | null;
  readonly triggerFullSync: () => Promise<TierSyncCycleResult>;
  readonly triggerFlush: () => Promise<TierSyncCycleResult>;
}

const EMPTY_SUMMARY: TierOutboxSummary = {
  pendingCount: 0,
  failedCount: 0,
  conflictCount: 0,
};

export function useTierSync(options: UseTierSyncOptions): UseTierSyncState {
  const repository = useTierListsRepository();
  const contextRemotePort = useTierListsRemotePort();
  const resolvedRemotePort =
    options.remotePort !== undefined ? options.remotePort : contextRemotePort;
  const checkIsOnline = options.isOnline ?? getIsOnline;

  const [syncStatus, setSyncStatus] = useState<TierSyncStatus>('idle');
  const [outboxSummary, setOutboxSummary] = useState<TierOutboxSummary>(EMPTY_SUMMARY);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [error, setError] = useState<AppError | null>(null);

  const orchestratorRef = useRef<TierSyncOrchestrator | null>(null);
  const onAuthErrorRef = useRef(options.onAuthError);
  const onAccountDeletedRef = useRef(options.onAccountDeleted);
  const latestScopeRef = useRef({
    scopeId: options.activeScopeId,
    isAuthenticated: options.isAuthenticated,
  });

  onAuthErrorRef.current = options.onAuthError;
  onAccountDeletedRef.current = options.onAccountDeleted;
  latestScopeRef.current = {
    scopeId: options.activeScopeId,
    isAuthenticated: options.isAuthenticated,
  };

  useEffect(() => {
    let disposed = false;

    const refreshOutboxCounts = async (scopeId: string): Promise<void> => {
      if (disposed || scopeId === 'guest') {
        if (!disposed) {
          setOutboxSummary(EMPTY_SUMMARY);
        }
        return;
      }
      try {
        await repository.initialize();
        const summary = await repository.getOutboxSummary(scopeId);
        if (!disposed && latestScopeRef.current.scopeId === scopeId) {
          setOutboxSummary(summary);
        }
      } catch {
        return;
      }
    };

    const handleCycleFinished = (result: TierSyncCycleResult): void => {
      if (disposed || result.scopeId !== latestScopeRef.current.scopeId) {
        return;
      }
      if (result.status === 'completed') {
        setSyncStatus('synced');
        setLastSyncedAt(new Date().toISOString());
        setError(null);
      } else if (result.status === 'offline') {
        setSyncStatus('offline');
      } else if (result.status === 'networkError' || result.status === 'authError') {
        setSyncStatus('error');
        setError(result.error);
      } else if (result.status === 'accountDeleted' || result.status === 'skipped') {
        setSyncStatus('idle');
      }
      void refreshOutboxCounts(result.scopeId);
    };

    const orchestrator = new TierSyncOrchestrator({
      repository,
      remotePort: resolvedRemotePort,
      ...(options.queryClient !== undefined ? { queryClient: options.queryClient } : {}),
      isOnline: checkIsOnline,
      onAuthError: (authError) => {
        onAuthErrorRef.current?.(authError);
      },
      onAccountDeleted: async (scopeId) => {
        if (!disposed) {
          setOutboxSummary(EMPTY_SUMMARY);
          setSyncStatus('idle');
          setError(null);
        }
        await onAccountDeletedRef.current?.(scopeId);
      },
      onSyncStarted: (scopeId) => {
        if (!disposed && latestScopeRef.current.scopeId === scopeId) {
          setSyncStatus('syncing');
        }
      },
      onSyncCycleFinished: handleCycleFinished,
      onSyncCompleted: (scopeId) => {
        void refreshOutboxCounts(scopeId);
      },
    });

    orchestratorRef.current = orchestrator;
    orchestrator.setScope(latestScopeRef.current.scopeId, latestScopeRef.current.isAuthenticated);
    void refreshOutboxCounts(latestScopeRef.current.scopeId);

    const unsubscribeLifecycle = subscribeSyncLifecycle({
      onConnectivityChange: (online) => {
        if (online) {
          orchestrator.handleReconnect();
        } else if (!disposed) {
          setSyncStatus('offline');
        }
      },
      onForeground: () => orchestrator.handleForeground(),
    });

    const unsubscribeScope = repository.subscribeScope((changedScopeId, source) => {
      if (changedScopeId === latestScopeRef.current.scopeId) {
        void refreshOutboxCounts(changedScopeId);
        if (source === 'local') {
          orchestrator.handleLocalMutation(changedScopeId);
        }
      }
    });

    return () => {
      disposed = true;
      unsubscribeLifecycle();
      unsubscribeScope();
      orchestrator.stop();
      if (orchestratorRef.current === orchestrator) {
        orchestratorRef.current = null;
      }
    };
  }, [checkIsOnline, options.queryClient, repository, resolvedRemotePort]);

  useEffect(() => {
    orchestratorRef.current?.setScope(options.activeScopeId, options.isAuthenticated);
    setError(null);
    if (!options.isAuthenticated || options.activeScopeId === 'guest') {
      setSyncStatus('idle');
      setOutboxSummary(EMPTY_SUMMARY);
    } else {
      void repository
        .initialize()
        .then(() => repository.getOutboxSummary(options.activeScopeId))
        .then((summary) => {
          if (latestScopeRef.current.scopeId === options.activeScopeId) {
            setOutboxSummary(summary);
          }
        })
        .catch(() => undefined);
    }
  }, [options.activeScopeId, options.isAuthenticated, repository]);

  const triggerFullSync = useCallback(async (): Promise<TierSyncCycleResult> => {
    if (orchestratorRef.current === null) {
      return { status: 'skipped', scopeId: options.activeScopeId };
    }
    return orchestratorRef.current.triggerFullSync();
  }, [options.activeScopeId]);

  const triggerFlush = useCallback(async (): Promise<TierSyncCycleResult> => {
    if (orchestratorRef.current === null) {
      return { status: 'skipped', scopeId: options.activeScopeId };
    }
    return orchestratorRef.current.triggerFlush();
  }, [options.activeScopeId]);

  return {
    syncStatus,
    isSyncing: syncStatus === 'syncing',
    outboxSummary,
    lastSyncedAt,
    error,
    triggerFullSync,
    triggerFlush,
  };
}
