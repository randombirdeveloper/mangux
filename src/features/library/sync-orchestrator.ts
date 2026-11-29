import type { QueryClient } from '@tanstack/react-query';
import { getIsOnline } from '@/lib/network';
import { reportError, reportTechnicalHealthEvent } from '@/lib/observability';
import { appQueryClient, clearScopedQueryCache } from '@/lib/query';
import { createAppError, type AppError } from '@/types';
import { flushOutbox, type FlushOutboxResult, type OutboxSyncAdapter } from './outbox';
import type { LibraryRepository } from './repository';
import {
  pullAccountSnapshot,
  type LibraryPullAdapter,
  type PullAccountSnapshotResult,
} from './supabase-library-pull';
import { GUEST_SCOPE_ID, isGuestScope } from './types';

export interface ComputeSyncBackoffOptions {
  readonly baseMs?: number;
  readonly maxMs?: number;
  readonly jitterRatio?: number;
  readonly random?: () => number;
}

export function computeSyncBackoffMs(
  failureAttempt: number,
  options: ComputeSyncBackoffOptions = {},
): number {
  const baseMs = options.baseMs ?? 1000;
  const maxMs = options.maxMs ?? 60_000;
  const jitterRatio = options.jitterRatio ?? 0.15;
  const random = options.random ?? Math.random;

  const exponent = Math.max(0, failureAttempt - 1);
  const raw = Math.min(maxMs, baseMs * Math.pow(2, exponent));
  const jitterFraction = Math.max(0, Math.min(1, random()));
  const jitter = raw * jitterRatio * jitterFraction;
  return Math.min(maxMs, Math.round(raw + jitter));
}

export interface SyncTriggerOptions {
  readonly pull?: boolean;
  readonly flush?: boolean;
}

export type SyncCycleResult =
  | {
      readonly status: 'completed';
      readonly scopeId: string;
      readonly flushResult: FlushOutboxResult | null;
      readonly pullResult: PullAccountSnapshotResult | null;
    }
  | {
      readonly status: 'skipped' | 'offline' | 'aborted';
      readonly scopeId: string;
    }
  | {
      readonly status: 'authError';
      readonly scopeId: string;
      readonly error: AppError;
    }
  | {
      readonly status: 'accountDeleted';
      readonly kind: 'accountDeleted';
      readonly scopeId: string;
    }
  | {
      readonly status: 'networkError';
      readonly scopeId: string;
      readonly error: AppError;
      readonly nextRetryMs: number | null;
    };

export interface LibrarySyncOrchestratorOptions {
  readonly repository: LibraryRepository;
  readonly outboxAdapter: OutboxSyncAdapter | null;
  readonly pullAdapter: LibraryPullAdapter | null;
  readonly queryClient?: QueryClient | undefined;
  readonly onAuthError?: ((error: AppError) => void) | undefined;
  readonly onAccountDeleted?: ((scopeId: string) => void | Promise<void>) | undefined;
  readonly onSyncCompleted?: ((scopeId: string) => void) | undefined;
  readonly onSyncStarted?: ((scopeId: string) => void) | undefined;
  readonly onSyncCycleFinished?: ((result: SyncCycleResult) => void) | undefined;
  readonly isOnline?: (() => boolean) | undefined;
  readonly baseBackoffMs?: number | undefined;
  readonly maxBackoffMs?: number | undefined;
  readonly jitterRatio?: number | undefined;
  readonly random?: (() => number) | undefined;
  readonly setTimeoutFn?: ((callback: () => void, ms: number) => ReturnType<typeof setTimeout>) | undefined;
  readonly clearTimeoutFn?: ((handle: ReturnType<typeof setTimeout>) => void) | undefined;
  readonly nowMs?: (() => number) | undefined;
}

export class LibrarySyncOrchestrator {
  private readonly repository: LibraryRepository;
  private readonly outboxAdapter: OutboxSyncAdapter | null;
  private readonly pullAdapter: LibraryPullAdapter | null;
  private readonly queryClient: QueryClient;
  private readonly onAuthError: ((error: AppError) => void) | undefined;
  private readonly onAccountDeleted: ((scopeId: string) => void | Promise<void>) | undefined;
  private readonly onSyncCompleted: ((scopeId: string) => void) | undefined;
  private readonly onSyncStarted: ((scopeId: string) => void) | undefined;
  private readonly onSyncCycleFinished: ((result: SyncCycleResult) => void) | undefined;
  private readonly isOnline: () => boolean;
  private readonly baseBackoffMs: number;
  private readonly maxBackoffMs: number;
  private readonly jitterRatio: number;
  private readonly random: () => number;
  private readonly setTimeoutFn: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>;
  private readonly clearTimeoutFn: (handle: ReturnType<typeof setTimeout>) => void;
  private readonly nowMs: () => number;

