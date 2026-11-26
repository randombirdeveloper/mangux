import type { ReactElement } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { HeadBar } from '@/components/head-bar';
import { MediaCard } from '@/components/media-card';
import { Badge, EmptyState, Skeleton } from '@/components/ui';
import { formatDurationMinutes, formatLocalizedDate, formatLocalizedNumber } from '@/i18n';
import { useTheme } from '@/theme';
import type { UiLanguage } from '@/types';

import { usePublicProfile } from './use-profile';

function resolveUiLocale(language: string): UiLanguage {
  return language.startsWith('tr') ? 'tr' : 'en';
}

function getInitials(displayName: string): string {
  const parts = displayName.trim().split(/\s+/).filter((part) => part.length > 0);
  if (parts.length === 0) {
    return 'M';
  }
  const first = parts[0]?.[0] ?? 'M';
  const second = parts.length > 1 ? (parts[1]?.[0] ?? '') : '';
  return `${first}${second}`.toUpperCase();
}

export interface PublicProfileScreenProps {
  readonly handle: string;
  readonly onOpenInApp?: () => void;
  readonly onBack?: () => void;
}

export function PublicProfileScreen({
  handle,
  onOpenInApp,
  onBack,
}: PublicProfileScreenProps): ReactElement {
  const { t, i18n } = useTranslation(['profile', 'stats', 'navigation', 'common', 'legal']);
  const { colors, radii, spacing, typography, highContrast } = useTheme();
  const locale = resolveUiLocale(i18n.language);

  const { result, isLoading } = usePublicProfile(handle);

  return (
    <View style={[styles.container, { backgroundColor: colors.surface }]}>
      <HeadBar
        title={t('navigation:screens.publicProfile')}
        showBack={onBack !== undefined}
        {...(onBack !== undefined ? { onBack } : {})}
      />

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { padding: spacing.md, gap: spacing.md },
        ]}
      >
        {isLoading ? (
          <View style={{ gap: spacing.sm }}>
            <Skeleton width="100%" height={120} radius={radii.lg} />
            <Skeleton width="100%" height={140} radius={radii.lg} />
          </View>
        ) : result === null || result.status === 'unavailable' ? (
          <EmptyState
            title={t('profile:publicView.unavailableTitle')}
            description={t('profile:publicView.unavailableBody')}
            {...(onOpenInApp !== undefined
              ? {
                  primaryAction: {
                    label: t('profile:publicView.openInApp'),
                    onPress: onOpenInApp,
                  },
                }
              : {})}
            testID="public-profile-unavailable"
          />
        ) : (
          <View style={{ gap: spacing.md }} testID="public-profile-available">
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
              <View style={[styles.identityRow, { gap: spacing.md }]}>
                <View
                  style={[
                    styles.avatarFallback,
                    {
                      backgroundColor: colors.accent,
                      borderRadius: radii.pill,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: colors.onAccent,
                      fontSize: typography.title.fontSize,
                      fontWeight: typography.title.fontWeight,
                    }}
                  >
                    {getInitials(result.profile.displayName)}
                  </Text>
                </View>

                <View style={styles.identityMeta}>
                  <Text
                    style={{
                      color: colors.text,
                      fontSize: typography.title.fontSize,
                      fontWeight: typography.title.fontWeight,
                    }}
                  >
                    {result.profile.displayName}
                  </Text>
                  <Text style={{ color: colors.muted, fontSize: typography.body.fontSize }}>
                    {`@${result.profile.handle}`}
                  </Text>
                </View>
                <Badge label={t('common:badges.public')} tone="success" />
              </View>

              {result.profile.bio !== null ? (
                <Text
                  style={{
                    color: colors.text,
                    fontSize: typography.body.fontSize,
                    lineHeight: typography.body.lineHeight,
                  }}
                >
                  {result.profile.bio}
                </Text>
              ) : null}

              <Text style={{ color: colors.muted, fontSize: typography.caption.fontSize }}>
                {t('profile:publicView.updatedAt', {
                  date: formatLocalizedDate(result.profile.updatedAt, locale),
                })}
              </Text>
            </View>

            {result.profile.showStats && result.profile.stats !== null ? (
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
                testID="public-profile-stats"
              >
                <Text
                  style={{
                    color: colors.text,
                    fontSize: typography.subtitle.fontSize,
                    fontWeight: typography.subtitle.fontWeight,
                  }}
                >
                  {t('stats:overviewHeading')}
                </Text>

                <View style={[styles.statGrid, { gap: spacing.sm }]}>
                  <View style={styles.statCell}>
                    <Text
                      style={{
                        color: colors.text,
                        fontSize: typography.title.fontSize,
                        fontWeight: typography.title.fontWeight,
                      }}
                    >
                      {formatDurationMinutes(result.profile.stats.totalWatchMinutes, locale)}
                    </Text>
                    <Text style={{ color: colors.muted, fontSize: typography.caption.fontSize }}>
                      {t('stats:watchTime')}
                    </Text>
                  </View>

                  <View style={styles.statCell}>
                    <Text
                      style={{
                        color: colors.text,
                        fontSize: typography.title.fontSize,
                        fontWeight: typography.title.fontWeight,
                      }}
                    >
                      {formatLocalizedNumber(result.profile.stats.completedMovies, locale)}
                    </Text>
                    <Text style={{ color: colors.muted, fontSize: typography.caption.fontSize }}>
                      {t('stats:completedMovies')}
                    </Text>
                  </View>

                  <View style={styles.statCell}>
                    <Text
                      style={{
                        color: colors.text,
                        fontSize: typography.title.fontSize,
                        fontWeight: typography.title.fontWeight,
                      }}
                    >
                      {formatLocalizedNumber(result.profile.stats.completedEpisodes, locale)}
                    </Text>
                    <Text style={{ color: colors.muted, fontSize: typography.caption.fontSize }}>
                      {t('stats:completedEpisodes')}
                    </Text>
                  </View>

                  <View style={styles.statCell}>
                    <Text
                      style={{
                        color: colors.text,
                        fontSize: typography.title.fontSize,
                        fontWeight: typography.title.fontWeight,
                      }}
                    >
                      {formatLocalizedNumber(result.profile.stats.chaptersRead, locale)}
                    </Text>
                    <Text style={{ color: colors.muted, fontSize: typography.caption.fontSize }}>
                      {t('stats:chaptersRead')}
                    </Text>
                  </View>
                </View>
              </View>
            ) : null}

            {result.profile.showShowcase && result.profile.showcaseItems.length > 0 ? (
              <View style={{ gap: spacing.sm }} testID="public-profile-showcase">
                <Text
                  style={{
                    color: colors.text,
                    fontSize: typography.subtitle.fontSize,
                    fontWeight: typography.subtitle.fontWeight,
                  }}
                >
                  {t('profile:showcase.title')}
                </Text>
                {result.profile.showcaseItems.map((item) => (
                  <MediaCard
                    key={item.mediaId}
                    id={item.mediaId}
                    title={item.title}
                    kind={item.kind}
                    posterUrl={item.posterUrl}
                    layout="horizontal"
                  />
                ))}
              </View>
            ) : null}

            {result.profile.attributions.length > 0 ? (
              <View style={{ gap: spacing.xxs }}>
                {result.profile.attributions.map((notice) => (
                  <Text
                    key={notice}
                    style={{
                      color: colors.muted,
                      fontSize: typography.caption.fontSize,
                      lineHeight: typography.caption.lineHeight,
                    }}
                  >
                    {notice}
                  </Text>
                ))}
              </View>
            ) : null}

            <Text
              style={{
                color: colors.muted,
                fontSize: typography.caption.fontSize,
                lineHeight: typography.caption.lineHeight,
              }}
            >
              {t('legal:publicProfileIndexingNotice')}
            </Text>
          </View>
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
  identityRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatarFallback: {
    width: 56,
    height: 56,
    alignItems: 'center',
    justifyContent: 'center',
  },
  identityMeta: {
    flex: 1,
    gap: 2,
  },
  statGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  statCell: {
    minWidth: 100,
    flex: 1,
    gap: 2,
  },
});
