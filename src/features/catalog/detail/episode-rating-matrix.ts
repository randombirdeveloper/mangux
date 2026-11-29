import type { RatingTierKey } from '@/theme';
import type { MediaSeason, MediaUnit } from '@/types';

export interface EpisodeRatingCell {
  readonly unit: MediaUnit;
  readonly seasonNumber: number;
  readonly episodeNumber: number;
  readonly scoreOutOfTen: number | null;
  readonly voteCount: number | null;
  readonly tier: RatingTierKey;
}

export interface SeasonRatingColumn {
  readonly seasonId: string | null;
  readonly seasonNumber: number;
  readonly title: string | null;
  readonly averageScore: number | null;
  readonly ratedCount: number;
  readonly cellsByEpisodeNumber: Readonly<Record<number, EpisodeRatingCell>>;
}

export interface EpisodeRatingSummary {
  readonly averageScore: number | null;
  readonly ratedCount: number;
  readonly totalEpisodes: number;
  readonly highest: EpisodeRatingCell | null;
  readonly lowest: EpisodeRatingCell | null;
}

export interface EpisodeRatingMatrix {
  readonly mode: 'multiSeason' | 'singleSeason';
  readonly hasAnyRating: boolean;
  readonly columns: readonly SeasonRatingColumn[];
  readonly episodeNumbers: readonly number[];
  readonly flatCells: readonly EpisodeRatingCell[];
  readonly summary: EpisodeRatingSummary;
}

interface ParsedUnitNumber {
  readonly seasonNumber: number | null;
  readonly episodeNumber: number | null;
}

const SEASON_EPISODE_PATTERN = /S(\d+)\s*[EBM]\s*(\d+)/i;
const EPISODE_ONLY_PATTERN = /^(?:EP\.?|E|B)\s*(\d+)$/i;
const PLAIN_NUMBER_PATTERN = /^(\d+)$/;
const MAX_SEQUENCE_GAP_FILL = 50;

function roundToOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

function parsePositiveInt(raw: string | undefined): number | null {
  if (raw === undefined) {
    return null;
  }
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    return null;
  }
  return parsed;
}

function parseNumberLabel(label: string): ParsedUnitNumber {
  const trimmed = label.trim();
  const seasonEpMatch = SEASON_EPISODE_PATTERN.exec(trimmed);
  if (seasonEpMatch !== null) {
    return {
      seasonNumber: parsePositiveInt(seasonEpMatch[1]),
      episodeNumber: parsePositiveInt(seasonEpMatch[2]),
    };
  }
  const epOnlyMatch = EPISODE_ONLY_PATTERN.exec(trimmed);
  if (epOnlyMatch !== null) {
    return {
      seasonNumber: null,
      episodeNumber: parsePositiveInt(epOnlyMatch[1]),
    };
  }
  const plainMatch = PLAIN_NUMBER_PATTERN.exec(trimmed);
  if (plainMatch !== null) {
    return {
      seasonNumber: null,
      episodeNumber: parsePositiveInt(plainMatch[1]),
    };
  }
  return {
    seasonNumber: null,
    episodeNumber: null,
  };
}

export function normalizeScoreToTen(score: number, scale: number): number | null {
  if (!Number.isFinite(score) || !Number.isFinite(scale) || score < 0 || scale <= 0) {
    return null;
  }
  const scaled = (score / scale) * 10;
  const clamped = Math.min(10, Math.max(0, scaled));
  return roundToOneDecimal(clamped);
}

export function resolveRatingTier(scoreOutOfTen: number | null): RatingTierKey {
  if (scoreOutOfTen === null || !Number.isFinite(scoreOutOfTen)) {
    return 'unrated';
  }
  if (scoreOutOfTen >= 9.7) {
    return 'absoluteCinema';
  }
  if (scoreOutOfTen >= 9.0) {
    return 'awesome';
  }
  if (scoreOutOfTen >= 8.0) {
    return 'great';
  }
  if (scoreOutOfTen >= 7.0) {
    return 'good';
  }
  if (scoreOutOfTen >= 6.0) {
    return 'regular';
  }
  if (scoreOutOfTen >= 5.0) {
    return 'bad';
  }
  return 'garbage';
}

