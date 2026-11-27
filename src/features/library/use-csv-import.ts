import { useCallback, useEffect, useRef, useState } from 'react';
import { useCatalogRepository } from '@/features/catalog';
import {
  extractAppError,
  normalizeCatalogText,
  resolveMediaTitle,
} from '@/features/catalog/core';
import type { CatalogMediaItem } from '@/types';
import { useLanguagePreferencesStore } from '@/i18n';
import { useAuthStore } from '@/features/auth';
import { useTrackProgress } from './use-track-progress';
import { useLibraryRepository } from './use-library';
import { findDuplicateCsvRowNumbers, parseLibraryCsv, type CsvImportIssue, type CsvImportRow } from './csv-import';

const MAX_CANONICAL_LOOKUPS = 50;

export type CsvPreviewStatus = 'duplicateFile' | 'duplicateLibrary' | 'matched' | 'unmatched' | 'sourceFailed';

export interface CsvPreviewRow {
  readonly row: CsvImportRow;
  readonly status: CsvPreviewStatus;
  readonly media: CatalogMediaItem | null;
}

export interface CsvImportResult {
  readonly added: number;
  readonly skipped: number;
  readonly failed: number;
  readonly scopeChanged: boolean;
}

export function useCsvImport(scopeId: string) {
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
  const [issues, setIssues] = useState<readonly CsvImportIssue[]>([]);
  const [limitReached, setLimitReached] = useState(false);
  const [previewRows, setPreviewRows] = useState<readonly CsvPreviewRow[]>([]);
  const [previewComplete, setPreviewComplete] = useState(false);
  const [previewScopeId, setPreviewScopeId] = useState<string | null>(null);
  const [sourceUnavailable, setSourceUnavailable] = useState(false);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [result, setResult] = useState<CsvImportResult | null>(null);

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
    setIssues([]);
    setSourceUnavailable(false);
    setPreviewRows([]);
    setLimitReached(false);
    setPreviewComplete(false);
    setPreviewScopeId(null);
    setResult(null);
  }, [cancelPreview, scopeId]);

  const updateCsv = useCallback((value: string) => {
    if (importLocked.current) return;
    cancelPreview();
    setCsv(value);
    setIssues([]);
    setSourceUnavailable(false);
    setPreviewRows([]);
    setLimitReached(false);
    setPreviewComplete(false);
    setPreviewScopeId(null);
    setResult(null);
  }, [cancelPreview]);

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
    const parsed = parseLibraryCsv(csv);
    setIssues(parsed.issues);
    setLimitReached(parsed.limitReached);
    const duplicateRows = findDuplicateCsvRowNumbers(parsed.rows);
    try {
      await libraryRepository.initialize();
      const existing = await libraryRepository.listEntries(scopeId);
      if (controller.signal.aborted || requestGeneration !== previewGeneration.current) return;
      const existingTitleKeys = new Set(existing.map((entry) => JSON.stringify([
        normalizeCatalogText(entry.snapshotTitle),
        entry.mediaKind,
      ])));
      const existingMediaIds = new Set(existing.map((entry) => entry.mediaId));
      const preview: CsvPreviewRow[] = parsed.rows.map((row) => {
        const titleKey = JSON.stringify([normalizeCatalogText(row.title), row.kind]);
        const status: CsvPreviewStatus = duplicateRows.has(row.rowNumber)
          ? 'duplicateFile'
          : existingTitleKeys.has(titleKey)
            ? 'duplicateLibrary'
            : 'unmatched';
        return { row, status, media: null };
      });
      let lookupCount = 0;
      for (let index = 0; index < preview.length; index += 1) {
        if (useAuthStore.getState().activeScopeId !== scopeId) {
          setSourceUnavailable(true);
          return;
        }
        const candidate = preview[index];
        if (candidate === undefined || candidate.status !== 'unmatched' || candidate.row.mediaId === null) continue;
        if (lookupCount >= MAX_CANONICAL_LOOKUPS) {
          setSourceUnavailable(true);
          for (let nextIndex = index; nextIndex < preview.length; nextIndex += 1) {
            const next = preview[nextIndex];
            if (next?.status === 'unmatched' && next.row.mediaId !== null) {
              preview[nextIndex] = { ...next, status: 'sourceFailed' };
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
            preview[index] = { ...candidate, status: 'unmatched', media: null };
          } else if (
            response.item.id === candidate.row.mediaId &&
            response.item.kind === candidate.row.kind
          ) {
            preview[index] = existingMediaIds.has(response.item.id)
              ? { ...candidate, status: 'duplicateLibrary', media: null }
              : { ...candidate, status: 'matched', media: response.item };
          }
        } catch (error) {
          if (controller.signal.aborted || requestGeneration !== previewGeneration.current) return;
          const kind = extractAppError(error).kind;
          if (kind === 'notFound' || kind === 'validation' || kind === 'providerDisabled') {
            continue;
          }
          preview[index] = { ...candidate, status: 'sourceFailed' };
          setSourceUnavailable(true);
          for (let nextIndex = index + 1; nextIndex < preview.length; nextIndex += 1) {
            const next = preview[nextIndex];
            if (next?.status === 'unmatched' && next.row.mediaId !== null) {
              preview[nextIndex] = { ...next, status: 'sourceFailed' };
            }
          }
          break;
        }
        if (controller.signal.aborted || requestGeneration !== previewGeneration.current) return;
      }
      setPreviewRows(preview);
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
  }, [catalogRepository, contentLanguage, csv, isPreviewing, libraryRepository, region, scopeId]);

  const confirmImport = useCallback(async (): Promise<void> => {
    if (importLocked.current) return;
    if (!previewComplete || previewScopeId !== scopeId) {
      setResult({ added: 0, skipped: previewRows.length, failed: 0, scopeChanged: true });
      return;
    }
    importLocked.current = true;
    setIsImporting(true);
    let added = 0;
    let skipped = 0;
    let failed = 0;
    let scopeChanged = false;
    try {
      const currentEntries = await libraryRepository.listEntries(scopeId);
      const titleKeys = new Set(currentEntries.map((entry) => JSON.stringify([
        normalizeCatalogText(entry.snapshotTitle),
        entry.mediaKind,
      ])));
      const mediaIds = new Set(currentEntries.map((entry) => entry.mediaId));
      for (const previewRow of previewRows) {
        if (previewRow.status !== 'matched' && previewRow.status !== 'unmatched' && previewRow.status !== 'sourceFailed') {
          skipped += 1;
          continue;
        }
        try {
          if (!mounted.current || useAuthStore.getState().activeScopeId !== scopeId) {
            scopeChanged = true;
            break;
          }
          const titleKey = JSON.stringify([normalizeCatalogText(previewRow.row.title), previewRow.row.kind]);
          if (titleKeys.has(titleKey) || (previewRow.media !== null && mediaIds.has(previewRow.media.id))) {
            skipped += 1;
            continue;
          }
          if (previewRow.media === null) {
            await actions.createManualMedia({
              input: { title: previewRow.row.title, kind: previewRow.row.kind },
            });
          } else {
            const media = previewRow.media;
            await actions.addOrGetEntry({
              media: {
                mediaId: media.id,
                mediaKind: media.kind,
                trackingFormat: media.trackingFormat,
                title: resolveMediaTitle(media.titles, contentLanguage),
                posterUrl: media.posterUrl,
                totalUnits: media.totalUnits,
                releaseStatus: media.releaseStatus,
                runtimeMinutes: media.runtimeMinutes,
                isManual: false,
              },
            });
          }
          added += 1;
          titleKeys.add(titleKey);
          if (previewRow.media !== null) mediaIds.add(previewRow.media.id);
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
          setResult({ added, skipped, failed, scopeChanged });
        }
        setIsImporting(false);
      }
    }
  }, [actions, contentLanguage, libraryRepository, previewComplete, previewRows, previewScopeId, scopeId]);

  return {
    csv,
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
    preview,
    confirmImport,
  };
}
