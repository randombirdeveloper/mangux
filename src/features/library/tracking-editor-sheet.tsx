import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { MediaCard } from '@/components/media-card';
import {
  Badge,
  Button,
  Chip,
  ChipRow,
  Dialog,
  ErrorBanner,
  IconButton,
  SegmentedControl,
  Select,
  Sheet,
  Skeleton,
  Switch,
  TextInput,
  type SegmentedControlOption,
  type SelectOption,
} from '@/components/ui';
import { formatLocalizedDate } from '@/i18n';
import { useTheme } from '@/theme';
import type {
  CatalogMediaDetail,
  MediaUnit,
  TrackingEventRecord,
  TrackingEventType,
  TrackingStatus,
  UiLanguage,
  UserMediaEntry,
} from '@/types';

import {
  computeEntryProgressPercent,
  formatEntryProgressText,
} from './progress-summary';
import {
  buildSeasonNumberMap,
  internalScoreToUi,
  parseEpisodePositionFromUnit,
  resolveEpisodeProgressFromUnits,
} from './rules';
import { useLibraryTags, useMediaTrackingDetail, useTrackingHistory } from './use-library';
import { useProgressSummaryTranslator, useTrackProgress } from './use-track-progress';

export interface TrackingEditorSheetProps {
  readonly visible: boolean;
  readonly scopeId: string;
  readonly entry: UserMediaEntry | null;
  readonly catalogDetail?: CatalogMediaDetail | null;
  readonly onClose: () => void;
}

type ScoreSelectValue = 'unrated' | `${number}`;
type EditableChapterMode = 'counter' | 'label';

const NONE_CHAPTER_UNIT_VALUE = '__none__';
const NO_SEASON_SELECT_VALUE = '__no_season__';

const TRACKING_STATUSES: readonly TrackingStatus[] = [
  'planned',
  'inProgress',
  'completed',
  'paused',
  'dropped',
];

const HALF_STEP_SCORES: readonly number[] = [
  0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10,
];

function scoreToSelectValue(score: number | null): ScoreSelectValue {
  const uiScore = internalScoreToUi(score);
  if (uiScore === null) {
    return 'unrated';
  }
  return `${uiScore}`;
}

function selectValueToUiScore(value: ScoreSelectValue): number | null {
  if (value === 'unrated') {
    return null;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function resolveUiLanguage(language: string): UiLanguage {
  return language.startsWith('tr') ? 'tr' : 'en';
}

function formatEventTypeLabel(eventType: TrackingEventType, isTurkish: boolean): string {
  switch (eventType) {
    case 'add':
      return isTurkish ? 'Listeye eklendi' : 'Added to list';
    case 'complete_movie':
      return isTurkish ? 'Film izlendi' : 'Movie watched';
    case 'undo_movie':
      return isTurkish ? 'Film izleme geri alındı' : 'Movie watch undone';
    case 'complete_unit':
      return isTurkish ? 'Bölüm tamamlandı' : 'Unit completed';
    case 'undo_unit':
      return isTurkish ? 'Bölüm geri alındı' : 'Unit undone';
    case 'set_episode_progress':
      return isTurkish ? 'Bölüm konumu güncellendi' : 'Episode progress updated';
    case 'set_chapter_units':
      return isTurkish ? 'Okunan bölümler güncellendi' : 'Chapters updated';
    case 'set_counter':
      return isTurkish ? 'Bölüm sayacı güncellendi' : 'Chapter counter updated';
    case 'set_label':
      return isTurkish ? 'Bölüm etiketi güncellendi' : 'Chapter label updated';
    case 'status_change':
      return isTurkish ? 'Durum değişti' : 'Status changed';
    case 'set_score':
      return isTurkish ? 'Puan güncellendi' : 'Score updated';
    case 'set_note':
      return isTurkish ? 'Özel not güncellendi' : 'Private note updated';
    case 'set_favorite':
      return isTurkish ? 'Favori güncellendi' : 'Favorite updated';
    case 'set_showcase':
      return isTurkish ? 'Vitrin güncellendi' : 'Showcase updated';
    case 'start_rewatch':
      return isTurkish ? 'Tekrar izleme başlatıldı' : 'Rewatch started';
    case 'resolve_conflict':
      return isTurkish ? 'Çakışma çözüldü' : 'Conflict resolved';
    case 'delete_entry':
      return isTurkish ? 'Kayıt silindi' : 'Entry deleted';
  }
}

function isUndoableEventType(eventType: TrackingEventType): boolean {
  return (
    eventType !== 'undo_movie' &&
    eventType !== 'undo_unit' &&
    eventType !== 'delete_entry' &&
    eventType !== 'resolve_conflict'
  );
}

function sortUnitsByOrder(units: readonly MediaUnit[]): MediaUnit[] {
  return [...units].sort((left, right) => {
    if (left.sortKey !== right.sortKey) {
      return left.sortKey - right.sortKey;
    }
    return left.id.localeCompare(right.id);
  });
}

function adjustStepperValue(
  raw: string,
  delta: -1 | 1,
  options: { readonly min: number; readonly allowEmpty: boolean },
): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    if (delta > 0) {
      return '1';
    }
    return options.allowEmpty ? '' : String(options.min);
  }
  const parsed = Number(trimmed.replace(',', '.'));
  if (!Number.isFinite(parsed)) {
    return options.allowEmpty ? '' : String(options.min);
  }
  if (delta > 0) {
    return String(Math.max(options.min, Math.floor(parsed) + 1));
  }
  if (options.allowEmpty && parsed <= options.min) {
    return '';
  }
  const floored = Math.floor(parsed);
  if (parsed > floored) {
    return String(Math.max(options.min, floored));
  }
  return String(Math.max(options.min, floored - 1));
}

function formatUnitOptionLabel(unit: MediaUnit): string {
  if (unit.title !== null && unit.title.trim().length > 0) {
    return `${unit.numberLabel} · ${unit.title}`;
  }
  return unit.numberLabel;
}

function normalizeTagKey(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').toLowerCase();
}

function normalizeTagDisplay(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').slice(0, 40);
}

function areTagListsEqual(left: readonly string[], right: readonly string[]): boolean {
  const leftKeys = Array.from(new Set(left.map(normalizeTagKey).filter((k) => k.length > 0))).sort();
  const rightKeys = Array.from(new Set(right.map(normalizeTagKey).filter((k) => k.length > 0))).sort();
  if (leftKeys.length !== rightKeys.length) {
    return false;
  }
  return leftKeys.every((value, index) => value === rightKeys[index]);
}

interface EpisodeSeasonGroup {
  readonly seasonNumber: number | null;
  readonly title: string | null;
  readonly units: readonly MediaUnit[];
}

