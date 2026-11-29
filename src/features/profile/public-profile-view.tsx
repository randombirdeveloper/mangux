import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { useEffect, useState, type ReactElement } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { MediaCard } from '@/components/media-card';
import { Badge, ErrorBanner, ScrimGradient, SectionHeader } from '@/components/ui';
import { formatDurationMinutes, formatLocalizedDate, formatLocalizedNumber } from '@/i18n';
import { resolveCatalogImageSource } from '@/lib/media/catalog-image-source';
import { isPressableHovered, useTheme } from '@/theme';
import type { MediaKind, PublicProfileSummary, UiLanguage } from '@/types';

import { MAX_PINNED_TIER_BOARDS, MAX_SHOWCASE_ITEMS } from './types';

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

function getInitials(displayName: string): string {
  const parts = displayName
    .trim()
    .split(/\s+/)
    .filter((part) => part.length > 0);
  if (parts.length === 0) {
    return 'M';
  }
  const first = parts[0]?.[0] ?? 'M';
  const second = parts.length > 1 ? (parts[1]?.[0] ?? '') : '';
  return `${first}${second}`.toUpperCase();
}

export interface PublicProfileViewProps {
  readonly profile: PublicProfileSummary;
  readonly showPreviewNotice?: boolean | undefined;
  readonly onOpenPublicTierBoard?: ((kind: 'list' | 'template', shareId: string) => void) | undefined;
  readonly testID?: string | undefined;
}

