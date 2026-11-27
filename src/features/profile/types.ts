import { z } from 'zod';

import type { UserStatsSummary } from '@/features/stats';
import type {
  AppError,
  MediaKind,
  PinnedTierBoardSummary,
  ProviderId,
  PublicProfileSummary,
} from '@/types';

export const MAX_SHOWCASE_ITEMS = 6;
export const MAX_PINNED_TIER_BOARDS = 3;
export const MAX_BIO_LENGTH = 280;
export const MAX_DISPLAY_NAME_LENGTH = 64;

export const profileVisibilitySchema = z.enum(['private', 'public']);
export type ProfileVisibility = z.infer<typeof profileVisibilitySchema>;

export interface OwnerProfileRecord {
  readonly userId: string;
  readonly handle: string;
  readonly normalizedHandle: string;
  readonly displayName: string;
  readonly bio: string | null;
  readonly avatarPath: string | null;
  readonly publicAvatarUrl: string | null;
  readonly visibility: ProfileVisibility;
  readonly showStats: boolean;
  readonly showShowcase: boolean;
  readonly showcaseMediaIds: readonly string[];
  readonly pinnedTierBoardIds?: readonly string[];
  readonly isDeleted: boolean;
  readonly updatedAt: string;
}

export interface ProfileUpdateInput {
  readonly displayName: string;
  readonly handle: string;
  readonly bio: string | null;
  readonly visibility: ProfileVisibility;
  readonly showStats: boolean;
  readonly showShowcase: boolean;
  readonly showcaseMediaIds: readonly string[];
}

export interface ShowcaseCandidate {
  readonly mediaId: string;
  readonly title: string;
  readonly kind: MediaKind;
  readonly posterUrl: string | null;
  readonly isManual: boolean;
  readonly isTombstoned: boolean;
  readonly allowPublicProfile: boolean;
  readonly provider: ProviderId;
}

export interface ProfilePreviewContext {
  readonly showcaseCandidates: readonly ShowcaseCandidate[];
  readonly pinnedTierBoards?: readonly PinnedTierBoardSummary[];
  readonly stats: UserStatsSummary | null;
  readonly attributions: readonly string[];
  readonly publicAvatarUrl?: string | null;
  readonly updatedAt?: string;
}

export interface ProfileUpdateContext extends ProfilePreviewContext {
  readonly isOnline: boolean;
}

export type ProfileUpdateResult =
  | {
      readonly ok: true;
      readonly profile: OwnerProfileRecord;
      readonly publicPreview: PublicProfileSummary;
    }
  | {
      readonly ok: false;
      readonly error: AppError;
      readonly confirmedProfile: OwnerProfileRecord;
    };

export type PublicProfileLookupResult =
  | {
      readonly status: 'available';
      readonly profile: PublicProfileSummary;
    }
  | {
      readonly status: 'unavailable';
    };
