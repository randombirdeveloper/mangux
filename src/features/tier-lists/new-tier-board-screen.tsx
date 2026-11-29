import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { HeadBar } from '@/components/head-bar';
import {
  Button,
  ErrorBanner,
  SegmentedControl,
  Select,
  TextInput,
  type SegmentedControlOption,
  type SelectOption,
} from '@/components/ui';
import { useTheme } from '@/theme';
import {
  getUnicodeCodePointLength,
  hasControlCharacters,
  normalizeTierText,
} from './schemas';
import { useTierListsRepository } from './tier-list-context';
import {
  DEFAULT_TIER_DEFINITIONS,
  TIER_BOARD_DESCRIPTION_MAX_LENGTH,
  TIER_BOARD_TITLE_MAX_LENGTH,
  type TierBoardKind,
  type TierBoardRecord,
} from './types';
import { useTierLists } from './use-tier-lists';

type PresetMode = 'blank' | 'fromTemplate' | 'duplicate';

export interface NewTierBoardScreenProps {
  readonly scopeId: string;
  readonly initialKind?: TierBoardKind;
  readonly fromBoardId?: string;
  readonly onBack?: () => void;
  readonly onCreated: (board: TierBoardRecord) => void;
  readonly testID?: string;
}

const PREVIEW_KEY_BY_LABEL: Readonly<
  Record<string, 's' | 'a' | 'b' | 'c' | 'd'>
> = {
  S: 's',
  A: 'a',
  B: 'b',
  C: 'c',
  D: 'd',
};

