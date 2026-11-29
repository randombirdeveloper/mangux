import type {
  CatalogMediaDetail,
  MediaKind,
  MediaUnit,
  ProviderId,
  TrackingStatus,
  UserMediaEntry,
} from '@/types';
import { resolveMediaTitle, type ContentLanguage } from './normalizer';

export const DEFAULT_CALENDAR_WINDOW_DAYS = 30;
export const DEFAULT_CALENDAR_RECENT_DAYS = 7;
export const RELEASE_CALENDAR_MAX_TRACKED_ITEMS = 20;
export const DEFAULT_CALENDAR_INCLUDED_STATUSES: readonly TrackingStatus[] = [
  'planned',
  'inProgress',
  'paused',
];

export type ReleaseCalendarBucket = 'today' | 'upcoming' | 'recent';

export type ReleaseCalendarFilter = 'all' | 'upcoming' | 'recent' | 'reminders';

export interface ReleaseCalendarItem {
  readonly id: string;
  readonly mediaId: string;
  readonly unitId: string;
  readonly mediaTitle: string;
  readonly mediaKind: MediaKind;
  readonly posterUrl: string | null;
  readonly unitType: MediaUnit['unitType'];
  readonly seasonNumber: number | null;
  readonly numberLabel: string;
  readonly unitLabel: string;
  readonly unitTitle: string | null;
  readonly releaseDate: string;
  readonly daysDelta: number;
  readonly bucket: ReleaseCalendarBucket;
  readonly reminderEnabled: boolean;
  readonly provider: ProviderId;
  readonly trackingStatus: TrackingStatus;
}

export interface ReleaseCalendarGroups {
  readonly today: readonly ReleaseCalendarItem[];
  readonly upcoming: readonly ReleaseCalendarItem[];
  readonly recent: readonly ReleaseCalendarItem[];
}

export interface BuildReleaseCalendarInput {
  readonly entries: readonly UserMediaEntry[];
  readonly detailsByMediaId: Readonly<Record<string, CatalogMediaDetail | null | undefined>>;
  readonly remindersByMediaId?: Readonly<Record<string, boolean>> | undefined;
  readonly referenceIso?: string | undefined;
  readonly windowDays?: number | undefined;
  readonly recentDays?: number | undefined;
  readonly includedStatuses?: readonly TrackingStatus[] | undefined;
  readonly contentLanguage?: ContentLanguage | undefined;
}

export interface ReleaseCalendarResult {
  readonly referenceIso: string;
  readonly windowDays: number;
  readonly recentDays: number;
  readonly items: readonly ReleaseCalendarItem[];
  readonly groups: ReleaseCalendarGroups;
  readonly unverifiedEntryCount: number;
  readonly eligibleEntryCount: number;
}

export type NotificationPermissionStatus =
  | 'granted'
  | 'denied'
  | 'undetermined'
  | 'unavailable';

export interface ScheduledReleaseReminderRequest {
  readonly id: string;
  readonly mediaId: string;
  readonly mediaTitle: string;
  readonly unitLabel: string;
  readonly releaseDate: string;
  readonly title: string;
  readonly body: string;
}

export interface SyncScheduledRemindersResult {
  readonly scheduledCount: number;
  readonly skippedCount: number;
  readonly permissionStatus: NotificationPermissionStatus;
}

export interface ReleaseNotificationScheduler {
  getPermissionStatus(): Promise<NotificationPermissionStatus>;
  requestPermissions(): Promise<NotificationPermissionStatus>;
  syncScheduledReminders(
    reminders: readonly ScheduledReleaseReminderRequest[],
  ): Promise<SyncScheduledRemindersResult>;
}

export interface ExpoNotificationPermissionResponse {
  readonly status?: string | undefined;
  readonly granted?: boolean | undefined;
}

export interface ExpoScheduledNotificationInfo {
  readonly identifier: string;
  readonly content?: {
    readonly data?: Readonly<Record<string, unknown>> | undefined;
  } | undefined;
}

