import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import {
  Badge,
  Button,
  Chip,
  ChipRow,
  ErrorBanner,
  SegmentedControl,
  Sheet,
  Switch,
  TextInput,
  type SegmentedControlOption,
} from '@/components/ui';
import { useTheme } from '@/theme';
import type { PrimaryMediaKind, TrackingStatus, UserMediaEntry } from '@/types';

import type { ManualMediaInput } from './types';
import { useTrackProgress } from './use-track-progress';

export interface ManualMediaModalProps {
  readonly visible: boolean;
  readonly scopeId: string;
  readonly initialTitle?: string;
  readonly initialKind?: PrimaryMediaKind;
  readonly nonce?: string;
  readonly onClose: () => void;
  readonly onCreated?: (entry: UserMediaEntry) => void;
}

type ManualChapterMode = 'counter' | 'label';

const PRIMARY_MEDIA_KINDS: readonly PrimaryMediaKind[] = [
  'movie',
  'series',
  'anime',
  'manga',
  'manhwa',
  'manhua',
];

const INITIAL_STATUSES: readonly TrackingStatus[] = [
  'planned',
  'inProgress',
  'completed',
  'paused',
  'dropped',
];

function parseOptionalPositiveInt(
  raw: string,
): { readonly ok: true; readonly value: number | null } | { readonly ok: false } {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: true, value: null };
  }
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    return { ok: false };
  }
  return { ok: true, value: parsed };
}

function parseOptionalPositiveNumber(
  raw: string,
): { readonly ok: true; readonly value: number | null } | { readonly ok: false } {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: true, value: null };
  }
  const parsed = Number(trimmed.replace(',', '.'));
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return { ok: false };
  }
  return { ok: true, value: parsed };
}

function parseOptionalNonNegativeInt(
  raw: string,
): { readonly ok: true; readonly value: number | null } | { readonly ok: false } {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: true, value: null };
  }
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed < 0) {
    return { ok: false };
  }
  return { ok: true, value: parsed };
}

function parseOptionalNonNegativeNumber(
  raw: string,
): { readonly ok: true; readonly value: number | null } | { readonly ok: false } {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: true, value: null };
  }
  const parsed = Number(trimmed.replace(',', '.'));
  if (!Number.isFinite(parsed) || parsed < 0) {
    return { ok: false };
  }
  return { ok: true, value: parsed };
}

