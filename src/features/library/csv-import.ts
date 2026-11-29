import {
  primaryMediaKindSchema,
  type PrimaryMediaKind,
  type TrackingStatus,
} from '@/types';
import { normalizeCatalogText } from '@/features/catalog/core';

export const CSV_IMPORT_LIMITS = {
  inputCharacters: 100_000,
  dataRows: 500,
  fieldCharacters: 200,
  noteCharacters: 1000,
  maxTags: 20,
} as const;

export type CsvMappedField =
  | 'title'
  | 'kind'
  | 'mediaId'
  | 'status'
  | 'score'
  | 'progress'
  | 'privateNote'
  | 'tags';

export type CsvColumnMapping = {
  readonly [Field in CsvMappedField]: string | null;
};

export interface CsvImportRow {
  readonly rowNumber: number;
  readonly title: string;
  readonly kind: PrimaryMediaKind;
  readonly mediaId: string | null;
  readonly status?: TrackingStatus;
  readonly score?: number | null;
  readonly progress?: string | null;
  readonly privateNote?: string | null;
  readonly tags?: readonly string[];
}

export type CsvImportIssueReason =
  | 'columnCount'
  | 'title'
  | 'kind'
  | 'mediaId'
  | 'fieldLength'
  | 'status'
  | 'score'
  | 'progress'
  | 'privateNote';

export interface CsvImportIssue {
  readonly rowNumber: number;
  readonly reason: CsvImportIssueReason;
}

export interface CsvImportParseResult {
  readonly rows: readonly CsvImportRow[];
  readonly issues: readonly CsvImportIssue[];
  readonly limitReached: boolean;
}

export interface ParseLibraryCsvOptions {
  readonly mapping?: Partial<CsvColumnMapping>;
  readonly defaultKind?: PrimaryMediaKind;
}

export interface CsvInspectionResult {
  readonly headers: readonly string[];
  readonly sampleRows: readonly Readonly<Record<string, string>>[];
  readonly totalDataRows: number;
  readonly detectedMapping: CsvColumnMapping;
  readonly hasHeaderDuplicates: boolean;
  readonly malformedLines: readonly number[];
  readonly limitReached: boolean;
}

export type ParsedCsvProgressValue =
  | {
      readonly kind: 'episode';
      readonly seasonNumber: number;
      readonly episodeNumber: number;
    }
  | {
      readonly kind: 'number';
      readonly value: number;
    }
  | {
      readonly kind: 'label';
      readonly label: string;
    };

export type CsvFilePickResult =
  | {
      readonly status: 'picked';
      readonly content: string;
      readonly fileName: string;
    }
  | {
      readonly status: 'cancelled';
    }
  | {
      readonly status: 'unavailable';
      readonly reason: 'nativePickerUnavailable' | 'readFailed';
    };

export type PickCsvFilePort = () => Promise<CsvFilePickResult>;

interface CsvRecord {
  readonly values: readonly string[];
  readonly line: number;
}

export const CSV_MAPPED_FIELDS: readonly CsvMappedField[] = [
  'title',
  'kind',
  'mediaId',
  'status',
  'score',
  'progress',
  'privateNote',
  'tags',
];