export interface ExpoNotificationsRuntime {
  readonly getPermissionsAsync?: (() => Promise<ExpoNotificationPermissionResponse>) | undefined;
  readonly requestPermissionsAsync?:
    | (() => Promise<ExpoNotificationPermissionResponse>)
    | undefined;
  readonly scheduleNotificationAsync?:
    | ((request: {
        readonly content: {
          readonly title: string;
          readonly body: string;
          readonly data?: Readonly<Record<string, unknown>> | undefined;
        };
        readonly trigger: { readonly date: Date } | Date | null;
      }) => Promise<string>)
    | undefined;
  readonly getAllScheduledNotificationsAsync?:
    | (() => Promise<readonly ExpoScheduledNotificationInfo[]>)
    | undefined;
  readonly cancelScheduledNotificationAsync?: ((identifier: string) => Promise<void>) | undefined;
}

const MS_PER_DAY = 86_400_000;
const CALENDAR_DATE_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
const MANGUX_REMINDER_KIND = 'mangux-release-reminder';

const STATUS_PRIORITY: Readonly<Record<TrackingStatus, number>> = {
  inProgress: 0,
  planned: 1,
  paused: 2,
  completed: 3,
  dropped: 4,
};

function padTwoDigits(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

export function getTodayCalendarIso(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = padTwoDigits(now.getMonth() + 1);
  const day = padTwoDigits(now.getDate());
  return `${year}-${month}-${day}`;
}

export function parseVerifiedCalendarDate(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) {
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const match = CALENDAR_DATE_PATTERN.exec(trimmed);
  if (match === null) {
    return null;
  }
  const yearStr = match[1];
  const monthStr = match[2];
  const dayStr = match[3];
  if (yearStr === undefined || monthStr === undefined || dayStr === undefined) {
    return null;
  }
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return null;
  }
  const utcDate = new Date(Date.UTC(year, month - 1, day));
  if (
    utcDate.getUTCFullYear() !== year ||
    utcDate.getUTCMonth() !== month - 1 ||
    utcDate.getUTCDate() !== day
  ) {
    return null;
  }

  const hourStr = match[4];
  const minuteStr = match[5];
  const secondStr = match[6];
  if (hourStr !== undefined && minuteStr !== undefined) {
    const hour = Number(hourStr);
    const minute = Number(minuteStr);
    const second = secondStr !== undefined ? Number(secondStr) : 0;
    if (hour > 23 || minute > 59 || second > 59 || Number.isNaN(Date.parse(trimmed))) {
      return null;
    }
  }

  return `${yearStr}-${monthStr}-${dayStr}`;
}

function toUtcMidnightMs(isoDate: string): number {
  const year = Number(isoDate.slice(0, 4));
  const month = Number(isoDate.slice(5, 7));
  const day = Number(isoDate.slice(8, 10));
  return Date.UTC(year, month - 1, day);
}

export function diffCalendarDays(fromIso: string, toIso: string): number {
  return Math.round((toUtcMidnightMs(toIso) - toUtcMidnightMs(fromIso)) / MS_PER_DAY);
}

export function formatCalendarUnitLabel(
  unit: Pick<MediaUnit, 'unitType' | 'numberLabel'>,
  seasonNumber: number | null,
): string {
  if (unit.unitType === 'episode') {
    return seasonNumber !== null ? `S${seasonNumber}E${unit.numberLabel}` : `Ep. ${unit.numberLabel}`;
  }
  if (unit.unitType === 'chapter') {
    return `Ch. ${unit.numberLabel}`;
  }
  return `Vol. ${unit.numberLabel}`;
}

export function selectActiveCalendarMediaIds(
  entries: readonly UserMediaEntry[],
  maxItems: number = RELEASE_CALENDAR_MAX_TRACKED_ITEMS,
): readonly string[] {
  const limit = Math.max(0, Math.floor(maxItems));
  if (limit === 0) {
    return [];
  }
  const eligible = entries.filter(
    (entry) =>
      !entry.isManual &&
      (entry.status === 'planned' || entry.status === 'inProgress' || entry.status === 'paused'),
  );
  const sorted = [...eligible].sort((left, right) => {
    const priorityDiff = STATUS_PRIORITY[left.status] - STATUS_PRIORITY[right.status];
    if (priorityDiff !== 0) {
      return priorityDiff;
    }
    return right.updatedAt.localeCompare(left.updatedAt);
  });

  const seen = new Set<string>();
  const result: string[] = [];
  for (const entry of sorted) {
    if (seen.has(entry.mediaId)) {
      continue;
    }
    seen.add(entry.mediaId);
    result.push(entry.mediaId);
    if (result.length >= limit) {
      break;
    }
  }
  return result;
}

