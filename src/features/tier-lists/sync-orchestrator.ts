import type { QueryClient } from '@tanstack/react-query';
import { getIsOnline } from '@/lib/network';
import { appQueryClient, clearScopedQueryCache } from '@/lib/query';
import type { AppError } from '@/types';
import type { TierListsRepository, TierListsRemotePort } from './repository';
import type { TierBoardManifestEntry, TierServerSnapshot } from './types';

const TIER_GUEST_SCOPE_ID = 'guest';
const MAX_DETAIL_CONSISTENCY_ATTEMPTS = 2;

export interface ComputeTierSyncBackoffOptions {
  readonly baseMs?: number;
  readonly maxMs?: number;
  readonly jitterRatio?: number;
  readonly random?: () => number;
}

export function computeTierSyncBackoffMs(
  failureAttempt: number,
  options: ComputeTierSyncBackoffOptions = {},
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

export interface TierSyncTriggerOptions {
  readonly pull?: boolean;
  readonly flush?: boolean;
  readonly ignoreNextAttemptAt?: boolean;
}

export type TierSyncCycleResult =
  | {
      readonly status: 'completed';
      readonly scopeId: string;
      readonly flushedCount: number;
      readonly conflictCount: number;
      readonly pulledCount: number;
      readonly deletedCount: number;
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
      readonly scopeId: string;
    }
  | {
      readonly status: 'networkError';
      readonly scopeId: string;
      readonly error: AppError;
      readonly nextRetryMs: number | null;
    };

export interface TierSyncOrchestratorOptions {
  readonly repository: TierListsRepository;
  readonly remotePort: TierListsRemotePort | null;
  readonly queryClient?: QueryClient | undefined;
  readonly onAuthError?: ((error: AppError) => void) | undefined;
  readonly onAccountDeleted?: ((scopeId: string) => void | Promise<void>) | undefined;
  readonly onSyncStarted?: ((scopeId: string) => void) | undefined;
  readonly onSyncCompleted?: ((scopeId: string) => void) | undefined;
  readonly onSyncCycleFinished?: ((result: TierSyncCycleResult) => void) | undefined;
  readonly isOnline?: (() => boolean) | undefined;
  readonly nowMs?: (() => number) | undefined;
  readonly baseBackoffMs?: number | undefined;
  readonly maxBackoffMs?: number | undefined;
  readonly jitterRatio?: number | undefined;
  readonly random?: (() => number) | undefined;
  readonly setTimeoutFn?: ((callback: () => void, ms: number) => ReturnType<typeof setTimeout>) | undefined;
  readonly clearTimeoutFn?: ((handle: ReturnType<typeof setTimeout>) => void) | undefined;
}

export class TierSyncOrchestrator {
  private readonly repository: TierListsRepository;
  private readonly remotePort: TierListsRemotePort | null;
  private readonly queryClient: QueryClient;
  private readonly onAuthError: ((error: AppError) => void) | undefined;
  private readonly onAccountDeleted: ((scopeId: string) => void | Promise<void>) | undefined;
  private readonly onSyncStarted: ((scopeId: string) => void) | undefined;
  private readonly onSyncCompleted: ((scopeId: string) => void) | undefined;
  private readonly onSyncCycleFinished: ((result: TierSyncCycleResult) => void) | undefined;
  private readonly isOnline: () => boolean;
  private readonly nowMs: () => number;
  private readonly baseBackoffMs: number;
  private readonly maxBackoffMs: number;
  private readonly jitterRatio: number;
  private readonly random: () => number;
  private readonly setTimeoutFn: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>;
  private readonly clearTimeoutFn: (handle: ReturnType<typeof setTimeout>) => void;

  private activeScopeId = TIER_GUEST_SCOPE_ID;
  private isAuthenticated = false;
  private stopped = false;
  private authHalted = false;
  private scopeGeneration = 0;
  private failureCount = 0;
  private currentAbortController: AbortController | null = null;
  private inFlightPromise: Promise<TierSyncCycleResult> | null = null;
  private inFlightScopeId: string | null = null;
  private pendingFlush = false;
  private pendingPull = false;
  private backoffTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: TierSyncOrchestratorOptions) {
    this.repository = options.repository;
    this.remotePort = options.remotePort;
    this.queryClient = options.queryClient ?? appQueryClient;
    this.onAuthError = options.onAuthError;
    this.onAccountDeleted = options.onAccountDeleted;
    this.onSyncStarted = options.onSyncStarted;
    this.onSyncCompleted = options.onSyncCompleted;
    this.onSyncCycleFinished = options.onSyncCycleFinished;
    this.isOnline = options.isOnline ?? getIsOnline;
    this.nowMs = options.nowMs ?? (() => Date.now());
    this.baseBackoffMs = options.baseBackoffMs ?? 1000;
    this.maxBackoffMs = options.maxBackoffMs ?? 60_000;
    this.jitterRatio = options.jitterRatio ?? 0.15;
    this.random = options.random ?? Math.random;
    this.setTimeoutFn = options.setTimeoutFn ?? ((cb, ms) => setTimeout(cb, ms));
    this.clearTimeoutFn = options.clearTimeoutFn ?? ((handle) => clearTimeout(handle));
  }

  public getActiveScopeId(): string {
    return this.activeScopeId;
  }

  public getScopeGeneration(): number {
    return this.scopeGeneration;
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

    if (isAuthenticated && scopeId !== TIER_GUEST_SCOPE_ID) {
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

  public triggerFlush(): Promise<TierSyncCycleResult> {
    return this.syncNow({ pull: false, flush: true, ignoreNextAttemptAt: true });
  }

  public triggerFullSync(): Promise<TierSyncCycleResult> {
    return this.syncNow({ pull: true, flush: true, ignoreNextAttemptAt: true });
  }

  public handleReconnect(): void {
    if (
      this.stopped ||
      !this.isAuthenticated ||
      this.activeScopeId === TIER_GUEST_SCOPE_ID ||
      this.authHalted
    ) {
      return;
    }
    this.clearBackoffTimer();
    this.failureCount = 0;
    void this.syncNow({ pull: true, flush: true, ignoreNextAttemptAt: true });
  }

  public handleForeground(): void {
    if (
      this.stopped ||
      !this.isAuthenticated ||
      this.activeScopeId === TIER_GUEST_SCOPE_ID ||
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
      scopeId === TIER_GUEST_SCOPE_ID ||
      this.authHalted
    ) {
      return;
    }
    void this.syncNow({ pull: false, flush: true });
  }

  public syncNow(
    options: TierSyncTriggerOptions = { pull: true, flush: true },
  ): Promise<TierSyncCycleResult> {
    const targetScopeId = this.activeScopeId;
    const wantPull = options.pull ?? false;
    const wantFlush = options.flush ?? true;

    if (
      this.stopped ||
      !this.isAuthenticated ||
      targetScopeId === TIER_GUEST_SCOPE_ID ||
      this.authHalted ||
      this.remotePort === null
    ) {
      const skipped: TierSyncCycleResult = { status: 'skipped', scopeId: targetScopeId };
      this.onSyncCycleFinished?.(skipped);
      return Promise.resolve(skipped);
    }

    if (!this.isOnline()) {
      const offline: TierSyncCycleResult = { status: 'offline', scopeId: targetScopeId };
      this.onSyncCycleFinished?.(offline);
      return Promise.resolve(offline);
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
      ignoreNextAttemptAt: options.ignoreNextAttemptAt ?? false,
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
          this.activeScopeId !== TIER_GUEST_SCOPE_ID &&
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
    options: {
      readonly pull: boolean;
      readonly flush: boolean;
      readonly ignoreNextAttemptAt: boolean;
    },
  ): Promise<TierSyncCycleResult> {
    const isStale = (): boolean =>
      this.stopped ||
      controller.signal.aborted ||
      generation !== this.scopeGeneration ||
      scopeId !== this.activeScopeId;

    if (isStale() || this.remotePort === null) {
      const aborted: TierSyncCycleResult = { status: 'aborted', scopeId };
      this.onSyncCycleFinished?.(aborted);
      return aborted;
    }

    this.onSyncStarted?.(scopeId);
    await this.repository.initialize();

    if (isStale()) {
      const aborted: TierSyncCycleResult = { status: 'aborted', scopeId };
      this.onSyncCycleFinished?.(aborted);
      return aborted;
    }

    let flushedCount = 0;
    let conflictCount = 0;
    let pulledCount = 0;
    let deletedCount = 0;
    let changedLocalData = false;

    if (options.flush) {
      const allOutbox = await this.repository.listOutbox(scopeId);
      if (isStale()) {
        const aborted: TierSyncCycleResult = { status: 'aborted', scopeId };
        this.onSyncCycleFinished?.(aborted);
        return aborted;
      }

      const blockedBoards = new Set<string>();
      for (const entry of allOutbox) {
        if (entry.state === 'conflict' || entry.state === 'failed') {
          blockedBoards.add(entry.boardId);
        }
      }

      for (const entry of allOutbox) {
        if (isStale()) {
          const aborted: TierSyncCycleResult = { status: 'aborted', scopeId };
          this.onSyncCycleFinished?.(aborted);
          return aborted;
        }
        if (entry.state !== 'pending' || blockedBoards.has(entry.boardId)) {
          continue;
        }
        if (
          !options.ignoreNextAttemptAt &&
          entry.nextAttemptAt !== null &&
          Date.parse(entry.nextAttemptAt) > this.nowMs()
        ) {
          blockedBoards.add(entry.boardId);
          continue;
        }

        const lockedOp = await this.repository.markOutboxInFlight(scopeId, entry.operationId);
        if (isStale() || lockedOp === null) {
          continue;
        }

        if (lockedOp.operationKind === 'save') {
          const result = await this.remotePort.saveBoard(
            {
              scopeId,
              operationId: lockedOp.operationId,
              boardId: lockedOp.boardId,
              expectedRevision: lockedOp.expectedRevision,
              payloadJson: lockedOp.payloadJson,
            },
            controller.signal,
          );

          if (isStale() || result.status === 'aborted') {
            const aborted: TierSyncCycleResult = { status: 'aborted', scopeId };
            this.onSyncCycleFinished?.(aborted);
            return aborted;
          }

          if (result.status === 'accountDeleted') {
            const deletedResult = await this.handleAccountDeletion(scopeId);
            this.onSyncCycleFinished?.(deletedResult);
            return deletedResult;
          }

          if (result.status === 'authError') {
            this.handleAuthFailure(result.error);
            const authResult: TierSyncCycleResult = {
              status: 'authError',
              scopeId,
              error: result.error,
            };
            this.onSyncCycleFinished?.(authResult);
            return authResult;
          }

          if (result.status === 'applied') {
            await this.repository.markOutboxOperationSucceeded(scopeId, lockedOp.operationId, {
              kind: 'save',
              snapshot: result.board,
            });
            flushedCount += 1;
            changedLocalData = true;
            continue;
          }

          if (result.status === 'conflict') {
            const boardRecord = await this.repository.getBoard(scopeId, lockedOp.boardId);
            await this.repository.markBoardConflict(scopeId, lockedOp.operationId, {
              boardId: lockedOp.boardId,
              reason: result.reason,
              serverRevision: result.serverRevision,
              serverSnapshot: result.serverBoard,
              localDraft: boardRecord?.document ?? null,
              operationId: lockedOp.operationId,
              detectedAt: new Date(this.nowMs()).toISOString(),
            });
            conflictCount += 1;
            changedLocalData = true;
            blockedBoards.add(lockedOp.boardId);
            continue;
          }

          if (result.status === 'rejected') {
            if (result.code === 'NOT_FOUND') {
              const boardRecord = await this.repository.getBoard(scopeId, lockedOp.boardId);
              await this.repository.markBoardConflict(scopeId, lockedOp.operationId, {
                boardId: lockedOp.boardId,
                reason: 'deletedOnServer',
                serverRevision: boardRecord?.serverRevision ?? lockedOp.expectedRevision,
                serverSnapshot: null,
                localDraft: boardRecord?.document ?? null,
                operationId: lockedOp.operationId,
                detectedAt: new Date(this.nowMs()).toISOString(),
              });
              conflictCount += 1;
            } else {
              await this.repository.markOutboxOperationFailed(
                scopeId,
                lockedOp.operationId,
                result.error.messageKey,
              );
            }
            changedLocalData = true;
            blockedBoards.add(lockedOp.boardId);
            continue;
          }

          const retryDelayMs = this.computeRetryDelayMs(
            result.status === 'rateLimited' ? result.retryAfterSeconds : null,
          );
          const nextAttemptIso = new Date(this.nowMs() + retryDelayMs).toISOString();
          await this.repository.markOutboxOperationRetry(
            scopeId,
            lockedOp.operationId,
            result.error.messageKey,
            nextAttemptIso,
          );
          const scheduledMs = this.scheduleRetryWithDelay(generation, retryDelayMs, {
            pull: options.pull,
            flush: true,
          });
          const networkResult: TierSyncCycleResult = {
            status: 'networkError',
            scopeId,
            error: result.error,
            nextRetryMs: scheduledMs,
          };
          this.onSyncCycleFinished?.(networkResult);
          return networkResult;
        }

        const deleteResult = await this.remotePort.deleteBoard(
          {
            scopeId,
            operationId: lockedOp.operationId,
            boardId: lockedOp.boardId,
            expectedRevision: lockedOp.expectedRevision,
          },
          controller.signal,
        );

        if (isStale() || deleteResult.status === 'aborted') {
          const aborted: TierSyncCycleResult = { status: 'aborted', scopeId };
          this.onSyncCycleFinished?.(aborted);
          return aborted;
        }

        if (deleteResult.status === 'accountDeleted') {
          const deletedResult = await this.handleAccountDeletion(scopeId);
          this.onSyncCycleFinished?.(deletedResult);
          return deletedResult;
        }

        if (deleteResult.status === 'authError') {
          this.handleAuthFailure(deleteResult.error);
          const authResult: TierSyncCycleResult = {
            status: 'authError',
            scopeId,
            error: deleteResult.error,
          };
          this.onSyncCycleFinished?.(authResult);
          return authResult;
        }

        if (deleteResult.status === 'applied' || deleteResult.status === 'alreadyDeleted') {
          await this.repository.markOutboxOperationSucceeded(scopeId, lockedOp.operationId, {
            kind: 'delete',
            deletedAt:
              deleteResult.status === 'applied'
                ? deleteResult.deletedAt
                : new Date(this.nowMs()).toISOString(),
          });
          flushedCount += 1;
          changedLocalData = true;
          continue;
        }

        if (deleteResult.status === 'conflict') {
          const boardRecord = await this.repository.getBoard(scopeId, lockedOp.boardId);
          await this.repository.markBoardConflict(scopeId, lockedOp.operationId, {
            boardId: lockedOp.boardId,
            reason: deleteResult.serverBoard === null ? 'deletedOnServer' : 'revisionConflict',
            serverRevision: deleteResult.serverRevision,
            serverSnapshot: deleteResult.serverBoard,
            localDraft: boardRecord?.document ?? null,
            operationId: lockedOp.operationId,
            detectedAt: new Date(this.nowMs()).toISOString(),
          });
          conflictCount += 1;
          changedLocalData = true;
          blockedBoards.add(lockedOp.boardId);
          continue;
        }

        if (deleteResult.status === 'rejected') {
          await this.repository.markOutboxOperationFailed(
            scopeId,
            lockedOp.operationId,
            deleteResult.error.messageKey,
          );
          changedLocalData = true;
          blockedBoards.add(lockedOp.boardId);
          continue;
        }

        const retryDelayMs = this.computeRetryDelayMs(
          deleteResult.status === 'rateLimited' ? deleteResult.retryAfterSeconds : null,
        );
        const nextAttemptIso = new Date(this.nowMs() + retryDelayMs).toISOString();
        await this.repository.markOutboxOperationRetry(
          scopeId,
          lockedOp.operationId,
          deleteResult.error.messageKey,
          nextAttemptIso,
        );
        const scheduledMs = this.scheduleRetryWithDelay(generation, retryDelayMs, {
          pull: options.pull,
          flush: true,
        });
        const networkResult: TierSyncCycleResult = {
          status: 'networkError',
          scopeId,
          error: deleteResult.error,
          nextRetryMs: scheduledMs,
        };
        this.onSyncCycleFinished?.(networkResult);
        return networkResult;
      }
    }

    if (options.pull) {
      const manifestResult = await this.remotePort.getManifest(scopeId, controller.signal);
      if (isStale() || manifestResult.status === 'aborted') {
        const aborted: TierSyncCycleResult = { status: 'aborted', scopeId };
        this.onSyncCycleFinished?.(aborted);
        return aborted;
      }

      if (manifestResult.status === 'accountDeleted') {
        const deletedResult = await this.handleAccountDeletion(scopeId);
        this.onSyncCycleFinished?.(deletedResult);
        return deletedResult;
      }

      if (manifestResult.status === 'authError') {
        this.handleAuthFailure(manifestResult.error);
        const authResult: TierSyncCycleResult = {
          status: 'authError',
          scopeId,
          error: manifestResult.error,
        };
        this.onSyncCycleFinished?.(authResult);
        return authResult;
      }

      if (manifestResult.status === 'ok') {
        const reconcile = await this.repository.reconcileManifest(
          scopeId,
          manifestResult.boards,
          manifestResult.isComplete,
        );
        if (isStale()) {
          const aborted: TierSyncCycleResult = { status: 'aborted', scopeId };
          this.onSyncCycleFinished?.(aborted);
          return aborted;
        }

        deletedCount = reconcile.deletedBoardIds.length;
        if (deletedCount > 0) {
          changedLocalData = true;
        }

        const manifestById = new Map<string, TierBoardManifestEntry>();
        for (const entry of manifestResult.boards) {
          manifestById.set(entry.boardId, entry);
        }

        for (const boardId of reconcile.boardsToFetch) {
          if (isStale()) {
            const aborted: TierSyncCycleResult = { status: 'aborted', scopeId };
            this.onSyncCycleFinished?.(aborted);
            return aborted;
          }

          const expectedManifest = manifestById.get(boardId);
          const fetchedSnapshot = await this.fetchConsistentBoardDetail(
            scopeId,
            boardId,
            expectedManifest?.revision ?? null,
            controller.signal,
            isStale,
          );

          if (fetchedSnapshot === 'aborted') {
            const aborted: TierSyncCycleResult = { status: 'aborted', scopeId };
            this.onSyncCycleFinished?.(aborted);
            return aborted;
          }
          if (fetchedSnapshot === 'accountDeleted') {
            const deletedResult = await this.handleAccountDeletion(scopeId);
            this.onSyncCycleFinished?.(deletedResult);
            return deletedResult;
          }
          if (
            fetchedSnapshot !== null &&
            typeof fetchedSnapshot === 'object' &&
            'authError' in fetchedSnapshot
          ) {
            this.handleAuthFailure(fetchedSnapshot.authError);
            const authResult: TierSyncCycleResult = {
              status: 'authError',
              scopeId,
              error: fetchedSnapshot.authError,
            };
            this.onSyncCycleFinished?.(authResult);
            return authResult;
          }
          if (
            fetchedSnapshot !== null &&
            typeof fetchedSnapshot === 'object' &&
            'retryError' in fetchedSnapshot
          ) {
            const retryDelayMs = this.computeRetryDelayMs(fetchedSnapshot.retryAfterSeconds);
            const scheduledMs = this.scheduleRetryWithDelay(generation, retryDelayMs, {
              pull: true,
              flush: options.flush,
            });
            const networkResult: TierSyncCycleResult = {
              status: 'networkError',
              scopeId,
              error: fetchedSnapshot.retryError,
              nextRetryMs: scheduledMs,
            };
            this.onSyncCycleFinished?.(networkResult);
            return networkResult;
          }

          if (fetchedSnapshot !== null && !isStale()) {
            await this.repository.applyServerBoardDetail(scopeId, fetchedSnapshot.snapshot);
            pulledCount += 1;
            changedLocalData = true;
          }
        }
      } else if (manifestResult.status !== 'rejected') {
        const retryDelayMs = this.computeRetryDelayMs(
          manifestResult.status === 'rateLimited' ? manifestResult.retryAfterSeconds : null,
        );
        const scheduledMs = this.scheduleRetryWithDelay(generation, retryDelayMs, {
          pull: true,
          flush: options.flush,
        });
        const networkResult: TierSyncCycleResult = {
          status: 'networkError',
          scopeId,
          error: manifestResult.error,
          nextRetryMs: scheduledMs,
        };
        this.onSyncCycleFinished?.(networkResult);
        return networkResult;
      }
    }

    this.failureCount = 0;
    if (changedLocalData) {
      this.onSyncCompleted?.(scopeId);
    }

    const completed: TierSyncCycleResult = {
      status: 'completed',
      scopeId,
      flushedCount,
      conflictCount,
      pulledCount,
      deletedCount,
    };
    this.onSyncCycleFinished?.(completed);
    return completed;
  }

  private async fetchConsistentBoardDetail(
    scopeId: string,
    boardId: string,
    expectedRevision: number | null,
    signal: AbortSignal,
    isStale: () => boolean,
  ): Promise<
    | { readonly snapshot: TierServerSnapshot }
    | 'aborted'
    | 'accountDeleted'
    | { readonly authError: AppError }
    | { readonly retryError: AppError; readonly retryAfterSeconds: number | null }
    | null
  > {
    if (this.remotePort === null) {
      return null;
    }

    let lastSnapshot: TierServerSnapshot | null = null;
    for (let attempt = 1; attempt <= MAX_DETAIL_CONSISTENCY_ATTEMPTS; attempt += 1) {
      if (isStale()) {
        return 'aborted';
      }
      const response = await this.remotePort.getBoard(scopeId, boardId, signal);
      if (isStale() || response.status === 'aborted') {
        return 'aborted';
      }
      if (response.status === 'accountDeleted') {
        return 'accountDeleted';
      }
      if (response.status === 'authError') {
        return { authError: response.error };
      }
      if (response.status === 'rejected') {
        return null;
      }
      if (response.status !== 'ok') {
        return {
          retryError: response.error,
          retryAfterSeconds:
            response.status === 'rateLimited' ? response.retryAfterSeconds : null,
        };
      }

      lastSnapshot = response.board;
      if (expectedRevision === null || response.board.revision === expectedRevision) {
        return { snapshot: response.board };
      }
    }

    return lastSnapshot === null ? null : { snapshot: lastSnapshot };
  }

  private computeRetryDelayMs(retryAfterSeconds: number | null): number {
    this.failureCount += 1;
    const backoffMs = computeTierSyncBackoffMs(this.failureCount, {
      baseMs: this.baseBackoffMs,
      maxMs: this.maxBackoffMs,
      jitterRatio: this.jitterRatio,
      random: this.random,
    });
    if (retryAfterSeconds !== null && retryAfterSeconds > 0) {
      return Math.max(backoffMs, retryAfterSeconds * 1000);
    }
    return backoffMs;
  }

  private scheduleRetryWithDelay(
    generation: number,
    delayMs: number,
    options: { readonly pull: boolean; readonly flush: boolean },
  ): number | null {
    if (
      this.stopped ||
      this.authHalted ||
      generation !== this.scopeGeneration ||
      !this.isOnline() ||
      !this.isAuthenticated ||
      this.activeScopeId === TIER_GUEST_SCOPE_ID
    ) {
      return null;
    }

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

  private async handleAccountDeletion(scopeId: string): Promise<TierSyncCycleResult> {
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