export function PublicProfileView({
  profile,
  showPreviewNotice = false,
  onOpenPublicTierBoard,
  testID,
}: PublicProfileViewProps): ReactElement {
  const { t, i18n } = useTranslation(['profile', 'stats', 'common', 'legal', 'tierLists']);
  const { colors, spacing, typography, highContrast, reduceMotion } = useTheme();
  const locale = resolveUiLocale(i18n.language);
  const [avatarError, setAvatarError] = useState(false);
  const [heroArtError, setHeroArtError] = useState(false);

  useEffect(() => {
    setAvatarError(false);
  }, [profile.avatarUrl]);

  const hasAvatar = profile.avatarUrl !== null && profile.avatarUrl.length > 0 && !avatarError;
  const visibleShowcase = profile.showcaseItems.slice(0, MAX_SHOWCASE_ITEMS);
  const heroPosterUrl = visibleShowcase[0]?.posterUrl ?? null;

  useEffect(() => {
    setHeroArtError(false);
  }, [heroPosterUrl]);

  const visiblePinnedTierBoards = (profile.pinnedTierBoards ?? []).slice(0, MAX_PINNED_TIER_BOARDS);
  const stats = profile.showStats ? profile.stats : null;
  const coveragePercent =
    stats !== null ? Math.round(stats.watchRuntimeCoverageRatio * 100) : 0;

  const metricCardStyle = {
    backgroundColor: colors.surfaceRaised,
    borderColor: highContrast ? colors.border : colors.borderSubtle,
    borderWidth: highContrast ? 2 : 1,
    borderRadius: 15,
    paddingHorizontal: 11,
    paddingVertical: 10,
    minHeight: 75,
  };

  return (
    <View style={{ gap: 20 }} testID={testID}>
      {showPreviewNotice ? (
        <ErrorBanner
          message={t('profile:previewNotice')}
          tone="info"
          testID="profile-preview-notice"
        />
      ) : null}

      <View
        style={[
          styles.profileHero,
          {
            backgroundColor: colors.metricPanelBg,
            borderColor: highContrast ? colors.border : colors.metricPanelBorder,
            borderWidth: highContrast ? 2 : 1,
          },
        ]}
      >
        {heroPosterUrl !== null && heroPosterUrl.length > 0 && !heroArtError ? (
          <>
            <Image
              source={resolveCatalogImageSource(heroPosterUrl)}
              style={[StyleSheet.absoluteFill, { opacity: 0.42 }]}
              contentFit="cover"
              cachePolicy="none"
              onError={() => setHeroArtError(true)}
              accessibilityElementsHidden
            />
            <ScrimGradient variant="card" surfaceColor={colors.metricPanelBg} />
          </>
        ) : null}

        <View style={styles.heroTopRow}>
          <Badge
            label={t('common:badges.public')}
            iconName="globe-outline"
            tone="overlay"
          />
        </View>

        <View style={styles.heroIdentityRow}>
          {hasAvatar && profile.avatarUrl !== null ? (
            <View
              style={[
                styles.avatarBox,
                {
                  backgroundColor: colors.surfaceOverlay,
                  borderColor: colors.accentSoftBorder,
                  borderWidth: 2,
                },
              ]}
            >
              <Image
                source={{ uri: profile.avatarUrl }}
                style={StyleSheet.absoluteFill}
                contentFit="cover"
                cachePolicy="memory-disk"
                onError={() => setAvatarError(true)}
                accessibilityLabel={profile.displayName}
              />
            </View>
          ) : (
            <View
              style={[
                styles.avatarBox,
                {
                  backgroundColor: colors.accentSoft,
                  borderColor: colors.accentSoftBorder,
                  borderWidth: 2,
                },
              ]}
            >
              <Text
                style={{
                  color: colors.accentText,
                  fontSize: 20,
                  fontWeight: '800',
                  letterSpacing: -0.6,
                }}
              >
                {getInitials(profile.displayName)}
              </Text>
            </View>
          )}

          <View style={styles.identityMeta}>
            <Text
              style={{
                color: colors.text,
                fontSize: 30,
                lineHeight: 34,
                fontWeight: '700',
                letterSpacing: -1.1,
              }}
              numberOfLines={1}
            >
              {profile.displayName}
            </Text>
            <Text
              style={{
                color: colors.muted,
                fontSize: typography.micro.fontSize,
                lineHeight: typography.micro.lineHeight,
              }}
              numberOfLines={1}
            >
              {`@${profile.handle}`}
            </Text>
          </View>
        </View>

        {profile.bio !== null && profile.bio.trim().length > 0 ? (
          <Text
            style={{
              color: colors.muted,
              fontSize: typography.caption.fontSize,
              lineHeight: typography.caption.lineHeight,
              marginTop: 10,
            }}
          >
            {profile.bio}
          </Text>
        ) : null}

        <Text
          style={{
            color: colors.muted,
            fontSize: typography.micro.fontSize,
            lineHeight: typography.micro.lineHeight,
            marginTop: 8,
          }}
        >
          {t('profile:publicView.updatedAt', {
            date: formatLocalizedDate(profile.updatedAt, locale),
          })}
        </Text>
      </View>

      {stats !== null ? (
        <View style={{ gap: 11 }} testID="public-profile-stats">
          <SectionHeader title={t('profile:summarySection')} />

          <View style={styles.splitRow}>
            <View style={[styles.metricCard, metricCardStyle]}>
              <Ionicons name="time-outline" size={19} color={colors.accentText} />
              <Text style={[styles.metricValue, { color: colors.text }]} numberOfLines={1}>
                {formatDurationMinutes(stats.totalWatchMinutes, locale)}
              </Text>
              <Text
                style={{
                  color: colors.muted,
                  fontSize: typography.micro.fontSize,
                  lineHeight: typography.micro.lineHeight,
                }}
                numberOfLines={1}
              >
                {t('stats:watchTime')}
              </Text>
            </View>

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
                {t('stats:chaptersRead')}
              </Text>
            </View>
          </View>

          <View
            style={[
              styles.detailsCard,
              {
                backgroundColor: colors.surfaceRaised,
                borderColor: highContrast ? colors.border : colors.borderSubtle,
                borderWidth: highContrast ? 2 : 1,
              },
            ]}
          >
            <View style={styles.extraStatsRow}>
              <View style={styles.extraStatCell}>
                <Text style={{ color: colors.text, fontSize: 16, fontWeight: '700' }}>
                  {formatLocalizedNumber(stats.completedMovies, locale)}
                </Text>
                <Text style={{ color: colors.muted, fontSize: typography.micro.fontSize }}>
                  {t('stats:moviesLabel')}
                </Text>
              </View>
              <View style={styles.extraStatCell}>
                <Text style={{ color: colors.text, fontSize: 16, fontWeight: '700' }}>
                  {formatLocalizedNumber(stats.completedEpisodes, locale)}
                </Text>
                <Text style={{ color: colors.muted, fontSize: typography.micro.fontSize }}>
                  {t('stats:episodesLabel')}
                </Text>
              </View>
              <View style={styles.extraStatCell}>
                <Text style={{ color: colors.text, fontSize: 16, fontWeight: '700' }}>
                  {formatLocalizedNumber(stats.volumesRead, locale)}
                </Text>
                <Text style={{ color: colors.muted, fontSize: typography.micro.fontSize }}>
                  {t('stats:volumesLabel')}
                </Text>
              </View>
              {stats.averageScoreOutOfTen !== null ? (
                <View style={styles.extraStatCell}>
                  <Text style={{ color: colors.text, fontSize: 16, fontWeight: '700' }}>
                    {t('common:units.scoreOutOf', {
                      score: formatLocalizedNumber(stats.averageScoreOutOfTen, locale, {
                        maximumFractionDigits: 2,
                      }),
                      scale: formatLocalizedNumber(10, locale),
                    })}
                  </Text>
                  <Text style={{ color: colors.muted, fontSize: typography.micro.fontSize }}>
                    {t('stats:averageScore')}
                  </Text>
                </View>
              ) : null}
            </View>

            <View style={styles.kindGrid}>
              {DISPLAY_MEDIA_KINDS.map((kind) => (
                <View key={kind} style={styles.kindChip}>
                  <Text style={{ color: colors.muted, fontSize: typography.micro.fontSize }}>
                    {t(`common:mediaKinds.${kind}`)}
                  </Text>
                  <Text
                    style={{
                      color: colors.text,
                      fontSize: typography.micro.fontSize,
                      fontWeight: '700',
                    }}
                  >
                    {formatLocalizedNumber(stats.countsByKind[kind] ?? 0, locale)}
                  </Text>
                </View>
              ))}
            </View>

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
        </View>
      ) : null}

      {profile.showShowcase ? (
        <View style={{ gap: 11 }} testID="public-profile-showcase">
          <SectionHeader title={t('profile:showcase.title')} />
          {visibleShowcase.length === 0 ? (
            <View
              style={[
                styles.emptyCard,
                {
                  backgroundColor: colors.surfaceRaised,
                  borderColor: highContrast ? colors.border : colors.borderSubtle,
                  borderWidth: highContrast ? 2 : 1,
                },
              ]}
            >
              <Text style={{ color: colors.muted, fontSize: typography.caption.fontSize }}>
                {t('profile:showcase.empty')}
              </Text>
            </View>
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.showcaseShelf}
            >
              {visibleShowcase.map((item) => (
                <MediaCard
                  key={item.mediaId}
                  id={item.mediaId}
                  title={item.title}
                  kind={item.kind}
                  posterUrl={item.posterUrl}
                  noStoreImage
                  layout="vertical"
                  width={104}
                  showRatingBadge={false}
                />
              ))}
            </ScrollView>
          )}
        </View>
      ) : null}

      {visiblePinnedTierBoards.length > 0 ? (
        <View style={{ gap: 11 }} testID="public-profile-pinned-tier-boards">
          <SectionHeader title={t('tierLists:integration.profilePinsTitle')} />
          <View style={{ gap: 10 }}>
            {visiblePinnedTierBoards.map((board) => (
              <Pressable
                key={board.shareId}
                disabled={onOpenPublicTierBoard === undefined}
                onPress={() => onOpenPublicTierBoard?.(board.kind, board.shareId)}
                accessibilityRole="button"
                testID={`public-profile-pinned-tier-${board.shareId}`}
                style={(state) => {
                  const hovered = onOpenPublicTierBoard !== undefined && isPressableHovered(state);
                  return [
                    styles.boardCard,
                    {
                      backgroundColor: hovered ? colors.surfaceOverlay : colors.surfaceRaised,
                      borderColor: hovered
                        ? colors.borderHover
                        : highContrast
                          ? colors.border
                          : colors.borderSubtle,
                      borderWidth: highContrast ? 2 : 1,
                      opacity: state.pressed ? 0.88 : 1,
                      transform: reduceMotion ? undefined : [{ scale: hovered ? 1.005 : 1 }],
                    },
                  ];
                }}
              >
                <View style={styles.boardTitleRow}>
                  <Text
                    style={{
                      color: colors.text,
                      fontSize: 19,
                      lineHeight: 24,
                      fontWeight: '700',
                      letterSpacing: -0.5,
                      flex: 1,
                    }}
                    numberOfLines={1}
                  >
                    {board.title}
                  </Text>
                  <Ionicons name="open-outline" size={18} color={colors.muted} />
                </View>
                <View style={styles.boardMetaRow}>
                  <Badge
                    label={
                      board.kind === 'template'
                        ? t('tierLists:publicView.templateBadge')
                        : t('tierLists:hub.status.public')
                    }
                    iconName="globe-outline"
                    tone="neutral"
                  />
                </View>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}

      {profile.attributions.length > 0 ? (
        <View style={{ gap: spacing.xxs }}>
          {profile.attributions.map((notice) => (
            <Text
              key={notice}
              style={{
                color: colors.muted,
                fontSize: typography.micro.fontSize,
                lineHeight: typography.micro.lineHeight,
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
          fontSize: typography.micro.fontSize,
          lineHeight: typography.micro.lineHeight,
        }}
      >
        {t('legal:publicProfileIndexingNotice')}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  profileHero: {
    borderRadius: 17,
    padding: 13,
    overflow: 'hidden',
    position: 'relative',
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  heroIdentityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 42,
  },
  avatarBox: {
    width: 53,
    height: 53,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    flexShrink: 0,
  },
  identityMeta: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  splitRow: {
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
  detailsCard: {
    borderRadius: 15,
    padding: 13,
    gap: 10,
  },
  extraStatsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  extraStatCell: {
    minWidth: 96,
    flex: 1,
    gap: 2,
  },
  kindGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  kindChip: {
    minWidth: 92,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  emptyCard: {
    borderRadius: 15,
    padding: 13,
  },
  showcaseShelf: {
    flexDirection: 'row',
    gap: 10,
    paddingVertical: 2,
  },
  boardCard: {
    borderRadius: 15,
    padding: 12,
    gap: 7,
  },
  boardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  boardMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
});
