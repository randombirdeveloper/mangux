import Ionicons from '@expo/vector-icons/Ionicons';
import { useMemo, useState, type ReactElement } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import {
  Badge,
  Checkbox,
  Chip,
  ChipRow,
  IconButton,
  SectionHeader,
  Switch,
  SymbolBlock,
  type IoniconName,
} from '@/components/ui';
import { formatDurationMinutes, formatLocalizedNumber } from '@/i18n';
import { useTheme } from '@/theme';
import type { MediaSeason, MediaUnit, UiLanguage } from '@/types';

export interface DetailUnitsSectionProps {
  readonly seasons?: readonly MediaSeason[];
  readonly episodeUnits: readonly MediaUnit[];
  readonly chapterUnits: readonly MediaUnit[];
  readonly activeRunCompletedIds: ReadonlySet<string>;
  readonly showSpoilers: boolean;
  readonly onToggleSpoilers: (show: boolean) => void;
  readonly canToggleUnits: boolean;
  readonly isMutating: boolean;
  readonly onToggleUnit: (unit: MediaUnit) => void;
  readonly onMarkUpToUnit?: (unit: MediaUnit) => void;
  readonly uiLanguage: UiLanguage;
}

export function DetailUnitsSection({
  seasons = [],
  episodeUnits,
  chapterUnits,
  activeRunCompletedIds,
  showSpoilers,
  onToggleSpoilers,
  canToggleUnits,
  isMutating,
  onToggleUnit,
  onMarkUpToUnit,
  uiLanguage,
}: DetailUnitsSectionProps): ReactElement | null {
  const { t } = useTranslation(['common', 'catalog']);
  const { colors, radii, typography, highContrast } = useTheme();

  const sortedSeasons = useMemo(
    () => [...seasons].sort((a, b) => a.seasonNumber - b.seasonNumber),
    [seasons],
  );

  const defaultSeasonId = useMemo(() => {
    if (sortedSeasons.length === 0) {
      return null;
    }
    const nextUncompleted = episodeUnits.find(
      (unit) => unit.seasonId !== null && !activeRunCompletedIds.has(unit.id),
    );
    if (nextUncompleted !== undefined && nextUncompleted.seasonId !== null) {
      return nextUncompleted.seasonId;
    }
    return sortedSeasons[0]?.id ?? null;
  }, [activeRunCompletedIds, episodeUnits, sortedSeasons]);

  const [selectedSeasonId, setSelectedSeasonId] = useState<string | null>(null);

  if (episodeUnits.length === 0 && chapterUnits.length === 0) {
    return null;
  }

  const activeSeasonId =
    selectedSeasonId !== null && sortedSeasons.some((season) => season.id === selectedSeasonId)
      ? selectedSeasonId
      : defaultSeasonId;

  const hasEpisodes = episodeUnits.length > 0;
  const seasonFilteredUnits =
    hasEpisodes && sortedSeasons.length > 0 && activeSeasonId !== null
      ? episodeUnits.filter((unit) => unit.seasonId === activeSeasonId)
      : [];
  const units = hasEpisodes
    ? seasonFilteredUnits.length > 0
      ? seasonFilteredUnits
      : episodeUnits
    : chapterUnits;

  const unitIconName: IoniconName = hasEpisodes ? 'film-outline' : 'book-outline';

  return (
    <View style={styles.section}>
      <SectionHeader
        title={
          hasEpisodes
            ? t('catalog:detail.seasonsAndEpisodes')
            : t('catalog:detail.chapters')
        }
      />

      <View style={styles.controlsRow}>
        <View style={styles.seasonsWrap}>
          {hasEpisodes && sortedSeasons.length > 0 ? (
            <ChipRow accessibilityLabel={t('catalog:detail.seasonsAndEpisodes')}>
              {sortedSeasons.map((season) => {
                const label =
                  season.title !== null && season.title.trim().length > 0
                    ? season.title
                    : t('common:units.season', { count: season.seasonNumber });
                return (
                  <Chip
                    key={season.id}
                    label={label}
                    selected={season.id === activeSeasonId}
                    onPress={() => setSelectedSeasonId(season.id)}
                  />
                );
              })}
            </ChipRow>
          ) : null}
        </View>

        <View style={styles.spoilerWrap}>
          <Text
            style={{
              color: colors.muted,
              fontSize: typography.micro.fontSize,
              lineHeight: typography.micro.lineHeight,
            }}
          >
            {t('catalog:detail.spoilerDetails')}
          </Text>
          <Switch
            compact
            label={t('catalog:detail.spoilerDetails')}
            value={showSpoilers}
            onValueChange={onToggleSpoilers}
          />
        </View>
      </View>

      <View style={styles.unitsList}>
        {units.map((unit) => {
          const completed = activeRunCompletedIds.has(unit.id);
          return (
            <View
              key={unit.id}
              style={[
                styles.episodeRow,
                {
                  borderBottomColor: colors.borderSubtle,
                  borderBottomWidth: highContrast ? 1.5 : 1,
                },
              ]}
            >
              <SymbolBlock iconName={unitIconName} size="sm" tone="neutral" />
              <View style={styles.unitMiddle}>
                <View style={styles.unitLabelRow}>
                  <Text
                    style={{
                      color: colors.text,
                      fontSize: typography.caption.fontSize,
                      lineHeight: typography.caption.lineHeight,
                      fontWeight: '700',
                    }}
                    numberOfLines={1}
                  >
                    {unit.numberLabel}
                  </Text>
                  {unit.isSpecial ? (
                    <Badge label={t('catalog:detail.specialUnit')} tone="warning" />
                  ) : null}
                  {!unit.isReleased ? (
                    <Badge label={t('catalog:detail.unreleasedUnit')} tone="neutral" />
                  ) : null}
                </View>
                {showSpoilers && unit.title !== null ? (
                  <Text
                    style={{
                      color: colors.text,
                      fontSize: typography.caption.fontSize,
                      lineHeight: typography.caption.lineHeight,
                    }}
                    numberOfLines={2}
                  >
                    {unit.title}
                  </Text>
                ) : null}
                {showSpoilers && unit.overview !== null ? (
                  <Text
                    style={{
                      color: colors.muted,
                      fontSize: typography.micro.fontSize,
                      lineHeight: typography.micro.lineHeight,
                    }}
                    numberOfLines={3}
                  >
                    {unit.overview}
                  </Text>
                ) : null}
              </View>
              {unit.sourceRating !== null && unit.sourceRating !== undefined ? (
                <View
                  accessible
                  accessibilityRole="text"
                  accessibilityLabel={t('catalog:detail.episodeRatingA11y', {
                    score: formatLocalizedNumber(unit.sourceRating.score, uiLanguage, {
                      maximumFractionDigits: 1,
                    }),
                    scale: unit.sourceRating.scale,
                  })}
                  testID={`detail-unit-rating-${unit.id}`}
                  style={[
                    styles.ratingPill,
                    {
                      backgroundColor: colors.surfaceRaised,
                      borderColor: highContrast ? colors.border : colors.borderSubtle,
                      borderWidth: highContrast ? 1.5 : 1,
                      borderRadius: radii.xs,
                    },
                  ]}
                >
                  <Ionicons name="star" size={13} color={colors.warning} />
                  <Text
                    style={{
                      color: colors.text,
                      fontSize: typography.micro.fontSize,
                      lineHeight: typography.micro.lineHeight,
                      fontWeight: '700',
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    {formatLocalizedNumber(unit.sourceRating.score, uiLanguage, {
                      minimumFractionDigits: 1,
                      maximumFractionDigits: 1,
                    })}
                  </Text>
                </View>
              ) : null}
              {unit.runtimeMinutes !== null ? (
                <Text
                  style={{
                    color: colors.muted,
                    fontSize: typography.micro.fontSize,
                    lineHeight: typography.micro.lineHeight,
                  }}
                >
                  {formatDurationMinutes(unit.runtimeMinutes, uiLanguage)}
                </Text>
              ) : null}
              {canToggleUnits &&
              onMarkUpToUnit !== undefined &&
              !unit.isSpecial &&
              unit.isReleased ? (
                <IconButton
                  iconName="checkmark-done-outline"
                  variant="flat"
                  size="sm"
                  disabled={isMutating}
                  onPress={() => onMarkUpToUnit(unit)}
                  accessibilityLabel={t('catalog:detail.markUpToHereA11y', {
                    unit: unit.numberLabel,
                  })}
                  accessibilityHint={t('catalog:detail.markUpToHere')}
                  testID={`detail-unit-mark-up-to-${unit.id}`}
                />
              ) : null}
              <Checkbox
                checked={completed}
                disabled={!canToggleUnits || isMutating}
                onToggle={() => onToggleUnit(unit)}
                accessibilityLabel={`${unit.numberLabel}${showSpoilers && unit.title !== null ? `: ${unit.title}` : ''}`}
              />
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    width: '100%',
    gap: 11,
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  seasonsWrap: {
    flex: 1,
    minWidth: 0,
  },
  spoilerWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  unitsList: {
    width: '100%',
  },
  episodeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 46,
    paddingVertical: 6,
    gap: 10,
  },
  unitMiddle: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  unitLabelRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  ratingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    flexShrink: 0,
  },
});
