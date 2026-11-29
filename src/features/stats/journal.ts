import { z } from 'zod';
import {
  chapterProgressModeSchema,
  episodeProgressSchema,
  trackingStatusSchema,
  type MediaKind,
  type TrackingEventType,
  type UserMediaEntry,
} from '@/types';
import type {
  BuildWatchReadJournalInput,
  DailyJournalDay,
  WatchReadJournal,
  YearJournalMonth,
} from './types';

type CompletionCategory = 'movie' | 'episode' | 'chapter';

interface UtcDateParts {
  readonly year: number;
  readonly monthIndex: number;
  readonly day: number;
  readonly monthKey: string;
  readonly dateKey: string;
  readonly weekdayIndex: number;
}

interface MonthKeyParts {
  readonly year: number;
  readonly monthIndex: number;
  readonly monthKey: string;
}

interface UnitCompletionItem {
  readonly actionId: string;
  readonly mediaId: string;
  readonly runId: string;
  readonly unitId: string | null;
  readonly category: CompletionCategory;
  readonly count: number;
  readonly dateKey: string;
  readonly monthKey: string;
  readonly year: number;
}

interface TitleCompletionItem {
  readonly actionId: string;
  readonly mediaId: string;
  readonly monthKey: string;
}

interface DayBucket {
  movies: number;
  episodes: number;
  chapters: number;
}

const MONTH_KEY_REGEX = /^(\d{4})-(0[1-9]|1[0-2])$/;

const undoPayloadSchema = z.object({
  undoneActionId: z.string().min(1).optional(),
  targetActionId: z.string().min(1).optional(),
  actionId: z.string().min(1).optional(),
  runId: z.string().min(1).optional(),
  unitId: z.string().min(1).optional(),
});

const completeMoviePayloadSchema = z.object({
  runId: z.string().min(1).optional(),
});

const completeUnitPayloadSchema = z.object({
  unitId: z.string().min(1),
  runId: z.string().min(1).optional(),
  unitType: z.enum(['movie', 'episode', 'chapter', 'volume']).optional(),
});

const setEpisodeProgressPayloadSchema = z.object({
  runId: z.string().min(1).optional(),
  previousEpisodeProgress: episodeProgressSchema.nullable().optional(),
  nextEpisodeProgress: episodeProgressSchema.nullable().optional(),
  completedUnits: z.array(z.string()).optional(),
  undoneUnitIds: z.array(z.string()).optional(),
});

const setChapterUnitsPayloadSchema = z.object({
  runId: z.string().min(1).optional(),
  previousChapterProgress: chapterProgressModeSchema.optional(),
  nextChapterProgress: chapterProgressModeSchema.optional(),
  completedUnits: z.array(z.string()).optional(),
  undoneUnitIds: z.array(z.string()).optional(),
});

const setCounterPayloadSchema = z.object({
  previousChapterProgress: chapterProgressModeSchema.optional(),
  nextChapterProgress: chapterProgressModeSchema.optional(),
});

const statusChangePayloadSchema = z.object({
  previousStatus: trackingStatusSchema.optional(),
  nextStatus: trackingStatusSchema,
});

function safeParseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function parseUtcDateParts(iso: string): UtcDateParts | null {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) {
    return null;
  }
  const date = new Date(ms);
  const year = date.getUTCFullYear();
  const monthIndex = date.getUTCMonth();
  const day = date.getUTCDate();
  const weekdayIndex = date.getUTCDay();
  const monthKey = `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
  const dateKey = `${monthKey}-${String(day).padStart(2, '0')}`;
  return {
    year,
    monthIndex,
    day,
    monthKey,
    dateKey,
    weekdayIndex,
  };
}

export function parseMonthKeyParts(raw: string | undefined): MonthKeyParts | null {
  if (raw === undefined) {
    return null;
  }
  const match = MONTH_KEY_REGEX.exec(raw.trim());
  if (match === null || match[1] === undefined || match[2] === undefined) {
    return null;
  }
  const year = Number(match[1]);
  const monthNumber = Number(match[2]);
  if (!Number.isInteger(year) || !Number.isInteger(monthNumber) || monthNumber < 1 || monthNumber > 12) {
    return null;
  }
  return {
    year,
    monthIndex: monthNumber - 1,
    monthKey: `${year}-${String(monthNumber).padStart(2, '0')}`,
  };
}

export function shiftJournalMonthKey(monthKey: string, deltaMonths: number): string {
  const parsed = parseMonthKeyParts(monthKey);
  if (parsed === null) {
    return monthKey;
  }
  const date = new Date(Date.UTC(parsed.year, parsed.monthIndex + deltaMonths, 1));
  const nextYear = date.getUTCFullYear();
  const nextMonth = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${nextYear}-${nextMonth}`;
}

