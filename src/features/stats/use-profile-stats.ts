import { useMemo } from 'react';
import type { UnitProgressRecord, UserMediaEntry } from '@/types';
import { calculateUserStats } from './calculator';
import type { CalculateStatsOptions, UserStatsSummary } from './types';

export function useProfileStats(
  entries: readonly UserMediaEntry[],
  unitProgress: readonly UnitProgressRecord[],
  options?: CalculateStatsOptions,
): UserStatsSummary {
  const includePending = options?.includePending;
  const pendingOutboxCount = options?.pendingOutboxCount;

  return useMemo(() => {
    const resolvedOptions: CalculateStatsOptions = {
      ...(includePending !== undefined ? { includePending } : {}),
      ...(pendingOutboxCount !== undefined ? { pendingOutboxCount } : {}),
    };
    return calculateUserStats(entries, unitProgress, resolvedOptions);
  }, [entries, unitProgress, includePending, pendingOutboxCount]);
}
