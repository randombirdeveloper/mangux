import * as Clipboard from 'expo-clipboard';
import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { Share } from 'react-native';

import { useAuthStore } from '@/features/auth';
import {
  getProviderAttributions,
  shouldStripProviderFields,
  useCatalogRepository,
  type ProviderCapabilityDescriptor,
} from '@/features/catalog';
import {
  notifyLibraryScopeChanged,
  useLibrary,
  useLibraryRepository,
} from '@/features/library';
import { useProfileStats, type UserStatsSummary } from '@/features/stats';
import { useTierLists, useTierListsRemotePort } from '@/features/tier-lists/core';
import { useLanguagePreferences } from '@/i18n';
import { appConfig, buildPublicProfileUrl, type AppConfig, type AppEnv } from '@/lib/config';
import {
  createAppError,
  type AppError,
  type CatalogMediaDetail,
  type PinnedTierBoardSummary,
  type PublicProfileSummary,
  type UserMediaEntry,
} from '@/types';

import { normalizeHandle } from './handle-validation';
import { createDefaultProfileRepository } from './profile-repository';
import { isCandidateEligibleForShowcase, type ProfileRepository } from './repository';
import {
  MAX_PINNED_TIER_BOARDS,
  MAX_SHOWCASE_ITEMS,
  type OwnerProfileRecord,
  type ProfileUpdateInput,
  type ProfileUpdateResult,
  type PublicProfileLookupResult,
  type ShowcaseCandidate,
} from './types';

let defaultProfileRepository: ProfileRepository | null = null;

export function setDefaultProfileRepository(repository: ProfileRepository | null): void {
  defaultProfileRepository = repository;
}

export function getDefaultProfileRepository(): ProfileRepository {
  if (defaultProfileRepository === null) {
    defaultProfileRepository = createDefaultProfileRepository();
  }
  return defaultProfileRepository;
}

const ProfileRepositoryContext = createContext<ProfileRepository | null>(null);

export interface ProfileRepositoryProviderProps {
  readonly repository: ProfileRepository;
  readonly children: ReactNode;
}

export function ProfileRepositoryProvider({
  repository,
  children,
}: ProfileRepositoryProviderProps): ReactNode {
  return createElement(ProfileRepositoryContext.Provider, { value: repository }, children);
}

export function useProfileRepository(): ProfileRepository {
  const fromContext = useContext(ProfileRepositoryContext);
  return fromContext ?? getDefaultProfileRepository();
}

export function buildCanonicalProfileUrl(
  handle: string,
  config: AppConfig = appConfig,
): string {
  return buildPublicProfileUrl(normalizeHandle(handle), config);
}

export async function copyProfileUrl(
  handle: string,
  config: AppConfig = appConfig,
): Promise<string> {
  const url = buildCanonicalProfileUrl(handle, config);
  await Clipboard.setStringAsync(url);
  return url;
}

export interface ShareProfileUrlInput {
  readonly handle: string;
  readonly title: string;
  readonly message: string;
  readonly config?: AppConfig;
}

export async function shareProfileUrl(input: ShareProfileUrlInput): Promise<string> {
  const url = buildCanonicalProfileUrl(input.handle, input.config);
  await Share.share({
    title: input.title,
    message: input.message,
    url,
  });
  return url;
}

export function resolveShowcaseCandidateEligibility(input: {
  readonly entry: UserMediaEntry;
  readonly detail: CatalogMediaDetail | null;
  readonly capabilities: readonly ProviderCapabilityDescriptor[];
  readonly appEnv: AppEnv;
}): ShowcaseCandidate {
  const { entry, detail, capabilities, appEnv } = input;
  if (entry.isManual) {
    return {
      mediaId: entry.mediaId,
      title: entry.snapshotTitle,
      kind: entry.mediaKind,
      posterUrl: entry.snapshotPosterUrl,
      isManual: true,
      isTombstoned: false,
      allowPublicProfile: false,
      provider: 'manual',
    };
  }

  if (detail !== null) {
    const capability = capabilities.find((item) => item.provider === detail.provider);
    const isTombstoned = shouldStripProviderFields(detail);
    const policyPermitted =
      capability !== undefined &&
      capability.mode !== 'disabled' &&
      (capability.allowPublicProfileDisplay ||
        (detail.provider === 'prototype' && appEnv === 'development'));

    return {
      mediaId: entry.mediaId,
      title: entry.snapshotTitle,
      kind: entry.mediaKind,
      posterUrl: entry.snapshotPosterUrl,
      isManual: detail.isManual,
      isTombstoned,
      allowPublicProfile: !detail.isManual && !isTombstoned && policyPermitted,
      provider: detail.provider,
    };
  }

  if (entry.mediaId.startsWith('proto-')) {
    const prototypeCapability = capabilities.find((item) => item.provider === 'prototype');
    const prototypePermitted =
      prototypeCapability !== undefined &&
      prototypeCapability.mode !== 'disabled' &&
      (prototypeCapability.allowPublicProfileDisplay || appEnv === 'development');

    return {
      mediaId: entry.mediaId,
      title: entry.snapshotTitle,
      kind: entry.mediaKind,
      posterUrl: entry.snapshotPosterUrl,
      isManual: false,
      isTombstoned: false,
      allowPublicProfile: prototypePermitted,
      provider: 'prototype',
    };
  }

  return {
    mediaId: entry.mediaId,
    title: entry.snapshotTitle,
    kind: entry.mediaKind,
    posterUrl: entry.snapshotPosterUrl,
    isManual: false,
    isTombstoned: false,
    allowPublicProfile: false,
    provider: 'prototype',
  };
}

