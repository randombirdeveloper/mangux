import { getSupabaseClient, type TypedSupabaseClient } from '@/lib/supabase';
import {
  createAppError,
  publicProfileSummarySchema,
  type PinnedTierBoardSummary,
  type PublicProfileSummary,
} from '@/types';

import { normalizeHandle, validateHandle } from './handle-validation';
import {
  isCandidateEligibleForShowcase,
  sanitizePinnedTierBoards,
  sanitizePublicProfile,
  type ProfileRepository,
} from './repository';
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
} from './types';

function deriveDefaultHandle(userId: string): string {
  const cleaned = userId
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_')
    .replace(/^_+/, '')
    .slice(0, 20);
  const candidate = cleaned.length >= 3 ? `member_${cleaned}` : `member_${cleaned}001`;
  return candidate.slice(0, 32);
}

interface StoredProfileBundle {
  readonly owner: OwnerProfileRecord;
  readonly publicModel: PublicProfileSummary | null;
}

export class InMemoryProfileRepository implements ProfileRepository {
  private readonly profilesByUserId = new Map<string, StoredProfileBundle>();
  private readonly userIdByHandle = new Map<string, string>();
  private readonly retiredHandles = new Map<string, string>();
  private readonly pinnedTierBoardsByUserId = new Map<string, readonly PinnedTierBoardSummary[]>();
  private readonly pinnedBoardIdsByUserId = new Map<string, readonly string[]>();

  public setPinnedTierBoards(userId: string, boards: readonly PinnedTierBoardSummary[]): void {
    const sanitized = sanitizePinnedTierBoards(boards);
    this.pinnedTierBoardsByUserId.set(userId, sanitized);
    const bundle = this.profilesByUserId.get(userId);
    if (bundle !== undefined && bundle.publicModel !== null) {
      this.profilesByUserId.set(userId, {
        owner: bundle.owner,
        publicModel: {
          ...bundle.publicModel,
          pinnedTierBoards: sanitized,
        },
      });
    }
  }

  public setPinnedTierBoardIds(userId: string, boardIds: readonly string[]): void {
    const deduped = Array.from(new Set(boardIds)).slice(0, MAX_PINNED_TIER_BOARDS);
    this.pinnedBoardIdsByUserId.set(userId, deduped);
    const bundle = this.profilesByUserId.get(userId);
    if (bundle !== undefined) {
      this.profilesByUserId.set(userId, {
        owner: {
          ...bundle.owner,
          pinnedTierBoardIds: deduped,
        },
        publicModel: bundle.publicModel,
      });
    }
  }

  public async getOwnerProfile(userId: string): Promise<OwnerProfileRecord> {
    const existing = this.profilesByUserId.get(userId);
    if (existing !== undefined) {
      return {
        ...existing.owner,
        pinnedTierBoardIds:
          existing.owner.pinnedTierBoardIds ?? this.pinnedBoardIdsByUserId.get(userId) ?? [],
      };
    }

    const defaultHandle = this.allocateDefaultHandle(userId);
    const nowIso = new Date().toISOString();
    const record: OwnerProfileRecord = {
      userId,
      handle: defaultHandle,
      normalizedHandle: defaultHandle,
      displayName: defaultHandle,
      bio: null,
      avatarPath: null,
      publicAvatarUrl: null,
      visibility: 'private',
      showStats: true,
      showShowcase: true,
      showcaseMediaIds: [],
      pinnedTierBoardIds: this.pinnedBoardIdsByUserId.get(userId) ?? [],
      isDeleted: false,
      updatedAt: nowIso,
    };

    this.profilesByUserId.set(userId, { owner: record, publicModel: null });
    this.userIdByHandle.set(defaultHandle, userId);
    return record;
  }

  public buildPublicPreview(
    draft: ProfileUpdateInput,
    context: ProfilePreviewContext,
  ): PublicProfileSummary {
    return sanitizePublicProfile({
      handle: draft.handle,
      displayName: draft.displayName,
      bio: draft.bio,
      publicAvatarUrl: context.publicAvatarUrl ?? null,
      showStats: draft.showStats,
      showShowcase: draft.showShowcase,
      showcaseMediaIds: draft.showcaseMediaIds,
      showcaseCandidates: context.showcaseCandidates,
      ...(context.pinnedTierBoards !== undefined
        ? { pinnedTierBoards: context.pinnedTierBoards }
        : {}),
      stats: context.stats,
      attributions: context.attributions,
      updatedAt: context.updatedAt ?? new Date().toISOString(),
    });
  }

