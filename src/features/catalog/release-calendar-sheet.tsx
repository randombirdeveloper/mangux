import { useCallback, useMemo, useState, type ReactElement } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import {
  Badge,
  Chip,
  ChipRow,
  EmptyState,
  ErrorBanner,
  SectionHeader,
  Sheet,
  Skeleton,
  Switch,
  type BadgeTone,
} from '@/components/ui';
import type { ReleaseReminderRecord } from '@/features/library/types';
import { useLanguagePreferencesStore } from '@/i18n';
import { useTheme } from '@/theme';
import type { CatalogMediaDetail, UserMediaEntry } from '@/types';
import type { ContentLanguage } from './normalizer';
import {
  buildReleaseCalendar,
  buildScheduledReminderRequests,
  defaultReleaseNotificationScheduler,
  filterReleaseCalendarItems,
  groupReleaseCalendarItems,
  type ReleaseCalendarBucket,
  type ReleaseCalendarFilter,
  type ReleaseCalendarItem,
  type ReleaseNotificationScheduler,
} from './release-calendar';

export interface ReleaseCalendarSheetProps {
  readonly visible: boolean;
  readonly onClose: () => void;
  readonly entries: readonly UserMediaEntry[];
  readonly detailsByMediaId: Readonly<Record<string, CatalogMediaDetail | null | undefined>>;
  readonly reminders: readonly ReleaseReminderRecord[];
  readonly onToggleReminder: (mediaId: string, nextEnabled: boolean) => Promise<void> | void;
  readonly onOpenMedia: (mediaId: string) => void;
  readonly isLoadingDetails?: boolean | undefined;
  readonly contentLanguage?: ContentLanguage | undefined;
  readonly scheduler?: ReleaseNotificationScheduler | undefined;
  readonly referenceIso?: string | undefined;
  readonly testID?: string | undefined;
}

interface SyncNoticeState {
  readonly tone: 'info' | 'warning';
  readonly message: string;
}

const BUCKET_ORDER: readonly ReleaseCalendarBucket[] = ['today', 'upcoming', 'recent'];
const FILTER_OPTIONS: readonly ReleaseCalendarFilter[] = [
  'all',
  'upcoming',
  'recent',
  'reminders',
];

function formatCalendarDateDisplay(isoDate: string, uiLanguage: 'tr' | 'en'): string {
  const year = Number(isoDate.slice(0, 4));
  const month = Number(isoDate.slice(5, 7));
  const day = Number(isoDate.slice(8, 10));
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return isoDate;
  }
  try {
    return new Intl.DateTimeFormat(uiLanguage === 'tr' ? 'tr-TR' : 'en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(Date.UTC(year, month - 1, day)));
  } catch {
    return isoDate;
  }
}

