import { z } from 'zod';

import type { UserStatsSummary } from '@/features/stats';
import {
  pinnedTierBoardSummarySchema,
  publicProfileSummarySchema,
  type PinnedTierBoardSummary,
  type PublicProfileSummary,
} from '@/types';

import { normalizeHandle } from './handle-validation';
import {
  MAX_BIO_LENGTH,
  MAX_DISPLAY_NAME_LENGTH,
  MAX_PINNED_TIER_BOARDS,
  MAX_SHOWCASE_ITEMS,
  type OwnerProfileRecord,
  type ProfilePreviewContext,
  type ProfileUpdateContext,
  type ProfileUpdateInput,
  type ProfileUpdateResult,
  type PublicProfileLookupResult,
  type ShowcaseCandidate,
} from './types';

export interface ProfileRepository {
  getOwnerProfile(userId: string): Promise<OwnerProfileRecord>;
  updateProfile(
    userId: string,
    input: ProfileUpdateInput,
    context: ProfileUpdateContext,
  ): Promise<ProfileUpdateResult>;
  buildPublicPreview(
    draft: ProfileUpdateInput,
    context: ProfilePreviewContext,
  ): PublicProfileSummary;
  getPublicProfileByHandle(handle: string): Promise<PublicProfileLookupResult>;
  closePublicProfile(userId: string): Promise<void>;
  isHandleRetired(handle: string): Promise<boolean>;
  listRetiredHandles(): Promise<readonly string[]>;
}

const httpsUrlSchema = z
  .string()
  .url()
  .refine((url) => url.startsWith('https://') || url.startsWith('http://'));

function sanitizeOptionalHttpUrl(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) {
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const parsed = httpsUrlSchema.safeParse(trimmed);
  return parsed.success ? parsed.data : null;
}

export function isCandidateEligibleForShowcase(candidate: ShowcaseCandidate): boolean {
  if (candidate.isManual) {
    return false;
  }
  if (candidate.isTombstoned) {
    return false;
  }
  if (!candidate.allowPublicProfile) {
    return false;
  }
  if (candidate.provider === 'manual') {
    return false;
  }
  return true;
}

export function selectPermittedShowcaseItems(
  requestedMediaIds: readonly string[],
  candidates: readonly ShowcaseCandidate[],
): PublicProfileSummary['showcaseItems'] {
  const candidateMap = new Map<string, ShowcaseCandidate>();
  for (const candidate of candidates) {
    if (isCandidateEligibleForShowcase(candidate)) {
      candidateMap.set(candidate.mediaId, candidate);
    }
  }

  const seen = new Set<string>();
  const items: PublicProfileSummary['showcaseItems'] = [];

  for (const mediaId of requestedMediaIds) {
    if (items.length >= MAX_SHOWCASE_ITEMS) {
      break;
    }
    if (seen.has(mediaId)) {
      continue;
    }
    const candidate = candidateMap.get(mediaId);
    if (candidate === undefined) {
      continue;
    }
    seen.add(mediaId);
    items.push({
      mediaId: candidate.mediaId,
      title: candidate.title,
      kind: candidate.kind,
      posterUrl: sanitizeOptionalHttpUrl(candidate.posterUrl),
      position: items.length,
    });
  }

  return items;
}

function sanitizeStatsForPublic(stats: UserStatsSummary | null): PublicProfileSummary['stats'] {
  if (stats === null) {
    return null;
  }
  return {
    totalWatchMinutes: stats.totalWatchMinutes,
    estimatedWatchMinutes: stats.estimatedWatchMinutes,
    watchRuntimeCoverageRatio: stats.watchRuntimeCoverageRatio,
    completedMovies: stats.completedMovies,
    completedEpisodes: stats.completedEpisodes,
    chaptersRead: stats.chaptersRead,
    volumesRead: stats.volumesRead,
    countsByKind: {
      movie: stats.countsByKind.movie,
      series: stats.countsByKind.series,
      anime: stats.countsByKind.anime,
      manga: stats.countsByKind.manga,
      manhwa: stats.countsByKind.manhwa,
      manhua: stats.countsByKind.manhua,
    },
    averageScoreOutOfTen: stats.averageScoreOutOfTen,
  };
}

export function sanitizePinnedTierBoards(
  raw: readonly PinnedTierBoardSummary[],
): PinnedTierBoardSummary[] {
  const seen = new Set<string>();
  const sanitized: PinnedTierBoardSummary[] = [];

  for (const item of raw) {
    if (sanitized.length >= MAX_PINNED_TIER_BOARDS) {
      break;
    }
    const shareId = item.shareId.trim();
    const title = item.title.trim();
    if (shareId.length === 0 || title.length === 0 || seen.has(shareId)) {
      continue;
    }
    const parsed = pinnedTierBoardSummarySchema.safeParse({
      shareId,
      kind: item.kind,
      title,
      version: item.version,
      position: sanitized.length,
    });
    if (!parsed.success) {
      continue;
    }
    seen.add(shareId);
    sanitized.push(parsed.data);
  }

  return sanitized;
}

export interface SanitizePublicProfileInput {
  readonly handle: string;
  readonly displayName: string;
  readonly bio: string | null;
  readonly publicAvatarUrl: string | null;
  readonly showStats: boolean;
  readonly showShowcase: boolean;
  readonly showcaseMediaIds: readonly string[];
  readonly showcaseCandidates: readonly ShowcaseCandidate[];
  readonly pinnedTierBoards?: readonly PinnedTierBoardSummary[] | undefined;
  readonly stats: UserStatsSummary | null;
  readonly attributions: readonly string[];
  readonly updatedAt: string;
}

export function sanitizePublicProfile(input: SanitizePublicProfileInput): PublicProfileSummary {
  const normalizedHandle = normalizeHandle(input.handle);
  const safeHandle = normalizedHandle.length >= 3 ? normalizedHandle.slice(0, 32) : 'member_000';
  const trimmedDisplayName = input.displayName.trim().slice(0, MAX_DISPLAY_NAME_LENGTH);
  const safeDisplayName = trimmedDisplayName.length > 0 ? trimmedDisplayName : safeHandle;
  const trimmedBio = input.bio !== null ? input.bio.trim().slice(0, MAX_BIO_LENGTH) : null;
  const safeBio = trimmedBio !== null && trimmedBio.length > 0 ? trimmedBio : null;

  const showcaseItems = input.showShowcase
    ? selectPermittedShowcaseItems(input.showcaseMediaIds, input.showcaseCandidates)
    : [];

  const pinnedTierBoards =
    input.pinnedTierBoards !== undefined
      ? sanitizePinnedTierBoards(input.pinnedTierBoards)
      : undefined;

  const stats = input.showStats ? sanitizeStatsForPublic(input.stats) : null;
  const attributions = Array.from(
    new Set(input.attributions.map((item) => item.trim()).filter((item) => item.length > 0)),
  );

  return publicProfileSummarySchema.parse({
    handle: safeHandle,
    displayName: safeDisplayName,
    bio: safeBio,
    avatarUrl: sanitizeOptionalHttpUrl(input.publicAvatarUrl),
    showStats: input.showStats,
    showShowcase: input.showShowcase,
    showcaseItems,
    ...(pinnedTierBoards !== undefined ? { pinnedTierBoards } : {}),
    stats,
    attributions,
    updatedAt: input.updatedAt,
  });
}