export function NewTierBoardScreen({
  scopeId,
  initialKind = 'list',
  fromBoardId,
  onBack,
  onCreated,
  testID,
}: NewTierBoardScreenProps): ReactElement {
  const { t } = useTranslation(['tierLists', 'common', 'errors']);
  const { theme, colors, typography, highContrast, textScaleMultiplier } = useTheme();
  const insets = useSafeAreaInsets();
  const repository = useTierListsRepository();
  const tierLists = useTierLists(scopeId);

  const [kind, setKind] = useState<TierBoardKind>(initialKind);
  const [preset, setPreset] = useState<PresetMode>('blank');
  const [selectedSourceBoardId, setSelectedSourceBoardId] = useState<string>(fromBoardId ?? '');
  const [titleDraft, setTitleDraft] = useState('');
  const [descriptionDraft, setDescriptionDraft] = useState('');
  const [titleError, setTitleError] = useState<string | null>(null);
  const [descriptionError, setDescriptionError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [sourceBannerTitle, setSourceBannerTitle] = useState<string | null>(null);

  useEffect(() => {
    if (fromBoardId === undefined || fromBoardId.trim().length === 0) {
      return;
    }
    let active = true;
    const loadSource = async (): Promise<void> => {
      await repository.initialize();
      const source = await repository.getBoard(scopeId, fromBoardId);
      if (!active || source === null || source.document === null) {
        return;
      }
      const sourceDoc = source.document;
      setSelectedSourceBoardId(source.boardId);
      setSourceBannerTitle(sourceDoc.title);
      if (sourceDoc.kind === 'template') {
        setKind('list');
        setPreset('fromTemplate');
        setTitleDraft(sourceDoc.title);
      } else {
        setKind(sourceDoc.kind);
        setPreset('duplicate');
        setTitleDraft(sourceDoc.title);
      }
      setDescriptionDraft(sourceDoc.description);
    };
    void loadSource();
    return () => {
      active = false;
    };
  }, [fromBoardId, repository, scopeId]);

  const kindOptions: readonly SegmentedControlOption<TierBoardKind>[] = useMemo(
    () => [
      { value: 'list', label: t('tierLists:create.kindList') },
      { value: 'template', label: t('tierLists:create.kindTemplate') },
    ],
    [t],
  );

  const presetOptions = useMemo<readonly SelectOption<PresetMode>[]>(() => {
    const options: SelectOption<PresetMode>[] = [
      { value: 'blank', label: t('tierLists:create.presetBlank') },
    ];
    if (tierLists.templates.length > 0 && kind === 'list') {
      options.push({
        value: 'fromTemplate',
        label: t('tierLists:create.presetFromTemplate'),
      });
    }
    if (tierLists.boards.length > 0) {
      options.push({
        value: 'duplicate',
        label: t('tierLists:create.presetDuplicate'),
      });
    }
    return options;
  }, [kind, t, tierLists.boards.length, tierLists.templates.length]);

  const sourceCandidates = useMemo<readonly SelectOption<string>[]>(() => {
    const pool = preset === 'fromTemplate' ? tierLists.templates : tierLists.boards;
    return pool
      .filter((board) => board.document !== null)
      .map((board) => ({
        value: board.boardId,
        label: board.document?.title ?? board.boardId,
      }));
  }, [preset, tierLists.boards, tierLists.templates]);

  useEffect(() => {
    if (preset === 'blank') {
      return;
    }
    if (sourceCandidates.length === 0) {
      setPreset('blank');
      return;
    }
    const exists = sourceCandidates.some((opt) => opt.value === selectedSourceBoardId);
    if (!exists && sourceCandidates[0] !== undefined) {
      setSelectedSourceBoardId(sourceCandidates[0].value);
    }
  }, [preset, selectedSourceBoardId, sourceCandidates]);

  const validateInputs = (): boolean => {
    const normalizedTitle = normalizeTierText(titleDraft);
    const normalizedDesc = normalizeTierText(descriptionDraft);
    let valid = true;

    if (hasControlCharacters(normalizedTitle)) {
      setTitleError(t('tierLists:editor.validation.controlCharsNotAllowed'));
      valid = false;
    } else if (getUnicodeCodePointLength(normalizedTitle) === 0) {
      setTitleError(t('tierLists:editor.validation.titleRequired'));
      valid = false;
    } else if (getUnicodeCodePointLength(normalizedTitle) > TIER_BOARD_TITLE_MAX_LENGTH) {
      setTitleError(
        t('tierLists:editor.validation.titleTooLong', { max: TIER_BOARD_TITLE_MAX_LENGTH }),
      );
      valid = false;
    } else {
      setTitleError(null);
    }

    if (hasControlCharacters(normalizedDesc)) {
      setDescriptionError(t('tierLists:editor.validation.controlCharsNotAllowed'));
      valid = false;
    } else if (
      getUnicodeCodePointLength(normalizedDesc) > TIER_BOARD_DESCRIPTION_MAX_LENGTH
    ) {
      setDescriptionError(
        t('tierLists:editor.validation.descriptionTooLong', {
          max: TIER_BOARD_DESCRIPTION_MAX_LENGTH,
        }),
      );
      valid = false;
    } else {
      setDescriptionError(null);
    }

    return valid;
  };

  const handleSubmit = async (): Promise<void> => {
    setSubmitError(null);
    if (!validateInputs()) {
      return;
    }
    const title = normalizeTierText(titleDraft);
    const description = normalizeTierText(descriptionDraft);

    try {
      let created: TierBoardRecord;
      if (preset === 'fromTemplate' && selectedSourceBoardId.length > 0) {
        created = await tierLists.cloneTemplateToBoard(selectedSourceBoardId, { title });
      } else if (preset === 'duplicate' && selectedSourceBoardId.length > 0) {
        created = await tierLists.duplicateBoard(selectedSourceBoardId, { title });
      } else {
        created = await tierLists.createBoard({
          kind,
          title,
          description,
        });
      }
      onCreated(created);
    } catch {
      setSubmitError(
        kind === 'template'
          ? t('tierLists:errors.templateLimitReached')
          : t('tierLists:errors.listLimitReached'),
      );
    }
  };

  const headlineFontSize = Math.round(38 * Math.min(textScaleMultiplier, 1.2));
  const headlineLineHeight = Math.round(40 * Math.min(textScaleMultiplier, 1.2));

  return (
    <View
      style={[styles.container, { backgroundColor: colors.surface }]}
      testID={testID ?? 'new-tier-board-screen'}
    >
      <HeadBar
        title={t('tierLists:title')}
        showBack={onBack !== undefined}
        {...(onBack !== undefined ? { onBack } : {})}
      />

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.lead}>
          <Text
            accessibilityRole="header"
            style={{
              color: colors.text,
              fontSize: headlineFontSize,
              lineHeight: headlineLineHeight,
              fontWeight: '700',
              letterSpacing: -1.4,
            }}
          >
            {kind === 'template'
              ? t('tierLists:create.titleTemplate')
              : t('tierLists:create.title')}
          </Text>
          <Text
            style={{
              color: colors.muted,
              fontSize: typography.body.fontSize - 1,
              lineHeight: typography.body.lineHeight - 1,
            }}
          >
            {t('tierLists:create.subtitle')}
          </Text>
        </View>

        {sourceBannerTitle !== null ? (
          <ErrorBanner
            message={t('tierLists:create.sourceTemplateBanner', { title: sourceBannerTitle })}
            tone="info"
          />
        ) : null}

        {submitError !== null ? (
          <ErrorBanner
            message={submitError}
            tone="danger"
            onDismiss={() => setSubmitError(null)}
          />
        ) : null}

        <View style={styles.fieldGroup}>
          <Text
            style={{
              color: colors.text,
              fontSize: typography.label.fontSize,
              lineHeight: typography.label.lineHeight,
              fontWeight: '700',
            }}
          >
            {t('tierLists:create.kindLabel')}
          </Text>
          <SegmentedControl
            options={kindOptions}
            value={kind}
            onChange={(next) => {
              setKind(next);
              if (next === 'template' && preset === 'fromTemplate') {
                setPreset('blank');
              }
            }}
            testID="new-board-kind-tabs"
          />
        </View>

        <TextInput
          label={t('tierLists:create.titleLabel')}
          value={titleDraft}
          onChangeText={(next) => {
            setTitleDraft(next);
            setTitleError(null);
          }}
          placeholder={t('tierLists:create.titlePlaceholder')}
          error={titleError}
          testID="new-board-title-input"
        />

        <TextInput
          label={t('tierLists:create.descriptionLabel')}
          value={descriptionDraft}
          onChangeText={(next) => {
            setDescriptionDraft(next);
            setDescriptionError(null);
          }}
          placeholder={t('tierLists:create.descriptionPlaceholder')}
          multiline
          numberOfLines={3}
          error={descriptionError}
          testID="new-board-description-input"
        />

        <Select
          label={t('tierLists:create.presetLabel')}
          value={preset}
          options={presetOptions}
          onChange={setPreset}
          testID="new-board-preset-select"
        />

        {preset !== 'blank' && sourceCandidates.length > 0 ? (
          <Select
            label={
              preset === 'fromTemplate'
                ? t('tierLists:create.presetFromTemplate')
                : t('tierLists:create.presetDuplicate')
            }
            value={selectedSourceBoardId}
            options={sourceCandidates}
            onChange={setSelectedSourceBoardId}
            testID="new-board-source-select"
          />
        ) : null}

        <View style={styles.layoutExample}>
          {DEFAULT_TIER_DEFINITIONS.map((tierDef) => {
            const swatch = theme.tierColors[tierDef.colorKey];
            const previewKey = PREVIEW_KEY_BY_LABEL[tierDef.label];
            const previewLabel =
              previewKey !== undefined
                ? t(`tierLists:create.tierPreviewNames.${previewKey}`)
                : '';
            return (
              <View
                key={tierDef.label}
                style={[
                  styles.layoutRow,
                  {
                    backgroundColor: colors.surfaceRaised,
                    borderColor: highContrast ? colors.border : colors.borderSubtle,
                    borderWidth: highContrast ? 1.5 : 1,
                  },
                ]}
              >
                <View
                  style={[
                    styles.layoutRank,
                    { backgroundColor: swatch.background },
                  ]}
                >
                  <Text
                    style={{
                      color: swatch.text,
                      fontSize: 11,
                      fontWeight: '700',
                    }}
                  >
                    {tierDef.label}
                  </Text>
                </View>
                <Text
                  style={{
                    color: colors.muted,
                    fontSize: 11,
                  }}
                  numberOfLines={1}
                >
                  {previewLabel}
                </Text>
              </View>
            );
          })}
        </View>
      </ScrollView>

      <View
        style={[
          styles.dock,
          {
            backgroundColor: colors.surface,
            borderTopColor: colors.borderSubtle,
            borderTopWidth: highContrast ? 2 : 1,
            paddingBottom: Math.max(insets.bottom, 10),
          },
        ]}
      >
        <Button
          label={
            kind === 'template'
              ? t('tierLists:create.submitTemplate')
              : t('tierLists:create.submitList')
          }
          variant="primary"
          leftSlot={<Ionicons name="add" size={19} color={colors.onAccent} />}
          loading={tierLists.isMutating}
          fullWidth
          onPress={() => {
            void handleSubmit();
          }}
          testID="new-board-submit-button"
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 24,
    gap: 12,
  },
  lead: {
    gap: 8,
    marginBottom: 8,
  },
  fieldGroup: {
    gap: 6,
  },
  layoutExample: {
    gap: 3,
    borderRadius: 12,
    overflow: 'hidden',
  },
  layoutRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 27,
    borderRadius: 6,
    overflow: 'hidden',
  },
  layoutRank: {
    width: 34,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dock: {
    paddingHorizontal: 20,
    paddingTop: 10,
  },
});