  public async updateProfile(
    userId: string,
    input: ProfileUpdateInput,
    context: ProfileUpdateContext,
  ): Promise<ProfileUpdateResult> {
    const current = await this.getOwnerProfile(userId);

    const visibilityChanging = input.visibility !== current.visibility;
    if (!context.isOnline && (visibilityChanging || input.visibility === 'public')) {
      return {
        ok: false,
        error: createAppError({
          kind: 'network',
          messageKey: 'profile:visibility.offlineNotice',
          retryable: true,
        }),
        confirmedProfile: current,
      };
    }

    const trimmedDisplayName = input.displayName.trim();
    if (trimmedDisplayName.length === 0) {
      return {
        ok: false,
        error: createAppError({
          kind: 'validation',
          messageKey: 'profile:validation.displayNameRequired',
          field: 'displayName',
          retryable: false,
        }),
        confirmedProfile: current,
      };
    }

    const takenHandles = new Set<string>(this.userIdByHandle.keys());
    const retiredSet = new Set<string>(this.retiredHandles.keys());
    const handleCheck = validateHandle(input.handle, {
      retiredHandles: retiredSet,
      takenHandles,
      currentNormalizedHandle: current.normalizedHandle,
    });

    if (!handleCheck.valid) {
      return {
        ok: false,
        error: createAppError({
          kind: 'validation',
          messageKey: handleCheck.messageKey,
          field: 'handle',
          retryable: false,
        }),
        confirmedProfile: current,
      };
    }

    const deduplicatedShowcase = Array.from(new Set(input.showcaseMediaIds));
    if (deduplicatedShowcase.length > MAX_SHOWCASE_ITEMS) {
      return {
        ok: false,
        error: createAppError({
          kind: 'validation',
          messageKey: 'profile:showcase.limitHint',
          field: 'showcaseMediaIds',
          retryable: false,
        }),
        confirmedProfile: current,
      };
    }

    const candidateById = new Map(
      context.showcaseCandidates.map((candidate) => [candidate.mediaId, candidate]),
    );
    for (const mediaId of deduplicatedShowcase) {
      const candidate = candidateById.get(mediaId);
      if (candidate !== undefined && !isCandidateEligibleForShowcase(candidate)) {
        return {
          ok: false,
          error: createAppError({
            kind: 'validation',
            messageKey: 'profile:showcase.limitHint',
            field: 'showcaseMediaIds',
            retryable: false,
          }),
          confirmedProfile: current,
        };
      }
    }

    const previousNormalizedHandle = current.normalizedHandle;
    const nextNormalizedHandle = handleCheck.normalizedHandle;

    if (previousNormalizedHandle !== nextNormalizedHandle) {
      this.userIdByHandle.delete(previousNormalizedHandle);
      this.retiredHandles.set(previousNormalizedHandle, userId);
      this.userIdByHandle.set(nextNormalizedHandle, userId);
    }

    const nowIso = context.updatedAt ?? new Date().toISOString();
    const sanitizedBio =
      input.bio !== null && input.bio.trim().length > 0
        ? input.bio.trim().slice(0, MAX_BIO_LENGTH)
        : null;

    const permittedIds = deduplicatedShowcase.filter((mediaId) => {
      const candidate = candidateById.get(mediaId);
      return candidate !== undefined && isCandidateEligibleForShowcase(candidate);
    });

    const nextPublicAvatarUrl =
      input.visibility === 'public'
        ? (context.publicAvatarUrl ?? current.publicAvatarUrl)
        : null;

    const updatedOwner: OwnerProfileRecord = {
      ...current,
      handle: nextNormalizedHandle,
      normalizedHandle: nextNormalizedHandle,
      displayName: trimmedDisplayName.slice(0, MAX_DISPLAY_NAME_LENGTH),
      bio: sanitizedBio,
      publicAvatarUrl: nextPublicAvatarUrl,
      visibility: input.visibility,
      showStats: input.showStats,
      showShowcase: input.showShowcase,
      showcaseMediaIds: permittedIds,
      updatedAt: nowIso,
    };

    const resolvedPinnedTierBoards =
      context.pinnedTierBoards ?? this.pinnedTierBoardsByUserId.get(userId);

    const publicSummary = sanitizePublicProfile({
      handle: updatedOwner.handle,
      displayName: updatedOwner.displayName,
      bio: updatedOwner.bio,
      publicAvatarUrl: updatedOwner.publicAvatarUrl,
      showStats: updatedOwner.showStats,
      showShowcase: updatedOwner.showShowcase,
      showcaseMediaIds: updatedOwner.showcaseMediaIds,
      showcaseCandidates: context.showcaseCandidates,
      ...(resolvedPinnedTierBoards !== undefined
        ? { pinnedTierBoards: resolvedPinnedTierBoards }
        : {}),
      stats: context.stats,
      attributions: context.attributions,
      updatedAt: nowIso,
    });

    this.profilesByUserId.set(userId, {
      owner: updatedOwner,
      publicModel: updatedOwner.visibility === 'public' ? publicSummary : null,
    });

    return {
      ok: true,
      profile: updatedOwner,
      publicPreview: publicSummary,
    };
  }

