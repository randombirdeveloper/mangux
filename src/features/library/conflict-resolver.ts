import type { ChapterProgressMode, UnitProgressRecord, UserMediaEntry } from '@/types';
import { canonicalizeJson } from './rules';
import type {
  ConflictResolutionChoice,
  EntryConflictRecord,
  FieldConflict,
} from './types';

export interface MergeUnitProgressResult {
  readonly mergedUnits: readonly UnitProgressRecord[];
  readonly unitConflicts: readonly FieldConflict[];
}

export interface EntryConflictDetectionOptions {
  readonly allowFillEmptyTargetFields?: boolean;
}

export interface EntryConflictDetectionResult {
  readonly mergedUnits: readonly UnitProgressRecord[];
  readonly conflicts: readonly FieldConflict[];
  readonly filledFields: readonly string[];
  readonly hasConflicts: boolean;
}

export interface ResolvedConflictOutcome {
  readonly resolvedEntry: UserMediaEntry;
  readonly mergedUnits: readonly UnitProgressRecord[];
  readonly requeueNeeded: boolean;
}

function unitCompositeKey(record: UnitProgressRecord): string {
  return `${record.mediaId}::${record.runId}::${record.unitId}`;
}

export function mergeUnitProgressLists(
  localUnits: readonly UnitProgressRecord[],
  serverUnits: readonly UnitProgressRecord[],
  serverRevision: number,
): MergeUnitProgressResult {
  const localByKey = new Map<string, UnitProgressRecord>();
  const serverByKey = new Map<string, UnitProgressRecord>();

  for (const unit of localUnits) {
    localByKey.set(unitCompositeKey(unit), unit);
  }
  for (const unit of serverUnits) {
    serverByKey.set(unitCompositeKey(unit), unit);
  }

  const allKeys = Array.from(new Set([...localByKey.keys(), ...serverByKey.keys()])).sort();
  const mergedUnits: UnitProgressRecord[] = [];
  const unitConflicts: FieldConflict[] = [];

  for (const key of allKeys) {
    const local = localByKey.get(key);
    const server = serverByKey.get(key);

    if (local !== undefined && server === undefined) {
      mergedUnits.push(local);
      continue;
    }
    if (local === undefined && server !== undefined) {
      mergedUnits.push(server);
      continue;
    }
    if (local !== undefined && server !== undefined) {
      const localActive = local.undoneAt === null;
      const serverActive = server.undoneAt === null;

      if (localActive === serverActive) {
        mergedUnits.push(server);
        continue;
      }

      if (local.actionId === server.actionId) {
        mergedUnits.push(server);
        continue;
      }

      unitConflicts.push({
        field: 'unitProgress',
        localValue: { completed: localActive, undoneAt: local.undoneAt, actionId: local.actionId },
        serverValue: {
          completed: serverActive,
          undoneAt: server.undoneAt,
          actionId: server.actionId,
        },
        serverRevision,
        unitId: local.unitId,
        runId: local.runId,
      });
      mergedUnits.push(server);
    }
  }

  return { mergedUnits, unitConflicts };
}

function mergeChapterUnitsIfCompatible(
  localProgress: ChapterProgressMode,
  serverProgress: ChapterProgressMode,
): { readonly compatible: boolean; readonly merged: ChapterProgressMode } {
  if (localProgress.mode === 'units' && serverProgress.mode === 'units') {
    const combinedIds = Array.from(
      new Set([...serverProgress.completedUnitIds, ...localProgress.completedUnitIds]),
    ).sort();
    return {
      compatible: true,
      merged: {
        mode: 'units',
        completedUnitIds: combinedIds,
        volumeCount: Math.max(localProgress.volumeCount, serverProgress.volumeCount),
      },
    };
  }
  if (canonicalizeJson(localProgress) === canonicalizeJson(serverProgress)) {
    return { compatible: true, merged: serverProgress };
  }
  return { compatible: false, merged: serverProgress };
}