const FIELD_HEADER_ALIASES: Readonly<Record<CsvMappedField, readonly string[]>> = {
  title: [
    'title',
    'name',
    'baslik',
    'ad',
    'eser',
    'series title',
    'manga title',
    'anime title',
    'movie title',
    'title english',
    'title romaji',
    'original title',
    'media title',
  ],
  kind: [
    'kind',
    'type',
    'media type',
    'mediatype',
    'mediakind',
    'media kind',
    'format',
    'tur',
    'kategori',
    'category',
    'series type',
    'title type',
  ],
  mediaId: [
    'mediaid',
    'media id',
    'id',
    'tmdb id',
    'tmdbid',
    'mal id',
    'malid',
    'anilist id',
    'anilistid',
    'kitsu id',
    'kitsuid',
    'imdb id',
    'imdbid',
    'const',
    'letterboxd uri',
  ],
  status: [
    'status',
    'durum',
    'my status',
    'watch status',
    'read status',
    'list status',
    'tracking status',
  ],
  score: [
    'score',
    'rating',
    'your rating',
    'my score',
    'puan',
    'skor',
    'user rating',
    'rating10',
  ],
  progress: [
    'progress',
    'ilerleme',
    'my watched episodes',
    'my read chapters',
    'episodes watched',
    'chapters read',
    'watched episodes',
    'read chapters',
    'episode',
    'episodes',
    'chapter',
    'chapters',
    'bolum',
  ],
  privateNote: [
    'privatenote',
    'private note',
    'note',
    'notes',
    'not',
    'ozel not',
    'my comments',
    'comments',
    'comment',
    'review',
  ],
  tags: [
    'tags',
    'tag',
    'etiket',
    'etiketler',
    'collections',
    'collection',
    'koleksiyon',
    'koleksiyonlar',
    'my tags',
    'lists',
  ],
};

const MEDIA_KIND_ALIASES: Readonly<Record<string, PrimaryMediaKind>> = {
  movie: 'movie',
  movies: 'movie',
  film: 'movie',
  'feature film': 'movie',
  'tv movie': 'movie',
  series: 'series',
  tv: 'series',
  'tv series': 'series',
  'tv mini series': 'series',
  'tv special': 'series',
  show: 'series',
  dizi: 'series',
  anime: 'anime',
  ona: 'anime',
  ova: 'anime',
  manga: 'manga',
  'one shot': 'manga',
  oneshot: 'manga',
  doujinshi: 'manga',
  manhwa: 'manhwa',
  webtoon: 'manhwa',
  manhua: 'manhua',
};

const TRACKING_STATUS_ALIASES: Readonly<Record<string, TrackingStatus>> = {
  planned: 'planned',
  plan: 'planned',
  'plan to watch': 'planned',
  'plan to read': 'planned',
  ptw: 'planned',
  ptr: 'planned',
  watchlist: 'planned',
  planning: 'planned',
  planlanan: 'planned',
  planli: 'planned',
  inprogress: 'inProgress',
  'in progress': 'inProgress',
  watching: 'inProgress',
  reading: 'inProgress',
  current: 'inProgress',
  active: 'inProgress',
  devam: 'inProgress',
  'devam eden': 'inProgress',
  izleniyor: 'inProgress',
  okunuyor: 'inProgress',
  completed: 'completed',
  complete: 'completed',
  watched: 'completed',
  read: 'completed',
  finished: 'completed',
  tamamlandi: 'completed',
  izlendi: 'completed',
  okundu: 'completed',
  paused: 'paused',
  'on hold': 'paused',
  onhold: 'paused',
  hold: 'paused',
  duraklatildi: 'paused',
  beklemede: 'paused',
  dropped: 'dropped',
  drop: 'dropped',
  abandoned: 'dropped',
  birakildi: 'dropped',
};

function normalizeAliasKey(raw: string): string {
  return normalizeCatalogText(raw.replace(/[_-]+/g, ' '));
}

