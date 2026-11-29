import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { useState, type ReactElement } from 'react';
import {
  ActivityIndicator,
  FlatList,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { HeadBar } from '@/components/head-bar';
import { MediaCard } from '@/components/media-card';
import {
  Button,
  Chip,
  ChipRow,
  EmptyState,
  SectionHeader,
  type IoniconName,
} from '@/components/ui';
import { formatLocalizedDate, useLanguagePreferencesStore } from '@/i18n';
import { resolveCatalogImageSource } from '@/lib/media/catalog-image-source';
import { useTheme } from '@/theme';
import { resolveAppErrorTranslation, useCatalogRepository } from './catalog-context';
import { extractPersonInitials } from './detail/detail-presentation';
import { resolveMediaTitle } from './normalizer';
import type { PersonDetailsRequest } from './repository';
import { usePersonDetails } from './use-person-details';

type FilmographyFilter = 'all' | 'movie' | 'series';

interface PersonFactCandidate {
  readonly key: string;
  readonly iconName: IoniconName;
  readonly label: string;
  readonly value: string | null;
}

interface PersonFactItem extends PersonFactCandidate {
  readonly value: string;
}

const FILMOGRAPHY_FILTER_ICONS: Readonly<Record<FilmographyFilter, IoniconName>> = {
  all: 'grid-outline',
  movie: 'film-outline',
  series: 'tv-outline',
};

export interface PersonDetailScreenProps {
  readonly provider: PersonDetailsRequest['provider'];
  readonly personId: string;
  readonly onBack: () => void;
  readonly onOpenMedia: (mediaId: string) => void;
}

export function PersonDetailScreen({
  provider,
  personId,
  onBack,
  onOpenMedia,
}: PersonDetailScreenProps): ReactElement {
  const { t } = useTranslation(['catalog', 'common', 'errors', 'credits']);
  const { colors, radii, spacing, typography, highContrast, reduceMotion } = useTheme();
  const uiLanguage = useLanguagePreferencesStore((state) => state.uiLanguage);
  const contentLanguage = useLanguagePreferencesStore((state) => state.contentLanguage);
  const region = useLanguagePreferencesStore((state) => state.discoveryRegion);
  const repository = useCatalogRepository();
  const query = usePersonDetails(repository, {
    provider,
    personId,
    contentLanguage,
    region,
  });
  const { person } = query;
  const [filter, setFilter] = useState<FilmographyFilter>('all');
  const [imageFailed, setImageFailed] = useState(false);
  const { width } = useWindowDimensions();
  const contentWidth = Math.min(width, 960) - spacing.lg * 2;
  const columns = Math.max(1, Math.min(5, Math.floor(contentWidth / 150)));
  const cardWidth = Math.max(100, (contentWidth - spacing.sm * (columns - 1)) / columns);
  const credits = query.credits.filter(
    (credit) => filter === 'all' || credit.media.kind === filter,
  );
  const errorTranslation =
    query.appError !== null ? resolveAppErrorTranslation(query.appError) : null;
  const errorMessage =
    errorTranslation !== null
      ? errorTranslation.key === 'rateLimitedWithRetry'
        ? t('errors:rateLimitedWithRetry', {
            seconds: errorTranslation.seconds ?? 1,
          })
        : t(`errors:${errorTranslation.key}`)
      : null;
  const textStyle = {
    color: colors.text,
    fontSize: typography.body.fontSize,
    lineHeight: typography.body.lineHeight,
  };
  const mutedStyle = {
    color: colors.muted,
    fontSize: typography.caption.fontSize,
    lineHeight: typography.caption.lineHeight,
  };
  const factCandidates: readonly PersonFactCandidate[] =
    person !== null
      ? [
          {
            key: 'department',
            iconName: 'briefcase-outline',
            label: t('catalog:person.department'),
            value: person.department === 'Acting' ? t('catalog:person.acting') : person.department,
          },
          {
            key: 'birthday',
            iconName: 'calendar-outline',
            label: t('catalog:person.birthday'),
            value:
              person.birthday !== null
                ? formatLocalizedDate(`${person.birthday}T12:00:00`, uiLanguage)
                : null,
          },
          {
            key: 'deathday',
            iconName: 'calendar-clear-outline',
            label: t('catalog:person.deathday'),
            value:
              person.deathday !== null
                ? formatLocalizedDate(`${person.deathday}T12:00:00`, uiLanguage)
                : null,
          },
          {
            key: 'birthplace',
            iconName: 'location-outline',
            label: t('catalog:person.birthplace'),
            value: person.birthplace,
          },
          {
            key: 'alsoKnownAs',
            iconName: 'id-card-outline',
            label: t('catalog:person.alsoKnownAs'),
            value: person.alsoKnownAs.length > 0 ? person.alsoKnownAs.join(' · ') : null,
          },
        ]
      : [];
  const facts = factCandidates.filter((fact): fact is PersonFactItem => fact.value !== null);

  return (
    <View style={[styles.root, { backgroundColor: colors.surface }]} testID="person-detail-screen">
      <HeadBar title={t('catalog:person.title')} showBack onBack={onBack} />
      {query.isPending ? (
        <View
          style={styles.center}
          accessibilityLabel={t('catalog:person.loading')}
          accessibilityRole="progressbar"
        >
          <ActivityIndicator color={colors.accent} />
          <Text style={mutedStyle}>{t('catalog:person.loading')}</Text>
        </View>
      ) : person === null ? (
        <EmptyState
          title={t('catalog:person.unavailable')}
          description={errorMessage ?? t('catalog:person.noDetails')}
          primaryAction={
            query.appError?.retryable === true
              ? {
                  label: t('common:actions.retry'),
                  onPress: () => {
                    void query.refetch();
                  },
                }
              : { label: t('common:actions.back'), onPress: onBack }
          }
          testID="person-detail-error"
          style={styles.center}
        />
      ) : (
        <FlatList
          key={columns}
          data={credits}
          numColumns={columns}
          keyExtractor={(credit) => credit.media.id}
          style={styles.list}
          contentContainerStyle={{
            width: '100%',
            maxWidth: 960,
            alignSelf: 'center',
            padding: spacing.lg,
            gap: spacing.sm,
          }}
          columnWrapperStyle={columns > 1 ? { gap: spacing.sm } : undefined}
          initialNumToRender={12}
          ListHeaderComponent={
            <View style={{ gap: spacing.lg, paddingBottom: spacing.md }}>
              <View style={[styles.hero, { gap: spacing.md }]}>
                <View
                  style={{
                    width: 120,
                    height: 160,
                    borderRadius: radii.md,
                    overflow: 'hidden',
                    backgroundColor: colors.surfaceRaised,
                    borderColor: colors.border,
                    borderWidth: highContrast ? 2 : 1,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {person.profileUrl !== null && !imageFailed ? (
                    <Image
                      key={person.profileUrl}
                      source={resolveCatalogImageSource(person.profileUrl)}
                      contentFit="cover"
                      cachePolicy="none"
                      transition={reduceMotion ? 0 : 180}
                      onError={() => setImageFailed(true)}
                      style={StyleSheet.absoluteFill}
                      accessibilityIgnoresInvertColors
                    />
                  ) : (
                    <Text style={[textStyle, { fontSize: typography.headline.fontSize }]}>
                      {extractPersonInitials(person.name)}
                    </Text>
                  )}
                </View>
                <View style={{ flex: 1, minWidth: 140, gap: spacing.sm }}>
                  <View style={[styles.inlineRow, { gap: spacing.xs }]}>
                    <Ionicons
                      name="person-outline"
                      size={22}
                      color={colors.accentText}
                      accessibilityElementsHidden
                      importantForAccessibility="no-hide-descendants"
                    />
                    <Text
                      accessibilityRole="header"
                      style={{
                        flexShrink: 1,
                        color: colors.text,
                        fontSize: typography.headline.fontSize,
                        lineHeight: typography.headline.lineHeight,
                        fontWeight: '700',
                      }}
                    >
                      {person.name}
                    </Text>
                  </View>
                  <View style={[styles.inlineRow, { gap: spacing.xs }]}>
                    <Ionicons
                      name="globe-outline"
                      size={14}
                      color={colors.muted}
                      accessibilityElementsHidden
                      importantForAccessibility="no-hide-descendants"
                    />
                    <Text style={[mutedStyle, styles.inlineText]}>
                      {t('catalog:person.source', {
                        provider: t(`credits:${provider}.name`),
                      })}
                    </Text>
                  </View>
                  {facts.map((fact) => (
                    <View key={fact.key} style={{ gap: spacing.xxs }}>
                      <View style={[styles.inlineRow, { gap: spacing.xs }]}>
                        <Ionicons
                          name={fact.iconName}
                          size={14}
                          color={colors.accentText}
                          accessibilityElementsHidden
                          importantForAccessibility="no-hide-descendants"
                        />
                        <Text style={[mutedStyle, styles.inlineText]}>{fact.label}</Text>
                      </View>
                      <Text style={textStyle}>{fact.value}</Text>
                    </View>
                  ))}
                </View>
              </View>
              <View style={{ gap: spacing.sm }}>
                <SectionHeader
                  title={t('catalog:person.biography')}
                  iconName="document-text-outline"
                />
                {person.biography !== null ? (
                  <Text style={textStyle}>{person.biography}</Text>
                ) : (
                  <View style={[styles.inlineStartRow, { gap: spacing.xs }]}>
                    <Ionicons
                      name="information-circle-outline"
                      size={15}
                      color={colors.muted}
                      style={styles.leadingIconTop}
                      accessibilityElementsHidden
                      importantForAccessibility="no-hide-descendants"
                    />
                    <Text style={[mutedStyle, styles.inlineText]}>
                      {t('catalog:person.noBiography')}
                    </Text>
                  </View>
                )}
              </View>
              <SectionHeader title={t('catalog:person.filmography')} iconName="film-outline" />
              {provider !== 'kitsu' ? (
                <ChipRow accessibilityLabel={t('catalog:person.filmography')}>
                  {(['all', 'movie', 'series'] as const).map((kind) => (
                    <Chip
                      key={kind}
                      label={t(`common:mediaKinds.${kind}`)}
                      iconName={FILMOGRAPHY_FILTER_ICONS[kind]}
                      selected={filter === kind}
                      onPress={() => setFilter(kind)}
                      testID={`person-filter-${kind}`}
                    />
                  ))}
                </ChipRow>
              ) : null}
              {query.partial || query.isError ? (
                <View style={{ gap: spacing.sm }} accessibilityLiveRegion="polite">
                  <View style={[styles.inlineStartRow, { gap: spacing.xs }]}>
                    <Ionicons
                      name="alert-circle-outline"
                      size={16}
                      color={colors.warning}
                      style={styles.leadingIconTop}
                      accessibilityElementsHidden
                      importantForAccessibility="no-hide-descendants"
                    />
                    <Text style={[mutedStyle, styles.inlineText]}>
                      {errorMessage ?? t('catalog:person.partialCredits')}
                    </Text>
                  </View>
                  <Button
                    label={t('common:actions.retry')}
                    variant="ghost"
                    disabled={query.isFetching}
                    leftSlot={
                      <Ionicons
                        name="refresh-outline"
                        size={16}
                        color={colors.accentText}
                        accessibilityElementsHidden
                        importantForAccessibility="no-hide-descendants"
                      />
                    }
                    onPress={() => {
                      void query.refetch();
                    }}
                  />
                </View>
              ) : null}
            </View>
          }
          renderItem={({ item: credit }) => (
            <MediaCard
              id={credit.media.id}
              title={resolveMediaTitle(credit.media.titles, contentLanguage, {
                kind: credit.media.kind,
                aliases: credit.media.aliases,
              })}
              kind={credit.media.kind}
              posterUrl={credit.media.posterUrl}
              releaseYear={credit.media.releaseYear}
              sourceRating={credit.media.sourceRating}
              subtitle={credit.characters.join(' · ') || null}
              isPrototype={credit.media.isPrototype}
              noStoreImage
              width={cardWidth}
              onPress={() => onOpenMedia(credit.media.id)}
              testID={`person-credit-${credit.media.id}`}
            />
          )}
          ListEmptyComponent={
            !query.partial ? <EmptyState title={t('catalog:person.noCredits')} /> : null
          }
          ListFooterComponent={
            <View
              style={{
                gap: spacing.md,
                paddingTop: spacing.lg,
                paddingBottom: spacing.xl,
              }}
            >
              {query.hasNextPage ? (
                <Button
                  label={
                    query.isFetchingNextPage
                      ? t('catalog:person.loading')
                      : t('catalog:person.loadMore')
                  }
                  disabled={query.isFetching}
                  leftSlot={
                    <Ionicons
                      name="chevron-down-outline"
                      size={16}
                      color={colors.onAccent}
                      accessibilityElementsHidden
                      importantForAccessibility="no-hide-descendants"
                    />
                  }
                  onPress={() => {
                    void query.fetchNextPage();
                  }}
                />
              ) : null}
              {person.attribution !== null ? (
                <View style={[styles.inlineStartRow, { gap: spacing.xs }]}>
                  <Ionicons
                    name="information-circle-outline"
                    size={14}
                    color={colors.muted}
                    style={styles.leadingIconTop}
                    accessibilityElementsHidden
                    importantForAccessibility="no-hide-descendants"
                  />
                  <Text style={[mutedStyle, styles.inlineText]}>{person.attribution}</Text>
                </View>
              ) : null}
            </View>
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  list: { flex: 1 },
  hero: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start' },
  inlineRow: { flexDirection: 'row', alignItems: 'center' },
  inlineStartRow: { flexDirection: 'row', alignItems: 'flex-start' },
  inlineText: { flexShrink: 1 },
  leadingIconTop: { marginTop: 2 },
});