export function synchronizeShowcaseMediaIds(
  profileShowcaseIds: readonly string[],
  entries: readonly UserMediaEntry[],
  eligibleCandidates: readonly ShowcaseCandidate[],
): readonly string[] {
  const eligibleIds = new Set(eligibleCandidates.map((candidate) => candidate.mediaId));
  const merged: string[] = [];
  const seen = new Set<string>();

  for (const mediaId of profileShowcaseIds) {
    if (merged.length >= MAX_SHOWCASE_ITEMS) {
      break;
    }
    if (!eligibleIds.has(mediaId) || seen.has(mediaId)) {
      continue;
    }
    seen.add(mediaId);
    merged.push(mediaId);
  }

  for (const entry of entries) {
    if (merged.length >= MAX_SHOWCASE_ITEMS) {
      break;
    }
    if (!entry.showInShowcase || !eligibleIds.has(entry.mediaId) || seen.has(entry.mediaId)) {
      continue;
    }
    seen.add(entry.mediaId);
    merged.push(entry.mediaId);
  }

  return merged;
}

export interface UseProfileOptions {
  readonly isOnline?: boolean;
  readonly config?: AppConfig;
}

export type SetProfileTierPinsResult =
  | { readonly ok: true; readonly pinnedBoardIds: readonly string[] }
  | { readonly ok: false; readonly error: AppError };

export interface UseProfileResult {
  readonly isAuthenticated: boolean;
  readonly activeScopeId: string;
  readonly profile: OwnerProfileRecord | null;
  readonly stats: UserStatsSummary;
  readonly publicStats: UserStatsSummary;
  readonly showcaseCandidates: readonly ShowcaseCandidate[];
  readonly eligibleShowcaseCandidates: readonly ShowcaseCandidate[];
  readonly synchronizedShowcaseMediaIds: readonly string[];
  readonly pinnedTierBoardIds: readonly string[];
  readonly attributions: readonly string[];
  readonly canonicalUrl: string | null;
  readonly isLoading: boolean;
  readonly isSaving: boolean;
  readonly error: AppError | null;
  readonly refresh: () => Promise<void>;
  readonly saveProfile: (input: ProfileUpdateInput) => Promise<ProfileUpdateResult>;
  readonly setProfileTierPins: (boardIds: readonly string[]) => Promise<SetProfileTierPinsResult>;
  readonly buildPreview: (draft: ProfileUpdateInput) => PublicProfileSummary;
  readonly copyUrl: () => Promise<string | null>;
  readonly shareUrl: (title: string, message: string) => Promise<string | null>;
  readonly clearError: () => void;
}

