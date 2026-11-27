import {
  createAppError,
  type AppError,
  type ChapterProgressMode,
  type UnitProgressRecord,
  type UserMediaEntry,
} from '@/types';
import { detectEntryConflicts } from './conflict-resolver';
import type { LibraryRepository } from './repository';
import {
  GUEST_SCOPE_ID,
  isGuestScope,
  type GuestMergeConflict,
  type GuestMergeMatch,
  type GuestMergePreview,
  type GuestMergeResolutions,
  type ManualMediaRecord,
  type ScopeSnapshot,
} from './types';

export type GuestMergeEntryResolution = 'keep_guest' | 'keep_account';

export interface GuestMergeCommitPayload {
  readonly accountScopeId: string;
  readonly batchId: string;
  readonly entries: readonly UserMediaEntry[];
  readonly unitProgress: readonly UnitProgressRecord[];
  readonly manualMedia: readonly ManualMediaRecord[];
  readonly entryResolutions?: Readonly<Record<string, GuestMergeEntryResolution>>;
}

export type GuestMergeCommitResult =
  | {
      readonly status: 'committed';
      readonly batchId: string;
      readonly alreadyApplied: boolean;
      readonly committedEntries: readonly UserMediaEntry[];
      readonly committedUnits: readonly UnitProgressRecord[];
      readonly committedManualMedia?: readonly ManualMediaRecord[];
    }
  | {
      readonly status: 'failed';
      readonly error: AppError;
    };

export interface GuestMergeRemoteAdapter {
  commitBatch(payload: GuestMergeCommitPayload): Promise<GuestMergeCommitResult>;
}

export interface ExecuteGuestMergeOptions {
  readonly skip?: boolean;
  readonly signal?: AbortSignal;
  readonly now?: () => string;
}

export type ExecuteGuestMergeResult =
  | {
      readonly status: 'committed';
      readonly batchId: string;
      readonly alreadyApplied: boolean;
      readonly mergedEntryCount: number;
      readonly guestCleared: true;
    }
  | {
      readonly status: 'skipped';
      readonly guestPreserved: true;
    }
  | {
      readonly status: 'failed';
      readonly error: AppError;
      readonly guestPreserved: true;
    };

export function previewGuestMerge(
  guestSnapshot: ScopeSnapshot,
  accountSnapshot: ScopeSnapshot,
): GuestMergePreview {
  const accountByMediaId = new Map<string, UserMediaEntry>();
  for (const entry of accountSnapshot.entries) {
    if (!entry.isManual) {
      accountByMediaId.set(entry.mediaId, entry);
    }
  }

  const newEntries: UserMediaEntry[] = [];
  const autoMergeableMatches: GuestMergeMatch[] = [];
  const conflicts: GuestMergeConflict[] = [];
  const manualEntries: UserMediaEntry[] = [];

  for (const guestEntry of guestSnapshot.entries) {
    if (guestEntry.isManual) {
      manualEntries.push(guestEntry);
      continue;
    }

    const accountEntry = accountByMediaId.get(guestEntry.mediaId);
    if (accountEntry === undefined) {
      newEntries.push(guestEntry);
      continue;
    }

    const guestUnits = guestSnapshot.unitProgress.filter((u) => u.mediaId === guestEntry.mediaId);
    const accountUnits = accountSnapshot.unitProgress.filter(
      (u) => u.mediaId === accountEntry.mediaId,
    );

    const analysis = detectEntryConflicts(guestEntry, accountEntry, guestUnits, accountUnits, {
      allowFillEmptyTargetFields: true,
    });

    if (analysis.hasConflicts) {
      conflicts.push({
        mediaId: guestEntry.mediaId,
        guestEntry,
        accountEntry,
        mergedUnits: analysis.mergedUnits,
        conflicts: analysis.conflicts,
      });
    } else {
      autoMergeableMatches.push({
        mediaId: guestEntry.mediaId,
        guestEntry,
        accountEntry,
        mergedUnits: analysis.mergedUnits,
        filledFields: analysis.filledFields,
      });
    }
  }

  return {
    newEntries,
    autoMergeableMatches,
    conflicts,
    manualEntries,
  };
}