  public async getPublicProfileByHandle(handle: string): Promise<PublicProfileLookupResult> {
    const normalized = normalizeHandle(handle);
    if (normalized.length === 0 || this.retiredHandles.has(normalized)) {
      return { status: 'unavailable' };
    }

    const userId = this.userIdByHandle.get(normalized);
    if (userId === undefined) {
      return { status: 'unavailable' };
    }

    const bundle = this.profilesByUserId.get(userId);
    if (
      bundle === undefined ||
      bundle.owner.isDeleted ||
      bundle.owner.visibility !== 'public' ||
      bundle.publicModel === null
    ) {
      return { status: 'unavailable' };
    }

    return {
      status: 'available',
      profile: bundle.publicModel,
    };
  }

  public async closePublicProfile(userId: string): Promise<void> {
    const bundle = this.profilesByUserId.get(userId);
    if (bundle === undefined) {
      return;
    }

    const handleToRetire = bundle.owner.normalizedHandle;
    this.userIdByHandle.delete(handleToRetire);
    this.retiredHandles.set(handleToRetire, userId);

    const closedOwner: OwnerProfileRecord = {
      ...bundle.owner,
      visibility: 'private',
      publicAvatarUrl: null,
      isDeleted: true,
      updatedAt: new Date().toISOString(),
    };

    this.profilesByUserId.set(userId, {
      owner: closedOwner,
      publicModel: null,
    });
  }

  public async isHandleRetired(handle: string): Promise<boolean> {
    return this.retiredHandles.has(normalizeHandle(handle));
  }

  public async listRetiredHandles(): Promise<readonly string[]> {
    return Array.from(this.retiredHandles.keys());
  }

  private allocateDefaultHandle(userId: string): string {
    const base = deriveDefaultHandle(userId);
    if (!this.userIdByHandle.has(base) && !this.retiredHandles.has(base)) {
      return base;
    }
    for (let suffix = 1; suffix < 1000; suffix += 1) {
      const candidate = `${base.slice(0, 27)}_${suffix}`;
      if (!this.userIdByHandle.has(candidate) && !this.retiredHandles.has(candidate)) {
        return candidate;
      }
    }
    return `member_${Date.now().toString(36).slice(-10)}`;
  }
}

export class SupabaseProfileRepository implements ProfileRepository {
  private readonly client: TypedSupabaseClient;
  private readonly localFallback: InMemoryProfileRepository;

  constructor(client: TypedSupabaseClient, localFallback?: InMemoryProfileRepository) {
    this.client = client;
    this.localFallback = localFallback ?? new InMemoryProfileRepository();
  }

  public async getOwnerProfile(userId: string): Promise<OwnerProfileRecord> {
    try {
      const { data, error } = await this.client
        .from('profiles')
        .select(
          'id, handle, normalized_handle, display_name, bio, avatar_path, public_avatar_url, visibility, show_stats, show_showcase, is_deleted, updated_at',
        )
        .eq('id', userId)
        .maybeSingle();

      if (error !== null || data === null) {
        return this.localFallback.getOwnerProfile(userId);
      }

      const { data: highlights } = await this.client
        .from('profile_highlights')
        .select('media_id, position')
        .eq('user_id', userId)
        .order('position', { ascending: true });

      const showcaseMediaIds = (highlights ?? [])
        .slice(0, MAX_SHOWCASE_ITEMS)
        .map((row) => row.media_id);

      const { data: pins } = await this.client
        .from('tier_profile_pins')
        .select('board_id, position')
        .eq('owner_id', userId)
        .order('position', { ascending: true });

      const pinnedTierBoardIds = (pins ?? [])
        .slice(0, MAX_PINNED_TIER_BOARDS)
        .map((row) => row.board_id);

      return {
        userId: data.id,
        handle: data.handle,
        normalizedHandle: data.normalized_handle,
        displayName: data.display_name,
        bio: data.bio,
        avatarPath: data.avatar_path,
        publicAvatarUrl: data.public_avatar_url,
        visibility: data.visibility === 'public' ? 'public' : 'private',
        showStats: data.show_stats,
        showShowcase: data.show_showcase,
        showcaseMediaIds,
        pinnedTierBoardIds,
        isDeleted: data.is_deleted,
        updatedAt: data.updated_at,
      };
    } catch {
      return this.localFallback.getOwnerProfile(userId);
    }
  }

