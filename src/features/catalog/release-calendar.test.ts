import type {
  CatalogMediaDetail,
  MediaUnit,
  UserMediaEntry,
} from '@/types';
import {
  NoopReleaseNotificationScheduler,
  buildReleaseCalendar,
  buildScheduledReminderRequests,
  createExpoReleaseNotificationScheduler,
  filterReleaseCalendarItems,
  parseVerifiedCalendarDate,
  selectActiveCalendarMediaIds,
  type ExpoNotificationsRuntime,
} from './release-calendar';

function makeEntry(overrides: Partial<UserMediaEntry> & { readonly mediaId: string }): UserMediaEntry {
  return {
    id: `entry-${overrides.mediaId}`,
    scopeId: 'guest',
    mediaKind: 'series',
    trackingFormat: 'episode',
    status: 'inProgress',
    score: null,
    isFavorite: false,
    privateNote: null,
    showInShowcase: false,
    activeRunId: 'run-1',
    runCount: 1,
    chapterProgress: { mode: 'units', completedUnitIds: [], volumeCount: 0 },
    episodeProgress: null,
    revision: 1,
    updatedAt: '2026-11-28T10:00:00Z',
    lastProgressAt: null,
    syncState: 'local',
    isManual: false,
    snapshotTitle: `Title ${overrides.mediaId}`,
    snapshotPosterUrl: null,
    snapshotTotalUnits: null,
    snapshotReleaseStatus: 'ongoing',
    snapshotRuntimeMinutes: null,
    ...overrides,
  };
}

function makeUnit(
  overrides: Partial<MediaUnit> & {
    readonly id: string;
    readonly mediaId: string;
    readonly numberLabel: string;
  },
): MediaUnit {
  return {
    seasonId: 'season-1',
    unitType: 'episode',
    providerUnitId: null,
    sortKey: 1,
    title: null,
    overview: null,
    runtimeMinutes: 24,
    runtimeIsEstimate: false,
    isSpecial: false,
    isReleased: true,
    releaseDate: null,
    ...overrides,
  };
}

function makeDetail(
  overrides: Partial<CatalogMediaDetail> & { readonly id: string; readonly title: string },
): CatalogMediaDetail {
  const { id, title, ...rest } = overrides;
  return {
    id,
    kind: 'series',
    trackingFormat: 'episode',
    titles: { en: title, original: title },
    aliases: [],
    overview: {},
    posterUrl: null,
    backdropUrl: null,
    releaseYear: 2026,
    releaseStatus: 'ongoing',
    genres: [],
    originCountry: null,
    originalLanguage: null,
    totalUnits: null,
    totalVolumes: null,
    runtimeMinutes: null,
    averageUnitRuntimeMinutes: 24,
    sourceRating: null,
    externalIds: [],
    provider: 'tmdb',
    isPrototype: false,
    isManual: false,
    isTombstoned: false,
    policyVersion: 1,
    expiresAt: null,
    attribution: null,
    seasons: [{ id: 'season-1', mediaId: id, seasonNumber: 1, title: null, isSpecial: false, unitCount: null }],
    units: [],
    ...rest,
  };
}

describe('parseVerifiedCalendarDate', () => {
  test('accepts valid YYYY-MM-DD and ISO datetime strings and rejects invalid dates', () => {
    expect(parseVerifiedCalendarDate('2026-11-28')).toBe('2026-11-28');
    expect(parseVerifiedCalendarDate('2026-11-28T15:30:00Z')).toBe('2026-11-28');
    expect(parseVerifiedCalendarDate('2024-02-29')).toBe('2024-02-29');

    expect(parseVerifiedCalendarDate(null)).toBeNull();
    expect(parseVerifiedCalendarDate(undefined)).toBeNull();
    expect(parseVerifiedCalendarDate('')).toBeNull();
    expect(parseVerifiedCalendarDate('TBD')).toBeNull();
    expect(parseVerifiedCalendarDate('2026-11')).toBeNull();
    expect(parseVerifiedCalendarDate('2025-02-29')).toBeNull();
    expect(parseVerifiedCalendarDate('2026-02-30')).toBeNull();
    expect(parseVerifiedCalendarDate('2026-13-01')).toBeNull();
  });
});

