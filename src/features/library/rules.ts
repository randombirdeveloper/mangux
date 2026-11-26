import { z } from 'zod';
import {
  createAppError,
  type AppError,
  type ChapterProgressMode,
  type MediaKind,
  type MediaUnit,
  type TrackingEventRecord,
  type TrackingEventType,
  type TrackingStatus,
  type TrackingUnitType,
  type UserMediaEntry,
} from '@/types';
import {
  manualMediaInputSchema,
  type ManualMediaRecord,
  type TrackableMediaSnapshot,
} from './types';

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function canonicalizeJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalizeJson(item)).join(',')}]`;
  }
  if (isPlainRecord(value)) {
    const keys = Object.keys(value).sort();
    const parts: string[] = [];
    for (const key of keys) {
      const prop = value[key];
      if (prop !== undefined) {
        parts.push(`${JSON.stringify(key)}:${canonicalizeJson(prop)}`);
      }
    }
    return `{${parts.join(',')}}`;
  }
  return JSON.stringify(value);
}

function fnv1a32(input: string, seed: number): string {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

export function computeActionPayloadHash(
  eventType: TrackingEventType,
  payload: unknown,
): string {
  const canonical = `${eventType}:${canonicalizeJson(payload)}`;
  const partA = fnv1a32(canonical, 0x811c9dc5);
  const partB = fnv1a32(`mangux:${canonical}`, 0x9e3779b9);
  return `${partA}${partB}`;
}

export function defaultTrackingFormatForKind(kind: MediaKind): TrackingUnitType {
  if (kind === 'movie') {
    return 'movie';
  }
  if (kind === 'series' || kind === 'anime') {
    return 'episode';
  }
  return 'chapter';
}

export function uiScoreToInternal(
  uiScore: number | null,
): { readonly ok: true; readonly value: number | null } | { readonly ok: false; readonly error: AppError } {
  if (uiScore === null) {
    return { ok: true, value: null };
  }
  if (!Number.isFinite(uiScore) || uiScore < 0 || uiScore > 10) {
    return {
      ok: false,
      error: createAppError({
        kind: 'validation',
        messageKey: 'errors.invalidScoreRange',
        field: 'score',
        retryable: false,
      }),
    };
  }
  const doubled = uiScore * 2;
  if (Math.abs(doubled - Math.round(doubled)) > 1e-9) {
    return {
      ok: false,
      error: createAppError({
        kind: 'validation',
        messageKey: 'errors.invalidScoreStep',
        field: 'score',
        retryable: false,
      }),
    };
  }
  return { ok: true, value: Math.round(uiScore * 10) };
}

export function internalScoreToUi(score: number | null): number | null {
  if (score === null) {
    return null;
  }
  return score / 10;
}

export type ProgressStatusResolution =
  | { readonly allowed: true; readonly nextStatus: TrackingStatus }
  | {
      readonly allowed: false;
      readonly requiresResumeConfirmation: true;
      readonly currentStatus: 'paused' | 'dropped';
    };

export function resolveStatusOnProgress(
  currentStatus: TrackingStatus,
  confirmResume: boolean,
): ProgressStatusResolution {
  if (currentStatus === 'paused' || currentStatus === 'dropped') {
    if (!confirmResume) {
      return {
        allowed: false,
        requiresResumeConfirmation: true,
        currentStatus,
      };
    }
    return {
      allowed: true,
      nextStatus: 'inProgress',
    };
  }
  if (currentStatus === 'planned') {
    return {
      allowed: true,
      nextStatus: 'inProgress',
    };
  }
  return {
    allowed: true,
    nextStatus: currentStatus,
  };
}

export function selectNextNormalReleasedUnit(
  units: readonly MediaUnit[],
  completedUnitIdsInRun: ReadonlySet<string>,
): MediaUnit | null {
  const candidates = units
    .filter(
      (unit) =>
        !unit.isSpecial &&
        unit.isReleased &&
        !completedUnitIdsInRun.has(unit.id),
    )
    .sort((left, right) => {
      if (left.sortKey !== right.sortKey) {
        return left.sortKey - right.sortKey;
      }
      return left.id.localeCompare(right.id);
    });

  const first = candidates[0];
  return first === undefined ? null : first;
}

export function shouldSuggestCompletion(
  entry: UserMediaEntry,
  units: readonly MediaUnit[],
  completedUnitIdsInRun: ReadonlySet<string>,
): boolean {
  if (entry.snapshotReleaseStatus === 'ongoing') {
    return false;
  }
  if (entry.snapshotTotalUnits === null) {
    return false;
  }
  if (entry.snapshotReleaseStatus !== 'completed') {
    return false;
  }
  if (entry.trackingFormat === 'movie') {
    return false;
  }

  if (entry.trackingFormat === 'chapter' && entry.chapterProgress.mode === 'counter') {
    return entry.chapterProgress.chapterCount >= entry.snapshotTotalUnits;
  }

  if (entry.trackingFormat === 'chapter' && entry.chapterProgress.mode === 'label') {
    return false;
  }

  const normalReleasedUnits = units.filter((unit) => !unit.isSpecial && unit.isReleased);
  if (normalReleasedUnits.length === 0) {
    return false;
  }
  if (normalReleasedUnits.length < entry.snapshotTotalUnits) {
    return false;
  }
  return normalReleasedUnits.every((unit) => completedUnitIdsInRun.has(unit.id));
}

export function determineInitialChapterProgress(
  trackingFormat: TrackingUnitType,
  units: readonly MediaUnit[],
  lastChapterLabel?: string | null,
): ChapterProgressMode {
  if (trackingFormat !== 'chapter') {
    return {
      mode: 'units',
      completedUnitIds: [],
      volumeCount: 0,
    };
  }
  if (units.length > 0) {
    return {
      mode: 'units',
      completedUnitIds: [],
      volumeCount: 0,
    };
  }
  if (lastChapterLabel !== undefined && lastChapterLabel !== null && lastChapterLabel.trim().length > 0) {
    return {
      mode: 'label',
      lastLabel: lastChapterLabel.trim(),
      volumeCount: 0,
    };
  }
  return {
    mode: 'counter',
    chapterCount: 0,
    volumeCount: 0,
  };
}

export function canTransitionChapterModeToUnits(
  current: ChapterProgressMode,
  explicitUserConfirmation: boolean,
): boolean {
  if (current.mode === 'units') {
    return true;
  }
  return explicitUserConfirmation;
}

export function createNextRunId(currentRunCount: number): string {
  return `run-${currentRunCount + 1}`;
}

export function buildManualMediaArtifacts(
  scopeId: string,
  rawInput: unknown,
  mediaId: string,
  nowIso: string,
):
  | {
      readonly ok: true;
      readonly manualMedia: ManualMediaRecord;
      readonly snapshot: TrackableMediaSnapshot;
    }
  | { readonly ok: false; readonly error: AppError } {
  const parsed = manualMediaInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    const firstPath = firstIssue?.path[0];
    return {
      ok: false,
      error: createAppError({
        kind: 'validation',
        messageKey: 'errors.invalidManualMedia',
        field: typeof firstPath === 'string' ? firstPath : null,
        retryable: false,
      }),
    };
  }

  const data = parsed.data;
  const trackingFormat = defaultTrackingFormatForKind(data.kind);
  const totalUnits = data.totalUnits ?? null;
  const runtimeMinutes = data.runtimeMinutes ?? null;
  const lastChapterLabel = data.lastChapterLabel ?? null;
  const releaseStatus = data.releaseStatus ?? 'unknown';

  const manualMedia: ManualMediaRecord = {
    id: mediaId,
    scopeId,
    kind: data.kind,
    trackingFormat,
    title: data.title,
    totalUnits,
    runtimeMinutes,
    lastChapterLabel,
    releaseStatus,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const snapshot: TrackableMediaSnapshot = {
    mediaId,
    mediaKind: data.kind,
    trackingFormat,
    title: data.title,
    posterUrl: null,
    totalUnits,
    releaseStatus,
    runtimeMinutes,
    isManual: true,
  };

  return { ok: true, manualMedia, snapshot };
}

const unitEventPayloadSchema = z.object({
  unitId: z.string(),
  runId: z.string(),
});

const movieEventPayloadSchema = z.object({
  runId: z.string(),
});

export type UndoSupersedingCheck =
  | { readonly canUndo: true }
  | {
      readonly canUndo: false;
      readonly supersedingActionId: string;
      readonly field: string;
    };

export function checkUndoSuperseding(
  targetEvent: TrackingEventRecord,
  subsequentEvents: readonly TrackingEventRecord[],
): UndoSupersedingCheck {
  if (targetEvent.eventType === 'complete_unit') {
    const targetPayload = unitEventPayloadSchema.safeParse(JSON.parse(targetEvent.payloadJson));
    if (!targetPayload.success) {
      return { canUndo: true };
    }
    for (const later of subsequentEvents) {
      if (later.eventType === 'complete_unit' || later.eventType === 'undo_unit') {
        const laterPayload = unitEventPayloadSchema.safeParse(JSON.parse(later.payloadJson));
        if (
          laterPayload.success &&
          laterPayload.data.unitId === targetPayload.data.unitId &&
          laterPayload.data.runId === targetPayload.data.runId
        ) {
          return {
            canUndo: false,
            supersedingActionId: later.actionId,
            field: 'unitProgress',
          };
        }
      }
    }
    return { canUndo: true };
  }

  if (targetEvent.eventType === 'complete_movie') {
    const targetPayload = movieEventPayloadSchema.safeParse(JSON.parse(targetEvent.payloadJson));
    if (!targetPayload.success) {
      return { canUndo: true };
    }
    for (const later of subsequentEvents) {
      if (later.eventType === 'complete_movie' || later.eventType === 'undo_movie') {
        const laterPayload = movieEventPayloadSchema.safeParse(JSON.parse(later.payloadJson));
        if (laterPayload.success && laterPayload.data.runId === targetPayload.data.runId) {
          return {
            canUndo: false,
            supersedingActionId: later.actionId,
            field: 'unitProgress',
          };
        }
      }
    }
    return { canUndo: true };
  }

  const sameFieldConflictMap: Readonly<Record<string, readonly TrackingEventType[]>> = {
    status_change: ['status_change'],
    set_score: ['set_score'],
    set_note: ['set_note'],
    set_favorite: ['set_favorite'],
    set_showcase: ['set_showcase'],
    set_counter: ['set_counter', 'set_label'],
    set_label: ['set_label', 'set_counter'],
  };

  const conflictingTypes = sameFieldConflictMap[targetEvent.eventType];
  if (conflictingTypes !== undefined) {
    for (const later of subsequentEvents) {
      if (conflictingTypes.includes(later.eventType)) {
        return {
          canUndo: false,
          supersedingActionId: later.actionId,
          field: targetEvent.eventType,
        };
      }
    }
  }

  return { canUndo: true };
}
