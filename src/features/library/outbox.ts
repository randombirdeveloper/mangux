import type { AppError, UnitProgressRecord, UserMediaEntry } from '@/types';
import { detectEntryConflicts } from './conflict-resolver';
import type { LibraryRepository } from './repository';
import {
  isGuestScope,
  type EntryConflictRecord,
  type FieldConflict,
  type OutboxItem,
} from './types';

export type OutboxPushResult =
  | {
      readonly status: 'accepted';
      readonly serverRevision: number;
      readonly alreadyApplied: boolean;
      readonly authoritativeEntry?: UserMediaEntry;
    }
  | {
      readonly status: 'payloadMismatch';
      readonly error: AppError;
    }
  | {
      readonly status: 'conflict';
      readonly serverRevision: number;
      readonly serverEntry: UserMediaEntry;
      readonly serverUnits: readonly UnitProgressRecord[];
      readonly conflicts?: readonly FieldConflict[];
    }
  | {
      readonly status: 'retryableError';
      readonly error: AppError;
    }
  | {
      readonly status: 'authError';
      readonly error: AppError;
    };

export interface OutboxSyncAdapter {
  pushAction(item: OutboxItem): Promise<OutboxPushResult>;
}

export interface FlushOutboxOptions {
  readonly signal?: AbortSignal;
  readonly now?: () => string;
}

export interface FlushOutboxResult {
  readonly scopeId: string;
  readonly processedCount: number;
  readonly acceptedCount: number;
  readonly idempotentReplayCount: number;
  readonly conflictCount: number;
  readonly failedCount: number;
  readonly stoppedReason: 'completed' | 'networkError' | 'authError' | 'guestScope' | 'aborted';
}

function isSignalAborted(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true;
}

export async function flushOutbox(
  repo: LibraryRepository,
  scopeId: string,
  adapter: OutboxSyncAdapter,
  options: FlushOutboxOptions = {},
): Promise<FlushOutboxResult> {
  if (isGuestScope(scopeId)) {
    return {
      scopeId,
      processedCount: 0,
      acceptedCount: 0,
      idempotentReplayCount: 0,
      conflictCount: 0,
      failedCount: 0,
      stoppedReason: 'guestScope',
    };
  }

  const now = options.now ?? (() => new Date().toISOString());
  const pendingItems = await repo.listOutbox(scopeId, 'pending');

  let processedCount = 0;
  let acceptedCount = 0;
  let idempotentReplayCount = 0;
  let conflictCount = 0;
  let failedCount = 0;
  const conflictedMediaIds = new Set<string>();

  for (const item of pendingItems) {
    if (isSignalAborted(options.signal)) {
      return {
        scopeId,
        processedCount,
        acceptedCount,
        idempotentReplayCount,
        conflictCount,
        failedCount,
        stoppedReason: 'aborted',
      };
    }

    if (item.scopeId !== scopeId) {
      continue;
    }

    if (conflictedMediaIds.has(item.mediaId)) {
      continue;
    }

    let pushResult: OutboxPushResult;
    try {
      pushResult = await adapter.pushAction(item);
    } catch {
      await repo.incrementOutboxAttempt(scopeId, item.actionId, 'errors.networkUnavailable');
      return {
        scopeId,
        processedCount,
        acceptedCount,
        idempotentReplayCount,
        conflictCount,
        failedCount,
        stoppedReason: 'networkError',
      };
    }

    if (isSignalAborted(options.signal)) {
      return {
        scopeId,
        processedCount,
        acceptedCount,
        idempotentReplayCount,
        conflictCount,
        failedCount,
        stoppedReason: 'aborted',
      };
    }

    processedCount += 1;

    if (pushResult.status === 'accepted') {
      await repo.markOutboxSynced(
        scopeId,
        item.actionId,
        pushResult.serverRevision,
        pushResult.authoritativeEntry,
      );
      acceptedCount += 1;
      if (pushResult.alreadyApplied) {
        idempotentReplayCount += 1;
      }
      continue;
    }

    if (pushResult.status === 'payloadMismatch') {
      await repo.markOutboxFailed(scopeId, item.actionId, pushResult.error.messageKey);
      failedCount += 1;
      continue;
    }

    if (pushResult.status === 'conflict') {
      const localEntry = await repo.getEntry(scopeId, item.mediaId);
      const localUnits = await repo.listUnitProgress(scopeId, item.mediaId);

      const detected =
        localEntry !== null
          ? detectEntryConflicts(localEntry, pushResult.serverEntry, localUnits, pushResult.serverUnits)
          : null;

      const resolvedConflicts =
        pushResult.conflicts !== undefined && pushResult.conflicts.length > 0
          ? pushResult.conflicts
          : detected !== null
            ? detected.conflicts
            : [];

      if (resolvedConflicts.length === 0 && detected !== null && localEntry !== null) {
        await repo.applyRemoteSnapshot(
          scopeId,
          [
            {
              ...pushResult.serverEntry,
              scopeId,
              revision: pushResult.serverRevision,
            },
          ],
          detected.mergedUnits,
        );
        await repo.markOutboxSynced(scopeId, item.actionId, pushResult.serverRevision);
        acceptedCount += 1;
        continue;
      }

      const conflictRecord: EntryConflictRecord = {
        mediaId: item.mediaId,
        serverRevision: pushResult.serverRevision,
        serverEntry: pushResult.serverEntry,
        serverUnits: Array.from(pushResult.serverUnits),
        conflicts: Array.from(resolvedConflicts),
        detectedAt: now(),
      };
      await repo.markEntryConflict(scopeId, item.mediaId, item.actionId, conflictRecord);
      conflictedMediaIds.add(item.mediaId);
      conflictCount += 1;
      continue;
    }

    if (pushResult.status === 'retryableError') {
      await repo.incrementOutboxAttempt(scopeId, item.actionId, pushResult.error.messageKey);
      return {
        scopeId,
        processedCount,
        acceptedCount,
        idempotentReplayCount,
        conflictCount,
        failedCount,
        stoppedReason: 'networkError',
      };
    }

    if (pushResult.status === 'authError') {
      await repo.incrementOutboxAttempt(scopeId, item.actionId, pushResult.error.messageKey);
      return {
        scopeId,
        processedCount,
        acceptedCount,
        idempotentReplayCount,
        conflictCount,
        failedCount,
        stoppedReason: 'authError',
      };
    }
  }

  return {
    scopeId,
    processedCount,
    acceptedCount,
    idempotentReplayCount,
    conflictCount,
    failedCount,
    stoppedReason: 'completed',
  };
}