function getDaysInUtcMonth(year: number, monthIndex: number): number {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

function resolveCategoryFromMediaKind(kind: MediaKind): CompletionCategory {
  if (kind === 'movie') {
    return 'movie';
  }
  if (kind === 'series' || kind === 'anime') {
    return 'episode';
  }
  return 'chapter';
}

function resolveCategoryFromEntry(entry: UserMediaEntry | undefined): CompletionCategory {
  if (entry === undefined) {
    return 'episode';
  }
  if (entry.trackingFormat === 'movie') {
    return 'movie';
  }
  if (entry.trackingFormat === 'episode') {
    return 'episode';
  }
  if (entry.trackingFormat === 'chapter') {
    return 'chapter';
  }
  return resolveCategoryFromMediaKind(entry.mediaKind);
}

function extractUndoTargetActionId(
  eventType: TrackingEventType,
  payloadRaw: unknown,
): string | null {
  const parsed = undoPayloadSchema.safeParse(payloadRaw);
  if (!parsed.success) {
    return null;
  }
  if (parsed.data.undoneActionId !== undefined) {
    return parsed.data.undoneActionId;
  }
  if (parsed.data.targetActionId !== undefined) {
    return parsed.data.targetActionId;
  }
  if ((eventType === 'undo_movie' || eventType === 'undo_unit') && parsed.data.actionId !== undefined) {
    return parsed.data.actionId;
  }
  return null;
}

function cancelActiveUnitCompletion(
  completions: UnitCompletionItem[],
  mediaId: string,
  runId: string,
  unitId: string,
): void {
  for (let i = completions.length - 1; i >= 0; i -= 1) {
    const item = completions[i];
    if (
      item !== undefined &&
      item.mediaId === mediaId &&
      item.runId === runId &&
      item.unitId === unitId
    ) {
      completions.splice(i, 1);
      return;
    }
  }
}

function cancelActiveMovieCompletion(
  completions: UnitCompletionItem[],
  titleCompletions: TitleCompletionItem[],
  mediaId: string,
  runId: string,
): void {
  for (let i = completions.length - 1; i >= 0; i -= 1) {
    const item = completions[i];
    if (
      item !== undefined &&
      item.category === 'movie' &&
      item.mediaId === mediaId &&
      item.runId === runId
    ) {
      completions.splice(i, 1);
      for (let t = titleCompletions.length - 1; t >= 0; t -= 1) {
        const titleItem = titleCompletions[t];
        if (titleItem !== undefined && titleItem.actionId === item.actionId) {
          titleCompletions.splice(t, 1);
          break;
        }
      }
      return;
    }
  }
}

function hasActiveUnitCompletion(
  completions: readonly UnitCompletionItem[],
  mediaId: string,
  runId: string,
  unitId: string,
): boolean {
  return completions.some(
    (item) => item.mediaId === mediaId && item.runId === runId && item.unitId === unitId,
  );
}

function hasActiveMovieRun(
  completions: readonly UnitCompletionItem[],
  mediaId: string,
  runId: string,
): boolean {
  return completions.some(
    (item) => item.category === 'movie' && item.mediaId === mediaId && item.runId === runId,
  );
}

export function buildWatchReadJournal(input: BuildWatchReadJournalInput): WatchReadJournal {
  const referenceParts =
    (input.referenceIso !== undefined ? parseUtcDateParts(input.referenceIso) : null) ??
    parseUtcDateParts(new Date().toISOString()) ?? {
      year: 2026,
      monthIndex: 0,
      day: 1,
      monthKey: '2026-01',
      dateKey: '2026-01-01',
      weekdayIndex: 4,
    };

  const selectedMonth = parseMonthKeyParts(input.monthKey) ?? {
    year: referenceParts.year,
    monthIndex: referenceParts.monthIndex,
    monthKey: referenceParts.monthKey,
  };
  const selectedYear =
    input.year !== undefined && Number.isInteger(input.year) && input.year >= 1900 && input.year <= 2999
      ? input.year
      : selectedMonth.year;

  const entriesByMediaId = new Map<string, UserMediaEntry>();
  for (const entry of input.entries) {
    entriesByMediaId.set(entry.mediaId, entry);
  }

  const sortedEvents = input.events
    .map((event, index) => ({
      event,
      index,
      ms: Date.parse(event.createdAt),
    }))
    .sort((left, right) => {
      const leftValid = Number.isFinite(left.ms);
      const rightValid = Number.isFinite(right.ms);
      if (leftValid && rightValid && left.ms !== right.ms) {
        return left.ms - right.ms;
      }
      return left.index - right.index;
    });

  const deletedEventActionIds = new Set<string>();
  const latestDeleteMsByMediaId = new Map<string, number>();
  const deletedMediaWithoutReAdd = new Set<string>();
  const priorActionsByMediaId = new Map<string, string[]>();

  for (const item of sortedEvents) {
    const { event, ms } = item;
    const priorList = priorActionsByMediaId.get(event.mediaId) ?? [];
    if (event.eventType === 'delete_entry') {
      for (const priorActionId of priorList) {
        deletedEventActionIds.add(priorActionId);
      }
      deletedEventActionIds.add(event.actionId);
      priorList.length = 0;
      if (Number.isFinite(ms)) {
        latestDeleteMsByMediaId.set(event.mediaId, ms);
      }
      deletedMediaWithoutReAdd.add(event.mediaId);
    } else {
      if (event.eventType === 'add') {
        deletedMediaWithoutReAdd.delete(event.mediaId);
      }
      priorList.push(event.actionId);
      priorActionsByMediaId.set(event.mediaId, priorList);
    }
  }

  const undoneActionIds = new Set<string>();
  const undoCompensationActionIds = new Set<string>();
  const parsedPayloadsByActionId = new Map<string, unknown>();

  for (const { event } of sortedEvents) {
    if (deletedEventActionIds.has(event.actionId)) {
      continue;
    }
    const payloadRaw = safeParseJson(event.payloadJson);
    parsedPayloadsByActionId.set(event.actionId, payloadRaw);
    const targetActionId = extractUndoTargetActionId(event.eventType, payloadRaw);
    if (targetActionId !== null) {
      undoneActionIds.add(targetActionId);
      undoCompensationActionIds.add(event.actionId);
    } else if (event.eventType === 'undo_movie' || event.eventType === 'undo_unit') {
      undoCompensationActionIds.add(event.actionId);
    }
  }

  const undoneUnitByActionAndUnit = new Set<string>();
  const undoneMovieActionIds = new Set<string>();
  const activeMovieUnitByActionId = new Set<string>();

  for (const record of input.unitProgress) {
    if (record.undoneAt !== null) {
      undoneUnitByActionAndUnit.add(`${record.actionId}::${record.unitId}`);
      if (record.unitType === 'movie') {
        undoneMovieActionIds.add(record.actionId);
      }
    } else if (record.unitType === 'movie') {
      activeMovieUnitByActionId.add(record.actionId);
    }
  }

  const unitCompletions: UnitCompletionItem[] = [];
  const titleCompletions: TitleCompletionItem[] = [];
  const handledEventActionIds = new Set<string>();
  const handledUnitKeys = new Set<string>();

  for (const { event } of sortedEvents) {
    if (deletedEventActionIds.has(event.actionId)) {
      continue;
    }
    if (undoneActionIds.has(event.actionId)) {
      continue;
    }

    const payloadRaw = parsedPayloadsByActionId.get(event.actionId);

    if (event.eventType === 'undo_movie') {
      const parsed = undoPayloadSchema.safeParse(payloadRaw);
      const targetRunId = parsed.success && parsed.data.runId !== undefined ? parsed.data.runId : event.runId;
      cancelActiveMovieCompletion(unitCompletions, titleCompletions, event.mediaId, targetRunId);
      continue;
    }

    if (event.eventType === 'undo_unit') {
      const parsed = undoPayloadSchema.safeParse(payloadRaw);
      if (parsed.success && parsed.data.unitId !== undefined) {
        const targetRunId = parsed.data.runId !== undefined ? parsed.data.runId : event.runId;
        cancelActiveUnitCompletion(unitCompletions, event.mediaId, targetRunId, parsed.data.unitId);
      }
      continue;
    }

    if (undoCompensationActionIds.has(event.actionId)) {
      continue;
    }

    const dateParts = parseUtcDateParts(event.createdAt);
    if (dateParts === null) {
      continue;
    }

    if (event.eventType === 'complete_movie') {
      if (undoneMovieActionIds.has(event.actionId)) {
        continue;
      }
      const parsed = completeMoviePayloadSchema.safeParse(payloadRaw);
      const runId = parsed.success && parsed.data.runId !== undefined ? parsed.data.runId : event.runId;
      if (!hasActiveMovieRun(unitCompletions, event.mediaId, runId)) {
        unitCompletions.push({
          actionId: event.actionId,
          mediaId: event.mediaId,
          runId,
          unitId: 'movie',
          category: 'movie',
          count: 1,
          dateKey: dateParts.dateKey,
          monthKey: dateParts.monthKey,
          year: dateParts.year,
        });
        titleCompletions.push({
          actionId: event.actionId,
          mediaId: event.mediaId,
          monthKey: dateParts.monthKey,
        });
      }
      handledEventActionIds.add(event.actionId);
      handledUnitKeys.add(`${event.mediaId}::${runId}::movie`);
      continue;
    }

    if (event.eventType === 'complete_unit') {
      const parsed = completeUnitPayloadSchema.safeParse(payloadRaw);
      if (!parsed.success) {
        continue;
      }
      const { unitId } = parsed.data;
      if (undoneUnitByActionAndUnit.has(`${event.actionId}::${unitId}`)) {
        continue;
      }
      const runId = parsed.data.runId ?? event.runId;
      if (parsed.data.unitType === 'volume') {
        handledEventActionIds.add(event.actionId);
        handledUnitKeys.add(`${event.mediaId}::${runId}::${unitId}`);
        continue;
      }
      const category: CompletionCategory =
        parsed.data.unitType === 'movie'
          ? 'movie'
          : parsed.data.unitType === 'episode'
            ? 'episode'
            : parsed.data.unitType === 'chapter'
              ? 'chapter'
              : resolveCategoryFromEntry(entriesByMediaId.get(event.mediaId));

      if (!hasActiveUnitCompletion(unitCompletions, event.mediaId, runId, unitId)) {
        unitCompletions.push({
          actionId: event.actionId,
          mediaId: event.mediaId,
          runId,
          unitId,
          category,
          count: 1,
          dateKey: dateParts.dateKey,
          monthKey: dateParts.monthKey,
          year: dateParts.year,
        });
      }
      handledEventActionIds.add(event.actionId);
      handledUnitKeys.add(`${event.mediaId}::${runId}::${unitId}`);
      continue;
    }

    if (event.eventType === 'set_episode_progress') {
      const parsed = setEpisodeProgressPayloadSchema.safeParse(payloadRaw);
      if (!parsed.success) {
        continue;
      }
      const runId = parsed.data.runId ?? event.runId;
      const undoneIds = parsed.data.undoneUnitIds ?? [];
      for (const unitId of undoneIds) {
        cancelActiveUnitCompletion(unitCompletions, event.mediaId, runId, unitId);
      }
      const completedUnits = parsed.data.completedUnits ?? [];
      if (completedUnits.length > 0) {
        for (const unitId of completedUnits) {
          handledUnitKeys.add(`${event.mediaId}::${runId}::${unitId}`);
          if (undoneUnitByActionAndUnit.has(`${event.actionId}::${unitId}`)) {
            continue;
          }
          if (!hasActiveUnitCompletion(unitCompletions, event.mediaId, runId, unitId)) {
            unitCompletions.push({
              actionId: event.actionId,
              mediaId: event.mediaId,
              runId,
              unitId,
              category: 'episode',
              count: 1,
              dateKey: dateParts.dateKey,
              monthKey: dateParts.monthKey,
              year: dateParts.year,
            });
          }
        }
      } else if (undoneIds.length === 0) {
        const prev = parsed.data.previousEpisodeProgress ?? null;
        const next = parsed.data.nextEpisodeProgress ?? null;
        if (next !== null && next.episodeNumber > 0) {
          const prevCount =
            prev !== null && prev.seasonNumber === next.seasonNumber ? prev.episodeNumber : 0;
          const delta = Math.floor(next.episodeNumber - prevCount);
          if (delta > 0) {
            unitCompletions.push({
              actionId: event.actionId,
              mediaId: event.mediaId,
              runId,
              unitId: null,
              category: 'episode',
              count: delta,
              dateKey: dateParts.dateKey,
              monthKey: dateParts.monthKey,
              year: dateParts.year,
            });
          }
        }
      }
      handledEventActionIds.add(event.actionId);
      continue;
    }

    if (event.eventType === 'set_chapter_units') {
      const parsed = setChapterUnitsPayloadSchema.safeParse(payloadRaw);
      if (!parsed.success) {
        continue;
      }
      const runId = parsed.data.runId ?? event.runId;
      const undoneIds = parsed.data.undoneUnitIds ?? [];
      for (const unitId of undoneIds) {
        cancelActiveUnitCompletion(unitCompletions, event.mediaId, runId, unitId);
      }
      let unitIdsToAdd = parsed.data.completedUnits ?? [];
      if (
        unitIdsToAdd.length === 0 &&
        undoneIds.length === 0 &&
        parsed.data.nextChapterProgress?.mode === 'units'
      ) {
        const prevIds = new Set(
          parsed.data.previousChapterProgress?.mode === 'units'
            ? parsed.data.previousChapterProgress.completedUnitIds
            : [],
        );
        unitIdsToAdd = parsed.data.nextChapterProgress.completedUnitIds.filter(
          (id) => !prevIds.has(id),
        );
      }
      for (const unitId of unitIdsToAdd) {
        handledUnitKeys.add(`${event.mediaId}::${runId}::${unitId}`);
        if (undoneUnitByActionAndUnit.has(`${event.actionId}::${unitId}`)) {
          continue;
        }
        if (!hasActiveUnitCompletion(unitCompletions, event.mediaId, runId, unitId)) {
          unitCompletions.push({
            actionId: event.actionId,
            mediaId: event.mediaId,
            runId,
            unitId,
            category: 'chapter',
            count: 1,
            dateKey: dateParts.dateKey,
            monthKey: dateParts.monthKey,
            year: dateParts.year,
          });
        }
      }
      handledEventActionIds.add(event.actionId);
      continue;
    }

    if (event.eventType === 'set_counter') {
      const parsed = setCounterPayloadSchema.safeParse(payloadRaw);
      if (!parsed.success) {
        continue;
      }
      const next = parsed.data.nextChapterProgress;
      const prev = parsed.data.previousChapterProgress;
      if (next !== undefined && next.mode === 'counter') {
        const prevCount =
          prev === undefined
            ? 0
            : prev.mode === 'counter'
              ? prev.chapterCount
              : prev.mode === 'units'
                ? prev.completedUnitIds.length
                : 0;
        const delta = Math.floor(next.chapterCount - prevCount);
        if (delta > 0) {
          unitCompletions.push({
            actionId: event.actionId,
            mediaId: event.mediaId,
            runId: event.runId,
            unitId: null,
            category: 'chapter',
            count: delta,
            dateKey: dateParts.dateKey,
            monthKey: dateParts.monthKey,
            year: dateParts.year,
          });
        }
      }
      handledEventActionIds.add(event.actionId);
      continue;
    }

    if (event.eventType === 'status_change') {
      const parsed = statusChangePayloadSchema.safeParse(payloadRaw);
      if (!parsed.success) {
        continue;
      }
      if (parsed.data.nextStatus === 'completed' && parsed.data.previousStatus !== 'completed') {
        titleCompletions.push({
          actionId: event.actionId,
          mediaId: event.mediaId,
          monthKey: dateParts.monthKey,
        });
        const entry = entriesByMediaId.get(event.mediaId);
        const isMovieAction =
          activeMovieUnitByActionId.has(event.actionId) || entry?.trackingFormat === 'movie';
        if (
          isMovieAction &&
          !undoneMovieActionIds.has(event.actionId) &&
          !hasActiveMovieRun(unitCompletions, event.mediaId, event.runId)
        ) {
          unitCompletions.push({
            actionId: event.actionId,
            mediaId: event.mediaId,
            runId: event.runId,
            unitId: 'movie',
            category: 'movie',
            count: 1,
            dateKey: dateParts.dateKey,
            monthKey: dateParts.monthKey,
            year: dateParts.year,
          });
          handledUnitKeys.add(`${event.mediaId}::${event.runId}::movie`);
        }
        handledEventActionIds.add(event.actionId);
      }
    }
  }

  for (const record of input.unitProgress) {
    if (record.undoneAt !== null) {
      continue;
    }
    if (record.unitType === 'volume') {
      continue;
    }
    if (
      handledEventActionIds.has(record.actionId) ||
      undoneActionIds.has(record.actionId) ||
      deletedEventActionIds.has(record.actionId)
    ) {
      continue;
    }
    const unitKey = `${record.mediaId}::${record.runId}::${record.unitId}`;
    if (handledUnitKeys.has(unitKey)) {
      continue;
    }
    const completedMs = Date.parse(record.completedAt);
    const deleteMs = latestDeleteMsByMediaId.get(record.mediaId);
    if (
      deletedMediaWithoutReAdd.has(record.mediaId) &&
      deleteMs !== undefined &&
      Number.isFinite(completedMs) &&
      completedMs <= deleteMs
    ) {
      continue;
    }
    const dateParts = parseUtcDateParts(record.completedAt);
    if (dateParts === null) {
      continue;
    }
    if (record.unitType === 'movie') {
      if (!hasActiveMovieRun(unitCompletions, record.mediaId, record.runId)) {
        unitCompletions.push({
          actionId: record.actionId,
          mediaId: record.mediaId,
          runId: record.runId,
          unitId: record.unitId,
          category: 'movie',
          count: 1,
          dateKey: dateParts.dateKey,
          monthKey: dateParts.monthKey,
          year: dateParts.year,
        });
        titleCompletions.push({
          actionId: record.actionId,
          mediaId: record.mediaId,
          monthKey: dateParts.monthKey,
        });
      }
      handledUnitKeys.add(unitKey);
      continue;
    }
    const category: CompletionCategory = record.unitType === 'chapter' ? 'chapter' : 'episode';
    if (!hasActiveUnitCompletion(unitCompletions, record.mediaId, record.runId, record.unitId)) {
      unitCompletions.push({
        actionId: record.actionId,
        mediaId: record.mediaId,
        runId: record.runId,
        unitId: record.unitId,
        category,
        count: 1,
        dateKey: dateParts.dateKey,
        monthKey: dateParts.monthKey,
        year: dateParts.year,
      });
      handledUnitKeys.add(unitKey);
    }
  }

  const dayBuckets = new Map<string, DayBucket>();
  const availableMonthSet = new Set<string>([referenceParts.monthKey]);
  const activeDayKeysInYear = new Set<string>();

  for (const item of unitCompletions) {
    availableMonthSet.add(item.monthKey);
    if (item.year === selectedYear && item.count > 0) {
      activeDayKeysInYear.add(item.dateKey);
    }
    const bucket = dayBuckets.get(item.dateKey) ?? { movies: 0, episodes: 0, chapters: 0 };
    if (item.category === 'movie') {
      bucket.movies += item.count;
    } else if (item.category === 'episode') {
      bucket.episodes += item.count;
    } else {
      bucket.chapters += item.count;
    }
    dayBuckets.set(item.dateKey, bucket);
  }

  for (const titleItem of titleCompletions) {
    availableMonthSet.add(titleItem.monthKey);
  }

  const daysInSelectedMonth = getDaysInUtcMonth(selectedMonth.year, selectedMonth.monthIndex);
  const dailyDays: DailyJournalDay[] = [];
  let monthMovies = 0;
  let monthEpisodes = 0;
  let monthChapters = 0;
  let monthActiveDays = 0;

  for (let day = 1; day <= daysInSelectedMonth; day += 1) {
    const dateKey = `${selectedMonth.monthKey}-${String(day).padStart(2, '0')}`;
    const weekdayIndex = new Date(
      Date.UTC(selectedMonth.year, selectedMonth.monthIndex, day),
    ).getUTCDay();
    const bucket = dayBuckets.get(dateKey);
    const movies = bucket?.movies ?? 0;
    const episodes = bucket?.episodes ?? 0;
    const chapters = bucket?.chapters ?? 0;
    const count = movies + episodes + chapters;
    if (count > 0) {
      monthActiveDays += 1;
    }
    monthMovies += movies;
    monthEpisodes += episodes;
    monthChapters += chapters;
    dailyDays.push({
      dateKey,
      dayOfMonth: day,
      weekdayIndex,
      count,
      movies,
      episodes,
      chapters,
    });
  }

  const monthTitlesCompleted = titleCompletions.filter(
    (item) => item.monthKey === selectedMonth.monthKey,
  ).length;

  const yearMonthBuckets = new Map<string, DayBucket>();
  for (const item of unitCompletions) {
    if (item.year !== selectedYear) {
      continue;
    }
    const bucket = yearMonthBuckets.get(item.monthKey) ?? { movies: 0, episodes: 0, chapters: 0 };
    if (item.category === 'movie') {
      bucket.movies += item.count;
    } else if (item.category === 'episode') {
      bucket.episodes += item.count;
    } else {
      bucket.chapters += item.count;
    }
    yearMonthBuckets.set(item.monthKey, bucket);
  }

  const yearMonths: YearJournalMonth[] = [];
  let totalMovies = 0;
  let totalEpisodes = 0;
  let totalChapters = 0;

  for (let monthIndex = 0; monthIndex < 12; monthIndex += 1) {
    const monthKey = `${selectedYear}-${String(monthIndex + 1).padStart(2, '0')}`;
    const bucket = yearMonthBuckets.get(monthKey);
    const movies = bucket?.movies ?? 0;
    const episodes = bucket?.episodes ?? 0;
    const chapters = bucket?.chapters ?? 0;
    const actions = movies + episodes + chapters;
    totalMovies += movies;
    totalEpisodes += episodes;
    totalChapters += chapters;
    yearMonths.push({
      monthKey,
      monthIndex,
      movies,
      episodes,
      chapters,
      actions,
    });
  }

  const availableMonths = Array.from(availableMonthSet).sort((left, right) =>
    left.localeCompare(right),
  );

  return {
    monthSummary: {
      monthKey: selectedMonth.monthKey,
      moviesCompleted: monthMovies,
      episodesCompleted: monthEpisodes,
      chaptersCompleted: monthChapters,
      titlesCompleted: monthTitlesCompleted,
      activeDays: monthActiveDays,
      totalActions: monthMovies + monthEpisodes + monthChapters,
    },
    yearReport: {
      year: selectedYear,
      totalMovies,
      totalEpisodes,
      totalChapters,
      totalActiveDays: activeDayKeysInYear.size,
      months: yearMonths,
    },
    dailyCalendar: {
      monthKey: selectedMonth.monthKey,
      days: dailyDays,
    },
    availableMonths,
  };
}
