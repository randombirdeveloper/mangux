import type {
  MonthlyGoalMetricKind,
  MonthlyGoalProgressItem,
  MonthlyGoalTargetParseResult,
  MonthlyGoalTargetsInput,
  MonthlyGoalTargetsValidationResult,
  MonthlyJournalSummary,
} from './types';

const POSITIVE_INTEGER_REGEX = /^\d+$/;
const MAX_GOAL_TARGET = 100000;

export function parseMonthlyGoalTargetInput(raw: string): MonthlyGoalTargetParseResult {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: true, value: null };
  }
  if (!POSITIVE_INTEGER_REGEX.test(trimmed)) {
    return { ok: false, reason: 'invalidPositiveInteger' };
  }
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed <= 0 || parsed > MAX_GOAL_TARGET) {
    return { ok: false, reason: 'invalidPositiveInteger' };
  }
  return { ok: true, value: parsed };
}

function isValidGoalNumber(value: number | null): boolean {
  if (value === null) {
    return true;
  }
  return Number.isInteger(value) && value > 0 && value <= MAX_GOAL_TARGET;
}

export function validateMonthlyGoalTargets(
  input: MonthlyGoalTargetsInput,
): MonthlyGoalTargetsValidationResult {
  const invalidFields: MonthlyGoalMetricKind[] = [];
  if (!isValidGoalNumber(input.moviesTarget)) {
    invalidFields.push('movies');
  }
  if (!isValidGoalNumber(input.episodesTarget)) {
    invalidFields.push('episodes');
  }
  if (!isValidGoalNumber(input.chaptersTarget)) {
    invalidFields.push('chapters');
  }
  if (invalidFields.length > 0) {
    return { ok: false, invalidFields };
  }
  return { ok: true, value: input };
}

function buildGoalProgressItem(
  kind: MonthlyGoalMetricKind,
  target: number | null,
  current: number,
): MonthlyGoalProgressItem | null {
  if (target === null || !Number.isFinite(target)) {
    return null;
  }
  const safeTarget = Math.floor(target);
  if (safeTarget <= 0) {
    return null;
  }
  const safeCurrent = Math.max(0, Math.floor(current));
  const remaining = Math.max(0, safeTarget - safeCurrent);
  const percentage = Math.min(100, Math.max(0, Math.round((safeCurrent / safeTarget) * 100)));
  return {
    kind,
    target: safeTarget,
    current: safeCurrent,
    remaining,
    percentage,
    isAchieved: safeCurrent >= safeTarget,
  };
}

export function computeMonthlyGoalProgress(
  goals: MonthlyGoalTargetsInput | null,
  monthSummary: MonthlyJournalSummary,
): readonly MonthlyGoalProgressItem[] {
  if (goals === null) {
    return [];
  }
  const candidates: Array<MonthlyGoalProgressItem | null> = [
    buildGoalProgressItem('movies', goals.moviesTarget, monthSummary.moviesCompleted),
    buildGoalProgressItem('episodes', goals.episodesTarget, monthSummary.episodesCompleted),
    buildGoalProgressItem('chapters', goals.chaptersTarget, monthSummary.chaptersCompleted),
  ];
  return candidates.filter((item): item is MonthlyGoalProgressItem => item !== null);
}
