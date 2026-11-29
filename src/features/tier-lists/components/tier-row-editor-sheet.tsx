import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useState, type ReactElement } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Button, Dialog, Sheet, TextInput } from '@/components/ui';
import { useTheme } from '@/theme';
import {
  getUnicodeCodePointLength,
  hasControlCharacters,
  normalizeTierText,
} from '../schemas';
import {
  TIER_BOARD_MIN_TIERS,
  TIER_COLOR_KEYS,
  TIER_ROW_LABEL_MAX_LENGTH,
  type TierColorKey,
  type TierRow,
} from '../types';

export interface TierRowEditorSheetProps {
  readonly visible: boolean;
  readonly tier: TierRow | null;
  readonly orderedTiers: readonly TierRow[];
  readonly onClose: () => void;
  readonly onRenameTier: (tierId: string, label: string) => Promise<void>;
  readonly onSetTierColor: (tierId: string, colorKey: TierColorKey) => Promise<void>;
  readonly onMoveTier: (tierId: string, beforeTierId: string | null) => Promise<void>;
  readonly onDeleteTier: (tierId: string) => Promise<void>;
  readonly testID?: string;
}

export function TierRowEditorSheet({
  visible,
  tier,
  orderedTiers,
  onClose,
  onRenameTier,
  onSetTierColor,
  onMoveTier,
  onDeleteTier,
  testID,
}: TierRowEditorSheetProps): ReactElement {
  const { t } = useTranslation(['tierLists', 'common']);
  const { theme, colors, typography, highContrast } = useTheme();

  const [labelDraft, setLabelDraft] = useState('');
  const [labelError, setLabelError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteConfirmVisible, setDeleteConfirmVisible] = useState(false);

  useEffect(() => {
    if (tier !== null) {
      setLabelDraft(tier.label);
      setLabelError(null);
    }
    setDeleteConfirmVisible(false);
  }, [tier, visible]);

  const currentIndex =
    tier !== null ? orderedTiers.findIndex((entry) => entry.id === tier.id) : -1;
  const canMoveUp = currentIndex > 0;
  const canMoveDown = currentIndex >= 0 && currentIndex < orderedTiers.length - 1;
  const canDelete = orderedTiers.length > TIER_BOARD_MIN_TIERS;

  const validateLabelInput = (raw: string): string | null => {
    const normalized = normalizeTierText(raw);
    if (hasControlCharacters(normalized)) {
      return t('tierLists:editor.validation.controlCharsNotAllowed');
    }
    const len = getUnicodeCodePointLength(normalized);
    if (len === 0) {
      return t('tierLists:editor.validation.tierLabelRequired');
    }
    if (len > TIER_ROW_LABEL_MAX_LENGTH) {
      return t('tierLists:editor.validation.tierLabelTooLong', {
        max: TIER_ROW_LABEL_MAX_LENGTH,
      });
    }
    return null;
  };

  const handleSaveLabel = async (): Promise<void> => {
    if (tier === null) {
      return;
    }
    const err = validateLabelInput(labelDraft);
    if (err !== null) {
      setLabelError(err);
      return;
    }
    const normalized = normalizeTierText(labelDraft);
    if (normalized === tier.label) {
      onClose();
      return;
    }
    setSaving(true);
    setLabelError(null);
    try {
      await onRenameTier(tier.id, normalized);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleSelectColor = async (colorKey: TierColorKey): Promise<void> => {
    if (tier === null || tier.colorKey === colorKey) {
      return;
    }
    setSaving(true);
    try {
      await onSetTierColor(tier.id, colorKey);
    } finally {
      setSaving(false);
    }
  };

  const handleMoveUp = async (): Promise<void> => {
    if (tier === null || !canMoveUp) {
      return;
    }
    const target = orderedTiers[currentIndex - 1];
    if (target === undefined) {
      return;
    }
    setSaving(true);
    try {
      await onMoveTier(tier.id, target.id);
      AccessibilityInfo.announceForAccessibility(
        t('tierLists:a11y.tierReordered', {
          label: tier.label,
          position: currentIndex,
        }),
      );
    } finally {
      setSaving(false);
    }
  };

  const handleMoveDown = async (): Promise<void> => {
    if (tier === null || !canMoveDown) {
      return;
    }
    const afterNext = orderedTiers[currentIndex + 2] ?? null;
    setSaving(true);
    try {
      await onMoveTier(tier.id, afterNext?.id ?? null);
      AccessibilityInfo.announceForAccessibility(
        t('tierLists:a11y.tierReordered', {
          label: tier.label,
          position: currentIndex + 2,
        }),
      );
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async (): Promise<void> => {
    if (tier === null || !canDelete) {
      return;
    }
    setSaving(true);
    try {
      await onDeleteTier(tier.id);
      setDeleteConfirmVisible(false);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Sheet
        visible={visible && tier !== null}
        title={t('tierLists:editor.rowEditorTitle')}
        onClose={onClose}
        testID={testID ?? 'tier-row-editor-sheet'}
        footer={
          <Button
            label={t('common:actions.save')}
            leftSlot={<Ionicons name="checkmark" size={18} color={colors.onAccent} />}
            onPress={() => {
              void handleSaveLabel();
            }}
            loading={saving}
            fullWidth
            testID="tier-row-save-button"
          />
        }
      >
        {tier !== null ? (
          <View style={{ gap: 11 }}>
            <TextInput
              label={t('tierLists:editor.tierLabelField')}
              value={labelDraft}
              onChangeText={(next) => {
                setLabelDraft(next);
                if (labelError !== null) {
                  setLabelError(validateLabelInput(next));
                }
              }}
              placeholder={t('tierLists:editor.tierLabelPlaceholder')}
              error={labelError}
              editable={!saving}
              onSubmitEditing={() => {
                void handleSaveLabel();
              }}
              testID="tier-row-label-input"
            />

            <View
              style={[
                styles.colorCard,
                {
                  backgroundColor: colors.surfaceRaised,
                  borderColor: highContrast ? colors.border : colors.borderSubtle,
                  borderWidth: highContrast ? 2 : 1,
                },
              ]}
            >
              <Text
                style={{
                  color: colors.text,
                  fontSize: 13,
                  fontWeight: '700',
                }}
              >
                {t('tierLists:editor.tierColorField')}
              </Text>
              <View style={styles.swatchesRow}>
                {TIER_COLOR_KEYS.map((colorKey) => {
                  const token = theme.tierColors[colorKey];
                  const selected = tier.colorKey === colorKey;
                  const colorName = t(`tierLists:editor.colors.${colorKey}`);
                  return (
                    <Pressable
                      key={colorKey}
                      onPress={() => {
                        void handleSelectColor(colorKey);
                      }}
                      disabled={saving}
                      hitSlop={4}
                      accessibilityRole="radio"
                      accessibilityLabel={
                        selected
                          ? t('common:a11y.selectedOption', { label: colorName })
                          : t('common:a11y.selectOption', { label: colorName })
                      }
                      accessibilityState={{ selected }}
                      testID={`tier-color-swatch-${colorKey}`}
                      style={[
                        styles.swatchRing,
                        {
                          borderColor: selected ? colors.text : 'transparent',
                          borderWidth: selected ? 1.5 : 0,
                        },
                      ]}
                    >
                      <View
                        style={[
                          styles.swatchBox,
                          {
                            backgroundColor: token.background,
                          },
                        ]}
                      >
                        {selected ? (
                          <Ionicons name="checkmark" size={14} color={token.text} />
                        ) : null}
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={styles.moveRow}>
              <Button
                label={t('tierLists:editor.moveUp')}
                variant="secondary"
                leftSlot={<Ionicons name="arrow-up" size={18} color={colors.text} />}
                disabled={!canMoveUp || saving}
                onPress={() => {
                  void handleMoveUp();
                }}
                style={styles.moveButton}
                testID="tier-row-move-up"
              />
              <Button
                label={t('tierLists:editor.moveDown')}
                variant="secondary"
                leftSlot={<Ionicons name="arrow-down" size={18} color={colors.text} />}
                disabled={!canMoveDown || saving}
                onPress={() => {
                  void handleMoveDown();
                }}
                style={styles.moveButton}
                testID="tier-row-move-down"
              />
            </View>

            <View style={{ gap: 6 }}>
              <Button
                label={t('tierLists:editor.removeTier')}
                variant="danger"
                leftSlot={
                  <Ionicons name="trash-outline" size={18} color={colors.accentText} />
                }
                disabled={!canDelete || saving}
                fullWidth
                onPress={() => setDeleteConfirmVisible(true)}
                testID="tier-row-delete-button"
              />
              {!canDelete ? (
                <Text
                  style={{
                    color: colors.muted,
                    fontSize: typography.micro.fontSize,
                    lineHeight: typography.micro.lineHeight,
                  }}
                >
                  {t('tierLists:editor.limits.minTiers')}
                </Text>
              ) : null}
            </View>
          </View>
        ) : null}
      </Sheet>

      <Dialog
        visible={deleteConfirmVisible}
        title={t('tierLists:editor.deleteTierConfirmTitle')}
        description={t('tierLists:editor.deleteTierConfirmBody')}
        onClose={() => setDeleteConfirmVisible(false)}
        primaryAction={{
          label: t('common:actions.delete'),
          destructive: true,
          loading: saving,
          onPress: () => {
            void handleConfirmDelete();
          },
        }}
        secondaryAction={{
          label: t('common:actions.cancel'),
          onPress: () => setDeleteConfirmVisible(false),
        }}
        testID="tier-row-delete-dialog"
      />
    </>
  );
}

const styles = StyleSheet.create({
  colorCard: {
    borderRadius: 13,
    paddingHorizontal: 13,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  swatchesRow: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 6,
  },
  swatchRing: {
    padding: 2,
    borderRadius: 10,
  },
  swatchBox: {
    width: 24,
    height: 24,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  moveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  moveButton: {
    flex: 1,
  },
});
