import type { ReactElement } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Badge, Switch } from '@/components/ui';
import { formatDurationMinutes } from '@/i18n';
import { useTheme } from '@/theme';
import type { MediaUnit, UiLanguage } from '@/types';

const MIN_TOUCH_TARGET = 44;

export interface DetailUnitsSectionProps {
  readonly episodeUnits: readonly MediaUnit[];
  readonly chapterUnits: readonly MediaUnit[];
  readonly activeRunCompletedIds: ReadonlySet<string>;
  readonly showSpoilers: boolean;
  readonly onToggleSpoilers: (show: boolean) => void;
  readonly canToggleUnits: boolean;
  readonly isMutating: boolean;
  readonly onToggleUnit: (unit: MediaUnit) => void;
  readonly uiLanguage: UiLanguage;
}

export function DetailUnitsSection({
  episodeUnits,
  chapterUnits,
  activeRunCompletedIds,
  showSpoilers,
  onToggleSpoilers,
  canToggleUnits,
  isMutating,
  onToggleUnit,
  uiLanguage,
}: DetailUnitsSectionProps): ReactElement | null {
  const { t } = useTranslation(['catalog']);
  const { colors, radii, spacing, typography, highContrast } = useTheme();

  if (episodeUnits.length === 0 && chapterUnits.length === 0) {
    return null;
  }

  const units = episodeUnits.length > 0 ? episodeUnits : chapterUnits;

  return (
    <View
      style={[
        styles.sectionCard,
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
      <View style={styles.sectionHeaderRow}>
        <Text
          accessibilityRole="header"
          style={{
            color: colors.text,
            fontSize: typography.subtitle.fontSize,
            lineHeight: typography.subtitle.lineHeight,
            fontWeight: typography.subtitle.fontWeight,
            flex: 1,
          }}
        >
          {episodeUnits.length > 0
            ? t('catalog:detail.seasonsAndEpisodes')
            : t('catalog:detail.chapters')}
        </Text>
      </View>

      <Switch
        label={
          showSpoilers
            ? t('catalog:detail.hideSpoilers')
            : t('catalog:detail.showSpoilers')
        }
        value={showSpoilers}
        onValueChange={onToggleSpoilers}
      />

      {units.map((unit) => {
        const completed = activeRunCompletedIds.has(unit.id);
        return (
          <Pressable
            key={unit.id}
            disabled={!canToggleUnits || isMutating}
            onPress={() => onToggleUnit(unit)}
            accessibilityRole="checkbox"
            accessibilityState={{
              checked: completed,
              disabled: !canToggleUnits || isMutating,
            }}
            accessibilityLabel={`${unit.numberLabel}${showSpoilers && unit.title !== null ? `: ${unit.title}` : ''}`}
            style={[
              styles.unitRow,
              {
                minHeight: MIN_TOUCH_TARGET,
                padding: spacing.sm,
                borderRadius: radii.md,
                backgroundColor: completed ? colors.surfaceOverlay : colors.surface,
                borderColor: completed ? colors.accent : colors.border,
                borderWidth: highContrast ? 2 : 1,
                gap: spacing.xs,
              },
            ]}
          >
            <View style={{ flex: 1, gap: 2 }}>
              <View style={[styles.badgeRow, { gap: spacing.xs }]}>
                <Text
                  style={{
                    color: colors.text,
                    fontSize: typography.bodyStrong.fontSize,
                    fontWeight: typography.bodyStrong.fontWeight,
                  }}
                >
                  {unit.numberLabel}
                </Text>
                {unit.isSpecial ? (
                  <Badge label={t('catalog:detail.specialUnit')} tone="warning" />
                ) : null}
                {!unit.isReleased ? (
                  <Badge label={t('catalog:detail.unreleasedUnit')} tone="neutral" />
                ) : null}
                {unit.runtimeMinutes !== null ? (
                  <Text
                    style={{
                      color: colors.muted,
                      fontSize: typography.caption.fontSize,
                    }}
                  >
                    {formatDurationMinutes(unit.runtimeMinutes, uiLanguage)}
                  </Text>
                ) : null}
              </View>
              {showSpoilers && unit.title !== null ? (
                <Text
                  style={{
                    color: colors.text,
                    fontSize: typography.body.fontSize,
                  }}
                >
                  {unit.title}
                </Text>
              ) : null}
              {showSpoilers && unit.overview !== null ? (
                <Text
                  style={{
                    color: colors.muted,
                    fontSize: typography.caption.fontSize,
                  }}
                >
                  {unit.overview}
                </Text>
              ) : null}
            </View>
            <View
              style={[
                styles.checkCircle,
                {
                  borderRadius: radii.pill,
                  backgroundColor: completed ? colors.accent : 'transparent',
                  borderColor: completed ? colors.accent : colors.border,
                  borderWidth: 2,
                },
              ]}
            >
              {completed ? (
                <Text style={{ color: colors.onAccent, fontWeight: '700' }}>✓</Text>
              ) : null}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  sectionCard: {
    width: '100%',
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
  },
  unitRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  checkCircle: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
