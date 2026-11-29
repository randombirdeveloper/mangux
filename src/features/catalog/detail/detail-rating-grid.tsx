import Ionicons from '@expo/vector-icons/Ionicons';
import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Button, IconButton, SectionHeader, Skeleton } from '@/components/ui';
import { formatLocalizedDate, formatLocalizedNumber } from '@/i18n';
import { RATED_TIER_KEYS, isPressableHovered, useTheme } from '@/theme';
import type { CatalogMediaDetail, MediaSeason, MediaUnit, UiLanguage } from '@/types';

import {
  resolveRatingInspectorTitle,
  resolveVisibleEpisodeNumbers,
  resolveVisibleSingleSeasonCells,
} from './detail-presentation';
import {
  buildEpisodeRatingMatrix,
  resolveRatingTier,
  type EpisodeRatingCell,
} from './episode-rating-matrix';

export interface DetailRatingGridProps {
  readonly seasons: readonly MediaSeason[];
  readonly episodeUnits: readonly MediaUnit[];
  readonly showSpoilers: boolean;
  readonly activeRunCompletedIds: ReadonlySet<string>;
  readonly uiLanguage: UiLanguage;
  readonly episodeRatings?: CatalogMediaDetail['episodeRatings'];
  readonly collapsible?: boolean | undefined;
  readonly isOpen?: boolean | undefined;
  readonly onToggleOpen?: (() => void) | undefined;
  readonly isLoading?: boolean | undefined;
  readonly isError?: boolean | undefined;
  readonly onRetry?: (() => void) | undefined;
}

const MULTI_SEASON_TILE_WIDTH = 46;
const MULTI_SEASON_TILE_HEIGHT = 44;
const ROW_LABEL_WIDTH = 36;

