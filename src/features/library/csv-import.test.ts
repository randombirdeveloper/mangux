import { MemorySqliteDriver } from '@/lib/storage';
import {
  createCsvTitleKey,
  findDuplicateCsvRowNumbers,
  inspectCsvHeadersAndRows,
  parseCsvProgressValue,
  parseLibraryCsv,
  pickCsvFileContent,
} from './csv-import';
import { SqliteLibraryRepository } from './sqlite-library-repository';
import { GUEST_SCOPE_ID } from './types';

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

  it('parses extended columns including status, 0..10 & 0..100 score, progress, privateNote, and tags', () => {
    const raw = [
      'title,kind,mediaId,status,score,progress,privateNote,tags',
      'Spirited Away,movie,tmdb:129,completed,9.5,1,Masterpiece,"Weekend|Ghibli, Classic"',
      'Frieren,anime,,inProgress,85,14,Great pacing,Weekend;Fantasy',
      'Solo Leveling,manhwa,,paused,"7,5",Prologue B,,Short series',
      'Invalid Score,anime,,planned,150,0,,',
      'Invalid Status,anime,,badstatus,8,0,,',
    ].join('\n');
    const parsed = parseLibraryCsv(raw);
    expect(parsed.issues).toEqual([
      { rowNumber: 5, reason: 'score' },
      { rowNumber: 6, reason: 'status' },
    ]);
    expect(parsed.rows).toEqual([
      {
        rowNumber: 2,
        title: 'Spirited Away',
        kind: 'movie',
        mediaId: 'tmdb:129',
        status: 'completed',
        score: 9.5,
        progress: '1',
        privateNote: 'Masterpiece',
        tags: ['Weekend', 'Ghibli', 'Classic'],
      },
      {
        rowNumber: 3,
        title: 'Frieren',
        kind: 'anime',
        mediaId: null,
        status: 'inProgress',
        score: 8.5,
        progress: '14',
        privateNote: 'Great pacing',
        tags: ['Weekend', 'Fantasy'],
      },
      {
        rowNumber: 4,
        title: 'Solo Leveling',
        kind: 'manhwa',
        mediaId: null,
        status: 'paused',
        score: 7.5,
        progress: 'Prologue B',
        tags: ['Short series'],
      },
    ]);
    expect(parseCsvProgressValue('S2 E5')).toEqual({
      kind: 'episode',
      seasonNumber: 2,
      episodeNumber: 5,
    });
    expect(parseCsvProgressValue('14')).toEqual({ kind: 'number', value: 14 });
    expect(parseCsvProgressValue('Extra Chapter')).toEqual({
      kind: 'label',
      label: 'Extra Chapter',
    });
  });

  it('inspects headers, auto-detects TR/EN/tracker aliases, and supports custom column mapping', () => {
    const trackerCsv = [
      'Başlık,Title Type,tmdb_id,My Status,Your Rating,My Watched Episodes,Not,Etiketler,ExtraCol',
      'Dark,TV Series,70523,Watching,9,18,Mind-bending,"Hafta sonu;Sci-Fi",ignored',
    ].join('\n');
    const inspection = inspectCsvHeadersAndRows(trackerCsv);
    expect(inspection.headers).toHaveLength(9);
    expect(inspection.totalDataRows).toBe(1);
    expect(inspection.detectedMapping).toEqual({
      title: 'Başlık',
      kind: 'Title Type',
      mediaId: 'tmdb_id',
      status: 'My Status',
      score: 'Your Rating',
      progress: 'My Watched Episodes',
      privateNote: 'Not',
      tags: 'Etiketler',
    });

    const parsedAuto = parseLibraryCsv(trackerCsv);
    expect(parsedAuto.issues).toEqual([]);
    expect(parsedAuto.rows[0]).toEqual({
      rowNumber: 2,
      title: 'Dark',
      kind: 'series',
      mediaId: 'tmdb:70523',
      status: 'inProgress',
      score: 9,
      progress: '18',
      privateNote: 'Mind-bending',
      tags: ['Hafta sonu', 'Sci-Fi'],
    });

    const letterboxdLike = 'Name,Rating,Tags\nArrival,9.0,Sci-Fi';
    const parsedCustom = parseLibraryCsv(letterboxdLike, {
      mapping: { title: 'Name', score: 'Rating', tags: 'Tags' },
      defaultKind: 'movie',
    });
    expect(parsedCustom.issues).toEqual([]);
    expect(parsedCustom.rows[0]).toEqual({
      rowNumber: 2,
      title: 'Arrival',
      kind: 'movie',
      mediaId: null,
      score: 9,
      tags: ['Sci-Fi'],
    });
  });

  it('supports injectable CSV file picker port and safe native fallback', async () => {
    const unavailable = await pickCsvFileContent({ platformOs: 'ios' });
    expect(unavailable).toEqual({ status: 'unavailable', reason: 'nativePickerUnavailable' });

    const picked = await pickCsvFileContent({
      platformOs: 'ios',
      pickCsvFile: async () => ({
        status: 'picked',
        content: 'title,kind\nDune,movie',
        fileName: 'movies.csv',
      }),
    });
    expect(picked).toEqual({
      status: 'picked',
      content: 'title,kind\nDune,movie',
      fileName: 'movies.csv',
    });
  });

  it('previews conflicts and supports skipExisting vs updateExisting plus per-row override in useCsvImport', async () => {
    await jest.isolateModulesAsync(async () => {
      const states: unknown[] = [];
      const refs: Array<{ current: unknown }> = [];
      const effects: Array<{ fn: () => void | (() => void); cleanup?: (() => void) | undefined }> = [];
      const pendingEffects: number[] = [];
      let stateCursor = 0;
      let refCursor = 0;
      let effectCursor = 0;

      jest.doMock('react', () => ({
        createContext: <T,>(defaultValue: T) => ({
          Provider: 'Provider',
          defaultValue,
        }),
        useContext: <T,>(ctx: { defaultValue: T }): T => ctx.defaultValue,
        useState: (initial: unknown): [unknown, (next: unknown) => void] => {
          const index = stateCursor;
          stateCursor += 1;
          if (!(index in states)) {
            states[index] = typeof initial === 'function' ? Reflect.apply(initial, undefined, []) : initial;
          }
          const setState = (next: unknown): void => {
            const prev = states[index];
            states[index] = typeof next === 'function' ? Reflect.apply(next, undefined, [prev]) : next;
          };
          return [states[index], setState];
        },
        useRef: (initial: unknown) => {
          const index = refCursor;
          refCursor += 1;
          if (!(index in refs)) {
            refs[index] = { current: initial };
          }
          return refs[index];
        },
        useEffect: (fn: () => void | (() => void)): void => {
          const index = effectCursor;
          effectCursor += 1;
          if (!(index in effects)) {
            effects[index] = { fn };
            pendingEffects.push(index);
          }
        },
        useCallback: <T extends (...args: never[]) => unknown>(fn: T): T => fn,
        useMemo: <T,>(factory: () => T): T => factory(),
      }));
      jest.doMock('react-native', () => ({
        Platform: { OS: 'ios' },
      }));
      jest.doMock('react-i18next', () => ({
        useTranslation: () => ({ t: (key: string) => key }),
      }));
      jest.doMock('@/features/catalog', () => ({
        useCatalogRepository: () => ({
          getMediaDetails: jest.fn(async () => {
            throw new Error('notFound');
          }),
        }),
      }));
      jest.doMock('@/i18n', () => ({
        useLanguagePreferencesStore: (selector: (s: { contentLanguage: 'en'; discoveryRegion: 'US' }) => unknown) =>
          selector({ contentLanguage: 'en', discoveryRegion: 'US' }),
      }));
      jest.doMock('@/features/auth', () => ({
        useAuthStore: {
          getState: () => ({ activeScopeId: GUEST_SCOPE_ID }),
        },
      }));

      const repo = new SqliteLibraryRepository(new MemorySqliteDriver(), {
        now: () => '2026-04-01T00:00:00.000Z',
      });
      await repo.initialize();
      await repo.createManualMedia({
        scopeId: GUEST_SCOPE_ID,
        input: { kind: 'anime', title: 'Existing Anime' },
      });

      const { setDefaultLibraryRepository } = await import('./use-library');
      setDefaultLibraryRepository(repo);

      const { useCsvImport } = await import('./use-csv-import');
      const renderHook = () => {
        stateCursor = 0;
        refCursor = 0;
        effectCursor = 0;
        return useCsvImport(GUEST_SCOPE_ID);
      };

      let hook = renderHook();
      while (pendingEffects.length > 0) {
        const idx = pendingEffects.shift();
        if (idx !== undefined) {
          const eff = effects[idx];
          if (eff !== undefined) {
            const cleanup = eff.fn();
            eff.cleanup = typeof cleanup === 'function' ? cleanup : undefined;
          }
        }
      }

      hook.updateCsv([
        'title,kind,status,score,progress,privateNote,tags',
        'Existing Anime,anime,completed,90,24,Updated note,"Weekend;Fav"',
        'New Manga,manga,inProgress,8.5,12,Good start,Short series',
      ].join('\n'));
      hook = renderHook();

      await hook.preview();
      hook = renderHook();

      expect(hook.previewRows.map((item) => item.status)).toEqual(['duplicateLibrary', 'unmatched']);

      await hook.confirmImport();
      hook = renderHook();
      expect(hook.result).toEqual({
        added: 1,
        updated: 0,
        skipped: 1,
        failed: 0,
        scopeChanged: false,
      });

      const afterSkipEntries = await repo.listEntries(GUEST_SCOPE_ID);
      const existingBeforeUpdate = afterSkipEntries.find((entry) => entry.snapshotTitle === 'Existing Anime');
      const newManga = afterSkipEntries.find((entry) => entry.snapshotTitle === 'New Manga');
      expect(existingBeforeUpdate?.status).toBe('planned');
      expect(newManga?.status).toBe('inProgress');
      expect(newManga?.score).toBe(85);
      expect(newManga?.privateNote).toBe('Good start');
      expect(newManga?.chapterProgress).toEqual({ mode: 'counter', chapterCount: 12, volumeCount: 0 });
      const newMangaTags = await repo.listEntryTags(GUEST_SCOPE_ID, newManga?.mediaId);
      expect(newMangaTags.map((t) => t.tagName)).toEqual(['Short series']);

      await hook.preview();
      hook = renderHook();
      expect(hook.previewRows.map((item) => item.status)).toEqual(['duplicateLibrary', 'duplicateLibrary']);

      hook.setConflictPolicy('updateExisting');
      hook.setRowResolution(3, 'skip');
      hook = renderHook();
      await hook.confirmImport();
      hook = renderHook();

      expect(hook.result).toEqual({
        added: 0,
        updated: 1,
        skipped: 1,
        failed: 0,
        scopeChanged: false,
      });

      const afterUpdateExisting = await repo.listEntries(GUEST_SCOPE_ID);
      const updatedAnime = afterUpdateExisting.find((entry) => entry.snapshotTitle === 'Existing Anime');
      expect(updatedAnime?.status).toBe('completed');
      expect(updatedAnime?.score).toBe(90);
      expect(updatedAnime?.privateNote).toBe('Updated note');
      expect(updatedAnime?.episodeProgress).toEqual({ seasonNumber: null, episodeNumber: 24 });
      const updatedTags = await repo.listEntryTags(GUEST_SCOPE_ID, updatedAnime?.mediaId);
      expect(updatedTags.map((t) => t.tagName).sort()).toEqual(['Fav', 'Weekend']);
    });
  });
});
