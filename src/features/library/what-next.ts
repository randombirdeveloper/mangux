import type { MediaKind, TrackingStatus, UserMediaEntry } from '@/types';

export type WhatNextCategoryFilter =
  | 'all'
  | 'movie'
  | 'tv'
  | 'series'
  | 'anime'
  | 'manga'
  | 'manhwa'
  | 'manhua';

export type WhatNextDurationBucket = 'any' | 'quick' | 'medium' | 'long';

export type WhatNextEntryBucket = 'quick' | 'medium' | 'long' | 'unknown';

export interface WhatNextFilterOptions {
  readonly category?: WhatNextCategoryFilter;
  readonly duration?: WhatNextDurationBucket;
  readonly includePaused?: boolean;
  readonly includeUnknownWhenDurationFiltered?: boolean;
}

export interface WhatNextPickOptions extends WhatNextFilterOptions {
  readonly excludeMediaId?: string | null;
  readonly rng?: () => number;
}

export interface WhatNextCandidate {
  readonly entry: UserMediaEntry;
  readonly durationBucket: WhatNextEntryBucket;
}

export interface WhatNextPick {
  readonly entry: UserMediaEntry;
  readonly durationBucket: WhatNextEntryBucket;
  readonly status: TrackingStatus;
  readonly candidateCount: number;
}

export function classifyEntryDurationBucket(entry: UserMediaEntry): WhatNextEntryBucket {
  if (entry.trackingFormat === 'movie') {
    const minutes = entry.snapshotRuntimeMinutes;
    if (minutes === null || !Number.isFinite(minutes) || minutes <= 0) {
      return 'unknown';
    }
    if (minutes <= 100) {
      return 'quick';
    }
    if (minutes <= 150) {
      return 'medium';
    }
    return 'long';
  }

  const totalUnits = entry.snapshotTotalUnits;
  if (totalUnits === null || !Number.isFinite(totalUnits) || totalUnits <= 0) {
    return 'unknown';
  }

  if (entry.trackingFormat === 'episode') {
    if (totalUnits <= 12) {
      return 'quick';
    }
    if (totalUnits <= 26) {
      return 'medium';
    }
    return 'long';
  }

  if (totalUnits <= 30) {
    return 'quick';
  }
  if (totalUnits <= 100) {
    return 'medium';
  }
  return 'long';
}

export function matchesWhatNextCategory(
  mediaKind: MediaKind,
  category: WhatNextCategoryFilter,
): boolean {
  if (category === 'all') {
    return true;
  }
  if (category === 'tv') {
    return mediaKind === 'series';
  }
  return mediaKind === category;
}

export function filterWhatNextCandidates(
  entries: readonly UserMediaEntry[],
  options?: WhatNextFilterOptions,
): readonly WhatNextCandidate[] {
  const category = options?.category ?? 'all';
  const duration = options?.duration ?? 'any';
  const includePaused = options?.includePaused ?? false;
  const includeUnknownWhenDurationFiltered = options?.includeUnknownWhenDurationFiltered ?? false;

  const candidates: WhatNextCandidate[] = [];
  for (const entry of entries) {
    const statusAllowed =
      entry.status === 'planned' || (includePaused && entry.status === 'paused');
    if (!statusAllowed) {
      continue;
    }
    if (!matchesWhatNextCategory(entry.mediaKind, category)) {
      continue;
    }
    const bucket = classifyEntryDurationBucket(entry);
    if (
      duration === 'any' ||
      bucket === duration ||
      (includeUnknownWhenDurationFiltered && bucket === 'unknown')
    ) {
      candidates.push({ entry, durationBucket: bucket });
    }
  }
  return candidates;
}

export function pickWhatNext(
  entries: readonly UserMediaEntry[],
  options?: WhatNextPickOptions,
): WhatNextPick | null {
  const candidates = filterWhatNextCandidates(entries, options);
  if (candidates.length === 0) {
    return null;
  }

  const excludeMediaId = options?.excludeMediaId ?? null;
  const filteredPool =
    excludeMediaId !== null && candidates.length > 1
      ? candidates.filter((candidate) => candidate.entry.mediaId !== excludeMediaId)
      : candidates;
  const pool = filteredPool.length > 0 ? filteredPool : candidates;

  const rng = options?.rng ?? Math.random;
  const raw = rng();
  const clamped = Number.isFinite(raw) ? Math.min(0.999999999, Math.max(0, raw)) : 0;
  const selectedIndex = Math.floor(clamped * pool.length);
  const chosen = pool[selectedIndex] ?? pool[0];
  if (chosen === undefined) {
    return null;
  }

  return {
    entry: chosen.entry,
    durationBucket: chosen.durationBucket,
    status: chosen.entry.status,
    candidateCount: candidates.length,
  };
}
