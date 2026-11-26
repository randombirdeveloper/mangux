import { useEffect, useRef } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { subscribeConnectivity } from '@/lib/network';
import type { AppError } from '@/types';
import type { OutboxSyncAdapter } from './outbox';
import {
  createDefaultLibraryPullAdapter,
  type LibraryPullAdapter,
} from './supabase-library-pull';
import { createDefaultOutboxSyncAdapter } from './supabase-outbox-adapter';
import { LibrarySyncOrchestrator } from './sync-orchestrator';
import {
  notifyLibraryScopeChanged,
  subscribeLibraryScope,
  useLibraryRepository,
} from './use-library';

export interface UseLibrarySyncOptions {
  readonly activeScopeId: string;
  readonly isAuthenticated: boolean;
  readonly onAuthError?: ((error: AppError) => void) | undefined;
  readonly outboxAdapter?: OutboxSyncAdapter | null | undefined;
  readonly pullAdapter?: LibraryPullAdapter | null | undefined;
}

export function useLibrarySync(options: UseLibrarySyncOptions): void {
  const repository = useLibraryRepository();
  const orchestratorRef = useRef<LibrarySyncOrchestrator | null>(null);
  const onAuthErrorRef = useRef<((error: AppError) => void) | undefined>(options.onAuthError);
  const latestScopeRef = useRef<{ readonly scopeId: string; readonly isAuthenticated: boolean }>({
    scopeId: options.activeScopeId,
    isAuthenticated: options.isAuthenticated,
  });

  onAuthErrorRef.current = options.onAuthError;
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

    const orchestrator = new LibrarySyncOrchestrator({
      repository,
      outboxAdapter: resolvedOutboxAdapter,
      pullAdapter: resolvedPullAdapter,
      onAuthError: (error) => {
        onAuthErrorRef.current?.(error);
      },
      onSyncCompleted: (scopeId) => {
        suppressScopeNotification = true;
        try {
          notifyLibraryScopeChanged(scopeId);
        } finally {
          suppressScopeNotification = false;
        }
      },
    });

    orchestratorRef.current = orchestrator;
    orchestrator.setScope(latestScopeRef.current.scopeId, latestScopeRef.current.isAuthenticated);

    const unsubscribeConnectivity = subscribeConnectivity((online) => {
      if (online) {
        orchestrator.handleReconnect();
      }
    });

    const appStateSubscription = AppState.addEventListener(
      'change',
      (nextState: AppStateStatus) => {
        if (nextState === 'active') {
          orchestrator.handleForeground();
        }
      },
    );

    const unsubscribeScope = subscribeLibraryScope((changedScopeId) => {
      if (!suppressScopeNotification) {
        orchestrator.handleLocalMutation(changedScopeId);
      }
    });

    return () => {
      unsubscribeConnectivity();
      appStateSubscription.remove();
      unsubscribeScope();
      orchestrator.stop();
      if (orchestratorRef.current === orchestrator) {
        orchestratorRef.current = null;
      }
    };
  }, [repository, options.outboxAdapter, options.pullAdapter]);

  useEffect(() => {
    orchestratorRef.current?.setScope(options.activeScopeId, options.isAuthenticated);
  }, [options.activeScopeId, options.isAuthenticated]);
}
