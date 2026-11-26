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

jest.mock('@expo/vector-icons', () => ({
  Ionicons: 'Ionicons',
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

import { parseAppConfig } from '@/lib/config';

import { RESERVED_HANDLES, normalizeHandle, validateHandle } from './handle-validation';
import { InMemoryProfileRepository } from './profile-repository';
import { sanitizePublicProfile } from './repository';
import type { ShowcaseCandidate } from './types';
import { buildCanonicalProfileUrl, copyProfileUrl, shareProfileUrl } from './use-profile';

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
});