function parseRecords(input: string): { readonly records: readonly CsvRecord[]; readonly malformed: readonly number[] } {
  const records: CsvRecord[] = [];
  const malformed: number[] = [];
  let record: string[] = [];
  let field = '';
  let quoted = false;
  let afterQuote = false;
  let line = 1;
  let recordLine = 1;

  for (let index = 0; index < input.length; index += 1) {
    const character = input[index] ?? '';
    if (quoted) {
      if (character === '"') {
        if (input[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
          afterQuote = true;
        }
      } else {
        field += character;
        if (character === '\n') line += 1;
      }
      continue;
    }
    if (afterQuote && character !== ',' && character !== '\r' && character !== '\n' && character.trim() !== '') {
      malformed.push(recordLine);
      afterQuote = false;
    }
    if (character === '"' && field.length === 0 && !afterQuote) {
      quoted = true;
    } else if (character === ',') {
      record.push(field);
      field = '';
      afterQuote = false;
    } else if (character === '\r' || character === '\n') {
      if (character === '\r' && input[index + 1] === '\n') index += 1;
      record.push(field);
      records.push({ values: record, line: recordLine });
      record = [];
      field = '';
      afterQuote = false;
      line += 1;
      recordLine = line;
    } else {
      field += character;
    }
  }
  if (quoted) malformed.push(recordLine);
  if (field.length > 0 || record.length > 0) {
    record.push(field);
    records.push({ values: record, line: recordLine });
  }
  return { records, malformed };
}

export function createEmptyCsvColumnMapping(): CsvColumnMapping {
  return {
    title: null,
    kind: null,
    mediaId: null,
    status: null,
    score: null,
    progress: null,
    privateNote: null,
    tags: null,
  };
}

export function detectCsvColumnMapping(headers: readonly string[]): CsvColumnMapping {
  const usedHeaders = new Set<string>();
  const mutable: Record<CsvMappedField, string | null> = {
    title: null,
    kind: null,
    mediaId: null,
    status: null,
    score: null,
    progress: null,
    privateNote: null,
    tags: null,
  };

  for (const field of CSV_MAPPED_FIELDS) {
    const aliases = FIELD_HEADER_ALIASES[field];
    let matchedHeader: string | null = null;
    for (const alias of aliases) {
      const candidate = headers.find(
        (header) => !usedHeaders.has(header) && normalizeAliasKey(header) === alias,
      );
      if (candidate !== undefined) {
        matchedHeader = candidate;
        break;
      }
    }
    if (matchedHeader !== null) {
      mutable[field] = matchedHeader;
      usedHeaders.add(matchedHeader);
    }
  }

  return mutable;
}

export function inspectCsvHeadersAndRows(rawCsv: string): CsvInspectionResult {
  const limitReached = rawCsv.length > CSV_IMPORT_LIMITS.inputCharacters;
  const boundedInput = limitReached ? rawCsv.slice(0, CSV_IMPORT_LIMITS.inputCharacters) : rawCsv;
  const { records, malformed } = parseRecords(boundedInput.replace(/^\uFEFF/, ''));
  const headers = (records[0]?.values ?? []).map((value) => value.trim()).filter((value) => value.length > 0);
  const normalizedSet = new Set(headers.map((header) => header.toLowerCase()));
  const hasHeaderDuplicates = normalizedSet.size !== headers.length;
  const rawHeaderCount = records[0]?.values.length ?? 0;
  const rawHeaders = (records[0]?.values ?? []).map((value) => value.trim());
  const dataRecords = records
    .slice(1)
    .filter((record) => !record.values.every((value) => value.trim().length === 0));

  const sampleRows: Record<string, string>[] = [];
  for (const record of dataRecords.slice(0, 3)) {
    const rowRecord: Record<string, string> = {};
    for (let index = 0; index < rawHeaderCount; index += 1) {
      const headerName = rawHeaders[index];
      if (headerName !== undefined && headerName.length > 0) {
        rowRecord[headerName] = (record.values[index] ?? '').trim();
      }
    }
    sampleRows.push(rowRecord);
  }

  return {
    headers: rawHeaders.filter((header) => header.length > 0),
    sampleRows,
    totalDataRows: dataRecords.length,
    detectedMapping: detectCsvColumnMapping(headers),
    hasHeaderDuplicates,
    malformedLines: malformed,
    limitReached: limitReached || dataRecords.length > CSV_IMPORT_LIMITS.dataRows,
  };
}

function resolveHeaderIndex(headers: readonly string[], targetHeader: string | null): number {
  if (targetHeader === null || targetHeader.trim().length === 0) {
    return -1;
  }
  const exactIndex = headers.indexOf(targetHeader);
  if (exactIndex >= 0) {
    return exactIndex;
  }
  const normalizedTarget = targetHeader.trim().toLowerCase();
  return headers.findIndex((header) => header.toLowerCase() === normalizedTarget);
}

export function normalizeCsvMediaKind(rawKind: string): PrimaryMediaKind | null {
  const trimmed = rawKind.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const direct = primaryMediaKindSchema.safeParse(trimmed.toLowerCase());
  if (direct.success) {
    return direct.data;
  }
  const aliasKey = normalizeAliasKey(trimmed);
  return MEDIA_KIND_ALIASES[aliasKey] ?? null;
}

export function normalizeCsvTrackingStatus(rawStatus: string): TrackingStatus | null {
  const trimmed = rawStatus.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const aliasKey = normalizeAliasKey(trimmed);
  return TRACKING_STATUS_ALIASES[aliasKey] ?? null;
}

export function normalizeCsvScore(rawScore: string): number | null | 'invalid' {
  const trimmed = rawScore.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const normalized = trimmed.replace(',', '.');
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
    return 'invalid';
  }
  const scaled = parsed <= 10 ? parsed : parsed / 10;
  return Math.round(scaled * 2) / 2;
}