export function filterReleaseCalendarItems(
  items: readonly ReleaseCalendarItem[],
  filter: ReleaseCalendarFilter,
): readonly ReleaseCalendarItem[] {
  switch (filter) {
    case 'all':
      return items;
    case 'upcoming':
      return items.filter((item) => item.bucket === 'today' || item.bucket === 'upcoming');
    case 'recent':
      return items.filter((item) => item.bucket === 'recent');
    case 'reminders':
      return items.filter((item) => item.reminderEnabled);
  }
}

export function groupReleaseCalendarItems(
  items: readonly ReleaseCalendarItem[],
): ReleaseCalendarGroups {
  const today: ReleaseCalendarItem[] = [];
  const upcoming: ReleaseCalendarItem[] = [];
  const recent: ReleaseCalendarItem[] = [];

  for (const item of items) {
    if (item.bucket === 'today') {
      today.push(item);
    } else if (item.bucket === 'upcoming') {
      upcoming.push(item);
    } else {
      recent.push(item);
    }
  }

  return { today, upcoming, recent };
}

export function buildReleaseCalendar(
  input: BuildReleaseCalendarInput,
): ReleaseCalendarResult {
  const referenceIso = parseVerifiedCalendarDate(input.referenceIso) ?? getTodayCalendarIso();
  const windowDays = Math.max(0, Math.floor(input.windowDays ?? DEFAULT_CALENDAR_WINDOW_DAYS));
  const recentDays = Math.max(0, Math.floor(input.recentDays ?? DEFAULT_CALENDAR_RECENT_DAYS));
  const includedStatusSet = new Set<TrackingStatus>(
    input.includedStatuses ?? DEFAULT_CALENDAR_INCLUDED_STATUSES,
  );
  const contentLanguage = input.contentLanguage ?? 'en';
  const remindersByMediaId = input.remindersByMediaId ?? {};

  const seenMediaIds = new Set<string>();
  const todayItems: ReleaseCalendarItem[] = [];
  const upcomingItems: ReleaseCalendarItem[] = [];
  const recentItems: ReleaseCalendarItem[] = [];
  const sortKeyByItemId = new Map<string, number>();

  let eligibleEntryCount = 0;
  let unverifiedEntryCount = 0;

  for (const entry of input.entries) {
    if (seenMediaIds.has(entry.mediaId)) {
      continue;
    }
    seenMediaIds.add(entry.mediaId);

    if (!includedStatusSet.has(entry.status)) {
      continue;
    }
    eligibleEntryCount += 1;

    const detail = input.detailsByMediaId[entry.mediaId] ?? null;
    if (detail === null || detail.isTombstoned) {
      unverifiedEntryCount += 1;
      continue;
    }

    const seasonNumberById = new Map<string, number>();
    for (const season of detail.seasons) {
      seasonNumberById.set(season.id, season.seasonNumber);
    }

    const resolvedTitle = resolveMediaTitle(detail.titles, contentLanguage, {
      kind: detail.kind,
      aliases: detail.aliases,
    });
    const mediaTitle = resolvedTitle.length > 0 ? resolvedTitle : entry.snapshotTitle;
    const reminderEnabled = remindersByMediaId[entry.mediaId] === true;
    let verifiedCountForEntry = 0;

    for (const unit of detail.units) {
      const verifiedDate = parseVerifiedCalendarDate(unit.releaseDate);
      if (verifiedDate === null) {
        continue;
      }
      const daysDelta = diffCalendarDays(referenceIso, verifiedDate);
      let bucket: ReleaseCalendarBucket | null = null;
      if (daysDelta === 0) {
        bucket = 'today';
      } else if (daysDelta > 0 && daysDelta <= windowDays) {
        bucket = 'upcoming';
      } else if (daysDelta < 0 && daysDelta >= -recentDays) {
        bucket = 'recent';
      }

      if (bucket === null) {
        continue;
      }

      const seasonNumber =
        unit.seasonId !== null ? (seasonNumberById.get(unit.seasonId) ?? null) : null;
      const itemId = `${entry.mediaId}:${unit.id}`;
      const item: ReleaseCalendarItem = {
        id: itemId,
        mediaId: entry.mediaId,
        unitId: unit.id,
        mediaTitle,
        mediaKind: entry.mediaKind,
        posterUrl: detail.posterUrl ?? entry.snapshotPosterUrl,
        unitType: unit.unitType,
        seasonNumber,
        numberLabel: unit.numberLabel,
        unitLabel: formatCalendarUnitLabel(unit, seasonNumber),
        unitTitle: unit.title,
        releaseDate: verifiedDate,
        daysDelta,
        bucket,
        reminderEnabled,
        provider: detail.provider,
        trackingStatus: entry.status,
      };
      sortKeyByItemId.set(itemId, unit.sortKey);
      verifiedCountForEntry += 1;

      if (bucket === 'today') {
        todayItems.push(item);
      } else if (bucket === 'upcoming') {
        upcomingItems.push(item);
      } else {
        recentItems.push(item);
      }
    }

    if (verifiedCountForEntry === 0) {
      unverifiedEntryCount += 1;
    }
  }

  const compareTitleAndSortKey = (
    left: ReleaseCalendarItem,
    right: ReleaseCalendarItem,
  ): number => {
    const titleDiff = left.mediaTitle.localeCompare(right.mediaTitle);
    if (titleDiff !== 0) {
      return titleDiff;
    }
    return (sortKeyByItemId.get(left.id) ?? 0) - (sortKeyByItemId.get(right.id) ?? 0);
  };

  todayItems.sort(compareTitleAndSortKey);
  upcomingItems.sort((left, right) => {
    if (left.daysDelta !== right.daysDelta) {
      return left.daysDelta - right.daysDelta;
    }
    return compareTitleAndSortKey(left, right);
  });
  recentItems.sort((left, right) => {
    if (left.daysDelta !== right.daysDelta) {
      return right.daysDelta - left.daysDelta;
    }
    return compareTitleAndSortKey(left, right);
  });

  const items = [...todayItems, ...upcomingItems, ...recentItems];
  return {
    referenceIso,
    windowDays,
    recentDays,
    items,
    groups: {
      today: todayItems,
      upcoming: upcomingItems,
      recent: recentItems,
    },
    unverifiedEntryCount,
    eligibleEntryCount,
  };
}

