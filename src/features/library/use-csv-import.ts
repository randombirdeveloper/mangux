import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { useCatalogRepository } from '@/features/catalog';
import {
  extractAppError,
  normalizeCatalogText,
  resolveMediaTitle,
} from '@/features/catalog/core';
import type { CatalogMediaItem, PrimaryMediaKind, UserMediaEntry } from '@/types';
import { useLanguagePreferencesStore } from '@/i18n';
import { useAuthStore } from '@/features/auth';
import { useTrackProgress } from './use-track-progress';
import { notifyLibraryScopeChanged, useLibraryRepository } from './use-library';
import {
  createEmptyCsvColumnMapping,
  findDuplicateCsvRowNumbers,
  inspectCsvHeadersAndRows,
  parseCsvProgressValue,
  parseLibraryCsv,
  pickCsvFileContent,
  type CsvColumnMapping,
  type CsvImportIssue,
  type CsvImportRow,
  type CsvInspectionResult,
  type CsvMappedField,
  type PickCsvFilePort,
} from './csv-import';

const MAX_CANONICAL_LOOKUPS = 50;

export type CsvPreviewStatus = 'duplicateFile' | 'duplicateLibrary' | 'matched' | 'unmatched' | 'sourceFailed';

export type CsvConflictPolicy = 'skipExisting' | 'updateExisting';

export type CsvRowResolution = 'auto' | 'skip' | 'update';

export interface CsvPreviewRow {
  readonly row: CsvImportRow;
  readonly status: CsvPreviewStatus;
  readonly media: CatalogMediaItem | null;
  readonly existingEntry: UserMediaEntry | null;
}

export interface CsvImportResult {
  readonly added: number;
  readonly updated: number;
  readonly skipped: number;
  readonly failed: number;
  readonly scopeChanged: boolean;
}

export interface UseCsvImportOptions {
  readonly pickCsvFile?: PickCsvFilePort;
}

export function resolveEffectiveConflictAction(
  resolution: CsvRowResolution,
  policy: CsvConflictPolicy,
): 'skip' | 'update' {
  if (resolution === 'skip') return 'skip';
  if (resolution === 'update') return 'update';
  return policy === 'updateExisting' ? 'update' : 'skip';
}

