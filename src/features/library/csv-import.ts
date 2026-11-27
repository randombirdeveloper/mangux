import { primaryMediaKindSchema, type PrimaryMediaKind } from '@/types';
import { normalizeCatalogText } from '@/features/catalog/core';

export const CSV_IMPORT_LIMITS = {
  inputCharacters: 100_000,
  dataRows: 500,
  fieldCharacters: 200,
} as const;

export interface CsvImportRow {
  readonly rowNumber: number;
  readonly title: string;
  readonly kind: PrimaryMediaKind;
  readonly mediaId: string | null;
}

export interface CsvImportIssue {
  readonly rowNumber: number;
  readonly reason: 'columnCount' | 'title' | 'kind' | 'mediaId' | 'fieldLength';
}

export interface CsvImportParseResult {
  readonly rows: readonly CsvImportRow[];
  readonly issues: readonly CsvImportIssue[];
  readonly limitReached: boolean;
}

interface CsvRecord {
  readonly values: readonly string[];
  readonly line: number;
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

export function parseLibraryCsv(input: string): CsvImportParseResult {
  if (input.length > CSV_IMPORT_LIMITS.inputCharacters) {
    return { rows: [], issues: [{ rowNumber: 1, reason: 'fieldLength' }], limitReached: true };
  }
  const { records, malformed } = parseRecords(input.replace(/^\uFEFF/, ''));
  const header = records[0]?.values.map((value) => value.trim().toLowerCase()) ?? [];
  const titleIndex = header.indexOf('title');
  const kindIndex = header.indexOf('kind');
  const mediaIdIndex = header.indexOf('mediaid');
  if (
    titleIndex < 0 ||
    kindIndex < 0 ||
    new Set(header).size !== header.length ||
    header.some((column) => !['title', 'kind', 'mediaid'].includes(column))
  ) {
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
    if (record.values.length !== header.length) {
      issues.push({ rowNumber, reason: 'columnCount' });
      continue;
    }
    const title = (record.values[titleIndex] ?? '').trim();
    const kind = primaryMediaKindSchema.safeParse((record.values[kindIndex] ?? '').trim().toLowerCase());
    const mediaId = mediaIdIndex < 0 ? '' : (record.values[mediaIdIndex] ?? '').trim();
    if (title.length === 0) issues.push({ rowNumber, reason: 'title' });
    else if (title.length > CSV_IMPORT_LIMITS.fieldCharacters || mediaId.length > CSV_IMPORT_LIMITS.fieldCharacters) {
      issues.push({ rowNumber, reason: 'fieldLength' });
    } else if (!kind.success) issues.push({ rowNumber, reason: 'kind' });
    else rows.push({ rowNumber, title, kind: kind.data, mediaId: mediaId || null });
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