export function useProfile(options: UseProfileOptions = {}): UseProfileResult {
  const repository = useProfileRepository();
  const catalogRepository = useCatalogRepository();
  const libraryRepository = useLibraryRepository();
  const tierListsRemotePort = useTierListsRemotePort();
  const { contentLanguage, discoveryRegion } = useLanguagePreferences();

  const status = useAuthStore((state) => state.status);
  const userId = useAuthStore((state) => state.userId);
  const activeScopeId = useAuthStore((state) => state.activeScopeId);
  const isOnline = options.isOnline ?? true;
  const resolvedConfig = options.config ?? appConfig;
  const isAuthenticated = status === 'authenticated' && userId !== null;

  const { entries, unitProgress, pendingOutboxCount, isLoading: libraryLoading } =
    useLibrary(activeScopeId);
  const { boards: tierBoards } = useTierLists(activeScopeId, { enabled: isAuthenticated });

  const stats = useProfileStats(entries, unitProgress, {
    includePending: true,
    pendingOutboxCount,
  });

  const publicStats = useProfileStats(entries, unitProgress, {
    includePending: false,
  });

  const [profile, setProfile] = useState<OwnerProfileRecord | null>(null);
  const [localPinnedBoardIds, setLocalPinnedBoardIds] = useState<readonly string[] | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  const [catalogDetailsByMediaId, setCatalogDetailsByMediaId] = useState<
    Readonly<Record<string, CatalogMediaDetail | null>>
  >({});

  useEffect(() => {
    setLocalPinnedBoardIds(null);
  }, [userId]);
  const nonManualMediaIds = useMemo(
    () => entries.filter((entry) => !entry.isManual).map((entry) => entry.mediaId),
    [entries],
  );
  const nonManualKey = nonManualMediaIds.join('|');

  useEffect(() => {
    let active = true;
    const targetIds = nonManualKey.length > 0 ? nonManualKey.split('|') : [];
    if (targetIds.length === 0) {
      setCatalogDetailsByMediaId({});
      return () => {
        active = false;
      };
    }

    const controller = new AbortController();
    const loadCatalogDetails = async (): Promise<void> => {
      const results = await Promise.all(
        targetIds.map(async (mediaId) => {
          try {
            const response = await catalogRepository.getMediaDetails({
              mediaId,
              contentLanguage,
              region: discoveryRegion,
              signal: controller.signal,
            });
            return [mediaId, response.item] as const;
          } catch {
            return [mediaId, null] as const;
          }
        }),
      );

      if (!active) {
        return;
      }

      const nextMap: Record<string, CatalogMediaDetail | null> = {};
      for (const [mediaId, detail] of results) {
        nextMap[mediaId] = detail;
      }
      setCatalogDetailsByMediaId(nextMap);
    };

    void loadCatalogDetails();

    return () => {
      active = false;
      controller.abort();
    };
  }, [catalogRepository, contentLanguage, discoveryRegion, nonManualKey]);

  const capabilities = useMemo(
    () => catalogRepository.getProviderCapabilities(),
    [catalogRepository],
  );

  const showcaseCandidates = useMemo<readonly ShowcaseCandidate[]>(
    () =>
      entries.map((entry) =>
        resolveShowcaseCandidateEligibility({
          entry,
          detail: catalogDetailsByMediaId[entry.mediaId] ?? null,
          capabilities,
          appEnv: resolvedConfig.appEnv,
        }),
      ),
    [capabilities, catalogDetailsByMediaId, entries, resolvedConfig.appEnv],
  );

  const eligibleShowcaseCandidates = useMemo(
    () => showcaseCandidates.filter(isCandidateEligibleForShowcase),
    [showcaseCandidates],
  );

  const synchronizedShowcaseMediaIds = useMemo(
    () =>
      synchronizeShowcaseMediaIds(
        profile?.showcaseMediaIds ?? [],
        entries,
        eligibleShowcaseCandidates,
      ),
    [eligibleShowcaseCandidates, entries, profile?.showcaseMediaIds],
  );

  const attributions = useMemo(() => {
    const repoAttributions = catalogRepository.getAttributions();
    if (repoAttributions.length > 0) {
      return repoAttributions.map((item) => item.legalNotice);
    }
    return getProviderAttributions(capabilities).map((item) => item.legalNotice);
  }, [capabilities, catalogRepository]);

  const loadOwnerProfile = useCallback(async () => {
    if (!isAuthenticated || userId === null) {
      setProfile(null);
      return;
    }
    setProfileLoading(true);
    setError(null);
    try {
      const loaded = await repository.getOwnerProfile(userId);
      setProfile(loaded);
    } catch {
      setError(
        createAppError({
          kind: 'storage',
          messageKey: 'errors:storage',
          retryable: false,
        }),
      );
    } finally {
      setProfileLoading(false);
    }
  }, [isAuthenticated, repository, userId]);

  useEffect(() => {
    void loadOwnerProfile();
  }, [loadOwnerProfile]);

  const syncEntryShowcaseFlags = useCallback(
    async (savedMediaIds: readonly string[]): Promise<void> => {
      const savedSet = new Set(savedMediaIds);
      let updatedAny = false;
      for (const entry of entries) {
        if (entry.isManual) {
          continue;
        }
        const expectedFlag = savedSet.has(entry.mediaId);
        if (entry.showInShowcase === expectedFlag) {
          continue;
        }
        try {
          await libraryRepository.setShowcase({
            scopeId: activeScopeId,
            mediaId: entry.mediaId,
            showInShowcase: expectedFlag,
          });
          updatedAny = true;
        } catch {
          continue;
        }
      }
      if (updatedAny) {
        notifyLibraryScopeChanged(activeScopeId);
      }
    },
    [activeScopeId, entries, libraryRepository],
  );

  const saveProfile = useCallback(
    async (input: ProfileUpdateInput): Promise<ProfileUpdateResult> => {
      if (!isAuthenticated || userId === null) {
        const unauthorizedError = createAppError({
          kind: 'unauthorized',
          messageKey: 'errors:unauthorized',
          retryable: false,
        });
        setError(unauthorizedError);
        const fallbackProfile: OwnerProfileRecord = profile ?? {
          userId: '',
          handle: 'guest',
          normalizedHandle: 'guest',
          displayName: 'Guest',
          bio: null,
          avatarPath: null,
          publicAvatarUrl: null,
          visibility: 'private',
          showStats: true,
          showShowcase: true,
          showcaseMediaIds: [],
          isDeleted: false,
          updatedAt: new Date().toISOString(),
        };
        return {
          ok: false,
          error: unauthorizedError,
          confirmedProfile: fallbackProfile,
        };
      }

      setIsSaving(true);
      setError(null);
      try {
        const result = await repository.updateProfile(userId, input, {
          isOnline,
          showcaseCandidates,
          stats: publicStats,
          attributions,
          publicAvatarUrl: profile?.publicAvatarUrl ?? null,
        });
        if (result.ok) {
          setProfile(result.profile);
          await syncEntryShowcaseFlags(result.profile.showcaseMediaIds);
        } else {
          setProfile(result.confirmedProfile);
          setError(result.error);
        }
        return result;
      } finally {
        setIsSaving(false);
      }
    },
    [
      attributions,
      isAuthenticated,
      isOnline,
      profile,
      publicStats,
      repository,
      showcaseCandidates,
      syncEntryShowcaseFlags,
      userId,
    ],
  );

  const pinnedTierBoardIds = useMemo<readonly string[]>(
    () => localPinnedBoardIds ?? profile?.pinnedTierBoardIds ?? [],
    [localPinnedBoardIds, profile?.pinnedTierBoardIds],
  );

  const previewPinnedTierBoards = useMemo<readonly PinnedTierBoardSummary[]>(() => {
    const byBoardId = new Map(tierBoards.map((board) => [board.boardId, board]));
    const pinned: PinnedTierBoardSummary[] = [];
    for (const boardId of pinnedTierBoardIds) {
      if (pinned.length >= MAX_PINNED_TIER_BOARDS) {
        break;
      }
      const board = byBoardId.get(boardId);
      if (board === undefined || board.isDeleted || board.publication === null) {
        continue;
      }
      const kind = board.document?.kind ?? board.serverSnapshot?.document.kind;
      const title = board.document?.title ?? board.serverSnapshot?.document.title;
      if (kind === undefined || title === undefined || title.trim().length === 0) {
        continue;
      }
      pinned.push({
        shareId: board.publication.shareId,
        kind,
        title,
        version: board.publication.version,
        position: pinned.length,
      });
    }
    return pinned;
  }, [pinnedTierBoardIds, tierBoards]);

  const setProfileTierPins = useCallback(
    async (boardIds: readonly string[]): Promise<SetProfileTierPinsResult> => {
      if (!isAuthenticated || userId === null) {
        const unauthorizedError = createAppError({
          kind: 'unauthorized',
          messageKey: 'errors:unauthorized',
          retryable: false,
        });
        setError(unauthorizedError);
        return { ok: false, error: unauthorizedError };
      }

      const deduped = Array.from(
        new Set(boardIds.map((id) => id.trim()).filter((id) => id.length > 0)),
      );
      if (deduped.length > MAX_PINNED_TIER_BOARDS) {
        const limitError = createAppError({
          kind: 'validation',
          messageKey: 'tierLists:integration.pinLimitNotice',
          field: 'pinnedTierBoardIds',
          retryable: false,
        });
        setError(limitError);
        return { ok: false, error: limitError };
      }

      if (!isOnline) {
        const offlineError = createAppError({
          kind: 'network',
          messageKey: 'errors:network',
          retryable: true,
        });
        setError(offlineError);
        return { ok: false, error: offlineError };
      }

      setIsSaving(true);
      setError(null);
      try {
        if (tierListsRemotePort?.setProfileTierPins !== undefined) {
          const result = await tierListsRemotePort.setProfileTierPins(deduped);
          if (result.status !== 'applied') {
            const remoteError =
              result.status === 'aborted' || result.status === 'accountDeleted'
                ? createAppError({
                    kind: 'network',
                    messageKey: 'errors:network',
                    retryable: true,
                  })
                : result.error;
            setError(remoteError);
            return { ok: false, error: remoteError };
          }
          setLocalPinnedBoardIds(result.pinnedBoardIds);
          await loadOwnerProfile();
          return { ok: true, pinnedBoardIds: result.pinnedBoardIds };
        }

        setLocalPinnedBoardIds(deduped);
        setProfile((prev) =>
          prev !== null ? { ...prev, pinnedTierBoardIds: deduped } : prev,
        );
        return { ok: true, pinnedBoardIds: deduped };
      } finally {
        setIsSaving(false);
      }
    },
    [isAuthenticated, isOnline, loadOwnerProfile, tierListsRemotePort, userId],
  );

  const buildPreview = useCallback(
    (draft: ProfileUpdateInput): PublicProfileSummary =>
      repository.buildPublicPreview(draft, {
        showcaseCandidates,
        pinnedTierBoards: previewPinnedTierBoards,
        stats: publicStats,
        attributions,
        publicAvatarUrl: profile?.publicAvatarUrl ?? null,
      }),
    [
      attributions,
      previewPinnedTierBoards,
      profile?.publicAvatarUrl,
      publicStats,
      repository,
      showcaseCandidates,
    ],
  );

  const canonicalUrl =
    profile !== null ? buildCanonicalProfileUrl(profile.handle, resolvedConfig) : null;

  const copyUrl = useCallback(async (): Promise<string | null> => {
    if (profile === null || profile.visibility !== 'public') {
      return null;
    }
    return copyProfileUrl(profile.handle, resolvedConfig);
  }, [profile, resolvedConfig]);

  const shareUrl = useCallback(
    async (title: string, message: string): Promise<string | null> => {
      if (profile === null || profile.visibility !== 'public') {
        return null;
      }
      return shareProfileUrl({
        handle: profile.handle,
        title,
        message,
        config: resolvedConfig,
      });
    },
    [profile, resolvedConfig],
  );

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  return {
    isAuthenticated,
    activeScopeId,
    profile,
    stats,
    publicStats,
    showcaseCandidates,
    eligibleShowcaseCandidates,
    synchronizedShowcaseMediaIds,
    pinnedTierBoardIds,
    attributions,
    canonicalUrl,
    isLoading: libraryLoading || profileLoading,
    isSaving,
    error,
    refresh: loadOwnerProfile,
    saveProfile,
    setProfileTierPins,
    buildPreview,
    copyUrl,
    shareUrl,
    clearError,
  };
}

