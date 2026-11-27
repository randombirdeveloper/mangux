import { z } from 'zod';
import {
  createAppError,
  type AppError,
  type ChapterProgressMode,
  type EpisodeProgress,
  type MediaKind,
  type MediaSeason,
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

export function buildSeasonNumberMap(
  seasons: readonly MediaSeason[] | undefined,
): ReadonlyMap<string, number> {
  const map = new Map<string, number>();
  if (seasons === undefined) {
    return map;
  }
  for (const season of seasons) {
    map.set(season.id, season.seasonNumber);
  }
  return map;
}

const SEASON_EPISODE_LABEL_PATTERN = /^S(\d+)E(\d+(?:\.\d+)?)$/i;
const PLAIN_EPISODE_LABEL_PATTERN = /^E?(\d+(?:\.\d+)?)$/i;

export function parseEpisodePositionFromUnit(
  unit: MediaUnit,
  seasonNumberById?: ReadonlyMap<string, number>,
): EpisodeProgress | null {
  if (unit.unitType !== 'episode') {
    return null;
  }
  const trimmed = unit.numberLabel.trim();
  const seasonMatch = SEASON_EPISODE_LABEL_PATTERN.exec(trimmed);
  if (seasonMatch !== null && seasonMatch[1] !== undefined && seasonMatch[2] !== undefined) {
    const parsedSeason = Number(seasonMatch[1]);
    const parsedEpisode = Number(seasonMatch[2]);
    const mappedSeason =
      unit.seasonId !== null ? seasonNumberById?.get(unit.seasonId) : undefined;
    const seasonNumber = mappedSeason !== undefined ? mappedSeason : parsedSeason;
    if (
      Number.isInteger(seasonNumber) &&
      seasonNumber >= 0 &&
      Number.isFinite(parsedEpisode) &&
      parsedEpisode >= 0
    ) {
      return { seasonNumber, episodeNumber: parsedEpisode };
    }
    return null;
  }

  const plainMatch = PLAIN_EPISODE_LABEL_PATTERN.exec(trimmed);
  if (plainMatch !== null && plainMatch[1] !== undefined) {
    const parsedEpisode = Number(plainMatch[1]);
    if (!Number.isFinite(parsedEpisode) || parsedEpisode < 0) {
      return null;
    }
    const seasonNumber =
      unit.seasonId !== null ? (seasonNumberById?.get(unit.seasonId) ?? null) : null;
    return { seasonNumber, episodeNumber: parsedEpisode };
  }

  return null;
}

export function resolveEpisodeProgressFromUnits(
  units: readonly MediaUnit[],
  seasons: readonly MediaSeason[] | undefined,
  completedUnitIdsInRun: ReadonlySet<string>,
): EpisodeProgress | null {
  const seasonNumberById = buildSeasonNumberMap(seasons);
  const completedEpisodes = units.filter(
    (unit) => unit.unitType === 'episode' && completedUnitIdsInRun.has(unit.id),
  );
  if (completedEpisodes.length === 0) {
    return null;
  }

  const normalCompleted = completedEpisodes.filter((unit) => !unit.isSpecial);
  const pool = normalCompleted.length > 0 ? normalCompleted : completedEpisodes;
  const sorted = [...pool].sort((left, right) => {
    if (left.sortKey !== right.sortKey) {
      return left.sortKey - right.sortKey;
    }
    return left.id.localeCompare(right.id);
  });

  for (let index = sorted.length - 1; index >= 0; index -= 1) {
    const candidate = sorted[index];
    if (candidate === undefined) {
      continue;
    }
    const parsed = parseEpisodePositionFromUnit(candidate, seasonNumberById);
    if (parsed !== null) {
      return parsed;
    }
  }
  return null;
}

export function isEpisodePositionHigher(
  candidate: EpisodeProgress,
  current: EpisodeProgress | null | undefined,
): boolean {
  if (current === undefined || current === null) {
    return true;
  }
  if (candidate.seasonNumber !== null && current.seasonNumber !== null) {
    if (candidate.seasonNumber !== current.seasonNumber) {
      return candidate.seasonNumber > current.seasonNumber;
    }
    return candidate.episodeNumber > current.episodeNumber;
  }
  if (candidate.seasonNumber === null && current.seasonNumber === null) {
    return candidate.episodeNumber > current.episodeNumber;
  }
  if (candidate.seasonNumber !== null && current.seasonNumber === null) {
    if (candidate.seasonNumber > 1) {
      return true;
    }
    return candidate.episodeNumber > current.episodeNumber;
  }
  if (current.seasonNumber !== null && current.seasonNumber > 1) {
    return false;
  }
  return candidate.episodeNumber > current.episodeNumber;
}

export interface EpisodeRangeChanges {
  readonly completedUnits: readonly MediaUnit[];
  readonly undoneUnitIds: readonly string[];
  readonly nextEpisodeProgress: EpisodeProgress | null;
}

function sortMediaUnits(units: readonly MediaUnit[]): MediaUnit[] {
  return [...units].sort((left, right) => {
    if (left.sortKey !== right.sortKey) {
      return left.sortKey - right.sortKey;
    }
    return left.id.localeCompare(right.id);
  });
}

export function computeEpisodeUnitRangeChanges(
  units: readonly MediaUnit[],
  seasons: readonly MediaSeason[] | undefined,
  completedUnitIdsInRun: ReadonlySet<string>,
  target: EpisodeProgress,
): EpisodeRangeChanges {
  const seasonNumberById = buildSeasonNumberMap(seasons);
  const normalReleased = sortMediaUnits(
    units.filter((unit) => unit.unitType === 'episode' && !unit.isSpecial && unit.isReleased),
  );

  const distinctSeasons = new Set<number>();
  for (const unit of normalReleased) {
    const pos = parseEpisodePositionFromUnit(unit, seasonNumberById);
    if (pos !== null && pos.seasonNumber !== null) {
      distinctSeasons.add(pos.seasonNumber);
    }
  }
  const hasMultipleSeasons =
    distinctSeasons.size > 1 || Array.from(distinctSeasons).some((s) => s > 1);

  const completedUnits: MediaUnit[] = [];
  const undoneUnitIds: string[] = [];

  for (let index = 0; index < normalReleased.length; index += 1) {
    const unit = normalReleased[index];
    if (unit === undefined) {
      continue;
    }
    const pos = parseEpisodePositionFromUnit(unit, seasonNumberById);
    let atOrBeforeTarget = false;

    if (target.seasonNumber !== null) {
      if (pos !== null && pos.seasonNumber !== null) {
        atOrBeforeTarget =
          pos.seasonNumber < target.seasonNumber ||
          (pos.seasonNumber === target.seasonNumber && pos.episodeNumber <= target.episodeNumber);
      } else if (pos !== null && target.seasonNumber <= 1) {
        atOrBeforeTarget = pos.episodeNumber <= target.episodeNumber;
      }
    } else if (hasMultipleSeasons) {
      atOrBeforeTarget = index + 1 <= target.episodeNumber;
    } else if (pos !== null) {
      atOrBeforeTarget = pos.episodeNumber <= target.episodeNumber;
    } else {
      atOrBeforeTarget = index + 1 <= target.episodeNumber;
    }

    if (atOrBeforeTarget) {
      if (!completedUnitIdsInRun.has(unit.id)) {
        completedUnits.push(unit);
      }
    } else if (completedUnitIdsInRun.has(unit.id)) {
      undoneUnitIds.push(unit.id);
    }
  }

  const nextEpisodeProgress: EpisodeProgress | null =
    target.episodeNumber === 0 && (target.seasonNumber === null || target.seasonNumber <= 1)
      ? null
      : {
          seasonNumber: target.seasonNumber,
          episodeNumber: target.episodeNumber,
        };

  return {
    completedUnits,
    undoneUnitIds,
    nextEpisodeProgress,
  };
}

export type ChapterRangeChangesResult =
  | {
      readonly ok: true;
      readonly completedUnits: readonly MediaUnit[];
      readonly undoneUnitIds: readonly string[];
      readonly nextCompletedUnitIds: readonly string[];
    }
  | {
      readonly ok: false;
      readonly reason: 'unitNotFound' | 'unitUnreleased';
    };

export function computeChapterUnitRangeChanges(
  units: readonly MediaUnit[],
  completedUnitIdsInRun: ReadonlySet<string>,
  targetUnitId: string | null,
): ChapterRangeChangesResult {
  const chapterUnits = units.filter((unit) => unit.unitType === 'chapter');
  const normalReleased = sortMediaUnits(
    chapterUnits.filter((unit) => !unit.isSpecial && unit.isReleased),
  );

  if (targetUnitId === null) {
    const undoneUnitIds = normalReleased
      .filter((unit) => completedUnitIdsInRun.has(unit.id))
      .map((unit) => unit.id);
    const undoneSet = new Set(undoneUnitIds);
    const nextCompletedUnitIds = Array.from(completedUnitIdsInRun)
      .filter((id) => !undoneSet.has(id))
      .sort();
    return {
      ok: true,
      completedUnits: [],
      undoneUnitIds,
      nextCompletedUnitIds,
    };
  }

  const targetUnit = chapterUnits.find((unit) => unit.id === targetUnitId);
  if (targetUnit === undefined) {
    return { ok: false, reason: 'unitNotFound' };
  }
  if (!targetUnit.isReleased) {
    return { ok: false, reason: 'unitUnreleased' };
  }

  const completedUnits: MediaUnit[] = [];
  const undoneUnitIds: string[] = [];

  if (!targetUnit.isSpecial) {
    const targetIndex = normalReleased.findIndex((unit) => unit.id === targetUnit.id);
    for (let index = 0; index < normalReleased.length; index += 1) {
      const unit = normalReleased[index];
      if (unit === undefined) {
        continue;
      }
      if (index <= targetIndex) {
        if (!completedUnitIdsInRun.has(unit.id)) {
          completedUnits.push(unit);
        }
      } else if (completedUnitIdsInRun.has(unit.id)) {
        undoneUnitIds.push(unit.id);
      }
    }
  } else {
    for (const unit of normalReleased) {
      if (unit.sortKey <= targetUnit.sortKey) {
        if (!completedUnitIdsInRun.has(unit.id)) {
          completedUnits.push(unit);
        }
      } else if (completedUnitIdsInRun.has(unit.id)) {
        undoneUnitIds.push(unit.id);
      }
    }
    if (!completedUnitIdsInRun.has(targetUnit.id)) {
      completedUnits.push(targetUnit);
    }
  }

  const nextSet = new Set(completedUnitIdsInRun);
  for (const id of undoneUnitIds) {
    nextSet.delete(id);
  }
  for (const unit of completedUnits) {
    nextSet.add(unit.id);
  }

  return {
    ok: true,
    completedUnits,
    undoneUnitIds,
    nextCompletedUnitIds: Array.from(nextSet).sort(),
  };
}

export function buildManualEpisodeUnitsForEntry(
  entry: UserMediaEntry,
  activeRunCompletedCount: number,
): readonly MediaUnit[] {
  const ep = entry.episodeProgress ?? null;
  if (ep !== null && ep.episodeNumber > 0) {
    const seasonNumber = ep.seasonNumber;
    const baseEp = Math.floor(ep.episodeNumber);
    const nextEp =
      seasonNumber === null || seasonNumber <= 1
        ? Math.max(activeRunCompletedCount + 1, baseEp + 1)
        : baseEp + 1;
    if (
      (seasonNumber === null || seasonNumber <= 1) &&
      entry.snapshotTotalUnits !== null &&
      nextEp > entry.snapshotTotalUnits
    ) {
      return [];
    }
    const unitId =
      seasonNumber !== null && seasonNumber !== 1
        ? `manual-ep-s${seasonNumber}-${nextEp}`
        : `manual-ep-${nextEp}`;
    const numberLabel = seasonNumber !== null ? `S${seasonNumber}E${nextEp}` : String(nextEp);
    const sortKey =
      seasonNumber !== null && seasonNumber > 1 ? seasonNumber * 10000 + nextEp : nextEp;
    return [
      {
        id: unitId,
        mediaId: entry.mediaId,
        seasonId: null,
        unitType: 'episode',
        providerUnitId: null,
        numberLabel,
        sortKey,
        title: null,
        overview: null,
        runtimeMinutes: entry.snapshotRuntimeMinutes,
        runtimeIsEstimate: false,
        isSpecial: false,
        isReleased: true,
        releaseDate: null,
      },
    ];
  }

  const targetIndex = activeRunCompletedCount + 1;
  if (entry.snapshotTotalUnits !== null && targetIndex > entry.snapshotTotalUnits) {
    return [];
  }
  return [
    {
      id: `manual-ep-${targetIndex}`,
      mediaId: entry.mediaId,
      seasonId: null,
      unitType: 'episode',
      providerUnitId: null,
      numberLabel: String(targetIndex),
      sortKey: targetIndex,
      title: null,
      overview: null,
      runtimeMinutes: entry.snapshotRuntimeMinutes,
      runtimeIsEstimate: false,
      isSpecial: false,
      isReleased: true,
      releaseDate: null,
    },
  ];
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

export type QuickProgressOpenEditorReason =
  | 'needsResumeConfirmation'
  | 'labelMode'
  | 'missingUnitMetadata'
  | 'noEligibleUnit';

export type QuickProgressTarget =
  | { readonly kind: 'openEditor'; readonly reason: QuickProgressOpenEditorReason }
  | { readonly kind: 'completeMovie' }
  | {
      readonly kind: 'completeEpisode';
      readonly unit: MediaUnit;
      readonly seasonNumber: number | null;
      readonly unitNumberLabel: string;
    }
  | {
      readonly kind: 'completeChapterUnit';
      readonly unit: MediaUnit;
      readonly unitNumberLabel: string;
    }
  | {
      readonly kind: 'incrementChapterCounter';
      readonly nextChapterNumber: number;
    };

export interface ResolveQuickProgressTargetInput {
  readonly entry: UserMediaEntry;
  readonly units: readonly MediaUnit[];
  readonly completedUnitIdsInRun: ReadonlySet<string>;
  readonly seasonNumberById?: ReadonlyMap<string, number>;
}

export function resolveQuickProgressTarget(
  input: ResolveQuickProgressTargetInput,
): QuickProgressTarget {
  const { entry, units, completedUnitIdsInRun, seasonNumberById } = input;

  if (entry.status === 'paused' || entry.status === 'dropped') {
    return { kind: 'openEditor', reason: 'needsResumeConfirmation' };
  }

  if (entry.trackingFormat === 'movie') {
    return { kind: 'completeMovie' };
  }

  if (entry.trackingFormat === 'episode') {
    if (units.length === 0) {
      return { kind: 'openEditor', reason: 'missingUnitMetadata' };
    }
    const nextUnit = selectNextNormalReleasedUnit(units, completedUnitIdsInRun);
    if (nextUnit === null) {
      return { kind: 'openEditor', reason: 'noEligibleUnit' };
    }
    const seasonNumber =
      parseEpisodePositionFromUnit(nextUnit, seasonNumberById)?.seasonNumber ?? null;
    return {
      kind: 'completeEpisode',
      unit: nextUnit,
      seasonNumber,
      unitNumberLabel: nextUnit.numberLabel,
    };
  }

  if (entry.chapterProgress.mode === 'label') {
    return { kind: 'openEditor', reason: 'labelMode' };
  }

  if (entry.chapterProgress.mode === 'units') {
    if (units.length === 0) {
      return { kind: 'openEditor', reason: 'missingUnitMetadata' };
    }
    const nextUnit = selectNextNormalReleasedUnit(units, completedUnitIdsInRun);
    if (nextUnit === null) {
      return { kind: 'openEditor', reason: 'noEligibleUnit' };
    }
    return {
      kind: 'completeChapterUnit',
      unit: nextUnit,
      unitNumberLabel: nextUnit.numberLabel,
    };
  }

  if (units.length > 0) {
    const nextUnit = selectNextNormalReleasedUnit(units, completedUnitIdsInRun);
    if (nextUnit === null) {
      return { kind: 'openEditor', reason: 'noEligibleUnit' };
    }
    return {
      kind: 'completeChapterUnit',
      unit: nextUnit,
      unitNumberLabel: nextUnit.numberLabel,
    };
  }

  return {
    kind: 'incrementChapterCounter',
    nextChapterNumber: entry.chapterProgress.chapterCount + 1,
  };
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
  unitType: z.enum(['movie', 'episode', 'chapter', 'volume']).optional(),
});

const movieEventPayloadSchema = z.object({
  runId: z.string(),
});

const rangeProgressEventPayloadSchema = z.object({
  runId: z.string(),
  completedUnits: z.array(z.string()).optional(),
  undoneUnitIds: z.array(z.string()).optional(),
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
      } else if (later.eventType === 'set_episode_progress') {
        const laterPayload = rangeProgressEventPayloadSchema.safeParse(
          JSON.parse(later.payloadJson),
        );
        if (
          laterPayload.success &&
          laterPayload.data.runId === targetPayload.data.runId &&
          ((laterPayload.data.completedUnits ?? []).includes(targetPayload.data.unitId) ||
            (laterPayload.data.undoneUnitIds ?? []).includes(targetPayload.data.unitId))
        ) {
          return {
            canUndo: false,
            supersedingActionId: later.actionId,
            field: 'episodeProgress',
          };
        }
      } else if (later.eventType === 'set_chapter_units') {
        const laterPayload = rangeProgressEventPayloadSchema.safeParse(
          JSON.parse(later.payloadJson),
        );
        if (
          laterPayload.success &&
          laterPayload.data.runId === targetPayload.data.runId &&
          (targetPayload.data.unitType === 'chapter' ||
            (laterPayload.data.completedUnits ?? []).includes(targetPayload.data.unitId) ||
            (laterPayload.data.undoneUnitIds ?? []).includes(targetPayload.data.unitId))
        ) {
          return {
            canUndo: false,
            supersedingActionId: later.actionId,
            field: 'chapterProgress',
          };
        }
      }
    }
    return { canUndo: true };
  }

  if (targetEvent.eventType === 'set_episode_progress') {
    const targetPayload = rangeProgressEventPayloadSchema.safeParse(
      JSON.parse(targetEvent.payloadJson),
    );
    const targetRunId = targetPayload.success ? targetPayload.data.runId : targetEvent.runId;
    for (const later of subsequentEvents) {
      if (later.eventType === 'set_episode_progress' || later.eventType === 'start_rewatch') {
        return {
          canUndo: false,
          supersedingActionId: later.actionId,
          field: 'episodeProgress',
        };
      }
      if (later.eventType === 'complete_unit' || later.eventType === 'undo_unit') {
        const laterPayload = unitEventPayloadSchema.safeParse(JSON.parse(later.payloadJson));
        if (
          laterPayload.success &&
          laterPayload.data.runId === targetRunId &&
          (laterPayload.data.unitType === undefined || laterPayload.data.unitType === 'episode')
        ) {
          return {
            canUndo: false,
            supersedingActionId: later.actionId,
            field: 'episodeProgress',
          };
        }
      }
    }
    return { canUndo: true };
  }

  if (targetEvent.eventType === 'set_chapter_units') {
    const targetPayload = rangeProgressEventPayloadSchema.safeParse(
      JSON.parse(targetEvent.payloadJson),
    );
    const targetRunId = targetPayload.success ? targetPayload.data.runId : targetEvent.runId;
    for (const later of subsequentEvents) {
      if (
        later.eventType === 'set_chapter_units' ||
        later.eventType === 'set_counter' ||
        later.eventType === 'set_label' ||
        later.eventType === 'start_rewatch'
      ) {
        return {
          canUndo: false,
          supersedingActionId: later.actionId,
          field: 'chapterProgress',
        };
      }
      if (later.eventType === 'complete_unit' || later.eventType === 'undo_unit') {
        const laterPayload = unitEventPayloadSchema.safeParse(JSON.parse(later.payloadJson));
        if (
          laterPayload.success &&
          laterPayload.data.runId === targetRunId &&
          (laterPayload.data.unitType === undefined || laterPayload.data.unitType === 'chapter')
        ) {
          return {
            canUndo: false,
            supersedingActionId: later.actionId,
            field: 'chapterProgress',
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
    set_counter: ['set_counter', 'set_label', 'set_chapter_units'],
    set_label: ['set_label', 'set_counter', 'set_chapter_units'],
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
