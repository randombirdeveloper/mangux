const setStringAsyncMock = jest.fn(async (_text: string) => true);
const shareMock = jest.fn(async (_content: unknown) => ({ action: 'sharedAction' }));

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));

jest.mock('expo-clipboard', () => ({
  setStringAsync: (text: string) => setStringAsyncMock(text),
}));

jest.mock('react-native', () => ({
  AppState: {
    currentState: 'active',
    addEventListener: jest.fn(() => ({ remove: jest.fn() })),
  },
  Platform: {
    OS: 'ios',
  },
  StyleSheet: {
    create: <T,>(styles: T): T => styles,
    absoluteFill: {},
  },
  Share: {
    share: (content: unknown) => shareMock(content),
  },
}));

jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: 'View' },
  cancelAnimation: jest.fn(),
  useAnimatedStyle: jest.fn(() => ({})),
  useSharedValue: jest.fn((v: number) => ({ value: v })),
  withRepeat: jest.fn((v: unknown) => v),
  withTiming: jest.fn((v: unknown) => v),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: jest.fn(() => ({ top: 0, right: 0, bottom: 0, left: 0 })),
}));

jest.mock('@expo/vector-icons/Ionicons', () => ({
  __esModule: true, default: 'Ionicons',
}));

jest.mock('expo-image', () => ({
  Image: 'Image',
}));

jest.mock('expo-router', () => ({
  useRouter: jest.fn(() => ({
    canGoBack: () => false,
    back: jest.fn(),
    navigate: jest.fn(),
  })),
}));

import { createLiveProviderCapabilities } from '@/features/catalog';
import { calculateUserStats } from '@/features/stats';
import { parseAppConfig } from '@/lib/config';
import type { CatalogMediaDetail, UnitProgressRecord, UserMediaEntry } from '@/types';

import { RESERVED_HANDLES, normalizeHandle, validateHandle } from './handle-validation';
import { InMemoryProfileRepository } from './profile-repository';
import { sanitizePinnedTierBoards, sanitizePublicProfile } from './repository';
import type { ShowcaseCandidate } from './types';
import {
  buildCanonicalProfileUrl,
  copyProfileUrl,
  resolveShowcaseCandidateEligibility,
  shareProfileUrl,
  synchronizeShowcaseMediaIds,
} from './use-profile';

function makeCandidate(
  mediaId: string,
  overrides: Partial<ShowcaseCandidate> = {},
): ShowcaseCandidate {
  return {
    mediaId,
    title: `Title ${mediaId}`,
    kind: 'anime',
    posterUrl: 'https://images.mangux.app/' + mediaId + '.jpg',
    isManual: false,
    isTombstoned: false,
    allowPublicProfile: true,
    provider: 'tmdb',
    ...overrides,
  };
}