export function ManualMediaModal({
  visible,
  scopeId,
  initialTitle,
  initialKind,
  nonce,
  onClose,
  onCreated,
}: ManualMediaModalProps): ReactElement {
  const { t } = useTranslation(['library', 'common', 'errors']);
  const { colors, typography, highContrast } = useTheme();
  const { createManualMedia, isMutating } = useTrackProgress(scopeId);

  const [kind, setKind] = useState<PrimaryMediaKind>(initialKind ?? 'movie');
  const [status, setStatus] = useState<TrackingStatus>('planned');
  const [statusTouched, setStatusTouched] = useState(false);
  const [title, setTitle] = useState(initialTitle ?? '');
  const [totalUnitsText, setTotalUnitsText] = useState('');
  const [runtimeText, setRuntimeText] = useState('');
  const [initialMovieWatched, setInitialMovieWatched] = useState(false);
  const [initialSeasonText, setInitialSeasonText] = useState('');
  const [initialEpisodeText, setInitialEpisodeText] = useState('');
  const [chapterMode, setChapterMode] = useState<ManualChapterMode>('counter');
  const [initialChapterCountText, setInitialChapterCountText] = useState('');
  const [lastChapterLabel, setLastChapterLabel] = useState('');
  const [initialVolumeCountText, setInitialVolumeCountText] = useState('');

  const [titleError, setTitleError] = useState<string | null>(null);
  const [totalUnitsError, setTotalUnitsError] = useState<string | null>(null);
  const [runtimeError, setRuntimeError] = useState<string | null>(null);
  const [episodeProgressError, setEpisodeProgressError] = useState<string | null>(null);
  const [chapterProgressError, setChapterProgressError] = useState<string | null>(null);
  const [volumeCountError, setVolumeCountError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const prevVisibleRef = useRef(false);
  const prevNonceRef = useRef<string | undefined>(undefined);

  const clearErrors = (): void => {
    setTitleError(null);
    setTotalUnitsError(null);
    setRuntimeError(null);
    setEpisodeProgressError(null);
    setChapterProgressError(null);
    setVolumeCountError(null);
    setSubmitError(null);
  };

  const resetForm = (nextTitle = '', nextKind: PrimaryMediaKind = 'movie'): void => {
    setKind(nextKind);
    setStatus('planned');
    setStatusTouched(false);
    setTitle(nextTitle);
    setTotalUnitsText('');
    setRuntimeText('');
    setInitialMovieWatched(false);
    setInitialSeasonText('');
    setInitialEpisodeText('');
    setChapterMode('counter');
    setInitialChapterCountText('');
    setLastChapterLabel('');
    setInitialVolumeCountText('');
    clearErrors();
  };

  useEffect(() => {
    const justOpened = !prevVisibleRef.current && visible;
    const justClosed = prevVisibleRef.current && !visible;
    const nonceChangedWhileOpen =
      visible && nonce !== undefined && nonce !== prevNonceRef.current;

    if (justOpened || nonceChangedWhileOpen) {
      resetForm(initialTitle ?? '', initialKind ?? 'movie');
    } else if (justClosed) {
      resetForm('', 'movie');
    }

    prevVisibleRef.current = visible;
    prevNonceRef.current = nonce;
  }, [visible, initialTitle, initialKind, nonce]);

  const isReadingKind = kind === 'manga' || kind === 'manhwa' || kind === 'manhua';
  const isEpisodeKind = kind === 'series' || kind === 'anime';
  const isMovieKind = kind === 'movie';
  const showTotalUnits = !isMovieKind;
  const showRuntime = isMovieKind || isEpisodeKind;

  const chapterModeOptions: readonly SegmentedControlOption<ManualChapterMode>[] = [
    { value: 'counter', label: t('library:editor.chapterCounterLabel') },
    { value: 'label', label: t('library:editor.chapterLabelInput') },
  ];

  const handleClose = (): void => {
    resetForm('');
    onClose();
  };

  const handleSelectKind = (nextKind: PrimaryMediaKind): void => {
    setKind(nextKind);
    setEpisodeProgressError(null);
    setChapterProgressError(null);
    setVolumeCountError(null);
    if (nextKind === 'movie' && status === 'completed') {
      setInitialMovieWatched(true);
    }
  };

  const handleSelectStatus = (nextStatus: TrackingStatus): void => {
    setStatus(nextStatus);
    setStatusTouched(true);
    if (isMovieKind) {
      if (nextStatus === 'completed') {
        setInitialMovieWatched(true);
      } else if (nextStatus === 'planned') {
        setInitialMovieWatched(false);
      }
    }
  };

  const handleMovieWatchedChange = (watched: boolean): void => {
    setInitialMovieWatched(watched);
    if (watched) {
      setStatus('completed');
    } else if (status === 'completed') {
      setStatus('planned');
    }
  };

  const maybePromoteToInProgress = (hasInitialValue: boolean): void => {
    if (hasInitialValue && !statusTouched && status === 'planned') {
      setStatus('inProgress');
    }
  };

  const handleSave = async (): Promise<void> => {
    clearErrors();

    const trimmedTitle = title.trim();
    if (trimmedTitle.length === 0) {
      setTitleError(t('errors:validation'));
      return;
    }

    const totalUnitsParsed = showTotalUnits
      ? parseOptionalPositiveInt(totalUnitsText)
      : { ok: true, value: null };
    if (!totalUnitsParsed.ok) {
      setTotalUnitsError(t('errors:validation'));
      return;
    }

    const runtimeParsed = showRuntime
      ? parseOptionalPositiveNumber(runtimeText)
      : { ok: true, value: null };
    if (!runtimeParsed.ok) {
      setRuntimeError(t('errors:validation'));
      return;
    }

    const seasonParsed = isEpisodeKind
      ? parseOptionalNonNegativeInt(initialSeasonText)
      : { ok: true, value: null };
    const episodeParsed = isEpisodeKind
      ? parseOptionalNonNegativeNumber(initialEpisodeText)
      : { ok: true, value: null };
    if (!seasonParsed.ok || !episodeParsed.ok) {
      setEpisodeProgressError(t('errors:invalidEpisodeProgress'));
      return;
    }

    const chapterCountParsed =
      isReadingKind && chapterMode === 'counter'
        ? parseOptionalNonNegativeNumber(initialChapterCountText)
        : { ok: true, value: null };
    if (!chapterCountParsed.ok) {
      setChapterProgressError(t('errors:invalidChapterCount'));
      return;
    }

    const volumeCountParsed = isReadingKind
      ? parseOptionalNonNegativeInt(initialVolumeCountText)
      : { ok: true, value: null };
    if (!volumeCountParsed.ok) {
      setVolumeCountError(t('errors:invalidVolumeCount'));
      return;
    }

    const trimmedChapterLabel = lastChapterLabel.trim();
    const resolvedSeason = seasonParsed.value;
    const resolvedEpisode =
      episodeParsed.value !== null
        ? episodeParsed.value
        : resolvedSeason !== null && resolvedSeason > 1
          ? 0
          : null;

    const input: ManualMediaInput = {
      kind,
      title: trimmedTitle,
      totalUnits: totalUnitsParsed.value,
      runtimeMinutes: runtimeParsed.value,
      lastChapterLabel:
        isReadingKind && chapterMode === 'label' && trimmedChapterLabel.length > 0
          ? trimmedChapterLabel
          : null,
      initialStatus: status,
      ...(isMovieKind ? { initialMovieWatched } : {}),
      ...(isEpisodeKind && (resolvedSeason !== null || resolvedEpisode !== null)
        ? {
            initialSeasonNumber: resolvedSeason,
            initialEpisodeNumber: resolvedEpisode ?? 0,
          }
        : {}),
      ...(isReadingKind && chapterMode === 'counter' && chapterCountParsed.value !== null
        ? { initialChapterCount: chapterCountParsed.value }
        : {}),
      ...(isReadingKind && volumeCountParsed.value !== null
        ? { initialVolumeCount: volumeCountParsed.value }
        : {}),
    };

    try {
      const created = await createManualMedia({ input });
      resetForm('');
      if (onCreated !== undefined) {
        onCreated(created.entry);
      }
      onClose();
    } catch {
      setSubmitError(t('errors:saveFailed'));
    }
  };

  const totalUnitsField = showTotalUnits ? (
    <TextInput
      label={t('library:manual.totalUnitsLabel')}
      value={totalUnitsText}
      onChangeText={(next) => {
        setTotalUnitsText(next);
        if (totalUnitsError !== null) {
          setTotalUnitsError(null);
        }
      }}
      placeholder={t('library:manual.totalUnitsPlaceholder')}
      keyboardType="number-pad"
      error={totalUnitsError}
      testID="manual-media-total-units-input"
    />
  ) : null;

  const runtimeField = showRuntime ? (
    <TextInput
      label={t('library:manual.runtimeLabel')}
      value={runtimeText}
      onChangeText={(next) => {
        setRuntimeText(next);
        if (runtimeError !== null) {
          setRuntimeError(null);
        }
      }}
      placeholder={t('library:manual.runtimePlaceholder')}
      keyboardType="decimal-pad"
      error={runtimeError}
      testID="manual-media-runtime-input"
    />
  ) : null;

  return (
    <Sheet
      visible={visible}
      title={t('library:manual.title')}
      onClose={handleClose}
      testID="manual-media-modal"
      footer={
        <Button
          label={t('library:manual.addAction')}
          leftSlot={<Ionicons name="add" size={19} color={colors.onAccent} />}
          onPress={() => {
            void handleSave();
          }}
          variant="primary"
          fullWidth
          loading={isMutating}
          testID="manual-media-save-button"
        />
      }
    >
      <View style={styles.introBlock}>
        <Text
          style={{
            color: colors.muted,
            fontSize: typography.body.fontSize - 1,
            lineHeight: typography.body.lineHeight - 1,
          }}
        >
          {t('library:manual.description')}
        </Text>
        <View style={styles.badgeRow}>
          <Badge label={t('common:badges.private')} tone="neutral" iconName="lock-closed-outline" />
          <Badge label={t('common:badges.manual')} tone="softAccent" />
        </View>
      </View>

      {submitError !== null ? (
        <ErrorBanner
          message={submitError}
          tone="danger"
          onDismiss={() => setSubmitError(null)}
          testID="manual-media-error-banner"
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
          {t('library:manual.kindLabel')}
        </Text>
        <ChipRow
          accessibilityLabel={t('library:manual.kindLabel')}
          testID="manual-media-kind-tabs"
        >
          {PRIMARY_MEDIA_KINDS.map((itemKind) => (
            <Chip
              key={itemKind}
              label={t(`common:mediaKinds.${itemKind}`)}
              selected={kind === itemKind}
              onPress={() => handleSelectKind(itemKind)}
              testID={`manual-media-kind-chip-${itemKind}`}
            />
          ))}
        </ChipRow>
      </View>

      <View style={styles.fieldGroup}>
        <Text
          style={{
            color: colors.text,
            fontSize: typography.label.fontSize,
            lineHeight: typography.label.lineHeight,
            fontWeight: '700',
          }}
        >
          {t('library:manual.statusLabel')}
        </Text>
        <ChipRow
          accessibilityLabel={t('library:manual.statusLabel')}
          testID="manual-media-status-tabs"
        >
          {INITIAL_STATUSES.map((itemStatus) => (
            <Chip
              key={itemStatus}
              label={t(`library:statuses.${itemStatus}`)}
              selected={status === itemStatus}
              onPress={() => handleSelectStatus(itemStatus)}
              testID={`manual-media-status-chip-${itemStatus}`}
            />
          ))}
        </ChipRow>
      </View>

      <TextInput
        label={t('library:manual.titleLabel')}
        value={title}
        onChangeText={(next) => {
          setTitle(next);
          if (titleError !== null) {
            setTitleError(null);
          }
        }}
        placeholder={t('library:manual.titlePlaceholder')}
        error={titleError}
        clearable
        testID="manual-media-title-input"
      />

      {showTotalUnits && showRuntime ? (
        <View style={styles.splitRow}>
          <View style={styles.splitCol}>{totalUnitsField}</View>
          <View style={styles.splitCol}>{runtimeField}</View>
        </View>
      ) : (
        <>
          {totalUnitsField}
          {runtimeField}
        </>
      )}

      <View
        style={[
          styles.progressCard,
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
            fontSize: typography.label.fontSize,
            lineHeight: typography.label.lineHeight,
            fontWeight: '700',
          }}
        >
          {t('library:manual.initialProgressTitle')}
        </Text>

        {isMovieKind ? (
          <Switch
            label={t('library:manual.initialMovieWatchedLabel')}
            value={initialMovieWatched}
            onValueChange={handleMovieWatchedChange}
            testID="manual-media-initial-movie-watched-switch"
          />
        ) : null}

        {isEpisodeKind ? (
          <View style={styles.splitRow}>
            <View style={styles.splitCol}>
              <TextInput
                label={t('library:manual.initialSeasonLabel')}
                value={initialSeasonText}
                onChangeText={(next) => {
                  setInitialSeasonText(next);
                  if (episodeProgressError !== null) {
                    setEpisodeProgressError(null);
                  }
                  const parsed = Number(next.trim());
                  maybePromoteToInProgress(Number.isInteger(parsed) && parsed > 1);
                }}
                placeholder={t('library:editor.seasonNumberPlaceholder')}
                keyboardType="number-pad"
                error={episodeProgressError}
                testID="manual-media-initial-season-input"
              />
            </View>
            <View style={styles.splitCol}>
              <TextInput
                label={t('library:manual.initialEpisodeLabel')}
                value={initialEpisodeText}
                onChangeText={(next) => {
                  setInitialEpisodeText(next);
                  if (episodeProgressError !== null) {
                    setEpisodeProgressError(null);
                  }
                  const parsed = Number(next.trim().replace(',', '.'));
                  maybePromoteToInProgress(Number.isFinite(parsed) && parsed > 0);
                }}
                placeholder={t('library:editor.episodeNumberPlaceholder')}
                keyboardType="decimal-pad"
                error={episodeProgressError}
                testID="manual-media-initial-episode-input"
              />
            </View>
          </View>
        ) : null}

        {isReadingKind ? (
          <View style={styles.readingProgressStack}>
            <SegmentedControl
              options={chapterModeOptions}
              value={chapterMode}
              onChange={(nextMode) => {
                setChapterMode(nextMode);
                setChapterProgressError(null);
              }}
              accessibilityLabel={t('library:editor.chapterModeLabel')}
              testID="manual-media-chapter-mode-control"
            />

            {chapterMode === 'counter' ? (
              <View style={styles.splitRow}>
                <View style={styles.splitCol}>
                  <TextInput
                    label={t('library:manual.initialChapterLabel')}
                    value={initialChapterCountText}
                    onChangeText={(next) => {
                      setInitialChapterCountText(next);
                      if (chapterProgressError !== null) {
                        setChapterProgressError(null);
                      }
                      const parsed = Number(next.trim().replace(',', '.'));
                      maybePromoteToInProgress(Number.isFinite(parsed) && parsed > 0);
                    }}
                    placeholder="0"
                    keyboardType="decimal-pad"
                    error={chapterProgressError}
                    testID="manual-media-initial-chapter-input"
                  />
                </View>
                <View style={styles.splitCol}>
                  <TextInput
                    label={t('library:manual.initialVolumeLabel')}
                    value={initialVolumeCountText}
                    onChangeText={(next) => {
                      setInitialVolumeCountText(next);
                      if (volumeCountError !== null) {
                        setVolumeCountError(null);
                      }
                      const parsed = Number(next.trim());
                      maybePromoteToInProgress(Number.isInteger(parsed) && parsed > 0);
                    }}
                    placeholder="0"
                    keyboardType="number-pad"
                    error={volumeCountError}
                    testID="manual-media-initial-volume-input"
                  />
                </View>
              </View>
            ) : (
              <View style={styles.readingProgressStack}>
                <TextInput
                  label={t('library:editor.chapterLabelInput')}
                  value={lastChapterLabel}
                  onChangeText={(next) => {
                    setLastChapterLabel(next);
                    maybePromoteToInProgress(next.trim().length > 0);
                  }}
                  placeholder={t('library:editor.chapterLabelInput')}
                  clearable
                  testID="manual-media-chapter-label-input"
                />
                <TextInput
                  label={t('library:manual.initialVolumeLabel')}
                  value={initialVolumeCountText}
                  onChangeText={(next) => {
                    setInitialVolumeCountText(next);
                    if (volumeCountError !== null) {
                      setVolumeCountError(null);
                    }
                    const parsed = Number(next.trim());
                    maybePromoteToInProgress(Number.isInteger(parsed) && parsed > 0);
                  }}
                  placeholder="0"
                  keyboardType="number-pad"
                  error={volumeCountError}
                  testID="manual-media-initial-volume-input"
                />
              </View>
            )}
          </View>
        ) : null}
      </View>

      <Text
        style={{
          color: colors.muted,
          fontSize: typography.micro.fontSize,
          lineHeight: typography.micro.lineHeight,
        }}
      >
        {t('library:manual.subtitle')}
      </Text>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  introBlock: {
    gap: 8,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  fieldGroup: {
    gap: 6,
  },
  splitRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  splitCol: {
    flex: 1,
    minWidth: 0,
  },
  progressCard: {
    borderRadius: 15,
    padding: 13,
    gap: 10,
  },
  readingProgressStack: {
    gap: 10,
  },
});