export function normalizeCsvMediaId(rawMediaId: string, headerName: string | null): string | null {
  const trimmed = rawMediaId.trim();
  if (trimmed.length === 0) {
    return null;
  }
  if (/^\d+$/.test(trimmed) && headerName !== null) {
    const normalizedHeader = normalizeAliasKey(headerName);
    if (normalizedHeader === 'tmdb id' || normalizedHeader === 'tmdbid') {
      return `tmdb:${trimmed}`;
    }
    if (normalizedHeader === 'anilist id' || normalizedHeader === 'anilistid') {
      return `anilist:${trimmed}`;
    }
    if (normalizedHeader === 'mal id' || normalizedHeader === 'malid') {
      return `mal:${trimmed}`;
    }
    if (normalizedHeader === 'kitsu id' || normalizedHeader === 'kitsuid') {
      return `kitsu:${trimmed}`;
    }
  }
  return trimmed;
}

export function parseCsvTagsList(rawTags: string): readonly string[] {
  const trimmed = rawTags.trim();
  if (trimmed.length === 0) {
    return [];
  }
  const parts = trimmed.split(/[,;|]/);
  const deduped = new Map<string, string>();
  for (const part of parts) {
    const display = part.trim().replace(/\s+/g, ' ').slice(0, 40);
    const key = display.toLowerCase();
    if (display.length > 0 && !deduped.has(key) && deduped.size < CSV_IMPORT_LIMITS.maxTags) {
      deduped.set(key, display);
    }
  }
  return Array.from(deduped.values());
}

const EPISODE_PROGRESS_PATTERN = /^s(?:eason)?\s*(\d+)\s*(?:e(?:p(?:isode)?)?|b|[.\-:\s])\s*(\d+(?:\.\d+)?)$/i;

export function parseCsvProgressValue(rawProgress: string): ParsedCsvProgressValue | null {
  const trimmed = rawProgress.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const episodeMatch = EPISODE_PROGRESS_PATTERN.exec(trimmed.replace(',', '.'));
  if (episodeMatch !== null && episodeMatch[1] !== undefined && episodeMatch[2] !== undefined) {
    const seasonNumber = Number(episodeMatch[1]);
    const episodeNumber = Number(episodeMatch[2]);
    if (Number.isInteger(seasonNumber) && seasonNumber >= 0 && Number.isFinite(episodeNumber) && episodeNumber >= 0) {
      return { kind: 'episode', seasonNumber, episodeNumber };
    }
  }
  const normalizedNumber = trimmed.replace(',', '.');
  if (/^\d+(?:\.\d+)?$/.test(normalizedNumber)) {
    const numericValue = Number(normalizedNumber);
    if (Number.isFinite(numericValue) && numericValue >= 0) {
      return { kind: 'number', value: numericValue };
    }
  }
  return { kind: 'label', label: trimmed.slice(0, 64) };
}