export interface UsePublicProfileResult {
  readonly result: PublicProfileLookupResult | null;
  readonly isLoading: boolean;
  readonly error: AppError | null;
  readonly refresh: () => Promise<void>;
}

export function usePublicProfile(handle: string): UsePublicProfileResult {
  const repository = useProfileRepository();
  const [result, setResult] = useState<PublicProfileLookupResult | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<AppError | null>(null);

  const fetchProfile = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const lookup = await repository.getPublicProfileByHandle(handle);
      setResult(lookup);
    } catch {
      setError(
        createAppError({
          kind: 'network',
          messageKey: 'errors:network',
          retryable: true,
        }),
      );
      setResult({ status: 'unavailable' });
    } finally {
      setIsLoading(false);
    }
  }, [handle, repository]);

  useEffect(() => {
    let active = true;
    const run = async (): Promise<void> => {
      setIsLoading(true);
      setError(null);
      try {
        const lookup = await repository.getPublicProfileByHandle(handle);
        if (!active) {
          return;
        }
        setResult(lookup);
      } catch {
        if (!active) {
          return;
        }
        setError(
          createAppError({
            kind: 'network',
            messageKey: 'errors:network',
            retryable: true,
          }),
        );
        setResult({ status: 'unavailable' });
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    };
    void run();
    return () => {
      active = false;
    };
  }, [handle, repository]);

  return {
    result,
    isLoading,
    error,
    refresh: fetchProfile,
  };
}