export function buildScheduledReminderRequests(
  items: readonly ReleaseCalendarItem[],
  formatCopy: (item: ReleaseCalendarItem) => { readonly title: string; readonly body: string },
): readonly ScheduledReleaseReminderRequest[] {
  const requests: ScheduledReleaseReminderRequest[] = [];
  for (const item of items) {
    if (!item.reminderEnabled || (item.bucket !== 'today' && item.bucket !== 'upcoming')) {
      continue;
    }
    const copy = formatCopy(item);
    requests.push({
      id: item.id,
      mediaId: item.mediaId,
      mediaTitle: item.mediaTitle,
      unitLabel: item.unitLabel,
      releaseDate: item.releaseDate,
      title: copy.title,
      body: copy.body,
    });
  }
  return requests;
}

export class NoopReleaseNotificationScheduler implements ReleaseNotificationScheduler {
  async getPermissionStatus(): Promise<NotificationPermissionStatus> {
    return 'unavailable';
  }

  async requestPermissions(): Promise<NotificationPermissionStatus> {
    return 'unavailable';
  }

  async syncScheduledReminders(
    reminders: readonly ScheduledReleaseReminderRequest[],
  ): Promise<SyncScheduledRemindersResult> {
    return {
      scheduledCount: 0,
      skippedCount: reminders.length,
      permissionStatus: 'unavailable',
    };
  }
}

function normalizePermissionResponse(
  response: ExpoNotificationPermissionResponse | null | undefined,
): NotificationPermissionStatus {
  if (response === null || response === undefined) {
    return 'unavailable';
  }
  if (response.granted === true || response.status === 'granted') {
    return 'granted';
  }
  if (response.status === 'denied') {
    return 'denied';
  }
  if (response.status === 'undetermined') {
    return 'undetermined';
  }
  return 'unavailable';
}