describe('Profile module', () => {
  beforeEach(() => {
    setStringAsyncMock.mockClear();
    shareMock.mockClear();
  });

  describe('Handle validation', () => {
    it('normalizes handles and validates format 3-32 chars [a-z0-9_-]', () => {
      expect(normalizeHandle('  @Syrox_01  ')).toBe('syrox_01');

      const valid = validateHandle('  @Anime_Fan-99 ');
      expect(valid).toEqual({ valid: true, normalizedHandle: 'anime_fan-99' });

      const tooShort = validateHandle('ab');
      expect(tooShort.valid).toBe(false);

      const tooLong = validateHandle('a'.repeat(33));
      expect(tooLong.valid).toBe(false);

      const badChars = validateHandle('hello.world!');
      expect(badChars.valid).toBe(false);
    });

    it('rejects all reserved handles and retired handles', () => {
      for (const reserved of RESERVED_HANDLES) {
        const result = validateHandle(reserved);
        expect(result.valid).toBe(false);
        if (!result.valid) {
          expect(result.reason).toBe('reserved');
        }
      }

      const retired = validateHandle('old_handle', {
        retiredHandles: new Set(['old_handle']),
      });
      expect(retired.valid).toBe(false);
      if (!retired.valid) {
        expect(retired.reason).toBe('retired');
      }
    });
  });

  describe('Profile repository privacy, showcase, offline guard, and public lookup', () => {
    it('defaults new profiles to private visibility and unavailable public lookup', async () => {
      const repo = new InMemoryProfileRepository();
      const owner = await repo.getOwnerProfile('user-1');

      expect(owner.visibility).toBe('private');
      const lookup = await repo.getPublicProfileByHandle(owner.handle);
      expect(lookup).toEqual({ status: 'unavailable' });
    });

    it('enforces max 6 permitted non-manual non-tombstoned showcase items', async () => {
      const repo = new InMemoryProfileRepository();
      const candidates: ShowcaseCandidate[] = [
        makeCandidate('m1'),
        makeCandidate('m2'),
        makeCandidate('m3'),
        makeCandidate('m4'),
        makeCandidate('m5'),
        makeCandidate('m6'),
        makeCandidate('m7'),
        makeCandidate('m-manual', { isManual: true, provider: 'manual', allowPublicProfile: false }),
        makeCandidate('m-tomb', { isTombstoned: true }),
      ];

      const tooMany = await repo.updateProfile(
        'user-1',
        {
          displayName: 'Test User',
          handle: 'test_user',
          bio: null,
          visibility: 'public',
          showStats: true,
          showShowcase: true,
          showcaseMediaIds: ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7'],
        },
        {
          isOnline: true,
          showcaseCandidates: candidates,
          stats: null,
          attributions: [],
        },
      );
      expect(tooMany.ok).toBe(false);

      const withManual = await repo.updateProfile(
        'user-1',
        {
          displayName: 'Test User',
          handle: 'test_user',
          bio: null,
          visibility: 'public',
          showStats: true,
          showShowcase: true,
          showcaseMediaIds: ['m1', 'm-manual'],
        },
        {
          isOnline: true,
          showcaseCandidates: candidates,
          stats: null,
          attributions: [],
        },
      );
      expect(withManual.ok).toBe(false);

      const withTombstoned = await repo.updateProfile(
        'user-1',
        {
          displayName: 'Test User',
          handle: 'test_user',
          bio: null,
          visibility: 'public',
          showStats: true,
          showShowcase: true,
          showcaseMediaIds: ['m1', 'm-tomb'],
        },
        {
          isOnline: true,
          showcaseCandidates: candidates,
          stats: null,
          attributions: [],
        },
      );
      expect(withTombstoned.ok).toBe(false);

      const validSix = await repo.updateProfile(
        'user-1',
        {
          displayName: 'Test User',
          handle: 'test_user',
          bio: 'Hello world',
          visibility: 'public',
          showStats: true,
          showShowcase: true,
          showcaseMediaIds: ['m1', 'm2', 'm3', 'm4', 'm5', 'm6'],
        },
        {
          isOnline: true,
          showcaseCandidates: candidates,
          stats: null,
          attributions: ['TMDB notice'],
        },
      );
      expect(validSix.ok).toBe(true);
      if (validSix.ok) {
        expect(validSix.publicPreview.showcaseItems).toHaveLength(6);
      }
    });

    it('refuses optimistic publish when offline and preserves confirmed visibility', async () => {
      const repo = new InMemoryProfileRepository();
      const before = await repo.getOwnerProfile('user-offline');
      expect(before.visibility).toBe('private');

      const offlineResult = await repo.updateProfile(
        'user-offline',
        {
          displayName: 'Offline User',
          handle: 'offline_user',
          bio: null,
          visibility: 'public',
          showStats: true,
          showShowcase: true,
          showcaseMediaIds: [],
        },
        {
          isOnline: false,
          showcaseCandidates: [],
          stats: null,
          attributions: [],
        },
      );

      expect(offlineResult.ok).toBe(false);
      if (!offlineResult.ok) {
        expect(offlineResult.error.kind).toBe('network');
        expect(offlineResult.confirmedProfile.visibility).toBe('private');
      }

      const after = await repo.getOwnerProfile('user-offline');
      expect(after.visibility).toBe('private');
      expect(await repo.getPublicProfileByHandle('offline_user')).toEqual({
        status: 'unavailable',
      });
    });

    it('sanitizes public read model strictly without private notes, email, UID, manual items, or private avatars', () => {
      const sanitized = sanitizePublicProfile({
        handle: 'clean_user',
        displayName: 'Clean User',
        bio: 'Short bio',
        publicAvatarUrl: 'local-private-bucket/avatar.png',
        showStats: false,
        showShowcase: true,
        showcaseMediaIds: ['m1', 'm-manual', 'm-tomb'],
        showcaseCandidates: [
          makeCandidate('m1'),
          makeCandidate('m-manual', { isManual: true, provider: 'manual', allowPublicProfile: false }),
          makeCandidate('m-tomb', { isTombstoned: true }),
        ],
        stats: null,
        attributions: ['TMDB'],
        updatedAt: '2026-11-26T00:00:00.000Z',
      });

      expect(sanitized.avatarUrl).toBeNull();
      expect(sanitized.showcaseItems.map((item) => item.mediaId)).toEqual(['m1']);
      expect(sanitized.stats).toBeNull();

      const keys = Object.keys(sanitized);
      expect(keys).not.toContain('userId');
      expect(keys).not.toContain('email');
      expect(keys).not.toContain('privateNote');
      expect(keys).not.toContain('avatarPath');
      expect(keys).not.toContain('pendingActions');
      expect(keys).not.toContain('rawEvents');
    });

    it('returns identical anonymous unavailable state for nonexistent, private, renamed, and deleted handles', async () => {
      const repo = new InMemoryProfileRepository();

      const missingLookup = await repo.getPublicProfileByHandle('does_not_exist');

      await repo.updateProfile(
        'user-x',
        {
          displayName: 'User X',
          handle: 'first_handle',
          bio: null,
          visibility: 'public',
          showStats: true,
          showShowcase: true,
          showcaseMediaIds: [],
        },
        {
          isOnline: true,
          showcaseCandidates: [],
          stats: null,
          attributions: [],
        },
      );

      const liveLookup = await repo.getPublicProfileByHandle('first_handle');
      expect(liveLookup.status).toBe('available');

      await repo.updateProfile(
        'user-x',
        {
          displayName: 'User X',
          handle: 'second_handle',
          bio: null,
          visibility: 'public',
          showStats: true,
          showShowcase: true,
          showcaseMediaIds: [],
        },
        {
          isOnline: true,
          showcaseCandidates: [],
          stats: null,
          attributions: [],
        },
      );

      const renamedOldLookup = await repo.getPublicProfileByHandle('first_handle');
      expect(await repo.isHandleRetired('first_handle')).toBe(true);

      const hijackAttempt = await repo.updateProfile(
        'user-y',
        {
          displayName: 'User Y',
          handle: 'first_handle',
          bio: null,
          visibility: 'public',
          showStats: true,
          showShowcase: true,
          showcaseMediaIds: [],
        },
        {
          isOnline: true,
          showcaseCandidates: [],
          stats: null,
          attributions: [],
        },
      );
      expect(hijackAttempt.ok).toBe(false);

      await repo.updateProfile(
        'user-x',
        {
          displayName: 'User X',
          handle: 'second_handle',
          bio: null,
          visibility: 'private',
          showStats: true,
          showShowcase: true,
          showcaseMediaIds: [],
        },
        {
          isOnline: true,
          showcaseCandidates: [],
          stats: null,
          attributions: [],
        },
      );
      const privatizedLookup = await repo.getPublicProfileByHandle('second_handle');

      await repo.closePublicProfile('user-x');
      const deletedLookup = await repo.getPublicProfileByHandle('second_handle');

      expect(missingLookup).toEqual({ status: 'unavailable' });
      expect(renamedOldLookup).toEqual(missingLookup);
      expect(privatizedLookup).toEqual(missingLookup);
      expect(deletedLookup).toEqual(missingLookup);
    });

    it('uses identical canonical https://<domain>/u/<handle> URL for copy and share', async () => {
      const config = parseAppConfig({
        EXPO_PUBLIC_PUBLIC_PROFILE_BASE_URL: 'https://mangux.example',
      });
      const canonical = buildCanonicalProfileUrl('@Syrox_Dev', config);
      expect(canonical).toBe('https://mangux.example/u/syrox_dev');

      const copied = await copyProfileUrl('@Syrox_Dev', config);
      const shared = await shareProfileUrl({
        handle: '@Syrox_Dev',
        title: 'Share profile',
        message: `Check out ${canonical}`,
        config,
      });

      expect(copied).toBe(canonical);
      expect(shared).toBe(canonical);
      expect(setStringAsyncMock).toHaveBeenCalledWith(canonical);
      expect(shareMock).toHaveBeenCalledWith({
        title: 'Share profile',
        message: `Check out ${canonical}`,
        url: canonical,
      });
    });
  });

  describe('Showcase eligibility policy, synchronization, and public stats parity', () => {
    function makeEntry(
      mediaId: string,
      overrides: Partial<UserMediaEntry> = {},
    ): UserMediaEntry {
      return {
        id: `entry-${mediaId}`,
        scopeId: 'user:u1',
        mediaId,
        mediaKind: 'movie',
        trackingFormat: 'movie',
        status: 'completed',
        score: 80,
        isFavorite: false,
        privateNote: null,
        showInShowcase: false,
        activeRunId: 'run-1',
        runCount: 1,
        chapterProgress: { mode: 'units', completedUnitIds: [], volumeCount: 0 },
        revision: 1,
        updatedAt: '2026-11-26T00:00:00.000Z',
        syncState: 'synced',
        isManual: false,
        snapshotTitle: `Title ${mediaId}`,
        snapshotPosterUrl: 'https://images.mangux.app/' + mediaId + '.jpg',
        snapshotTotalUnits: 1,
        snapshotReleaseStatus: 'completed',
        snapshotRuntimeMinutes: 100,
        ...overrides,
      };
    }

    function makeDetail(
      mediaId: string,
      overrides: Partial<CatalogMediaDetail> = {},
    ): CatalogMediaDetail {
      return {
        id: mediaId,
        kind: 'movie',
        trackingFormat: 'movie',
        titles: { original: `Title ${mediaId}` },
        aliases: [],
        overview: {},
        posterUrl: 'https://images.mangux.app/' + mediaId + '.jpg',
        backdropUrl: null,
        releaseYear: 2025,
        releaseStatus: 'completed',
        genres: [],
        originCountry: 'TR',
        originalLanguage: 'tr',
        totalUnits: 1,
        totalVolumes: null,
        runtimeMinutes: 100,
        averageUnitRuntimeMinutes: 100,
        sourceRating: null,
        externalIds: [],
        provider: 'tmdb',
        isPrototype: false,
        isManual: false,
        isTombstoned: false,
        policyVersion: 1,
        expiresAt: null,
        attribution: null,
        seasons: [],
        units: [],
        ...overrides,
      };
    }

    it('checks real catalog policy, tombstones, and environment rules for showcase candidates', () => {
      const capabilities = createLiveProviderCapabilities({
        tmdbMode: 'index',
        anilistMode: 'live',
      });

      const manualCandidate = resolveShowcaseCandidateEligibility({
        entry: makeEntry('manual-1', { isManual: true }),
        detail: null,
        capabilities,
        appEnv: 'production',
      });
      expect(manualCandidate.allowPublicProfile).toBe(false);

      const tmdbAllowed = resolveShowcaseCandidateEligibility({
        entry: makeEntry('tmdb-movie-1'),
        detail: makeDetail('tmdb-movie-1', { provider: 'tmdb' }),
        capabilities,
        appEnv: 'production',
      });
      expect(tmdbAllowed.allowPublicProfile).toBe(true);
      expect(tmdbAllowed.provider).toBe('tmdb');

      const tmdbTombstoned = resolveShowcaseCandidateEligibility({
        entry: makeEntry('tmdb-movie-2'),
        detail: makeDetail('tmdb-movie-2', { provider: 'tmdb', isTombstoned: true }),
        capabilities,
        appEnv: 'production',
      });
      expect(tmdbTombstoned.allowPublicProfile).toBe(false);
      expect(tmdbTombstoned.isTombstoned).toBe(true);

      const anilistRestricted = resolveShowcaseCandidateEligibility({
        entry: makeEntry('anilist-anime-1'),
        detail: makeDetail('anilist-anime-1', { provider: 'anilist', kind: 'anime' }),
        capabilities,
        appEnv: 'production',
      });
      expect(anilistRestricted.allowPublicProfile).toBe(false);

      const protoDevAllowed = resolveShowcaseCandidateEligibility({
        entry: makeEntry('proto-movie-1'),
        detail: makeDetail('proto-movie-1', { provider: 'prototype', isPrototype: true }),
        capabilities: [
          {
            provider: 'prototype',
            mode: 'index',
            categories: ['movie'],
            supportedSorts: ['popular'],
            supportsLiveDiscovery: true,
            supportsSearch: true,
            supportsExternalIdLookup: true,
            allowPublicProfileDisplay: false,
            allowClientCache: true,
            manualFallbackRecommended: false,
            policyVersion: 1,
            attribution: null,
          },
        ],
        appEnv: 'development',
      });
      expect(protoDevAllowed.allowPublicProfile).toBe(true);

      const protoProdBlocked = resolveShowcaseCandidateEligibility({
        entry: makeEntry('proto-movie-1'),
        detail: makeDetail('proto-movie-1', { provider: 'prototype', isPrototype: true }),
        capabilities: [
          {
            provider: 'prototype',
            mode: 'index',
            categories: ['movie'],
            supportedSorts: ['popular'],
            supportsLiveDiscovery: true,
            supportsSearch: true,
            supportsExternalIdLookup: true,
            allowPublicProfileDisplay: false,
            allowClientCache: true,
            manualFallbackRecommended: false,
            policyVersion: 1,
            attribution: null,
          },
        ],
        appEnv: 'production',
      });
      expect(protoProdBlocked.allowPublicProfile).toBe(false);
    });

    it('synchronizes showInShowcase entries with profile.showcaseMediaIds cleanly and caps at 6', () => {
      const candidates = [
        makeCandidate('m1'),
        makeCandidate('m2'),
        makeCandidate('m3'),
        makeCandidate('m4'),
        makeCandidate('m5'),
        makeCandidate('m6'),
        makeCandidate('m7'),
      ];
      const entries: UserMediaEntry[] = [
        makeEntry('m2', { showInShowcase: true }),
        makeEntry('m3', { showInShowcase: true }),
        makeEntry('m4', { showInShowcase: true }),
        makeEntry('m5', { showInShowcase: true }),
        makeEntry('m6', { showInShowcase: true }),
        makeEntry('m7', { showInShowcase: true }),
        makeEntry('m-manual', { isManual: true, showInShowcase: true }),
      ];

      const merged = synchronizeShowcaseMediaIds(['m1', 'm-manual', 'm1'], entries, candidates);
      expect(merged).toEqual(['m1', 'm2', 'm3', 'm4', 'm5', 'm6']);
    });

    it('excludes pending changes from public preview stats when includePending is false', () => {
      const syncedEntry = makeEntry('m-synced', { syncState: 'synced' });
      const pendingEntry = makeEntry('m-pending', { syncState: 'pending' });
      const unitProgress: UnitProgressRecord[] = [
        {
          id: 'up-1',
          scopeId: 'user:u1',
          mediaId: 'm-synced',
          unitId: 'movie',
          runId: 'run-1',
          unitType: 'movie',
          runtimeMinutes: 100,
          runtimeIsEstimate: false,
          completedAt: '2026-11-26T00:00:00.000Z',
          undoneAt: null,
          actionId: 'a1',
        },
        {
          id: 'up-2',
          scopeId: 'user:u1',
          mediaId: 'm-pending',
          unitId: 'movie',
          runId: 'run-1',
          unitType: 'movie',
          runtimeMinutes: 120,
          runtimeIsEstimate: false,
          completedAt: '2026-11-26T01:00:00.000Z',
          undoneAt: null,
          actionId: 'a2',
        },
      ];

      const ownerStats = calculateUserStats([syncedEntry, pendingEntry], unitProgress, {
        includePending: true,
      });
      const publicPreviewStats = calculateUserStats([syncedEntry, pendingEntry], unitProgress, {
        includePending: false,
      });

      expect(ownerStats.completedMovies).toBe(2);
      expect(ownerStats.totalWatchMinutes).toBe(220);
      expect(publicPreviewStats.completedMovies).toBe(1);
      expect(publicPreviewStats.totalWatchMinutes).toBe(100);
    });
  });

  describe('Pinned tier boards sanitization and max-3 enforcement', () => {
    it('deduplicates, caps at 3, and reindexes pinned tier boards in sanitizePublicProfile and InMemoryProfileRepository', async () => {
      const sanitizedList = sanitizePinnedTierBoards([
        { shareId: 'share-1', kind: 'list', title: 'Top Anime', version: 1, position: 2 },
        { shareId: 'share-1', kind: 'list', title: 'Duplicate', version: 1, position: 0 },
        { shareId: 'share-2', kind: 'template', title: 'Sci-Fi Starter', version: 2, position: 1 },
        { shareId: 'share-3', kind: 'list', title: 'Manga Classics', version: 1, position: 2 },
        { shareId: 'share-4', kind: 'list', title: 'Overflow Board', version: 1, position: 0 },
      ]);

      expect(sanitizedList).toEqual([
        { shareId: 'share-1', kind: 'list', title: 'Top Anime', version: 1, position: 0 },
        { shareId: 'share-2', kind: 'template', title: 'Sci-Fi Starter', version: 2, position: 1 },
        { shareId: 'share-3', kind: 'list', title: 'Manga Classics', version: 1, position: 2 },
      ]);

      const sanitizedProfile = sanitizePublicProfile({
        handle: 'tier_user',
        displayName: 'Tier User',
        bio: null,
        publicAvatarUrl: null,
        showStats: false,
        showShowcase: false,
        showcaseMediaIds: [],
        showcaseCandidates: [],
        pinnedTierBoards: sanitizedList,
        stats: null,
        attributions: [],
        updatedAt: '2026-11-26T00:00:00.000Z',
      });

      expect(sanitizedProfile.pinnedTierBoards).toHaveLength(3);
      expect(sanitizedProfile.pinnedTierBoards?.map((b) => b.shareId)).toEqual([
        'share-1',
        'share-2',
        'share-3',
      ]);

      const repo = new InMemoryProfileRepository();
      await repo.updateProfile(
        'user-tier',
        {
          displayName: 'Tier User',
          handle: 'tier_user',
          bio: null,
          visibility: 'public',
          showStats: false,
          showShowcase: false,
          showcaseMediaIds: [],
        },
        {
          isOnline: true,
          showcaseCandidates: [],
          stats: null,
          attributions: [],
        },
      );
      repo.setPinnedTierBoards('user-tier', [
        { shareId: 's1', kind: 'list', title: 'Board 1', version: 1, position: 0 },
        { shareId: 's2', kind: 'template', title: 'Template 2', version: 1, position: 1 },
        { shareId: 's3', kind: 'list', title: 'Board 3', version: 3, position: 2 },
        { shareId: 's4', kind: 'list', title: 'Board 4', version: 1, position: 2 },
      ]);

      const lookup = await repo.getPublicProfileByHandle('tier_user');
      expect(lookup.status).toBe('available');
      if (lookup.status === 'available') {
        expect(lookup.profile.pinnedTierBoards).toHaveLength(3);
        expect(lookup.profile.pinnedTierBoards?.map((b) => b.shareId)).toEqual(['s1', 's2', 's3']);
      }
    });
  });
});