describe('buildReleaseCalendar', () => {
  test('includes only units with valid non-null releaseDate and counts unverified entries accurately', () => {
    const entries: readonly UserMediaEntry[] = [
      makeEntry({ mediaId: 'series-verified', status: 'inProgress' }),
      makeEntry({ mediaId: 'series-null-dates', status: 'planned' }),
      makeEntry({ mediaId: 'series-invalid-dates', status: 'paused' }),
      makeEntry({ mediaId: 'series-missing-detail', status: 'planned' }),
      makeEntry({ mediaId: 'series-tombstoned', status: 'inProgress' }),
      makeEntry({ mediaId: 'series-dropped', status: 'dropped' }),
    ];

    const detailsByMediaId: Readonly<Record<string, CatalogMediaDetail>> = {
      'series-verified': makeDetail({
        id: 'series-verified',
        title: 'Galata Watch',
        units: [
          makeUnit({
            id: 'ep-4',
            mediaId: 'series-verified',
            numberLabel: '4',
            sortKey: 4,
            releaseDate: '2026-11-28',
          }),
          makeUnit({
            id: 'ep-5',
            mediaId: 'series-verified',
            numberLabel: '5',
            sortKey: 5,
            releaseDate: null,
          }),
          makeUnit({
            id: 'ep-6',
            mediaId: 'series-verified',
            numberLabel: '6',
            sortKey: 6,
            releaseDate: '2026-02-31',
          }),
        ],
      }),
      'series-null-dates': makeDetail({
        id: 'series-null-dates',
        title: 'Null Dates Show',
        units: [
          makeUnit({
            id: 'ep-1',
            mediaId: 'series-null-dates',
            numberLabel: '1',
            releaseDate: null,
          }),
        ],
      }),
      'series-invalid-dates': makeDetail({
        id: 'series-invalid-dates',
        title: 'Invalid Date Show',
        units: [
          makeUnit({
            id: 'ep-1',
            mediaId: 'series-invalid-dates',
            numberLabel: '1',
            releaseDate: 'TBA',
          }),
        ],
      }),
      'series-tombstoned': makeDetail({
        id: 'series-tombstoned',
        title: 'Tombstoned Show',
        isTombstoned: true,
        units: [
          makeUnit({
            id: 'ep-1',
            mediaId: 'series-tombstoned',
            numberLabel: '1',
            releaseDate: '2026-11-29',
          }),
        ],
      }),
      'series-dropped': makeDetail({
        id: 'series-dropped',
        title: 'Dropped Show',
        units: [
          makeUnit({
            id: 'ep-1',
            mediaId: 'series-dropped',
            numberLabel: '1',
            releaseDate: '2026-11-29',
          }),
        ],
      }),
    };

    const result = buildReleaseCalendar({
      entries,
      detailsByMediaId,
      referenceIso: '2026-11-28',
      windowDays: 14,
      recentDays: 7,
    });

    expect(result.eligibleEntryCount).toBe(5);
    expect(result.unverifiedEntryCount).toBe(4);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.unitId).toBe('ep-4');
    expect(result.items[0]?.unitLabel).toBe('S1E4');
    expect(result.items[0]?.releaseDate).toBe('2026-11-28');
  });

  test('groups into today, upcoming, and recent and supports reminder filtering', () => {
    const entries: readonly UserMediaEntry[] = [
      makeEntry({ mediaId: 'anime-1', mediaKind: 'anime', status: 'inProgress' }),
      makeEntry({
        mediaId: 'manga-1',
        mediaKind: 'manga',
        trackingFormat: 'chapter',
        status: 'planned',
      }),
    ];

    const detailsByMediaId: Readonly<Record<string, CatalogMediaDetail>> = {
      'anime-1': makeDetail({
        id: 'anime-1',
        kind: 'anime',
        title: 'Starlight Runner',
        provider: 'anilist',
        units: [
          makeUnit({
            id: 'a-old',
            mediaId: 'anime-1',
            numberLabel: '9',
            sortKey: 9,
            releaseDate: '2026-11-10',
          }),
          makeUnit({
            id: 'a-recent',
            mediaId: 'anime-1',
            numberLabel: '10',
            sortKey: 10,
            releaseDate: '2026-11-25',
          }),
          makeUnit({
            id: 'a-today',
            mediaId: 'anime-1',
            numberLabel: '11',
            sortKey: 11,
            releaseDate: '2026-11-28',
          }),
          makeUnit({
            id: 'a-upcoming',
            mediaId: 'anime-1',
            numberLabel: '12',
            sortKey: 12,
            releaseDate: '2026-12-05',
          }),
          makeUnit({
            id: 'a-too-far',
            mediaId: 'anime-1',
            numberLabel: '13',
            sortKey: 13,
            releaseDate: '2027-02-01',
          }),
        ],
      }),
      'manga-1': makeDetail({
        id: 'manga-1',
        kind: 'manga',
        trackingFormat: 'chapter',
        title: 'Ink Blade',
        provider: 'mangaupdates',
        seasons: [],
        units: [
          makeUnit({
            id: 'm-upcoming',
            mediaId: 'manga-1',
            seasonId: null,
            unitType: 'chapter',
            numberLabel: '120',
            sortKey: 120,
            releaseDate: '2026-11-30T00:00:00Z',
          }),
        ],
      }),
    };

    const calendar = buildReleaseCalendar({
      entries,
      detailsByMediaId,
      remindersByMediaId: { 'manga-1': true },
      referenceIso: '2026-11-28',
      windowDays: 14,
      recentDays: 7,
    });

    expect(calendar.groups.today.map((item) => item.unitId)).toEqual(['a-today']);
    expect(calendar.groups.upcoming.map((item) => item.unitId)).toEqual([
      'm-upcoming',
      'a-upcoming',
    ]);
    expect(calendar.groups.upcoming[0]?.unitLabel).toBe('Ch. 120');
    expect(calendar.groups.upcoming[0]?.daysDelta).toBe(2);
    expect(calendar.groups.recent.map((item) => item.unitId)).toEqual(['a-recent']);
    expect(calendar.groups.recent[0]?.daysDelta).toBe(-3);
    expect(calendar.unverifiedEntryCount).toBe(0);

    expect(filterReleaseCalendarItems(calendar.items, 'upcoming')).toHaveLength(3);
    expect(filterReleaseCalendarItems(calendar.items, 'recent')).toHaveLength(1);
    const reminderItems = filterReleaseCalendarItems(calendar.items, 'reminders');
    expect(reminderItems).toHaveLength(1);
    expect(reminderItems[0]?.mediaId).toBe('manga-1');
  });

  test('selectActiveCalendarMediaIds prioritizes active statuses and caps at limit', () => {
    const entries: readonly UserMediaEntry[] = [
      makeEntry({ mediaId: 'manual-1', isManual: true, status: 'inProgress' }),
      makeEntry({ mediaId: 'dropped-1', status: 'dropped' }),
      makeEntry({ mediaId: 'completed-1', status: 'completed' }),
      makeEntry({ mediaId: 'paused-1', status: 'paused', updatedAt: '2026-11-28T12:00:00Z' }),
      makeEntry({ mediaId: 'planned-1', status: 'planned', updatedAt: '2026-11-28T11:00:00Z' }),
      makeEntry({ mediaId: 'inprog-1', status: 'inProgress', updatedAt: '2026-11-28T09:00:00Z' }),
    ];

    expect(selectActiveCalendarMediaIds(entries, 2)).toEqual(['inprog-1', 'planned-1']);
    expect(selectActiveCalendarMediaIds(entries, 10)).toEqual([
      'inprog-1',
      'planned-1',
      'paused-1',
    ]);
  });
});

