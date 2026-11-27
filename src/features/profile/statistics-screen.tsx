import { Ionicons } from '@expo/vector-icons';
import type { ReactElement } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { HeadBar } from '@/components/head-bar';
import { ErrorBanner, ProgressBar, SectionHeader, Skeleton } from '@/components/ui';
import { useAuthStore } from '@/features/auth';
import { useLibrary } from '@/features/library';
import { useProfileStats } from '@/features/stats';
import { formatDurationMinutes, formatLocalizedNumber } from '@/i18n';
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

export interface StatisticsScreenProps {
  readonly onBack?: () => void;
}

export function StatisticsScreen({ onBack }: StatisticsScreenProps): ReactElement {
  const { t, i18n } = useTranslation(['stats', 'settings', 'common']);
  const { colors, radii, spacing, typography, highContrast } = useTheme();
  const locale = resolveUiLocale(i18n.language);
  const activeScopeId = useAuthStore((state) => state.activeScopeId);

  const { entries, unitProgress, pendingOutboxCount, isLoading } = useLibrary(activeScopeId);
  const stats = useProfileStats(entries, unitProgress, {
    includePending: true,
    pendingOutboxCount,
  });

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
