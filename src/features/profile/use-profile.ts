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
  getCapabilitiesForCatalogMode,
  getProviderAttributions,
} from '@/features/catalog';
import { useLibrary } from '@/features/library';
import { useProfileStats, type UserStatsSummary } from '@/features/stats';
import { appConfig, buildPublicProfileUrl, type AppConfig } from '@/lib/config';
import { createAppError, type AppError, type PublicProfileSummary } from '@/types';

import { normalizeHandle } from './handle-validation';
import { createDefaultProfileRepository } from './profile-repository';
import { isCandidateEligibleForShowcase, type ProfileRepository } from './repository';
import type {
  OwnerProfileRecord,
  ProfileUpdateInput,
  ProfileUpdateResult,
  PublicProfileLookupResult,
  ShowcaseCandidate,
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

export interface UseProfileOptions {
  readonly isOnline?: boolean;
  readonly config?: AppConfig;
}

export interface UseProfileResult {
  readonly isAuthenticated: boolean;
  readonly activeScopeId: string;
  readonly profile: OwnerProfileRecord | null;
  readonly stats: UserStatsSummary;
  readonly showcaseCandidates: readonly ShowcaseCandidate[];
  readonly eligibleShowcaseCandidates: readonly ShowcaseCandidate[];
  readonly attributions: readonly string[];
  readonly canonicalUrl: string | null;
  readonly isLoading: boolean;
  readonly isSaving: boolean;
  readonly error: AppError | null;
  readonly refresh: () => Promise<void>;
  readonly saveProfile: (input: ProfileUpdateInput) => Promise<ProfileUpdateResult>;
  readonly buildPreview: (draft: ProfileUpdateInput) => PublicProfileSummary;
  readonly copyUrl: () => Promise<string | null>;
  readonly shareUrl: (title: string, message: string) => Promise<string | null>;
  readonly clearError: () => void;
}

export function useProfile(options: UseProfileOptions = {}): UseProfileResult {
  const repository = useProfileRepository();
  const status = useAuthStore((state) => state.status);
  const userId = useAuthStore((state) => state.userId);
  const activeScopeId = useAuthStore((state) => state.activeScopeId);
  const isOnline = options.isOnline ?? true;
  const resolvedConfig = options.config ?? appConfig;

  const { entries, unitProgress, pendingOutboxCount, isLoading: libraryLoading } =
    useLibrary(activeScopeId);

  const stats = useProfileStats(entries, unitProgress, {
    includePending: true,
    pendingOutboxCount,
  });

  const [profile, setProfile] = useState<OwnerProfileRecord | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<AppError | null>(null);

  const isAuthenticated = status === 'authenticated' && userId !== null;

  const showcaseCandidates = useMemo<readonly ShowcaseCandidate[]>(
    () =>
      entries.map((entry) => ({
        mediaId: entry.mediaId,
        title: entry.snapshotTitle,
        kind: entry.mediaKind,
        posterUrl: entry.snapshotPosterUrl,
        isManual: entry.isManual,
        isTombstoned: false,
        allowPublicProfile: !entry.isManual,
        provider: entry.isManual ? 'manual' : 'prototype',
      })),
    [entries],
  );

  const eligibleShowcaseCandidates = useMemo(
    () => showcaseCandidates.filter(isCandidateEligibleForShowcase),
    [showcaseCandidates],
  );

  const attributions = useMemo(() => {
    const capabilities = getCapabilitiesForCatalogMode(resolvedConfig.catalogMode);
    return getProviderAttributions(capabilities).map((item) => item.legalNotice);
  }, [resolvedConfig.catalogMode]);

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
          stats,
          attributions,
          publicAvatarUrl: profile?.publicAvatarUrl ?? null,
        });
        if (result.ok) {
          setProfile(result.profile);
        } else {
          setProfile(result.confirmedProfile);
          setError(result.error);
        }
        return result;
      } finally {
        setIsSaving(false);
      }
    },
    [attributions, isAuthenticated, isOnline, profile, repository, showcaseCandidates, stats, userId],
  );

  const buildPreview = useCallback(
    (draft: ProfileUpdateInput): PublicProfileSummary =>
      repository.buildPublicPreview(draft, {
        showcaseCandidates,
        stats,
        attributions,
        publicAvatarUrl: profile?.publicAvatarUrl ?? null,
      }),
    [attributions, profile?.publicAvatarUrl, repository, showcaseCandidates, stats],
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
    showcaseCandidates,
    eligibleShowcaseCandidates,
    attributions,
    canonicalUrl,
    isLoading: libraryLoading || profileLoading,
    isSaving,
    error,
    refresh: loadOwnerProfile,
    saveProfile,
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