  public buildPublicPreview(
    draft: ProfileUpdateInput,
    context: ProfilePreviewContext,
  ): PublicProfileSummary {
    return this.localFallback.buildPublicPreview(draft, context);
  }

  public async updateProfile(
    userId: string,
    input: ProfileUpdateInput,
    context: ProfileUpdateContext,
  ): Promise<ProfileUpdateResult> {
    const current = await this.getOwnerProfile(userId);
    const visibilityChanging = input.visibility !== current.visibility;
    if (!context.isOnline && (visibilityChanging || input.visibility === 'public')) {
      return {
        ok: false,
        error: createAppError({
          kind: 'network',
          messageKey: 'profile:visibility.offlineNotice',
          retryable: true,
        }),
        confirmedProfile: current,
      };
    }

    const previewResult = await this.localFallback.updateProfile(userId, input, context);
    if (!previewResult.ok) {
      return {
        ok: false,
        error: previewResult.error,
        confirmedProfile: current,
      };
    }

    try {
      const { error } = await this.client.rpc('update_public_profile', {
        p_display_name: previewResult.profile.displayName,
        p_handle: previewResult.profile.handle,
        p_bio: previewResult.profile.bio,
        p_visibility: previewResult.profile.visibility,
        p_show_stats: previewResult.profile.showStats,
        p_show_showcase: previewResult.profile.showShowcase,
        p_highlight_media_ids: [...previewResult.profile.showcaseMediaIds],
      });

      if (error !== null) {
        const message = error.message.toLowerCase();
        if (message.includes('reserved')) {
          return {
            ok: false,
            error: createAppError({
              kind: 'validation',
              messageKey: 'profile:validation.handleReserved',
              field: 'handle',
              retryable: false,
            }),
            confirmedProfile: current,
          };
        }
        if (message.includes('taken') || message.includes('retired') || message.includes('unique')) {
          return {
            ok: false,
            error: createAppError({
              kind: 'validation',
              messageKey: 'profile:validation.handleTaken',
              field: 'handle',
              retryable: false,
            }),
            confirmedProfile: current,
          };
        }
        return {
          ok: false,
          error: createAppError({
            kind: 'network',
            messageKey: 'errors:saveFailed',
            retryable: true,
          }),
          confirmedProfile: current,
        };
      }

      return previewResult;
    } catch {
      return {
        ok: false,
        error: createAppError({
          kind: 'network',
          messageKey: 'errors:network',
          retryable: true,
        }),
        confirmedProfile: current,
      };
    }
  }

  public async getPublicProfileByHandle(handle: string): Promise<PublicProfileLookupResult> {
    const normalized = normalizeHandle(handle);
    if (normalized.length === 0) {
      return { status: 'unavailable' };
    }
    try {
      const { data, error } = await this.client.rpc('get_public_profile_by_handle', {
        p_handle: normalized,
      });
      if (error !== null || data === null) {
        return { status: 'unavailable' };
      }
      const parsed = publicProfileSummarySchema.safeParse(data);
      if (!parsed.success) {
        return { status: 'unavailable' };
      }
      return {
        status: 'available',
        profile: parsed.data,
      };
    } catch {
      return { status: 'unavailable' };
    }
  }

  public async closePublicProfile(userId: string): Promise<void> {
    await this.localFallback.closePublicProfile(userId);
    try {
      await this.client
        .from('profiles')
        .update({
          visibility: 'private',
          public_avatar_url: null,
          is_deleted: true,
          deleted_at: new Date().toISOString(),
        })
        .eq('id', userId);
    } catch {
      return;
    }
  }

  public async isHandleRetired(handle: string): Promise<boolean> {
    return this.localFallback.isHandleRetired(handle);
  }

  public async listRetiredHandles(): Promise<readonly string[]> {
    return this.localFallback.listRetiredHandles();
  }
}

export function createDefaultProfileRepository(): ProfileRepository {
  const client = getSupabaseClient();
  if (client !== null) {
    return new SupabaseProfileRepository(client);
  }
  return new InMemoryProfileRepository();
}
