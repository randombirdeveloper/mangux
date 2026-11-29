import { useEffect, useRef } from 'react';
import { subscribeSyncLifecycle } from '@/lib/network/sync-lifecycle';
import { reportTechnicalHealthEvent } from '@/lib/observability';
import type { AppError } from '@/types';
import type { OutboxSyncAdapter } from './outbox';
import type { LibraryRepository } from './repository';
import {
  createDefaultLibraryPullAdapter,
  type LibraryPullAdapter,
} from './supabase-library-pull';
import { createDefaultOutboxSyncAdapter } from './supabase-outbox-adapter';
import { LibrarySyncOrchestrator, type SyncCycleResult } from './sync-orchestrator';
import { useSyncStore } from './sync-store';
import { isGuestScope, type OutboxSummary } from './types';
import {
  notifyLibraryScopeChanged,
  subscribeLibraryScope,
  useLibraryRepository,
} from './use-library';

export interface UseLibrarySyncOptions {
  readonly activeScopeId: string;
  readonly isAuthenticated: boolean;
  readonly onAuthError?: ((error: AppError) => void) | undefined;
  readonly onAccountDeleted?: ((scopeId: string) => void | Promise<void>) | undefined;
  readonly outboxAdapter?: OutboxSyncAdapter | null | undefined;
  readonly pullAdapter?: LibraryPullAdapter | null | undefined;
}

export async function collectAndReportSyncQueueMetrics(
  repository: LibraryRepository,
  scopeId: string,
  nowMs: () => number = () => Date.now(),
): Promise<OutboxSummary> {
  const [summary, pendingItems] = await Promise.all([
    repository.getOutboxSummary(scopeId),
    repository.listOutbox(scopeId, 'pending'),
  ]);
  const currentMs = nowMs();
  let oldestPendingAgeMs = 0;
  for (const item of pendingItems) {
    const createdAtMs = Date.parse(item.createdAt);
    if (Number.isFinite(createdAtMs)) {
      oldestPendingAgeMs = Math.max(oldestPendingAgeMs, Math.max(0, currentMs - createdAtMs));
    }
  }
  reportTechnicalHealthEvent('sync', 'queue_metrics', {
    pendingCount: summary.pendingCount,
    failedCount: summary.failedCount,
    conflictCount: summary.conflictCount,
    oldestPendingAgeMs,
  });
  return summary;
}

export function useLibrarySync(options: UseLibrarySyncOptions): void {
  const repository = useLibraryRepository();
  const orchestratorRef = useRef<LibrarySyncOrchestrator | null>(null);
  const onAuthErrorRef = useRef<((error: AppError) => void) | undefined>(options.onAuthError);
  const onAccountDeletedRef = useRef<((scopeId: string) => void | Promise<void>) | undefined>(
    options.onAccountDeleted,
  );
  const latestScopeRef = useRef<{ readonly scopeId: string; readonly isAuthenticated: boolean }>({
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
    const resolvedOutboxAdapter =
      options.outboxAdapter !== undefined
        ? options.outboxAdapter
        : createDefaultOutboxSyncAdapter();
    const resolvedPullAdapter =
      options.pullAdapter !== undefined
        ? options.pullAdapter
        : createDefaultLibraryPullAdapter();

    let suppressScopeNotification = false;
    let disposed = false;

    const refreshOutboxCounts = async (scopeId: string): Promise<void> => {
      if (disposed || isGuestScope(scopeId)) {
        if (!disposed) {
          useSyncStore.getState().setCounts({
            pendingCount: 0,
            failedCount: 0,
            conflictCount: 0,
          });
        }
        return;
      }
      try {
        const summary = await collectAndReportSyncQueueMetrics(repository, scopeId);
        if (!disposed && latestScopeRef.current.scopeId === scopeId) {
          useSyncStore.getState().setCounts(summary);
        }
      } catch {
        return;
      }
    };

    const handleCycleFinished = (result: SyncCycleResult): void => {
      if (disposed || result.scopeId !== latestScopeRef.current.scopeId) {
        return;
      }
      const store = useSyncStore.getState();
      if (result.status === 'completed') {
        store.setStatus('synced', null);
        store.setLastSyncedAt(new Date().toISOString());
      } else if (result.status === 'offline') {
        store.setStatus('offline', null);
      } else if (result.status === 'networkError' || result.status === 'authError') {
        store.setStatus('error', result.error.messageKey);
      } else if (result.status === 'accountDeleted' || result.status === 'skipped') {
        store.setStatus('idle', null);
      }
      void refreshOutboxCounts(result.scopeId);
    };

    const orchestrator = new LibrarySyncOrchestrator({
      repository,
      outboxAdapter: resolvedOutboxAdapter,
      pullAdapter: resolvedPullAdapter,
      onAuthError: (error) => {
        onAuthErrorRef.current?.(error);
      },
      onAccountDeleted: async (scopeId) => {
        useSyncStore.getState().resetSyncStore();
        await onAccountDeletedRef.current?.(scopeId);
      },
      onSyncStarted: () => {
        if (!disposed) {
          useSyncStore.getState().setStatus('syncing', null);
        }
      },
      onSyncCycleFinished: handleCycleFinished,
      onSyncCompleted: (scopeId) => {
        suppressScopeNotification = true;
        try {
          notifyLibraryScopeChanged(scopeId);
        } finally {
          suppressScopeNotification = false;
        }
        void refreshOutboxCounts(scopeId);
      },
    });

    orchestratorRef.current = orchestrator;
    const manualTrigger = async (): Promise<void> => {
      await orchestrator.triggerFullSync();
    };
    useSyncStore.getState().setTriggerManualSync(manualTrigger);

    orchestrator.setScope(latestScopeRef.current.scopeId, latestScopeRef.current.isAuthenticated);
    void refreshOutboxCounts(latestScopeRef.current.scopeId);

    const unsubscribeLifecycle = subscribeSyncLifecycle({
      onConnectivityChange: (online) => {
        if (online) {
          orchestrator.handleReconnect();
        } else if (!disposed) {
          useSyncStore.getState().setStatus('offline', null);
        }
      },
      onForeground: () => orchestrator.handleForeground(),
    });

    const unsubscribeScope = subscribeLibraryScope((changedScopeId) => {
      void refreshOutboxCounts(changedScopeId);
      if (!suppressScopeNotification) {
        orchestrator.handleLocalMutation(changedScopeId);
      }
    });

    return () => {
      disposed = true;
      unsubscribeLifecycle();
      unsubscribeScope();
      orchestrator.stop();
      if (useSyncStore.getState().triggerManualSync === manualTrigger) {
        useSyncStore.getState().setTriggerManualSync(null);
      }
      if (orchestratorRef.current === orchestrator) {
        orchestratorRef.current = null;
      }
    };
  }, [repository, options.outboxAdapter, options.pullAdapter]);

  useEffect(() => {
    orchestratorRef.current?.setScope(options.activeScopeId, options.isAuthenticated);
    if (!options.isAuthenticated || isGuestScope(options.activeScopeId)) {
      useSyncStore.getState().setStatus('idle', null);
      useSyncStore.getState().setCounts({
        pendingCount: 0,
        failedCount: 0,
        conflictCount: 0,
      });
    } else {
      void collectAndReportSyncQueueMetrics(repository, options.activeScopeId)
        .then((summary) => {
          if (latestScopeRef.current.scopeId === options.activeScopeId) {
            useSyncStore.getState().setCounts(summary);
          }
        })
        .catch(() => undefined);
    }
  }, [repository, options.activeScopeId, options.isAuthenticated]);
}