  private activeScopeId = GUEST_SCOPE_ID;
  private isAuthenticated = false;
  private stopped = false;
  private authHalted = false;
  private scopeGeneration = 0;
  private failureCount = 0;
  private currentAbortController: AbortController | null = null;
  private inFlightPromise: Promise<SyncCycleResult> | null = null;
  private inFlightScopeId: string | null = null;
  private pendingFlush = false;
  private pendingPull = false;
  private backoffTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: LibrarySyncOrchestratorOptions) {
    this.repository = options.repository;
    this.outboxAdapter = options.outboxAdapter;
    this.pullAdapter = options.pullAdapter;
    this.queryClient = options.queryClient ?? appQueryClient;
    this.onAuthError = options.onAuthError;
    this.onAccountDeleted = options.onAccountDeleted;
    this.onSyncCompleted = options.onSyncCompleted;
    this.onSyncStarted = options.onSyncStarted;
    this.onSyncCycleFinished = options.onSyncCycleFinished;
    this.isOnline = options.isOnline ?? getIsOnline;
    this.baseBackoffMs = options.baseBackoffMs ?? 1000;
    this.maxBackoffMs = options.maxBackoffMs ?? 60_000;
    this.jitterRatio = options.jitterRatio ?? 0.15;
    this.random = options.random ?? Math.random;
    this.setTimeoutFn = options.setTimeoutFn ?? ((cb, ms) => setTimeout(cb, ms));
    this.clearTimeoutFn = options.clearTimeoutFn ?? ((handle) => clearTimeout(handle));
    this.nowMs = options.nowMs ?? (() => Date.now());
  }

  public getActiveScopeId(): string {
    return this.activeScopeId;
  }

  public getFailureCount(): number {
    return this.failureCount;
  }

  public isSyncInFlight(): boolean {
    return this.inFlightPromise !== null;
  }

  public setScope(scopeId: string, isAuthenticated: boolean): void {
    if (this.stopped) {
      return;
    }
    if (scopeId === this.activeScopeId && isAuthenticated === this.isAuthenticated) {
      return;
    }

    this.clearBackoffTimer();
    this.abortActiveFlight();
    this.scopeGeneration += 1;
    this.failureCount = 0;
    this.authHalted = false;
    this.pendingFlush = false;
    this.pendingPull = false;
    this.inFlightPromise = null;
    this.inFlightScopeId = null;
    this.activeScopeId = scopeId;
    this.isAuthenticated = isAuthenticated;

    if (isAuthenticated && !isGuestScope(scopeId)) {
      void this.syncNow({ pull: true, flush: true });
    }
  }

  public stop(): void {
    this.stopped = true;
    this.clearBackoffTimer();
    this.abortActiveFlight();
    this.scopeGeneration += 1;
    this.pendingFlush = false;
    this.pendingPull = false;
    this.inFlightPromise = null;
    this.inFlightScopeId = null;
  }

  public triggerFlush(): Promise<SyncCycleResult> {
    return this.syncNow({ pull: false, flush: true });
  }

  public triggerFullSync(): Promise<SyncCycleResult> {
    return this.syncNow({ pull: true, flush: true });
  }

  public handleReconnect(): void {
    if (this.stopped || !this.isAuthenticated || isGuestScope(this.activeScopeId) || this.authHalted) {
      return;
    }
    this.clearBackoffTimer();
    this.failureCount = 0;
    void this.syncNow({ pull: true, flush: true });
  }

  public handleForeground(): void {
    if (
      this.stopped ||
      !this.isAuthenticated ||
      isGuestScope(this.activeScopeId) ||
      this.authHalted ||
      !this.isOnline()
    ) {
      return;
    }
    void this.syncNow({ pull: true, flush: true });
  }

  public handleLocalMutation(scopeId: string): void {
    if (
      this.stopped ||
      scopeId !== this.activeScopeId ||
      !this.isAuthenticated ||
      isGuestScope(scopeId) ||
      this.authHalted
    ) {
      return;
    }
    void this.syncNow({ pull: false, flush: true });
  }

  public syncNow(options: SyncTriggerOptions = { pull: true, flush: true }): Promise<SyncCycleResult> {
    const targetScopeId = this.activeScopeId;
    const wantPull = options.pull ?? false;
    const wantFlush = options.flush ?? true;

    if (this.stopped || !this.isAuthenticated || isGuestScope(targetScopeId) || this.authHalted) {
      const skippedResult: SyncCycleResult = { status: 'skipped', scopeId: targetScopeId };
      this.onSyncCycleFinished?.(skippedResult);
      return Promise.resolve(skippedResult);
    }

    if (!this.isOnline()) {
      const offlineResult: SyncCycleResult = { status: 'offline', scopeId: targetScopeId };
      this.onSyncCycleFinished?.(offlineResult);
      return Promise.resolve(offlineResult);
    }

    if (this.inFlightPromise !== null && this.inFlightScopeId === targetScopeId) {
      if (wantFlush) {
        this.pendingFlush = true;
      }
      if (wantPull) {
        this.pendingPull = true;
      }
      return this.inFlightPromise;
    }

    this.clearBackoffTimer();
    const generation = this.scopeGeneration;
    const controller = new AbortController();
    this.currentAbortController = controller;
    this.inFlightScopeId = targetScopeId;

    const flight = this.executeCycle(targetScopeId, generation, controller, {
      pull: wantPull,
      flush: wantFlush,
    }).finally(() => {
      if (this.scopeGeneration === generation) {
        if (this.currentAbortController === controller) {
          this.currentAbortController = null;
        }
        this.inFlightPromise = null;
        this.inFlightScopeId = null;

        const rerunFlush = this.pendingFlush;
        const rerunPull = this.pendingPull;
        this.pendingFlush = false;
        this.pendingPull = false;

        if (
          (rerunFlush || rerunPull) &&
          !this.stopped &&
          !this.authHalted &&
          this.isAuthenticated &&
          !isGuestScope(this.activeScopeId) &&
          this.isOnline() &&
          this.failureCount === 0
        ) {
          void this.syncNow({ pull: rerunPull, flush: rerunFlush });
        }
      }
    });

    this.inFlightPromise = flight;
    return flight;
  }

  private async executeCycle(
    scopeId: string,
    generation: number,
    controller: AbortController,
    options: { readonly pull: boolean; readonly flush: boolean },
  ): Promise<SyncCycleResult> {
    const isStale = (): boolean =>
      this.stopped ||
      controller.signal.aborted ||
      generation !== this.scopeGeneration ||
      scopeId !== this.activeScopeId;

    if (isStale()) {
      const abortedResult: SyncCycleResult = { status: 'aborted', scopeId };
      this.onSyncCycleFinished?.(abortedResult);
      return abortedResult;
    }

    const cycleStartedAtMs = this.nowMs();
    this.onSyncStarted?.(scopeId);

    let flushResult: FlushOutboxResult | null = null;
    let pullResult: PullAccountSnapshotResult | null = null;
    let changedLocalData = false;

    if (options.flush && this.outboxAdapter !== null) {
      flushResult = await flushOutbox(this.repository, scopeId, this.outboxAdapter, {
        signal: controller.signal,
      });

      if (isStale() || flushResult.stoppedReason === 'aborted') {
        return this.finalizeCycle(
          { status: 'aborted', scopeId },
          cycleStartedAtMs,
          flushResult,
        );
      }

      if (
        flushResult.acceptedCount > 0 ||
        flushResult.conflictCount > 0 ||
        flushResult.failedCount > 0
      ) {
        changedLocalData = true;
      }

      if (flushResult.stoppedReason === 'accountDeleted') {
        const deletedResult = await this.handleAccountDeletion(scopeId);
        return this.finalizeCycle(deletedResult, cycleStartedAtMs, flushResult);
      }

      if (flushResult.stoppedReason === 'authError') {
        if (changedLocalData) {
          this.onSyncCompleted?.(scopeId);
        }
        const authError = createAppError({
          kind: 'reauthRequired',
          messageKey: 'errors:reauthRequired',
          retryable: false,
        });
        this.handleAuthFailure(authError);
        return this.finalizeCycle(
          { status: 'authError', scopeId, error: authError },
          cycleStartedAtMs,
          flushResult,
        );
      }

      if (flushResult.stoppedReason === 'networkError') {
        if (changedLocalData) {
          this.onSyncCompleted?.(scopeId);
        }
        const networkError = createAppError({
          kind: 'network',
          messageKey: 'errors:network',
          retryable: true,
        });
        const nextRetryMs = this.scheduleRetry(generation, {
          pull: options.pull,
          flush: true,
        });
        return this.finalizeCycle(
          {
            status: 'networkError',
            scopeId,
            error: networkError,
            nextRetryMs,
          },
          cycleStartedAtMs,
          flushResult,
        );
      }
    }

    if (options.pull && this.pullAdapter !== null) {
      pullResult = await pullAccountSnapshot(
        this.repository,
        scopeId,
        this.pullAdapter,
        controller.signal,
      );

      if (isStale() || pullResult.status === 'aborted') {
        return this.finalizeCycle(
          { status: 'aborted', scopeId },
          cycleStartedAtMs,
          flushResult,
        );
      }

      if (pullResult.status === 'accountDeleted') {
        const deletedResult = await this.handleAccountDeletion(scopeId);
        return this.finalizeCycle(deletedResult, cycleStartedAtMs, flushResult);
      }

      if (pullResult.status === 'authError') {
        if (changedLocalData) {
          this.onSyncCompleted?.(scopeId);
        }
        this.handleAuthFailure(pullResult.error);
        return this.finalizeCycle(
          { status: 'authError', scopeId, error: pullResult.error },
          cycleStartedAtMs,
          flushResult,
        );
      }

      if (pullResult.status === 'networkError') {
        if (changedLocalData) {
          this.onSyncCompleted?.(scopeId);
        }
        const nextRetryMs = this.scheduleRetry(generation, {
          pull: true,
          flush: options.flush,
        });
        return this.finalizeCycle(
          {
            status: 'networkError',
            scopeId,
            error: pullResult.error,
            nextRetryMs,
          },
          cycleStartedAtMs,
          flushResult,
        );
      }

      if (
        pullResult.status === 'applied' &&
        (pullResult.appliedEntryCount > 0 ||
          pullResult.appliedUnitCount > 0 ||
          (pullResult.deletedEntryCount ?? 0) > 0)
      ) {
        changedLocalData = true;
      }
    }

    this.failureCount = 0;
    if (changedLocalData) {
      this.onSyncCompleted?.(scopeId);
    }

    return this.finalizeCycle(
      {
        status: 'completed',
        scopeId,
        flushResult,
        pullResult,
      },
      cycleStartedAtMs,
      flushResult,
    );
  }

  private finalizeCycle(
    result: SyncCycleResult,
    cycleStartedAtMs: number,
    flushResult: FlushOutboxResult | null,
  ): SyncCycleResult {
    const durationMs = Math.max(0, this.nowMs() - cycleStartedAtMs);
    reportTechnicalHealthEvent('sync', 'cycle_completed', {
      status: result.status,
      durationMs,
      failureCount: this.failureCount,
      conflictCount: flushResult?.conflictCount ?? 0,
      failedCount: flushResult?.failedCount ?? 0,
    });
    if (result.status === 'authError' || result.status === 'networkError') {
      reportError('sync.cycle', result.error, {
        status: result.status,
        errorKind: result.error.kind,
      });
    }
    this.onSyncCycleFinished?.(result);
    return result;
  }

  private async handleAccountDeletion(scopeId: string): Promise<SyncCycleResult> {
    this.authHalted = true;
    this.failureCount = 0;
    this.pendingFlush = false;
    this.pendingPull = false;
    this.clearBackoffTimer();
    await this.repository.purgeScopeData(scopeId);
    await clearScopedQueryCache(this.queryClient);
    await this.onAccountDeleted?.(scopeId);
    return {
      status: 'accountDeleted',
      kind: 'accountDeleted',
      scopeId,
    };
  }

  private handleAuthFailure(error: AppError): void {
    this.authHalted = true;
    this.failureCount = 0;
    this.pendingFlush = false;
    this.pendingPull = false;
    this.clearBackoffTimer();
    this.onAuthError?.(error);
  }

  private scheduleRetry(
    generation: number,
    options: { readonly pull: boolean; readonly flush: boolean },
  ): number | null {
    if (
      this.stopped ||
      this.authHalted ||
      generation !== this.scopeGeneration ||
      !this.isOnline() ||
      !this.isAuthenticated ||
      isGuestScope(this.activeScopeId)
    ) {
      return null;
    }

    this.failureCount += 1;
    const delayMs = computeSyncBackoffMs(this.failureCount, {
      baseMs: this.baseBackoffMs,
      maxMs: this.maxBackoffMs,
      jitterRatio: this.jitterRatio,
      random: this.random,
    });

    this.clearBackoffTimer();
    this.backoffTimer = this.setTimeoutFn(() => {
      this.backoffTimer = null;
      if (this.stopped || generation !== this.scopeGeneration || this.authHalted) {
        return;
      }
      void this.syncNow(options);
    }, delayMs);

    return delayMs;
  }

  private abortActiveFlight(): void {
    if (this.currentAbortController !== null) {
      this.currentAbortController.abort();
      this.currentAbortController = null;
    }
  }

  private clearBackoffTimer(): void {
    if (this.backoffTimer !== null) {
      this.clearTimeoutFn(this.backoffTimer);
      this.backoffTimer = null;
    }
  }
}
