import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { HeadBar } from '@/components/head-bar';
import {
  Button,
  Chip,
  ChipRow,
  EmptyState,
  ErrorBanner,
  IconButton,
  ProgressBar,
  SectionHeader,
  Skeleton,
  TextInput,
} from '@/components/ui';
import { useAuthStore } from '@/features/auth';
import {
  useLibrary,
  useMonthlyGoals,
  useScopeTrackingEvents,
} from '@/features/library';
import {
  buildWatchReadJournal,
  computeMonthlyGoalProgress,
  parseMonthKeyParts,
  parseMonthlyGoalTargetInput,
  parseUtcDateParts,
  shiftJournalMonthKey,
  useProfileStats,
  type DailyJournalDay,
  type MonthlyGoalMetricKind,
} from '@/features/stats';
import { formatDurationMinutes, formatLocalizedDate, formatLocalizedNumber } from '@/i18n';
import { useTheme } from '@/theme';
import type { MediaKind, UiLanguage } from '@/types';

const DISPLAY_MEDIA_KINDS: readonly MediaKind[] = [
  'movie',
  'series',
  'anime',
  'manga',
  'manhwa',
  'manhua',
];

function resolveUiLocale(language: string): UiLanguage {
  return language.startsWith('tr') ? 'tr' : 'en';
}

function toBcp47Locale(locale: UiLanguage): string {
  return locale === 'tr' ? 'tr-TR' : 'en-US';
}