export function detectEntryConflicts(
  localEntry: UserMediaEntry,
  serverEntry: UserMediaEntry,
  localUnits: readonly UnitProgressRecord[],
  serverUnits: readonly UnitProgressRecord[],
  options: EntryConflictDetectionOptions = {},
): EntryConflictDetectionResult {
  const allowFillEmpty = options.allowFillEmptyTargetFields ?? false;
  const { mergedUnits, unitConflicts } = mergeUnitProgressLists(
    localUnits,
    serverUnits,
    serverEntry.revision,
  );
  const conflicts: FieldConflict[] = [...unitConflicts];
  const filledFields: string[] = [];

  if (localEntry.status !== serverEntry.status) {
    conflicts.push({
      field: 'status',
      localValue: localEntry.status,
      serverValue: serverEntry.status,
      serverRevision: serverEntry.revision,
    });
  }

  if (localEntry.score !== serverEntry.score) {
    if (allowFillEmpty && serverEntry.score === null && localEntry.score !== null) {
      filledFields.push('score');
    } else if (allowFillEmpty && localEntry.score === null && serverEntry.score !== null) {
    } else {
      conflicts.push({
        field: 'score',
        localValue: localEntry.score,
        serverValue: serverEntry.score,
        serverRevision: serverEntry.revision,
      });
    }
  }

  if (localEntry.privateNote !== serverEntry.privateNote) {
    if (allowFillEmpty && serverEntry.privateNote === null && localEntry.privateNote !== null) {
      filledFields.push('privateNote');
    } else if (
      allowFillEmpty &&
      localEntry.privateNote === null &&
      serverEntry.privateNote !== null
    ) {
    } else {
      conflicts.push({
        field: 'privateNote',
        localValue: localEntry.privateNote,
        serverValue: serverEntry.privateNote,
        serverRevision: serverEntry.revision,
      });
    }
  }

  const chapterCheck = mergeChapterUnitsIfCompatible(
    localEntry.chapterProgress,
    serverEntry.chapterProgress,
  );
  if (!chapterCheck.compatible) {
    conflicts.push({
      field: 'chapterProgress',
      localValue: localEntry.chapterProgress,
      serverValue: serverEntry.chapterProgress,
      serverRevision: serverEntry.revision,
    });
  }

  const localEp = localEntry.episodeProgress ?? null;
  const serverEp = serverEntry.episodeProgress ?? null;
  if (canonicalizeJson(localEp) !== canonicalizeJson(serverEp)) {
    if (allowFillEmpty && serverEp === null && localEp !== null) {
      filledFields.push('episodeProgress');
    } else if (allowFillEmpty && localEp === null && serverEp !== null) {
    } else {
      conflicts.push({
        field: 'episodeProgress',
        localValue: localEp,
        serverValue: serverEp,
        serverRevision: serverEntry.revision,
      });
    }
  }

  return {
    mergedUnits,
    conflicts,
    filledFields,
    hasConflicts: conflicts.length > 0,
  };
}

export function applyConflictResolution(
  localEntry: UserMediaEntry,
  localUnits: readonly UnitProgressRecord[],
  conflictRecord: EntryConflictRecord,
  choice: ConflictResolutionChoice,
  nowIso: string,
): ResolvedConflictOutcome {
  const { mergedUnits } = mergeUnitProgressLists(
    localUnits,
    conflictRecord.serverUnits,
    conflictRecord.serverRevision,
  );

  const resolvedUnits = mergedUnits.map((unit) => {
    const unitConflict = conflictRecord.conflicts.find(
      (c) => c.field === 'unitProgress' && c.unitId === unit.unitId && c.runId === unit.runId,
    );
    if (unitConflict === undefined) {
      return unit;
    }
    if (choice === 'keepLocal') {
      const localMatch = localUnits.find(
        (u) => u.unitId === unit.unitId && u.runId === unit.runId && u.mediaId === unit.mediaId,
      );
      return localMatch ?? unit;
    }
    const serverMatch = conflictRecord.serverUnits.find(
      (u) => u.unitId === unit.unitId && u.runId === unit.runId && u.mediaId === unit.mediaId,
    );
    return serverMatch ?? unit;
  });

  if (choice === 'keepServer') {
    const activeChapterIds = resolvedUnits
      .filter(
        (u) =>
          u.mediaId === conflictRecord.serverEntry.mediaId &&
          u.runId === conflictRecord.serverEntry.activeRunId &&
          u.unitType === 'chapter' &&
          u.undoneAt === null,
      )
      .map((u) => u.unitId)
      .sort();

    const chapterProgress: ChapterProgressMode =
      conflictRecord.serverEntry.chapterProgress.mode === 'units'
        ? {
            mode: 'units',
            completedUnitIds: Array.from(
              new Set([
                ...conflictRecord.serverEntry.chapterProgress.completedUnitIds,
                ...activeChapterIds,
              ]),
            ).sort(),
            volumeCount: conflictRecord.serverEntry.chapterProgress.volumeCount,
          }
        : conflictRecord.serverEntry.chapterProgress;

    return {
      resolvedEntry: {
        ...conflictRecord.serverEntry,
        scopeId: localEntry.scopeId,
        chapterProgress,
        episodeProgress: conflictRecord.serverEntry.episodeProgress ?? null,
        revision: conflictRecord.serverRevision,
        lastProgressAt:
          conflictRecord.serverEntry.lastProgressAt ?? localEntry.lastProgressAt ?? null,
        syncState: 'synced',
        updatedAt: nowIso,
      },
      mergedUnits: resolvedUnits.map((unit) => ({ ...unit, scopeId: localEntry.scopeId })),
      requeueNeeded: false,
    };
  }

  const chapterMerged = mergeChapterUnitsIfCompatible(
    localEntry.chapterProgress,
    conflictRecord.serverEntry.chapterProgress,
  );

  return {
    resolvedEntry: {
      ...localEntry,
      chapterProgress: chapterMerged.compatible ? chapterMerged.merged : localEntry.chapterProgress,
      episodeProgress: localEntry.episodeProgress ?? null,
      revision: conflictRecord.serverRevision + 1,
      lastProgressAt: localEntry.lastProgressAt ?? null,
      syncState: 'pending',
      updatedAt: nowIso,
    },
    mergedUnits: resolvedUnits.map((unit) => ({ ...unit, scopeId: localEntry.scopeId })),
    requeueNeeded: true,
  };
}
