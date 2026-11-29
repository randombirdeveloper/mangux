import { z } from 'zod';
import {
  chapterProgressModeSchema,
  episodeProgressSchema,
  mediaKindSchema,
  mediaReleaseStatusSchema,
  primaryMediaKindSchema,
  syncStateSchema,
  trackingEventTypeSchema,
  trackingStatusSchema,
  trackingUnitTypeSchema,
  type TrackingEventRecord,
  type UnitProgressRecord,
  type UserMediaEntry,
} from '@/types';
import {
  entryConflictRecordSchema,
  outboxStatusSchema,
  type EntryConflictRecord,
  type EntryTagRecord,
  type ManualMediaRecord,
  type MonthlyGoalTargets,
  type OutboxItem,
  type ReleaseReminderRecord,
} from '../types';

export const userMediaRowSchema = z.object({
  id: z.string(),
  scope_id: z.string(),
  media_id: z.string(),
  media_kind: mediaKindSchema,
  tracking_format: trackingUnitTypeSchema,
  status: trackingStatusSchema,
  score: z.number().int().nullable(),
  is_favorite: z.number().int(),
  private_note: z.string().nullable(),
  show_in_showcase: z.number().int(),
  active_run_id: z.string(),
  run_count: z.number().int(),
  chapter_progress_json: z.string(),
  episode_progress_json: z.string().nullable().optional(),
  revision: z.number().int(),
  updated_at: z.string(),
  last_progress_at: z.string().nullable().optional(),
  sync_state: syncStateSchema,
  is_manual: z.number().int(),
  snapshot_title: z.string(),
  snapshot_poster_url: z.string().nullable(),
  snapshot_total_units: z.number().int().nullable(),
  snapshot_release_status: mediaReleaseStatusSchema,
  snapshot_runtime_minutes: z.number().nullable(),
  conflict_payload_json: z.string().nullable(),
});

export const offlineSearchCandidateRowSchema = z.object({
  id: z.string(),
  media_id: z.string(),
  media_kind: mediaKindSchema,
  snapshot_title: z.string(),
  snapshot_poster_url: z.string().nullable(),
  is_manual: z.number().int(),
  status: trackingStatusSchema,
});

export function parseOfflineSearchCandidate(raw: unknown) {
  const row = offlineSearchCandidateRowSchema.parse(raw);
  return {
    id: row.id,
    mediaId: row.media_id,
    mediaKind: row.media_kind,
    snapshotTitle: row.snapshot_title,
    snapshotPosterUrl: row.snapshot_poster_url,
    isManual: row.is_manual === 1,
    status: row.status,
  };
}

export const unitProgressRowSchema = z.object({
  id: z.string(),
  scope_id: z.string(),
  media_id: z.string(),
  unit_id: z.string(),
  run_id: z.string(),
  unit_type: z.enum(['movie', 'episode', 'chapter', 'volume']),
  runtime_minutes: z.number().nullable(),
  runtime_is_estimate: z.number().int(),
  completed_at: z.string(),
  undone_at: z.string().nullable(),
  action_id: z.string(),
});

export const unitProgressSummaryTupleRowSchema = z.object({
  media_id: z.string(),
  run_id: z.string(),
  unit_id: z.string(),
});

export interface UnitProgressSummaryTuple {
  readonly mediaId: string;
  readonly runId: string;
  readonly unitId: string;
}

export function parseUnitProgressSummaryTupleRow(raw: unknown): UnitProgressSummaryTuple {
  const row = unitProgressSummaryTupleRowSchema.parse(raw);
  return {
    mediaId: row.media_id,
    runId: row.run_id,
    unitId: row.unit_id,
  };
}

export const manualMediaRowSchema = z.object({
  id: z.string(),
  scope_id: z.string(),
  kind: primaryMediaKindSchema,
  tracking_format: trackingUnitTypeSchema,
  title: z.string(),
  total_units: z.number().int().nullable(),
  runtime_minutes: z.number().nullable(),
  last_chapter_label: z.string().nullable(),
  release_status: mediaReleaseStatusSchema,
  created_at: z.string(),
  updated_at: z.string(),
});

export const trackingEventRowSchema = z.object({
  id: z.number().int(),
  action_id: z.string(),
  scope_id: z.string(),
  media_id: z.string(),
  run_id: z.string(),
  event_type: trackingEventTypeSchema,
  payload_json: z.string(),
  payload_hash: z.string(),
  expected_revision: z.number().int(),
  created_at: z.string(),
});