function compareCellsOrder(a: EpisodeRatingCell, b: EpisodeRatingCell): number {
  if (a.seasonNumber !== b.seasonNumber) {
    return a.seasonNumber - b.seasonNumber;
  }
  if (a.episodeNumber !== b.episodeNumber) {
    return a.episodeNumber - b.episodeNumber;
  }
  if (a.unit.sortKey !== b.unit.sortKey) {
    return a.unit.sortKey - b.unit.sortKey;
  }
  if (a.unit.id < b.unit.id) {
    return -1;
  }
  if (a.unit.id > b.unit.id) {
    return 1;
  }
  return 0;
}

function isBetterExtreme(
  candidate: EpisodeRatingCell,
  current: EpisodeRatingCell,
  direction: 'highest' | 'lowest',
): boolean {
  if (candidate.scoreOutOfTen === null) {
    return false;
  }
  if (current.scoreOutOfTen === null) {
    return true;
  }
  if (candidate.scoreOutOfTen !== current.scoreOutOfTen) {
    return direction === 'highest'
      ? candidate.scoreOutOfTen > current.scoreOutOfTen
      : candidate.scoreOutOfTen < current.scoreOutOfTen;
  }
  const candidateVotes = candidate.voteCount ?? -1;
  const currentVotes = current.voteCount ?? -1;
  if (candidateVotes !== currentVotes) {
    return candidateVotes > currentVotes;
  }
  return compareCellsOrder(candidate, current) < 0;
}