export function TrackingEditorSheet({
  visible,
  scopeId,
  entry,
  catalogDetail = null,
  onClose,
}: TrackingEditorSheetProps): ReactElement {
  const { t, i18n } = useTranslation(['library', 'common', 'errors']);
  const { colors, spacing, typography, highContrast } = useTheme();
  const uiLanguage = resolveUiLanguage(i18n.language);
  const isTurkish = uiLanguage === 'tr';

  const {
    completeMovie,
    setEpisodeProgress,
    setChapterUnits,
    setChapterCounter,
    setChapterLabel,
    convertChapterModeToUnits,
    updateStatus,
    setScore,
    setFavorite,
    setShowcase,
    setPrivateNote,
    startRewatch,
    undoAction,
    deleteEntry,
    isMutating,
  } = useTrackProgress(scopeId);

  const history = useTrackingHistory(scopeId, entry?.mediaId, 10, {
    enabled: visible && entry !== null,
  });

  const mediaDetail = useMediaTrackingDetail(
    scopeId,
    visible && entry !== null ? entry.mediaId : '',
  );

  const { tagsByMediaId, scopeTags, setEntryTags } = useLibraryTags(scopeId, {
    enabled: visible && entry !== null,
  });

  const [status, setStatus] = useState<TrackingStatus>('planned');
  const [scoreValue, setScoreValue] = useState<ScoreSelectValue>('unrated');
  const [chapterEditMode, setChapterEditMode] = useState<EditableChapterMode>('counter');
  const [chapterCountText, setChapterCountText] = useState('0');
  const [chapterLabelText, setChapterLabelText] = useState('');
  const [volumeCountText, setVolumeCountText] = useState('0');
  const [selectedChapterUnitId, setSelectedChapterUnitId] = useState<string>(NONE_CHAPTER_UNIT_VALUE);
  const [forceManualChapterMode, setForceManualChapterMode] = useState(false);
  const [seasonNumberText, setSeasonNumberText] = useState('');
  const [episodeNumberText, setEpisodeNumberText] = useState('0');
  const [selectedEpisodeSeason, setSelectedEpisodeSeason] = useState<string>(NO_SEASON_SELECT_VALUE);
  const [selectedEpisodeValue, setSelectedEpisodeValue] = useState<string>('0');
  const [movieWatchedDraft, setMovieWatchedDraft] = useState(false);
  const [isFavorite, setIsFavorite] = useState(false);
  const [showInShowcase, setShowInShowcase] = useState(false);
  const [privateNote, setPrivateNoteDraft] = useState('');
  const [selectedTags, setSelectedTags] = useState<readonly string[]>([]);
  const [customTagText, setCustomTagText] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [deleteConfirmVisible, setDeleteConfirmVisible] = useState(false);

  const episodeDirtyRef = useRef(false);
  const chapterUnitsDirtyRef = useRef(false);
  const movieDirtyRef = useRef(false);
  const tagsDirtyRef = useRef(false);
  const lastOpenedKeyRef = useRef<string | null>(null);

  const seasonNumberById = useMemo(
    () => buildSeasonNumberMap(catalogDetail?.seasons),
    [catalogDetail?.seasons],
  );

  const episodeUnits = useMemo(
    () =>
      sortUnitsByOrder(
        (catalogDetail?.units ?? []).filter(
          (unit) => unit.unitType === 'episode' && !unit.isSpecial && unit.isReleased,
        ),
      ),
    [catalogDetail?.units],
  );

  const chapterUnits = useMemo(
    () =>
      sortUnitsByOrder(
        (catalogDetail?.units ?? []).filter(
          (unit) => unit.unitType === 'chapter' && !unit.isSpecial && unit.isReleased,
        ),
      ),
    [catalogDetail?.units],
  );

  const episodeSeasonGroups = useMemo((): readonly EpisodeSeasonGroup[] => {
    if (episodeUnits.length === 0) {
      return [];
    }
    const seasonTitleByNumber = new Map<number, string | null>();
    for (const season of catalogDetail?.seasons ?? []) {
      if (!season.isSpecial) {
        seasonTitleByNumber.set(season.seasonNumber, season.title);
      }
    }
    const grouped = new Map<number | null, MediaUnit[]>();
    for (const unit of episodeUnits) {
      const pos = parseEpisodePositionFromUnit(unit, seasonNumberById);
      const seasonNumber = pos?.seasonNumber ?? null;
      const bucket = grouped.get(seasonNumber);
      if (bucket !== undefined) {
        bucket.push(unit);
      } else {
        grouped.set(seasonNumber, [unit]);
      }
    }
    return Array.from(grouped.entries())
      .sort(([left], [right]) => {
        if (left === null && right === null) {
          return 0;
        }
        if (left === null) {
          return 1;
        }
        if (right === null) {
          return -1;
        }
        return left - right;
      })
      .map(([seasonNumber, units]) => ({
        seasonNumber,
        title: seasonNumber !== null ? (seasonTitleByNumber.get(seasonNumber) ?? null) : null,
        units,
      }));
  }, [catalogDetail?.seasons, episodeUnits, seasonNumberById]);

  const hasCatalogEpisodeSelect = episodeUnits.length > 0;
  const hasEpisodeSeasons = episodeSeasonGroups.some((group) => group.seasonNumber !== null);

  const activeCompletedUnitIds = useMemo(() => {
    const set = new Set<string>();
    if (entry === null) {
      return set;
    }
    for (const record of mediaDetail.unitProgress) {
      if (
        record.mediaId === entry.mediaId &&
        record.runId === entry.activeRunId &&
        record.undoneAt === null
      ) {
        set.add(record.unitId);
      }
    }
    return set;
  }, [entry, mediaDetail.unitProgress]);

  const activeMovieRecord = useMemo(() => {
    if (entry === null || entry.trackingFormat !== 'movie') {
      return undefined;
    }
    return mediaDetail.unitProgress.find(
      (record) =>
        record.mediaId === entry.mediaId &&
        record.runId === entry.activeRunId &&
        record.unitType === 'movie' &&
        record.undoneAt === null,
    );
  }, [entry, mediaDetail.unitProgress]);

  const latestCompletedChapterUnitId = useMemo(() => {
    if (entry === null || entry.trackingFormat !== 'chapter' || chapterUnits.length === 0) {
      return NONE_CHAPTER_UNIT_VALUE;
    }
    const completedSet = new Set<string>([
      ...(entry.chapterProgress.mode === 'units' ? entry.chapterProgress.completedUnitIds : []),
      ...activeCompletedUnitIds,
    ]);
    for (let index = chapterUnits.length - 1; index >= 0; index -= 1) {
      const candidate = chapterUnits[index];
      if (candidate !== undefined && completedSet.has(candidate.id)) {
        return candidate.id;
      }
    }
    return NONE_CHAPTER_UNIT_VALUE;
  }, [activeCompletedUnitIds, chapterUnits, entry]);

  const resolvedInitialEpisode = useMemo((): {
    readonly seasonNumber: number | null;
    readonly episodeNumber: number;
  } => {
    if (entry === null || entry.trackingFormat !== 'episode') {
      return { seasonNumber: null, episodeNumber: 0 };
    }
    if (entry.episodeProgress !== undefined && entry.episodeProgress !== null) {
      return {
        seasonNumber: entry.episodeProgress.seasonNumber,
        episodeNumber: entry.episodeProgress.episodeNumber,
      };
    }
    if (episodeUnits.length > 0) {
      const fromUnits = resolveEpisodeProgressFromUnits(
        catalogDetail?.units ?? [],
        catalogDetail?.seasons,
        activeCompletedUnitIds,
      );
      if (fromUnits !== null) {
        return fromUnits;
      }
    }
    return { seasonNumber: null, episodeNumber: 0 };
  }, [activeCompletedUnitIds, catalogDetail?.seasons, catalogDetail?.units, entry, episodeUnits.length]);

  const entryTagsForCurrent = useMemo(
    () => (entry !== null ? (tagsByMediaId[entry.mediaId] ?? []).map((record) => record.tagName) : []),
    [entry, tagsByMediaId],
  );

  const availableTagOptions = useMemo(() => {
    const starterTags = [
      t('library:tags.starters.weekend'),
      t('library:tags.starters.withFriends'),
      t('library:tags.starters.shortSeries'),
    ];
    const deduped = new Map<string, string>();
    for (const candidate of [...starterTags, ...scopeTags, ...selectedTags]) {
      const display = normalizeTagDisplay(candidate);
      const key = normalizeTagKey(display);
      if (display.length > 0 && !deduped.has(key)) {
        deduped.set(key, display);
      }
    }
    return Array.from(deduped.values());
  }, [scopeTags, selectedTags, t]);

  useEffect(() => {
    if (!visible || entry === null) {
      lastOpenedKeyRef.current = null;
      episodeDirtyRef.current = false;
      chapterUnitsDirtyRef.current = false;
      movieDirtyRef.current = false;
      tagsDirtyRef.current = false;
      return;
    }

    const openKey = `${entry.mediaId}:${entry.revision}:${entry.activeRunId}`;
    if (lastOpenedKeyRef.current !== openKey) {
      lastOpenedKeyRef.current = openKey;
      episodeDirtyRef.current = false;
      chapterUnitsDirtyRef.current = false;
      movieDirtyRef.current = false;
      tagsDirtyRef.current = false;
      setForceManualChapterMode(false);
      setStatus(entry.status);
      setScoreValue(scoreToSelectValue(entry.score));
      setIsFavorite(entry.isFavorite);
      setShowInShowcase(entry.isManual ? false : entry.showInShowcase);
      setPrivateNoteDraft(entry.privateNote ?? '');
      setCustomTagText('');
      setVolumeCountText(String(entry.chapterProgress.volumeCount));
      if (entry.chapterProgress.mode === 'counter') {
        setChapterEditMode('counter');
        setChapterCountText(String(entry.chapterProgress.chapterCount));
        setChapterLabelText('');
      } else if (entry.chapterProgress.mode === 'label') {
        setChapterEditMode('label');
        setChapterLabelText(entry.chapterProgress.lastLabel);
        setChapterCountText('0');
      } else {
        setChapterEditMode('counter');
        setChapterCountText(String(entry.chapterProgress.completedUnitIds.length));
        setChapterLabelText('');
      }
      setErrorMessage(null);
    }
  }, [visible, entry]);

  useEffect(() => {
    if (!visible || entry === null) {
      return;
    }
    if (entry.trackingFormat === 'episode' && !episodeDirtyRef.current) {
      if (hasCatalogEpisodeSelect) {
        const firstGroup = episodeSeasonGroups[0];
        const matchingGroup = episodeSeasonGroups.find(
          (group) => group.seasonNumber === resolvedInitialEpisode.seasonNumber,
        );
        const targetGroup = matchingGroup ?? firstGroup;
        const seasonKey =
          targetGroup !== undefined && targetGroup.seasonNumber !== null
            ? String(targetGroup.seasonNumber)
            : NO_SEASON_SELECT_VALUE;
        setSelectedEpisodeSeason(seasonKey);
        const epCandidate =
          resolvedInitialEpisode.episodeNumber > 0
            ? String(resolvedInitialEpisode.episodeNumber)
            : '0';
        const hasMatchInGroup =
          epCandidate === '0' ||
          (targetGroup?.units.some((unit, index) => {
            const pos = parseEpisodePositionFromUnit(unit, seasonNumberById);
            const num = pos?.episodeNumber ?? index + 1;
            return String(num) === epCandidate;
          }) ??
            false);
        setSelectedEpisodeValue(hasMatchInGroup ? epCandidate : '0');
      } else {
        setSeasonNumberText(
          resolvedInitialEpisode.seasonNumber !== null
            ? String(resolvedInitialEpisode.seasonNumber)
            : '',
        );
        setEpisodeNumberText(String(resolvedInitialEpisode.episodeNumber));
      }
    }
    if (
      entry.trackingFormat === 'chapter' &&
      entry.chapterProgress.mode === 'units' &&
      !chapterUnitsDirtyRef.current
    ) {
      setSelectedChapterUnitId(latestCompletedChapterUnitId);
    }
    if (entry.trackingFormat === 'movie' && !movieDirtyRef.current) {
      setMovieWatchedDraft(activeMovieRecord !== undefined || entry.status === 'completed');
    }
    if (!tagsDirtyRef.current) {
      setSelectedTags(entryTagsForCurrent);
    }
  }, [
    activeMovieRecord,
    entry,
    entryTagsForCurrent,
    episodeSeasonGroups,
    hasCatalogEpisodeSelect,
    latestCompletedChapterUnitId,
    resolvedInitialEpisode,
    seasonNumberById,
    visible,
  ]);

  const episodeSeasonOptions = useMemo((): readonly SelectOption<string>[] => {
    if (!hasEpisodeSeasons) {
      return [];
    }
    return episodeSeasonGroups
      .filter((group): group is EpisodeSeasonGroup & { readonly seasonNumber: number } => group.seasonNumber !== null)
      .map((group) => {
        const baseLabel = t('common:units.season', { count: group.seasonNumber });
        const label =
          group.title !== null && group.title.trim().length > 0
            ? `${baseLabel} · ${group.title}`
            : baseLabel;
        return {
          value: String(group.seasonNumber),
          label,
        };
      });
  }, [episodeSeasonGroups, hasEpisodeSeasons, t]);

  const activeEpisodeSeasonUnits = useMemo((): readonly MediaUnit[] => {
    if (!hasCatalogEpisodeSelect) {
      return [];
    }
    if (!hasEpisodeSeasons) {
      return episodeUnits;
    }
    const parsedSeason = Number(selectedEpisodeSeason);
    const matched = episodeSeasonGroups.find((group) => group.seasonNumber === parsedSeason);
    return matched?.units ?? episodeSeasonGroups[0]?.units ?? [];
  }, [episodeSeasonGroups, episodeUnits, hasCatalogEpisodeSelect, hasEpisodeSeasons, selectedEpisodeSeason]);

  const episodeUnitOptions = useMemo((): readonly SelectOption<string>[] => {
    const seenValues = new Set<string>(['0']);
    const options: SelectOption<string>[] = [{ value: '0', label: '0' }];
    for (let index = 0; index < activeEpisodeSeasonUnits.length; index += 1) {
      const unit = activeEpisodeSeasonUnits[index];
      if (unit === undefined) {
        continue;
      }
      const pos = parseEpisodePositionFromUnit(unit, seasonNumberById);
      const epValue = String(pos?.episodeNumber ?? index + 1);
      if (seenValues.has(epValue)) {
        continue;
      }
      seenValues.add(epValue);
      options.push({
        value: epValue,
        label: formatUnitOptionLabel(unit),
      });
    }
    return options;
  }, [activeEpisodeSeasonUnits, seasonNumberById]);

  const chapterUnitOptions = useMemo((): readonly SelectOption<string>[] => {
    const options: SelectOption<string>[] = [{ value: NONE_CHAPTER_UNIT_VALUE, label: '0' }];
    for (const unit of chapterUnits) {
      options.push({
        value: unit.id,
        label: formatUnitOptionLabel(unit),
      });
    }
    return options;
  }, [chapterUnits]);

  const scoreOptions: readonly SelectOption<ScoreSelectValue>[] = [
    {
      value: 'unrated',
      label: t('library:editor.scoreUnrated'),
    },
    ...HALF_STEP_SCORES.map((val): SelectOption<ScoreSelectValue> => ({
      value: `${val}`,
      label: `${val} / 10`,
    })),
  ];

  const chapterModeOptions: readonly SegmentedControlOption<EditableChapterMode>[] = [
    { value: 'counter', label: t('library:editor.chapterCounterLabel') },
    { value: 'label', label: t('library:editor.chapterLabelInput') },
  ];

  const progressTranslator = useProgressSummaryTranslator();

  const handleEpisodeSeasonChange = (nextSeasonKey: string): void => {
    episodeDirtyRef.current = true;
    setSelectedEpisodeSeason(nextSeasonKey);
    const parsedSeason = Number(nextSeasonKey);
    const nextGroup = episodeSeasonGroups.find((group) => group.seasonNumber === parsedSeason);
    const currentExists =
      selectedEpisodeValue === '0' ||
      (nextGroup?.units.some((unit, index) => {
        const pos = parseEpisodePositionFromUnit(unit, seasonNumberById);
        return String(pos?.episodeNumber ?? index + 1) === selectedEpisodeValue;
      }) ??
        false);
    if (!currentExists) {
      setSelectedEpisodeValue('0');
    }
  };

  const handleConvertToUnits = async (): Promise<void> => {
    if (entry === null || chapterUnits.length === 0) {
      return;
    }
    setErrorMessage(null);
    let completedUnitIds: string[] = [];
    if (chapterEditMode === 'counter') {
      const parsed = Number(chapterCountText.trim().replace(',', '.'));
      if (Number.isFinite(parsed) && parsed > 0) {
        const allNumeric = chapterUnits.every((unit) =>
          Number.isFinite(Number(unit.numberLabel.trim())),
        );
        if (allNumeric) {
          completedUnitIds = chapterUnits
            .filter((unit) => Number(unit.numberLabel.trim()) <= parsed)
            .map((unit) => unit.id);
        } else {
          completedUnitIds = chapterUnits.slice(0, Math.floor(parsed)).map((unit) => unit.id);
        }
      }
    } else {
      const parsedLabel = Number(chapterLabelText.trim().replace(',', '.'));
      if (Number.isFinite(parsedLabel) && parsedLabel > 0) {
        const allNumeric = chapterUnits.every((unit) =>
          Number.isFinite(Number(unit.numberLabel.trim())),
        );
        if (allNumeric) {
          completedUnitIds = chapterUnits
            .filter((unit) => Number(unit.numberLabel.trim()) <= parsedLabel)
            .map((unit) => unit.id);
        }
      }
    }

    try {
      await convertChapterModeToUnits({
        mediaId: entry.mediaId,
        completedUnitIds,
        explicitUserConfirmation: true,
      });
      if (completedUnitIds.length > 0) {
        const lastId = completedUnitIds[completedUnitIds.length - 1];
        if (lastId !== undefined) {
          await setChapterUnits({
            mediaId: entry.mediaId,
            targetUnitId: lastId,
            units: catalogDetail?.units ?? [],
            confirmResume: true,
          });
        }
      }
      chapterUnitsDirtyRef.current = false;
      setForceManualChapterMode(false);
    } catch {
      setErrorMessage(t('errors:saveFailed'));
    }
  };

  const handleSave = async (): Promise<void> => {
    if (entry === null) {
      return;
    }
    setErrorMessage(null);

    const parsedVolume = Number(volumeCountText.trim());
    if (
      entry.trackingFormat === 'chapter' &&
      (!Number.isInteger(parsedVolume) || parsedVolume < 0)
    ) {
      setErrorMessage(t('errors:invalidVolumeCount'));
      return;
    }

    const useManualChapterInputs =
      entry.trackingFormat === 'chapter' &&
      (entry.chapterProgress.mode !== 'units' || forceManualChapterMode);

    const parsedChapterCount = Number(chapterCountText.trim().replace(',', '.'));
    if (
      useManualChapterInputs &&
      chapterEditMode === 'counter' &&
      (!Number.isFinite(parsedChapterCount) || parsedChapterCount < 0)
    ) {
      setErrorMessage(t('errors:invalidChapterCount'));
      return;
    }

    if (
      useManualChapterInputs &&
      chapterEditMode === 'label' &&
      chapterLabelText.trim().length === 0
    ) {
      setErrorMessage(t('errors:invalidChapterLabel'));
      return;
    }

    let parsedManualSeason: number | null = null;
    let parsedManualEpisode = 0;
    if (entry.trackingFormat === 'episode' && !hasCatalogEpisodeSelect) {
      const trimmedSeason = seasonNumberText.trim();
      if (trimmedSeason.length > 0) {
        const seasonCandidate = Number(trimmedSeason);
        if (!Number.isInteger(seasonCandidate) || seasonCandidate < 0) {
          setErrorMessage(t('errors:invalidEpisodeProgress'));
          return;
        }
        parsedManualSeason = seasonCandidate;
      }
      const trimmedEpisode = episodeNumberText.trim();
      if (trimmedEpisode.length > 0) {
        const episodeCandidate = Number(trimmedEpisode.replace(',', '.'));
        if (!Number.isFinite(episodeCandidate) || episodeCandidate < 0) {
          setErrorMessage(t('errors:invalidEpisodeProgress'));
          return;
        }
        parsedManualEpisode = episodeCandidate;
      }
    }

    try {
      let currentDbStatus: TrackingStatus = entry.status;

      if (entry.trackingFormat === 'movie') {
        const wasWatched = activeMovieRecord !== undefined;
        if (movieWatchedDraft && !wasWatched) {
          const movieRes = await completeMovie({
            mediaId: entry.mediaId,
            runtimeMinutes: entry.snapshotRuntimeMinutes,
            confirmResume: true,
          });
          if (movieRes !== null && movieRes.outcome === 'applied') {
            currentDbStatus = movieRes.entry.status;
          }
        } else if (!movieWatchedDraft && activeMovieRecord !== undefined) {
          const undoRes = await undoAction({ actionId: activeMovieRecord.actionId });
          if (undoRes.outcome === 'undone') {
            currentDbStatus = undoRes.entry.status;
          }
        }
      }

      if (entry.trackingFormat === 'episode') {
        if (hasCatalogEpisodeSelect) {
          const nextSeasonNumber =
            hasEpisodeSeasons && selectedEpisodeSeason !== NO_SEASON_SELECT_VALUE
              ? Number(selectedEpisodeSeason)
              : null;
          const nextEpisodeNumber = Number(selectedEpisodeValue);
          const changedFromInitial =
            episodeDirtyRef.current &&
            (nextSeasonNumber !== resolvedInitialEpisode.seasonNumber ||
              nextEpisodeNumber !== resolvedInitialEpisode.episodeNumber);
          if (changedFromInitial) {
            const epRes = await setEpisodeProgress({
              mediaId: entry.mediaId,
              seasonNumber: nextSeasonNumber,
              episodeNumber: Number.isFinite(nextEpisodeNumber) ? nextEpisodeNumber : 0,
              units: catalogDetail?.units ?? [],
              seasons: catalogDetail?.seasons ?? [],
              confirmResume: true,
            });
            if (epRes !== null && epRes.outcome === 'applied') {
              currentDbStatus = epRes.entry.status;
            }
          }
        } else {
          const changedFromInitial =
            parsedManualSeason !== resolvedInitialEpisode.seasonNumber ||
            parsedManualEpisode !== resolvedInitialEpisode.episodeNumber;
          if (changedFromInitial) {
            const epRes = await setEpisodeProgress({
              mediaId: entry.mediaId,
              seasonNumber: parsedManualSeason,
              episodeNumber: parsedManualEpisode,
              confirmResume: true,
            });
            if (epRes !== null && epRes.outcome === 'applied') {
              currentDbStatus = epRes.entry.status;
            }
          }
        }
      }

      if (entry.trackingFormat === 'chapter') {
        if (entry.chapterProgress.mode === 'units' && !forceManualChapterMode) {
          if (chapterUnits.length > 0) {
            const unitChanged = selectedChapterUnitId !== latestCompletedChapterUnitId;
            const volumeChanged = parsedVolume !== entry.chapterProgress.volumeCount;
            if (unitChanged || volumeChanged) {
              const targetUnitId =
                selectedChapterUnitId === NONE_CHAPTER_UNIT_VALUE ? null : selectedChapterUnitId;
              const chRes = await setChapterUnits({
                mediaId: entry.mediaId,
                targetUnitId,
                units: catalogDetail?.units ?? [],
                volumeCount: parsedVolume,
                confirmResume: true,
              });
              if (chRes !== null && chRes.outcome === 'applied') {
                currentDbStatus = chRes.entry.status;
              }
            }
          } else if (parsedVolume !== entry.chapterProgress.volumeCount) {
            const existingIds = entry.chapterProgress.completedUnitIds;
            const stubUnits: MediaUnit[] = existingIds.map((unitId, idx) => ({
              id: unitId,
              mediaId: entry.mediaId,
              seasonId: null,
              unitType: 'chapter',
              providerUnitId: null,
              numberLabel: String(idx + 1),
              sortKey: idx + 1,
              title: null,
              overview: null,
              runtimeMinutes: null,
              runtimeIsEstimate: false,
              isSpecial: false,
              isReleased: true,
              releaseDate: null,
            }));
            const lastStub = stubUnits[stubUnits.length - 1];
            const chRes = await setChapterUnits({
              mediaId: entry.mediaId,
              targetUnitId: lastStub !== undefined ? lastStub.id : null,
              units: stubUnits,
              volumeCount: parsedVolume,
              confirmResume: true,
            });
            if (chRes !== null && chRes.outcome === 'applied') {
              currentDbStatus = chRes.entry.status;
            }
          }
        } else if (chapterEditMode === 'counter') {
          const needsUpdate =
            entry.chapterProgress.mode !== 'counter' ||
            entry.chapterProgress.chapterCount !== parsedChapterCount ||
            entry.chapterProgress.volumeCount !== parsedVolume;
          if (needsUpdate) {
            const chRes = await setChapterCounter({
              mediaId: entry.mediaId,
              chapterCount: parsedChapterCount,
              volumeCount: parsedVolume,
              confirmResume: true,
            });
            if (chRes.outcome === 'applied') {
              currentDbStatus = chRes.entry.status;
            }
          }
        } else {
          const trimmedLabel = chapterLabelText.trim();
          const needsUpdate =
            entry.chapterProgress.mode !== 'label' ||
            entry.chapterProgress.lastLabel !== trimmedLabel ||
            entry.chapterProgress.volumeCount !== parsedVolume;
          if (needsUpdate) {
            const chRes = await setChapterLabel({
              mediaId: entry.mediaId,
              lastLabel: trimmedLabel,
              volumeCount: parsedVolume,
              confirmResume: true,
            });
            if (chRes.outcome === 'applied') {
              currentDbStatus = chRes.entry.status;
            }
          }
        }
      }

      if (status !== entry.status && status !== currentDbStatus) {
        await updateStatus({ mediaId: entry.mediaId, status });
      }

      const nextUiScore = selectValueToUiScore(scoreValue);
      const currentUiScore = internalScoreToUi(entry.score);
      if (nextUiScore !== currentUiScore) {
        await setScore({ mediaId: entry.mediaId, uiScore: nextUiScore });
      }

      if (isFavorite !== entry.isFavorite) {
        await setFavorite({ mediaId: entry.mediaId, isFavorite });
      }

      if (!entry.isManual && showInShowcase !== entry.showInShowcase) {
        await setShowcase({ mediaId: entry.mediaId, showInShowcase });
      }

      const normalizedNote = privateNote.trim().length > 0 ? privateNote : null;
      if (normalizedNote !== entry.privateNote) {
        await setPrivateNote({ mediaId: entry.mediaId, privateNote: normalizedNote });
      }

      if (!areTagListsEqual(selectedTags, entryTagsForCurrent)) {
        await setEntryTags(entry.mediaId, selectedTags);
      }

      onClose();
    } catch {
      setErrorMessage(t('errors:saveFailed'));
    }
  };

  const handleToggleTag = (tagName: string): void => {
    const targetKey = normalizeTagKey(tagName);
    if (targetKey.length === 0) {
      return;
    }
    tagsDirtyRef.current = true;
    setSelectedTags((prev) => {
      const exists = prev.some((item) => normalizeTagKey(item) === targetKey);
      if (exists) {
        return prev.filter((item) => normalizeTagKey(item) !== targetKey);
      }
      if (prev.length >= 20) {
        return prev;
      }
      return [...prev, normalizeTagDisplay(tagName)];
    });
  };

  const handleAddCustomTag = (): void => {
    const display = normalizeTagDisplay(customTagText);
    const targetKey = normalizeTagKey(display);
    if (targetKey.length === 0) {
      return;
    }
    tagsDirtyRef.current = true;
    setSelectedTags((prev) => {
      if (prev.some((item) => normalizeTagKey(item) === targetKey) || prev.length >= 20) {
        return prev;
      }
      return [...prev, display];
    });
    setCustomTagText('');
  };

  const handleStartRewatch = async (): Promise<void> => {
    if (entry === null) {
      return;
    }
    setErrorMessage(null);
    try {
      await startRewatch({ mediaId: entry.mediaId });
      onClose();
    } catch {
      setErrorMessage(t('errors:saveFailed'));
    }
  };

  const handleUndoEvent = async (actionId: string): Promise<void> => {
    setErrorMessage(null);
    try {
      const result = await undoAction({ actionId });
      if (result.outcome === 'conflict') {
        setErrorMessage(t('errors:conflict'));
        return;
      }
      if (result.outcome === 'notFound') {
        setErrorMessage(t('errors:notFound'));
        return;
      }
      void history.refresh();
    } catch {
      setErrorMessage(t('errors:saveFailed'));
    }
  };

  const handleConfirmDelete = async (): Promise<void> => {
    if (entry === null) {
      return;
    }
    setErrorMessage(null);
    try {
      await deleteEntry({ mediaId: entry.mediaId });
      setDeleteConfirmVisible(false);
      onClose();
    } catch {
      setDeleteConfirmVisible(false);
      setErrorMessage(t('errors:saveFailed'));
    }
  };

  const latestUndoableEvent: TrackingEventRecord | undefined = history.items.find((event) =>
    isUndoableEventType(event.eventType),
  );

  const previewProgress =
    entry !== null
      ? {
          progressText: formatEntryProgressText({
            entry,
            unitProgress: mediaDetail.unitProgress,
            t: progressTranslator,
          }),
          progressPercent: computeEntryProgressPercent(entry, mediaDetail.unitProgress),
        }
      : null;

  const isChapterUnitsMode =
    entry !== null &&
    entry.trackingFormat === 'chapter' &&
    entry.chapterProgress.mode === 'units' &&
    !forceManualChapterMode;

  const isManualChapterEditable =
    entry !== null &&
    entry.trackingFormat === 'chapter' &&
    (entry.chapterProgress.mode !== 'units' || forceManualChapterMode);

  const renderVolumeStepper = (): ReactElement => (
    <View style={styles.stepperRow}>
      <View style={styles.stepperInputWrap}>
        <TextInput
          label={t('library:editor.volumeCounterLabel')}
          value={volumeCountText}
          onChangeText={setVolumeCountText}
          keyboardType="number-pad"
          testID="tracking-editor-volume-counter-input"
        />
      </View>
      <View style={styles.stepperButtons}>
        <IconButton
          iconName="remove"
          variant="default"
          size="sm"
          onPress={() =>
            setVolumeCountText((prev) =>
              adjustStepperValue(prev, -1, { min: 0, allowEmpty: false }),
            )
          }
          accessibilityLabel={t('library:editor.stepperDecrementA11y', {
            label: t('library:editor.volumeCounterLabel'),
          })}
          testID="tracking-editor-volume-decrement"
        />
        <IconButton
          iconName="add"
          variant="tinted"
          size="sm"
          onPress={() =>
            setVolumeCountText((prev) =>
              adjustStepperValue(prev, 1, { min: 0, allowEmpty: false }),
            )
          }
          accessibilityLabel={t('library:editor.stepperIncrementA11y', {
            label: t('library:editor.volumeCounterLabel'),
          })}
          testID="tracking-editor-volume-increment"
        />
      </View>
    </View>
  );

  return (
    <>
      <Sheet
        visible={visible && entry !== null}
        title={t('library:editor.title')}
        onClose={onClose}
        testID="tracking-editor-sheet"
        footer={
          <Button
            label={t('common:actions.save')}
            leftSlot={<Ionicons name="checkmark" size={19} color={colors.onAccent} />}
            onPress={() => {
              void handleSave();
            }}
            variant="primary"
            fullWidth
            loading={isMutating}
            testID="tracking-editor-save-button"
          />
        }
      >
        {entry !== null && previewProgress !== null ? (
          <View style={styles.sheetStack}>
            <MediaCard
              layout="resume"
              id={entry.mediaId}
              title={entry.snapshotTitle}
              kind={entry.mediaKind}
              posterUrl={entry.snapshotPosterUrl}
              isManual={entry.isManual}
              progressText={`${t(`common:mediaKinds.${entry.mediaKind}`)} · ${previewProgress.progressText}`}
              progressPercent={previewProgress.progressPercent}
            />

            {errorMessage !== null ? (
              <ErrorBanner
                message={errorMessage}
                tone="danger"
                onDismiss={() => setErrorMessage(null)}
                testID="tracking-editor-error-banner"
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
                {t('library:editor.statusLabel')}
              </Text>
              <ChipRow
                accessibilityLabel={t('library:editor.statusLabel')}
                testID="tracking-editor-status-tabs"
              >
                {TRACKING_STATUSES.map((item) => (
                  <Chip
                    key={item}
                    label={t(`library:statuses.${item}`)}
                    selected={status === item}
                    onPress={() => setStatus(item)}
                    testID={`tracking-editor-status-chip-${item}`}
                  />
                ))}
              </ChipRow>
            </View>

            <View style={styles.splitRow}>
              <View style={styles.splitCol}>
                <View style={styles.fieldGroup}>
                  <Text
                    style={{
                      color: colors.text,
                      fontSize: typography.label.fontSize,
                      lineHeight: typography.label.lineHeight,
                      fontWeight: '700',
                    }}
                    numberOfLines={1}
                  >
                    {t(`common:mediaKinds.${entry.mediaKind}`)}
                  </Text>
                  <View
                    style={[
                      styles.readOnlyField,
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
                        fontSize: typography.body.fontSize,
                        lineHeight: typography.body.lineHeight,
                        flex: 1,
                      }}
                      numberOfLines={1}
                    >
                      {t('library:progress.runLabel', { run: entry.runCount })}
                    </Text>
                    {entry.isManual ? (
                      <Badge label={t('common:badges.manual')} tone="softAccent" />
                    ) : null}
                  </View>
                </View>
              </View>
              <View style={styles.splitCol}>
                <Select
                  label={t('library:editor.scoreLabel')}
                  value={scoreValue}
                  options={scoreOptions}
                  onChange={setScoreValue}
                  testID="tracking-editor-score-select"
                />
              </View>
            </View>

            {entry.trackingFormat === 'movie' ? (
              <View
                style={[
                  styles.switchCard,
                  {
                    backgroundColor: colors.surfaceRaised,
                    borderColor: highContrast ? colors.border : colors.borderSubtle,
                    borderWidth: highContrast ? 2 : 1,
                  },
                ]}
              >
                <Switch
                  label={t('library:editor.movieWatchStatusLabel')}
                  description={t('library:progress.runLabel', { run: entry.runCount })}
                  value={movieWatchedDraft}
                  onValueChange={(next) => {
                    movieDirtyRef.current = true;
                    setMovieWatchedDraft(next);
                    if (next && (status === 'planned' || status === 'inProgress')) {
                      setStatus('completed');
                    } else if (!next && status === 'completed') {
                      setStatus('planned');
                    }
                  }}
                  testID="tracking-editor-movie-watched-switch"
                />
              </View>
            ) : null}

            {entry.trackingFormat === 'episode' ? (
              <View
                testID="tracking-editor-episode-section"
                style={[
                  styles.cardBox,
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
                  {t('library:editor.episodeProgressTitle')}
                </Text>

                {hasCatalogEpisodeSelect ? (
                  <View style={{ gap: 10 }}>
                    {hasEpisodeSeasons && episodeSeasonOptions.length > 0 ? (
                      <Select
                        label={t('library:editor.seasonNumberLabel')}
                        value={selectedEpisodeSeason}
                        options={episodeSeasonOptions}
                        onChange={handleEpisodeSeasonChange}
                        testID="tracking-editor-episode-season-select"
                      />
                    ) : null}
                    <Select
                      label={t('library:editor.episodeUnitSelectLabel')}
                      value={selectedEpisodeValue}
                      options={episodeUnitOptions}
                      onChange={(nextValue) => {
                        episodeDirtyRef.current = true;
                        setSelectedEpisodeValue(nextValue);
                      }}
                      testID="tracking-editor-episode-unit-select"
                    />
                  </View>
                ) : (
                  <View style={{ gap: 10 }}>
                    <View style={styles.stepperRow}>
                      <View style={styles.stepperInputWrap}>
                        <TextInput
                          label={t('library:editor.seasonNumberLabel')}
                          value={seasonNumberText}
                          onChangeText={(next) => {
                            episodeDirtyRef.current = true;
                            setSeasonNumberText(next);
                          }}
                          placeholder={t('library:editor.seasonNumberPlaceholder')}
                          keyboardType="number-pad"
                          testID="tracking-editor-season-input"
                        />
                      </View>
                      <View style={styles.stepperButtons}>
                        <IconButton
                          iconName="remove"
                          variant="default"
                          size="sm"
                          onPress={() => {
                            episodeDirtyRef.current = true;
                            setSeasonNumberText((prev) =>
                              adjustStepperValue(prev, -1, { min: 0, allowEmpty: true }),
                            );
                          }}
                          accessibilityLabel={t('library:editor.stepperDecrementA11y', {
                            label: t('library:editor.seasonNumberLabel'),
                          })}
                          testID="tracking-editor-season-decrement"
                        />
                        <IconButton
                          iconName="add"
                          variant="tinted"
                          size="sm"
                          onPress={() => {
                            episodeDirtyRef.current = true;
                            setSeasonNumberText((prev) =>
                              adjustStepperValue(prev, 1, { min: 0, allowEmpty: true }),
                            );
                          }}
                          accessibilityLabel={t('library:editor.stepperIncrementA11y', {
                            label: t('library:editor.seasonNumberLabel'),
                          })}
                          testID="tracking-editor-season-increment"
                        />
                      </View>
                    </View>

                    <View style={styles.stepperRow}>
                      <View style={styles.stepperInputWrap}>
                        <TextInput
                          label={t('library:editor.episodeNumberLabel')}
                          value={episodeNumberText}
                          onChangeText={(next) => {
                            episodeDirtyRef.current = true;
                            setEpisodeNumberText(next);
                          }}
                          placeholder={t('library:editor.episodeNumberPlaceholder')}
                          keyboardType="decimal-pad"
                          testID="tracking-editor-episode-input"
                        />
                      </View>
                      <View style={styles.stepperButtons}>
                        <IconButton
                          iconName="remove"
                          variant="default"
                          size="sm"
                          onPress={() => {
                            episodeDirtyRef.current = true;
                            setEpisodeNumberText((prev) =>
                              adjustStepperValue(prev, -1, { min: 0, allowEmpty: false }),
                            );
                          }}
                          accessibilityLabel={t('library:editor.stepperDecrementA11y', {
                            label: t('library:editor.episodeNumberLabel'),
                          })}
                          testID="tracking-editor-episode-decrement"
                        />
                        <IconButton
                          iconName="add"
                          variant="tinted"
                          size="sm"
                          onPress={() => {
                            episodeDirtyRef.current = true;
                            setEpisodeNumberText((prev) =>
                              adjustStepperValue(prev, 1, { min: 0, allowEmpty: false }),
                            );
                          }}
                          accessibilityLabel={t('library:editor.stepperIncrementA11y', {
                            label: t('library:editor.episodeNumberLabel'),
                          })}
                          testID="tracking-editor-episode-increment"
                        />
                      </View>
                    </View>
                  </View>
                )}
              </View>
            ) : null}

            {isChapterUnitsMode ? (
              <View
                testID="tracking-editor-chapter-units-section"
                style={[
                  styles.cardBox,
                  {
                    backgroundColor: colors.surfaceRaised,
                    borderColor: highContrast ? colors.border : colors.borderSubtle,
                    borderWidth: highContrast ? 2 : 1,
                  },
                ]}
              >
                {chapterUnits.length > 0 ? (
                  <Select
                    label={t('library:editor.chapterUnitSelectLabel')}
                    value={selectedChapterUnitId}
                    options={chapterUnitOptions}
                    onChange={(nextValue) => {
                      chapterUnitsDirtyRef.current = true;
                      setSelectedChapterUnitId(nextValue);
                    }}
                    testID="tracking-editor-chapter-unit-select"
                  />
                ) : (
                  <View style={styles.unitFallbackRow}>
                    <Text
                      style={{
                        color: colors.muted,
                        fontSize: typography.caption.fontSize,
                        lineHeight: typography.caption.lineHeight,
                        flex: 1,
                      }}
                    >
                      {previewProgress.progressText}
                    </Text>
                    <Button
                      label={t('library:editor.chapterCounterLabel')}
                      onPress={() => setForceManualChapterMode(true)}
                      variant="outline"
                      size="sm"
                      testID="tracking-editor-switch-manual-chapter-button"
                    />
                  </View>
                )}
                {renderVolumeStepper()}
              </View>
            ) : null}

            {isManualChapterEditable ? (
              <View
                testID="tracking-editor-chapter-manual-section"
                style={[
                  styles.cardBox,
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
                  {t('library:editor.chapterModeLabel')}
                </Text>
                <SegmentedControl
                  options={chapterModeOptions}
                  value={chapterEditMode}
                  onChange={setChapterEditMode}
                  accessibilityLabel={t('library:editor.chapterModeLabel')}
                />
                {chapterEditMode === 'counter' ? (
                  <View style={styles.stepperRow}>
                    <View style={styles.stepperInputWrap}>
                      <TextInput
                        label={t('library:editor.chapterCounterLabel')}
                        value={chapterCountText}
                        onChangeText={setChapterCountText}
                        keyboardType="decimal-pad"
                        testID="tracking-editor-chapter-counter-input"
                      />
                    </View>
                    <View style={styles.stepperButtons}>
                      <IconButton
                        iconName="remove"
                        variant="default"
                        size="sm"
                        onPress={() =>
                          setChapterCountText((prev) =>
                            adjustStepperValue(prev, -1, { min: 0, allowEmpty: false }),
                          )
                        }
                        accessibilityLabel={t('library:editor.stepperDecrementA11y', {
                          label: t('library:editor.chapterCounterLabel'),
                        })}
                        testID="tracking-editor-chapter-decrement"
                      />
                      <IconButton
                        iconName="add"
                        variant="tinted"
                        size="sm"
                        onPress={() =>
                          setChapterCountText((prev) =>
                            adjustStepperValue(prev, 1, { min: 0, allowEmpty: false }),
                          )
                        }
                        accessibilityLabel={t('library:editor.stepperIncrementA11y', {
                          label: t('library:editor.chapterCounterLabel'),
                        })}
                        testID="tracking-editor-chapter-increment"
                      />
                    </View>
                  </View>
                ) : (
                  <TextInput
                    label={t('library:editor.chapterLabelInput')}
                    value={chapterLabelText}
                    onChangeText={setChapterLabelText}
                    clearable
                    testID="tracking-editor-chapter-label-input"
                  />
                )}
                {renderVolumeStepper()}
                {chapterUnits.length > 0 ? (
                  <Button
                    label={t('library:editor.convertToUnitsAction')}
                    onPress={() => {
                      void handleConvertToUnits();
                    }}
                    variant="outline"
                    size="sm"
                    disabled={isMutating}
                    testID="tracking-editor-convert-to-units-button"
                  />
                ) : null}
              </View>
            ) : null}

            <View
              style={[
                styles.switchCard,
                {
                  backgroundColor: colors.surfaceRaised,
                  borderColor: highContrast ? colors.border : colors.borderSubtle,
                  borderWidth: highContrast ? 2 : 1,
                },
              ]}
            >
              <Switch
                label={t('library:editor.favoriteLabel')}
                value={isFavorite}
                onValueChange={setIsFavorite}
                testID="tracking-editor-favorite-switch"
              />
              <View
                style={[
                  styles.hairlineDivider,
                  { backgroundColor: colors.borderSubtle },
                ]}
              />
              <Switch
                label={t('library:editor.showcaseLabel')}
                {...(entry.isManual ? { description: t('library:manual.subtitle') } : {})}
                value={entry.isManual ? false : showInShowcase}
                onValueChange={setShowInShowcase}
                disabled={entry.isManual}
                testID="tracking-editor-showcase-switch"
              />
            </View>

            <TextInput
              label={t('library:editor.privateNoteLabel')}
              value={privateNote}
              onChangeText={setPrivateNoteDraft}
              placeholder={t('library:editor.privateNotePlaceholder')}
              multiline
              numberOfLines={3}
              clearable
              testID="tracking-editor-note-input"
            />

            <View
              testID="tracking-editor-tags-section"
              style={[
                styles.cardBox,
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
                {t('library:tags.sectionTitle')}
              </Text>
              <View style={styles.tagWrap}>
                {availableTagOptions.map((tagName) => {
                  const key = normalizeTagKey(tagName);
                  const isSelected = selectedTags.some((item) => normalizeTagKey(item) === key);
                  return (
                    <Chip
                      key={key}
                      label={tagName}
                      selected={isSelected}
                      onPress={() => handleToggleTag(tagName)}
                      testID={`tracking-editor-tag-chip-${key}`}
                    />
                  );
                })}
              </View>
              <View style={styles.stepperRow}>
                <View style={styles.stepperInputWrap}>
                  <TextInput
                    label={t('library:tags.customInputLabel')}
                    hideLabel
                    value={customTagText}
                    onChangeText={setCustomTagText}
                    placeholder={t('library:tags.customInputPlaceholder')}
                    maxLength={40}
                    onSubmitEditing={handleAddCustomTag}
                    testID="tracking-editor-custom-tag-input"
                  />
                </View>
                <Button
                  label={t('common:actions.add')}
                  onPress={handleAddCustomTag}
                  variant="secondary"
                  size="sm"
                  disabled={normalizeTagDisplay(customTagText).length === 0 || selectedTags.length >= 20}
                  testID="tracking-editor-custom-tag-add"
                />
              </View>
            </View>

            <View
              testID="tracking-editor-history-section"
              style={[
                styles.cardBox,
                {
                  backgroundColor: colors.surfaceRaised,
                  borderColor: highContrast ? colors.border : colors.borderSubtle,
                  borderWidth: highContrast ? 2 : 1,
                },
              ]}
            >
              <Text
                accessibilityRole="header"
                style={{
                  color: colors.text,
                  fontSize: typography.caption.fontSize + 1,
                  lineHeight: typography.caption.lineHeight,
                  fontWeight: '700',
                }}
              >
                {t('library:history.title')}
              </Text>

              {history.isLoading && history.items.length === 0 ? (
                <View style={{ gap: spacing.xs }}>
                  <Skeleton width="100%" height={36} />
                  <Skeleton width="100%" height={36} />
                </View>
              ) : history.items.length === 0 ? (
                <Text
                  style={{
                    color: colors.muted,
                    fontSize: typography.micro.fontSize,
                    lineHeight: typography.micro.lineHeight,
                  }}
                >
                  {t('library:history.empty')}
                </Text>
              ) : (
                <View style={{ gap: 6 }}>
                  {history.items.map((event) => (
                    <View
                      key={event.actionId}
                      testID={`tracking-history-row-${event.actionId}`}
                      style={[
                        styles.historyRow,
                        {
                          borderColor: colors.borderSubtle,
                        },
                      ]}
                    >
                      <View style={styles.historyMeta}>
                        <View style={styles.historyTitleRow}>
                          <Text
                            style={{
                              color: colors.text,
                              fontSize: typography.micro.fontSize,
                              lineHeight: typography.micro.lineHeight,
                              fontWeight: '600',
                              flexShrink: 1,
                            }}
                            numberOfLines={1}
                          >
                            {formatEventTypeLabel(event.eventType, isTurkish)}
                          </Text>
                          <Badge
                            label={t('library:history.runBadge', { run: event.runId })}
                            tone="neutral"
                          />
                        </View>
                        <Text
                          style={{
                            color: colors.muted,
                            fontSize: typography.eyebrow.fontSize,
                            lineHeight: typography.eyebrow.lineHeight,
                          }}
                        >
                          {formatLocalizedDate(event.createdAt, uiLanguage)}
                        </Text>
                      </View>
                      {isUndoableEventType(event.eventType) ? (
                        <Button
                          label={t('library:history.undoEvent')}
                          onPress={() => {
                            void handleUndoEvent(event.actionId);
                          }}
                          variant="outline"
                          size="sm"
                          disabled={isMutating}
                          testID={`tracking-history-undo-${event.actionId}`}
                        />
                      ) : null}
                    </View>
                  ))}

                  {history.hasMore ? (
                    <Button
                      label={t('library:actions.loadMoreHistory')}
                      onPress={() => {
                        void history.loadMore();
                      }}
                      variant="ghost"
                      size="sm"
                      loading={history.isLoadingMore}
                      testID="tracking-editor-history-load-more"
                    />
                  ) : null}
                </View>
              )}
            </View>

            <View style={styles.secondaryActions}>
              {entry.trackingFormat !== 'chapter' ? (
                <Button
                  label={t('library:actions.startRewatch')}
                  onPress={() => {
                    void handleStartRewatch();
                  }}
                  variant="secondary"
                  size="sm"
                  disabled={isMutating}
                  testID="tracking-editor-rewatch-button"
                />
              ) : null}

              {latestUndoableEvent !== undefined ? (
                <Button
                  label={t('common:actions.undo')}
                  onPress={() => {
                    void handleUndoEvent(latestUndoableEvent.actionId);
                  }}
                  variant="outline"
                  size="sm"
                  disabled={isMutating}
                  testID="tracking-editor-undo-button"
                />
              ) : null}

              <Button
                label={t('library:actions.removeEntry')}
                onPress={() => setDeleteConfirmVisible(true)}
                variant="danger"
                size="sm"
                disabled={isMutating}
                testID="tracking-editor-delete-button"
              />
            </View>
          </View>
        ) : null}
      </Sheet>

      <Dialog
        visible={deleteConfirmVisible}
        title={t('library:editor.deleteConfirmTitle')}
        description={t('library:editor.deleteConfirmBody')}
        onClose={() => setDeleteConfirmVisible(false)}
        primaryAction={{
          label: t('common:actions.delete'),
          onPress: () => {
            void handleConfirmDelete();
          },
          destructive: true,
          loading: isMutating,
        }}
        secondaryAction={{
          label: t('common:actions.cancel'),
          onPress: () => setDeleteConfirmVisible(false),
        }}
        testID="tracking-editor-delete-dialog"
      />
    </>
  );
}

const styles = StyleSheet.create({
  sheetStack: {
    gap: 12,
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
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
  },
  stepperInputWrap: {
    flex: 1,
    minWidth: 0,
  },
  stepperButtons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingBottom: 5,
  },
  unitFallbackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  readOnlyField: {
    minHeight: 47,
    borderRadius: 12,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  cardBox: {
    borderRadius: 15,
    padding: 13,
    gap: 10,
  },
  switchCard: {
    borderRadius: 15,
    paddingHorizontal: 13,
    paddingVertical: 4,
  },
  hairlineDivider: {
    height: 1,
    width: '100%',
  },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 8,
  },
  historyMeta: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  historyTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  secondaryActions: {
    gap: 8,
  },
  tagWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
});