function formatMonthLabel(monthKey: string, locale: UiLanguage, short = false): string {
  const parts = parseMonthKeyParts(monthKey);
  if (parts === null) {
    return monthKey;
  }
  const date = new Date(Date.UTC(parts.year, parts.monthIndex, 1));
  return new Intl.DateTimeFormat(toBcp47Locale(locale), {
    month: short ? 'short' : 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

function formatShortMonthOnly(year: number, monthIndex: number, locale: UiLanguage): string {
  const date = new Date(Date.UTC(year, monthIndex, 1));
  return new Intl.DateTimeFormat(toBcp47Locale(locale), {
    month: 'short',
    timeZone: 'UTC',
  }).format(date);
}

function getMondayFirstWeekdayLabels(locale: UiLanguage): readonly string[] {
  const formatter = new Intl.DateTimeFormat(toBcp47Locale(locale), {
    weekday: 'short',
    timeZone: 'UTC',
  });
  const labels: string[] = [];
  for (let i = 0; i < 7; i += 1) {
    labels.push(formatter.format(new Date(Date.UTC(2026, 0, 5 + i))));
  }
  return labels;
}

function buildCalendarWeeks(
  days: readonly DailyJournalDay[],
): readonly (readonly (DailyJournalDay | null)[])[] {
  const firstDay = days[0];
  if (firstDay === undefined) {
    return [];
  }
  const leadingNulls = (firstDay.weekdayIndex + 6) % 7;
  const cells: Array<DailyJournalDay | null> = [];
  for (let i = 0; i < leadingNulls; i += 1) {
    cells.push(null);
  }
  for (const day of days) {
    cells.push(day);
  }
  while (cells.length % 7 !== 0) {
    cells.push(null);
  }
  const weeks: Array<Array<DailyJournalDay | null>> = [];
  for (let i = 0; i < cells.length; i += 7) {
    weeks.push(cells.slice(i, i + 7));
  }
  return weeks;
}

export interface StatisticsScreenProps {
  readonly onBack?: () => void;
}

export function StatisticsScreen({ onBack }: StatisticsScreenProps): ReactElement {
  const { t, i18n } = useTranslation(['stats', 'settings', 'common']);
  const { colors, radii, spacing, typography, highContrast } = useTheme();
  const locale = resolveUiLocale(i18n.language);
  const activeScopeId = useAuthStore((state) => state.activeScopeId);

  const { entries, unitProgress, pendingOutboxCount, isLoading } = useLibrary(activeScopeId);
  const {
    events,
    isLoading: isEventsLoading,
    error: eventsError,
  } = useScopeTrackingEvents(activeScopeId);
  const {
    goals,
    isLoading: isGoalsLoading,
    error: goalsError,
    saveGoals,
  } = useMonthlyGoals(activeScopeId);

  const stats = useProfileStats(entries, unitProgress, {
    includePending: true,
    pendingOutboxCount,
  });

  const referenceIso = useMemo(() => new Date().toISOString(), []);
  const currentMonthKey = useMemo(() => {
    const parsed = parseUtcDateParts(referenceIso);
    return parsed !== null ? parsed.monthKey : '2026-01';
  }, [referenceIso]);

  const [selectedMonthKey, setSelectedMonthKey] = useState<string>(currentMonthKey);
  const [selectedDateKey, setSelectedDateKey] = useState<string | null>(null);

  const [isEditingGoals, setIsEditingGoals] = useState(false);
  const [moviesGoalInput, setMoviesGoalInput] = useState('');
  const [episodesGoalInput, setEpisodesGoalInput] = useState('');
  const [chaptersGoalInput, setChaptersGoalInput] = useState('');
  const [goalFieldErrors, setGoalFieldErrors] = useState<
    Partial<Record<MonthlyGoalMetricKind, string>>
  >({});
  const [goalSaveFailed, setGoalSaveFailed] = useState(false);
  const [isSavingGoals, setIsSavingGoals] = useState(false);

  useEffect(() => {
    setSelectedDateKey(null);
  }, [selectedMonthKey]);

  const journal = useMemo(
    () =>
      buildWatchReadJournal({
        events,
        unitProgress,
        entries,
        referenceIso,
        monthKey: selectedMonthKey,
      }),
    [events, unitProgress, entries, referenceIso, selectedMonthKey],
  );

  const goalProgressItems = useMemo(
    () => computeMonthlyGoalProgress(goals, journal.monthSummary),
    [goals, journal.monthSummary],
  );

  const weekdayLabels = useMemo(() => getMondayFirstWeekdayLabels(locale), [locale]);
  const calendarWeeks = useMemo(
    () => buildCalendarWeeks(journal.dailyCalendar.days),
    [journal.dailyCalendar.days],
  );

  const selectedDayRecord = useMemo(() => {
    if (selectedDateKey === null) {
      return null;
    }
    return journal.dailyCalendar.days.find((day) => day.dateKey === selectedDateKey) ?? null;
  }, [journal.dailyCalendar.days, selectedDateKey]);

  const maxYearMonthActions = useMemo(
    () => Math.max(0, ...journal.yearReport.months.map((month) => month.actions)),
    [journal.yearReport.months],
  );
  const maxYearCategoryTotal = useMemo(
    () =>
      Math.max(
        0,
        journal.yearReport.totalMovies,
        journal.yearReport.totalEpisodes,
        journal.yearReport.totalChapters,
      ),
    [journal.yearReport],
  );

  const canGoNextMonth = selectedMonthKey < currentMonthKey;

  const openGoalEditor = (): void => {
    setMoviesGoalInput(
      goals !== null && goals.moviesTarget !== null ? String(goals.moviesTarget) : '',
    );
    setEpisodesGoalInput(
      goals !== null && goals.episodesTarget !== null ? String(goals.episodesTarget) : '',
    );
    setChaptersGoalInput(
      goals !== null && goals.chaptersTarget !== null ? String(goals.chaptersTarget) : '',
    );
    setGoalFieldErrors({});
    setGoalSaveFailed(false);
    setIsEditingGoals(true);
  };

  const handleSaveGoals = async (): Promise<void> => {
    const moviesParsed = parseMonthlyGoalTargetInput(moviesGoalInput);
    const episodesParsed = parseMonthlyGoalTargetInput(episodesGoalInput);
    const chaptersParsed = parseMonthlyGoalTargetInput(chaptersGoalInput);

    const nextErrors: Partial<Record<MonthlyGoalMetricKind, string>> = {};
    if (!moviesParsed.ok) {
      nextErrors.movies = t('stats:goalInvalidNumber');
    }
    if (!episodesParsed.ok) {
      nextErrors.episodes = t('stats:goalInvalidNumber');
    }
    if (!chaptersParsed.ok) {
      nextErrors.chapters = t('stats:goalInvalidNumber');
    }

    if (!moviesParsed.ok || !episodesParsed.ok || !chaptersParsed.ok) {
      setGoalFieldErrors(nextErrors);
      return;
    }

    setGoalFieldErrors({});
    setGoalSaveFailed(false);
    setIsSavingGoals(true);
    try {
      await saveGoals({
        moviesTarget: moviesParsed.value,
        episodesTarget: episodesParsed.value,
        chaptersTarget: chaptersParsed.value,
      });
      setIsEditingGoals(false);
    } catch {
      setGoalSaveFailed(true);
    } finally {
      setIsSavingGoals(false);
    }
  };

  const coveragePercent = Math.round(stats.watchRuntimeCoverageRatio * 100);
  const totalHours = Math.floor(stats.totalWatchMinutes / 60);
  const remainingMinutes = stats.totalWatchMinutes % 60;
  const maxKindCount = Math.max(
    0,
    ...DISPLAY_MEDIA_KINDS.map((kind) => stats.countsByKind[kind]),
  );

  const cardBaseStyle = {
    backgroundColor: colors.surfaceRaised,
    borderColor: highContrast ? colors.border : colors.borderSubtle,
    borderWidth: highContrast ? 2 : 1,
    borderRadius: 15,
  };

  const metricCardStyle = {
    ...cardBaseStyle,
    paddingHorizontal: 11,
    paddingVertical: 10,
    minHeight: 75,
  };

  const goalKindMeta: Record<
    MonthlyGoalMetricKind,
    { readonly label: string; readonly icon: 'film-outline' | 'tv-outline' | 'book-outline' }
  > = {
    movies: { label: t('stats:goalMoviesLabel'), icon: 'film-outline' },
    episodes: { label: t('stats:goalEpisodesLabel'), icon: 'tv-outline' },
    chapters: { label: t('stats:goalChaptersLabel'), icon: 'book-outline' },
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.surface }]}>
      <HeadBar
        title={t('settings:backLabel')}
        showBack
        {...(onBack !== undefined ? { onBack } : {})}
      />

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 28, gap: 20 },
        ]}
      >
        <Text
          accessibilityRole="header"
          style={{
            color: colors.text,
            fontSize: typography.headline.fontSize,
            lineHeight: typography.headline.lineHeight,
            fontWeight: '700',
            letterSpacing: -1.4,
          }}
        >
          {t('stats:title')}
        </Text>

        {stats.pendingSyncCount > 0 ? (
          <ErrorBanner
            message={t('stats:pendingChangesNotice', { count: stats.pendingSyncCount })}
            tone="warning"
            testID="stats-pending-badge"
          />
        ) : null}

        {isLoading ? (
          <View style={{ gap: spacing.sm }}>
            <Skeleton width="100%" height={128} radius={radii.lg} />
            <Skeleton width="100%" height={160} radius={radii.lg} />
          </View>
        ) : (
          <>
            <View
              style={[
                styles.heroPanel,
                {
                  backgroundColor: colors.metricPanelBg,
                  borderColor: highContrast ? colors.border : colors.metricPanelBorder,
                  borderWidth: highContrast ? 2 : 1,
                },
              ]}
              testID="stats-watch-time-card"
            >
              <Text
                style={{
                  color: colors.accentText,
                  fontSize: 10,
                  lineHeight: 14,
                  fontWeight: '700',
                  letterSpacing: 1.5,
                  textTransform: 'uppercase',
                }}
              >
                {t('stats:totalWatchEyebrow')}
              </Text>

              <Text
                accessibilityLabel={formatDurationMinutes(stats.totalWatchMinutes, locale)}
                style={styles.heroDurationLine}
              >
                {totalHours > 0 ? (
                  <>
                    <Text style={[styles.heroNumber, { color: colors.text }]}>
                      {formatLocalizedNumber(totalHours, locale)}
                    </Text>
                    <Text style={[styles.heroUnit, { color: colors.accentText }]}>
                      {` ${t('stats:hoursShort')} `}
                    </Text>
                  </>
                ) : null}
                <Text style={[styles.heroNumber, { color: colors.text }]}>
                  {formatLocalizedNumber(remainingMinutes, locale)}
                </Text>
                <Text style={[styles.heroUnit, { color: colors.accentText }]}>
                  {` ${t('stats:minutesShort')}`}
                </Text>
              </Text>

              <Text
                style={{
                  color: colors.muted,
                  fontSize: typography.micro.fontSize,
                  lineHeight: typography.micro.lineHeight,
                }}
              >
                {t('stats:coverageLine', {
                  percent: formatLocalizedNumber(coveragePercent, locale),
                  estimated: formatDurationMinutes(stats.estimatedWatchMinutes, locale),
                })}
              </Text>
            </View>

            <View style={{ gap: 11 }}>
              <SectionHeader title={t('stats:completedSection')} />

              <View style={styles.metricRow}>
                <View style={[styles.metricCard, metricCardStyle]}>
                  <Ionicons name="film-outline" size={19} color={colors.accentText} />
                  <Text style={[styles.metricValue, { color: colors.text }]} numberOfLines={1}>
                    {formatLocalizedNumber(stats.completedMovies, locale)}
                  </Text>
                  <Text
                    style={{
                      color: colors.muted,
                      fontSize: typography.micro.fontSize,
                      lineHeight: typography.micro.lineHeight,
                    }}
                    numberOfLines={1}
                  >
                    {t('stats:moviesLabel')}
                  </Text>
                </View>

                <View style={[styles.metricCard, metricCardStyle]}>
                  <Ionicons name="tv-outline" size={19} color={colors.accentText} />
                  <Text style={[styles.metricValue, { color: colors.text }]} numberOfLines={1}>
                    {formatLocalizedNumber(stats.completedEpisodes, locale)}
                  </Text>
                  <Text
                    style={{
                      color: colors.muted,
                      fontSize: typography.micro.fontSize,
                      lineHeight: typography.micro.lineHeight,
                    }}
                    numberOfLines={1}
                  >
                    {t('stats:episodesLabel')}
                  </Text>
                </View>
              </View>

              <View style={styles.metricRow}>
                <View style={[styles.metricCard, metricCardStyle]}>
                  <Ionicons name="book-outline" size={19} color={colors.accentText} />
                  <Text style={[styles.metricValue, { color: colors.text }]} numberOfLines={1}>
                    {formatLocalizedNumber(stats.chaptersRead, locale)}
                  </Text>
                  <Text
                    style={{
                      color: colors.muted,
                      fontSize: typography.micro.fontSize,
                      lineHeight: typography.micro.lineHeight,
                    }}
                    numberOfLines={1}
                  >
                    {t('stats:chaptersLabel')}
                  </Text>
                </View>

                <View style={[styles.metricCard, metricCardStyle]}>
                  <Ionicons name="library-outline" size={19} color={colors.accentText} />
                  <Text style={[styles.metricValue, { color: colors.text }]} numberOfLines={1}>
                    {formatLocalizedNumber(stats.volumesRead, locale)}
                  </Text>
                  <Text
                    style={{
                      color: colors.muted,
                      fontSize: typography.micro.fontSize,
                      lineHeight: typography.micro.lineHeight,
                    }}
                    numberOfLines={1}
                  >
                    {t('stats:volumesLabel')}
                  </Text>
                </View>
              </View>
            </View>

            <View style={{ gap: 11 }} testID="stats-monthly-goals-section">
              <SectionHeader
                title={t('stats:goalsSection')}
                {...(!isEditingGoals
                  ? { meta: formatMonthLabel(journal.monthSummary.monthKey, locale, true) }
                  : {})}
                actionLabel={
                  isEditingGoals ? t('stats:cancelEditGoals') : t('stats:editGoals')
                }
                onAction={() => {
                  if (isEditingGoals) {
                    setIsEditingGoals(false);
                  } else {
                    openGoalEditor();
                  }
                }}
              />

              {goalsError !== null || goalSaveFailed ? (
                <ErrorBanner
                  message={t('stats:goalsSaveError')}
                  tone="danger"
                  testID="stats-goals-error"
                />
              ) : null}

              {isGoalsLoading ? (
                <Skeleton width="100%" height={116} radius={radii.lg} />
              ) : isEditingGoals ? (
                <View style={[styles.cardPanel, cardBaseStyle]} testID="stats-goals-form">
                  <TextInput
                    label={t('stats:goalMoviesLabel')}
                    value={moviesGoalInput}
                    onChangeText={setMoviesGoalInput}
                    placeholder={t('stats:goalDisabledPlaceholder')}
                    keyboardType="number-pad"
                    clearable
                    error={goalFieldErrors.movies ?? null}
                    testID="stats-goal-movies-input"
                  />
                  <TextInput
                    label={t('stats:goalEpisodesLabel')}
                    value={episodesGoalInput}
                    onChangeText={setEpisodesGoalInput}
                    placeholder={t('stats:goalDisabledPlaceholder')}
                    keyboardType="number-pad"
                    clearable
                    error={goalFieldErrors.episodes ?? null}
                    testID="stats-goal-episodes-input"
                  />
                  <TextInput
                    label={t('stats:goalChaptersLabel')}
                    value={chaptersGoalInput}
                    onChangeText={setChaptersGoalInput}
                    placeholder={t('stats:goalDisabledPlaceholder')}
                    keyboardType="number-pad"
                    clearable
                    error={goalFieldErrors.chapters ?? null}
                    testID="stats-goal-chapters-input"
                  />
                  <Text
                    style={{
                      color: colors.muted,
                      fontSize: typography.micro.fontSize,
                      lineHeight: typography.micro.lineHeight,
                    }}
                  >
                    {t('stats:goalsEditHint')}
                  </Text>
                  <View style={styles.goalActionsRow}>
                    <Button
                      label={t('stats:cancelEditGoals')}
                      onPress={() => setIsEditingGoals(false)}
                      variant="outline"
                      size="sm"
                      disabled={isSavingGoals}
                      style={styles.goalActionBtn}
                    />
                    <Button
                      label={t('stats:saveGoals')}
                      onPress={() => {
                        void handleSaveGoals();
                      }}
                      variant="primary"
                      size="sm"
                      loading={isSavingGoals}
                      testID="stats-goals-save-button"
                      style={styles.goalActionBtn}
                    />
                  </View>
                </View>
              ) : goalProgressItems.length === 0 ? (
                <View style={[styles.cardPanel, cardBaseStyle]}>
                  <EmptyState
                    iconName="flag-outline"
                    title={t('stats:goalsEmptyTitle')}
                    description={t('stats:goalsEmptyDescription')}
                    primaryAction={{
                      label: t('stats:editGoals'),
                      onPress: openGoalEditor,
                    }}
                    style={styles.compactEmptyState}
                    testID="stats-goals-empty"
                  />
                </View>
              ) : (
                <View style={[styles.cardPanel, cardBaseStyle]} testID="stats-goals-list">
                  {goalProgressItems.map((item) => {
                    const meta = goalKindMeta[item.kind];
                    return (
                      <View key={item.kind} style={styles.goalItem}>
                        <View style={styles.goalHeaderRow}>
                          <View style={styles.goalTitleWrap}>
                            <Ionicons
                              name={meta.icon}
                              size={16}
                              color={item.isAchieved ? colors.success : colors.accentText}
                            />
                            <Text
                              style={{
                                color: colors.text,
                                fontSize: typography.caption.fontSize,
                                lineHeight: typography.caption.lineHeight,
                                fontWeight: '700',
                              }}
                            >
                              {meta.label}
                            </Text>
                          </View>
                          <Text
                            style={{
                              color: item.isAchieved ? colors.success : colors.text,
                              fontSize: typography.micro.fontSize,
                              lineHeight: typography.micro.lineHeight,
                              fontWeight: '700',
                              fontVariant: ['tabular-nums'],
                            }}
                          >
                            {t('stats:goalProgressFraction', {
                              current: formatLocalizedNumber(item.current, locale),
                              target: formatLocalizedNumber(item.target, locale),
                            })}
                          </Text>
                        </View>

                        <ProgressBar
                          value={item.percentage}
                          height={6}
                          color={item.isAchieved ? colors.success : colors.accentText}
                          accessibilityLabel={t('stats:goalProgressAccessibility', {
                            label: meta.label,
                            current: formatLocalizedNumber(item.current, locale),
                            target: formatLocalizedNumber(item.target, locale),
                            percent: formatLocalizedNumber(item.percentage, locale),
                          })}
                        />

                        <Text
                          style={{
                            color: item.isAchieved ? colors.success : colors.muted,
                            fontSize: typography.micro.fontSize,
                            lineHeight: typography.micro.lineHeight,
                            fontWeight: item.isAchieved ? '600' : '400',
                          }}
                        >
                          {item.isAchieved
                            ? t('stats:goalAchievedPercent', {
                                percent: formatLocalizedNumber(item.percentage, locale),
                              })
                            : t('stats:goalRemaining', {
                                count: item.remaining,
                                percent: formatLocalizedNumber(item.percentage, locale),
                              })}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              )}
            </View>

            <View style={{ gap: 11 }} testID="stats-journal-section">
              <SectionHeader
                title={t('stats:journalSection')}
                meta={t('stats:journalActiveDaysLine', {
                  count: journal.monthSummary.activeDays,
                  actions: formatLocalizedNumber(journal.monthSummary.totalActions, locale),
                })}
              />

              {eventsError !== null ? (
                <ErrorBanner
                  message={t('stats:journalLoadError')}
                  tone="danger"
                  testID="stats-journal-error"
                />
              ) : null}

              {isEventsLoading ? (
                <Skeleton width="100%" height={240} radius={radii.lg} />
              ) : (
                <>
                  <View style={[styles.cardPanel, cardBaseStyle]}>
                    <View style={styles.monthNavRow}>
                      <IconButton
                        iconName="chevron-back"
                        size="sm"
                        accessibilityLabel={t('stats:journalPrevMonth')}
                        onPress={() =>
                          setSelectedMonthKey((prev) => shiftJournalMonthKey(prev, -1))
                        }
                        testID="stats-journal-prev-month"
                      />
                      <Text
                        accessibilityRole="header"
                        style={{
                          flex: 1,
                          textAlign: 'center',
                          color: colors.text,
                          fontSize: typography.caption.fontSize + 1,
                          lineHeight: typography.caption.lineHeight,
                          fontWeight: '700',
                        }}
                      >
                        {formatMonthLabel(journal.monthSummary.monthKey, locale)}
                      </Text>
                      <IconButton
                        iconName="chevron-forward"
                        size="sm"
                        accessibilityLabel={t('stats:journalNextMonth')}
                        disabled={!canGoNextMonth}
                        onPress={() => {
                          if (canGoNextMonth) {
                            setSelectedMonthKey((prev) => shiftJournalMonthKey(prev, 1));
                          }
                        }}
                        testID="stats-journal-next-month"
                      />
                    </View>

                    {journal.availableMonths.length > 1 ? (
                      <ChipRow testID="stats-journal-month-chips">
                        {[...journal.availableMonths].reverse().map((monthKey) => (
                          <Chip
                            key={monthKey}
                            label={formatMonthLabel(monthKey, locale, true)}
                            selected={monthKey === journal.monthSummary.monthKey}
                            onPress={() => setSelectedMonthKey(monthKey)}
                          />
                        ))}
                      </ChipRow>
                    ) : null}

                    <View style={styles.journalSummaryGrid}>
                      <View
                        style={[
                          styles.journalSummaryPill,
                          {
                            backgroundColor: colors.surface,
                            borderColor: highContrast ? colors.border : colors.borderSubtle,
                          },
                        ]}
                      >
                        <Text
                          style={[styles.journalSummaryNumber, { color: colors.text }]}
                          numberOfLines={1}
                        >
                          {formatLocalizedNumber(journal.monthSummary.moviesCompleted, locale)}
                        </Text>
                        <Text
                          style={{
                            color: colors.muted,
                            fontSize: typography.micro.fontSize,
                            lineHeight: typography.micro.lineHeight,
                          }}
                          numberOfLines={1}
                        >
                          {t('stats:journalMovies')}
                        </Text>
                      </View>

                      <View
                        style={[
                          styles.journalSummaryPill,
                          {
                            backgroundColor: colors.surface,
                            borderColor: highContrast ? colors.border : colors.borderSubtle,
                          },
                        ]}
                      >
                        <Text
                          style={[styles.journalSummaryNumber, { color: colors.text }]}
                          numberOfLines={1}
                        >
                          {formatLocalizedNumber(journal.monthSummary.episodesCompleted, locale)}
                        </Text>
                        <Text
                          style={{
                            color: colors.muted,
                            fontSize: typography.micro.fontSize,
                            lineHeight: typography.micro.lineHeight,
                          }}
                          numberOfLines={1}
                        >
                          {t('stats:journalEpisodes')}
                        </Text>
                      </View>

                      <View
                        style={[
                          styles.journalSummaryPill,
                          {
                            backgroundColor: colors.surface,
                            borderColor: highContrast ? colors.border : colors.borderSubtle,
                          },
                        ]}
                      >
                        <Text
                          style={[styles.journalSummaryNumber, { color: colors.text }]}
                          numberOfLines={1}
                        >
                          {formatLocalizedNumber(journal.monthSummary.chaptersCompleted, locale)}
                        </Text>
                        <Text
                          style={{
                            color: colors.muted,
                            fontSize: typography.micro.fontSize,
                            lineHeight: typography.micro.lineHeight,
                          }}
                          numberOfLines={1}
                        >
                          {t('stats:journalChapters')}
                        </Text>
                      </View>

                      <View
                        style={[
                          styles.journalSummaryPill,
                          {
                            backgroundColor: colors.surface,
                            borderColor: highContrast ? colors.border : colors.borderSubtle,
                          },
                        ]}
                      >
                        <Text
                          style={[styles.journalSummaryNumber, { color: colors.text }]}
                          numberOfLines={1}
                        >
                          {formatLocalizedNumber(journal.monthSummary.titlesCompleted, locale)}
                        </Text>
                        <Text
                          style={{
                            color: colors.muted,
                            fontSize: typography.micro.fontSize,
                            lineHeight: typography.micro.lineHeight,
                          }}
                          numberOfLines={1}
                        >
                          {t('stats:journalTitlesCompleted')}
                        </Text>
                      </View>
                    </View>

                    <View
                      accessibilityLabel={t('stats:journalCalendarLabel', {
                        month: formatMonthLabel(journal.monthSummary.monthKey, locale),
                      })}
                      style={styles.calendarWrap}
                      testID="stats-journal-calendar"
                    >
                      <View style={styles.calendarWeekRow}>
                        {weekdayLabels.map((label, index) => (
                          <View key={`${label}-${index}`} style={styles.calendarWeekdayCell}>
                            <Text
                              style={{
                                color: colors.muted,
                                fontSize: 10,
                                lineHeight: 14,
                                fontWeight: '600',
                                textAlign: 'center',
                              }}
                              numberOfLines={1}
                            >
                              {label}
                            </Text>
                          </View>
                        ))}
                      </View>

                      {calendarWeeks.map((week, weekIndex) => (
                        <View key={`week-${weekIndex}`} style={styles.calendarWeekRow}>
                          {week.map((day, dayIndex) => {
                            if (day === null) {
                              return (
                                <View
                                  key={`empty-${weekIndex}-${dayIndex}`}
                                  style={styles.calendarDaySpacer}
                                />
                              );
                            }
                            const isActive = day.count > 0;
                            const isSelected = selectedDateKey === day.dateKey;
                            const formattedDate = formatLocalizedDate(
                              `${day.dateKey}T12:00:00.000Z`,
                              locale,
                            );
                            const a11yLabel = isActive
                              ? t('stats:journalDayActiveAccessibility', {
                                  date: formattedDate,
                                  movies: formatLocalizedNumber(day.movies, locale),
                                  episodes: formatLocalizedNumber(day.episodes, locale),
                                  chapters: formatLocalizedNumber(day.chapters, locale),
                                })
                              : t('stats:journalDayEmptyAccessibility', {
                                  date: formattedDate,
                                });

                            return (
                              <Pressable
                                key={day.dateKey}
                                onPress={() =>
                                  setSelectedDateKey((prev) =>
                                    prev === day.dateKey ? null : day.dateKey,
                                  )
                                }
                                accessibilityRole="button"
                                accessibilityLabel={a11yLabel}
                                accessibilityState={{ selected: isSelected }}
                                style={[
                                  styles.calendarDayCell,
                                  {
                                    backgroundColor: isActive
                                      ? colors.accentSoft
                                      : colors.surface,
                                    borderColor: isSelected
                                      ? colors.focus
                                      : isActive
                                        ? highContrast
                                          ? colors.focus
                                          : colors.accentSoftBorder
                                        : highContrast
                                          ? colors.border
                                          : colors.borderSubtle,
                                    borderWidth: isSelected || highContrast ? 1.5 : 1,
                                  },
                                ]}
                              >
                                <Text
                                  style={{
                                    color: isActive ? colors.accentText : colors.muted,
                                    fontSize: 11,
                                    lineHeight: 14,
                                    fontWeight: isActive ? '700' : '500',
                                    fontVariant: ['tabular-nums'],
                                  }}
                                >
                                  {formatLocalizedNumber(day.dayOfMonth, locale)}
                                </Text>
                                {isActive ? (
                                  <Text
                                    style={{
                                      color: colors.accentText,
                                      fontSize: 9,
                                      lineHeight: 11,
                                      fontWeight: '700',
                                      fontVariant: ['tabular-nums'],
                                    }}
                                    numberOfLines={1}
                                  >
                                    {formatLocalizedNumber(day.count, locale)}
                                  </Text>
                                ) : null}
                              </Pressable>
                            );
                          })}
                        </View>
                      ))}
                    </View>

                    {selectedDayRecord !== null ? (
                      <View
                        style={[
                          styles.selectedDayBanner,
                          {
                            backgroundColor: colors.surface,
                            borderColor: highContrast ? colors.border : colors.borderSubtle,
                          },
                        ]}
                        testID="stats-journal-selected-day"
                      >
                        <Text
                          style={{
                            color: colors.text,
                            fontSize: typography.micro.fontSize,
                            lineHeight: typography.micro.lineHeight,
                            fontWeight: '600',
                          }}
                        >
                          {selectedDayRecord.count > 0
                            ? t('stats:journalDaySummaryActive', {
                                date: formatLocalizedDate(
                                  `${selectedDayRecord.dateKey}T12:00:00.000Z`,
                                  locale,
                                ),
                                movies: formatLocalizedNumber(selectedDayRecord.movies, locale),
                                episodes: formatLocalizedNumber(selectedDayRecord.episodes, locale),
                                chapters: formatLocalizedNumber(selectedDayRecord.chapters, locale),
                              })
                            : t('stats:journalDaySummaryEmpty', {
                                date: formatLocalizedDate(
                                  `${selectedDayRecord.dateKey}T12:00:00.000Z`,
                                  locale,
                                ),
                              })}
                        </Text>
                      </View>
                    ) : null}

                    {journal.monthSummary.totalActions === 0 ? (
                      <EmptyState
                        iconName="calendar-outline"
                        title={t('stats:journalMonthEmptyTitle', {
                          month: formatMonthLabel(journal.monthSummary.monthKey, locale),
                        })}
                        description={t('stats:journalMonthEmptyDescription')}
                        style={styles.compactEmptyState}
                        testID="stats-journal-empty"
                      />
                    ) : null}
                  </View>

                  <View style={[styles.cardPanel, cardBaseStyle]} testID="stats-yearly-report">
                    <View style={styles.yearHeaderRow}>
                      <Text
                        style={{
                          color: colors.text,
                          fontSize: typography.caption.fontSize + 1,
                          lineHeight: typography.caption.lineHeight,
                          fontWeight: '700',
                        }}
                      >
                        {t('stats:yearlyReportTitle', { year: journal.yearReport.year })}
                      </Text>
                      <Text
                        style={{
                          color: colors.muted,
                          fontSize: typography.micro.fontSize,
                          lineHeight: typography.micro.lineHeight,
                        }}
                      >
                        {t('stats:yearlyReportMeta', {
                          count: journal.yearReport.totalActiveDays,
                        })}
                      </Text>
                    </View>

                    {journal.yearReport.totalActiveDays === 0 ? (
                      <Text
                        style={{
                          color: colors.muted,
                          fontSize: typography.micro.fontSize,
                          lineHeight: typography.micro.lineHeight,
                        }}
                      >
                        {t('stats:yearlyReportEmpty', { year: journal.yearReport.year })}
                      </Text>
                    ) : (
                      <>
                        <View style={styles.yearBarsRow}>
                          {journal.yearReport.months.map((month) => {
                            const heightPercent =
                              maxYearMonthActions > 0
                                ? Math.round((month.actions / maxYearMonthActions) * 100)
                                : 0;
                            const isCurrentSelected =
                              month.monthKey === journal.monthSummary.monthKey;
                            const barHeight =
                              month.actions > 0 ? Math.max(8, Math.round((heightPercent / 100) * 52)) : 3;
                            const shortLabel = formatShortMonthOnly(
                              journal.yearReport.year,
                              month.monthIndex,
                              locale,
                            );
                            return (
                              <Pressable
                                key={month.monthKey}
                                onPress={() => setSelectedMonthKey(month.monthKey)}
                                accessibilityRole="button"
                                accessibilityLabel={t('stats:yearlyMonthBarAccessibility', {
                                  month: formatMonthLabel(month.monthKey, locale),
                                  count: month.actions,
                                })}
                                accessibilityState={{ selected: isCurrentSelected }}
                                style={styles.yearBarCol}
                              >
                                <View style={styles.yearBarTrack}>
                                  <View
                                    style={{
                                      width: '100%',
                                      height: barHeight,
                                      borderRadius: 4,
                                      backgroundColor:
                                        month.actions === 0
                                          ? colors.progressTrack
                                          : isCurrentSelected
                                            ? colors.accent
                                            : colors.accentText,
                                    }}
                                  />
                                </View>
                                <Text
                                  style={{
                                    color: isCurrentSelected ? colors.accentText : colors.muted,
                                    fontSize: 9,
                                    lineHeight: 12,
                                    fontWeight: isCurrentSelected ? '700' : '500',
                                  }}
                                  numberOfLines={1}
                                >
                                  {shortLabel.slice(0, 3)}
                                </Text>
                              </Pressable>
                            );
                          })}
                        </View>

                        <View style={{ gap: 8 }}>
                          {(
                            [
                              {
                                key: 'movies',
                                label: t('stats:journalMovies'),
                                value: journal.yearReport.totalMovies,
                                color: colors.chartColors[0],
                              },
                              {
                                key: 'episodes',
                                label: t('stats:journalEpisodes'),
                                value: journal.yearReport.totalEpisodes,
                                color: colors.chartColors[1],
                              },
                              {
                                key: 'chapters',
                                label: t('stats:journalChapters'),
                                value: journal.yearReport.totalChapters,
                                color: colors.chartColors[2],
                              },
                            ] as const
                          ).map((row) => {
                            const percent =
                              maxYearCategoryTotal > 0
                                ? Math.round((row.value / maxYearCategoryTotal) * 100)
                                : 0;
                            return (
                              <View key={row.key} style={styles.chartRow}>
                                <Text
                                  style={{
                                    width: 68,
                                    color: colors.text,
                                    fontSize: typography.micro.fontSize,
                                    lineHeight: typography.micro.lineHeight,
                                  }}
                                  numberOfLines={1}
                                >
                                  {row.label}
                                </Text>
                                <View style={styles.chartBarWrap}>
                                  <ProgressBar
                                    value={percent}
                                    color={row.color}
                                    accessibilityLabel={row.label}
                                  />
                                </View>
                                <Text
                                  style={{
                                    minWidth: 30,
                                    textAlign: 'right',
                                    color: colors.text,
                                    fontSize: typography.micro.fontSize,
                                    fontWeight: '700',
                                    fontVariant: ['tabular-nums'],
                                  }}
                                >
                                  {formatLocalizedNumber(row.value, locale)}
                                </Text>
                              </View>
                            );
                          })}
                        </View>
                      </>
                    )}
                  </View>
                </>
              )}
            </View>

            <View style={{ gap: 11 }}>
              <SectionHeader title={t('stats:byKindSection')} />
              <View style={[styles.cardPanel, cardBaseStyle]}>
                {DISPLAY_MEDIA_KINDS.map((kind, idx) => {
                  const count = stats.countsByKind[kind];
                  const percent =
                    maxKindCount > 0 ? Math.round((count / maxKindCount) * 100) : 0;
                  const barColor = colors.chartColors[idx] ?? colors.accentText;
                  return (
                    <View key={kind} style={styles.chartRow}>
                      <Text
                        style={{
                          width: 66,
                          color: colors.text,
                          fontSize: typography.micro.fontSize,
                          lineHeight: typography.micro.lineHeight,
                        }}
                        numberOfLines={1}
                      >
                        {t(`common:mediaKinds.${kind}`)}
                      </Text>
                      <View style={styles.chartBarWrap}>
                        <ProgressBar
                          value={percent}
                          color={barColor}
                          accessibilityLabel={t(`common:mediaKinds.${kind}`)}
                        />
                      </View>
                      <Text
                        style={{
                          minWidth: 26,
                          textAlign: 'right',
                          color: colors.text,
                          fontSize: typography.micro.fontSize,
                          fontWeight: '700',
                          fontVariant: ['tabular-nums'],
                        }}
                      >
                        {formatLocalizedNumber(count, locale)}
                      </Text>
                    </View>
                  );
                })}
              </View>
            </View>

            <View style={{ gap: 11 }}>
              <SectionHeader title={t('stats:averageScoreSection')} />
              <View style={[styles.scoreCard, cardBaseStyle]}>
                <Ionicons name="star" size={19} color={colors.warning} />
                <Text
                  style={{
                    color: colors.text,
                    fontSize: 16,
                    lineHeight: 22,
                    fontWeight: '700',
                  }}
                >
                  {stats.averageScoreOutOfTen !== null
                    ? t('common:units.scoreOutOf', {
                        score: formatLocalizedNumber(stats.averageScoreOutOfTen, locale, {
                          maximumFractionDigits: 2,
                        }),
                        scale: formatLocalizedNumber(10, locale),
                      })
                    : t('stats:noScoreYet')}
                </Text>
                {stats.scoredCount > 0 ? (
                  <Text
                    style={{
                      color: colors.muted,
                      fontSize: typography.micro.fontSize,
                      lineHeight: typography.micro.lineHeight,
                    }}
                  >
                    {t('stats:ratingCount', { count: stats.scoredCount })}
                  </Text>
                ) : null}
              </View>
            </View>

            <View style={{ gap: 4 }}>
              <Text
                style={{
                  color: colors.muted,
                  fontSize: typography.micro.fontSize,
                  lineHeight: typography.micro.lineHeight,
                }}
              >
                {t('stats:unknownRuntimeNote')}
              </Text>
              <Text
                style={{
                  color: colors.muted,
                  fontSize: typography.micro.fontSize,
                  lineHeight: typography.micro.lineHeight,
                }}
              >
                {t('stats:readingTimeNote')}
              </Text>
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
  },
  heroPanel: {
    borderRadius: 15,
    padding: 15,
    gap: 5,
  },
  heroDurationLine: {
    marginVertical: 2,
  },
  heroNumber: {
    fontSize: 42,
    lineHeight: 44,
    fontWeight: '700',
    letterSpacing: -1.8,
    fontVariant: ['tabular-nums'],
  },
  heroUnit: {
    fontSize: 13,
    fontWeight: '600',
  },
  metricRow: {
    flexDirection: 'row',
    gap: 10,
  },
  metricCard: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  metricValue: {
    fontSize: 22,
    lineHeight: 24,
    fontWeight: '700',
    letterSpacing: -0.6,
    fontVariant: ['tabular-nums'],
    marginTop: 2,
  },
  cardPanel: {
    padding: 13,
    gap: 10,
  },
  compactEmptyState: {
    minHeight: 132,
    padding: 8,
  },
  goalActionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  goalActionBtn: {
    flex: 1,
  },
  goalItem: {
    gap: 6,
  },
  goalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  goalTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  monthNavRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  journalSummaryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  journalSummaryPill: {
    flexBasis: '47%',
    flexGrow: 1,
    borderWidth: 1,
    borderRadius: 11,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 2,
  },
  journalSummaryNumber: {
    fontSize: 18,
    lineHeight: 20,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  calendarWrap: {
    gap: 5,
  },
  calendarWeekRow: {
    flexDirection: 'row',
    gap: 4,
  },
  calendarWeekdayCell: {
    flex: 1,
    alignItems: 'center',
    paddingBottom: 2,
  },
  calendarDaySpacer: {
    flex: 1,
    minHeight: 40,
  },
  calendarDayCell: {
    flex: 1,
    minHeight: 40,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 3,
    gap: 1,
  },
  selectedDayBanner: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  yearHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  yearBarsRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 4,
    paddingTop: 4,
  },
  yearBarCol: {
    flex: 1,
    minHeight: 68,
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 4,
  },
  yearBarTrack: {
    width: '100%',
    height: 52,
    justifyContent: 'flex-end',
  },
  chartRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  chartBarWrap: {
    flex: 1,
    minWidth: 0,
  },
  scoreCard: {
    padding: 13,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
});
