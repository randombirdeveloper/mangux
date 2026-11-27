import { useEffect, useState, type ReactElement } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Badge, Button, EmptyState, Sheet } from '@/components/ui';
import { useTheme } from '@/theme';

import { MAX_SHOWCASE_ITEMS, type ShowcaseCandidate } from './types';

export interface ShowcaseEditorModalProps {
  readonly visible: boolean;
  readonly candidates: readonly ShowcaseCandidate[];
  readonly selectedMediaIds: readonly string[];
  readonly onSave: (nextMediaIds: readonly string[]) => void;
  readonly onClose: () => void;
}

export function ShowcaseEditorModal({
  visible,
  candidates,
  selectedMediaIds,
  onSave,
  onClose,
}: ShowcaseEditorModalProps): ReactElement {
  const { t } = useTranslation(['profile', 'common']);
  const { colors, radii, spacing, typography, highContrast } = useTheme();
  const [draftIds, setDraftIds] = useState<string[]>([...selectedMediaIds]);

  useEffect(() => {
    if (visible) {
      setDraftIds([...selectedMediaIds].slice(0, MAX_SHOWCASE_ITEMS));
    }
  }, [visible, selectedMediaIds]);

  const candidateMap = new Map(candidates.map((item) => [item.mediaId, item]));
  const selectedItems = draftIds
    .map((id) => candidateMap.get(id))
    .filter((item): item is ShowcaseCandidate => item !== undefined);
  const availableItems = candidates.filter((item) => !draftIds.includes(item.mediaId));

  const moveItem = (index: number, delta: -1 | 1): void => {
    const targetIndex = index + delta;
    if (targetIndex < 0 || targetIndex >= draftIds.length) {
      return;
    }
    const next = [...draftIds];
    const currentItem = next[index];
    const targetItem = next[targetIndex];
    if (currentItem === undefined || targetItem === undefined) {
      return;
    }
    next[index] = targetItem;
    next[targetIndex] = currentItem;
    setDraftIds(next);
  };

  const removeItem = (mediaId: string): void => {
    setDraftIds((prev) => prev.filter((id) => id !== mediaId));
  };

  const addItem = (mediaId: string): void => {
    setDraftIds((prev) => {
      if (prev.length >= MAX_SHOWCASE_ITEMS || prev.includes(mediaId)) {
        return prev;
      }
      return [...prev, mediaId];
    });
  };

  return (
    <Sheet
      visible={visible}
      title={t('profile:showcase.title')}
      onClose={onClose}
      testID="showcase-editor-modal"
      footer={
        <View style={[styles.footerRow, { gap: spacing.sm }]}>
          <Button
            label={t('common:actions.cancel')}
            onPress={onClose}
            variant="outline"
            style={styles.footerButton}
          />
          <Button
            label={t('common:actions.save')}
            onPress={() => {
              onSave(draftIds);
              onClose();
            }}
            style={styles.footerButton}
            testID="showcase-editor-save"
          />
        </View>
      }
    >
      <Text
        style={{
          color: colors.muted,
          fontSize: typography.caption.fontSize,
          lineHeight: typography.caption.lineHeight,
        }}
      >
        {t('profile:showcase.limitHint')}
      </Text>

      <View style={{ gap: spacing.xs }}>
        {selectedItems.length === 0 ? (
          <EmptyState title={t('profile:showcase.empty')} />
        ) : (
          selectedItems.map((item, index) => (
            <View
              key={item.mediaId}
              style={[
                styles.rowCard,
                {
                  backgroundColor: colors.surfaceRaised,
                  borderColor: colors.borderSubtle,
                  borderWidth: highContrast ? 2 : 1,
                  borderRadius: radii.md,
                  padding: spacing.sm,
                  gap: spacing.xs,
                },
              ]}
            >
              <View style={styles.rowMeta}>
                <Text
                  style={{
                    color: colors.text,
                    fontSize: typography.bodyStrong.fontSize,
                    lineHeight: typography.bodyStrong.lineHeight,
                    fontWeight: typography.bodyStrong.fontWeight,
                  }}
                  numberOfLines={1}
                >
                  {`${index + 1}. ${item.title}`}
                </Text>
                <Badge label={t(`common:mediaKinds.${item.kind}`)} tone="neutral" />
              </View>

              <View style={[styles.rowActions, { gap: spacing.xxs }]}>
                <Button
                  label="↑"
                  onPress={() => moveItem(index, -1)}
                  variant="outline"
                  size="sm"
                  disabled={index === 0}
                  accessibilityLabel={t('profile:showcase.reorderUpA11y', { title: item.title })}
                />
                <Button
                  label="↓"
                  onPress={() => moveItem(index, 1)}
                  variant="outline"
                  size="sm"
                  disabled={index === selectedItems.length - 1}
                  accessibilityLabel={t('profile:showcase.reorderDownA11y', { title: item.title })}
                />
                <Button
                  label={t('common:actions.remove')}
                  onPress={() => removeItem(item.mediaId)}
                  variant="ghost"
                  size="sm"
                />
              </View>
            </View>
          ))
        )}
      </View>

      {availableItems.length > 0 ? (
        <View style={{ gap: spacing.xs }}>
          {availableItems.map((item) => {
            const atLimit = draftIds.length >= MAX_SHOWCASE_ITEMS;
            return (
              <View
                key={item.mediaId}
                style={[
                  styles.rowCard,
                  {
                    backgroundColor: colors.surfaceRaised,
                    borderColor: colors.borderSubtle,
                    borderWidth: highContrast ? 2 : 1,
                    borderRadius: radii.md,
                    padding: spacing.sm,
                    gap: spacing.xs,
                  },
                ]}
              >
                <View style={styles.rowMeta}>
                  <Text
                    style={{
                      color: colors.text,
                      fontSize: typography.body.fontSize,
                      lineHeight: typography.body.lineHeight,
                    }}
                    numberOfLines={1}
                  >
                    {item.title}
                  </Text>
                  <Badge label={t(`common:mediaKinds.${item.kind}`)} tone="neutral" />
                </View>
                <Button
                  label={t('common:actions.add')}
                  onPress={() => addItem(item.mediaId)}
                  variant="secondary"
                  size="sm"
                  disabled={atLimit}
                />
              </View>
            );
          })}
        </View>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  footerButton: {
    flex: 1,
  },
  rowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  rowMeta: {
    flex: 1,
    gap: 4,
  },
  rowActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
});