function buildAutoMergedEntry(
  match: GuestMergeMatch,
  accountScopeId: string,
  nowIso: string,
): UserMediaEntry {
  const chapterProgress: ChapterProgressMode =
    match.guestEntry.chapterProgress.mode === 'units' &&
    match.accountEntry.chapterProgress.mode === 'units'
      ? {
          mode: 'units',
          completedUnitIds: Array.from(
            new Set([
              ...match.accountEntry.chapterProgress.completedUnitIds,
              ...match.guestEntry.chapterProgress.completedUnitIds,
            ]),
          ).sort(),
          volumeCount: Math.max(
            match.accountEntry.chapterProgress.volumeCount,
            match.guestEntry.chapterProgress.volumeCount,
          ),
        }
      : match.accountEntry.chapterProgress;

  return {
    ...match.accountEntry,
    scopeId: accountScopeId,
    score:
      match.accountEntry.score === null && match.guestEntry.score !== null
        ? match.guestEntry.score
        : match.accountEntry.score,
    privateNote:
      match.accountEntry.privateNote === null && match.guestEntry.privateNote !== null
        ? match.guestEntry.privateNote
        : match.accountEntry.privateNote,
    isFavorite: match.accountEntry.isFavorite || match.guestEntry.isFavorite,
    chapterProgress,
    episodeProgress:
      match.accountEntry.episodeProgress ?? match.guestEntry.episodeProgress ?? null,
    runCount: Math.max(match.accountEntry.runCount, match.guestEntry.runCount),
    revision: match.accountEntry.revision + 1,
    updatedAt: nowIso,
    syncState: 'synced',
  };
}

function buildConflictResolvedEntry(
  conflict: GuestMergeConflict,
  choice: 'keepGuest' | 'keepAccount',
  accountScopeId: string,
  nowIso: string,
): UserMediaEntry {
  const chosen = choice === 'keepGuest' ? conflict.guestEntry : conflict.accountEntry;
  return {
    ...chosen,
    id: conflict.accountEntry.id,
    scopeId: accountScopeId,
    revision: conflict.accountEntry.revision + 1,
    updatedAt: nowIso,
    syncState: 'synced',
  };
}

function isSignalAborted(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true;
}

