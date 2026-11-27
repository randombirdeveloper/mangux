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
    }
  | {
      readonly status: 'accountDeleted';
    };

export interface OutboxSyncAdapter {
  pushAction(item: OutboxItem, signal?: AbortSignal): Promise<OutboxPushResult>;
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
  readonly stoppedReason:
    | 'completed'
    | 'networkError'
    | 'authError'
    | 'accountDeleted'
    | 'guestScope'
    | 'aborted';
}

function isSignalAborted(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true;
}

function unitKey(mediaId: string, runId: string, unitId: string): string {
  return `${mediaId}::${runId}::${unitId}`;
}

function collectPendingUnitKeys(
  pendingItems: readonly OutboxItem[],
  excludeActionId: string,
): ReadonlySet<string> {
  const keys = new Set<string>();
  for (const pending of pendingItems) {
    if (pending.actionId === excludeActionId) {
      continue;
    }
    if (pending.eventType !== 'complete_unit' && pending.eventType !== 'complete_movie') {
      continue;
    }
    try {
      const raw: unknown = JSON.parse(pending.payloadJson);
      if (typeof raw !== 'object' || raw === null) {
        continue;
      }
      const runId = 'runId' in raw && typeof raw.runId === 'string' ? raw.runId : null;
      if (runId === null) {
        continue;
      }
      if (pending.eventType === 'complete_movie') {
        keys.add(unitKey(pending.mediaId, runId, 'movie'));
      } else if ('unitId' in raw && typeof raw.unitId === 'string') {
        keys.add(unitKey(pending.mediaId, runId, raw.unitId));
      }
    } catch {
      continue;
    }
  }
  return keys;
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
      pushResult = await adapter.pushAction(item, options.signal);
    } catch {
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

    if (
      isSignalAborted(options.signal) ||
      (pushResult.status === 'retryableError' && pushResult.error.kind === 'aborted')
    ) {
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

    if (pushResult.status === 'accountDeleted') {
      return {
        scopeId,
        processedCount,
        acceptedCount,
        idempotentReplayCount,
        conflictCount,
        failedCount,
        stoppedReason: 'accountDeleted',
      };
    }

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
        const serverActiveKeys = new Set(
          pushResult.serverUnits
            .filter((unit) => unit.undoneAt === null)
            .map((unit) => unitKey(unit.mediaId, unit.runId, unit.unitId)),
        );
        const currentPending = await repo.listOutbox(scopeId, 'pending');
        const alreadyPendingUnitKeys = collectPendingUnitKeys(currentPending, item.actionId);
        const missingActiveLocalUnits = localUnits.filter(
          (unit) =>
            unit.undoneAt === null &&
            !serverActiveKeys.has(unitKey(unit.mediaId, unit.runId, unit.unitId)) &&
            !alreadyPendingUnitKeys.has(unitKey(unit.mediaId, unit.runId, unit.unitId)),
        );

        const mergedChapterProgress =
          localEntry.chapterProgress.mode === 'units' &&
          pushResult.serverEntry.chapterProgress.mode === 'units'
            ? {
                mode: 'units' as const,
                completedUnitIds: Array.from(
                  new Set([
                    ...pushResult.serverEntry.chapterProgress.completedUnitIds,
                    ...localEntry.chapterProgress.completedUnitIds,
                  ]),
                ).sort(),
                volumeCount: Math.max(
                  localEntry.chapterProgress.volumeCount,
                  pushResult.serverEntry.chapterProgress.volumeCount,
                ),
              }
            : pushResult.serverEntry.chapterProgress;

        await repo.applyRemoteSnapshot(
          scopeId,
          [
            {
              ...pushResult.serverEntry,
              scopeId,
              chapterProgress: mergedChapterProgress,
              revision: pushResult.serverRevision,
            },
          ],
          detected.mergedUnits,
        );
        if (missingActiveLocalUnits.length > 0) {
          await repo.requeueMissingUnitCompletions(scopeId, item.mediaId, missingActiveLocalUnits);
        }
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
