import type {
  MediaKind,
  TrackingEventRecord,
  UnitProgressRecord,
  UserMediaEntry,
} from '@/types';

export interface CalculateStatsOptions {
  readonly includePending?: boolean;
  readonly pendingOutboxCount?: number;
}

export interface UserStatsSummary {
  readonly confirmedWatchMinutes: number;
  readonly estimatedWatchMinutes: number;
  readonly totalWatchMinutes: number;
  readonly watchRuntimeCoverageRatio: number;
  readonly knownRuntimeUnits: number;
  readonly totalWatchUnits: number;
  readonly completedMovies: number;
  readonly completedEpisodes: number;
  readonly chaptersRead: number;
  readonly volumesRead: number;
  readonly countsByKind: Record<MediaKind, number>;
  readonly averageScoreOutOfTen: number | null;
  readonly scoredCount: number;
  readonly totalEntries: number;
  readonly pendingSyncCount: number;
}

export interface BuildWatchReadJournalInput {
  readonly events: readonly TrackingEventRecord[];
  readonly unitProgress: readonly UnitProgressRecord[];
  readonly entries: readonly UserMediaEntry[];
  readonly referenceIso?: string;
  readonly monthKey?: string;
  readonly year?: number;
}

export interface DailyJournalDay {
  readonly dateKey: string;
  readonly dayOfMonth: number;
  readonly weekdayIndex: number;
  readonly count: number;
  readonly movies: number;
  readonly episodes: number;
  readonly chapters: number;
}

export interface DailyJournalCalendar {
  readonly monthKey: string;
  readonly days: readonly DailyJournalDay[];
}

export interface MonthlyJournalSummary {
  readonly monthKey: string;
  readonly moviesCompleted: number;
  readonly episodesCompleted: number;
  readonly chaptersCompleted: number;
  readonly titlesCompleted: number;
  readonly activeDays: number;
  readonly totalActions: number;
}

export interface YearJournalMonth {
  readonly monthKey: string;
  readonly monthIndex: number;
  readonly movies: number;
  readonly episodes: number;
  readonly chapters: number;
  readonly actions: number;
}

export interface YearJournalReport {
  readonly year: number;
  readonly totalMovies: number;
  readonly totalEpisodes: number;
  readonly totalChapters: number;
  readonly totalActiveDays: number;
  readonly months: readonly YearJournalMonth[];
}

export interface WatchReadJournal {
  readonly monthSummary: MonthlyJournalSummary;
  readonly yearReport: YearJournalReport;
  readonly dailyCalendar: DailyJournalCalendar;
  readonly availableMonths: readonly string[];
}

export type MonthlyGoalMetricKind = 'movies' | 'episodes' | 'chapters';

export interface MonthlyGoalTargetsInput {
  readonly moviesTarget: number | null;
  readonly episodesTarget: number | null;
  readonly chaptersTarget: number | null;
}

export interface MonthlyGoalProgressItem {
  readonly kind: MonthlyGoalMetricKind;
  readonly target: number;
  readonly current: number;
  readonly remaining: number;
  readonly percentage: number;
  readonly isAchieved: boolean;
}

export type MonthlyGoalTargetParseResult =
  | { readonly ok: true; readonly value: number | null }
  | { readonly ok: false; readonly reason: 'invalidPositiveInteger' };

export type MonthlyGoalTargetsValidationResult =
  | { readonly ok: true; readonly value: MonthlyGoalTargetsInput }
  | { readonly ok: false; readonly invalidFields: readonly MonthlyGoalMetricKind[] };