export async function executeGuestMerge(
  repo: LibraryRepository,
  accountScopeId: string,
  batchId: string,
  resolutions: GuestMergeResolutions,
  remoteAdapter: GuestMergeRemoteAdapter,
  options: ExecuteGuestMergeOptions = {},
): Promise<ExecuteGuestMergeResult> {
  if (options.skip === true || isSignalAborted(options.signal) || isGuestScope(accountScopeId)) {
    return {
      status: 'skipped',
      guestPreserved: true,
    };
  }

  const nowIso = (options.now ?? (() => new Date().toISOString()))();
  const [guestSnapshot, accountSnapshot] = await Promise.all([
    repo.getScopeSnapshot(GUEST_SCOPE_ID),
    repo.getScopeSnapshot(accountScopeId),
  ]);

  if (guestSnapshot.entries.length === 0) {
    return {
      status: 'skipped',
      guestPreserved: true,
    };
  }

  const preview = previewGuestMerge(guestSnapshot, accountSnapshot);
  const entriesToCommit: UserMediaEntry[] = [];
  const unitsToCommit: UnitProgressRecord[] = [];
  const manualMediaToCommit: ManualMediaRecord[] = [];
  const entryResolutions: Record<string, GuestMergeEntryResolution> = {};

  for (const newEntry of preview.newEntries) {
    entriesToCommit.push({
      ...newEntry,
      scopeId: accountScopeId,
      syncState: 'synced',
      updatedAt: nowIso,
    });
    entryResolutions[newEntry.mediaId] = 'keep_guest';
    const entryUnits = guestSnapshot.unitProgress.filter((u) => u.mediaId === newEntry.mediaId);
    for (const unit of entryUnits) {
      unitsToCommit.push({ ...unit, scopeId: accountScopeId });
    }
  }

  for (const match of preview.autoMergeableMatches) {
    entriesToCommit.push(buildAutoMergedEntry(match, accountScopeId, nowIso));
    entryResolutions[match.mediaId] = 'keep_guest';
    for (const unit of match.mergedUnits) {
      unitsToCommit.push({ ...unit, scopeId: accountScopeId });
    }
  }

  for (const conflict of preview.conflicts) {
    const choice = resolutions.conflictChoices[conflict.mediaId] ?? 'keepAccount';
    entriesToCommit.push(buildConflictResolvedEntry(conflict, choice, accountScopeId, nowIso));
    entryResolutions[conflict.mediaId] = choice === 'keepAccount' ? 'keep_account' : 'keep_guest';
    const guestUnits = guestSnapshot.unitProgress.filter((u) => u.mediaId === conflict.mediaId);
    const accountUnits = accountSnapshot.unitProgress.filter((u) => u.mediaId === conflict.mediaId);

    for (const unit of conflict.mergedUnits) {
      const hasUnitConflict = conflict.conflicts.some(
        (c) => c.field === 'unitProgress' && c.unitId === unit.unitId && c.runId === unit.runId,
      );
      if (!hasUnitConflict) {
        unitsToCommit.push({ ...unit, scopeId: accountScopeId });
        continue;
      }
      const selected =
        choice === 'keepGuest'
          ? guestUnits.find((u) => u.unitId === unit.unitId && u.runId === unit.runId) ?? unit
          : accountUnits.find((u) => u.unitId === unit.unitId && u.runId === unit.runId) ?? unit;
      unitsToCommit.push({ ...selected, scopeId: accountScopeId });
    }
  }

  const includedManualSet = new Set(resolutions.includeManualMediaIds);
  for (const manualEntry of preview.manualEntries) {
    if (!includedManualSet.has(manualEntry.mediaId)) {
      continue;
    }
    entriesToCommit.push({
      ...manualEntry,
      scopeId: accountScopeId,
      syncState: 'synced',
      updatedAt: nowIso,
    });
    entryResolutions[manualEntry.mediaId] = 'keep_guest';
    const manualRecord = guestSnapshot.manualMedia.find((m) => m.id === manualEntry.mediaId);
    if (manualRecord !== undefined) {
      manualMediaToCommit.push({ ...manualRecord, scopeId: accountScopeId, updatedAt: nowIso });
    }
    const manualUnits = guestSnapshot.unitProgress.filter((u) => u.mediaId === manualEntry.mediaId);
    for (const unit of manualUnits) {
      unitsToCommit.push({ ...unit, scopeId: accountScopeId });
    }
  }

  if (isSignalAborted(options.signal)) {
    return {
      status: 'skipped',
      guestPreserved: true,
    };
  }

  let commitResult: GuestMergeCommitResult;
  try {
    commitResult = await remoteAdapter.commitBatch({
      accountScopeId,
      batchId,
      entries: entriesToCommit,
      unitProgress: unitsToCommit,
      manualMedia: manualMediaToCommit,
      entryResolutions,
    });
  } catch {
    return {
      status: 'failed',
      error: createAppError({
        kind: 'network',
        messageKey: 'errors.guestMergeCommitFailed',
        retryable: true,
      }),
      guestPreserved: true,
    };
  }

  if (commitResult.status === 'failed') {
    return {
      status: 'failed',
      error: commitResult.error,
      guestPreserved: true,
    };
  }

  if (isSignalAborted(options.signal)) {
    return {
      status: 'skipped',
      guestPreserved: true,
    };
  }

  await repo.applyRemoteSnapshot(
    accountScopeId,
    commitResult.committedEntries,
    commitResult.committedUnits,
    commitResult.committedManualMedia ?? manualMediaToCommit,
  );
  await repo.purgeScopeData(GUEST_SCOPE_ID);

  return {
    status: 'committed',
    batchId: commitResult.batchId,
    alreadyApplied: commitResult.alreadyApplied,
    mergedEntryCount: commitResult.committedEntries.length,
    guestCleared: true,
  };
}