export function useCsvImport(scopeId: string, options?: UseCsvImportOptions) {
  const catalogRepository = useCatalogRepository();
  const libraryRepository = useLibraryRepository();
  const actions = useTrackProgress(scopeId);
  const contentLanguage = useLanguagePreferencesStore((state) => state.contentLanguage);
  const region = useLanguagePreferencesStore((state) => state.discoveryRegion);
  const previewGeneration = useRef(0);
  const previewController = useRef<AbortController | null>(null);
  const importLocked = useRef(false);
  const mounted = useRef(false);
  const previousScopeId = useRef(scopeId);
  const [csv, setCsv] = useState('');
  const [columnMapping, setColumnMapping] = useState<CsvColumnMapping>(() =>
    createEmptyCsvColumnMapping(),
  );
  const [defaultKind, setDefaultKind] = useState<PrimaryMediaKind | null>(null);
  const [conflictPolicy, setConflictPolicy] = useState<CsvConflictPolicy>('skipExisting');
  const [rowResolutions, setRowResolutions] = useState<Readonly<Record<number, CsvRowResolution>>>({});
  const [pickedFileName, setPickedFileName] = useState<string | null>(null);
  const [filePickerError, setFilePickerError] = useState<'nativePickerUnavailable' | 'readFailed' | null>(null);
  const [isPickingFile, setIsPickingFile] = useState(false);
  const [issues, setIssues] = useState<readonly CsvImportIssue[]>([]);
  const [limitReached, setLimitReached] = useState(false);
  const [previewRows, setPreviewRows] = useState<readonly CsvPreviewRow[]>([]);
  const [previewComplete, setPreviewComplete] = useState(false);
  const [previewScopeId, setPreviewScopeId] = useState<string | null>(null);
  const [sourceUnavailable, setSourceUnavailable] = useState(false);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [result, setResult] = useState<CsvImportResult | null>(null);

  const inspection = useMemo<CsvInspectionResult>(
    () => inspectCsvHeadersAndRows(csv),
    [csv],
  );

  const cancelPreview = useCallback(() => {
    previewGeneration.current += 1;
    previewController.current?.abort();
    previewController.current = null;
    setIsPreviewing(false);
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      previewGeneration.current += 1;
      previewController.current?.abort();
      previewController.current = null;
    };
  }, []);

  useEffect(() => {
    if (previousScopeId.current === scopeId) return;
    previousScopeId.current = scopeId;
    cancelPreview();
    setCsv('');
    setColumnMapping(createEmptyCsvColumnMapping());
    setDefaultKind(null);
    setConflictPolicy('skipExisting');
    setRowResolutions({});
    setPickedFileName(null);
    setFilePickerError(null);
    setIssues([]);
    setSourceUnavailable(false);
    setPreviewRows([]);
    setLimitReached(false);
    setPreviewComplete(false);
    setPreviewScopeId(null);
    setResult(null);
  }, [cancelPreview, scopeId]);

  const resetPreviewState = useCallback(() => {
    cancelPreview();
    setIssues([]);
    setSourceUnavailable(false);
    setPreviewRows([]);
    setRowResolutions({});
    setLimitReached(false);
    setPreviewComplete(false);
    setPreviewScopeId(null);
    setResult(null);
  }, [cancelPreview]);

  const updateCsv = useCallback(
    (value: string) => {
      if (importLocked.current) return;
      resetPreviewState();
      setCsv(value);
      setFilePickerError(null);
      setColumnMapping(inspectCsvHeadersAndRows(value).detectedMapping);
    },
    [resetPreviewState],
  );

  const setColumnMappingField = useCallback(
    (field: CsvMappedField, headerName: string | null) => {
      if (importLocked.current) return;
      resetPreviewState();
      setColumnMapping((prev) => ({
        ...prev,
        [field]: headerName,
      }));
    },
    [resetPreviewState],
  );

  const updateDefaultKind = useCallback(
    (kind: PrimaryMediaKind | null) => {
      if (importLocked.current) return;
      resetPreviewState();
      setDefaultKind(kind);
    },
    [resetPreviewState],
  );

  const setRowResolution = useCallback((rowNumber: number, resolution: CsvRowResolution) => {
    setRowResolutions((prev) => ({
      ...prev,
      [rowNumber]: resolution,
    }));
  }, []);

  const pickFile = useCallback(async (): Promise<void> => {
    if (importLocked.current || isPickingFile) return;
    setIsPickingFile(true);
    setFilePickerError(null);
    try {
      const outcome = await pickCsvFileContent({
        platformOs: Platform.OS,
        ...(options?.pickCsvFile !== undefined ? { pickCsvFile: options.pickCsvFile } : {}),
      });
      if (!mounted.current) return;
      if (outcome.status === 'picked') {
        setPickedFileName(outcome.fileName);
        updateCsv(outcome.content);
      } else if (outcome.status === 'unavailable') {
        setFilePickerError(outcome.reason);
      }
    } finally {
      if (mounted.current) {
        setIsPickingFile(false);
      }
    }
  }, [isPickingFile, options?.pickCsvFile, updateCsv]);

  const preview = useCallback(async (): Promise<void> => {
    if (isPreviewing || previewController.current !== null || importLocked.current) return;
    previewGeneration.current += 1;
    const requestGeneration = previewGeneration.current;
    const controller = new AbortController();
    previewController.current = controller;
    setIsPreviewing(true);
    setResult(null);
    setSourceUnavailable(false);
    setPreviewComplete(false);
    setPreviewScopeId(null);
    setRowResolutions({});

    const parsed = parseLibraryCsv(csv, {
      mapping: columnMapping,
      ...(defaultKind !== null ? { defaultKind } : {}),
    });
    setIssues(parsed.issues);
    setLimitReached(parsed.limitReached);
    const duplicateRows = findDuplicateCsvRowNumbers(parsed.rows);

    try {
      await libraryRepository.initialize();
      const existing = await libraryRepository.listEntries(scopeId);
      if (controller.signal.aborted || requestGeneration !== previewGeneration.current) return;

      const existingByTitleKey = new Map<string, UserMediaEntry>();
      const existingByMediaId = new Map<string, UserMediaEntry>();
      for (const entry of existing) {
        existingByTitleKey.set(
          JSON.stringify([normalizeCatalogText(entry.snapshotTitle), entry.mediaKind]),
          entry,
        );
        existingByMediaId.set(entry.mediaId, entry);
      }

      const previewList: CsvPreviewRow[] = parsed.rows.map((row) => {
        if (duplicateRows.has(row.rowNumber)) {
          return { row, status: 'duplicateFile', media: null, existingEntry: null };
        }
        const matchedById = row.mediaId !== null ? existingByMediaId.get(row.mediaId) : undefined;
        if (matchedById !== undefined) {
          return { row, status: 'duplicateLibrary', media: null, existingEntry: matchedById };
        }
        const titleKey = JSON.stringify([normalizeCatalogText(row.title), row.kind]);
        const matchedByTitle = existingByTitleKey.get(titleKey);
        if (matchedByTitle !== undefined) {
          return { row, status: 'duplicateLibrary', media: null, existingEntry: matchedByTitle };
        }
        return { row, status: 'unmatched', media: null, existingEntry: null };
      });

      let lookupCount = 0;
      for (let index = 0; index < previewList.length; index += 1) {
        if (useAuthStore.getState().activeScopeId !== scopeId) {
          setSourceUnavailable(true);
          return;
        }
        const candidate = previewList[index];
        if (candidate === undefined || candidate.status !== 'unmatched' || candidate.row.mediaId === null) {
          continue;
        }
        if (lookupCount >= MAX_CANONICAL_LOOKUPS) {
          setSourceUnavailable(true);
          for (let nextIndex = index; nextIndex < previewList.length; nextIndex += 1) {
            const next = previewList[nextIndex];
            if (next?.status === 'unmatched' && next.row.mediaId !== null) {
              previewList[nextIndex] = { ...next, status: 'sourceFailed' };
            }
          }
          break;
        }
        lookupCount += 1;
        try {
          const response = await catalogRepository.getMediaDetails({
            mediaId: candidate.row.mediaId,
            contentLanguage,
            region,
            signal: controller.signal,
          });
          if (useAuthStore.getState().activeScopeId !== scopeId) {
            setSourceUnavailable(true);
            return;
          }
          if (response.freshness.noStore || response.item.isTombstoned) {
            previewList[index] = { ...candidate, status: 'unmatched', media: null, existingEntry: null };
          } else if (
            response.item.id === candidate.row.mediaId &&
            response.item.kind === candidate.row.kind
          ) {
            const matchedExisting = existingByMediaId.get(response.item.id);
            previewList[index] =
              matchedExisting !== undefined
                ? { ...candidate, status: 'duplicateLibrary', media: null, existingEntry: matchedExisting }
                : { ...candidate, status: 'matched', media: response.item, existingEntry: null };
          }
        } catch (error) {
          if (controller.signal.aborted || requestGeneration !== previewGeneration.current) return;
          const kind = extractAppError(error).kind;
          if (kind === 'notFound' || kind === 'validation' || kind === 'providerDisabled') {
            continue;
          }
          previewList[index] = { ...candidate, status: 'sourceFailed' };
          setSourceUnavailable(true);
          for (let nextIndex = index + 1; nextIndex < previewList.length; nextIndex += 1) {
            const next = previewList[nextIndex];
            if (next?.status === 'unmatched' && next.row.mediaId !== null) {
              previewList[nextIndex] = { ...next, status: 'sourceFailed' };
            }
          }
          break;
        }
        if (controller.signal.aborted || requestGeneration !== previewGeneration.current) return;
      }

      setPreviewRows(previewList);
      setPreviewScopeId(scopeId);
      setPreviewComplete(true);
    } catch {
      if (controller.signal.aborted || requestGeneration !== previewGeneration.current) return;
      setPreviewRows([]);
      setSourceUnavailable(true);
      setPreviewComplete(false);
    } finally {
      if (requestGeneration === previewGeneration.current) {
        previewController.current = null;
        setIsPreviewing(false);
      }
    }
  }, [
    catalogRepository,
    columnMapping,
    contentLanguage,
    csv,
    defaultKind,
    isPreviewing,
    libraryRepository,
    region,
    scopeId,
  ]);

  const applyExtendedFields = useCallback(
    async (
      entry: UserMediaEntry,
      row: CsvImportRow,
      isUpdate: boolean,
    ): Promise<void> => {
      if (row.progress !== undefined && row.progress !== null) {
        const parsedProgress = parseCsvProgressValue(row.progress);
        if (parsedProgress !== null) {
          if (entry.trackingFormat === 'movie') {
            if (
              (parsedProgress.kind === 'number' && parsedProgress.value > 0) ||
              row.status === 'completed'
            ) {
              await actions.completeMovie({
                mediaId: entry.mediaId,
                confirmResume: true,
              });
            }
          } else if (entry.trackingFormat === 'episode') {
            if (parsedProgress.kind === 'episode') {
              await actions.setEpisodeProgress({
                mediaId: entry.mediaId,
                seasonNumber: parsedProgress.seasonNumber,
                episodeNumber: parsedProgress.episodeNumber,
                units: [],
                confirmResume: true,
              });
            } else if (parsedProgress.kind === 'number') {
              await actions.setEpisodeProgress({
                mediaId: entry.mediaId,
                seasonNumber: null,
                episodeNumber: parsedProgress.value,
                units: [],
                confirmResume: true,
              });
            }
          } else if (entry.trackingFormat === 'chapter') {
            if (parsedProgress.kind === 'number') {
              await actions.setChapterCounter({
                mediaId: entry.mediaId,
                chapterCount: parsedProgress.value,
                confirmResume: true,
              });
            } else if (parsedProgress.kind === 'label') {
              await actions.setChapterLabel({
                mediaId: entry.mediaId,
                lastLabel: parsedProgress.label,
                confirmResume: true,
              });
            }
          }
        }
      }

      if (row.status !== undefined) {
        await actions.updateStatus({
          mediaId: entry.mediaId,
          status: row.status,
        });
      }

      if (row.score !== undefined) {
        await actions.setScore({
          mediaId: entry.mediaId,
          uiScore: row.score,
        });
      }

      if (row.privateNote !== undefined) {
        await actions.setPrivateNote({
          mediaId: entry.mediaId,
          privateNote: row.privateNote,
        });
      }

      if (row.tags !== undefined && row.tags.length > 0) {
        if (isUpdate && libraryRepository.batchSetEntryTags !== undefined) {
          await libraryRepository.batchSetEntryTags(scopeId, [entry.mediaId], row.tags, []);
          notifyLibraryScopeChanged(scopeId);
        } else if (libraryRepository.setEntryTags !== undefined) {
          await libraryRepository.setEntryTags(scopeId, entry.mediaId, row.tags);
          notifyLibraryScopeChanged(scopeId);
        }
      }
    },
    [actions, libraryRepository, scopeId],
  );

  const confirmImport = useCallback(async (): Promise<void> => {
    if (importLocked.current) return;
    if (!previewComplete || previewScopeId !== scopeId) {
      setResult({ added: 0, updated: 0, skipped: previewRows.length, failed: 0, scopeChanged: true });
      return;
    }
    importLocked.current = true;
    setIsImporting(true);
    let added = 0;
    let updated = 0;
    let skipped = 0;
    let failed = 0;
    let scopeChanged = false;
    try {
      const currentEntries = await libraryRepository.listEntries(scopeId);
      const entryByTitleKey = new Map<string, UserMediaEntry>();
      const entryByMediaId = new Map<string, UserMediaEntry>();
      for (const entry of currentEntries) {
        entryByTitleKey.set(
          JSON.stringify([normalizeCatalogText(entry.snapshotTitle), entry.mediaKind]),
          entry,
        );
        entryByMediaId.set(entry.mediaId, entry);
      }

      for (const previewRow of previewRows) {
        if (previewRow.status === 'duplicateFile') {
          skipped += 1;
          continue;
        }

        if (previewRow.status === 'duplicateLibrary') {
          const override = rowResolutions[previewRow.row.rowNumber] ?? 'auto';
          const effective = resolveEffectiveConflictAction(override, conflictPolicy);
          if (effective === 'skip' || previewRow.existingEntry === null) {
            skipped += 1;
            continue;
          }
          try {
            if (!mounted.current || useAuthStore.getState().activeScopeId !== scopeId) {
              scopeChanged = true;
              break;
            }
            const latestEntry =
              entryByMediaId.get(previewRow.existingEntry.mediaId) ?? previewRow.existingEntry;
            await applyExtendedFields(latestEntry, previewRow.row, true);
            updated += 1;
          } catch {
            failed += 1;
          }
          continue;
        }

        try {
          if (!mounted.current || useAuthStore.getState().activeScopeId !== scopeId) {
            scopeChanged = true;
            break;
          }
          const titleKey = JSON.stringify([normalizeCatalogText(previewRow.row.title), previewRow.row.kind]);
          const matchedExisting =
            entryByTitleKey.get(titleKey) ??
            (previewRow.media !== null ? entryByMediaId.get(previewRow.media.id) : undefined);

          if (matchedExisting !== undefined) {
            const override = rowResolutions[previewRow.row.rowNumber] ?? 'auto';
            const effective = resolveEffectiveConflictAction(override, conflictPolicy);
            if (effective === 'update') {
              await applyExtendedFields(matchedExisting, previewRow.row, true);
              updated += 1;
            } else {
              skipped += 1;
            }
            continue;
          }

          let createdEntry: UserMediaEntry;
          if (previewRow.media === null) {
            const manualResult = await actions.createManualMedia({
              input: { title: previewRow.row.title, kind: previewRow.row.kind },
            });
            createdEntry = manualResult.entry;
          } else {
            const media = previewRow.media;
            const addResult = await actions.addOrGetEntry({
              media: {
                mediaId: media.id,
                mediaKind: media.kind,
                trackingFormat: media.trackingFormat,
                title: resolveMediaTitle(media.titles, contentLanguage, {
                  kind: media.kind,
                  aliases: media.aliases,
                }),
                posterUrl: media.posterUrl,
                totalUnits: media.totalUnits,
                releaseStatus: media.releaseStatus,
                runtimeMinutes: media.runtimeMinutes,
                isManual: false,
              },
            });
            createdEntry = addResult.entry;
          }

          await applyExtendedFields(createdEntry, previewRow.row, false);
          added += 1;
          entryByTitleKey.set(titleKey, createdEntry);
          entryByMediaId.set(createdEntry.mediaId, createdEntry);
        } catch {
          failed += 1;
        }
      }
    } catch {
      failed = previewRows.length;
    } finally {
      importLocked.current = false;
      if (mounted.current) {
        if (useAuthStore.getState().activeScopeId === scopeId) {
          setResult({ added, updated, skipped, failed, scopeChanged });
        }
        setIsImporting(false);
      }
    }
  }, [
    actions,
    applyExtendedFields,
    conflictPolicy,
    contentLanguage,
    libraryRepository,
    previewComplete,
    previewRows,
    previewScopeId,
    rowResolutions,
    scopeId,
  ]);

  return {
    csv,
    inspection,
    columnMapping,
    defaultKind,
    conflictPolicy,
    rowResolutions,
    pickedFileName,
    filePickerError,
    isPickingFile,
    issues,
    limitReached,
    previewRows,
    previewComplete,
    sourceUnavailable,
    isPreviewing,
    isImporting,
    result,
    cancelPreview,
    updateCsv,
    setColumnMappingField,
    setDefaultKind: updateDefaultKind,
    setConflictPolicy,
    setRowResolution,
    pickFile,
    preview,
    confirmImport,
  };
}