export function DetailRatingGrid({
  seasons,
  episodeUnits,
  showSpoilers,
  activeRunCompletedIds,
  uiLanguage,
  episodeRatings,
  collapsible = false,
  isOpen = true,
  onToggleOpen,
  isLoading = false,
  isError = false,
  onRetry,
}: DetailRatingGridProps): ReactElement | null {
  const { t } = useTranslation(['common', 'catalog', 'credits']);
  const {
    theme,
    colors,
    radii,
    spacing,
    typography,
    textScaleMultiplier,
    highContrast,
    reduceMotion,
  } = useTheme();
  const { ratingTierColors } = theme;
  const tileScaleFactor = Math.min(textScaleMultiplier, 1.2);
  const multiSeasonTileWidth = Math.round(MULTI_SEASON_TILE_WIDTH * tileScaleFactor);
  const multiSeasonTileHeight = Math.round(MULTI_SEASON_TILE_HEIGHT * tileScaleFactor);
  const rowLabelWidth = Math.round(ROW_LABEL_WIDTH * tileScaleFactor);
  const singleSeasonMinWidth = Math.round(56 * tileScaleFactor);
  const singleSeasonMinHeight = Math.round(48 * tileScaleFactor);

  const matrix = useMemo(
    () => buildEpisodeRatingMatrix(seasons, episodeUnits),
    [seasons, episodeUnits],
  );

  const [infoVisible, setInfoVisible] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [selectedCellId, setSelectedCellId] = useState<string | null>(null);

  useEffect(() => {
    if (
      selectedCellId !== null &&
      !matrix.flatCells.some((cell) => cell.unit.id === selectedCellId)
    ) {
      setSelectedCellId(null);
    }
  }, [matrix.flatCells, selectedCellId]);

  const formatScore = useCallback(
    (score: number | null): string => {
      if (score === null) {
        return '—';
      }
      return formatLocalizedNumber(score, uiLanguage, {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      });
    },
    [uiLanguage],
  );

  const formatEpisodeCode = useCallback(
    (cell: EpisodeRatingCell): string => {
      const epPart = t('catalog:detail.ratingGridEpisodeRow', {
        episode: cell.episodeNumber,
      });
      if (matrix.mode === 'singleSeason') {
        return epPart;
      }
      const seasonPart = t('catalog:detail.ratingGridSeasonCol', {
        season: cell.seasonNumber,
      });
      return `${seasonPart}${epPart}`;
    },
    [matrix.mode, t],
  );

  const handleToggleCell = useCallback((unitId: string) => {
    setSelectedCellId((prev) => (prev === unitId ? null : unitId));
  }, []);

  const selectedCell = useMemo(
    () =>
      selectedCellId !== null
        ? matrix.flatCells.find((cell) => cell.unit.id === selectedCellId) ?? null
        : null,
    [matrix.flatCells, selectedCellId],
  );

  if (collapsible && !isOpen) {
    return (
      <View style={styles.section} testID="detail-rating-grid">
        <Pressable
          onPress={onToggleOpen}
          accessibilityRole="button"
          accessibilityLabel={t('catalog:detail.ratingGridExpandA11y')}
          accessibilityState={{ expanded: false }}
          testID="detail-rating-grid-toggle"
          style={(state) => {
            const hovered = isPressableHovered(state);
            return [
              styles.toggleCard,
              {
                backgroundColor: hovered ? colors.surfaceOverlay : colors.surfaceRaised,
                borderColor: hovered
                  ? colors.borderHover
                  : highContrast
                    ? colors.border
                    : colors.borderSubtle,
                borderWidth: highContrast ? 2 : 1,
                borderRadius: radii.md,
                paddingHorizontal: spacing.md,
                paddingVertical: spacing.sm,
                opacity: state.pressed ? 0.86 : 1,
                transform: reduceMotion ? undefined : [{ scale: state.pressed ? 0.985 : 1 }],
              },
            ];
          }}
        >
          <View style={styles.toggleLeft}>
            <View
              style={[
                styles.toggleIconBadge,
                {
                  backgroundColor: colors.accentSoft,
                  borderRadius: radii.sm,
                },
              ]}
            >
              <Ionicons name="grid-outline" size={18} color={colors.accentText} />
            </View>
            <View style={styles.toggleTextBlock}>
              <Text
                style={{
                  color: colors.text,
                  fontSize: typography.bodyStrong.fontSize,
                  lineHeight: typography.bodyStrong.lineHeight,
                  fontWeight: typography.bodyStrong.fontWeight,
                }}
              >
                {t('catalog:detail.ratingGridTitle')}
              </Text>
              <Text
                style={{
                  color: colors.muted,
                  fontSize: typography.micro.fontSize,
                  lineHeight: typography.micro.lineHeight,
                }}
              >
                {t('catalog:detail.ratingGridCollapsedHint')}
              </Text>
            </View>
          </View>
          <Ionicons name="chevron-down" size={18} color={colors.muted} />
        </Pressable>
      </View>
    );
  }

  const collapseButton =
    collapsible && onToggleOpen !== undefined ? (
      <IconButton
        iconName="chevron-up"
        variant="flat"
        size="md"
        onPress={onToggleOpen}
        accessibilityLabel={t('catalog:detail.ratingGridCollapseA11y')}
        accessibilitySelected={isOpen}
        testID="detail-rating-grid-toggle"
      />
    ) : null;

  if (isLoading) {
    return (
      <View style={styles.section} testID="detail-rating-grid">
        <SectionHeader
          title={t('catalog:detail.ratingGridTitle')}
          {...(collapseButton !== null ? { rightSlot: collapseButton } : {})}
        />
        <View
          style={[
            styles.loadingCard,
            {
              backgroundColor: colors.surfaceRaised,
              borderColor: highContrast ? colors.border : colors.borderSubtle,
              borderWidth: highContrast ? 2 : 1,
              borderRadius: radii.md,
              padding: spacing.md,
              gap: spacing.sm,
            },
          ]}
          testID="rating-grid-loading"
        >
          <View style={styles.loadingRow}>
            <ActivityIndicator size="small" color={colors.accent} />
            <Text
              style={{
                color: colors.muted,
                fontSize: typography.caption.fontSize,
                lineHeight: typography.caption.lineHeight,
              }}
            >
              {t('catalog:detail.ratingGridLoading')}
            </Text>
          </View>
          <Skeleton width="100%" height={44} radius={radii.sm} />
          <Skeleton width="85%" height={68} radius={radii.sm} />
        </View>
      </View>
    );
  }

  if (!matrix.hasAnyRating) {
    if (episodeRatings === undefined && !collapsible && !isError) return null;
    return (
      <View style={styles.section} testID="detail-rating-grid">
        <SectionHeader
          title={t('catalog:detail.ratingGridTitle')}
          {...(collapseButton !== null ? { rightSlot: collapseButton } : {})}
        />
        <Text style={{ color: colors.muted, fontSize: typography.caption.fontSize, lineHeight: typography.caption.lineHeight }}>
          {t('catalog:detail.ratingGridSource', { provider: t('catalog:detail.ratingGridImdbViaOmdb') })}
        </Text>
        <Text accessibilityLiveRegion="polite" style={{ color: colors.muted, fontSize: typography.caption.fontSize, lineHeight: typography.caption.lineHeight }}>
          {isError
            ? t('catalog:detail.ratingGridUnavailable')
            : t(episodeRatings?.status === 'unavailable' ? 'catalog:detail.ratingGridUnavailable' : 'catalog:detail.ratingGridNoRatings')}
        </Text>
        {onRetry !== undefined ? (
          <Button
            variant="ghost"
            label={t('common:actions.retry')}
            onPress={onRetry}
            testID="rating-grid-retry"
          />
        ) : null}
      </View>
    );
  }

  const visibleMultiRows = resolveVisibleEpisodeNumbers(matrix.episodeNumbers, expanded);
  const visibleSingleCells = resolveVisibleSingleSeasonCells(matrix.flatCells, expanded);

  const selectedSwatch =
    selectedCell !== null ? ratingTierColors[selectedCell.tier] : null;
  const inspectorTitle =
    selectedCell !== null
      ? resolveRatingInspectorTitle(selectedCell.unit.title, showSpoilers)
      : null;
  const ratingProviders = [...new Set(
    matrix.flatCells.flatMap((cell) =>
      cell.scoreOutOfTen !== null && cell.unit.sourceRating != null
        ? [cell.unit.sourceRating.provider]
        : [],
    ),
  )];

  return (
    <View style={styles.section} testID="detail-rating-grid">
      <SectionHeader
        title={t('catalog:detail.ratingGridTitle')}
        rightSlot={
          <View style={styles.headerActions}>
            <IconButton
              iconName={
                infoVisible ? 'information-circle' : 'information-circle-outline'
              }
              variant={infoVisible ? 'tinted' : 'flat'}
              size="md"
              onPress={() => setInfoVisible((prev) => !prev)}
              accessibilityLabel={t('catalog:detail.ratingGridInfoA11y')}
              accessibilitySelected={infoVisible}
              testID="rating-grid-info-toggle"
            />
            {collapseButton}
          </View>
        }
      />

      {isError ? (
        <View
          style={[
            styles.fallbackBanner,
            {
              backgroundColor: colors.surfaceRaised,
              borderColor: highContrast ? colors.border : colors.borderSubtle,
              borderWidth: highContrast ? 2 : 1,
              borderRadius: radii.sm,
              padding: spacing.sm,
              gap: spacing.xs,
            },
          ]}
          testID="rating-grid-fallback-notice"
        >
          <Text
            accessibilityLiveRegion="polite"
            style={{
              color: colors.muted,
              fontSize: typography.micro.fontSize,
              lineHeight: typography.micro.lineHeight,
              flex: 1,
            }}
          >
            {t('catalog:detail.ratingGridLoadFailed')}
          </Text>
          {onRetry !== undefined ? (
            <Button
              variant="ghost"
              size="sm"
              label={t('common:actions.retry')}
              onPress={onRetry}
              testID="rating-grid-retry"
            />
          ) : null}
        </View>
      ) : null}

      <Text
        style={{
          color: colors.muted,
          fontSize: typography.micro.fontSize,
          lineHeight: typography.micro.lineHeight,
        }}
        testID="rating-grid-source"
      >
        {t('catalog:detail.ratingGridSource', {
          provider: ratingProviders.map((provider) => provider === 'imdb' ? t('catalog:detail.ratingGridImdbViaOmdb') : t(`credits:${provider}.name`)).join(' · '),
        })}
      </Text>

      {episodeRatings !== undefined ? (
        <View style={{ gap: spacing.xs }}>
          {ratingProviders.includes('imdb') ? <Text style={{ color: colors.muted, fontSize: typography.micro.fontSize, lineHeight: typography.micro.lineHeight }}>
            {t('catalog:detail.ratingGridFetchedAt', { date: formatLocalizedDate(episodeRatings.fetchedAt, uiLanguage, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) })}
          </Text> : null}
          {episodeRatings.status === 'partial' ? <Text accessibilityLiveRegion="polite" style={{ color: colors.muted, fontSize: typography.micro.fontSize, lineHeight: typography.micro.lineHeight }}>{t('catalog:detail.ratingGridPartial')}</Text> : null}
          {episodeRatings.status === 'unavailable' ? <Text accessibilityLiveRegion="polite" style={{ color: colors.muted, fontSize: typography.micro.fontSize, lineHeight: typography.micro.lineHeight }}>{t('catalog:detail.ratingGridFallback')}</Text> : null}
          {infoVisible ? <Text style={{ color: colors.muted, fontSize: typography.micro.fontSize, lineHeight: typography.micro.lineHeight }}>{episodeRatings.attribution}</Text> : null}
        </View>
      ) : null}

      {infoVisible ? (
        <Text
          style={{
            color: colors.muted,
            fontSize: typography.micro.fontSize,
            lineHeight: typography.micro.lineHeight,
          }}
        >
          {t('catalog:detail.ratingGridSourceInfo')}
        </Text>
      ) : null}

      <View
        style={[
          styles.legendContainer,
          infoVisible
            ? {
                backgroundColor: colors.surfaceRaised,
                borderColor: highContrast ? colors.border : colors.borderSubtle,
                borderWidth: highContrast ? 2 : 1,
                borderRadius: radii.md,
                padding: spacing.sm,
              }
            : undefined,
        ]}
        testID="rating-grid-legend"
      >
        <View style={styles.legendRow}>
          {RATED_TIER_KEYS.map((tier) => {
            const swatch = ratingTierColors[tier];
            return (
              <View key={tier} style={styles.legendItem}>
                <View
                  style={[
                    styles.legendDot,
                    {
                      backgroundColor: swatch.dot,
                      borderRadius: radii.pill,
                      borderColor: highContrast ? swatch.border : 'transparent',
                      borderWidth: highContrast ? 1 : 0,
                    },
                  ]}
                />
                <Text
                  style={{
                    color: colors.text,
                    fontSize: typography.micro.fontSize,
                    lineHeight: typography.micro.lineHeight,
                    fontWeight: '600',
                  }}
                >
                  {t(`catalog:detail.ratingTiers.${tier}`)}
                </Text>
                {infoVisible ? (
                  <Text
                    style={{
                      color: colors.muted,
                      fontSize: typography.micro.fontSize,
                      lineHeight: typography.micro.lineHeight,
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    {t(`catalog:detail.ratingTierRanges.${tier}`)}
                  </Text>
                ) : null}
              </View>
            );
          })}
        </View>
      </View>

      <View
        style={[
          styles.summaryStrip,
          {
            backgroundColor: colors.metricPanelBg,
            borderColor: highContrast ? colors.border : colors.metricPanelBorder,
            borderWidth: highContrast ? 2 : 1,
            borderRadius: radii.md,
            padding: spacing.sm,
            gap: spacing.sm,
          },
        ]}
        testID="rating-grid-summary"
      >
        {matrix.summary.averageScore !== null ? (
          <View style={styles.summaryItem}>
            <Text
              style={{
                color: colors.muted,
                fontSize: typography.micro.fontSize,
                lineHeight: typography.micro.lineHeight,
              }}
            >
              {t('catalog:detail.ratingGridSummaryAvg')}
            </Text>
            <View style={styles.summaryValueRow}>
              <Ionicons name="star" size={14} color={colors.warning} />
              <Text
                style={{
                  color: colors.text,
                  fontSize: typography.caption.fontSize,
                  lineHeight: typography.caption.lineHeight,
                  fontWeight: '700',
                  fontVariant: ['tabular-nums'],
                }}
              >
                {formatScore(matrix.summary.averageScore)}
              </Text>
            </View>
          </View>
        ) : null}

        {matrix.summary.highest !== null ? (
          <View style={styles.summaryItem}>
            <Text
              style={{
                color: colors.muted,
                fontSize: typography.micro.fontSize,
                lineHeight: typography.micro.lineHeight,
              }}
            >
              {t('catalog:detail.ratingGridSummaryBest')}
            </Text>
            <Text
              style={{
                color: colors.text,
                fontSize: typography.caption.fontSize,
                lineHeight: typography.caption.lineHeight,
                fontWeight: '700',
                fontVariant: ['tabular-nums'],
              }}
            >
              {`${formatEpisodeCode(matrix.summary.highest)} · ${formatScore(matrix.summary.highest.scoreOutOfTen)}`}
            </Text>
          </View>
        ) : null}

        {matrix.summary.lowest !== null ? (
          <View style={styles.summaryItem}>
            <Text
              style={{
                color: colors.muted,
                fontSize: typography.micro.fontSize,
                lineHeight: typography.micro.lineHeight,
              }}
            >
              {t('catalog:detail.ratingGridSummaryWorst')}
            </Text>
            <Text
              style={{
                color: colors.text,
                fontSize: typography.caption.fontSize,
                lineHeight: typography.caption.lineHeight,
                fontWeight: '700',
                fontVariant: ['tabular-nums'],
              }}
            >
              {`${formatEpisodeCode(matrix.summary.lowest)} · ${formatScore(matrix.summary.lowest.scoreOutOfTen)}`}
            </Text>
          </View>
        ) : null}

        <View style={styles.summaryCountWrap}>
          <Text
            style={{
              color: colors.muted,
              fontSize: typography.micro.fontSize,
              lineHeight: typography.micro.lineHeight,
              fontWeight: '600',
            }}
          >
            {t('catalog:detail.ratingGridRatedCount', {
              count: matrix.summary.ratedCount,
            })}
          </Text>
        </View>
      </View>

      <View
        style={[
          styles.matrixCard,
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
        {matrix.mode === 'multiSeason' ? (
          <>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.matrixScrollContent}
            >
              <View style={styles.matrixTable}>
                <View style={styles.matrixRow}>
                  <View style={[styles.rowLabelBox, { width: rowLabelWidth }]} />
                  {matrix.columns.map((column) => (
                    <View
                      key={`header-${column.seasonNumber}`}
                      style={[styles.seasonHeaderCell, { width: multiSeasonTileWidth }]}
                    >
                      <Text
                        style={{
                          color: colors.muted,
                          fontSize: typography.micro.fontSize,
                          lineHeight: typography.micro.lineHeight,
                          fontWeight: '700',
                          fontVariant: ['tabular-nums'],
                        }}
                      >
                        {t('catalog:detail.ratingGridSeasonCol', {
                          season: column.seasonNumber,
                        })}
                      </Text>
                    </View>
                  ))}
                </View>

                {visibleMultiRows.items.map((episodeNumber) => (
                  <View key={`row-${episodeNumber}`} style={styles.matrixRow}>
                    <View style={[styles.rowLabelBox, { width: rowLabelWidth }]}>
                      <Text
                        style={{
                          color: colors.muted,
                          fontSize: typography.micro.fontSize,
                          lineHeight: typography.micro.lineHeight,
                          fontWeight: '600',
                          fontVariant: ['tabular-nums'],
                        }}
                        numberOfLines={1}
                      >
                        {t('catalog:detail.ratingGridEpisodeRow', {
                          episode: episodeNumber,
                        })}
                      </Text>
                    </View>

                    {matrix.columns.map((column) => {
                      const cell = column.cellsByEpisodeNumber[episodeNumber];
                      if (cell === undefined) {
                        return (
                          <View
                            key={`empty-${column.seasonNumber}-${episodeNumber}`}
                            style={[
                              styles.emptyMatrixTile,
                              {
                                width: multiSeasonTileWidth,
                                height: multiSeasonTileHeight,
                              },
                            ]}
                          />
                        );
                      }

                      const swatch = ratingTierColors[cell.tier];
                      const isSelected = selectedCellId === cell.unit.id;
                      const formattedScore = formatScore(cell.scoreOutOfTen);
                      const cellA11yLabel =
                        cell.scoreOutOfTen !== null
                          ? t('catalog:detail.ratingGridCellA11y', {
                              season: cell.seasonNumber,
                              episode: cell.episodeNumber,
                              score: formattedScore,
                              scale: 10,
                            })
                          : t('catalog:detail.ratingGridCellUnratedA11y', {
                              season: cell.seasonNumber,
                              episode: cell.episodeNumber,
                            });

                      return (
                        <Pressable
                          key={cell.unit.id}
                          onPress={() => handleToggleCell(cell.unit.id)}
                          accessibilityRole="button"
                          accessibilityLabel={cellA11yLabel}
                          accessibilityState={{ selected: isSelected }}
                          testID={`rating-cell-${cell.unit.id}`}
                          style={(state) => {
                            const hovered = isPressableHovered(state);
                            return [
                              styles.multiSeasonTile,
                              {
                                width: multiSeasonTileWidth,
                                minHeight: multiSeasonTileHeight,
                                backgroundColor: swatch.background,
                                borderRadius: radii.xs,
                                borderColor: isSelected
                                  ? colors.focus
                                  : highContrast
                                    ? swatch.border
                                    : hovered
                                      ? swatch.border
                                      : 'transparent',
                                borderWidth: isSelected ? 2 : highContrast ? 1.5 : hovered ? 1 : 0,
                                opacity: state.pressed ? 0.84 : 1,
                                transform: reduceMotion
                                  ? undefined
                                  : [{ scale: state.pressed ? 0.95 : 1 }],
                              },
                            ];
                          }}
                        >
                          <Text
                            style={{
                              color: swatch.text,
                              fontSize: typography.caption.fontSize,
                              lineHeight: typography.caption.lineHeight,
                              fontWeight: '700',
                              fontVariant: ['tabular-nums'],
                            }}
                            numberOfLines={1}
                          >
                            {formattedScore}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                ))}

                <View
                  style={[
                    styles.matrixRow,
                    styles.seasonAvgRow,
                    {
                      borderTopColor: colors.borderSubtle,
                      borderTopWidth: highContrast ? 1.5 : 1,
                    },
                  ]}
                >
                  <View style={[styles.rowLabelBox, { width: rowLabelWidth }]}>
                    <Text
                      style={{
                        color: colors.muted,
                        fontSize: typography.micro.fontSize,
                        lineHeight: typography.micro.lineHeight,
                        fontWeight: '700',
                      }}
                      numberOfLines={1}
                    >
                      {t('catalog:detail.ratingGridSeasonAvg')}
                    </Text>
                  </View>

                  {matrix.columns.map((column) => {
                    const avgTier = resolveRatingTier(column.averageScore);
                    const avgSwatch = ratingTierColors[avgTier];
                    return (
                      <View
                        key={`avg-${column.seasonNumber}`}
                        style={[
                          styles.seasonAvgBadge,
                          {
                            width: multiSeasonTileWidth,
                            backgroundColor: avgSwatch.background,
                            borderColor: avgSwatch.border,
                            borderWidth: highContrast ? 1.5 : 1,
                            borderRadius: radii.xs,
                          },
                        ]}
                      >
                        <Text
                          style={{
                            color: avgSwatch.text,
                            fontSize: typography.micro.fontSize,
                            lineHeight: typography.micro.lineHeight,
                            fontWeight: '700',
                            fontVariant: ['tabular-nums'],
                          }}
                          numberOfLines={1}
                        >
                          {formatScore(column.averageScore)}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              </View>
            </ScrollView>

            {visibleMultiRows.canToggle ? (
              <Button
                label={
                  expanded
                    ? t('catalog:detail.ratingGridShowLess')
                    : t('catalog:detail.ratingGridShowAll', {
                        count: matrix.episodeNumbers.length,
                      })
                }
                variant="ghost"
                size="md"
                onPress={() => setExpanded((prev) => !prev)}
                testID="rating-grid-toggle-expand"
              />
            ) : null}
          </>
        ) : (
          <>
            <View style={styles.singleSeasonGrid}>
              {visibleSingleCells.items.map((cell) => {
                const swatch = ratingTierColors[cell.tier];
                const isSelected = selectedCellId === cell.unit.id;
                const formattedScore = formatScore(cell.scoreOutOfTen);
                const cellA11yLabel =
                  cell.scoreOutOfTen !== null
                    ? t('catalog:detail.ratingGridCellSingleSeasonA11y', {
                        episode: cell.episodeNumber,
                        score: formattedScore,
                        scale: 10,
                      })
                    : t('catalog:detail.ratingGridCellUnratedA11y', {
                        season: cell.seasonNumber,
                        episode: cell.episodeNumber,
                      });

                return (
                  <Pressable
                    key={cell.unit.id}
                    onPress={() => handleToggleCell(cell.unit.id)}
                    accessibilityRole="button"
                    accessibilityLabel={cellA11yLabel}
                    accessibilityState={{ selected: isSelected }}
                    testID={`rating-cell-${cell.unit.id}`}
                    style={(state) => {
                      const hovered = isPressableHovered(state);
                      return [
                        styles.singleSeasonTile,
                        {
                          minWidth: singleSeasonMinWidth,
                          minHeight: singleSeasonMinHeight,
                          backgroundColor: swatch.background,
                          borderRadius: radii.xs,
                          borderColor: isSelected
                            ? colors.focus
                            : highContrast
                              ? swatch.border
                              : hovered
                                ? swatch.border
                                : 'transparent',
                          borderWidth: isSelected ? 2 : highContrast ? 1.5 : hovered ? 1 : 0,
                          opacity: state.pressed ? 0.84 : 1,
                          transform: reduceMotion
                            ? undefined
                            : [{ scale: state.pressed ? 0.96 : 1 }],
                        },
                      ];
                    }}
                  >
                    <Text
                      style={{
                        color: swatch.text,
                        fontSize: typography.eyebrow.fontSize,
                        lineHeight: typography.eyebrow.lineHeight,
                        fontWeight: '600',
                        opacity: 0.86,
                        fontVariant: ['tabular-nums'],
                      }}
                      numberOfLines={1}
                    >
                      {t('catalog:detail.ratingGridEpisodeRow', {
                        episode: cell.episodeNumber,
                      })}
                    </Text>
                    <Text
                      style={{
                        color: swatch.text,
                        fontSize: typography.caption.fontSize,
                        lineHeight: typography.caption.lineHeight,
                        fontWeight: '700',
                        fontVariant: ['tabular-nums'],
                      }}
                      numberOfLines={1}
                    >
                      {formattedScore}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {visibleSingleCells.canToggle ? (
              <Button
                label={
                  expanded
                    ? t('catalog:detail.ratingGridShowLess')
                    : t('catalog:detail.ratingGridShowAll', {
                        count: matrix.flatCells.length,
                      })
                }
                variant="ghost"
                size="md"
                onPress={() => setExpanded((prev) => !prev)}
                testID="rating-grid-toggle-expand"
              />
            ) : null}
          </>
        )}
      </View>

      {selectedCell !== null && selectedSwatch !== null && inspectorTitle !== null ? (
        <View
          style={[
            styles.inspectorCard,
            {
              backgroundColor: colors.surfaceOverlay,
              borderColor: highContrast ? colors.focus : colors.borderSubtle,
              borderWidth: highContrast ? 2 : 1,
              borderRadius: radii.md,
              padding: spacing.sm,
              gap: spacing.xs,
            },
          ]}
          testID="rating-grid-inspector"
        >
          <View style={styles.inspectorContent}>
            <View style={styles.inspectorMetaRow}>
              {selectedCell.unit.sourceRating != null && selectedCell.scoreOutOfTen !== null ? (
                <Text
                  style={{
                    color: colors.muted,
                    fontSize: typography.micro.fontSize,
                    lineHeight: typography.micro.lineHeight,
                  }}
                >
                  {t(`credits:${selectedCell.unit.sourceRating.provider}.name`)}
                </Text>
              ) : null}
              <View
                style={[
                  styles.inspectorCodePill,
                  {
                    backgroundColor: selectedSwatch.background,
                    borderColor: highContrast ? selectedSwatch.border : 'transparent',
                    borderWidth: highContrast ? 1 : 0,
                    borderRadius: radii.xs,
                  },
                ]}
              >
                <Text
                  style={{
                    color: selectedSwatch.text,
                    fontSize: typography.micro.fontSize,
                    lineHeight: typography.micro.lineHeight,
                    fontWeight: '700',
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {formatEpisodeCode(selectedCell)}
                </Text>
              </View>

              {selectedCell.scoreOutOfTen !== null ? (
                <View style={styles.inspectorScoreRow}>
                  <Ionicons name="star" size={14} color={colors.warning} />
                  <Text
                    style={{
                      color: colors.text,
                      fontSize: typography.caption.fontSize,
                      lineHeight: typography.caption.lineHeight,
                      fontWeight: '700',
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    {t('common:units.scoreOutOf', {
                      score: formatScore(selectedCell.scoreOutOfTen),
                      scale: 10,
                    })}
                  </Text>
                </View>
              ) : null}

              {selectedCell.voteCount !== null ? (
                <Text
                  style={{
                    color: colors.muted,
                    fontSize: typography.micro.fontSize,
                    lineHeight: typography.micro.lineHeight,
                  }}
                >
                  {t('catalog:detail.sourceVotes', {
                    count: selectedCell.voteCount,
                  })}
                </Text>
              ) : null}

              {activeRunCompletedIds.has(selectedCell.unit.id) ? (
                <Ionicons
                  name="checkmark-circle"
                  size={16}
                  color={colors.success}
                />
              ) : null}
            </View>

            {inspectorTitle.hiddenBySpoiler ? (
              <Text
                style={{
                  color: colors.muted,
                  fontSize: typography.micro.fontSize,
                  lineHeight: typography.micro.lineHeight,
                }}
              >
                {t('catalog:detail.ratingGridSpoilerHiddenTitle')}
              </Text>
            ) : inspectorTitle.text !== null ? (
              <Text
                style={{
                  color: colors.text,
                  fontSize: typography.caption.fontSize,
                  lineHeight: typography.caption.lineHeight,
                  fontWeight: '600',
                }}
                numberOfLines={2}
              >
                {inspectorTitle.text}
              </Text>
            ) : null}
          </View>

          <IconButton
            iconName="close"
            variant="flat"
            size="md"
            onPress={() => setSelectedCellId(null)}
            accessibilityLabel={t('catalog:detail.ratingGridCloseSelection')}
            testID="rating-grid-close-inspector"
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    width: '100%',
    gap: 11,
  },
  toggleCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 54,
    gap: 12,
  },
  toggleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    minWidth: 0,
    gap: 10,
  },
  toggleIconBadge: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  toggleTextBlock: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  loadingCard: {
    width: '100%',
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  fallbackBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  legendContainer: {
    width: '100%',
  },
  legendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 12,
    rowGap: 8,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  legendDot: {
    width: 10,
    height: 10,
  },
  summaryStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  summaryItem: {
    gap: 2,
  },
  summaryValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  summaryCountWrap: {
    alignSelf: 'center',
  },
  matrixCard: {
    width: '100%',
  },
  matrixScrollContent: {
    paddingBottom: 2,
  },
  matrixTable: {
    gap: 6,
  },
  matrixRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  rowLabelBox: {
    width: ROW_LABEL_WIDTH,
    alignItems: 'flex-end',
    paddingRight: 4,
  },
  seasonHeaderCell: {
    width: MULTI_SEASON_TILE_WIDTH,
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: 2,
  },
  emptyMatrixTile: {
    width: MULTI_SEASON_TILE_WIDTH,
    height: MULTI_SEASON_TILE_HEIGHT,
  },
  multiSeasonTile: {
    width: MULTI_SEASON_TILE_WIDTH,
    minHeight: MULTI_SEASON_TILE_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  seasonAvgRow: {
    marginTop: 4,
    paddingTop: 8,
  },
  seasonAvgBadge: {
    width: MULTI_SEASON_TILE_WIDTH,
    minHeight: 34,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  singleSeasonGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  singleSeasonTile: {
    minWidth: 56,
    minHeight: 48,
    paddingHorizontal: 8,
    paddingVertical: 6,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  inspectorCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  inspectorContent: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
  inspectorMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  inspectorCodePill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  inspectorScoreRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
});