export const outboxRowSchema = z.object({
  id: z.number().int(),
  action_id: z.string(),
  scope_id: z.string(),
  media_id: z.string(),
  event_type: trackingEventTypeSchema,
  payload_json: z.string(),
  payload_hash: z.string(),
  expected_revision: z.number().int(),
  status: outboxStatusSchema,
  attempt_count: z.number().int(),
  last_error: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});

export const countRowSchema = z.object({
  total: z.number().int(),
});

export const localMetaRowSchema = z.object({
  value: z.string(),
});

export const entryConflictRowSchema = z.object({
  conflict_payload_json: z.string().nullable(),
});

export const statusUndoPayloadSchema = z.object({
  previousStatus: trackingStatusSchema,
  nextStatus: trackingStatusSchema,
});

export const scoreUndoPayloadSchema = z.object({
  previousScore: z.number().int().min(0).max(100).nullable(),
  nextScore: z.number().int().min(0).max(100).nullable(),
});

export const noteUndoPayloadSchema = z.object({
  previousNote: z.string().nullable(),
  nextNote: z.string().nullable(),
});

export const favoriteUndoPayloadSchema = z.object({
  previousFavorite: z.boolean(),
  nextFavorite: z.boolean(),
});

export const showcaseUndoPayloadSchema = z.object({
  previousShowcase: z.boolean(),
  nextShowcase: z.boolean(),
});

export const chapterUndoPayloadSchema = z.object({
  previousChapterProgress: chapterProgressModeSchema,
  nextChapterProgress: chapterProgressModeSchema,
});

export const unitUndoPayloadSchema = z.object({
  unitId: z.string(),
  runId: z.string(),
  unitType: z.enum(['movie', 'episode', 'chapter', 'volume']),
});

export const movieUndoPayloadSchema = z.object({
  runId: z.string(),
});

export const episodeProgressUnitSnapshotSchema = z.object({
  unitId: z.string(),
  unitType: z.enum(['movie', 'episode', 'chapter', 'volume']),
  runtimeMinutes: z.number().nullable(),
  runtimeIsEstimate: z.boolean(),
});

export const setEpisodeProgressUndoPayloadSchema = z.object({
  runId: z.string(),
  previousEpisodeProgress: episodeProgressSchema.nullable(),
  nextEpisodeProgress: episodeProgressSchema.nullable(),
  completedUnits: z.array(z.string()),
  undoneUnitIds: z.array(z.string()),
  completedUnitPayloads: z.array(episodeProgressUnitSnapshotSchema).optional(),
});

export const setChapterUnitsUndoPayloadSchema = z.object({
  runId: z.string(),
  previousChapterProgress: chapterProgressModeSchema,
  nextChapterProgress: chapterProgressModeSchema,
  completedUnits: z.array(z.string()),
  undoneUnitIds: z.array(z.string()),
});

export type TrackingEventRow = TrackingEventRecord & { readonly seqId: number };

export function parseUserMediaRow(raw: unknown): UserMediaEntry {
  const row = userMediaRowSchema.parse(raw);
  const chapterRaw: unknown = JSON.parse(row.chapter_progress_json);
  const chapterProgress = chapterProgressModeSchema.parse(chapterRaw);
  const episodeProgressRaw: unknown =
    row.episode_progress_json !== undefined && row.episode_progress_json !== null
      ? JSON.parse(row.episode_progress_json)
      : null;
  const episodeProgress =
    episodeProgressRaw === null ? null : episodeProgressSchema.parse(episodeProgressRaw);
  return {
    id: row.id,
    scopeId: row.scope_id,
    mediaId: row.media_id,
    mediaKind: row.media_kind,
    trackingFormat: row.tracking_format,
    status: row.status,
    score: row.score,
    isFavorite: row.is_favorite === 1,
    privateNote: row.private_note,
    showInShowcase: row.show_in_showcase === 1,
    activeRunId: row.active_run_id,
    runCount: row.run_count,
    chapterProgress,
    episodeProgress,
    revision: row.revision,
    updatedAt: row.updated_at,
    lastProgressAt: row.last_progress_at ?? null,
    syncState: row.sync_state,
    isManual: row.is_manual === 1,
    snapshotTitle: row.snapshot_title,
    snapshotPosterUrl: row.snapshot_poster_url,
    snapshotTotalUnits: row.snapshot_total_units,
    snapshotReleaseStatus: row.snapshot_release_status,
    snapshotRuntimeMinutes: row.snapshot_runtime_minutes,
  };
}

