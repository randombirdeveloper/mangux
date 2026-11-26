import type { MediaKind } from '@/types';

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
