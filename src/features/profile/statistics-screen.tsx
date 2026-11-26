import type { ReactElement } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { HeadBar } from '@/components/head-bar';
import { Badge, ErrorBanner, Skeleton } from '@/components/ui';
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
  const { t, i18n } = useTranslation(['stats', 'common']);
  const { colors, radii, spacing, typography, highContrast } = useTheme();
  const locale = resolveUiLocale(i18n.language);
  const activeScopeId = useAuthStore((state) => state.activeScopeId);

  const { entries, unitProgress, pendingOutboxCount, isLoading } = useLibrary(activeScopeId);
  const stats = useProfileStats(entries, unitProgress, {
    includePending: true,
    pendingOutboxCount,
  });

  const coveragePercent = Math.round(stats.watchRuntimeCoverageRatio * 100);

  return (
    <View style={[styles.container, { backgroundColor: colors.surface }]}>
      <HeadBar
        title={t('stats:title')}
        showBack
        {...(onBack !== undefined ? { onBack } : {})}
      />

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { padding: spacing.md, gap: spacing.md },
        ]}
      >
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
                styles.card,
                {
                  backgroundColor: colors.surfaceRaised,
                  borderColor: colors.border,
                  borderWidth: highContrast ? 2 : 1,
                  borderRadius: radii.lg,
                  padding: spacing.md,
                  gap: spacing.xs,
                },
              ]}
              testID="stats-watch-time-card"
            >
              <Text
                style={{
                  color: colors.muted,
                  fontSize: typography.caption.fontSize,
                }}
              >
                {t('stats:watchTime')}
              </Text>
              <Text
                style={{
                  color: colors.text,
                  fontSize: typography.display.fontSize,
                  lineHeight: typography.display.lineHeight,
                  fontWeight: typography.display.fontWeight,
                }}
              >
                {formatDurationMinutes(stats.totalWatchMinutes, locale)}
              </Text>

              <View style={[styles.badgeRow, { gap: spacing.xs }]}>
                <Badge
                  label={t('stats:estimatedWatchTime', {
                    duration: formatDurationMinutes(stats.estimatedWatchMinutes, locale),
                  })}
                  tone={stats.estimatedWatchMinutes > 0 ? 'warning' : 'neutral'}
                />
                <Badge
                  label={t('stats:runtimeCoverage', {
                    percent: formatLocalizedNumber(coveragePercent, locale),
                  })}
                  tone="neutral"
                />
              </View>

              <Text
                style={{
                  color: colors.muted,
                  fontSize: typography.caption.fontSize,
                  lineHeight: typography.caption.lineHeight,
                }}
              >
                {t('stats:unknownRuntimeNote')}
              </Text>
            </View>

            <View style={[styles.metricGrid, { gap: spacing.sm }]}>
              <View
                style={[
                  styles.metricCard,
                  {
                    backgroundColor: colors.surfaceRaised,
                    borderColor: colors.border,
                    borderWidth: highContrast ? 2 : 1,
                    borderRadius: radii.md,
                    padding: spacing.md,
                    gap: spacing.xxs,
                  },
                ]}
              >
                <Text
                  style={{
                    color: colors.text,
                    fontSize: typography.title.fontSize,
                    fontWeight: typography.title.fontWeight,
                  }}
                >
                  {formatLocalizedNumber(stats.completedMovies, locale)}
                </Text>
                <Text style={{ color: colors.muted, fontSize: typography.caption.fontSize }}>
                  {t('stats:completedMovies')}
                </Text>
              </View>

              <View
                style={[
                  styles.metricCard,
                  {
                    backgroundColor: colors.surfaceRaised,
                    borderColor: colors.border,
                    borderWidth: highContrast ? 2 : 1,
                    borderRadius: radii.md,
                    padding: spacing.md,
                    gap: spacing.xxs,
                  },
                ]}
              >
                <Text
                  style={{
                    color: colors.text,
                    fontSize: typography.title.fontSize,
                    fontWeight: typography.title.fontWeight,
                  }}
                >
                  {formatLocalizedNumber(stats.completedEpisodes, locale)}
                </Text>
                <Text style={{ color: colors.muted, fontSize: typography.caption.fontSize }}>
                  {t('stats:completedEpisodes')}
                </Text>
              </View>

              <View
                style={[
                  styles.metricCard,
                  {
                    backgroundColor: colors.surfaceRaised,
                    borderColor: colors.border,
                    borderWidth: highContrast ? 2 : 1,
                    borderRadius: radii.md,
                    padding: spacing.md,
                    gap: spacing.xxs,
                  },
                ]}
              >
                <Text
                  style={{
                    color: colors.text,
                    fontSize: typography.title.fontSize,
                    fontWeight: typography.title.fontWeight,
                  }}
                >
                  {formatLocalizedNumber(stats.chaptersRead, locale)}
                </Text>
                <Text style={{ color: colors.muted, fontSize: typography.caption.fontSize }}>
                  {t('stats:chaptersRead')}
                </Text>
              </View>

              <View
                style={[
                  styles.metricCard,
                  {
                    backgroundColor: colors.surfaceRaised,
                    borderColor: colors.border,
                    borderWidth: highContrast ? 2 : 1,
                    borderRadius: radii.md,
                    padding: spacing.md,
                    gap: spacing.xxs,
                  },
                ]}
              >
                <Text
                  style={{
                    color: colors.text,
                    fontSize: typography.title.fontSize,
                    fontWeight: typography.title.fontWeight,
                  }}
                >
                  {formatLocalizedNumber(stats.volumesRead, locale)}
                </Text>
                <Text style={{ color: colors.muted, fontSize: typography.caption.fontSize }}>
                  {t('stats:volumesRead')}
                </Text>
              </View>
            </View>

            <Text
              style={{
                color: colors.muted,
                fontSize: typography.caption.fontSize,
                lineHeight: typography.caption.lineHeight,
              }}
            >
              {t('stats:readingTimeNote')}
            </Text>

            <View
              style={[
                styles.card,
                {
                  backgroundColor: colors.surfaceRaised,
                  borderColor: colors.border,
                  borderWidth: highContrast ? 2 : 1,
                  borderRadius: radii.lg,
                  padding: spacing.md,
                  gap: spacing.xs,
                },
              ]}
            >
              <Text style={{ color: colors.muted, fontSize: typography.caption.fontSize }}>
                {t('stats:averageScore')}
              </Text>
              <Text
                style={{
                  color: colors.text,
                  fontSize: typography.title.fontSize,
                  fontWeight: typography.title.fontWeight,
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
            </View>

            <View
              style={[
                styles.card,
                {
                  backgroundColor: colors.surfaceRaised,
                  borderColor: colors.border,
                  borderWidth: highContrast ? 2 : 1,
                  borderRadius: radii.lg,
                  padding: spacing.md,
                  gap: spacing.sm,
                },
              ]}
            >
              <Text
                style={{
                  color: colors.text,
                  fontSize: typography.subtitle.fontSize,
                  fontWeight: typography.subtitle.fontWeight,
                }}
              >
                {t('stats:byCategory')}
              </Text>

              {DISPLAY_MEDIA_KINDS.map((kind) => (
                <View key={kind} style={styles.categoryRow}>
                  <Text style={{ color: colors.text, fontSize: typography.body.fontSize }}>
                    {t(`common:mediaKinds.${kind}`)}
                  </Text>
                  <Text
                    style={{
                      color: colors.text,
                      fontSize: typography.bodyStrong.fontSize,
                      fontWeight: typography.bodyStrong.fontWeight,
                    }}
                  >
                    {formatLocalizedNumber(stats.countsByKind[kind], locale)}
                  </Text>
                </View>
              ))}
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
  card: {
    width: '100%',
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  metricGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  metricCard: {
    minWidth: '45%',
    flex: 1,
  },
  categoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
});
