jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));

jest.mock('expo-clipboard', () => ({
  setStringAsync: jest.fn(async () => true),
}));

jest.mock('expo-linking', () => ({
  createURL: jest.fn((path: string) => 'mangux://' + path),
  getInitialURL: jest.fn(async () => null),
  addEventListener: jest.fn(() => ({ remove: jest.fn() })),
}));

jest.mock('expo-image', () => ({
  Image: 'Image',
}));

jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(async () => undefined),
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy' },
}));

jest.mock('expo-localization', () => ({
  getLocales: jest.fn(() => [{ languageCode: 'tr', regionCode: 'TR' }]),
}));

jest.mock('expo-router', () => ({
  useRouter: jest.fn(() => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() })),
  useLocalSearchParams: jest.fn(() => ({})),
  Link: 'Link',
}));

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
  removeItem: jest.fn(async () => undefined),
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
    share: jest.fn(async () => ({ action: 'sharedAction' })),
  },
  AccessibilityInfo: {
    isReduceMotionEnabled: jest.fn(async () => false),
    addEventListener: jest.fn(() => ({ remove: jest.fn() })),
  },
  useColorScheme: jest.fn(() => 'dark'),
  Dimensions: {
    get: jest.fn(() => ({ width: 390, height: 844 })),
    addEventListener: jest.fn(() => ({ remove: jest.fn() })),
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

import { z } from 'zod';
import {
  CallbackDeduplicator,
  LocalPrototypeAuthRepository,
  executeAuthCallback,
  executeBootstrapAuth,
  executeSignIn,
  parseAuthCallbackUrl,
  performAccountScopeTransition,
  useAuthStore,
} from '@/features/auth';
import {
  PrototypeCatalogRepository,
  type CatalogPageResponse,
  type CatalogRepository,
  type SearchRequest,
} from '@/features/catalog';
import {
  GUEST_SCOPE_ID,
  SqliteLibraryRepository,
  createUserScopeId,
  detectEntryConflicts,
  executeGuestMerge,
  flushOutbox,
  previewGuestMerge,
  type GuestMergeCommitPayload,
  type GuestMergeCommitResult,
  type GuestMergeRemoteAdapter,
  type OutboxItem,
  type OutboxPushResult,
  type OutboxSyncAdapter,
  type TrackableMediaSnapshot,
} from '@/features/library';
import {
  InMemoryProfileRepository,
  type ShowcaseCandidate,
} from '@/features/profile';
import { SearchController } from '@/features/search';
import {
  ACCOUNT_DELETION_CONFIRMATION_WORD,
  buildAccountDataExport,
  executeAccountDeletion,
} from '@/features/settings';
import { calculateUserStats } from '@/features/stats';
import { createAppQueryClient } from '@/lib/query';
import { MemorySqliteDriver } from '@/lib/storage';
import {
  RememberMeStorageAdapter,
  type SecureStoreDriver,
  type StorageErrorReason,
} from '@/lib/supabase/session-storage';
import {
  createAppError,
  type MediaUnit,
  type UnitProgressRecord,
  type UserMediaEntry,
} from '@/types';
import {
  DEFAULT_PROVIDER_POLICIES,
  type CanonicalMediaItem,
  type ProviderPolicy,
  type ProviderPort,
} from '../../supabase/functions/_shared/catalog/index';
import {
  handleCatalogRequest,
  type CatalogIndexRepository,
} from '../../supabase/functions/catalog-api/handler';
import {
  runCatalogWorkerJob,
  type CatalogWorkerStore,
} from '../../supabase/functions/catalog-worker/worker';
import {
  handlePublicProfileRequest,
  sanitizePublicProfile as sanitizeEdgePublicProfile,
  type PublicProfileLookupPort,
} from '../../supabase/functions/public-profile/handler';

function createMemorySecureStoreDriver(): {
  readonly driver: SecureStoreDriver;
  readonly disk: Map<string, string>;
  setLocked: (locked: boolean) => void;
} {
  const disk = new Map<string, string>();
  let locked = false;

  const driver: SecureStoreDriver = {
    async getItemAsync(key: string): Promise<string | null> {
      if (locked) {
        throw new Error('Keychain locked');
      }
      return disk.get(key) ?? null;
    },
    async setItemAsync(key: string, value: string): Promise<void> {
      if (locked) {
        throw new Error('Keychain locked');
      }
      disk.set(key, value);
    },
    async deleteItemAsync(key: string): Promise<void> {
      if (locked) {
        throw new Error('Keychain locked');
      }
      disk.delete(key);
    },
  };

  return {
    driver,
    disk,
    setLocked(next: boolean): void {
      locked = next;
    },
  };
}

interface Deferred<T> {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
  readonly reject: (reason?: unknown) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolveFn: (value: T) => void = () => {};
  let rejectFn: (reason?: unknown) => void = () => {};
  const promise = new Promise<T>((resolve, reject) => {
    resolveFn = resolve;
    rejectFn = reject;
  });
  return { promise, resolve: resolveFn, reject: rejectFn };
}

function createCanonicalMovieItem(id: string, externalId: string, title: string): CanonicalMediaItem {
  return {
    id,
    kind: 'movie',
    trackingFormat: 'movie',
    titles: { tr: title, en: title, original: title },
    aliases: [],
    overview: { tr: `${title} TR`, en: `${title} EN` },
    posterUrl: 'https://image.tmdb.org/t/p/w500/' + externalId + '.jpg',
    backdropUrl: null,
    releaseYear: 2025,
    releaseStatus: 'completed',
    genres: ['Drama'],
    originCountry: 'TR',
    originalLanguage: 'tr',
    totalUnits: 1,
    totalVolumes: null,
    runtimeMinutes: 100,
    averageUnitRuntimeMinutes: 100,
    sourceRating: { provider: 'tmdb', score: 8.5, scale: 10, voteCount: 1500 },
    externalIds: [{ namespace: 'tmdb', value: externalId }],
    provider: 'tmdb',
    providerExternalId: externalId,
    policyVersion: 1,
    expiresAt: null,
    attribution: 'This product uses the TMDB API but is not endorsed or certified by TMDB.',
    isTombstoned: false,
  };
}

const catalogSearchJsonSchema = z.object({
  items: z.array(z.object({ id: z.string() })),
  partial: z.boolean(),
  freshness: z.string(),
});

const publicProfileJsonSchema = z.object({
  handle: z.string(),
  displayName: z.string(),
  bio: z.string().nullable(),
  avatarUrl: z.string().nullable(),
  showStats: z.boolean(),
  showShowcase: z.boolean(),
  showcaseItems: z.array(
    z.object({
      mediaId: z.string(),
      title: z.string(),
      kind: z.string(),
      posterUrl: z.string().nullable(),
      position: z.number(),
    }),
  ),
  stats: z
    .object({
      totalWatchMinutes: z.number(),
      completedMovies: z.number(),
      completedEpisodes: z.number(),
      chaptersRead: z.number(),
    })
    .nullable(),
  attributions: z.array(z.string()),
  updatedAt: z.string(),
});

describe('Mangux End-to-End Acceptance Suite (10 Scenarios)', () => {
  beforeEach(() => {
    useAuthStore.getState().resetAuthStore();
  });

  test('Scenario 1: Guest offline tracking with movie, series, and fractional-chapter manhwa persists across SQLite cold reopen', async () => {
    const initialDriver = new MemorySqliteDriver();
    const initialRepo = new SqliteLibraryRepository(initialDriver, {
      now: () => '2026-11-26T10:00:00.000Z',
    });
    await initialRepo.initialize();

    const manualMovie = await initialRepo.createManualMedia({
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'manual-movie-100',
      input: {
        kind: 'movie',
        title: 'Gece Treni',
        runtimeMinutes: 100,
        releaseStatus: 'completed',
      },
    });
    const movieCompletion = await initialRepo.completeMovie({
      scopeId: GUEST_SCOPE_ID,
      mediaId: manualMovie.entry.mediaId,
      runtimeMinutes: 100,
    });
    expect(movieCompletion.outcome).toBe('applied');

    const manualSeries = await initialRepo.createManualMedia({
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'manual-series-2ep',
      input: {
        kind: 'series',
        title: 'Kuzey Sinyali',
        totalUnits: null,
        releaseStatus: 'ongoing',
      },
    });
    const ep1: MediaUnit = {
      id: 'manual-series-2ep-s1e1',
      mediaId: manualSeries.entry.mediaId,
      seasonId: 's1',
      unitType: 'episode',
      providerUnitId: null,
      numberLabel: 'S1E1',
      sortKey: 1,
      title: 'Bolum 1',
      overview: null,
      runtimeMinutes: 24,
      runtimeIsEstimate: false,
      isSpecial: false,
      isReleased: true,
      releaseDate: '2026-01-01',
    };
    const ep2: MediaUnit = {
      id: 'manual-series-2ep-s1e2',
      mediaId: manualSeries.entry.mediaId,
      seasonId: 's1',
      unitType: 'episode',
      providerUnitId: null,
      numberLabel: 'S1E2',
      sortKey: 2,
      title: 'Bolum 2',
      overview: null,
      runtimeMinutes: 25,
      runtimeIsEstimate: false,
      isSpecial: false,
      isReleased: true,
      releaseDate: '2026-01-08',
    };
    const ep1Res = await initialRepo.completeUnit({
      scopeId: GUEST_SCOPE_ID,
      mediaId: manualSeries.entry.mediaId,
      unit: ep1,
      allUnits: [ep1, ep2],
    });
    const ep2Res = await initialRepo.completeUnit({
      scopeId: GUEST_SCOPE_ID,
      mediaId: manualSeries.entry.mediaId,
      unit: ep2,
      allUnits: [ep1, ep2],
    });
    expect(ep1Res.outcome).toBe('applied');
    expect(ep2Res.outcome).toBe('applied');

    const manualManhwaLabel = await initialRepo.createManualMedia({
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'manual-manhwa-label',
      input: {
        kind: 'manhwa',
        title: 'Kule Kayitlari',
        totalUnits: null,
        lastChapterLabel: 'Ch. 12.5',
        releaseStatus: 'ongoing',
      },
    });
    const labelUpdate = await initialRepo.setChapterLabel({
      scopeId: GUEST_SCOPE_ID,
      mediaId: manualManhwaLabel.entry.mediaId,
      lastLabel: 'Ch. 12.5',
      volumeCount: 2,
    });
    expect(labelUpdate.outcome).toBe('applied');

    const manualManhwaCounter = await initialRepo.createManualMedia({
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'manual-manhwa-counter',
      input: {
        kind: 'manhwa',
        title: 'Golge Kilici',
        totalUnits: null,
        releaseStatus: 'ongoing',
      },
    });
    const counterUpdate = await initialRepo.setChapterCounter({
      scopeId: GUEST_SCOPE_ID,
      mediaId: manualManhwaCounter.entry.mediaId,
      chapterCount: 12.5,
      volumeCount: 1,
    });
    expect(counterUpdate.outcome).toBe('applied');

    const fractionalUnit: MediaUnit = {
      id: 'manhwa-unit-ch-12-5',
      mediaId: 'proto-manhwa-fractional',
      seasonId: null,
      unitType: 'chapter',
      providerUnitId: 'proto-ch-12-5',
      numberLabel: '12.5',
      sortKey: 12.5,
      title: 'Interlude 12.5',
      overview: null,
      runtimeMinutes: null,
      runtimeIsEstimate: false,
      isSpecial: false,
      isReleased: true,
      releaseDate: '2026-02-01',
    };
    await initialRepo.addOrGetEntry({
      scopeId: GUEST_SCOPE_ID,
      media: {
        mediaId: 'proto-manhwa-fractional',
        mediaKind: 'manhwa',
        trackingFormat: 'chapter',
        title: 'Demir Kule',
        posterUrl: null,
        totalUnits: null,
        releaseStatus: 'ongoing',
        runtimeMinutes: null,
        isManual: false,
      },
      units: [fractionalUnit],
    });
    await initialRepo.completeUnit({
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'proto-manhwa-fractional',
      unit: fractionalUnit,
      allUnits: [fractionalUnit],
    });

    const snapshot = initialDriver.serializeSnapshot();
    await initialDriver.close();
    await expect(initialRepo.listEntries(GUEST_SCOPE_ID)).rejects.toThrow();

    const reopenedDriver = MemorySqliteDriver.fromSnapshot(snapshot);
    const reopenedRepo = new SqliteLibraryRepository(reopenedDriver);
    await reopenedRepo.initialize();

    const persistedEntries = await reopenedRepo.listEntries(GUEST_SCOPE_ID);
    const persistedUnits = await reopenedRepo.listUnitProgress(GUEST_SCOPE_ID);
    const persistedManual = await reopenedRepo.listManualMedia(GUEST_SCOPE_ID);
    const persistedOutbox = await reopenedRepo.listOutbox(GUEST_SCOPE_ID);

    expect(persistedEntries).toHaveLength(5);
    expect(persistedManual).toHaveLength(4);
    expect(persistedOutbox).toHaveLength(0);

    const reopenedMovie = await reopenedRepo.getEntry(GUEST_SCOPE_ID, 'manual-movie-100');
    const reopenedSeries = await reopenedRepo.getEntry(GUEST_SCOPE_ID, 'manual-series-2ep');
    const reopenedLabelManhwa = await reopenedRepo.getEntry(GUEST_SCOPE_ID, 'manual-manhwa-label');
    const reopenedCounterManhwa = await reopenedRepo.getEntry(
      GUEST_SCOPE_ID,
      'manual-manhwa-counter',
    );
    const reopenedFractionalManhwa = await reopenedRepo.getEntry(
      GUEST_SCOPE_ID,
      'proto-manhwa-fractional',
    );

    expect(reopenedMovie?.status).toBe('completed');
    expect(reopenedSeries?.status).toBe('inProgress');
    expect(reopenedLabelManhwa?.chapterProgress).toEqual({
      mode: 'label',
      lastLabel: 'Ch. 12.5',
      volumeCount: 2,
    });
    expect(reopenedCounterManhwa?.chapterProgress).toEqual({
      mode: 'counter',
      chapterCount: 12.5,
      volumeCount: 1,
    });
    expect(reopenedFractionalManhwa?.chapterProgress).toEqual({
      mode: 'units',
      completedUnitIds: ['manhwa-unit-ch-12-5'],
      volumeCount: 0,
    });

    const stats = calculateUserStats(persistedEntries, persistedUnits);
    expect(stats.completedMovies).toBe(1);
    expect(stats.completedEpisodes).toBe(2);
    expect(stats.totalWatchMinutes).toBe(149);
    expect(stats.confirmedWatchMinutes).toBe(149);
    expect(stats.chaptersRead).toBe(13.5);
    expect(stats.volumesRead).toBe(3);
    expect(stats.countsByKind.movie).toBe(1);
    expect(stats.countsByKind.series).toBe(1);
    expect(stats.countsByKind.manhwa).toBe(3);
  });

  test('Scenario 2: Ongoing series with unknown total skips upcoming/special on +1, never falsely completes, and allows explicit special episode selection', async () => {
    const catalogRepo = new PrototypeCatalogRepository();
    const detailResponse = await catalogRepo.getMediaDetails({
      mediaId: 'proto-series-galata',
      contentLanguage: 'tr',
      region: 'TR',
    });
    const detail = detailResponse.item;
    expect(detail.releaseStatus).toBe('ongoing');
    expect(detail.totalUnits).toBeNull();

    const driver = new MemorySqliteDriver();
    const libraryRepo = new SqliteLibraryRepository(driver);
    await libraryRepo.initialize();

    await libraryRepo.addOrGetEntry({
      scopeId: GUEST_SCOPE_ID,
      media: {
        mediaId: detail.id,
        mediaKind: detail.kind,
        trackingFormat: detail.trackingFormat,
        title: detail.titles.original,
        posterUrl: detail.posterUrl,
        totalUnits: detail.totalUnits,
        releaseStatus: detail.releaseStatus,
        runtimeMinutes: detail.runtimeMinutes,
        isManual: false,
      },
      units: detail.units,
    });

    const incrementedUnitIds: string[] = [];
    for (let step = 0; step < 4; step += 1) {
      const res = await libraryRepo.incrementProgress({
        scopeId: GUEST_SCOPE_ID,
        mediaId: detail.id,
        units: detail.units,
      });
      expect(res.outcome).toBe('applied');
      if (res.outcome === 'applied') {
        expect(res.suggestCompletion).toBe(false);
        expect(res.entry.status).toBe('inProgress');
        if (res.unitProgress !== null) {
          incrementedUnitIds.push(res.unitProgress.unitId);
        }
      }
    }

    expect(incrementedUnitIds).toEqual([
      'proto-series-galata-s1e1',
      'proto-series-galata-s1e2',
      'proto-series-galata-s1e3',
      'proto-series-galata-s1e4',
    ]);

    const fifthIncrement = await libraryRepo.incrementProgress({
      scopeId: GUEST_SCOPE_ID,
      mediaId: detail.id,
      units: detail.units,
    });
    expect(fifthIncrement.outcome).toBe('noEligibleUnit');
    if (fifthIncrement.outcome === 'noEligibleUnit') {
      expect(fifthIncrement.reason).toBe('allCompleted');
      expect(fifthIncrement.entry.status).toBe('inProgress');
    }

    const specialUnit = detail.units.find((unit) => unit.isSpecial);
    expect(specialUnit).toBeDefined();
    if (specialUnit !== undefined) {
      const specialResult = await libraryRepo.completeUnit({
        scopeId: GUEST_SCOPE_ID,
        mediaId: detail.id,
        unit: specialUnit,
        allUnits: detail.units,
      });
      expect(specialResult.outcome).toBe('applied');
      if (specialResult.outcome === 'applied') {
        expect(specialResult.entry.status).toBe('inProgress');
        expect(specialResult.suggestCompletion).toBe(false);
        expect(specialResult.unitProgress.unitId).toBe('proto-series-galata-s0e1');
      }
    }

    const units = await libraryRepo.listUnitProgress(GUEST_SCOPE_ID, detail.id);
    const entries = await libraryRepo.listEntries(GUEST_SCOPE_ID);
    const stats = calculateUserStats(entries, units);
    expect(stats.completedEpisodes).toBe(5);
    expect(stats.knownRuntimeUnits).toBe(4);
    expect(stats.totalWatchMinutes).toBe(24 + 25 + 48 + 42);
    expect(units.some((u) => u.unitId === 'proto-series-galata-s2e1')).toBe(false);
  });

  test('Scenario 3: Rapid search typing, filter switch, request cancellation, and late page-2 rejection', async () => {
    const baseRepo = new PrototypeCatalogRepository();
    const movieDetail = (
      await baseRepo.getMediaDetails({
        mediaId: 'proto-movie-istanbul-100',
        contentLanguage: 'tr',
        region: 'TR',
      })
    ).item;
    const movie2Detail = (
      await baseRepo.getMediaDetails({
        mediaId: 'proto-movie-etoile',
        contentLanguage: 'tr',
        region: 'TR',
      })
    ).item;
    const seriesDetail = (
      await baseRepo.getMediaDetails({
        mediaId: 'proto-series-galata',
        contentLanguage: 'tr',
        region: 'TR',
      })
    ).item;
    const series2Detail = (
      await baseRepo.getMediaDetails({
        mediaId: 'proto-series-iron-fjord',
        contentLanguage: 'tr',
        region: 'TR',
      })
    ).item;

    const pendingRequests: Array<{
      readonly request: SearchRequest;
      readonly deferred: Deferred<CatalogPageResponse>;
      readonly aborted: { value: boolean };
    }> = [];

    const controlledRepo: CatalogRepository = {
      mode: 'prototype',
      getProviderCapabilities: () => baseRepo.getProviderCapabilities(),
      getAttributions: () => baseRepo.getAttributions(),
      getHomeShelves: (req) => baseRepo.getHomeShelves(req),
      getDiscoverPage: (req) => baseRepo.getDiscoverPage(req),
      getMediaDetails: (req) => baseRepo.getMediaDetails(req),
      search(request: SearchRequest): Promise<CatalogPageResponse> {
        const deferred = createDeferred<CatalogPageResponse>();
        const aborted = { value: false };
        request.signal?.addEventListener('abort', () => {
          aborted.value = true;
        });
        pendingRequests.push({ request, deferred, aborted });
        return deferred.promise;
      },
    };

    const controller = new SearchController({
      repository: controlledRepo,
      contentLanguage: 'tr',
      region: 'TR',
      debounceMs: 0,
      pageSize: 1,
    });

    controller.setQuery('is');
    expect(pendingRequests).toHaveLength(1);
    const firstQueryPage1 = pendingRequests[0];
    expect(firstQueryPage1).toBeDefined();

    controller.setQuery('ist');
    expect(firstQueryPage1?.aborted.value).toBe(true);
    expect(pendingRequests).toHaveLength(2);
    const secondQueryPage1 = pendingRequests[1];
    expect(secondQueryPage1).toBeDefined();

    secondQueryPage1?.deferred.resolve({
      items: [movieDetail],
      nextCursor: 'cursor-old-page-2',
      totalEstimate: 2,
      partial: false,
      failedProviders: [],
      freshness: {
        source: 'prototype',
        fetchedAt: '2026-11-26T10:00:00.000Z',
        expiresAt: null,
        stale: false,
        noStore: false,
      },
    });
    await Promise.resolve();
    await Promise.resolve();

    expect(controller.getState().status).toBe('results');
    expect(controller.getState().items.map((item) => item.id)).toEqual(['proto-movie-istanbul-100']);

    const loadMorePromise = controller.loadMore();
    expect(pendingRequests).toHaveLength(3);
    const stalePage2Req = pendingRequests[2];
    expect(stalePage2Req?.request.cursor).toBe('cursor-old-page-2');

    controller.setCategory('series');
    expect(stalePage2Req?.aborted.value).toBe(true);
    expect(pendingRequests).toHaveLength(4);
    const newFilterReq = pendingRequests[3];
    expect(newFilterReq?.request.category).toBe('series');
    expect(newFilterReq?.request.cursor).toBeNull();

    newFilterReq?.deferred.resolve({
      items: [seriesDetail, seriesDetail, series2Detail],
      nextCursor: 'cursor-series-page-2',
      totalEstimate: 2,
      partial: false,
      failedProviders: [],
      freshness: {
        source: 'prototype',
        fetchedAt: '2026-11-26T10:00:01.000Z',
        expiresAt: null,
        stale: false,
        noStore: false,
      },
    });
    await Promise.resolve();
    await Promise.resolve();

    stalePage2Req?.deferred.resolve({
      items: [movie2Detail],
      nextCursor: 'cursor-stale-page-3',
      totalEstimate: 3,
      partial: false,
      failedProviders: [],
      freshness: {
        source: 'prototype',
        fetchedAt: '2026-11-26T10:00:02.000Z',
        expiresAt: null,
        stale: false,
        noStore: false,
      },
    });
    await loadMorePromise;
    await Promise.resolve();

    const finalState = controller.getState();
    expect(finalState.status).toBe('results');
    expect(finalState.category).toBe('series');
    expect(finalState.items.map((item) => item.id)).toEqual([
      'proto-series-galata',
      'proto-series-iron-fjord',
    ]);
    expect(finalState.nextCursor).toBe('cursor-series-page-2');
    controller.dispose();
  });

  test('Scenario 4: Remember Me on/off restart persistence, locked storage reauthRequired, and expired/duplicate callback link recovery', async () => {
    const secureStore = createMemorySecureStoreDriver();
    const queryClient = createAppQueryClient();
    const libraryRepo = new SqliteLibraryRepository(new MemorySqliteDriver());
    await libraryRepo.initialize();

    const storageErrors: StorageErrorReason[] = [];
    const storage1 = new RememberMeStorageAdapter({
      driver: secureStore.driver,
      initialRememberMe: true,
      onStorageError: (reason) => storageErrors.push(reason),
    });
    const authRepo1 = new LocalPrototypeAuthRepository({ storage: storage1 });

    const signInOn = await executeSignIn({
      email: 'demo@mangux.app',
      password: 'password123',
      rememberMe: true,
      authRepository: authRepo1,
      libraryRepository: libraryRepo,
      queryClient,
    });
    expect(signInOn.result.ok).toBe(true);
    expect(secureStore.disk.size).toBeGreaterThan(0);

    const storageAfterRestartOn = new RememberMeStorageAdapter({
      driver: secureStore.driver,
      initialRememberMe: true,
    });
    const authRepoAfterRestartOn = new LocalPrototypeAuthRepository({
      storage: storageAfterRestartOn,
    });
    const bootOn = await executeBootstrapAuth({
      authRepository: authRepoAfterRestartOn,
      libraryRepository: libraryRepo,
      queryClient,
    });
    expect(bootOn.status).toBe('authenticated');
    expect(useAuthStore.getState().status).toBe('authenticated');

    const signInOff = await executeSignIn({
      email: 'demo@mangux.app',
      password: 'password123',
      rememberMe: false,
      authRepository: authRepoAfterRestartOn,
      libraryRepository: libraryRepo,
      queryClient,
    });
    expect(signInOff.result.ok).toBe(true);
    expect(secureStore.disk.size).toBe(0);

    const storageAfterRestartOff = new RememberMeStorageAdapter({
      driver: secureStore.driver,
      initialRememberMe: true,
    });
    const authRepoAfterRestartOff = new LocalPrototypeAuthRepository({
      storage: storageAfterRestartOff,
    });
    const bootOff = await executeBootstrapAuth({
      authRepository: authRepoAfterRestartOff,
      libraryRepository: libraryRepo,
      queryClient,
    });
    expect(bootOff.status).toBe('guest');
    expect(useAuthStore.getState().status).toBe('guest');

    await executeSignIn({
      email: 'demo@mangux.app',
      password: 'password123',
      rememberMe: true,
      authRepository: authRepoAfterRestartOff,
      libraryRepository: libraryRepo,
      queryClient,
    });
    secureStore.setLocked(true);
    const lockedErrors: StorageErrorReason[] = [];
    const lockedStorage = new RememberMeStorageAdapter({
      driver: secureStore.driver,
      initialRememberMe: true,
      onStorageError: (reason) => lockedErrors.push(reason),
    });
    const lockedAuthRepo = new LocalPrototypeAuthRepository({ storage: lockedStorage });
    const bootLocked = await executeBootstrapAuth({
      authRepository: lockedAuthRepo,
      libraryRepository: libraryRepo,
      queryClient,
    });
    expect(lockedErrors).toContain('reauthRequired');
    expect(bootLocked.status).toBe('reauthRequired');
    expect(useAuthStore.getState().status).toBe('reauthRequired');
    secureStore.setLocked(false);

    const expiredVerify = parseAuthCallbackUrl(
      'mangux://auth/callback?type=signup&error=access_denied&error_code=otp_expired&error_description=Email+link+has+expired',
    );
    expect(expiredVerify.ok).toBe(false);
    if (!expiredVerify.ok) {
      expect(expiredVerify.reason).toBe('expired');
      expect(expiredVerify.callbackType).toBe('signup');
      expect(expiredVerify.recoveryAction).toBe('requestNewLink');
    }

    const expiredRecovery = parseAuthCallbackUrl(
      'mangux://auth/callback?type=recovery&error_code=otp_expired&error_description=Token+expired',
    );
    expect(expiredRecovery.ok).toBe(false);
    if (!expiredRecovery.ok) {
      expect(expiredRecovery.reason).toBe('expired');
      expect(expiredRecovery.callbackType).toBe('recovery');
      expect(expiredRecovery.recoveryAction).toBe('requestNewLink');
    }

    const deduplicator = new CallbackDeduplicator<Awaited<ReturnType<typeof authRepo1.verifyCallback>>>();
    let verifyCallCount = 0;
    const countingAuthRepo: typeof authRepo1 = Object.create(authRepo1);
    countingAuthRepo.verifyCallback = async (input) => {
      verifyCallCount += 1;
      return authRepo1.verifyCallback(input);
    };

    const validCallbackUrl = 'mangux://auth/callback?type=recovery&code=valid-reset-code-42&returnTo=%2Fprofile';
    const firstCallback = await executeAuthCallback({
      input: validCallbackUrl,
      authRepository: countingAuthRepo,
      libraryRepository: libraryRepo,
      queryClient,
      deduplicator,
    });
    const duplicateCallback = await executeAuthCallback({
      input: validCallbackUrl,
      authRepository: countingAuthRepo,
      libraryRepository: libraryRepo,
      queryClient,
      deduplicator,
    });
    expect(firstCallback.status).toBe('verified');
    expect(duplicateCallback.status).toBe('verified');
    if (firstCallback.status === 'verified' && duplicateCallback.status === 'verified') {
      expect(firstCallback.deduplicated).toBe(false);
      expect(duplicateCallback.deduplicated).toBe(true);
      expect(firstCallback.outcome.requiresPasswordUpdate).toBe(true);
      expect(firstCallback.returnTo).toBe('/profile');
    }
    expect(verifyCallCount).toBe(1);
    expect(storageErrors).toHaveLength(0);
  });

  test('Scenario 5: Successful server write with lost network response replays idempotently without double counting and clears outbox', async () => {
    const scopeId = createUserScopeId('acc-5');
    const driver = new MemorySqliteDriver();
    const repo = new SqliteLibraryRepository(driver, {
      now: () => '2026-11-26T11:00:00.000Z',
    });
    await repo.initialize();

    await repo.addOrGetEntry({
      scopeId,
      actionId: 'act-add-movie',
      media: {
        mediaId: 'proto-movie-istanbul-100',
        mediaKind: 'movie',
        trackingFormat: 'movie',
        title: 'İstanbul Işıkları',
        posterUrl: null,
        totalUnits: 1,
        releaseStatus: 'completed',
        runtimeMinutes: 100,
        isManual: false,
      },
    });
    await repo.completeMovie({
      scopeId,
      actionId: 'act-complete-movie-100',
      mediaId: 'proto-movie-istanbul-100',
      runtimeMinutes: 100,
    });

    await repo.addOrGetEntry({
      scopeId,
      actionId: 'act-add-series',
      media: {
        mediaId: 'proto-series-galata',
        mediaKind: 'series',
        trackingFormat: 'episode',
        title: 'Galata Şifreleri',
        posterUrl: null,
        totalUnits: null,
        releaseStatus: 'ongoing',
        runtimeMinutes: null,
        isManual: false,
      },
    });
    const ep1: MediaUnit = {
      id: 'proto-series-galata-s1e1',
      mediaId: 'proto-series-galata',
      seasonId: 'proto-series-galata-s1',
      unitType: 'episode',
      providerUnitId: 'proto-ep-galata-1-1',
      numberLabel: 'S1E1',
      sortKey: 101,
      title: 'The Cistern Blueprint',
      overview: null,
      runtimeMinutes: 24,
      runtimeIsEstimate: false,
      isSpecial: false,
      isReleased: true,
      releaseDate: '2024-10-04',
    };
    await repo.completeUnit({
      scopeId,
      actionId: 'act-complete-ep1',
      mediaId: 'proto-series-galata',
      unit: ep1,
      allUnits: [ep1],
    });

    const serverAppliedLog = new Map<string, { readonly payloadHash: string; readonly revision: number }>();
    const serverRevisions = new Map<string, number>();
    let serverWatchMinutes = 0;
    let serverCompletedUnits = 0;
    let dropResponseForActionId: string | null = 'act-complete-ep1';

    const adapter: OutboxSyncAdapter = {
      async pushAction(item: OutboxItem): Promise<OutboxPushResult> {
        const existing = serverAppliedLog.get(item.actionId);
        if (existing !== undefined) {
          if (existing.payloadHash !== item.payloadHash) {
            return {
              status: 'payloadMismatch',
              error: createAppError({
                kind: 'conflict',
                messageKey: 'errors:conflict',
                field: 'payloadHash',
                serverRevision: existing.revision,
                retryable: false,
              }),
            };
          }
          return {
            status: 'accepted',
            serverRevision: existing.revision,
            alreadyApplied: true,
          };
        }

        const nextRevision = (serverRevisions.get(item.mediaId) ?? 0) + 1;
        serverRevisions.set(item.mediaId, nextRevision);
        serverAppliedLog.set(item.actionId, {
          payloadHash: item.payloadHash,
          revision: nextRevision,
        });

        if (item.eventType === 'complete_movie') {
          serverWatchMinutes += 100;
          serverCompletedUnits += 1;
        } else if (item.eventType === 'complete_unit') {
          serverWatchMinutes += 24;
          serverCompletedUnits += 1;
        }

        if (dropResponseForActionId === item.actionId) {
          dropResponseForActionId = null;
          throw new Error('Network connection reset after server commit');
        }

        return {
          status: 'accepted',
          serverRevision: nextRevision,
          alreadyApplied: false,
        };
      },
    };

    const firstFlush = await flushOutbox(repo, scopeId, adapter);
    expect(firstFlush.stoppedReason).toBe('networkError');
    expect(firstFlush.acceptedCount).toBe(3);

    const pendingAfterDrop = await repo.listOutbox(scopeId, 'pending');
    expect(pendingAfterDrop).toHaveLength(1);
    expect(pendingAfterDrop[0]?.actionId).toBe('act-complete-ep1');
    expect(pendingAfterDrop[0]?.attemptCount).toBe(1);

    const replayFlush = await flushOutbox(repo, scopeId, adapter);
    expect(replayFlush.stoppedReason).toBe('completed');
    expect(replayFlush.acceptedCount).toBe(1);
    expect(replayFlush.idempotentReplayCount).toBe(1);

    expect(serverCompletedUnits).toBe(2);
    expect(serverWatchMinutes).toBe(124);
    expect(await repo.listOutbox(scopeId)).toHaveLength(0);

    const localEntries = await repo.listEntries(scopeId);
    const localUnits = await repo.listUnitProgress(scopeId);
    expect(localEntries.every((entry) => entry.syncState === 'synced')).toBe(true);
    const localStats = calculateUserStats(localEntries, localUnits);
    expect(localStats.completedMovies).toBe(1);
    expect(localStats.completedEpisodes).toBe(1);
    expect(localStats.totalWatchMinutes).toBe(124);
  });

  test('Scenario 6: Guest merge interruption preserves guest records, retry batch is idempotent, and two-account switch enforces strict isolation', async () => {
    const driver = new MemorySqliteDriver();
    const repo = new SqliteLibraryRepository(driver, {
      now: () => '2026-11-26T12:00:00.000Z',
    });
    await repo.initialize();

    const accountAScope = createUserScopeId('acc-a');
    const accountBScope = createUserScopeId('acc-b');

    await repo.addOrGetEntry({
      scopeId: GUEST_SCOPE_ID,
      media: {
        mediaId: 'proto-movie-istanbul-100',
        mediaKind: 'movie',
        trackingFormat: 'movie',
        title: 'İstanbul Işıkları',
        posterUrl: null,
        totalUnits: 1,
        releaseStatus: 'completed',
        runtimeMinutes: 100,
        isManual: false,
      },
    });
    await repo.completeMovie({
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'proto-movie-istanbul-100',
      runtimeMinutes: 100,
    });
    const guestManual = await repo.createManualMedia({
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'guest-manual-1',
      input: {
        kind: 'manhwa',
        title: 'Misafir Manhwa',
        totalUnits: null,
      },
    });

    await repo.addOrGetEntry({
      scopeId: accountAScope,
      media: {
        mediaId: 'proto-series-iron-fjord',
        mediaKind: 'series',
        trackingFormat: 'episode',
        title: 'Demir Fiyort',
        posterUrl: null,
        totalUnits: 6,
        releaseStatus: 'completed',
        runtimeMinutes: null,
        isManual: false,
      },
    });

    const preview = previewGuestMerge(
      await repo.getScopeSnapshot(GUEST_SCOPE_ID),
      await repo.getScopeSnapshot(accountAScope),
    );
    expect(preview.newEntries).toHaveLength(1);
    expect(preview.manualEntries).toHaveLength(1);

    const committedBatches = new Map<string, GuestMergeCommitPayload>();
    let failNextCommit = true;
    const mergeAdapter: GuestMergeRemoteAdapter = {
      async commitBatch(payload: GuestMergeCommitPayload): Promise<GuestMergeCommitResult> {
        if (failNextCommit) {
          failNextCommit = false;
          throw new Error('Mid-transfer network drop');
        }
        const existing = committedBatches.get(payload.batchId);
        if (existing !== undefined) {
          return {
            status: 'committed',
            batchId: payload.batchId,
            alreadyApplied: true,
            committedEntries: existing.entries,
            committedUnits: existing.unitProgress,
            committedManualMedia: existing.manualMedia,
          };
        }
        committedBatches.set(payload.batchId, payload);
        return {
          status: 'committed',
          batchId: payload.batchId,
          alreadyApplied: false,
          committedEntries: payload.entries,
          committedUnits: payload.unitProgress,
          committedManualMedia: payload.manualMedia,
        };
      },
    };

    const batchId = 'merge-batch-001';
    const resolutions = {
      conflictChoices: {},
      includeManualMediaIds: [guestManual.entry.mediaId],
    };

    const failedMerge = await executeGuestMerge(
      repo,
      accountAScope,
      batchId,
      resolutions,
      mergeAdapter,
    );
    expect(failedMerge.status).toBe('failed');
    if (failedMerge.status === 'failed') {
      expect(failedMerge.guestPreserved).toBe(true);
    }
    expect(await repo.listEntries(GUEST_SCOPE_ID)).toHaveLength(2);
    expect(await repo.listManualMedia(GUEST_SCOPE_ID)).toHaveLength(1);

    const committedMerge = await executeGuestMerge(
      repo,
      accountAScope,
      batchId,
      resolutions,
      mergeAdapter,
    );
    expect(committedMerge.status).toBe('committed');
    if (committedMerge.status === 'committed') {
      expect(committedMerge.alreadyApplied).toBe(false);
      expect(committedMerge.mergedEntryCount).toBe(2);
      expect(committedMerge.guestCleared).toBe(true);
    }
    expect(await repo.listEntries(GUEST_SCOPE_ID)).toHaveLength(0);
    expect(await repo.listEntries(accountAScope)).toHaveLength(3);

    const duplicateBatchRes = await mergeAdapter.commitBatch({
      accountScopeId: accountAScope,
      batchId,
      entries: [],
      unitProgress: [],
      manualMedia: [],
    });
    expect(duplicateBatchRes.status).toBe('committed');
    if (duplicateBatchRes.status === 'committed') {
      expect(duplicateBatchRes.alreadyApplied).toBe(true);
      expect(duplicateBatchRes.committedEntries).toHaveLength(2);
    }

    await repo.setPrivateNote({
      scopeId: accountAScope,
      mediaId: 'proto-movie-istanbul-100',
      privateNote: 'Account A secret note',
    });
    const pendingForAccountA = await repo.listOutbox(accountAScope, 'pending');
    expect(pendingForAccountA.length).toBeGreaterThan(0);

    const queryClient = createAppQueryClient();
    queryClient.setQueryData(['library', accountAScope], { count: 3 });
    expect(queryClient.getQueryCache().getAll()).toHaveLength(1);

    useAuthStore.getState().setAuthenticated({
      userId: 'acc-a',
      email: 'a@mangux.app',
      rememberMe: true,
    });
    const transition = await performAccountScopeTransition({
      nextScopeId: accountBScope,
      libraryRepository: repo,
      queryClient,
    });
    expect(transition.previousScopeId).toBe(accountAScope);
    expect(transition.previousPendingOutboxCount).toBe(pendingForAccountA.length);
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);

    expect(await repo.listEntries(accountBScope)).toHaveLength(0);
    expect(await repo.listOutbox(accountBScope)).toHaveLength(0);

    const flushedItems: OutboxItem[] = [];
    const accountBFlush = await flushOutbox(repo, accountBScope, {
      async pushAction(item: OutboxItem): Promise<OutboxPushResult> {
        flushedItems.push(item);
        return { status: 'accepted', serverRevision: 1, alreadyApplied: false };
      },
    });
    expect(accountBFlush.processedCount).toBe(0);
    expect(flushedItems).toHaveLength(0);
    expect(await repo.listOutbox(accountAScope, 'pending')).toHaveLength(pendingForAccountA.length);
  });

  test('Scenario 7: Two devices concurrent progress deduplicates same episode, preserves separate episodes, and surfaces/resolves score conflict', async () => {
    const scopeId = createUserScopeId('acc-7');
    const mediaSnapshot: TrackableMediaSnapshot = {
      mediaId: 'proto-series-galata',
      mediaKind: 'series',
      trackingFormat: 'episode',
      title: 'Galata Şifreleri',
      posterUrl: null,
      totalUnits: null,
      releaseStatus: 'ongoing',
      runtimeMinutes: null,
      isManual: false,
    };
    const ep1: MediaUnit = {
      id: 'proto-series-galata-s1e1',
      mediaId: 'proto-series-galata',
      seasonId: 's1',
      unitType: 'episode',
      providerUnitId: 'p1',
      numberLabel: 'S1E1',
      sortKey: 101,
      title: 'Ep 1',
      overview: null,
      runtimeMinutes: 24,
      runtimeIsEstimate: false,
      isSpecial: false,
      isReleased: true,
      releaseDate: '2024-10-04',
    };
    const ep2: MediaUnit = {
      id: 'proto-series-galata-s1e2',
      mediaId: 'proto-series-galata',
      seasonId: 's1',
      unitType: 'episode',
      providerUnitId: 'p2',
      numberLabel: 'S1E2',
      sortKey: 102,
      title: 'Ep 2',
      overview: null,
      runtimeMinutes: 25,
      runtimeIsEstimate: false,
      isSpecial: false,
      isReleased: true,
      releaseDate: '2024-10-11',
    };
    const ep4: MediaUnit = {
      id: 'proto-series-galata-s1e4',
      mediaId: 'proto-series-galata',
      seasonId: 's1',
      unitType: 'episode',
      providerUnitId: 'p4',
      numberLabel: 'S1E4',
      sortKey: 104,
      title: 'Ep 4',
      overview: null,
      runtimeMinutes: 48,
      runtimeIsEstimate: false,
      isSpecial: false,
      isReleased: true,
      releaseDate: '2024-10-25',
    };
    const allUnits = [ep1, ep2, ep4];

    const deviceARepo = new SqliteLibraryRepository(new MemorySqliteDriver(), {
      now: () => '2026-11-26T13:00:00.000Z',
    });
    const deviceBRepo = new SqliteLibraryRepository(new MemorySqliteDriver(), {
      now: () => '2026-11-26T13:00:05.000Z',
    });
    await deviceARepo.initialize();
    await deviceBRepo.initialize();

    const baseAdded = await deviceARepo.addOrGetEntry({
      scopeId,
      media: mediaSnapshot,
      units: allUnits,
    });
    await deviceARepo.markOutboxSynced(scopeId, baseAdded.event?.actionId ?? '', 1);
    const syncedBase = await deviceARepo.getEntry(scopeId, mediaSnapshot.mediaId);
    expect(syncedBase).not.toBeNull();
    if (syncedBase !== null) {
      await deviceBRepo.applyRemoteSnapshot(scopeId, [syncedBase], []);
    }

    await deviceARepo.completeUnit({
      scopeId,
      mediaId: mediaSnapshot.mediaId,
      unit: ep1,
      allUnits,
    });
    await deviceARepo.completeUnit({
      scopeId,
      mediaId: mediaSnapshot.mediaId,
      unit: ep2,
      allUnits,
    });
    await deviceARepo.setScore({
      scopeId,
      mediaId: mediaSnapshot.mediaId,
      uiScore: 8.0,
    });

    await deviceBRepo.completeUnit({
      scopeId,
      mediaId: mediaSnapshot.mediaId,
      unit: ep1,
      allUnits,
    });
    await deviceBRepo.completeUnit({
      scopeId,
      mediaId: mediaSnapshot.mediaId,
      unit: ep4,
      allUnits,
    });
    await deviceBRepo.setScore({
      scopeId,
      mediaId: mediaSnapshot.mediaId,
      uiScore: 9.0,
    });

    const deviceAEntry = await deviceARepo.getEntry(scopeId, mediaSnapshot.mediaId);
    const deviceAUnits = await deviceARepo.listUnitProgress(scopeId, mediaSnapshot.mediaId);
    expect(deviceAEntry).not.toBeNull();
    const authoritativeServerEntry: UserMediaEntry = {
      ...(deviceAEntry ?? baseAdded.entry),
      revision: 4,
      syncState: 'synced',
    };
    const authoritativeServerUnits: readonly UnitProgressRecord[] = deviceAUnits;

    const deviceBEntryBeforeSync = await deviceBRepo.getEntry(scopeId, mediaSnapshot.mediaId);
    const deviceBUnitsBeforeSync = await deviceBRepo.listUnitProgress(scopeId, mediaSnapshot.mediaId);
    expect(deviceBEntryBeforeSync).not.toBeNull();

    if (deviceBEntryBeforeSync !== null) {
      const preCheck = detectEntryConflicts(
        deviceBEntryBeforeSync,
        authoritativeServerEntry,
        deviceBUnitsBeforeSync,
        authoritativeServerUnits,
      );
      expect(preCheck.hasConflicts).toBe(true);
      expect(preCheck.conflicts).toHaveLength(1);
      expect(preCheck.conflicts[0]?.field).toBe('score');
      expect(preCheck.conflicts[0]?.localValue).toBe(90);
      expect(preCheck.conflicts[0]?.serverValue).toBe(80);
      expect(preCheck.mergedUnits.map((u) => u.unitId)).toEqual([
        'proto-series-galata-s1e1',
        'proto-series-galata-s1e2',
        'proto-series-galata-s1e4',
      ]);
    }

    const conflictAdapter: OutboxSyncAdapter = {
      async pushAction(): Promise<OutboxPushResult> {
        return {
          status: 'conflict',
          serverRevision: authoritativeServerEntry.revision,
          serverEntry: authoritativeServerEntry,
          serverUnits: authoritativeServerUnits,
        };
      },
    };

    const flushResult = await flushOutbox(deviceBRepo, scopeId, conflictAdapter);
    expect(flushResult.conflictCount).toBe(1);

    const storedConflict = await deviceBRepo.getEntryConflict(scopeId, mediaSnapshot.mediaId);
    expect(storedConflict).not.toBeNull();
    expect(storedConflict?.conflicts).toEqual([
      {
        field: 'score',
        localValue: 90,
        serverValue: 80,
        serverRevision: 4,
      },
    ]);

    const resolved = await deviceBRepo.resolveEntryConflict(
      scopeId,
      mediaSnapshot.mediaId,
      'keepServer',
    );
    expect(resolved.score).toBe(80);
    expect(resolved.syncState).toBe('synced');
    expect(await deviceBRepo.getEntryConflict(scopeId, mediaSnapshot.mediaId)).toBeNull();

    const finalUnits = await deviceBRepo.listUnitProgress(scopeId, mediaSnapshot.mediaId);
    const finalStats = calculateUserStats([resolved], finalUnits);
    expect(finalStats.completedEpisodes).toBe(3);
    expect(finalStats.totalWatchMinutes).toBe(24 + 25 + 48);
  });

  test('Scenario 8: Public profile external JSON/HTML access enforces no-store/noindex and permitted fields, while rename and privatize return anonymous 404', async () => {
    const profileRepo = new InMemoryProfileRepository();
    const userId = 'user-public-8';
    const candidates: readonly ShowcaseCandidate[] = [
      {
        mediaId: 'proto-movie-istanbul-100',
        title: 'İstanbul Işıkları',
        kind: 'movie',
        posterUrl: 'https://cdn.mangux.app/posters/istanbul.jpg',
        isManual: false,
        isTombstoned: false,
        allowPublicProfile: true,
        provider: 'prototype',
      },
      {
        mediaId: 'manual-secret-item',
        title: 'Private Manual Draft',
        kind: 'manhwa',
        posterUrl: null,
        isManual: true,
        isTombstoned: false,
        allowPublicProfile: false,
        provider: 'manual',
      },
      {
        mediaId: 'tombstoned-item',
        title: 'Removed Show',
        kind: 'series',
        posterUrl: 'https://cdn.mangux.app/posters/removed.jpg',
        isManual: false,
        isTombstoned: true,
        allowPublicProfile: true,
        provider: 'prototype',
      },
    ];

    const stats = calculateUserStats(
      [
        {
          id: 'um-1',
          scopeId: createUserScopeId(userId),
          mediaId: 'proto-movie-istanbul-100',
          mediaKind: 'movie',
          trackingFormat: 'movie',
          status: 'completed',
          score: 85,
          isFavorite: true,
          privateNote: 'SUPER_PRIVATE_DIARY_NOTE',
          showInShowcase: true,
          activeRunId: 'run-1',
          runCount: 1,
          chapterProgress: { mode: 'units', completedUnitIds: [], volumeCount: 0 },
          revision: 2,
          updatedAt: '2026-11-26T14:00:00.000Z',
          syncState: 'synced',
          isManual: false,
          snapshotTitle: 'İstanbul Işıkları',
          snapshotPosterUrl: 'https://cdn.mangux.app/posters/istanbul.jpg',
          snapshotTotalUnits: 1,
          snapshotReleaseStatus: 'completed',
          snapshotRuntimeMinutes: 100,
        },
      ],
      [
        {
          id: 'up-1',
          scopeId: createUserScopeId(userId),
          mediaId: 'proto-movie-istanbul-100',
          unitId: 'movie',
          runId: 'run-1',
          unitType: 'movie',
          runtimeMinutes: 100,
          runtimeIsEstimate: false,
          completedAt: '2026-11-26T14:00:00.000Z',
          undoneAt: null,
          actionId: 'act-1',
        },
      ],
    );

    const publishRes = await profileRepo.updateProfile(
      userId,
      {
        displayName: 'Syrox',
        handle: 'syrox_dev',
        bio: 'Film and anime tracker',
        visibility: 'public',
        showStats: true,
        showShowcase: true,
        showcaseMediaIds: ['proto-movie-istanbul-100'],
      },
      {
        isOnline: true,
        publicAvatarUrl: 'https://cdn.mangux.app/avatars/syrox.png',
        showcaseCandidates: candidates,
        stats,
        attributions: ['Mangux Prototype Catalog'],
        updatedAt: '2026-11-26T14:00:00.000Z',
      },
    );
    expect(publishRes.ok).toBe(true);

    const lookup: PublicProfileLookupPort = {
      async findByHandle(normalizedHandle: string): Promise<unknown | null> {
        const result = await profileRepo.getPublicProfileByHandle(normalizedHandle);
        if (result.status !== 'available') {
          return null;
        }
        return {
          ...result.profile,
          visibility: 'public',
          isDeleted: false,
          email: 'secret@mangux.app',
          userId: 'internal-uid-999',
          privateNote: 'SUPER_PRIVATE_DIARY_NOTE',
          pendingActions: [{ actionId: 'pending-secret' }],
          rawEvents: [{ eventType: 'set_note' }],
          privateAvatarPath: 'private/user-public-8/avatar.png',
          showcaseItems: [
            ...result.profile.showcaseItems,
            {
              mediaId: 'manual-secret-item',
              title: 'Private Manual Draft',
              kind: 'manhwa',
              posterUrl: null,
              position: 1,
              isManual: true,
            },
            {
              mediaId: 'tombstoned-item',
              title: 'Removed Show',
              kind: 'series',
              posterUrl: 'https://cdn.mangux.app/posters/removed.jpg',
              position: 2,
              isTombstoned: true,
            },
          ],
        };
      },
    };

    const jsonRes = await handlePublicProfileRequest(
      new Request('https://mangux.app/v1/public-profile/syrox_dev'),
      { lookup },
    );
    expect(jsonRes.status).toBe(200);
    expect(jsonRes.headers.get('Cache-Control')).toBe('no-store');
    expect(jsonRes.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
    const jsonRaw = await jsonRes.text();
    expect(jsonRaw).not.toContain('secret@mangux.app');
    expect(jsonRaw).not.toContain('internal-uid-999');
    expect(jsonRaw).not.toContain('SUPER_PRIVATE_DIARY_NOTE');
    expect(jsonRaw).not.toContain('pending-secret');
    expect(jsonRaw).not.toContain('Private Manual Draft');
    expect(jsonRaw).not.toContain('Removed Show');
    expect(jsonRaw).not.toContain('private/user-public-8');

    const parsedProfile = publicProfileJsonSchema.parse(JSON.parse(jsonRaw));
    expect(parsedProfile.handle).toBe('syrox_dev');
    expect(parsedProfile.showcaseItems).toHaveLength(1);
    expect(parsedProfile.showcaseItems[0]?.mediaId).toBe('proto-movie-istanbul-100');
    expect(parsedProfile.stats?.totalWatchMinutes).toBe(100);

    const htmlRes = await handlePublicProfileRequest(
      new Request('https://mangux.app/u/syrox_dev?lang=tr', {
        headers: { Accept: 'text/html' },
      }),
      { lookup },
    );
    expect(htmlRes.status).toBe(200);
    expect(htmlRes.headers.get('Cache-Control')).toBe('no-store');
    expect(htmlRes.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
    const htmlBody = await htmlRes.text();
    expect(htmlBody).toContain('noindex');
    expect(htmlBody).toContain('Syrox');
    expect(htmlBody).not.toContain('SUPER_PRIVATE_DIARY_NOTE');
    expect(htmlBody).not.toContain('Private Manual Draft');

    const renameRes = await profileRepo.updateProfile(
      userId,
      {
        displayName: 'Syrox',
        handle: 'syrox_next',
        bio: 'Film and anime tracker',
        visibility: 'public',
        showStats: true,
        showShowcase: true,
        showcaseMediaIds: ['proto-movie-istanbul-100'],
      },
      {
        isOnline: true,
        publicAvatarUrl: 'https://cdn.mangux.app/avatars/syrox.png',
        showcaseCandidates: candidates,
        stats,
        attributions: ['Mangux Prototype Catalog'],
      },
    );
    expect(renameRes.ok).toBe(true);
    expect(await profileRepo.isHandleRetired('syrox_dev')).toBe(true);

    const hijackAttempt = await profileRepo.updateProfile(
      'other-user-99',
      {
        displayName: 'Impostor',
        handle: 'syrox_dev',
        bio: null,
        visibility: 'public',
        showStats: false,
        showShowcase: false,
        showcaseMediaIds: [],
      },
      {
        isOnline: true,
        showcaseCandidates: [],
        stats,
        attributions: [],
      },
    );
    expect(hijackAttempt.ok).toBe(false);

    const oldHandleJson = await handlePublicProfileRequest(
      new Request('https://mangux.app/v1/public-profile/syrox_dev'),
      { lookup },
    );
    const nonexistentJson = await handlePublicProfileRequest(
      new Request('https://mangux.app/v1/public-profile/never_existed_999'),
      { lookup },
    );
    expect(oldHandleJson.status).toBe(404);
    expect(nonexistentJson.status).toBe(404);
    expect(await oldHandleJson.text()).toBe(await nonexistentJson.text());

    const privatizeRes = await profileRepo.updateProfile(
      userId,
      {
        displayName: 'Syrox',
        handle: 'syrox_next',
        bio: 'Film and anime tracker',
        visibility: 'private',
        showStats: true,
        showShowcase: true,
        showcaseMediaIds: ['proto-movie-istanbul-100'],
      },
      {
        isOnline: true,
        showcaseCandidates: candidates,
        stats,
        attributions: ['Mangux Prototype Catalog'],
      },
    );
    expect(privatizeRes.ok).toBe(true);
    if (privatizeRes.ok) {
      expect(privatizeRes.profile.publicAvatarUrl).toBeNull();
    }

    const privateHtml = await handlePublicProfileRequest(
      new Request('https://mangux.app/u/syrox_next?lang=en', {
        headers: { Accept: 'text/html' },
      }),
      { lookup },
    );
    const nonexistentHtml = await handlePublicProfileRequest(
      new Request('https://mangux.app/u/never_existed_999?lang=en', {
        headers: { Accept: 'text/html' },
      }),
      { lookup },
    );
    expect(privateHtml.status).toBe(404);
    expect(nonexistentHtml.status).toBe(404);
    expect(await privateHtml.text()).toBe(await nonexistentHtml.text());
  });

  test('Scenario 9: Provider 429, partial home shelves, and policy_purge takedown tombstone preserve user tracking progress', async () => {
    const partialHomeRepo = new PrototypeCatalogRepository({
      failShelfIds: ['category-anime'],
    });
    const homeResponse = await partialHomeRepo.getHomeShelves({
      contentLanguage: 'tr',
      region: 'TR',
    });
    expect(homeResponse.partial).toBe(true);
    expect(homeResponse.failedShelfIds).toEqual(['category-anime']);
    expect(homeResponse.shelves.length).toBeGreaterThan(0);
    expect(homeResponse.shelves.some((shelf) => shelf.id === 'trending')).toBe(true);
    expect(homeResponse.shelves.some((shelf) => shelf.id === 'category-movie')).toBe(true);
    expect(homeResponse.shelves.some((shelf) => shelf.id === 'category-anime')).toBe(false);

    const enabledTmdbPolicy: ProviderPolicy = {
      ...DEFAULT_PROVIDER_POLICIES.tmdb,
      killSwitch: false,
      defaultMode: 'index',
      noStore: false,
      maxTtlSeconds: 3600,
      fieldCapabilities: {
        core: 'index',
        titles: 'index',
        overview: 'index',
        artwork: 'index',
        ratings: 'index',
        units: 'index',
        external_ids: 'index',
      },
    };
    const rateLimitedProvider: ProviderPort = {
      providerId: 'tmdb',
      getPolicy: () => enabledTmdbPolicy,
      async search() {
        return {
          ok: false,
          error: { kind: 'rateLimited', provider: 'tmdb', retryAfterSeconds: 30, retryable: true },
        };
      },
      async getDetails() {
        return {
          ok: false,
          error: { kind: 'rateLimited', provider: 'tmdb', retryAfterSeconds: 30, retryable: true },
        };
      },
      async getDiscoverPage() {
        return {
          ok: false,
          error: { kind: 'rateLimited', provider: 'tmdb', retryAfterSeconds: 30, retryable: true },
        };
      },
      async getChanges() {
        return {
          ok: false,
          error: { kind: 'rateLimited', provider: 'tmdb', retryAfterSeconds: 30, retryable: true },
        };
      },
    };
    const localItems = [
      createCanonicalMovieItem('m-1', '101', 'İstanbul Işıkları'),
      createCanonicalMovieItem('m-2', '102', 'İstanbul Gecesi'),
    ];
    const indexRepo: CatalogIndexRepository = {
      async getHomeShelves() {
        return { featured: localItems, shelves: [], snapshotVersion: 'snap-1', partial: false };
      },
      async discover() {
        return { items: localItems, totalCount: localItems.length, snapshotVersion: 'snap-1' };
      },
      async search() {
        return { items: localItems, totalCount: localItems.length, snapshotVersion: 'snap-1' };
      },
      async getMediaById() {
        return null;
      },
    };

    const searchApiRes = await handleCatalogRequest(
      new Request('https://api.mangux.app/v1/search?q=istanbul&kind=movie&locale=tr&region=TR'),
      {
        indexRepository: indexRepo,
        liveProviders: [rateLimitedProvider],
        policies: { tmdb: enabledTmdbPolicy },
        fallbackMinResults: 5,
      },
    );
    expect(searchApiRes.status).toBe(200);
    const searchPayload = catalogSearchJsonSchema.parse(await searchApiRes.json());
    expect(searchPayload.partial).toBe(true);
    expect(searchPayload.items.map((item) => item.id)).toEqual(['m-1', 'm-2']);

    const libraryDriver = new MemorySqliteDriver();
    const libraryRepo = new SqliteLibraryRepository(libraryDriver);
    await libraryRepo.initialize();
    await libraryRepo.addOrGetEntry({
      scopeId: GUEST_SCOPE_ID,
      media: {
        mediaId: 'proto-movie-istanbul-100',
        mediaKind: 'movie',
        trackingFormat: 'movie',
        title: 'İstanbul Işıkları',
        posterUrl: 'https://prototype.mangux.invalid/posters/proto-movie-istanbul-100.jpg',
        totalUnits: 1,
        releaseStatus: 'completed',
        runtimeMinutes: 100,
        isManual: false,
      },
    });
    await libraryRepo.completeMovie({
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'proto-movie-istanbul-100',
      runtimeMinutes: 100,
    });
    await libraryRepo.setScore({
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'proto-movie-istanbul-100',
      uiScore: 9.0,
    });
    await libraryRepo.setPrivateNote({
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'proto-movie-istanbul-100',
      privateNote: 'Keep my tracking memory',
    });

    const workerStore: CatalogWorkerStore = {
      async getCheckpoint() {
        return null;
      },
      async getExistingContentHashes() {
        return {};
      },
      async commitDiscoverBatchWithCheckpoint() {
        return { upsertedCount: 0 };
      },
      async commitDetailBatchWithCheckpoint() {
        return { upsertedCount: 0 };
      },
      async enqueueDeadLetter() {},
      async purgeProviderContent(provider, minPolicyVersion) {
        return {
          provider,
          minPolicyVersion,
          tombstonedMediaCount: 1,
          removedShelfCount: 2,
          removedSearchCount: 1,
          removedHighlightCount: 1,
        };
      },
    };

    const purgeResult = await runCatalogWorkerJob(
      {
        jobKey: 'purge-tmdb-v2',
        operation: 'policy_purge',
        provider: 'tmdb',
        minPolicyVersion: 2,
      },
      { providers: {}, store: workerStore },
    );
    expect(purgeResult.status).toBe('purged');
    if (purgeResult.status === 'purged') {
      expect(purgeResult.summary.tombstonedMediaCount).toBe(1);
      expect(purgeResult.summary.removedHighlightCount).toBe(1);
    }

    const takedownCatalogRepo = new PrototypeCatalogRepository({
      tombstonedMediaIds: ['proto-movie-istanbul-100'],
      expiredMediaIds: ['proto-movie-etoile'],
    });
    const detailAfterTakedown = await takedownCatalogRepo.getMediaDetails({
      mediaId: 'proto-movie-istanbul-100',
      contentLanguage: 'tr',
      region: 'TR',
    });
    expect(detailAfterTakedown.item.isTombstoned).toBe(true);
    expect(detailAfterTakedown.item.posterUrl).toBeNull();
    expect(detailAfterTakedown.item.backdropUrl).toBeNull();
    expect(detailAfterTakedown.item.overview).toEqual({});
    expect(detailAfterTakedown.item.sourceRating).toBeNull();

    const searchAfterExpiry = await takedownCatalogRepo.search({
      query: 'etoile',
      category: 'all',
      cursor: null,
      contentLanguage: 'tr',
      region: 'TR',
    });
    expect(searchAfterExpiry.items.some((item) => item.id === 'proto-movie-etoile')).toBe(false);

    const sanitizedPublic = sanitizeEdgePublicProfile({
      handle: 'demo_user',
      displayName: 'Demo',
      visibility: 'public',
      showStats: false,
      showShowcase: true,
      showcaseItems: [
        {
          mediaId: 'proto-movie-istanbul-100',
          title: 'İstanbul Işıkları',
          kind: 'movie',
          posterUrl: null,
          position: 0,
          isTombstoned: true,
        },
      ],
      updatedAt: '2026-11-26T15:00:00.000Z',
    });
    expect(sanitizedPublic?.showcaseItems).toHaveLength(0);

    const preservedEntry = await libraryRepo.getEntry(GUEST_SCOPE_ID, 'proto-movie-istanbul-100');
    const preservedUnits = await libraryRepo.listUnitProgress(
      GUEST_SCOPE_ID,
      'proto-movie-istanbul-100',
    );
    expect(preservedEntry).not.toBeNull();
    expect(preservedEntry?.status).toBe('completed');
    expect(preservedEntry?.score).toBe(90);
    expect(preservedEntry?.privateNote).toBe('Keep my tracking memory');
    expect(preservedUnits).toHaveLength(1);
    expect(preservedUnits[0]?.runtimeMinutes).toBe(100);
  });

  test('Scenario 10: Data export returns only owning account permitted fields, and account deletion closes public profile and clears sensitive scope', async () => {
    const ownerUserId = 'acc-10-owner';
    const otherUserId = 'acc-10-other';
    const ownerScopeId = createUserScopeId(ownerUserId);
    const otherScopeId = createUserScopeId(otherUserId);

    const driver = new MemorySqliteDriver();
    const libraryRepo = new SqliteLibraryRepository(driver, {
      now: () => '2026-11-26T16:00:00.000Z',
    });
    await libraryRepo.initialize();

    await libraryRepo.addOrGetEntry({
      scopeId: ownerScopeId,
      media: {
        mediaId: 'proto-movie-istanbul-100',
        mediaKind: 'movie',
        trackingFormat: 'movie',
        title: 'İstanbul Işıkları',
        posterUrl: null,
        totalUnits: 1,
        releaseStatus: 'completed',
        runtimeMinutes: 100,
        isManual: false,
      },
    });
    await libraryRepo.completeMovie({
      scopeId: ownerScopeId,
      mediaId: 'proto-movie-istanbul-100',
      runtimeMinutes: 100,
    });
    await libraryRepo.setScore({
      scopeId: ownerScopeId,
      mediaId: 'proto-movie-istanbul-100',
      uiScore: 9.5,
    });
    await libraryRepo.setPrivateNote({
      scopeId: ownerScopeId,
      mediaId: 'proto-movie-istanbul-100',
      privateNote: 'Owner personal note',
    });
    await libraryRepo.createManualMedia({
      scopeId: ownerScopeId,
      mediaId: 'owner-manual-1',
      input: { kind: 'manga', title: 'Owner Custom Manga' },
    });

    await libraryRepo.addOrGetEntry({
      scopeId: otherScopeId,
      media: {
        mediaId: 'proto-series-iron-fjord',
        mediaKind: 'series',
        trackingFormat: 'episode',
        title: 'Demir Fiyort',
        posterUrl: null,
        totalUnits: 6,
        releaseStatus: 'completed',
        runtimeMinutes: null,
        isManual: false,
      },
    });
    await libraryRepo.setPrivateNote({
      scopeId: otherScopeId,
      mediaId: 'proto-series-iron-fjord',
      privateNote: 'OTHER_ACCOUNT_PRIVATE_SECRET',
    });

    const exported = await buildAccountDataExport({
      scopeId: ownerScopeId,
      libraryRepository: libraryRepo,
    });
    expect(exported.scopeId).toBe(ownerScopeId);
    expect(exported.entries).toHaveLength(2);
    expect(exported.unitProgress).toHaveLength(1);
    expect(exported.manualMedia).toHaveLength(1);
    const exportedJson = JSON.stringify(exported);
    expect(exportedJson).toContain('Owner personal note');
    expect(exportedJson).toContain('Owner Custom Manga');
    expect(exportedJson).not.toContain('OTHER_ACCOUNT_PRIVATE_SECRET');
    expect(exportedJson).not.toContain('proto-series-iron-fjord');
    expect(exportedJson).not.toContain('sync_outbox');
    expect(exportedJson).not.toContain('payloadHash');

    const profileRepo = new InMemoryProfileRepository();
    const ownerStats = calculateUserStats(
      await libraryRepo.listEntries(ownerScopeId),
      await libraryRepo.listUnitProgress(ownerScopeId),
    );
    const publishRes = await profileRepo.updateProfile(
      ownerUserId,
      {
        displayName: 'Cleanup User',
        handle: 'cleanup_user',
        bio: 'Soon to be deleted',
        visibility: 'public',
        showStats: true,
        showShowcase: false,
        showcaseMediaIds: [],
      },
      {
        isOnline: true,
        publicAvatarUrl: 'https://cdn.mangux.app/avatars/cleanup.png',
        showcaseCandidates: [],
        stats: ownerStats,
        attributions: [],
      },
    );
    expect(publishRes.ok).toBe(true);

    const profileLookup: PublicProfileLookupPort = {
      async findByHandle(normalizedHandle: string): Promise<unknown | null> {
        const res = await profileRepo.getPublicProfileByHandle(normalizedHandle);
        return res.status === 'available' ? res.profile : null;
      },
    };
    const beforeDeletePublicRes = await handlePublicProfileRequest(
      new Request('https://mangux.app/v1/public-profile/cleanup_user'),
      { lookup: profileLookup },
    );
    expect(beforeDeletePublicRes.status).toBe(200);

    const secureStore = createMemorySecureStoreDriver();
    const authStorage = new RememberMeStorageAdapter({
      driver: secureStore.driver,
      initialRememberMe: true,
    });
    const authRepo = new LocalPrototypeAuthRepository({
      storage: authStorage,
      accounts: [
        {
          userId: ownerUserId,
          email: 'cleanup@mangux.app',
          password: 'password123',
          verified: true,
        },
      ],
    });
    const queryClient = createAppQueryClient();
    await executeSignIn({
      email: 'cleanup@mangux.app',
      password: 'password123',
      rememberMe: true,
      authRepository: authRepo,
      libraryRepository: libraryRepo,
      queryClient,
    });
    queryClient.setQueryData(['profile', ownerUserId], { handle: 'cleanup_user' });
    expect(secureStore.disk.size).toBeGreaterThan(0);

    const unconfirmedDelete = await executeAccountDeletion({
      confirmation: { confirmed: false, confirmationText: ACCOUNT_DELETION_CONFIRMATION_WORD },
      userId: ownerUserId,
      activeScopeId: ownerScopeId,
      authRepository: authRepo,
      libraryRepository: libraryRepo,
      profileRepository: profileRepo,
      queryClient,
    });
    expect(unconfirmedDelete.ok).toBe(false);
    expect(await libraryRepo.listEntries(ownerScopeId)).toHaveLength(2);

    const confirmedDelete = await executeAccountDeletion({
      confirmation: { confirmed: true, confirmationText: ACCOUNT_DELETION_CONFIRMATION_WORD },
      userId: ownerUserId,
      activeScopeId: ownerScopeId,
      authRepository: authRepo,
      libraryRepository: libraryRepo,
      profileRepository: profileRepo,
      queryClient,
    });
    expect(confirmedDelete.ok).toBe(true);
    if (confirmedDelete.ok) {
      expect(confirmedDelete.purgedScopeId).toBe(ownerScopeId);
      expect(confirmedDelete.publicProfileClosed).toBe(true);
    }

    const afterDeletePublicRes = await handlePublicProfileRequest(
      new Request('https://mangux.app/v1/public-profile/cleanup_user'),
      { lookup: profileLookup },
    );
    const nonexistentPublicRes = await handlePublicProfileRequest(
      new Request('https://mangux.app/v1/public-profile/never_existed_10'),
      { lookup: profileLookup },
    );
    expect(afterDeletePublicRes.status).toBe(404);
    expect(await afterDeletePublicRes.text()).toBe(await nonexistentPublicRes.text());
    expect(await profileRepo.isHandleRetired('cleanup_user')).toBe(true);

    expect(await libraryRepo.listEntries(ownerScopeId)).toHaveLength(0);
    expect(await libraryRepo.listUnitProgress(ownerScopeId)).toHaveLength(0);
    expect(await libraryRepo.listManualMedia(ownerScopeId)).toHaveLength(0);
    expect(await libraryRepo.listTrackingEvents(ownerScopeId)).toHaveLength(0);
    expect(await libraryRepo.listOutbox(ownerScopeId)).toHaveLength(0);

    expect(await libraryRepo.listEntries(otherScopeId)).toHaveLength(1);
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    expect(await authRepo.getCurrentSession()).toBeNull();
    expect(secureStore.disk.size).toBe(0);
    expect(useAuthStore.getState().status).toBe('guest');
  });
});