describe('release notification scheduler port', () => {
  test('NoopReleaseNotificationScheduler reports unavailable without crashing', async () => {
    const scheduler = new NoopReleaseNotificationScheduler();
    await expect(scheduler.getPermissionStatus()).resolves.toBe('unavailable');
    await expect(scheduler.requestPermissions()).resolves.toBe('unavailable');
    await expect(
      scheduler.syncScheduledReminders([
        {
          id: 'm:u1',
          mediaId: 'm',
          mediaTitle: 'Test',
          unitLabel: 'S1E1',
          releaseDate: '2026-11-30',
          title: 'New release',
          body: 'S1E1 on 2026-11-30',
        },
      ]),
    ).resolves.toEqual({
      scheduledCount: 0,
      skippedCount: 1,
      permissionStatus: 'unavailable',
    });
  });

  test('createExpoReleaseNotificationScheduler cancels old Mangux reminders and schedules future enabled ones', async () => {
    const cancelledIds: string[] = [];
    const scheduledPayloads: Array<{ readonly title: string; readonly date: Date }> = [];

    const mockRuntime: ExpoNotificationsRuntime = {
      getPermissionsAsync: async () => ({ status: 'granted', granted: true }),
      requestPermissionsAsync: async () => ({ status: 'granted', granted: true }),
      getAllScheduledNotificationsAsync: async () => [
        {
          identifier: 'old-mangux-1',
          content: { data: { kind: 'mangux-release-reminder' } },
        },
        {
          identifier: 'unrelated-notif',
          content: { data: { kind: 'other-app-notification' } },
        },
      ],
      cancelScheduledNotificationAsync: async (identifier) => {
        cancelledIds.push(identifier);
      },
      scheduleNotificationAsync: async (request) => {
        const triggerDate =
          request.trigger instanceof Date
            ? request.trigger
            : request.trigger !== null
              ? request.trigger.date
              : new Date(0);
        scheduledPayloads.push({ title: request.content.title, date: triggerDate });
        return `notif-${scheduledPayloads.length}`;
      },
    };

    const fixedNow = new Date(2026, 10, 28, 8, 0, 0, 0);
    const scheduler = createExpoReleaseNotificationScheduler(() => mockRuntime, () => fixedNow);

    const calendar = buildReleaseCalendar({
      entries: [
        makeEntry({ mediaId: 'anime-1', status: 'inProgress' }),
        makeEntry({ mediaId: 'anime-2', status: 'planned' }),
      ],
      detailsByMediaId: {
        'anime-1': makeDetail({
          id: 'anime-1',
          title: 'Show One',
          units: [
            makeUnit({
              id: 'u-recent',
              mediaId: 'anime-1',
              numberLabel: '1',
              releaseDate: '2026-11-26',
            }),
            makeUnit({
              id: 'u-upcoming',
              mediaId: 'anime-1',
              numberLabel: '2',
              releaseDate: '2026-11-30',
            }),
          ],
        }),
        'anime-2': makeDetail({
          id: 'anime-2',
          title: 'Show Two',
          units: [
            makeUnit({
              id: 'u-disabled',
              mediaId: 'anime-2',
              numberLabel: '1',
              releaseDate: '2026-12-01',
            }),
          ],
        }),
      },
      remindersByMediaId: { 'anime-1': true, 'anime-2': false },
      referenceIso: '2026-11-28',
    });

    const requests = buildScheduledReminderRequests(calendar.items, (item) => ({
      title: `New release: ${item.mediaTitle}`,
      body: `${item.unitLabel} on ${item.releaseDate}`,
    }));

    expect(requests).toHaveLength(1);
    const syncResult = await scheduler.syncScheduledReminders(requests);

    expect(cancelledIds).toEqual(['old-mangux-1']);
    expect(syncResult).toEqual({
      scheduledCount: 1,
      skippedCount: 0,
      permissionStatus: 'granted',
    });
    expect(scheduledPayloads).toHaveLength(1);
    expect(scheduledPayloads[0]?.title).toBe('New release: Show One');
    expect(scheduledPayloads[0]?.date.getFullYear()).toBe(2026);
    expect(scheduledPayloads[0]?.date.getMonth()).toBe(10);
    expect(scheduledPayloads[0]?.date.getDate()).toBe(30);
  });

  test('createExpoReleaseNotificationScheduler does not schedule when permission is denied or runtime throws', async () => {
    const scheduleSpy = jest.fn();
    const deniedScheduler = createExpoReleaseNotificationScheduler({
      getPermissionsAsync: async () => ({ status: 'denied', granted: false }),
      scheduleNotificationAsync: scheduleSpy,
    });

    const result = await deniedScheduler.syncScheduledReminders([
      {
        id: 'x:1',
        mediaId: 'x',
        mediaTitle: 'X',
        unitLabel: 'S1E1',
        releaseDate: '2026-12-02',
        title: 'X',
        body: 'S1E1',
      },
    ]);
    expect(result).toEqual({
      scheduledCount: 0,
      skippedCount: 1,
      permissionStatus: 'denied',
    });
    expect(scheduleSpy).not.toHaveBeenCalled();

    const throwingScheduler = createExpoReleaseNotificationScheduler(() => {
      throw new Error('Native module missing');
    });
    await expect(throwingScheduler.getPermissionStatus()).resolves.toBe('unavailable');
    await expect(throwingScheduler.requestPermissions()).resolves.toBe('unavailable');
  });
});