export function parseUnitProgressRow(raw: unknown): UnitProgressRecord {
  const row = unitProgressRowSchema.parse(raw);
  return {
    id: row.id,
    scopeId: row.scope_id,
    mediaId: row.media_id,
    unitId: row.unit_id,
    runId: row.run_id,
    unitType: row.unit_type,
    runtimeMinutes: row.runtime_minutes,
    runtimeIsEstimate: row.runtime_is_estimate === 1,
    completedAt: row.completed_at,
    undoneAt: row.undone_at,
    actionId: row.action_id,
  };
}

export function parseManualMediaRow(raw: unknown): ManualMediaRecord {
  const row = manualMediaRowSchema.parse(raw);
  return {
    id: row.id,
    scopeId: row.scope_id,
    kind: row.kind,
    trackingFormat: row.tracking_format,
    title: row.title,
    totalUnits: row.total_units,
    runtimeMinutes: row.runtime_minutes,
    lastChapterLabel: row.last_chapter_label,
    releaseStatus: row.release_status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function parseTrackingEventRow(raw: unknown): TrackingEventRow {
  const row = trackingEventRowSchema.parse(raw);
  return {
    seqId: row.id,
    actionId: row.action_id,
    scopeId: row.scope_id,
    mediaId: row.media_id,
    runId: row.run_id,
    eventType: row.event_type,
    payloadJson: row.payload_json,
    payloadHash: row.payload_hash,
    expectedRevision: row.expected_revision,
    createdAt: row.created_at,
  };
}

export function toTrackingEventRecord(parsed: TrackingEventRow): TrackingEventRecord {
  return {
    actionId: parsed.actionId,
    scopeId: parsed.scopeId,
    mediaId: parsed.mediaId,
    runId: parsed.runId,
    eventType: parsed.eventType,
    payloadJson: parsed.payloadJson,
    payloadHash: parsed.payloadHash,
    expectedRevision: parsed.expectedRevision,
    createdAt: parsed.createdAt,
  };
}

export function parseOutboxRow(raw: unknown): OutboxItem {
  const row = outboxRowSchema.parse(raw);
  return {
    id: row.id,
    actionId: row.action_id,
    scopeId: row.scope_id,
    mediaId: row.media_id,
    eventType: row.event_type,
    payloadJson: row.payload_json,
    payloadHash: row.payload_hash,
    expectedRevision: row.expected_revision,
    status: row.status,
    attemptCount: row.attempt_count,
    lastError: row.last_error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function parseEntryConflictRow(raw: unknown): EntryConflictRecord | null {
  const parsedRow = entryConflictRowSchema.parse(raw);
  if (parsedRow.conflict_payload_json === null) {
    return null;
  }
  const parsedJson: unknown = JSON.parse(parsedRow.conflict_payload_json);
  return entryConflictRecordSchema.parse(parsedJson);
}

export const entryTagRowSchema = z.object({
  scope_id: z.string(),
  media_id: z.string(),
  tag_name: z.string(),
  normalized_tag: z.string(),
  created_at: z.string(),
});

export function parseEntryTagRow(raw: unknown): EntryTagRecord {
  const row = entryTagRowSchema.parse(raw);
  return {
    scopeId: row.scope_id,
    mediaId: row.media_id,
    tagName: row.tag_name,
    normalizedTag: row.normalized_tag,
    createdAt: row.created_at,
  };
}

export const monthlyGoalRowSchema = z.object({
  scope_id: z.string(),
  movies_target: z.number().int().nullable(),
  episodes_target: z.number().int().nullable(),
  chapters_target: z.number().int().nullable(),
  updated_at: z.string(),
});

export function parseMonthlyGoalRow(raw: unknown): MonthlyGoalTargets {
  const row = monthlyGoalRowSchema.parse(raw);
  return {
    scopeId: row.scope_id,
    moviesTarget: row.movies_target,
    episodesTarget: row.episodes_target,
    chaptersTarget: row.chapters_target,
    updatedAt: row.updated_at,
  };
}

export const releaseReminderRowSchema = z.object({
  scope_id: z.string(),
  media_id: z.string(),
  enabled: z.number().int(),
  updated_at: z.string(),
});

export function parseReleaseReminderRow(raw: unknown): ReleaseReminderRecord {
  const row = releaseReminderRowSchema.parse(raw);
  return {
    scopeId: row.scope_id,
    mediaId: row.media_id,
    enabled: row.enabled === 1,
    updatedAt: row.updated_at,
  };
}