export function parseLibraryCsv(
  input: string,
  options?: ParseLibraryCsvOptions,
): CsvImportParseResult {
  if (input.length > CSV_IMPORT_LIMITS.inputCharacters) {
    return { rows: [], issues: [{ rowNumber: 1, reason: 'fieldLength' }], limitReached: true };
  }
  const { records, malformed } = parseRecords(input.replace(/^\uFEFF/, ''));
  const headers = records[0]?.values.map((value) => value.trim()) ?? [];
  const lowerHeaders = headers.map((header) => header.toLowerCase());
  if (headers.length === 0 || new Set(lowerHeaders).size !== lowerHeaders.length) {
    return { rows: [], issues: [{ rowNumber: 1, reason: 'columnCount' }], limitReached: false };
  }

  const detected = detectCsvColumnMapping(headers);
  const mapping: CsvColumnMapping = {
    title: options?.mapping?.title !== undefined ? options.mapping.title : detected.title,
    kind: options?.mapping?.kind !== undefined ? options.mapping.kind : detected.kind,
    mediaId: options?.mapping?.mediaId !== undefined ? options.mapping.mediaId : detected.mediaId,
    status: options?.mapping?.status !== undefined ? options.mapping.status : detected.status,
    score: options?.mapping?.score !== undefined ? options.mapping.score : detected.score,
    progress: options?.mapping?.progress !== undefined ? options.mapping.progress : detected.progress,
    privateNote:
      options?.mapping?.privateNote !== undefined ? options.mapping.privateNote : detected.privateNote,
    tags: options?.mapping?.tags !== undefined ? options.mapping.tags : detected.tags,
  };

  const titleIndex = resolveHeaderIndex(headers, mapping.title);
  const kindIndex = resolveHeaderIndex(headers, mapping.kind);
  const mediaIdIndex = resolveHeaderIndex(headers, mapping.mediaId);
  const statusIndex = resolveHeaderIndex(headers, mapping.status);
  const scoreIndex = resolveHeaderIndex(headers, mapping.score);
  const progressIndex = resolveHeaderIndex(headers, mapping.progress);
  const privateNoteIndex = resolveHeaderIndex(headers, mapping.privateNote);
  const tagsIndex = resolveHeaderIndex(headers, mapping.tags);

  if (titleIndex < 0 || (kindIndex < 0 && options?.defaultKind === undefined)) {
    return { rows: [], issues: [{ rowNumber: 1, reason: 'columnCount' }], limitReached: false };
  }

  const rows: CsvImportRow[] = [];
  const issues: CsvImportIssue[] = malformed.map((rowNumber) => ({ rowNumber, reason: 'columnCount' }));
  const dataRecords = records.slice(1);
  const limitReached = dataRecords.length > CSV_IMPORT_LIMITS.dataRows;

  for (const record of dataRecords.slice(0, CSV_IMPORT_LIMITS.dataRows)) {
    const rowNumber = record.line;
    if (malformed.includes(rowNumber)) continue;
    if (record.values.every((value) => value.trim().length === 0)) continue;
    if (record.values.length !== headers.length) {
      issues.push({ rowNumber, reason: 'columnCount' });
      continue;
    }

    const title = (record.values[titleIndex] ?? '').trim();
    if (title.length === 0) {
      issues.push({ rowNumber, reason: 'title' });
      continue;
    }

    const rawMediaId = mediaIdIndex < 0 ? '' : (record.values[mediaIdIndex] ?? '').trim();
    if (
      title.length > CSV_IMPORT_LIMITS.fieldCharacters ||
      rawMediaId.length > CSV_IMPORT_LIMITS.fieldCharacters
    ) {
      issues.push({ rowNumber, reason: 'fieldLength' });
      continue;
    }

    const rawKind = kindIndex < 0 ? '' : (record.values[kindIndex] ?? '').trim();
    const resolvedKind =
      rawKind.length > 0 ? normalizeCsvMediaKind(rawKind) : (options?.defaultKind ?? null);
    if (resolvedKind === null) {
      issues.push({ rowNumber, reason: 'kind' });
      continue;
    }

    const rawStatus = statusIndex < 0 ? '' : (record.values[statusIndex] ?? '').trim();
    const parsedStatus = rawStatus.length > 0 ? normalizeCsvTrackingStatus(rawStatus) : null;
    if (rawStatus.length > 0 && parsedStatus === null) {
      issues.push({ rowNumber, reason: 'status' });
      continue;
    }

    const rawScore = scoreIndex < 0 ? '' : (record.values[scoreIndex] ?? '').trim();
    const parsedScore = rawScore.length > 0 ? normalizeCsvScore(rawScore) : null;
    if (parsedScore === 'invalid') {
      issues.push({ rowNumber, reason: 'score' });
      continue;
    }

    const rawProgress = progressIndex < 0 ? '' : (record.values[progressIndex] ?? '').trim();
    if (rawProgress.length > CSV_IMPORT_LIMITS.fieldCharacters) {
      issues.push({ rowNumber, reason: 'progress' });
      continue;
    }

    const rawNote = privateNoteIndex < 0 ? '' : (record.values[privateNoteIndex] ?? '').trim();
    if (rawNote.length > CSV_IMPORT_LIMITS.noteCharacters) {
      issues.push({ rowNumber, reason: 'privateNote' });
      continue;
    }

    const rawTags = tagsIndex < 0 ? '' : (record.values[tagsIndex] ?? '').trim();
    const parsedTags = rawTags.length > 0 ? parseCsvTagsList(rawTags) : [];

    const mediaId = normalizeCsvMediaId(rawMediaId, mapping.mediaId);

    rows.push({
      rowNumber,
      title,
      kind: resolvedKind,
      mediaId,
      ...(parsedStatus !== null ? { status: parsedStatus } : {}),
      ...(parsedScore !== null ? { score: parsedScore } : {}),
      ...(rawProgress.length > 0 ? { progress: rawProgress } : {}),
      ...(rawNote.length > 0 ? { privateNote: rawNote } : {}),
      ...(parsedTags.length > 0 ? { tags: parsedTags } : {}),
    });
  }

  return { rows, issues, limitReached };
}