export function buildEpisodeRatingMatrix(
  seasons: readonly MediaSeason[],
  units: readonly MediaUnit[],
): EpisodeRatingMatrix {
  const seasonById = new Map<string, MediaSeason>();
  const seasonByNumber = new Map<number, MediaSeason>();

  for (const season of seasons) {
    seasonById.set(season.id, season);
    if (!season.isSpecial && season.seasonNumber > 0 && !seasonByNumber.has(season.seasonNumber)) {
      seasonByNumber.set(season.seasonNumber, season);
    }
  }

  const eligibleUnits = [...units]
    .filter((unit) => {
      if (unit.unitType !== 'episode' || unit.isSpecial) {
        return false;
      }
      if (unit.seasonId !== null) {
        const linkedSeason = seasonById.get(unit.seasonId);
        if (linkedSeason !== undefined && (linkedSeason.isSpecial || linkedSeason.seasonNumber <= 0)) {
          return false;
        }
      }
      return true;
    })
    .sort((a, b) => {
      if (a.sortKey !== b.sortKey) {
        return a.sortKey - b.sortKey;
      }
      if (a.id < b.id) {
        return -1;
      }
      if (a.id > b.id) {
        return 1;
      }
      return 0;
    });

  const usedEpisodesBySeason = new Map<number, Set<number>>();
  const nextFallbackEpisodeBySeason = new Map<number, number>();
  const seasonFirstIdByNumber = new Map<number, string>();
  const cellsBySeason = new Map<number, EpisodeRatingCell[]>();

  for (const unit of eligibleUnits) {
    const linkedSeason = unit.seasonId !== null ? seasonById.get(unit.seasonId) : undefined;
    const parsed = parseNumberLabel(unit.numberLabel);
    const seasonNumber = linkedSeason?.seasonNumber ?? parsed.seasonNumber ?? 1;

    if (seasonNumber <= 0) {
      continue;
    }

    let usedEpisodes = usedEpisodesBySeason.get(seasonNumber);
    if (usedEpisodes === undefined) {
      usedEpisodes = new Set<number>();
      usedEpisodesBySeason.set(seasonNumber, usedEpisodes);
    }

    let episodeNumber = parsed.episodeNumber;
    if (episodeNumber === null || usedEpisodes.has(episodeNumber)) {
      let nextFallback = nextFallbackEpisodeBySeason.get(seasonNumber) ?? 1;
      while (usedEpisodes.has(nextFallback)) {
        nextFallback += 1;
      }
      episodeNumber = nextFallback;
      nextFallbackEpisodeBySeason.set(seasonNumber, nextFallback + 1);
    }
    usedEpisodes.add(episodeNumber);

    if (unit.seasonId !== null && !seasonFirstIdByNumber.has(seasonNumber)) {
      seasonFirstIdByNumber.set(seasonNumber, unit.seasonId);
    }

    const rating = unit.sourceRating ?? null;
    const scoreOutOfTen = rating !== null ? normalizeScoreToTen(rating.score, rating.scale) : null;
    const voteCount = scoreOutOfTen !== null && rating !== null ? rating.voteCount : null;
    const tier = resolveRatingTier(scoreOutOfTen);

    const cell: EpisodeRatingCell = {
      unit,
      seasonNumber,
      episodeNumber,
      scoreOutOfTen,
      voteCount,
      tier,
    };

    const existingSeasonCells = cellsBySeason.get(seasonNumber);
    if (existingSeasonCells === undefined) {
      cellsBySeason.set(seasonNumber, [cell]);
    } else {
      existingSeasonCells.push(cell);
    }
  }

  const sortedSeasonNumbers = [...cellsBySeason.keys()].sort((a, b) => a - b);
  const columns: SeasonRatingColumn[] = [];
  const flatCells: EpisodeRatingCell[] = [];
  const distinctEpisodeNumbers = new Set<number>();

  for (const seasonNumber of sortedSeasonNumbers) {
    const seasonCells = [...(cellsBySeason.get(seasonNumber) ?? [])].sort(compareCellsOrder);
    const cellsByEpisodeNumber: Record<number, EpisodeRatingCell> = {};
    let seasonScoreSum = 0;
    let seasonRatedCount = 0;

    for (const cell of seasonCells) {
      cellsByEpisodeNumber[cell.episodeNumber] = cell;
      flatCells.push(cell);
      distinctEpisodeNumbers.add(cell.episodeNumber);
      if (cell.scoreOutOfTen !== null) {
        seasonScoreSum += cell.scoreOutOfTen;
        seasonRatedCount += 1;
      }
    }

    const seasonMeta = seasonByNumber.get(seasonNumber);
    columns.push({
      seasonId: seasonMeta?.id ?? seasonFirstIdByNumber.get(seasonNumber) ?? null,
      seasonNumber,
      title: seasonMeta?.title ?? null,
      averageScore:
        seasonRatedCount > 0 ? roundToOneDecimal(seasonScoreSum / seasonRatedCount) : null,
      ratedCount: seasonRatedCount,
      cellsByEpisodeNumber,
    });
  }

  const sortedDistinctEpisodes = [...distinctEpisodeNumbers].sort((a, b) => a - b);
  let episodeNumbers: number[] = sortedDistinctEpisodes;
  const maxEpisodeNumber = sortedDistinctEpisodes[sortedDistinctEpisodes.length - 1];
  if (
    maxEpisodeNumber !== undefined &&
    maxEpisodeNumber - sortedDistinctEpisodes.length <= MAX_SEQUENCE_GAP_FILL
  ) {
    episodeNumbers = Array.from({ length: maxEpisodeNumber }, (_, index) => index + 1);
  }

  let totalScoreSum = 0;
  let totalRatedCount = 0;
  let highest: EpisodeRatingCell | null = null;
  let lowest: EpisodeRatingCell | null = null;

  for (const cell of flatCells) {
    if (cell.scoreOutOfTen === null) {
      continue;
    }
    totalScoreSum += cell.scoreOutOfTen;
    totalRatedCount += 1;
    if (highest === null || isBetterExtreme(cell, highest, 'highest')) {
      highest = cell;
    }
    if (lowest === null || isBetterExtreme(cell, lowest, 'lowest')) {
      lowest = cell;
    }
  }

  return {
    mode: columns.length > 1 ? 'multiSeason' : 'singleSeason',
    hasAnyRating: totalRatedCount > 0,
    columns,
    episodeNumbers,
    flatCells,
    summary: {
      averageScore:
        totalRatedCount > 0 ? roundToOneDecimal(totalScoreSum / totalRatedCount) : null,
      ratedCount: totalRatedCount,
      totalEpisodes: flatCells.length,
      highest,
      lowest,
    },
  };
}
