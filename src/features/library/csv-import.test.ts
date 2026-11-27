import { createCsvTitleKey, findDuplicateCsvRowNumbers, parseLibraryCsv } from './csv-import';

describe('library CSV import parsing', () => {
  it('reads BOM, CRLF, quoted commas, escaped quotes, and optional mediaId', () => {
    const parsed = parseLibraryCsv('\uFEFFtitle,kind,mediaId\r\n"İstanbul, ""Gece""",movie,tmdb:123\r\nOne Piece,anime,');
    expect(parsed.issues).toEqual([]);
    expect(parsed.rows).toEqual([
      { rowNumber: 2, title: 'İstanbul, "Gece"', kind: 'movie', mediaId: 'tmdb:123' },
      { rowNumber: 3, title: 'One Piece', kind: 'anime', mediaId: null },
    ]);
  });

  it('reports invalid rows and flags same normalized title and kind', () => {
    const parsed = parseLibraryCsv('title,kind\nIşık,anime\nIsik,anime\n,film\nOther,unknown');
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.issues.map((issue) => issue.reason)).toEqual(['title', 'kind']);
    expect(createCsvTitleKey(parsed.rows[0]?.title ?? '', 'anime')).toBe(
      createCsvTitleKey(parsed.rows[1]?.title ?? '', 'anime'),
    );
    expect(findDuplicateCsvRowNumbers(parsed.rows)).toEqual(new Set([3]));
  });

  it('rejects unclosed quotes and enforces input and data row limits', () => {
    expect(parseLibraryCsv('title,kind\n"broken,anime').issues).toContainEqual({
      rowNumber: 2,
      reason: 'columnCount',
    });
    expect(parseLibraryCsv('x'.repeat(100_001)).limitReached).toBe(true);
    const tooManyRows = `title,kind\n${Array.from({ length: 501 }, () => 'A,anime').join('\n')}`;
    expect(parseLibraryCsv(tooManyRows).limitReached).toBe(true);
  });

  it('uses physical starting lines after quoted multiline fields and rejects duplicate headers', () => {
    const parsed = parseLibraryCsv('title,kind\n"First\nTitle",movie\n,anime');
    expect(parsed.rows[0]?.rowNumber).toBe(2);
    expect(parsed.issues[0]?.rowNumber).toBe(4);
    expect(parseLibraryCsv('title,title,kind\nA,A,anime').issues[0]?.reason).toBe('columnCount');
  });
});