export function createCsvTitleKey(title: string, kind: PrimaryMediaKind): string {
  return JSON.stringify([normalizeCatalogText(title), kind]);
}

export function findDuplicateCsvRowNumbers(rows: readonly CsvImportRow[]): ReadonlySet<number> {
  const seen = new Set<string>();
  const duplicateRows = new Set<number>();
  for (const row of rows) {
    const key = createCsvTitleKey(row.title, row.kind);
    if (seen.has(key)) duplicateRows.add(row.rowNumber);
    seen.add(key);
  }
  return duplicateRows;
}

export async function pickCsvFileContent(options?: {
  readonly platformOs?: string;
  readonly pickCsvFile?: PickCsvFilePort;
}): Promise<CsvFilePickResult> {
  if (options?.pickCsvFile !== undefined) {
    try {
      return await options.pickCsvFile();
    } catch {
      return { status: 'unavailable', reason: 'readFailed' };
    }
  }

  if (options?.platformOs !== undefined && options.platformOs !== 'web') {
    return { status: 'unavailable', reason: 'nativePickerUnavailable' };
  }

  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    return { status: 'unavailable', reason: 'nativePickerUnavailable' };
  }

  return new Promise<CsvFilePickResult>((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.csv,text/csv';
    input.style.display = 'none';

    let settled = false;
    const finish = (outcome: CsvFilePickResult): void => {
      if (settled) return;
      settled = true;
      input.remove();
      resolve(outcome);
    };

    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (file === undefined) {
        finish({ status: 'cancelled' });
        return;
      }
      void file
        .text()
        .then((content) => {
          finish({ status: 'picked', content, fileName: file.name });
        })
        .catch(() => {
          finish({ status: 'unavailable', reason: 'readFailed' });
        });
    });

    input.addEventListener('cancel', () => {
      finish({ status: 'cancelled' });
    });

    if (document.body !== null) {
      document.body.appendChild(input);
    }
    input.click();
  });
}