export function ReleaseCalendarSheet({
  visible,
  onClose,
  entries,
  detailsByMediaId,
  reminders,
  onToggleReminder,
  onOpenMedia,
  isLoadingDetails = false,
  contentLanguage = 'en',
  scheduler = defaultReleaseNotificationScheduler,
  referenceIso,
  testID = 'release-calendar-sheet',
}: ReleaseCalendarSheetProps): ReactElement {
  const { t } = useTranslation(['catalog', 'common', 'errors']);
  const { colors, radii, spacing, typography, highContrast } = useTheme();
  const uiLanguage = useLanguagePreferencesStore((state) => state.uiLanguage);

  const [activeFilter, setActiveFilter] = useState<ReleaseCalendarFilter>('all');
  const [pendingMediaIds, setPendingMediaIds] = useState<Readonly<Record<string, boolean>>>({});
  const [syncNotice, setSyncNotice] = useState<SyncNoticeState | null>(null);
  const [toggleError, setToggleError] = useState<string | null>(null);

  const remindersByMediaId = useMemo(() => {
    const map: Record<string, boolean> = {};
    for (const record of reminders) {
      map[record.mediaId] = record.enabled;
    }
    return map;
  }, [reminders]);

  const calendar = useMemo(
    () =>
      buildReleaseCalendar({
        entries,
        detailsByMediaId,
        remindersByMediaId,
        contentLanguage,
        ...(referenceIso !== undefined ? { referenceIso } : {}),
      }),
    [contentLanguage, detailsByMediaId, entries, referenceIso, remindersByMediaId],
  );

  const filteredItems = useMemo(
    () => filterReleaseCalendarItems(calendar.items, activeFilter),
    [activeFilter, calendar.items],
  );

  const groupedFiltered = useMemo(
    () => groupReleaseCalendarItems(filteredItems),
    [filteredItems],
  );

  const formatLocalizedUnitLabel = useCallback(
    (item: ReleaseCalendarItem): string => {
      if (item.unitType === 'episode') {
        if (item.seasonNumber !== null) {
          return t('catalog:releaseCalendar.units.seasonEpisode', {
            season: item.seasonNumber,
            episode: item.numberLabel,
          });
        }
        return t('catalog:releaseCalendar.units.episode', {
          episode: item.numberLabel,
        });
      }
      if (item.unitType === 'chapter') {
        return t('catalog:releaseCalendar.units.chapter', {
          chapter: item.numberLabel,
        });
      }
      return t('catalog:releaseCalendar.units.volume', {
        volume: item.numberLabel,
      });
    },
    [t],
  );

  const formatDaysDeltaLabel = useCallback(
    (daysDelta: number): { readonly label: string; readonly tone: BadgeTone } => {
      if (daysDelta === 0) {
        return {
          label: t('catalog:releaseCalendar.delta.today'),
          tone: 'accent',
        };
      }
      if (daysDelta === 1) {
        return {
          label: t('catalog:releaseCalendar.delta.tomorrow'),
          tone: 'softAccent',
        };
      }
      if (daysDelta > 1) {
        return {
          label: t('catalog:releaseCalendar.delta.inDays', { count: daysDelta }),
          tone: 'softAccent',
        };
      }
      if (daysDelta === -1) {
        return {
          label: t('catalog:releaseCalendar.delta.yesterday'),
          tone: 'neutral',
        };
      }
      return {
        label: t('catalog:releaseCalendar.delta.daysAgo', { count: Math.abs(daysDelta) }),
        tone: 'neutral',
      };
    },
    [t],
  );

  const handleToggleReminder = useCallback(
    async (mediaId: string, nextEnabled: boolean) => {
      setToggleError(null);
      setPendingMediaIds((prev) => ({ ...prev, [mediaId]: true }));
      try {
        await onToggleReminder(mediaId, nextEnabled);

        const updatedRemindersMap: Record<string, boolean> = {
          ...remindersByMediaId,
          [mediaId]: nextEnabled,
        };
        const updatedCalendar = buildReleaseCalendar({
          entries,
          detailsByMediaId,
          remindersByMediaId: updatedRemindersMap,
          contentLanguage,
          ...(referenceIso !== undefined ? { referenceIso } : {}),
        });
        const requests = buildScheduledReminderRequests(updatedCalendar.items, (item) => {
          const localizedUnit = formatLocalizedUnitLabel(item);
          return {
            title: t('catalog:releaseCalendar.notificationTitle', { title: item.mediaTitle }),
            body: t('catalog:releaseCalendar.notificationBody', {
              unit: localizedUnit,
              date: formatCalendarDateDisplay(item.releaseDate, uiLanguage),
            }),
          };
        });

        let permissionStatus = await scheduler.getPermissionStatus();
        if (nextEnabled && permissionStatus === 'undetermined') {
          permissionStatus = await scheduler.requestPermissions();
        }
        const syncResult = await scheduler.syncScheduledReminders(requests);

        if (!nextEnabled) {
          setSyncNotice(null);
          return;
        }
        if (syncResult.permissionStatus === 'denied') {
          setSyncNotice({
            tone: 'warning',
            message: t('catalog:releaseCalendar.reminderPermissionDenied'),
          });
          return;
        }
        if (syncResult.permissionStatus === 'unavailable') {
          setSyncNotice({
            tone: 'info',
            message: t('catalog:releaseCalendar.reminderSchedulerUnavailable'),
          });
          return;
        }
        if (syncResult.scheduledCount > 0) {
          setSyncNotice({
            tone: 'info',
            message: t('catalog:releaseCalendar.reminderSynced', {
              count: syncResult.scheduledCount,
            }),
          });
          return;
        }
        setSyncNotice(null);
      } catch {
        setToggleError(t('errors:saveFailed'));
      } finally {
        setPendingMediaIds((prev) => {
          const next = { ...prev };
          delete next[mediaId];
          return next;
        });
      }
    },
    [
      contentLanguage,
      detailsByMediaId,
      entries,
      formatLocalizedUnitLabel,
      onToggleReminder,
      referenceIso,
      remindersByMediaId,
      scheduler,
      t,
      uiLanguage,
    ],
  );

  const filterBadgeCounts: Readonly<Record<ReleaseCalendarFilter, number>> = {
    all: calendar.items.length,
    upcoming: calendar.groups.today.length + calendar.groups.upcoming.length,
    recent: calendar.groups.recent.length,
    reminders: calendar.items.filter((item) => item.reminderEnabled).length,
  };

  const renderItemCard = (item: ReleaseCalendarItem): ReactElement => {
    const localizedUnit = formatLocalizedUnitLabel(item);
    const delta = formatDaysDeltaLabel(item.daysDelta);
    const formattedDate = formatCalendarDateDisplay(item.releaseDate, uiLanguage);
    const isPending = pendingMediaIds[item.mediaId] === true;

    return (
      <View
        key={item.id}
        testID={`release-calendar-item-${item.id}`}
        style={[
          styles.itemCard,
          {
            backgroundColor: colors.surfaceRaised,
            borderColor: highContrast ? colors.border : colors.borderSubtle,
            borderWidth: highContrast ? 2 : 1,
            borderRadius: radii.md,
            padding: spacing.sm,
            gap: spacing.sm,
          },
        ]}
      >
        <Pressable
          onPress={() => {
            onClose();
            onOpenMedia(item.mediaId);
          }}
          accessibilityRole="button"
          accessibilityLabel={t('catalog:releaseCalendar.openMediaA11y', {
            title: item.mediaTitle,
          })}
          style={styles.itemContent}
        >
          <View style={styles.titleRow}>
            <Text
              numberOfLines={1}
              style={{
                color: colors.text,
                fontSize: typography.body.fontSize,
                lineHeight: typography.body.lineHeight,
                fontWeight: '700',
                flexShrink: 1,
              }}
            >
              {item.mediaTitle}
            </Text>
          </View>
          <Text
            numberOfLines={1}
            style={{
              color: colors.muted,
              fontSize: typography.micro.fontSize,
              lineHeight: typography.micro.lineHeight,
              fontWeight: '600',
            }}
          >
            {item.unitTitle !== null && item.unitTitle.length > 0
              ? `${localizedUnit} · ${item.unitTitle}`
              : localizedUnit}
          </Text>
          <View style={styles.metaRow}>
            <Badge label={delta.label} tone={delta.tone} />
            <Badge label={t(`common:mediaKinds.${item.mediaKind}`)} tone="neutral" />
            <Text
              style={{
                color: colors.muted,
                fontSize: typography.micro.fontSize,
                lineHeight: typography.micro.lineHeight,
              }}
            >
              {formattedDate}
            </Text>
          </View>
        </Pressable>

        <View style={styles.switchWrap}>
          <Switch
            compact
            label={t('catalog:releaseCalendar.reminderSwitchA11y', { title: item.mediaTitle })}
            value={item.reminderEnabled}
            disabled={isPending}
            onValueChange={(next) => {
              void handleToggleReminder(item.mediaId, next);
            }}
            testID={`release-calendar-reminder-${item.mediaId}`}
          />
        </View>
      </View>
    );
  };

  return (
    <Sheet
      visible={visible}
      title={t('catalog:releaseCalendar.sheetTitle')}
      onClose={onClose}
      testID={testID}
    >
      <ErrorBanner
        tone="info"
        iconName="shield-checkmark-outline"
        title={t('catalog:releaseCalendar.verificationBannerTitle')}
        message={
          calendar.unverifiedEntryCount > 0
            ? `${t('catalog:releaseCalendar.verificationBannerBody')} ${t(
                'catalog:releaseCalendar.unverifiedCount',
                { count: calendar.unverifiedEntryCount },
              )}`
            : t('catalog:releaseCalendar.verificationBannerBody')
        }
        testID="release-calendar-verification-banner"
      />

      {syncNotice !== null ? (
        <ErrorBanner
          tone={syncNotice.tone}
          message={syncNotice.message}
          onDismiss={() => setSyncNotice(null)}
          testID="release-calendar-sync-notice"
        />
      ) : null}

      {toggleError !== null ? (
        <ErrorBanner
          tone="danger"
          message={toggleError}
          onDismiss={() => setToggleError(null)}
          testID="release-calendar-error-banner"
        />
      ) : null}

      <ChipRow
        accessibilityLabel={t('catalog:releaseCalendar.filtersLabel')}
        testID="release-calendar-filter-row"
      >
        {FILTER_OPTIONS.map((filterKey) => (
          <Chip
            key={filterKey}
            label={t(`catalog:releaseCalendar.filters.${filterKey}`)}
            badgeCount={filterBadgeCounts[filterKey]}
            selected={activeFilter === filterKey}
            onPress={() => setActiveFilter(filterKey)}
            testID={`release-calendar-filter-${filterKey}`}
          />
        ))}
      </ChipRow>

      {isLoadingDetails && calendar.items.length === 0 ? (
        <View style={{ gap: spacing.sm }} testID="release-calendar-loading">
          <Text
            style={{
              color: colors.muted,
              fontSize: typography.micro.fontSize,
              lineHeight: typography.micro.lineHeight,
            }}
          >
            {t('catalog:releaseCalendar.loading')}
          </Text>
          <Skeleton width="100%" height={76} radius={radii.md} />
          <Skeleton width="100%" height={76} radius={radii.md} />
        </View>
      ) : filteredItems.length === 0 ? (
        <EmptyState
          iconName="calendar-outline"
          title={
            calendar.items.length === 0
              ? t('catalog:releaseCalendar.emptyTitle')
              : t('catalog:releaseCalendar.emptyFilteredTitle')
          }
          description={
            calendar.items.length === 0
              ? t('catalog:releaseCalendar.emptyBody')
              : t('catalog:releaseCalendar.emptyFilteredBody')
          }
          {...(calendar.items.length > 0 && activeFilter !== 'all'
            ? {
                primaryAction: {
                  label: t('catalog:releaseCalendar.showAllFilter'),
                  onPress: () => setActiveFilter('all'),
                },
              }
            : {})}
          testID="release-calendar-empty"
        />
      ) : (
        <View style={{ gap: spacing.md }}>
          {BUCKET_ORDER.map((bucket) => {
            const bucketItems = groupedFiltered[bucket];
            if (bucketItems.length === 0) {
              return null;
            }
            return (
              <View key={bucket} style={{ gap: spacing.xs }} testID={`release-calendar-bucket-${bucket}`}>
                <SectionHeader
                  title={t(`catalog:releaseCalendar.buckets.${bucket}`)}
                  rightSlot={
                    <Badge
                      label={String(bucketItems.length)}
                      tone={bucket === 'today' ? 'accent' : 'neutral'}
                    />
                  }
                />
                <View style={{ gap: spacing.xs }}>
                  {bucketItems.map((item) => renderItemCard(item))}
                </View>
              </View>
            );
          })}
        </View>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  itemCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  itemContent: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 2,
  },
  switchWrap: {
    flexShrink: 0,
  },
});