function toNotificationTriggerDate(releaseDateIso: string, now: Date = new Date()): Date | null {
  const verified = parseVerifiedCalendarDate(releaseDateIso);
  if (verified === null) {
    return null;
  }
  const year = Number(verified.slice(0, 4));
  const month = Number(verified.slice(5, 7));
  const day = Number(verified.slice(8, 10));
  const trigger = new Date(year, month - 1, day, 9, 0, 0, 0);
  if (trigger.getTime() <= now.getTime()) {
    const todayIso = getTodayCalendarIso(now);
    if (verified === todayIso) {
      return new Date(now.getTime() + 60_000);
    }
    return null;
  }
  return trigger;
}

export function createExpoReleaseNotificationScheduler(
  runtimeSource?:
    | (() => ExpoNotificationsRuntime | null | undefined)
    | ExpoNotificationsRuntime
    | null,
  nowProvider: () => Date = () => new Date(),
): ReleaseNotificationScheduler {
  const resolveRuntime = (): ExpoNotificationsRuntime | null => {
    if (runtimeSource === undefined || runtimeSource === null) {
      return null;
    }
    if (typeof runtimeSource === 'function') {
      try {
        return runtimeSource() ?? null;
      } catch {
        return null;
      }
    }
    return runtimeSource;
  };

  return {
    async getPermissionStatus(): Promise<NotificationPermissionStatus> {
      const runtime = resolveRuntime();
      if (runtime === null || runtime.getPermissionsAsync === undefined) {
        return 'unavailable';
      }
      try {
        const response = await runtime.getPermissionsAsync();
        return normalizePermissionResponse(response);
      } catch {
        return 'unavailable';
      }
    },

    async requestPermissions(): Promise<NotificationPermissionStatus> {
      const runtime = resolveRuntime();
      if (runtime === null) {
        return 'unavailable';
      }
      const requester = runtime.requestPermissionsAsync ?? runtime.getPermissionsAsync;
      if (requester === undefined) {
        return 'unavailable';
      }
      try {
        const response = await requester();
        return normalizePermissionResponse(response);
      } catch {
        return 'unavailable';
      }
    },

    async syncScheduledReminders(
      reminders: readonly ScheduledReleaseReminderRequest[],
    ): Promise<SyncScheduledRemindersResult> {
      const runtime = resolveRuntime();
      if (
        runtime === null ||
        runtime.getPermissionsAsync === undefined ||
        runtime.scheduleNotificationAsync === undefined
      ) {
        return {
          scheduledCount: 0,
          skippedCount: reminders.length,
          permissionStatus: 'unavailable',
        };
      }

      let permissionStatus: NotificationPermissionStatus = 'unavailable';
      try {
        permissionStatus = normalizePermissionResponse(await runtime.getPermissionsAsync());
      } catch {
        permissionStatus = 'unavailable';
      }

      if (permissionStatus !== 'granted') {
        return {
          scheduledCount: 0,
          skippedCount: reminders.length,
          permissionStatus,
        };
      }

      if (
        runtime.getAllScheduledNotificationsAsync !== undefined &&
        runtime.cancelScheduledNotificationAsync !== undefined
      ) {
        try {
          const existing = await runtime.getAllScheduledNotificationsAsync();
          for (const scheduled of existing) {
            if (scheduled.content?.data?.kind === MANGUX_REMINDER_KIND) {
              await runtime.cancelScheduledNotificationAsync(scheduled.identifier);
            }
          }
        } catch {
        }
      }

      let scheduledCount = 0;
      let skippedCount = 0;
      const now = nowProvider();

      for (const reminder of reminders) {
        const triggerDate = toNotificationTriggerDate(reminder.releaseDate, now);
        if (triggerDate === null) {
          skippedCount += 1;
          continue;
        }
        try {
          await runtime.scheduleNotificationAsync({
            content: {
              title: reminder.title,
              body: reminder.body,
              data: {
                kind: MANGUX_REMINDER_KIND,
                reminderId: reminder.id,
                mediaId: reminder.mediaId,
                releaseDate: reminder.releaseDate,
              },
            },
            trigger: { date: triggerDate },
          });
          scheduledCount += 1;
        } catch {
          skippedCount += 1;
        }
      }

      return {
        scheduledCount,
        skippedCount,
        permissionStatus,
      };
    },
  };
}

export const defaultReleaseNotificationScheduler: ReleaseNotificationScheduler =
  new NoopReleaseNotificationScheduler();
