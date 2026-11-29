import { MemorySqliteDriver } from '@/lib/storage';
import { calculateUserStats } from '@/features/stats';
import {
  createAppError,
  type MediaSeason,
  type MediaUnit,
  type UnitProgressRecord,
  type UserMediaEntry,
} from '@/types';
import {
  executeGuestMerge,
  previewGuestMerge,
  type GuestMergeCommitPayload,
  type GuestMergeRemoteAdapter,
} from './guest-merge';
import { flushOutbox, type OutboxPushResult, type OutboxSyncAdapter } from './outbox';
import {
  computeEntryProgressPercent,
  formatEntryProgressText,
  type ProgressSummaryKey,
} from './progress-summary';
import {
  buildManualEpisodeUnitsForEntry,
  computeActionPayloadHash,
  resolveQuickProgressTarget,
} from './rules';
import { buildAddEntryPayload } from './sqlite/event-store';
import { LibraryDomainError, SqliteLibraryRepository } from './sqlite-library-repository';
import {
  GUEST_SCOPE_ID,
  createUserScopeId,
  type OutboxItem,
  type TrackableMediaSnapshot,
} from './types';
import { resolveQuickProgressDescriptor } from './use-track-progress';

function makeClock(startMs = Date.parse('2026-01-01T00:00:00.000Z')): () => string {
  let current = startMs;
  return () => {
    current += 1000;
    return new Date(current).toISOString();
  };
}

function makeMediaSnapshot(
  overrides: Partial<TrackableMediaSnapshot> = {},
): TrackableMediaSnapshot {
  return {
    mediaId: overrides.mediaId ?? 'media-1',
    mediaKind: overrides.mediaKind ?? 'anime',
    trackingFormat: overrides.trackingFormat ?? 'episode',
    title: overrides.title ?? 'Starlight Blade',
    posterUrl: overrides.posterUrl !== undefined ? overrides.posterUrl : null,
    totalUnits: overrides.totalUnits !== undefined ? overrides.totalUnits : 2,
    releaseStatus: overrides.releaseStatus ?? 'completed',
    runtimeMinutes: overrides.runtimeMinutes !== undefined ? overrides.runtimeMinutes : 24,
    isManual: overrides.isManual ?? false,
  };
}

function makeUnit(overrides: Partial<MediaUnit> = {}): MediaUnit {
  return {
    id: overrides.id ?? 'ep-1',
    mediaId: overrides.mediaId ?? 'media-1',
    seasonId: overrides.seasonId !== undefined ? overrides.seasonId : 'season-1',
    unitType: overrides.unitType ?? 'episode',
    providerUnitId: overrides.providerUnitId !== undefined ? overrides.providerUnitId : null,
    numberLabel: overrides.numberLabel ?? '1',
    sortKey: overrides.sortKey ?? 1,
    title: overrides.title !== undefined ? overrides.title : 'Episode 1',
    overview: overrides.overview !== undefined ? overrides.overview : null,
    runtimeMinutes: overrides.runtimeMinutes !== undefined ? overrides.runtimeMinutes : 24,
    runtimeIsEstimate: overrides.runtimeIsEstimate ?? false,
    isSpecial: overrides.isSpecial ?? false,
    isReleased: overrides.isReleased ?? true,
    releaseDate: overrides.releaseDate !== undefined ? overrides.releaseDate : '2025-01-01',
  };
}

describe('Tracking domain, SQLite repository, outbox, conflict resolution, and guest merge', () => {
  it('pages scoped offline search candidates and pushes media kind filtering into SQLite', async () => {
    const repo = new SqliteLibraryRepository(new MemorySqliteDriver(), { now: makeClock() });
    await repo.initialize();
    await repo.addOrGetEntry({
      scopeId: GUEST_SCOPE_ID,
      media: makeMediaSnapshot({ mediaId: 'tr-title', title: 'İstanbul Işığı' }),
      units: [],
    });
    await repo.addOrGetEntry({
      scopeId: 'user:offline-search-test',
      media: makeMediaSnapshot({ mediaId: 'other-scope-title', title: 'İstanbul Other' }),
      units: [],
    });

    const page = await repo.listOfflineSearchCandidates(GUEST_SCOPE_ID, 'anime', 1, 0);
    expect(page).toHaveLength(1);
    expect(page[0]).toMatchObject({ mediaId: 'tr-title', snapshotTitle: 'İstanbul Işığı' });
    expect(page[0]).not.toHaveProperty('chapterProgress');
  });

  it('enforces unique (scopeId, mediaId), planned -> inProgress transition, and paused/dropped resume guard', async () => {
    const driver = new MemorySqliteDriver();
    const repo = new SqliteLibraryRepository(driver, { now: makeClock() });
    await repo.initialize();

    const anime = makeMediaSnapshot({ mediaId: 'anime-1', totalUnits: 2 });
    const units = [
      makeUnit({ id: 'ep-1', mediaId: 'anime-1', sortKey: 1, runtimeMinutes: 24 }),
      makeUnit({ id: 'ep-2', mediaId: 'anime-1', sortKey: 2, runtimeMinutes: 25 }),
    ];

    const firstAdd = await repo.addOrGetEntry({ scopeId: GUEST_SCOPE_ID, media: anime, units });
    expect(firstAdd.created).toBe(true);
    expect(firstAdd.entry.status).toBe('planned');

    const secondAdd = await repo.addOrGetEntry({ scopeId: GUEST_SCOPE_ID, media: anime, units });
    expect(secondAdd.created).toBe(false);
    expect(secondAdd.entry.id).toBe(firstAdd.entry.id);

    const inc1 = await repo.incrementProgress({
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'anime-1',
      units,
    });
    expect(inc1.outcome).toBe('applied');
    if (inc1.outcome === 'applied') {
      expect(inc1.entry.status).toBe('inProgress');
      expect(inc1.unitProgress?.unitId).toBe('ep-1');
      expect(inc1.suggestCompletion).toBe(false);
    }

    await repo.updateStatus({ scopeId: GUEST_SCOPE_ID, mediaId: 'anime-1', status: 'paused' });
    const blockedPaused = await repo.incrementProgress({
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'anime-1',
      units,
    });
    expect(blockedPaused.outcome).toBe('requiresResumeConfirmation');
    if (blockedPaused.outcome === 'requiresResumeConfirmation') {
      expect(blockedPaused.currentStatus).toBe('paused');
    }

    await repo.updateStatus({ scopeId: GUEST_SCOPE_ID, mediaId: 'anime-1', status: 'dropped' });
    const blockedDropped = await repo.incrementProgress({
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'anime-1',
      units,
    });
    expect(blockedDropped.outcome).toBe('requiresResumeConfirmation');

    const resumed = await repo.incrementProgress({
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'anime-1',
      units,
      confirmResume: true,
    });
    expect(resumed.outcome).toBe('applied');
    if (resumed.outcome === 'applied') {
      expect(resumed.entry.status).toBe('inProgress');
      expect(resumed.unitProgress?.unitId).toBe('ep-2');
      expect(resumed.suggestCompletion).toBe(true);
    }

    const history = await repo.listUnitProgress(GUEST_SCOPE_ID, 'anime-1');
    expect(history).toHaveLength(2);
  });

  it('skips special and upcoming episodes on +1, allows explicit special completion, and never auto-completes ongoing/unknown total', async () => {
    const driver = new MemorySqliteDriver();
    const repo = new SqliteLibraryRepository(driver, { now: makeClock() });
    await repo.initialize();

    const ongoingSeries = makeMediaSnapshot({
      mediaId: 'series-ongoing',
      mediaKind: 'series',
      trackingFormat: 'episode',
      totalUnits: null,
      releaseStatus: 'ongoing',
    });
    const units = [
      makeUnit({
        id: 'sp-0',
        mediaId: 'series-ongoing',
        sortKey: 0.5,
        isSpecial: true,
        isReleased: true,
        runtimeMinutes: 15,
      }),
      makeUnit({
        id: 'ep-1',
        mediaId: 'series-ongoing',
        sortKey: 1,
        isSpecial: false,
        isReleased: true,
        runtimeMinutes: 45,
      }),
      makeUnit({
        id: 'ep-2-upcoming',
        mediaId: 'series-ongoing',
        sortKey: 2,
        isSpecial: false,
        isReleased: false,
        runtimeMinutes: 45,
      }),
    ];

    await repo.addOrGetEntry({ scopeId: GUEST_SCOPE_ID, media: ongoingSeries, units });

    const firstInc = await repo.incrementProgress({
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'series-ongoing',
      units,
    });
    expect(firstInc.outcome).toBe('applied');
    if (firstInc.outcome === 'applied') {
      expect(firstInc.unitProgress?.unitId).toBe('ep-1');
      expect(firstInc.entry.status).toBe('inProgress');
      expect(firstInc.suggestCompletion).toBe(false);
    }

    const secondInc = await repo.incrementProgress({
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'series-ongoing',
      units,
    });
    expect(secondInc.outcome).toBe('noEligibleUnit');

    const specialUnit = units[0];
    expect(specialUnit).toBeDefined();
    if (specialUnit !== undefined) {
      const explicitSpecial = await repo.completeUnit({
        scopeId: GUEST_SCOPE_ID,
        mediaId: 'series-ongoing',
        unit: specialUnit,
        allUnits: units,
      });
      expect(explicitSpecial.outcome).toBe('applied');
      if (explicitSpecial.outcome === 'applied') {
        expect(explicitSpecial.unitProgress.unitId).toBe('sp-0');
        expect(explicitSpecial.suggestCompletion).toBe(false);
      }
    }

    await repo.updateStatus({
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'series-ongoing',
      status: 'completed',
    });
    const progressAfterComplete = await repo.listUnitProgress(GUEST_SCOPE_ID, 'series-ongoing');
    expect(progressAfterComplete).toHaveLength(2);
  });

  it('handles movie binary completion per run and rewatch preserving prior run progress', async () => {
    const driver = new MemorySqliteDriver();
    const repo = new SqliteLibraryRepository(driver, { now: makeClock() });
    await repo.initialize();

    const movie = makeMediaSnapshot({
      mediaId: 'movie-1',
      mediaKind: 'movie',
      trackingFormat: 'movie',
      totalUnits: 1,
      runtimeMinutes: 100,
    });
    await repo.addOrGetEntry({ scopeId: GUEST_SCOPE_ID, media: movie });

    const firstComplete = await repo.completeMovie({
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'movie-1',
      actionId: 'movie-complete-1',
    });
    expect(firstComplete.outcome).toBe('applied');
    if (firstComplete.outcome === 'applied') {
      expect(firstComplete.entry.status).toBe('completed');
      expect(firstComplete.alreadyCompletedInRun).toBe(false);
    }

    const duplicateInSameRun = await repo.completeMovie({
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'movie-1',
      actionId: 'movie-complete-2',
    });
    expect(duplicateInSameRun.outcome).toBe('applied');
    if (duplicateInSameRun.outcome === 'applied') {
      expect(duplicateInSameRun.alreadyCompletedInRun).toBe(true);
    }

    const rewatch = await repo.startRewatch({ scopeId: GUEST_SCOPE_ID, mediaId: 'movie-1' });
    expect(rewatch.outcome).toBe('applied');
    if (rewatch.outcome === 'applied') {
      expect(rewatch.entry.runCount).toBe(2);
      expect(rewatch.entry.activeRunId).toBe('run-2');
      expect(rewatch.entry.status).toBe('inProgress');
    }

    const secondRunComplete = await repo.completeMovie({
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'movie-1',
      actionId: 'movie-complete-run-2',
    });
    expect(secondRunComplete.outcome).toBe('applied');
    if (secondRunComplete.outcome === 'applied') {
      expect(secondRunComplete.alreadyCompletedInRun).toBe(false);
    }

    const entries = await repo.listEntries(GUEST_SCOPE_ID);
    const units = await repo.listUnitProgress(GUEST_SCOPE_ID);
    const stats = calculateUserStats(entries, units);
    expect(stats.completedMovies).toBe(2);
    expect(stats.totalWatchMinutes).toBe(200);
  });

  it('supports manga/manhwa fractional chapter units, counter mode, label mode, and guards counter-to-units conversion', async () => {
    const driver = new MemorySqliteDriver();
    const repo = new SqliteLibraryRepository(driver, { now: makeClock() });
    await repo.initialize();

    const mangaUnitsSnapshot = makeMediaSnapshot({
      mediaId: 'manga-fractional',
      mediaKind: 'manga',
      trackingFormat: 'chapter',
      totalUnits: 3,
      releaseStatus: 'completed',
      runtimeMinutes: null,
    });
    const chapterUnits = [
      makeUnit({
        id: 'ch-12',
        mediaId: 'manga-fractional',
        unitType: 'chapter',
        numberLabel: '12',
        sortKey: 12,
        runtimeMinutes: null,
      }),
      makeUnit({
        id: 'ch-12.5',
        mediaId: 'manga-fractional',
        unitType: 'chapter',
        numberLabel: '12.5',
        sortKey: 12.5,
        runtimeMinutes: null,
      }),
      makeUnit({
        id: 'ch-13',
        mediaId: 'manga-fractional',
        unitType: 'chapter',
        numberLabel: '13',
        sortKey: 13,
        runtimeMinutes: null,
      }),
    ];

    await repo.addOrGetEntry({
      scopeId: GUEST_SCOPE_ID,
      media: mangaUnitsSnapshot,
      units: chapterUnits,
    });
    const c1 = await repo.incrementProgress({
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'manga-fractional',
      units: chapterUnits,
    });
    const c2 = await repo.incrementProgress({
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'manga-fractional',
      units: chapterUnits,
    });
    expect(c1.outcome === 'applied' && c1.unitProgress?.unitId).toBe('ch-12');
    expect(c2.outcome === 'applied' && c2.unitProgress?.unitId).toBe('ch-12.5');

    const manualCounter = await repo.createManualMedia({
      scopeId: GUEST_SCOPE_ID,
      input: { kind: 'manhwa', title: 'Crimson Tower' },
    });
    expect(manualCounter.entry.chapterProgress.mode).toBe('counter');

    const counterInc = await repo.incrementProgress({
      scopeId: GUEST_SCOPE_ID,
      mediaId: manualCounter.entry.mediaId,
    });
    expect(counterInc.outcome).toBe('applied');
    if (counterInc.outcome === 'applied') {
      expect(counterInc.entry.chapterProgress).toEqual({
        mode: 'counter',
        chapterCount: 1,
        volumeCount: 0,
      });
    }

    await expect(
      repo.convertChapterModeToUnits({
        scopeId: GUEST_SCOPE_ID,
        mediaId: manualCounter.entry.mediaId,
        completedUnitIds: ['ch-1'],
        explicitUserConfirmation: false,
      }),
    ).rejects.toThrow(LibraryDomainError);

    const converted = await repo.convertChapterModeToUnits({
      scopeId: GUEST_SCOPE_ID,
      mediaId: manualCounter.entry.mediaId,
      completedUnitIds: ['ch-1'],
      explicitUserConfirmation: true,
    });
    expect(converted.outcome).toBe('applied');
    if (converted.outcome === 'applied') {
      expect(converted.entry.chapterProgress.mode).toBe('units');
    }

    const manualLabel = await repo.createManualMedia({
      scopeId: GUEST_SCOPE_ID,
      input: {
        kind: 'manhwa',
        title: 'Nebula Chronicle',
        lastChapterLabel: 'Prologue B',
      },
    });
    expect(manualLabel.entry.chapterProgress.mode).toBe('label');

    const labelInc = await repo.incrementProgress({
      scopeId: GUEST_SCOPE_ID,
      mediaId: manualLabel.entry.mediaId,
    });
    expect(labelInc.outcome).toBe('openEditor');
  });

  it('validates half-step scores 0..10 and supports targeted undo with superseding conflict detection', async () => {
    const driver = new MemorySqliteDriver();
    const repo = new SqliteLibraryRepository(driver, { now: makeClock() });
    await repo.initialize();

    const anime = makeMediaSnapshot({ mediaId: 'anime-undo' });
    const units = [
      makeUnit({ id: 'ep-1', mediaId: 'anime-undo', sortKey: 1, runtimeMinutes: 24 }),
      makeUnit({ id: 'ep-2', mediaId: 'anime-undo', sortKey: 2, runtimeMinutes: 25 }),
    ];
    await repo.addOrGetEntry({ scopeId: GUEST_SCOPE_ID, media: anime, units });

    await expect(
      repo.setScore({ scopeId: GUEST_SCOPE_ID, mediaId: 'anime-undo', uiScore: 8.3 }),
    ).rejects.toThrow(LibraryDomainError);

    const score0 = await repo.setScore({
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'anime-undo',
      uiScore: 0,
      actionId: 'score-1',
    });
    expect(score0.outcome === 'applied' && score0.entry.score).toBe(0);

    const score85 = await repo.setScore({
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'anime-undo',
      uiScore: 8.5,
      actionId: 'score-2',
    });
    expect(score85.outcome === 'applied' && score85.entry.score).toBe(85);

    const supersededUndo = await repo.undoAction({
      scopeId: GUEST_SCOPE_ID,
      actionId: 'score-1',
    });
    expect(supersededUndo.outcome).toBe('conflict');
    if (supersededUndo.outcome === 'conflict') {
      expect(supersededUndo.supersedingActionId).toBe('score-2');
    }

    const validScoreUndo = await repo.undoAction({
      scopeId: GUEST_SCOPE_ID,
      actionId: 'score-2',
    });
    expect(validScoreUndo.outcome).toBe('undone');
    if (validScoreUndo.outcome === 'undone') {
      expect(validScoreUndo.entry.score).toBe(0);
    }

    const ep1Res = await repo.incrementProgress({
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'anime-undo',
      units,
      actionId: 'watch-ep-1',
    });
    const ep2Res = await repo.incrementProgress({
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'anime-undo',
      units,
      actionId: 'watch-ep-2',
    });
    expect(ep1Res.outcome).toBe('applied');
    expect(ep2Res.outcome).toBe('applied');

    const undoEp1 = await repo.undoAction({
      scopeId: GUEST_SCOPE_ID,
      actionId: 'watch-ep-1',
    });
    expect(undoEp1.outcome).toBe('undone');

    const progressAfterUndo = await repo.listUnitProgress(GUEST_SCOPE_ID, 'anime-undo');
    const ep1State = progressAfterUndo.find((u) => u.unitId === 'ep-1');
    const ep2State = progressAfterUndo.find((u) => u.unitId === 'ep-2');
    expect(ep1State?.undoneAt).not.toBeNull();
    expect(ep2State?.undoneAt).toBeNull();
  });

  it('survives simulated cold reopen with guest offline movie, series, and fractional manhwa intact', async () => {
    const driver = new MemorySqliteDriver();
    const repo = new SqliteLibraryRepository(driver, { now: makeClock() });
    await repo.initialize();

    const movie = await repo.createManualMedia({
      scopeId: GUEST_SCOPE_ID,
      input: { kind: 'movie', title: 'Midnight Express', runtimeMinutes: 112 },
    });
    await repo.completeMovie({ scopeId: GUEST_SCOPE_ID, mediaId: movie.entry.mediaId });

    const manhwa = makeMediaSnapshot({
      mediaId: 'manhwa-1',
      mediaKind: 'manhwa',
      trackingFormat: 'chapter',
      totalUnits: null,
      releaseStatus: 'ongoing',
      runtimeMinutes: null,
    });
    const chapters = [
      makeUnit({ id: 'ch-1', mediaId: 'manhwa-1', unitType: 'chapter', sortKey: 1, runtimeMinutes: null }),
      makeUnit({ id: 'ch-1.5', mediaId: 'manhwa-1', unitType: 'chapter', sortKey: 1.5, runtimeMinutes: null }),
    ];
    await repo.addOrGetEntry({ scopeId: GUEST_SCOPE_ID, media: manhwa, units: chapters });
    await repo.incrementProgress({ scopeId: GUEST_SCOPE_ID, mediaId: 'manhwa-1', units: chapters });
    await repo.incrementProgress({ scopeId: GUEST_SCOPE_ID, mediaId: 'manhwa-1', units: chapters });

    const snapshot = driver.serializeSnapshot();
    await driver.close();

    const reopenedDriver = MemorySqliteDriver.fromSnapshot(snapshot);
    const reopenedRepo = new SqliteLibraryRepository(reopenedDriver, { now: makeClock() });
    await reopenedRepo.initialize();

    const entries = await reopenedRepo.listEntries(GUEST_SCOPE_ID);
    const unitProgress = await reopenedRepo.listUnitProgress(GUEST_SCOPE_ID);
    const outbox = await reopenedRepo.listOutbox(GUEST_SCOPE_ID);
    const stats = calculateUserStats(entries, unitProgress);

    expect(outbox).toHaveLength(0);
    expect(stats.completedMovies).toBe(1);
    expect(stats.totalWatchMinutes).toBe(112);
    expect(stats.chaptersRead).toBe(2);
    expect(stats.countsByKind.movie).toBe(1);
    expect(stats.countsByKind.manhwa).toBe(1);
  });

  it('enforces idempotency on actionId + payloadHash, isolates accounts, and flushes outbox with lost-response retries', async () => {
    const driver = new MemorySqliteDriver();
    const repo = new SqliteLibraryRepository(driver, { now: makeClock() });
    await repo.initialize();

    const scopeA = createUserScopeId('user-a');
    const scopeB = createUserScopeId('user-b');

    const movie = makeMediaSnapshot({
      mediaId: 'movie-sync',
      mediaKind: 'movie',
      trackingFormat: 'movie',
      runtimeMinutes: 95,
    });
    await repo.addOrGetEntry({ scopeId: scopeA, media: movie, actionId: 'add-a-1' });
    await repo.completeMovie({ scopeId: scopeA, mediaId: 'movie-sync', actionId: 'complete-a-1' });

    const replaySame = await repo.completeMovie({
      scopeId: scopeA,
      mediaId: 'movie-sync',
      actionId: 'complete-a-1',
    });
    expect(replaySame.outcome).toBe('applied');

    await expect(
      repo.completeMovie({
        scopeId: scopeA,
        mediaId: 'movie-sync',
        runtimeMinutes: 120,
        actionId: 'complete-a-1',
      }),
    ).rejects.toThrow(LibraryDomainError);

    expect(await repo.listEntries(scopeB)).toHaveLength(0);
    expect(await repo.listOutbox(scopeB)).toHaveLength(0);
    expect(await repo.listOutbox(scopeA, 'pending')).toHaveLength(2);

    const serverAccepted = new Map<string, { readonly hash: string; readonly revision: number }>();
    let dropFirstResponse = true;
    let revisionCounter = 0;

    const adapter: OutboxSyncAdapter = {
      async pushAction(item: OutboxItem): Promise<OutboxPushResult> {
        const existing = serverAccepted.get(item.actionId);
        if (existing !== undefined) {
          if (existing.hash !== item.payloadHash) {
            return {
              status: 'payloadMismatch',
              error: createAppError({
                kind: 'conflict',
                messageKey: 'errors.payloadMismatch',
                field: 'actionId',
                serverRevision: existing.revision,
                retryable: false,
              }),
            };
          }
          return {
            status: 'accepted',
            serverRevision: existing.revision,
            alreadyApplied: true,
          };
        }

        revisionCounter += 1;
        serverAccepted.set(item.actionId, { hash: item.payloadHash, revision: revisionCounter });

        if (dropFirstResponse && item.actionId === 'complete-a-1') {
          dropFirstResponse = false;
          return {
            status: 'retryableError',
            error: createAppError({
              kind: 'network',
              messageKey: 'errors.lostResponse',
              retryable: true,
            }),
          };
        }

        return {
          status: 'accepted',
          serverRevision: revisionCounter,
          alreadyApplied: false,
        };
      },
    };

    const flushB = await flushOutbox(repo, scopeB, adapter);
    expect(flushB.processedCount).toBe(0);
    expect(await repo.listOutbox(scopeA, 'pending')).toHaveLength(2);

    const flushA1 = await flushOutbox(repo, scopeA, adapter);
    expect(flushA1.stoppedReason).toBe('networkError');
    expect(flushA1.acceptedCount).toBe(1);
    expect(await repo.listOutbox(scopeA, 'pending')).toHaveLength(1);

    const flushA2 = await flushOutbox(repo, scopeA, adapter);
    expect(flushA2.stoppedReason).toBe('completed');
    expect(flushA2.idempotentReplayCount).toBe(1);
    expect(await repo.listOutbox(scopeA, 'pending')).toHaveLength(0);

    const finalEntry = await repo.getEntry(scopeA, 'movie-sync');
    expect(finalEntry?.syncState).toBe('synced');
    expect(revisionCounter).toBe(2);
  });

  it('auto-merges independent two-device unit completions and resolves score conflicts cleanly', async () => {
    const driver = new MemorySqliteDriver();
    const repo = new SqliteLibraryRepository(driver, { now: makeClock() });
    await repo.initialize();

    const scopeA = createUserScopeId('device-a');
    const anime = makeMediaSnapshot({ mediaId: 'anime-conflict', totalUnits: 12 });
    const ep1 = makeUnit({ id: 'ep-1', mediaId: 'anime-conflict', sortKey: 1, runtimeMinutes: 24 });
    const ep2 = makeUnit({ id: 'ep-2', mediaId: 'anime-conflict', sortKey: 2, runtimeMinutes: 24 });

    await repo.addOrGetEntry({ scopeId: scopeA, media: anime, units: [ep1, ep2] });
    await repo.completeUnit({ scopeId: scopeA, mediaId: 'anime-conflict', unit: ep1 });
    await repo.setScore({
      scopeId: scopeA,
      mediaId: 'anime-conflict',
      uiScore: 8,
      actionId: 'local-score-8',
    });

    const localEntry = await repo.getEntry(scopeA, 'anime-conflict');
    expect(localEntry).not.toBeNull();
    if (localEntry === null) {
      return;
    }

    const serverEntry: UserMediaEntry = {
      ...localEntry,
      score: 95,
      revision: 5,
      syncState: 'synced',
    };
    const serverEp2: UnitProgressRecord = {
      id: 'srv-up-2',
      scopeId: scopeA,
      mediaId: 'anime-conflict',
      unitId: 'ep-2',
      runId: 'run-1',
      unitType: 'episode',
      runtimeMinutes: 24,
      runtimeIsEstimate: false,
      completedAt: '2026-01-01T00:10:00.000Z',
      undoneAt: null,
      actionId: 'device-b-ep-2',
    };

    const conflictAdapter: OutboxSyncAdapter = {
      async pushAction(item: OutboxItem): Promise<OutboxPushResult> {
        if (item.actionId === 'local-score-8') {
          return {
            status: 'conflict',
            serverRevision: 5,
            serverEntry,
            serverUnits: [serverEp2],
          };
        }
        return { status: 'accepted', serverRevision: 4, alreadyApplied: false };
      },
    };

    const flushResult = await flushOutbox(repo, scopeA, conflictAdapter);
    expect(flushResult.conflictCount).toBe(1);

    const conflictedEntry = await repo.getEntry(scopeA, 'anime-conflict');
    expect(conflictedEntry?.syncState).toBe('conflict');

    const conflictRecord = await repo.getEntryConflict(scopeA, 'anime-conflict');
    expect(conflictRecord).not.toBeNull();
    expect(conflictRecord?.conflicts.some((c) => c.field === 'score')).toBe(true);

    const resolvedKeepServer = await repo.resolveEntryConflict(
      scopeA,
      'anime-conflict',
      'keepServer',
    );
    expect(resolvedKeepServer.score).toBe(95);
    expect(resolvedKeepServer.syncState).toBe('synced');

    const mergedUnits = await repo.listUnitProgress(scopeA, 'anime-conflict');
    expect(mergedUnits.map((u) => u.unitId).sort()).toEqual(['ep-1', 'ep-2']);
  });

  it('previews guest merge without auto-merging manual entries, preserves guest on failure/skip, and commits idempotently by batchId', async () => {
    const driver = new MemorySqliteDriver();
    const repo = new SqliteLibraryRepository(driver, { now: makeClock() });
    await repo.initialize();

    const accountScope = createUserScopeId('account-1');

    await repo.addOrGetEntry({
      scopeId: GUEST_SCOPE_ID,
      media: makeMediaSnapshot({ mediaId: 'shared-anime', title: 'Shared Anime' }),
    });
    await repo.completeUnit({
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'shared-anime',
      unit: makeUnit({ id: 'ep-1', mediaId: 'shared-anime', sortKey: 1, runtimeMinutes: 24 }),
    });
    await repo.setScore({ scopeId: GUEST_SCOPE_ID, mediaId: 'shared-anime', uiScore: 9 });

    await repo.addOrGetEntry({
      scopeId: GUEST_SCOPE_ID,
      media: makeMediaSnapshot({ mediaId: 'conflict-anime', title: 'Conflict Anime' }),
    });
    await repo.setScore({ scopeId: GUEST_SCOPE_ID, mediaId: 'conflict-anime', uiScore: 7 });

    await repo.addOrGetEntry({
      scopeId: GUEST_SCOPE_ID,
      media: makeMediaSnapshot({ mediaId: 'guest-only', title: 'Guest Only' }),
    });

    const guestManual = await repo.createManualMedia({
      scopeId: GUEST_SCOPE_ID,
      input: { kind: 'manhwa', title: 'Same Name Manhwa' },
    });

    await repo.addOrGetEntry({
      scopeId: accountScope,
      media: makeMediaSnapshot({ mediaId: 'shared-anime', title: 'Shared Anime' }),
    });
    await repo.completeUnit({
      scopeId: accountScope,
      mediaId: 'shared-anime',
      unit: makeUnit({ id: 'ep-2', mediaId: 'shared-anime', sortKey: 2, runtimeMinutes: 24 }),
    });
    await repo.addOrGetEntry({
      scopeId: accountScope,
      media: makeMediaSnapshot({ mediaId: 'conflict-anime', title: 'Conflict Anime' }),
    });
    await repo.setScore({ scopeId: accountScope, mediaId: 'conflict-anime', uiScore: 9.5 });
    await repo.createManualMedia({
      scopeId: accountScope,
      input: { kind: 'manhwa', title: 'Same Name Manhwa' },
    });

    const preview = previewGuestMerge(
      await repo.getScopeSnapshot(GUEST_SCOPE_ID),
      await repo.getScopeSnapshot(accountScope),
    );
    expect(preview.newEntries.map((e) => e.mediaId)).toEqual(['guest-only']);
    expect(preview.autoMergeableMatches.map((m) => m.mediaId)).toEqual(['shared-anime']);
    expect(preview.conflicts.map((c) => c.mediaId)).toEqual(['conflict-anime']);
    expect(preview.manualEntries.map((m) => m.mediaId)).toEqual([guestManual.entry.mediaId]);

    const failingAdapter: GuestMergeRemoteAdapter = {
      async commitBatch() {
        return {
          status: 'failed',
          error: createAppError({
            kind: 'network',
            messageKey: 'errors.offline',
            retryable: true,
          }),
        };
      },
    };

    const skippedResult = await executeGuestMerge(
      repo,
      accountScope,
      'batch-1',
      { conflictChoices: { 'conflict-anime': 'keepGuest' }, includeManualMediaIds: [] },
      failingAdapter,
      { skip: true },
    );
    expect(skippedResult.status).toBe('skipped');
    expect((await repo.listEntries(GUEST_SCOPE_ID)).length).toBe(4);

    const failedResult = await executeGuestMerge(
      repo,
      accountScope,
      'batch-1',
      { conflictChoices: { 'conflict-anime': 'keepGuest' }, includeManualMediaIds: [] },
      failingAdapter,
    );
    expect(failedResult.status).toBe('failed');
    expect((await repo.listEntries(GUEST_SCOPE_ID)).length).toBe(4);

    const committedBatches = new Map<string, GuestMergeCommitPayload>();
    const okAdapter: GuestMergeRemoteAdapter = {
      async commitBatch(payload: GuestMergeCommitPayload) {
        const already = committedBatches.has(payload.batchId);
        if (!already) {
          committedBatches.set(payload.batchId, payload);
        }
        return {
          status: 'committed',
          batchId: payload.batchId,
          alreadyApplied: already,
          committedEntries: payload.entries,
          committedUnits: payload.unitProgress,
          committedManualMedia: payload.manualMedia,
        };
      },
    };

    const committedResult = await executeGuestMerge(
      repo,
      accountScope,
      'batch-1',
      {
        conflictChoices: { 'conflict-anime': 'keepGuest' },
        includeManualMediaIds: [guestManual.entry.mediaId],
      },
      okAdapter,
    );
    expect(committedResult.status).toBe('committed');
    expect(await repo.listEntries(GUEST_SCOPE_ID)).toHaveLength(0);

    const mergedShared = await repo.getEntry(accountScope, 'shared-anime');
    expect(mergedShared?.score).toBe(90);
    const mergedSharedUnits = await repo.listUnitProgress(accountScope, 'shared-anime');
    expect(mergedSharedUnits.map((u) => u.unitId).sort()).toEqual(['ep-1', 'ep-2']);

    const resolvedConflict = await repo.getEntry(accountScope, 'conflict-anime');
    expect(resolvedConflict?.score).toBe(70);

    const exported = await repo.exportScopeData(accountScope);
    expect(exported.entries.length).toBeGreaterThanOrEqual(4);

    await repo.purgeScopeData(accountScope);
    expect(await repo.listEntries(accountScope)).toHaveLength(0);
    expect(await repo.listUnitProgress(accountScope)).toHaveLength(0);
    expect(await repo.listOutbox(accountScope)).toHaveLength(0);
  });

  it('handles outbox abort on account switch, payload mismatch failure, keepLocal conflict requeue, and idempotent batchId retry after lost merge response', async () => {
    const driver = new MemorySqliteDriver();
    const repo = new SqliteLibraryRepository(driver, { now: makeClock() });
    await repo.initialize();

    const scopeA = createUserScopeId('acct-abort');
    const movie = makeMediaSnapshot({
      mediaId: 'm-abort',
      mediaKind: 'movie',
      trackingFormat: 'movie',
      runtimeMinutes: 100,
    });
    await repo.addOrGetEntry({ scopeId: scopeA, media: movie, actionId: 'a-1' });
    await repo.setScore({ scopeId: scopeA, mediaId: 'm-abort', uiScore: 7, actionId: 'a-2' });

    const abortController = new AbortController();
    const abortingAdapter: OutboxSyncAdapter = {
      async pushAction(item: OutboxItem): Promise<OutboxPushResult> {
        if (item.actionId === 'a-1') {
          abortController.abort();
          return { status: 'accepted', serverRevision: 1, alreadyApplied: false };
        }
        return { status: 'accepted', serverRevision: 2, alreadyApplied: false };
      },
    };

    const abortedFlush = await flushOutbox(repo, scopeA, abortingAdapter, {
      signal: abortController.signal,
    });
    expect(abortedFlush.stoppedReason).toBe('aborted');
    expect((await repo.listOutbox(scopeA, 'pending')).length).toBe(2);

    const mismatchAdapter: OutboxSyncAdapter = {
      async pushAction(item: OutboxItem): Promise<OutboxPushResult> {
        if (item.actionId === 'a-1') {
          return {
            status: 'payloadMismatch',
            error: createAppError({
              kind: 'conflict',
              messageKey: 'errors.payloadMismatch',
              field: 'actionId',
              serverRevision: 1,
              retryable: false,
            }),
          };
        }
        const local = await repo.getEntry(scopeA, 'm-abort');
        if (local === null) {
          throw new Error('Expected entry');
        }
        return {
          status: 'conflict',
          serverRevision: 4,
          serverEntry: { ...local, score: 90, revision: 4, syncState: 'synced' },
          serverUnits: [],
        };
      },
    };

    const secondFlush = await flushOutbox(repo, scopeA, mismatchAdapter);
    expect(secondFlush.failedCount).toBe(1);
    expect(secondFlush.conflictCount).toBe(1);
    expect((await repo.listOutbox(scopeA, 'failed')).length).toBe(1);

    const keepLocalEntry = await repo.resolveEntryConflict(scopeA, 'm-abort', 'keepLocal');
    expect(keepLocalEntry.score).toBe(70);
    expect(keepLocalEntry.syncState).toBe('pending');
    const pendingAfterKeepLocal = await repo.listOutbox(scopeA, 'pending');
    const resolveItem = pendingAfterKeepLocal.find(
      (item) => item.eventType === 'resolve_conflict' && item.expectedRevision === 4,
    );
    expect(resolveItem).toBeDefined();
    if (resolveItem !== undefined) {
      const parsedPayload: unknown = JSON.parse(resolveItem.payloadJson);
      expect(parsedPayload).toMatchObject({
        resolution: 'keepLocal',
        status: keepLocalEntry.status,
        score: 70,
        privateNote: null,
        isFavorite: false,
        showInShowcase: false,
        chapterProgress: keepLocalEntry.chapterProgress,
        activeRunId: keepLocalEntry.activeRunId,
        runCount: keepLocalEntry.runCount,
      });
    }

    await repo.addOrGetEntry({
      scopeId: GUEST_SCOPE_ID,
      media: makeMediaSnapshot({ mediaId: 'lost-merge-item', title: 'Lost Merge Item' }),
    });

    const serverBatches = new Map<string, GuestMergeCommitPayload>();
    let failFirstCommitResponse = true;
    const lostResponseMergeAdapter: GuestMergeRemoteAdapter = {
      async commitBatch(payload: GuestMergeCommitPayload) {
        const alreadyApplied = serverBatches.has(payload.batchId);
        if (!alreadyApplied) {
          serverBatches.set(payload.batchId, payload);
        }
        if (failFirstCommitResponse) {
          failFirstCommitResponse = false;
          throw new Error('Connection dropped after commit');
        }
        return {
          status: 'committed',
          batchId: payload.batchId,
          alreadyApplied,
          committedEntries: payload.entries,
          committedUnits: payload.unitProgress,
          committedManualMedia: payload.manualMedia,
        };
      },
    };

    const firstMergeTry = await executeGuestMerge(
      repo,
      scopeA,
      'batch-lost-1',
      { conflictChoices: {}, includeManualMediaIds: [] },
      lostResponseMergeAdapter,
    );
    expect(firstMergeTry.status).toBe('failed');
    expect((await repo.listEntries(GUEST_SCOPE_ID)).length).toBe(1);

    const retryMerge = await executeGuestMerge(
      repo,
      scopeA,
      'batch-lost-1',
      { conflictChoices: {}, includeManualMediaIds: [] },
      lostResponseMergeAdapter,
    );
    expect(retryMerge.status).toBe('committed');
    if (retryMerge.status === 'committed') {
      expect(retryMerge.alreadyApplied).toBe(true);
    }
    expect(await repo.listEntries(GUEST_SCOPE_ID)).toHaveLength(0);
    expect(await repo.getEntry(scopeA, 'lost-merge-item')).not.toBeNull();
  });

  it('produces deterministic action payload hashes regardless of key ordering', () => {
    const hashA = computeActionPayloadHash('set_score', { nextScore: 80, previousScore: null });
    const hashB = computeActionPayloadHash('set_score', { previousScore: null, nextScore: 80 });
    expect(hashA).toBe(hashB);
  });

  it('tracks lastProgressAt only on progress mutations, supports split queries, filtering, and sorting', async () => {
    const driver = new MemorySqliteDriver();
    const repo = new SqliteLibraryRepository(driver, { now: makeClock() });
    await repo.initialize();

    const scopeId = createUserScopeId('split-user');
    await repo.addOrGetEntry({
      scopeId,
      media: makeMediaSnapshot({ mediaId: 's-1', title: 'Beta Show', mediaKind: 'series' }),
      actionId: 'add-s1',
    });
    const addedS1 = await repo.getEntry(scopeId, 's-1');
    expect(addedS1?.lastProgressAt).toBeNull();

    await repo.completeUnit({
      scopeId,
      mediaId: 's-1',
      unit: makeUnit({ id: 's1-ep1', mediaId: 's-1', sortKey: 1 }),
      actionId: 'prog-s1',
    });
    const progressedS1 = await repo.getEntry(scopeId, 's-1');
    const initialProgressAt = progressedS1?.lastProgressAt;
    expect(initialProgressAt).not.toBeNull();

    await repo.setScore({ scopeId, mediaId: 's-1', uiScore: 9, actionId: 'score-s1' });
    await repo.setPrivateNote({ scopeId, mediaId: 's-1', privateNote: 'Note', actionId: 'note-s1' });
    await repo.setFavorite({ scopeId, mediaId: 's-1', isFavorite: true, actionId: 'fav-s1' });
    await repo.setShowcase({ scopeId, mediaId: 's-1', showInShowcase: true, actionId: 'show-s1' });
    await repo.updateStatus({ scopeId, mediaId: 's-1', status: 'paused', actionId: 'stat-s1' });
    expect((await repo.getEntry(scopeId, 's-1'))?.lastProgressAt).toBe(initialProgressAt);
    await repo.updateStatus({ scopeId, mediaId: 's-1', status: 'inProgress', actionId: 'stat-s1-b' });

    await repo.addOrGetEntry({
      scopeId,
      media: makeMediaSnapshot({
        mediaId: 'm-1',
        title: 'Alpha Movie',
        mediaKind: 'movie',
        trackingFormat: 'movie',
      }),
      actionId: 'add-m1',
    });
    await repo.setScore({ scopeId, mediaId: 'm-1', uiScore: 7, actionId: 'score-m1' });
    await repo.completeMovie({ scopeId, mediaId: 'm-1', actionId: 'comp-m1' });
    const movieEntry = await repo.getEntry(scopeId, 'm-1');
    expect(movieEntry?.lastProgressAt).toBe(movieEntry?.updatedAt);

    const counterManual = await repo.createManualMedia({
      scopeId,
      input: { kind: 'manhwa', title: 'Gamma Counter' },
      mediaId: 'man-counter',
      actionId: 'add-man-c',
    });
    expect(counterManual.entry.lastProgressAt).toBeNull();
    await repo.setChapterCounter({
      scopeId,
      mediaId: 'man-counter',
      chapterCount: 5,
      actionId: 'set-c-1',
    });
    const counterAfter = await repo.getEntry(scopeId, 'man-counter');
    expect(counterAfter?.lastProgressAt).toBe(counterAfter?.updatedAt);

    const labelManual = await repo.createManualMedia({
      scopeId,
      input: { kind: 'manga', title: 'Delta Label', lastChapterLabel: 'Ch. 1' },
      mediaId: 'man-label',
      actionId: 'add-man-l',
    });
    await repo.setChapterLabel({
      scopeId,
      mediaId: labelManual.entry.mediaId,
      lastLabel: 'Ch. 2.5',
      actionId: 'set-l-1',
    });
    const labelAfter = await repo.getEntry(scopeId, 'man-label');
    expect(labelAfter?.lastProgressAt).toBe(labelAfter?.updatedAt);

    const continueEntries = await repo.listContinueEntries(scopeId, 2);
    expect(continueEntries).toHaveLength(2);
    expect(continueEntries.every((e) => e.status === 'inProgress')).toBe(true);
    expect(continueEntries[0]?.mediaId).toBe('man-label');

    const titleSorted = await repo.listEntries(scopeId, { sortBy: 'title' });
    expect(titleSorted.map((e) => e.snapshotTitle)).toEqual([
      'Alpha Movie',
      'Beta Show',
      'Delta Label',
      'Gamma Counter',
    ]);

    const ratingSorted = await repo.listEntries(scopeId, { sortBy: 'rating' });
    expect(ratingSorted[0]?.mediaId).toBe('s-1');
    expect(ratingSorted[1]?.mediaId).toBe('m-1');

    const searched = await repo.listEntries(scopeId, { searchQuery: 'gamma' });
    expect(searched.map((e) => e.mediaId)).toEqual(['man-counter']);

    const pagedEntries = await repo.listEntries(scopeId, {
      sortBy: 'title',
      limit: 2,
      offset: 1,
    });
    expect(pagedEntries.map((e) => e.snapshotTitle)).toEqual(['Beta Show', 'Delta Label']);

    const unitsForTwo = await repo.listUnitProgressForMediaIds(scopeId, ['s-1', 'm-1']);
    expect(unitsForTwo.map((u) => u.unitId).sort()).toEqual(['movie', 's1-ep1']);
    expect(await repo.listUnitProgressForMediaIds(scopeId, [])).toEqual([]);

    const outboxSummary = await repo.getOutboxSummary(scopeId);
    expect(outboxSummary.pendingCount).toBeGreaterThan(0);
    expect(outboxSummary.failedCount).toBe(0);
    expect(outboxSummary.conflictCount).toBe(0);

    const eventsPage1 = await repo.listTrackingEventsPage(scopeId, {
      mediaId: 's-1',
      limit: 3,
      offset: 0,
    });
    expect(eventsPage1.items).toHaveLength(3);
    expect(eventsPage1.hasMore).toBe(true);
    expect(eventsPage1.totalCount).toBe(8);

    const eventsPage3 = await repo.listTrackingEventsPage(scopeId, {
      mediaId: 's-1',
      limit: 3,
      offset: 6,
    });
    expect(eventsPage3.items).toHaveLength(2);
    expect(eventsPage3.hasMore).toBe(false);

    expect(await repo.getLocalMetaFlag('welcome_seen')).toBeNull();
    await repo.setLocalMetaFlag('welcome_seen', 'true');
    expect(await repo.getLocalMetaFlag('welcome_seen')).toBe('true');
  });

  it('resolves keepLocal conflicts with full-state resolve_conflict and re-enqueues unpushed units on auto-merge', async () => {
    const driver = new MemorySqliteDriver();
    const repo = new SqliteLibraryRepository(driver, { now: makeClock() });
    await repo.initialize();

    const scopeId = createUserScopeId('unit-automerge');
    await repo.addOrGetEntry({
      scopeId,
      media: makeMediaSnapshot({ mediaId: 'series-auto', mediaKind: 'series', totalUnits: 5 }),
      actionId: 'add-auto',
    });
    await repo.markOutboxSynced(scopeId, 'add-auto', 1);

    await repo.completeUnit({
      scopeId,
      mediaId: 'series-auto',
      unit: makeUnit({ id: 'ep-1', mediaId: 'series-auto', sortKey: 1 }),
      actionId: 'unit-ep-1',
    });
    await repo.setScore({
      scopeId,
      mediaId: 'series-auto',
      uiScore: 8,
      actionId: 'score-auto',
    });

    const localEntry = await repo.getEntry(scopeId, 'series-auto');
    expect(localEntry).not.toBeNull();
    if (localEntry === null) {
      return;
    }

    const serverEntry: UserMediaEntry = {
      ...localEntry,
      score: 80,
      status: 'inProgress',
      revision: 3,
      syncState: 'synced',
    };
    const serverEp2: UnitProgressRecord = {
      id: 'srv-ep-2',
      scopeId,
      mediaId: 'series-auto',
      unitId: 'ep-2',
      runId: 'run-1',
      unitType: 'episode',
      runtimeMinutes: 24,
      runtimeIsEstimate: false,
      completedAt: '2026-01-01T00:05:00.000Z',
      undoneAt: null,
      actionId: 'srv-act-2',
    };

    const adapter: OutboxSyncAdapter = {
      async pushAction(item: OutboxItem): Promise<OutboxPushResult> {
        if (item.actionId === 'unit-ep-1') {
          return {
            status: 'conflict',
            serverRevision: 3,
            serverEntry,
            serverUnits: [serverEp2],
          };
        }
        return { status: 'accepted', serverRevision: 4, alreadyApplied: false };
      },
    };

    const flushResult = await flushOutbox(repo, scopeId, adapter);
    expect(flushResult.stoppedReason).toBe('completed');
    expect(flushResult.conflictCount).toBe(0);

    const pendingAfter = await repo.listOutbox(scopeId, 'pending');
    expect(pendingAfter.some((o) => o.eventType === 'complete_unit')).toBe(true);
    const entryAfter = await repo.getEntry(scopeId, 'series-auto');
    expect(entryAfter?.syncState).toBe('pending');
  });

  it('resolves quick progress targets across all 5 media kinds and edge cases', () => {
    const baseEntry: UserMediaEntry = {
      id: 'um-1',
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'media-1',
      mediaKind: 'movie',
      trackingFormat: 'movie',
      status: 'planned',
      score: null,
      isFavorite: false,
      privateNote: null,
      showInShowcase: false,
      activeRunId: 'run-1',
      runCount: 1,
      chapterProgress: { mode: 'units', completedUnitIds: [], volumeCount: 0 },
      revision: 1,
      updatedAt: '2026-01-01T00:00:00.000Z',
      lastProgressAt: null,
      syncState: 'local',
      isManual: false,
      snapshotTitle: 'Sample',
      snapshotPosterUrl: null,
      snapshotTotalUnits: null,
      snapshotReleaseStatus: 'completed',
      snapshotRuntimeMinutes: 100,
    };

    expect(
      resolveQuickProgressTarget({
        entry: { ...baseEntry, status: 'paused' },
        units: [],
        completedUnitIdsInRun: new Set(),
      }),
    ).toEqual({ kind: 'openEditor', reason: 'needsResumeConfirmation' });

    expect(
      resolveQuickProgressTarget({
        entry: { ...baseEntry, status: 'dropped' },
        units: [],
        completedUnitIdsInRun: new Set(),
      }),
    ).toEqual({ kind: 'openEditor', reason: 'needsResumeConfirmation' });

    expect(
      resolveQuickProgressTarget({
        entry: { ...baseEntry, mediaKind: 'movie', trackingFormat: 'movie', status: 'planned' },
        units: [],
        completedUnitIdsInRun: new Set(),
      }),
    ).toEqual({ kind: 'completeMovie' });

    const seriesEp1 = makeUnit({ id: 'ep-1', seasonId: 'season-2', numberLabel: '3', sortKey: 3 });
    const seriesUpcoming = makeUnit({
      id: 'ep-2',
      seasonId: 'season-2',
      numberLabel: '4',
      sortKey: 4,
      isReleased: false,
    });
    expect(
      resolveQuickProgressTarget({
        entry: { ...baseEntry, mediaKind: 'series', trackingFormat: 'episode' },
        units: [],
        completedUnitIdsInRun: new Set(),
      }),
    ).toEqual({ kind: 'openEditor', reason: 'missingUnitMetadata' });

    expect(
      resolveQuickProgressTarget({
        entry: { ...baseEntry, mediaKind: 'series', trackingFormat: 'episode' },
        units: [seriesEp1, seriesUpcoming],
        completedUnitIdsInRun: new Set(),
        seasonNumberById: new Map([['season-2', 2]]),
      }),
    ).toEqual({
      kind: 'completeEpisode',
      unit: seriesEp1,
      seasonNumber: 2,
      unitNumberLabel: '3',
    });

    expect(
      resolveQuickProgressTarget({
        entry: { ...baseEntry, mediaKind: 'anime', trackingFormat: 'episode' },
        units: [seriesEp1, seriesUpcoming],
        completedUnitIdsInRun: new Set(['ep-1']),
      }),
    ).toEqual({ kind: 'openEditor', reason: 'noEligibleUnit' });

    const ch1 = makeUnit({ id: 'ch-1', unitType: 'chapter', seasonId: null, numberLabel: '12.5', sortKey: 12.5 });
    expect(
      resolveQuickProgressTarget({
        entry: {
          ...baseEntry,
          mediaKind: 'manga',
          trackingFormat: 'chapter',
          chapterProgress: { mode: 'units', completedUnitIds: [], volumeCount: 0 },
        },
        units: [ch1],
        completedUnitIdsInRun: new Set(),
      }),
    ).toEqual({ kind: 'completeChapterUnit', unit: ch1, unitNumberLabel: '12.5' });

    expect(
      resolveQuickProgressTarget({
        entry: {
          ...baseEntry,
          mediaKind: 'manhwa',
          trackingFormat: 'chapter',
          chapterProgress: { mode: 'label', lastLabel: 'Side Story', volumeCount: 0 },
        },
        units: [],
        completedUnitIdsInRun: new Set(),
      }),
    ).toEqual({ kind: 'openEditor', reason: 'labelMode' });

    expect(
      resolveQuickProgressTarget({
        entry: {
          ...baseEntry,
          mediaKind: 'manhwa',
          trackingFormat: 'chapter',
          chapterProgress: { mode: 'counter', chapterCount: 41, volumeCount: 0 },
        },
        units: [],
        completedUnitIdsInRun: new Set(),
      }),
    ).toEqual({ kind: 'incrementChapterCounter', nextChapterNumber: 42 });

    expect(
      resolveQuickProgressTarget({
        entry: {
          ...baseEntry,
          mediaKind: 'manhua',
          trackingFormat: 'chapter',
          chapterProgress: { mode: 'counter', chapterCount: 5, volumeCount: 0 },
        },
        units: [ch1],
        completedUnitIdsInRun: new Set(),
      }),
    ).toEqual({ kind: 'completeChapterUnit', unit: ch1, unitNumberLabel: '12.5' });
  });

  it('handles setEpisodeProgress on catalog multi-season series including skip of special/unreleased, backward undo, suggestCompletion, and targeted undo', async () => {
    const driver = new MemorySqliteDriver();
    const repo = new SqliteLibraryRepository(driver, { now: makeClock() });
    await repo.initialize();

    const seasons: MediaSeason[] = [
      { id: 's0', mediaId: 'multi-series', seasonNumber: 0, title: 'Specials', isSpecial: true, unitCount: 1 },
      { id: 's1', mediaId: 'multi-series', seasonNumber: 1, title: 'Season 1', isSpecial: false, unitCount: 2 },
      { id: 's2', mediaId: 'multi-series', seasonNumber: 2, title: 'Season 2', isSpecial: false, unitCount: 3 },
    ];
    const units: MediaUnit[] = [
      makeUnit({ id: 's0e1', mediaId: 'multi-series', seasonId: 's0', numberLabel: 'S0E1', sortKey: 0.1, isSpecial: true, isReleased: true, runtimeMinutes: 30 }),
      makeUnit({ id: 's1e1', mediaId: 'multi-series', seasonId: 's1', numberLabel: 'S1E1', sortKey: 101, runtimeMinutes: 45 }),
      makeUnit({ id: 's1e2', mediaId: 'multi-series', seasonId: 's1', numberLabel: 'S1E2', sortKey: 102, runtimeMinutes: 45 }),
      makeUnit({ id: 's2e1', mediaId: 'multi-series', seasonId: 's2', numberLabel: 'S2E1', sortKey: 201, runtimeMinutes: 45 }),
      makeUnit({ id: 's2e2', mediaId: 'multi-series', seasonId: 's2', numberLabel: 'S2E2', sortKey: 202, runtimeMinutes: 45 }),
      makeUnit({ id: 's2e3', mediaId: 'multi-series', seasonId: 's2', numberLabel: 'S2E3', sortKey: 203, isReleased: false, runtimeMinutes: 45 }),
    ];

    await repo.addOrGetEntry({
      scopeId: GUEST_SCOPE_ID,
      media: makeMediaSnapshot({
        mediaId: 'multi-series',
        mediaKind: 'series',
        trackingFormat: 'episode',
        totalUnits: 4,
        releaseStatus: 'completed',
        runtimeMinutes: 45,
      }),
      units,
    });

    const forward = await repo.setEpisodeProgress({
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'multi-series',
      seasonNumber: 2,
      episodeNumber: 2,
      units,
      seasons,
      actionId: 'set-ep-s2e2',
    });
    expect(forward.outcome).toBe('applied');
    if (forward.outcome === 'applied') {
      expect(forward.entry.status).toBe('inProgress');
      expect(forward.entry.episodeProgress).toEqual({ seasonNumber: 2, episodeNumber: 2 });
      expect(forward.suggestCompletion).toBe(true);
    }

    const afterForwardUnits = await repo.listUnitProgress(GUEST_SCOPE_ID, 'multi-series');
    expect(
      afterForwardUnits
        .filter((u) => u.undoneAt === null)
        .map((u) => u.unitId)
        .sort(),
    ).toEqual(['s1e1', 's1e2', 's2e1', 's2e2']);

    const replaySame = await repo.setEpisodeProgress({
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'multi-series',
      seasonNumber: 2,
      episodeNumber: 2,
      units,
      seasons,
      actionId: 'set-ep-s2e2',
    });
    expect(replaySame.outcome).toBe('applied');

    const backward = await repo.setEpisodeProgress({
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'multi-series',
      seasonNumber: 1,
      episodeNumber: 2,
      units,
      seasons,
      actionId: 'set-ep-s1e2',
    });
    expect(backward.outcome).toBe('applied');
    if (backward.outcome === 'applied') {
      expect(backward.entry.episodeProgress).toEqual({ seasonNumber: 1, episodeNumber: 2 });
      expect(backward.suggestCompletion).toBe(false);
    }

    const afterBackwardUnits = await repo.listUnitProgress(GUEST_SCOPE_ID, 'multi-series');
    expect(
      afterBackwardUnits
        .filter((u) => u.undoneAt === null)
        .map((u) => u.unitId)
        .sort(),
    ).toEqual(['s1e1', 's1e2']);

    const superseded = await repo.undoAction({
      scopeId: GUEST_SCOPE_ID,
      actionId: 'set-ep-s2e2',
    });
    expect(superseded.outcome).toBe('conflict');

    const undoBackward = await repo.undoAction({
      scopeId: GUEST_SCOPE_ID,
      actionId: 'set-ep-s1e2',
    });
    expect(undoBackward.outcome).toBe('undone');
    if (undoBackward.outcome === 'undone') {
      expect(undoBackward.entry.episodeProgress).toEqual({ seasonNumber: 2, episodeNumber: 2 });
    }

    const restoredUnits = await repo.listUnitProgress(GUEST_SCOPE_ID, 'multi-series');
    expect(
      restoredUnits
        .filter((u) => u.undoneAt === null)
        .map((u) => u.unitId)
        .sort(),
    ).toEqual(['s1e1', 's1e2', 's2e1', 's2e2']);

    const rewatch = await repo.startRewatch({ scopeId: GUEST_SCOPE_ID, mediaId: 'multi-series' });
    expect(rewatch.outcome).toBe('applied');
    if (rewatch.outcome === 'applied') {
      expect(rewatch.entry.episodeProgress).toBeNull();
    }
  });

  it('handles setEpisodeProgress on manual/unitless series with cold reopen, S1 runtime sync, +1 advancing S2E5 -> S2E6, and export', async () => {
    const driver = new MemorySqliteDriver();
    const repo = new SqliteLibraryRepository(driver, { now: makeClock() });
    await repo.initialize();

    const s2Manual = await repo.createManualMedia({
      scopeId: GUEST_SCOPE_ID,
      input: { kind: 'series', title: 'Manual Multi-Season', runtimeMinutes: 40 },
      mediaId: 'manual-s2',
    });

    const setS2E5 = await repo.setEpisodeProgress({
      scopeId: GUEST_SCOPE_ID,
      mediaId: s2Manual.entry.mediaId,
      seasonNumber: 2,
      episodeNumber: 5,
    });
    expect(setS2E5.outcome).toBe('applied');
    if (setS2E5.outcome === 'applied') {
      expect(setS2E5.entry.episodeProgress).toEqual({ seasonNumber: 2, episodeNumber: 5 });
      expect(setS2E5.entry.status).toBe('inProgress');
    }

    expect(await repo.listUnitProgress(GUEST_SCOPE_ID, s2Manual.entry.mediaId)).toHaveLength(0);

    const nextUnits = buildManualEpisodeUnitsForEntry(
      setS2E5.outcome === 'applied' ? setS2E5.entry : s2Manual.entry,
      0,
    );
    expect(nextUnits).toHaveLength(1);
    expect(nextUnits[0]?.numberLabel).toBe('S2E6');

    const incS2E6 = await repo.incrementProgress({
      scopeId: GUEST_SCOPE_ID,
      mediaId: s2Manual.entry.mediaId,
    });
    expect(incS2E6.outcome).toBe('applied');
    if (incS2E6.outcome === 'applied') {
      expect(incS2E6.entry.episodeProgress).toEqual({ seasonNumber: 2, episodeNumber: 6 });
      expect(incS2E6.unitProgress?.runtimeMinutes).toBe(40);
    }

    const s1Manual = await repo.createManualMedia({
      scopeId: GUEST_SCOPE_ID,
      input: { kind: 'anime', title: 'Manual S1 Show', runtimeMinutes: 24, totalUnits: 12 },
      mediaId: 'manual-s1',
    });
    const setS1E3 = await repo.setEpisodeProgress({
      scopeId: GUEST_SCOPE_ID,
      mediaId: s1Manual.entry.mediaId,
      seasonNumber: 1,
      episodeNumber: 3,
      actionId: 'manual-s1-e3',
    });
    expect(setS1E3.outcome).toBe('applied');

    const s1Units = await repo.listUnitProgress(GUEST_SCOPE_ID, s1Manual.entry.mediaId);
    expect(s1Units.filter((u) => u.undoneAt === null)).toHaveLength(3);

    const statsBeforeReopen = calculateUserStats(
      await repo.listEntries(GUEST_SCOPE_ID),
      await repo.listUnitProgress(GUEST_SCOPE_ID),
    );
    expect(statsBeforeReopen.completedEpisodes).toBe(4);
    expect(statsBeforeReopen.totalWatchMinutes).toBe(40 + 3 * 24);

    const snapshot = driver.serializeSnapshot();
    await driver.close();
    const reopenedDriver = MemorySqliteDriver.fromSnapshot(snapshot);
    const reopenedRepo = new SqliteLibraryRepository(reopenedDriver, { now: makeClock() });
    await reopenedRepo.initialize();

    const reopenedS2 = await reopenedRepo.getEntry(GUEST_SCOPE_ID, 'manual-s2');
    expect(reopenedS2?.episodeProgress).toEqual({ seasonNumber: 2, episodeNumber: 6 });

    const exported = await reopenedRepo.exportScopeData(GUEST_SCOPE_ID);
    const exportedS2 = exported.entries.find((e) => e.mediaId === 'manual-s2');
    expect(exportedS2?.episodeProgress).toEqual({ seasonNumber: 2, episodeNumber: 6 });

    const undoS1E3 = await reopenedRepo.undoAction({
      scopeId: GUEST_SCOPE_ID,
      actionId: 'manual-s1-e3',
    });
    expect(undoS1E3.outcome).toBe('undone');
    if (undoS1E3.outcome === 'undone') {
      expect(undoS1E3.entry.episodeProgress).toBeNull();
    }
    const s1UnitsAfterUndo = await reopenedRepo.listUnitProgress(GUEST_SCOPE_ID, 'manual-s1');
    expect(s1UnitsAfterUndo.filter((u) => u.undoneAt === null)).toHaveLength(0);
  });

  it('handles setChapterUnits on catalog manga including fractional chapters, volumeCount, backward correction, and undo', async () => {
    const driver = new MemorySqliteDriver();
    const repo = new SqliteLibraryRepository(driver, { now: makeClock() });
    await repo.initialize();

    const chapters: MediaUnit[] = [
      makeUnit({ id: 'ch-1', mediaId: 'manga-range', unitType: 'chapter', seasonId: null, numberLabel: '1', sortKey: 1, runtimeMinutes: null }),
      makeUnit({ id: 'ch-12', mediaId: 'manga-range', unitType: 'chapter', seasonId: null, numberLabel: '12', sortKey: 12, runtimeMinutes: null }),
      makeUnit({ id: 'ch-12.5', mediaId: 'manga-range', unitType: 'chapter', seasonId: null, numberLabel: '12.5', sortKey: 12.5, runtimeMinutes: null }),
      makeUnit({ id: 'ch-extra', mediaId: 'manga-range', unitType: 'chapter', seasonId: null, numberLabel: 'Extra', sortKey: 12.6, isSpecial: true, runtimeMinutes: null }),
      makeUnit({ id: 'ch-13', mediaId: 'manga-range', unitType: 'chapter', seasonId: null, numberLabel: '13', sortKey: 13, runtimeMinutes: null }),
    ];

    await repo.addOrGetEntry({
      scopeId: GUEST_SCOPE_ID,
      media: makeMediaSnapshot({
        mediaId: 'manga-range',
        mediaKind: 'manga',
        trackingFormat: 'chapter',
        totalUnits: 4,
        releaseStatus: 'completed',
        runtimeMinutes: null,
      }),
      units: chapters,
    });

    const mark125 = await repo.setChapterUnits({
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'manga-range',
      targetUnitId: 'ch-12.5',
      units: chapters,
      volumeCount: 2,
      actionId: 'ch-range-125',
    });
    expect(mark125.outcome).toBe('applied');
    if (mark125.outcome === 'applied') {
      expect(mark125.entry.status).toBe('inProgress');
      expect(mark125.entry.chapterProgress).toEqual({
        mode: 'units',
        completedUnitIds: ['ch-1', 'ch-12', 'ch-12.5'],
        volumeCount: 2,
      });
      expect(mark125.suggestCompletion).toBe(false);
    }

    const mark12 = await repo.setChapterUnits({
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'manga-range',
      targetUnitId: 'ch-12',
      units: chapters,
      volumeCount: 2,
      actionId: 'ch-range-12',
    });
    expect(mark12.outcome).toBe('applied');
    if (mark12.outcome === 'applied') {
      expect(mark12.entry.chapterProgress).toEqual({
        mode: 'units',
        completedUnitIds: ['ch-1', 'ch-12'],
        volumeCount: 2,
      });
    }

    const undoMark12 = await repo.undoAction({
      scopeId: GUEST_SCOPE_ID,
      actionId: 'ch-range-12',
    });
    expect(undoMark12.outcome).toBe('undone');
    if (undoMark12.outcome === 'undone') {
      expect(undoMark12.entry.chapterProgress).toEqual({
        mode: 'units',
        completedUnitIds: ['ch-1', 'ch-12', 'ch-12.5'],
        volumeCount: 2,
      });
    }

    const mark13 = await repo.setChapterUnits({
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'manga-range',
      targetUnitId: 'ch-13',
      units: chapters,
      actionId: 'ch-range-13',
    });
    expect(mark13.outcome === 'applied' && mark13.suggestCompletion).toBe(true);
  });

  it('creates manual media with initial status and initial progress across movie, series, and manga with deterministic outbox actionIds', async () => {
    const driver = new MemorySqliteDriver();
    const repo = new SqliteLibraryRepository(driver, { now: makeClock() });
    await repo.initialize();
    const scopeId = createUserScopeId('manual-init-user');

    const movieRes = await repo.createManualMedia({
      scopeId,
      mediaId: 'man-init-movie',
      actionId: 'act-init-movie',
      input: {
        kind: 'movie',
        title: 'Watched Film',
        runtimeMinutes: 110,
        initialMovieWatched: true,
        initialStatus: 'completed',
      },
    });
    expect(movieRes.entry.status).toBe('completed');
    const movieUnits = await repo.listUnitProgress(scopeId, 'man-init-movie');
    expect(movieUnits).toHaveLength(1);

    const seriesRes = await repo.createManualMedia({
      scopeId,
      mediaId: 'man-init-series',
      actionId: 'act-init-series',
      input: {
        kind: 'series',
        title: 'Paused Series',
        initialSeasonNumber: 2,
        initialEpisodeNumber: 5,
        initialStatus: 'paused',
      },
    });
    expect(seriesRes.entry.status).toBe('paused');
    expect(seriesRes.entry.episodeProgress).toEqual({ seasonNumber: 2, episodeNumber: 5 });

    const mangaRes = await repo.createManualMedia({
      scopeId,
      mediaId: 'man-init-manga',
      actionId: 'act-init-manga',
      input: {
        kind: 'manga',
        title: 'Active Manga',
        initialChapterCount: 18,
        initialVolumeCount: 3,
        initialStatus: 'inProgress',
      },
    });
    expect(mangaRes.entry.status).toBe('inProgress');
    expect(mangaRes.entry.chapterProgress).toEqual({
      mode: 'counter',
      chapterCount: 18,
      volumeCount: 3,
    });

    const outbox = await repo.listOutbox(scopeId);
    const outboxActionIds = outbox.map((item) => item.actionId);
    expect(outboxActionIds).toContain('act-init-movie');
    expect(outboxActionIds).toContain('act-init-movie-init-progress');
    expect(outboxActionIds).toContain('act-init-series');
    expect(outboxActionIds).toContain('act-init-series-init-progress');
    expect(outboxActionIds).toContain('act-init-series-init-status');
    expect(outboxActionIds).toContain('act-init-manga');
    expect(outboxActionIds).toContain('act-init-manga-init-progress');
  });

  it('formats shared entry progress summaries and percentages across movie, episodeProgress, and chapter modes', () => {
    const t = (key: ProgressSummaryKey, vars?: Record<string, string | number>): string => {
      switch (key) {
        case 'library:progress.movieUnwatched':
          return 'Henüz izlenmedi';
        case 'library:progress.movieWatched':
          return `${String(vars?.count ?? 1)} kez izlendi`;
        case 'library:progress.unitOfTotal':
          return `${String(vars?.completed ?? 0)} / ${String(vars?.total ?? 0)}`;
        case 'library:progress.unitUnknownTotal':
          return `${String(vars?.completed ?? 0)} / ?`;
        case 'library:progress.chapterLabel':
          return `Son konum: ${String(vars?.label ?? '')}`;
        case 'library:progress.volumeCount':
          return `${String(vars?.count ?? 0)} cilt`;
        case 'library:progress.seasonEpisode':
          return `S${String(vars?.season ?? 0)} B${String(vars?.episode ?? 0)}`;
        case 'library:progress.episodeShort':
          return `B${String(vars?.episode ?? 0)}`;
        case 'common:units.season':
          return `${String(vars?.count ?? 0)} sezon`;
      }
    };

    const baseEntry: UserMediaEntry = {
      id: 'um-sum',
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'm-sum',
      mediaKind: 'series',
      trackingFormat: 'episode',
      status: 'inProgress',
      score: null,
      isFavorite: false,
      privateNote: null,
      showInShowcase: false,
      activeRunId: 'run-1',
      runCount: 1,
      chapterProgress: { mode: 'units', completedUnitIds: [], volumeCount: 0 },
      episodeProgress: { seasonNumber: 2, episodeNumber: 5 },
      revision: 1,
      updatedAt: '2026-01-01T00:00:00.000Z',
      lastProgressAt: null,
      syncState: 'local',
      isManual: false,
      snapshotTitle: 'Summary Show',
      snapshotPosterUrl: null,
      snapshotTotalUnits: 24,
      snapshotReleaseStatus: 'ongoing',
      snapshotRuntimeMinutes: 24,
    };

    expect(
      formatEntryProgressText({
        entry: baseEntry,
        activeRunCompletedCount: 15,
        t,
      }),
    ).toBe('S2 B5 · 15 / 24');
    expect(computeEntryProgressPercent(baseEntry, 15)).toBe(63);

    expect(
      formatEntryProgressText({
        entry: baseEntry,
        activeRunCompletedCount: 0,
        t,
      }),
    ).toBe('S2 B5');
    expect(computeEntryProgressPercent(baseEntry, 0)).toBe(35);

    const chapterEntry: UserMediaEntry = {
      ...baseEntry,
      mediaKind: 'manga',
      trackingFormat: 'chapter',
      snapshotTotalUnits: 100,
      episodeProgress: null,
      chapterProgress: { mode: 'counter', chapterCount: 40, volumeCount: 4 },
    };
    expect(formatEntryProgressText({ entry: chapterEntry, t })).toBe('40 / 100 · 4 cilt');
    expect(computeEntryProgressPercent(chapterEntry, 0)).toBe(40);
  });

  it('resolves quick +1 descriptor for manual and unitless series with saved episodeProgress', () => {
    const unitlessCatalogSeries: UserMediaEntry = {
      id: 'um-qp-unitless',
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'cat-unitless-series',
      mediaKind: 'series',
      trackingFormat: 'episode',
      status: 'inProgress',
      score: null,
      isFavorite: false,
      privateNote: null,
      showInShowcase: false,
      activeRunId: 'run-1',
      runCount: 1,
      chapterProgress: { mode: 'units', completedUnitIds: [], volumeCount: 0 },
      episodeProgress: { seasonNumber: 2, episodeNumber: 5 },
      revision: 1,
      updatedAt: '2026-01-01T00:00:00.000Z',
      lastProgressAt: null,
      syncState: 'local',
      isManual: false,
      snapshotTitle: 'Unitless Series',
      snapshotPosterUrl: null,
      snapshotTotalUnits: null,
      snapshotReleaseStatus: 'ongoing',
      snapshotRuntimeMinutes: 42,
    };

    const unitlessDescriptor = resolveQuickProgressDescriptor({
      entry: unitlessCatalogSeries,
      units: [],
      unitProgress: [],
    });
    expect(unitlessDescriptor.kind).toBe('completeEpisode');
    if (unitlessDescriptor.kind === 'completeEpisode') {
      expect(unitlessDescriptor.seasonNumber).toBe(2);
      expect(unitlessDescriptor.episodeLabel).toBe('6');
    }

    const noProgressCatalogSeries: UserMediaEntry = {
      ...unitlessCatalogSeries,
      episodeProgress: null,
    };
    const fallbackDescriptor = resolveQuickProgressDescriptor({
      entry: noProgressCatalogSeries,
      units: [],
      unitProgress: [],
    });
    expect(fallbackDescriptor.kind).toBe('openEditor');

    const manualSeries: UserMediaEntry = {
      ...unitlessCatalogSeries,
      mediaId: 'manual-series-ep',
      isManual: true,
      episodeProgress: { seasonNumber: 3, episodeNumber: 2 },
    };
    const manualDescriptor = resolveQuickProgressDescriptor({
      entry: manualSeries,
      units: [],
      unitProgress: [],
    });
    expect(manualDescriptor.kind).toBe('completeEpisode');
    if (manualDescriptor.kind === 'completeEpisode') {
      expect(manualDescriptor.seasonNumber).toBe(3);
      expect(manualDescriptor.episodeLabel).toBe('3');
    }
  });
});

interface LibraryMockElement {
  readonly type: unknown;
  readonly props: Record<string, unknown>;
}

function isLibraryMockElement(node: unknown): node is LibraryMockElement {
  return typeof node === 'object' && node !== null && 'type' in node && 'props' in node;
}

function findLibraryElements(
  root: unknown,
  predicate: (el: LibraryMockElement) => boolean,
): LibraryMockElement[] {
  const matches: LibraryMockElement[] = [];
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const child of node) {
        visit(child);
      }
      return;
    }
    if (!isLibraryMockElement(node)) {
      return;
    }
    if (predicate(node)) {
      matches.push(node);
    }
    for (const key of ['children', 'ListHeaderComponent', 'ListEmptyComponent']) {
      if (key in node.props) {
        visit(node.props[key]);
      }
    }
  };
  visit(root);
  return matches;
}

describe('Multicategory tracking persistence, add payload snapshots, and LibraryScreen manhua support', () => {
  it('includes snapshot metadata and externalRef in buildAddEntryPayload', () => {
    const payload = buildAddEntryPayload({
      mediaId: 'kitsu:manhua:801',
      mediaKind: 'manhua',
      trackingFormat: 'chapter',
      title: 'Cloud Sect',
      posterUrl: 'https://media.kitsu.app/manga/801/poster.jpg',
      totalUnits: 85,
      releaseStatus: 'ongoing',
      runtimeMinutes: null,
      isManual: false,
    });

    expect(payload).toEqual({
      mediaId: 'kitsu:manhua:801',
      mediaKind: 'manhua',
      trackingFormat: 'chapter',
      isManual: false,
      snapshotTitle: 'Cloud Sect',
      snapshotPosterUrl: 'https://media.kitsu.app/manga/801/poster.jpg',
      totalUnits: 85,
      releaseStatus: 'ongoing',
      runtimeMinutes: null,
      externalRef: 'kitsu:manhua:801',
    });
  });

  it('persists chapter counter, fractional 12.5, chapter label, volume count, quick +1 for manga/manhwa/manhua, and anime episode progress across reopen', async () => {
    const driver = new MemorySqliteDriver();
    const repo = new SqliteLibraryRepository(driver, { now: makeClock() });
    await repo.initialize();

    await repo.addOrGetEntry({
      scopeId: GUEST_SCOPE_ID,
      media: makeMediaSnapshot({
        mediaId: 'mangaupdates:manga:101',
        mediaKind: 'manga',
        trackingFormat: 'chapter',
        title: 'Ink Blade',
        totalUnits: 50,
        releaseStatus: 'ongoing',
        runtimeMinutes: null,
      }),
    });
    const mangaCounter = await repo.setChapterCounter({
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'mangaupdates:manga:101',
      chapterCount: 12.5,
      volumeCount: 2,
    });
    expect(mangaCounter.outcome).toBe('applied');
    if (mangaCounter.outcome === 'applied') {
      expect(mangaCounter.entry.chapterProgress).toEqual({
        mode: 'counter',
        chapterCount: 12.5,
        volumeCount: 2,
      });
    }
    const mangaQuickPlus = await repo.incrementProgress({
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'mangaupdates:manga:101',
    });
    expect(mangaQuickPlus.outcome).toBe('applied');
    if (mangaQuickPlus.outcome === 'applied') {
      expect(mangaQuickPlus.entry.chapterProgress).toEqual({
        mode: 'counter',
        chapterCount: 13.5,
        volumeCount: 2,
      });
    }

    await repo.addOrGetEntry({
      scopeId: GUEST_SCOPE_ID,
      media: makeMediaSnapshot({
        mediaId: 'mangaupdates:manhwa:202',
        mediaKind: 'manhwa',
        trackingFormat: 'chapter',
        title: 'Crimson Ledger',
        totalUnits: null,
        releaseStatus: 'ongoing',
        runtimeMinutes: null,
      }),
    });
    const manhwaLabel = await repo.setChapterLabel({
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'mangaupdates:manhwa:202',
      lastLabel: 'Season 2 Epilogue',
      volumeCount: 4,
    });
    expect(manhwaLabel.outcome).toBe('applied');
    if (manhwaLabel.outcome === 'applied') {
      expect(manhwaLabel.entry.chapterProgress).toEqual({
        mode: 'label',
        lastLabel: 'Season 2 Epilogue',
        volumeCount: 4,
      });
    }

    await repo.addOrGetEntry({
      scopeId: GUEST_SCOPE_ID,
      media: makeMediaSnapshot({
        mediaId: 'kitsu:manhua:303',
        mediaKind: 'manhua',
        trackingFormat: 'chapter',
        title: 'Cloud River',
        totalUnits: 120,
        releaseStatus: 'ongoing',
        runtimeMinutes: null,
      }),
    });
    const manhuaCounter = await repo.setChapterCounter({
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'kitsu:manhua:303',
      chapterCount: 12.5,
      volumeCount: 3,
    });
    expect(manhuaCounter.outcome).toBe('applied');
    const manhuaQuickPlus = await repo.incrementProgress({
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'kitsu:manhua:303',
    });
    expect(manhuaQuickPlus.outcome).toBe('applied');
    if (manhuaQuickPlus.outcome === 'applied') {
      expect(manhuaQuickPlus.entry.chapterProgress).toEqual({
        mode: 'counter',
        chapterCount: 13.5,
        volumeCount: 3,
      });
    }

    await repo.addOrGetEntry({
      scopeId: GUEST_SCOPE_ID,
      media: makeMediaSnapshot({
        mediaId: 'kitsu:anime:404',
        mediaKind: 'anime',
        trackingFormat: 'episode',
        title: 'Clockwork Sky',
        totalUnits: 24,
        releaseStatus: 'ongoing',
        runtimeMinutes: 24,
      }),
    });
    const animeEp = await repo.setEpisodeProgress({
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'kitsu:anime:404',
      seasonNumber: 2,
      episodeNumber: 7,
    });
    expect(animeEp.outcome).toBe('applied');
    if (animeEp.outcome === 'applied') {
      expect(animeEp.entry.episodeProgress).toEqual({ seasonNumber: 2, episodeNumber: 7 });
    }

    const snapshot = driver.serializeSnapshot();
    await driver.close();
    const reopened = new SqliteLibraryRepository(MemorySqliteDriver.fromSnapshot(snapshot), {
      now: makeClock(),
    });
    await reopened.initialize();

    const reopenedManga = await reopened.getEntry(GUEST_SCOPE_ID, 'mangaupdates:manga:101');
    const reopenedManhwa = await reopened.getEntry(GUEST_SCOPE_ID, 'mangaupdates:manhwa:202');
    const reopenedManhua = await reopened.getEntry(GUEST_SCOPE_ID, 'kitsu:manhua:303');
    const reopenedAnime = await reopened.getEntry(GUEST_SCOPE_ID, 'kitsu:anime:404');

    expect(reopenedManga?.chapterProgress).toEqual({
      mode: 'counter',
      chapterCount: 13.5,
      volumeCount: 2,
    });
    expect(reopenedManhwa?.chapterProgress).toEqual({
      mode: 'label',
      lastLabel: 'Season 2 Epilogue',
      volumeCount: 4,
    });
    expect(reopenedManhua?.mediaKind).toBe('manhua');
    expect(reopenedManhua?.chapterProgress).toEqual({
      mode: 'counter',
      chapterCount: 13.5,
      volumeCount: 3,
    });
    expect(reopenedAnime?.episodeProgress).toEqual({ seasonNumber: 2, episodeNumber: 7 });
  });

  it('renders manhua category filter in LibraryScreen and forwards initialManualKind to ManualMediaModal', async () => {
    await jest.isolateModulesAsync(async () => {
      const states: unknown[] = [];
      let stateCursor = 0;

      const makeElement = (
        type: unknown,
        rawProps: Record<string, unknown> | null,
        ...children: unknown[]
      ): LibraryMockElement => {
        const props = rawProps === null ? {} : { ...rawProps };
        if (children.length === 1) {
          props.children = children[0];
        } else if (children.length > 1) {
          props.children = children;
        }
        return { type, props };
      };

      jest.doMock('react', () => ({
        Fragment: 'Fragment',
        createElement: makeElement,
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
        useEffect: (): void => undefined,
        useCallback: <T extends (...args: never[]) => unknown>(fn: T): T => fn,
        useMemo: <T,>(factory: () => T): T => factory(),
      }));
      jest.doMock('react/jsx-runtime', () => ({
        Fragment: 'Fragment',
        jsx: (type: unknown, props: Record<string, unknown>) => ({ type, props }),
        jsxs: (type: unknown, props: Record<string, unknown>) => ({ type, props }),
      }));
      jest.doMock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: 'Ionicons' }));
      jest.doMock('react-native', () => ({
        FlatList: 'FlatList',
        Pressable: 'Pressable',
        StyleSheet: { create: <T,>(styles: T): T => styles },
        Text: 'Text',
        View: 'View',
      }));
      jest.doMock('react-i18next', () => ({
        useTranslation: () => ({ t: (key: string) => key }),
      }));
      jest.doMock('@/theme', () => ({
        isPressableHovered: () => false,
        useTheme: () => ({
          colors: {
            surface: '#000',
            surfaceRaised: '#111',
            surfaceOverlay: '#222',
            text: '#fff',
            muted: '#888',
            accentSoft: '#300',
            accentSoftBorder: '#600',
            accentText: '#f33',
            border: '#333',
            borderHover: '#444',
            borderSubtle: '#222',
            focus: '#f00',
            bannerBg: '#111',
            bannerBorder: '#333',
          },
          spacing: { xs: 4, sm: 8, md: 12, lg: 16, xxl: 32 },
          typography: {
            headline: { fontSize: 28, lineHeight: 32, fontWeight: '700' },
            bodyStrong: { fontSize: 15, lineHeight: 20, fontWeight: '700' },
            caption: { fontSize: 12, lineHeight: 16 },
            micro: { fontSize: 11, lineHeight: 14 },
          },
          highContrast: false,
        }),
      }));
      jest.doMock('@/components/head-bar', () => ({ HeadBar: 'HeadBar' }));
      jest.doMock('@/components/media-card', () => ({ MediaCard: 'MediaCard' }));
      jest.doMock('@/components/ui', () => ({
        useResponsiveLayout: (textScale = 1) =>
          jest.requireActual<typeof import('@/components/ui/responsive-layout')>(
            '@/components/ui/responsive-layout',
          ).computeResponsiveLayout(390, textScale),
        Badge: 'Badge',
        Button: 'Button',
        Checkbox: 'Checkbox',
        Chip: 'Chip',
        ChipRow: 'ChipRow',
        Dialog: 'Dialog',
        EmptyState: 'EmptyState',
        ErrorBanner: 'ErrorBanner',
        IconButton: 'IconButton',
        SectionHeader: 'SectionHeader',
        Select: 'Select',
        Sheet: 'Sheet',
        Skeleton: 'Skeleton',
        TextInput: 'TextInput',
        Toast: 'Toast',
      }));
      jest.doMock('./conflict-resolution-modal', () => ({
        ConflictResolutionModal: 'ConflictResolutionModal',
      }));
      jest.doMock('./manual-media-modal', () => ({
        ManualMediaModal: 'ManualMediaModal',
      }));
      jest.doMock('./tracking-editor-sheet', () => ({
        TrackingEditorSheet: 'TrackingEditorSheet',
      }));
      jest.doMock('./what-next-sheet', () => ({
        WhatNextSheet: 'WhatNextSheet',
      }));
      jest.doMock('./sync-store', () => ({
        useSyncStore: (selector: (s: {
          status: 'idle';
          pendingCount: number;
          failedCount: number;
          conflictCount: number;
          triggerManualSync: null;
        }) => unknown) =>
          selector({
            status: 'idle',
            pendingCount: 0,
            failedCount: 0,
            conflictCount: 0,
            triggerManualSync: null,
          }),
      }));
      jest.doMock('./use-library', () => ({
        usePaginatedLibrary: () => ({
          entries: [],
          progressSummariesByMediaId: {},
          statusSummary: {
            totalCount: 0,
            byStatus: {
              planned: 0,
              inProgress: 0,
              completed: 0,
              paused: 0,
              dropped: 0,
            },
          },
          hasMore: false,
          isLoading: false,
          isLoadingMore: false,
          error: null,
          loadMore: jest.fn(async () => undefined),
          refresh: jest.fn(async () => undefined),
          conflictsByMediaId: {},
          pendingOutboxCount: 0,
        }),
        useLibraryOutboxSummary: () => ({
          summary: { pendingCount: 0, failedCount: 0 },
        }),
        useLibraryTags: () => ({
          tagsByMediaId: {},
          scopeTags: [],
          isLoading: false,
          error: null,
          refresh: jest.fn(async () => undefined),
          setEntryTags: jest.fn(async () => undefined),
          batchSetEntryTags: jest.fn(async () => undefined),
          batchUpdateStatus: jest.fn(async () => undefined),
        }),
        useLibraryRepository: () => ({
          initialize: jest.fn(async () => undefined),
          getLocalMetaFlag: jest.fn(async () => null),
          setLocalMetaFlag: jest.fn(async () => undefined),
        }),
      }));
      jest.doMock('./use-track-progress', () => ({
        resolveQuickProgressDescriptor: jest.fn(),
        useProgressSummaryTranslator: () => (k: string) => k,
        useTrackProgress: () => ({
          completeMovie: jest.fn(),
          completeUnit: jest.fn(),
          incrementProgress: jest.fn(),
          updateStatus: jest.fn(),
          undoAction: jest.fn(),
          resolveEntryConflict: jest.fn(),
          isMediaInFlight: () => false,
          isMutating: false,
        }),
      }));

      const { LibraryScreen } = await import('./library-screen');
      const rendered: unknown = LibraryScreen({
        scopeId: GUEST_SCOPE_ID,
        isGuest: true,
        initialOpenManualAdd: true,
        initialManualTitle: 'Cloud Sect',
        initialManualKind: 'manhua',
        initialManualNonce: 'nonce-1',
        onOpenMedia: jest.fn(),
        onOpenSearch: jest.fn(),
        onOpenSignIn: jest.fn(),
      });

      expect(isLibraryMockElement(rendered)).toBe(true);
      if (!isLibraryMockElement(rendered)) {
        return;
      }

      const categoryChips = findLibraryElements(
        rendered,
        (el) =>
          typeof el.props.testID === 'string' &&
          el.props.testID.startsWith('library-category-chip-'),
      );
      expect(categoryChips.map((el) => el.props.testID)).toEqual([
        'library-category-chip-all',
        'library-category-chip-movie',
        'library-category-chip-series',
        'library-category-chip-anime',
        'library-category-chip-manga',
        'library-category-chip-manhwa',
        'library-category-chip-manhua',
      ]);

      const manualModal = findLibraryElements(
        rendered,
        (el) => el.type === 'ManualMediaModal',
      )[0];
      expect(manualModal).toBeDefined();
      expect(manualModal?.props).toMatchObject({
        visible: true,
        scopeId: GUEST_SCOPE_ID,
        initialTitle: 'Cloud Sect',
        initialKind: 'manhua',
        nonce: 'nonce-1',
      });

      expect(
        findLibraryElements(rendered, (el) => el.props.testID === 'library-what-next-button'),
      ).toHaveLength(1);
      expect(
        findLibraryElements(rendered, (el) => el.props.testID === 'library-batch-toggle'),
      ).toHaveLength(1);
    });
  });
});

interface Deferred<T> {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
  readonly reject: (reason: unknown) => void;
}

function createDeferred<T>(): Deferred<T> {
  let resolveFn: (value: T) => void = () => undefined;
  let rejectFn: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((resolve, reject) => {
    resolveFn = resolve;
    rejectFn = reject;
  });
  return { promise, resolve: resolveFn, reject: rejectFn };
}

async function flushMicrotasks(ticks = 12): Promise<void> {
  for (let i = 0; i < ticks; i += 1) {
    await Promise.resolve();
  }
}

describe('Paginated library reads, lightweight progress summaries, and stale-response guards', () => {
  it('supports SQLite limit/offset with smartFilter (unfinished & stale) and independent getLibrarySummary counts', async () => {
    let currentTimeMs = Date.parse('2026-01-01T00:00:00.000Z');
    const driver = new MemorySqliteDriver();
    const repo = new SqliteLibraryRepository(driver, {
      now: () => {
        currentTimeMs += 1000;
        return new Date(currentTimeMs).toISOString();
      },
    });
    await repo.initialize();

    await repo.addOrGetEntry({
      scopeId: GUEST_SCOPE_ID,
      media: makeMediaSnapshot({ mediaId: 'stale-inprog', mediaKind: 'anime', title: 'Alpha Old' }),
      units: [makeUnit({ id: 'ep-1', mediaId: 'stale-inprog' })],
    });
    await repo.incrementProgress({
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'stale-inprog',
      units: [makeUnit({ id: 'ep-1', mediaId: 'stale-inprog' })],
    });

    await repo.addOrGetEntry({
      scopeId: GUEST_SCOPE_ID,
      media: makeMediaSnapshot({ mediaId: 'stale-paused', mediaKind: 'manga', trackingFormat: 'chapter', title: 'Beta Paused' }),
    });
    await repo.updateStatus({ scopeId: GUEST_SCOPE_ID, mediaId: 'stale-paused', status: 'paused' });

    await repo.addOrGetEntry({
      scopeId: GUEST_SCOPE_ID,
      media: makeMediaSnapshot({ mediaId: 'planned-1', mediaKind: 'anime', title: 'Gamma Planned' }),
    });

    await repo.addOrGetEntry({
      scopeId: GUEST_SCOPE_ID,
      media: makeMediaSnapshot({ mediaId: 'completed-1', mediaKind: 'movie', trackingFormat: 'movie', title: 'Delta Movie' }),
    });
    await repo.completeMovie({ scopeId: GUEST_SCOPE_ID, mediaId: 'completed-1' });

    currentTimeMs = Date.parse('2026-03-15T00:00:00.000Z');
    await repo.addOrGetEntry({
      scopeId: GUEST_SCOPE_ID,
      media: makeMediaSnapshot({ mediaId: 'fresh-inprog', mediaKind: 'anime', title: 'Epsilon Fresh' }),
      units: [makeUnit({ id: 'ep-1', mediaId: 'fresh-inprog' })],
    });
    await repo.incrementProgress({
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'fresh-inprog',
      units: [makeUnit({ id: 'ep-1', mediaId: 'fresh-inprog' })],
    });

    const unfinishedAll = await repo.listEntries(GUEST_SCOPE_ID, {
      smartFilter: 'unfinished',
      sortBy: 'title',
    });
    expect(unfinishedAll.map((e) => e.mediaId)).toEqual([
      'stale-inprog',
      'stale-paused',
      'fresh-inprog',
    ]);

    const unfinishedPage1 = await repo.listEntries(GUEST_SCOPE_ID, {
      smartFilter: 'unfinished',
      sortBy: 'title',
      limit: 2,
      offset: 0,
    });
    const unfinishedPage2 = await repo.listEntries(GUEST_SCOPE_ID, {
      smartFilter: 'unfinished',
      sortBy: 'title',
      limit: 2,
      offset: 2,
    });
    expect(unfinishedPage1.map((e) => e.mediaId)).toEqual(['stale-inprog', 'stale-paused']);
    expect(unfinishedPage2.map((e) => e.mediaId)).toEqual(['fresh-inprog']);

    const staleEntries = await repo.listEntries(GUEST_SCOPE_ID, {
      smartFilter: 'stale',
      staleBeforeIso: '2026-02-15T00:00:00.000Z',
      sortBy: 'title',
      limit: 10,
      offset: 0,
    });
    expect(staleEntries.map((e) => e.mediaId)).toEqual(['stale-inprog', 'stale-paused']);

    const fullSummary = await repo.getLibrarySummary(GUEST_SCOPE_ID, {
      status: 'completed',
      smartFilter: 'stale',
      limit: 1,
      offset: 1,
    });
    expect(fullSummary).toEqual({
      totalCount: 5,
      byStatus: {
        planned: 1,
        inProgress: 2,
        completed: 1,
        paused: 1,
        dropped: 0,
      },
    });

    const animeSummary = await repo.getLibrarySummary(GUEST_SCOPE_ID, {
      mediaKind: 'anime',
      limit: 1,
      offset: 0,
    });
    expect(animeSummary).toEqual({
      totalCount: 3,
      byStatus: {
        planned: 1,
        inProgress: 2,
        completed: 0,
        paused: 0,
        dropped: 0,
      },
    });

    const searchSummary = await repo.getLibrarySummary(GUEST_SCOPE_ID, {
      searchQuery: 'Beta',
    });
    expect(searchSummary.totalCount).toBe(1);
    expect(searchSummary.byStatus.paused).toBe(1);
  });

  it('listEntryProgressSummaries returns only active non-undone unit IDs for the active run', async () => {
    const repo = new SqliteLibraryRepository(new MemorySqliteDriver(), { now: makeClock() });
    await repo.initialize();

    const units = [
      makeUnit({ id: 'ep-1', mediaId: 'show-1', numberLabel: '1', sortKey: 1 }),
      makeUnit({ id: 'ep-2', mediaId: 'show-1', numberLabel: '2', sortKey: 2 }),
      makeUnit({ id: 'ep-3', mediaId: 'show-1', numberLabel: '3', sortKey: 3 }),
    ];
    await repo.addOrGetEntry({
      scopeId: GUEST_SCOPE_ID,
      media: makeMediaSnapshot({ mediaId: 'show-1', totalUnits: 3 }),
      units,
    });
    await repo.addOrGetEntry({
      scopeId: GUEST_SCOPE_ID,
      media: makeMediaSnapshot({ mediaId: 'show-2', totalUnits: 5 }),
    });

    const ep1 = units[0];
    const ep2 = units[1];
    const ep3 = units[2];
    expect(ep1).toBeDefined();
    expect(ep2).toBeDefined();
    expect(ep3).toBeDefined();
    if (ep1 === undefined || ep2 === undefined || ep3 === undefined) {
      return;
    }

    await repo.completeUnit({
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'show-1',
      unit: ep1,
      allUnits: units,
      actionId: 'act-ep-1',
    });
    await repo.completeUnit({
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'show-1',
      unit: ep2,
      allUnits: units,
      actionId: 'act-ep-2',
    });
    await repo.undoAction({ scopeId: GUEST_SCOPE_ID, actionId: 'act-ep-2' });

    const run1Entries = await repo.listEntries(GUEST_SCOPE_ID);
    const run1Summaries = await repo.listEntryProgressSummaries(GUEST_SCOPE_ID, run1Entries);
    expect(run1Summaries['show-1']).toEqual({
      mediaId: 'show-1',
      activeRunId: 'run-1',
      activeRunCompletedCount: 1,
      activeRunCompletedUnitIds: ['ep-1'],
    });
    expect(run1Summaries['show-2']).toEqual({
      mediaId: 'show-2',
      activeRunId: 'run-1',
      activeRunCompletedCount: 0,
      activeRunCompletedUnitIds: [],
    });

    await repo.startRewatch({ scopeId: GUEST_SCOPE_ID, mediaId: 'show-1' });
    await repo.completeUnit({
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'show-1',
      unit: ep3,
      allUnits: units,
      actionId: 'act-run2-ep-3',
    });

    const run2Entries = await repo.listEntries(GUEST_SCOPE_ID);
    const run2Summaries = await repo.listEntryProgressSummaries(GUEST_SCOPE_ID, run2Entries);
    expect(run2Summaries['show-1']).toEqual({
      mediaId: 'show-1',
      activeRunId: 'run-2',
      activeRunCompletedCount: 1,
      activeRunCompletedUnitIds: ['ep-3'],
    });
  });

  it('ignores stale overlapping refresh responses in useLibrary, usePaginatedLibrary, and useTrackingHistory', async () => {
    await jest.isolateModulesAsync(async () => {
      const states: unknown[] = [];
      const refs: Array<{ current: unknown }> = [];
      const effects: Array<{
        readonly deps: readonly unknown[] | undefined;
        cleanup?: (() => void) | void;
      }> = [];
      const pendingEffects: Array<{ readonly index: number; readonly fn: () => void | (() => void) }> = [];
      let stateCursor = 0;
      let refCursor = 0;
      let effectCursor = 0;

      const reactMock = {
        Fragment: 'Fragment',
        createElement: (type: unknown, props: Record<string, unknown> | null) => ({
          type,
          props: props ?? {},
        }),
        createContext: <T,>(defaultValue: T) => ({
          Provider: 'Provider',
          Consumer: 'Consumer',
          _currentValue: defaultValue,
        }),
        useContext: <T,>(ctx: { readonly _currentValue: T }): T => ctx._currentValue,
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
        useRef: (initial: unknown): { current: unknown } => {
          const index = refCursor;
          refCursor += 1;
          const existing = refs[index];
          if (existing === undefined) {
            const created = { current: initial };
            refs[index] = created;
            return created;
          }
          return existing;
        },
        useEffect: (fn: () => void | (() => void), deps?: readonly unknown[]): void => {
          const index = effectCursor;
          effectCursor += 1;
          const prev = effects[index];
          const changed =
            prev === undefined ||
            deps === undefined ||
            prev.deps === undefined ||
            deps.length !== prev.deps.length ||
            deps.some((dep, i) => !Object.is(dep, prev.deps?.[i]));
          if (changed) {
            effects[index] = { deps, cleanup: prev?.cleanup };
            pendingEffects.push({ index, fn });
          }
        },
        useCallback: <T extends (...args: never[]) => unknown>(fn: T): T => fn,
        useMemo: <T,>(factory: () => T): T => factory(),
      };

      jest.doMock('react', () => reactMock);
      jest.dontMock('./use-library');

      const {
        notifyLibraryScopeChanged,
        setDefaultLibraryRepository,
        useLibrary,
        usePaginatedLibrary,
        useTrackingHistory,
      } = await import('./use-library');

      const slowListDeferred = createDeferred<readonly UserMediaEntry[]>();
      const fastListDeferred = createDeferred<readonly UserMediaEntry[]>();
      const staleEntry: UserMediaEntry = {
        id: 'um-stale',
        scopeId: GUEST_SCOPE_ID,
        mediaId: 'stale-item',
        mediaKind: 'anime',
        trackingFormat: 'episode',
        status: 'planned',
        score: null,
        isFavorite: false,
        privateNote: null,
        showInShowcase: false,
        activeRunId: 'run-1',
        runCount: 1,
        chapterProgress: { mode: 'counter', chapterCount: 0, volumeCount: 0 },
        episodeProgress: null,
        revision: 1,
        updatedAt: '2026-01-01T00:00:00.000Z',
        lastProgressAt: null,
        syncState: 'local',
        isManual: false,
        snapshotTitle: 'Stale Title',
        snapshotPosterUrl: null,
        snapshotTotalUnits: 12,
        snapshotReleaseStatus: 'completed',
        snapshotRuntimeMinutes: 24,
      };
      const freshEntry: UserMediaEntry = {
        ...staleEntry,
        id: 'um-fresh',
        mediaId: 'fresh-item',
        snapshotTitle: 'Fresh Title',
      };

      let listCallCount = 0;
      const baseRepo = new SqliteLibraryRepository(new MemorySqliteDriver(), { now: makeClock() });
      const stubRepo: {
        -readonly [K in keyof import('./repository').LibraryRepository]: import('./repository').LibraryRepository[K];
      } = {
        initialize: async () => undefined,
        listEntries: async () => {
          listCallCount += 1;
          return listCallCount === 1 ? slowListDeferred.promise : fastListDeferred.promise;
        },
        getLibrarySummary: async () => ({
          totalCount: 1,
          byStatus: { planned: 1, inProgress: 0, completed: 0, paused: 0, dropped: 0 },
        }),
        listEntryProgressSummaries: async (_scopeId, entries) => {
          const result: Record<string, {
            readonly mediaId: string;
            readonly activeRunId: string;
            readonly activeRunCompletedCount: number;
            readonly activeRunCompletedUnitIds: readonly string[];
          }> = {};
          for (const entry of entries) {
            result[entry.mediaId] = {
              mediaId: entry.mediaId,
              activeRunId: entry.activeRunId,
              activeRunCompletedCount: 0,
              activeRunCompletedUnitIds: [],
            };
          }
          return result;
        },
        listContinueEntries: (s, l) => baseRepo.listContinueEntries(s, l),
        getEntry: (s, m) => baseRepo.getEntry(s, m),
        listUnitProgress: (s, m) => baseRepo.listUnitProgress(s, m),
        listUnitProgressForMediaIds: async () => [],
        listManualMedia: (s) => baseRepo.listManualMedia(s),
        listTrackingEvents: (s, m) => baseRepo.listTrackingEvents(s, m),
        listTrackingEventsPage: (s, o) => baseRepo.listTrackingEventsPage(s, o),
        listOutbox: (s, st) => baseRepo.listOutbox(s, st),
        getOutboxSummary: async () => ({ pendingCount: 0, failedCount: 0, conflictCount: 0 }),
        getLocalMetaFlag: (k) => baseRepo.getLocalMetaFlag(k),
        setLocalMetaFlag: (k, v) => baseRepo.setLocalMetaFlag(k, v),
        getEntryConflict: (s, m) => baseRepo.getEntryConflict(s, m),
        addOrGetEntry: (i) => baseRepo.addOrGetEntry(i),
        createManualMedia: (i) => baseRepo.createManualMedia(i),
        completeMovie: (i) => baseRepo.completeMovie(i),
        incrementProgress: (i) => baseRepo.incrementProgress(i),
        completeUnit: (i) => baseRepo.completeUnit(i),
        setEpisodeProgress: (i) => baseRepo.setEpisodeProgress(i),
        setChapterUnits: (i) => baseRepo.setChapterUnits(i),
        setChapterCounter: (i) => baseRepo.setChapterCounter(i),
        setChapterLabel: (i) => baseRepo.setChapterLabel(i),
        convertChapterModeToUnits: (i) => baseRepo.convertChapterModeToUnits(i),
        updateStatus: (i) => baseRepo.updateStatus(i),
        setScore: (i) => baseRepo.setScore(i),
        setPrivateNote: (i) => baseRepo.setPrivateNote(i),
        setFavorite: (i) => baseRepo.setFavorite(i),
        setShowcase: (i) => baseRepo.setShowcase(i),
        startRewatch: (i) => baseRepo.startRewatch(i),
        undoAction: (i) => baseRepo.undoAction(i),
        deleteEntry: (i) => baseRepo.deleteEntry(i),
        markOutboxSynced: (s, a, r, e) => baseRepo.markOutboxSynced(s, a, r, e),
        markOutboxFailed: (s, a, e) => baseRepo.markOutboxFailed(s, a, e),
        incrementOutboxAttempt: (s, a, e) => baseRepo.incrementOutboxAttempt(s, a, e),
        markEntryConflict: (s, m, a, c) => baseRepo.markEntryConflict(s, m, a, c),
        resolveEntryConflict: (s, m, c, a) => baseRepo.resolveEntryConflict(s, m, c, a),
        applyRemoteSnapshot: (s, e, u, mm, o) => baseRepo.applyRemoteSnapshot(s, e, u, mm, o),
        requeueMissingUnitCompletions: (s, m, u) => baseRepo.requeueMissingUnitCompletions(s, m, u),
        getScopeSnapshot: (s) => baseRepo.getScopeSnapshot(s),
        exportScopeData: (s) => baseRepo.exportScopeData(s),
        purgeScopeData: (s) => baseRepo.purgeScopeData(s),
      };

      setDefaultLibraryRepository(stubRepo);

      const renderUseLibrary = () => {
        stateCursor = 0;
        refCursor = 0;
        effectCursor = 0;
        return useLibrary(GUEST_SCOPE_ID);
      };
      const flushEffects = () => {
        while (pendingEffects.length > 0) {
          const item = pendingEffects.shift();
          if (item === undefined) {
            continue;
          }
          const prevEffect = effects[item.index];
          prevEffect?.cleanup?.();
          const cleanup = item.fn();
          if (prevEffect !== undefined) {
            prevEffect.cleanup = cleanup;
          }
        }
      };

      renderUseLibrary();
      flushEffects();

      notifyLibraryScopeChanged(GUEST_SCOPE_ID);

      fastListDeferred.resolve([freshEntry]);
      await flushMicrotasks();

      const afterFast = renderUseLibrary();
      expect(afterFast.entries.map((e) => e.mediaId)).toEqual(['fresh-item']);
      expect(afterFast.isLoading).toBe(false);

      slowListDeferred.resolve([staleEntry]);
      await flushMicrotasks();

      const afterSlow = renderUseLibrary();
      expect(afterSlow.entries.map((e) => e.mediaId)).toEqual(['fresh-item']);
      expect(afterSlow.isLoading).toBe(false);

      for (const eff of effects) {
        eff.cleanup?.();
      }
      states.length = 0;
      refs.length = 0;
      effects.length = 0;
      pendingEffects.length = 0;

      const slowPage1 = createDeferred<readonly UserMediaEntry[]>();
      const fastPage1 = createDeferred<readonly UserMediaEntry[]>();
      let paginatedCall = 0;
      stubRepo.listEntries = async () => {
        paginatedCall += 1;
        return paginatedCall === 1 ? slowPage1.promise : fastPage1.promise;
      };

      const renderPaginated = () => {
        stateCursor = 0;
        refCursor = 0;
        effectCursor = 0;
        return usePaginatedLibrary(GUEST_SCOPE_ID, {}, { pageSize: 2 });
      };

      renderPaginated();
      flushEffects();
      notifyLibraryScopeChanged(GUEST_SCOPE_ID);

      fastPage1.resolve([freshEntry]);
      await flushMicrotasks();

      const paginatedAfterFast = renderPaginated();
      expect(paginatedAfterFast.entries.map((e) => e.mediaId)).toEqual(['fresh-item']);
      expect(paginatedAfterFast.isLoading).toBe(false);

      slowPage1.resolve([staleEntry]);
      await flushMicrotasks();

      const paginatedAfterSlow = renderPaginated();
      expect(paginatedAfterSlow.entries.map((e) => e.mediaId)).toEqual(['fresh-item']);
      expect(paginatedAfterSlow.isLoading).toBe(false);

      for (const eff of effects) {
        eff.cleanup?.();
      }
      states.length = 0;
      refs.length = 0;
      effects.length = 0;
      pendingEffects.length = 0;

      const loadMoreDeferred = createDeferred<{
        readonly items: Array<{
          readonly actionId: string;
          readonly scopeId: string;
          readonly mediaId: string;
          readonly runId: string;
          readonly eventType: 'add';
          readonly payloadJson: string;
          readonly payloadHash: string;
          readonly expectedRevision: number;
          readonly createdAt: string;
        }>;
        readonly hasMore: boolean;
        readonly totalCount: number;
      }>();
      const refreshDeferred = createDeferred<{
        readonly items: Array<{
          readonly actionId: string;
          readonly scopeId: string;
          readonly mediaId: string;
          readonly runId: string;
          readonly eventType: 'add';
          readonly payloadJson: string;
          readonly payloadHash: string;
          readonly expectedRevision: number;
          readonly createdAt: string;
        }>;
        readonly hasMore: boolean;
        readonly totalCount: number;
      }>();

      let historyCall = 0;
      stubRepo.listTrackingEventsPage = async () => {
        historyCall += 1;
        if (historyCall === 1) {
          return {
            items: [
              {
                actionId: 'ev-1',
                scopeId: GUEST_SCOPE_ID,
                mediaId: 'm-1',
                runId: 'run-1',
                eventType: 'add',
                payloadJson: '{}',
                payloadHash: 'h-1',
                expectedRevision: 0,
                createdAt: '2026-01-01T00:00:00.000Z',
              },
            ],
            hasMore: true,
            totalCount: 2,
          };
        }
        return historyCall === 2 ? loadMoreDeferred.promise : refreshDeferred.promise;
      };

      const renderHistory = () => {
        stateCursor = 0;
        refCursor = 0;
        effectCursor = 0;
        return useTrackingHistory(GUEST_SCOPE_ID, 'm-1', 1);
      };

      renderHistory();
      flushEffects();
      await flushMicrotasks();

      const initialHistory = renderHistory();
      expect(initialHistory.items.map((i) => i.actionId)).toEqual(['ev-1']);
      expect(initialHistory.hasMore).toBe(true);

      const loadMorePromise = initialHistory.loadMore();
      await Promise.resolve();
      const refreshPromise = initialHistory.refresh();

      refreshDeferred.resolve({
        items: [
          {
            actionId: 'ev-fresh',
            scopeId: GUEST_SCOPE_ID,
            mediaId: 'm-1',
            runId: 'run-1',
            eventType: 'add',
            payloadJson: '{}',
            payloadHash: 'h-fresh',
            expectedRevision: 0,
            createdAt: '2026-01-02T00:00:00.000Z',
          },
        ],
        hasMore: false,
        totalCount: 1,
      });
      await refreshPromise;

      loadMoreDeferred.resolve({
        items: [
          {
            actionId: 'ev-stale-page2',
            scopeId: GUEST_SCOPE_ID,
            mediaId: 'm-1',
            runId: 'run-1',
            eventType: 'add',
            payloadJson: '{}',
            payloadHash: 'h-stale',
            expectedRevision: 1,
            createdAt: '2026-01-01T00:01:00.000Z',
          },
        ],
        hasMore: false,
        totalCount: 2,
      });
      await loadMorePromise;

      const finalHistory = renderHistory();
      expect(finalHistory.items.map((i) => i.actionId)).toEqual(['ev-fresh']);
      expect(finalHistory.isLoadingMore).toBe(false);
    });
  });
});

describe('Personal tags, batch actions, and What Next recommendations', () => {
  it('persists tags, filters listEntries by tag, and applies batch tag and status mutations', async () => {
    const repo = new SqliteLibraryRepository(new MemorySqliteDriver(), { now: makeClock() });
    await repo.initialize();

    await repo.addOrGetEntry({
      scopeId: GUEST_SCOPE_ID,
      media: makeMediaSnapshot({ mediaId: 'tag-anime-1', mediaKind: 'anime', title: 'Alpha Show' }),
    });
    await repo.addOrGetEntry({
      scopeId: GUEST_SCOPE_ID,
      media: makeMediaSnapshot({
        mediaId: 'tag-manga-2',
        mediaKind: 'manga',
        trackingFormat: 'chapter',
        title: 'Beta Manga',
      }),
    });
    await repo.addOrGetEntry({
      scopeId: GUEST_SCOPE_ID,
      media: makeMediaSnapshot({
        mediaId: 'tag-movie-3',
        mediaKind: 'movie',
        trackingFormat: 'movie',
        title: 'Gamma Movie',
      }),
    });

    await repo.setEntryTags(GUEST_SCOPE_ID, 'tag-anime-1', ['Weekend', 'weekend', 'Short series']);
    const animeTags = await repo.listEntryTags(GUEST_SCOPE_ID, 'tag-anime-1');
    expect(animeTags.map((record) => record.tagName)).toEqual(['Short series', 'Weekend']);

    const weekendMatches = await repo.listEntries(GUEST_SCOPE_ID, { tag: 'weekend' });
    expect(weekendMatches.map((entry) => entry.mediaId)).toEqual(['tag-anime-1']);

    await repo.batchSetEntryTags(
      GUEST_SCOPE_ID,
      ['tag-manga-2', 'tag-movie-3'],
      ['Watch with friends'],
      [],
    );
    expect(await repo.listScopeTags(GUEST_SCOPE_ID)).toEqual([
      'Short series',
      'Watch with friends',
      'Weekend',
    ]);

    const friendsMatches = await repo.listEntries(GUEST_SCOPE_ID, {
      tag: '  watch with friends ',
      sortBy: 'title',
    });
    expect(friendsMatches.map((entry) => entry.mediaId)).toEqual(['tag-manga-2', 'tag-movie-3']);

    await repo.batchSetEntryTags(GUEST_SCOPE_ID, ['tag-manga-2'], [], ['Watch with friends']);
    const afterRemove = await repo.listEntries(GUEST_SCOPE_ID, { tag: 'Watch with friends' });
    expect(afterRemove.map((entry) => entry.mediaId)).toEqual(['tag-movie-3']);

    await repo.batchUpdateStatus(GUEST_SCOPE_ID, ['tag-anime-1', 'tag-manga-2'], 'inProgress');
    const updatedAnime = await repo.getEntry(GUEST_SCOPE_ID, 'tag-anime-1');
    const updatedManga = await repo.getEntry(GUEST_SCOPE_ID, 'tag-manga-2');
    const untouchedMovie = await repo.getEntry(GUEST_SCOPE_ID, 'tag-movie-3');
    expect(updatedAnime?.status).toBe('inProgress');
    expect(updatedManga?.status).toBe('inProgress');
    expect(untouchedMovie?.status).toBe('planned');
  });

  it('filters What Next candidates by status, category, duration bucket, and picks deterministically excluding current pick', async () => {
    const { classifyEntryDurationBucket, filterWhatNextCandidates, pickWhatNext } = await import('./what-next');

    const baseEntry = (overrides: Partial<UserMediaEntry>): UserMediaEntry => ({
      id: overrides.id ?? 'id-1',
      scopeId: GUEST_SCOPE_ID,
      mediaId: overrides.mediaId ?? 'm-1',
      mediaKind: overrides.mediaKind ?? 'anime',
      trackingFormat: overrides.trackingFormat ?? 'episode',
      status: overrides.status ?? 'planned',
      score: null,
      isFavorite: false,
      privateNote: null,
      showInShowcase: false,
      activeRunId: 'run-1',
      runCount: 1,
      chapterProgress: { mode: 'counter', chapterCount: 0, volumeCount: 0 },
      episodeProgress: null,
      revision: 0,
      updatedAt: '2026-01-01T00:00:00.000Z',
      lastProgressAt: null,
      syncState: 'local',
      isManual: false,
      snapshotTitle: overrides.snapshotTitle ?? 'Title',
      snapshotPosterUrl: null,
      snapshotTotalUnits: overrides.snapshotTotalUnits !== undefined ? overrides.snapshotTotalUnits : null,
      snapshotReleaseStatus: 'completed',
      snapshotRuntimeMinutes:
        overrides.snapshotRuntimeMinutes !== undefined ? overrides.snapshotRuntimeMinutes : null,
    });

    const quickMovie = baseEntry({
      mediaId: 'movie-quick',
      mediaKind: 'movie',
      trackingFormat: 'movie',
      snapshotTitle: 'Quick Movie',
      snapshotRuntimeMinutes: 90,
      snapshotTotalUnits: 1,
    });
    const longSeries = baseEntry({
      mediaId: 'series-long',
      mediaKind: 'series',
      trackingFormat: 'episode',
      snapshotTitle: 'Long Series',
      snapshotTotalUnits: 60,
    });
    const quickAnime = baseEntry({
      mediaId: 'anime-quick',
      mediaKind: 'anime',
      trackingFormat: 'episode',
      snapshotTitle: 'Quick Anime',
      snapshotTotalUnits: 12,
    });
    const pausedManga = baseEntry({
      mediaId: 'manga-paused',
      mediaKind: 'manga',
      trackingFormat: 'chapter',
      status: 'paused',
      snapshotTitle: 'Paused Manga',
      snapshotTotalUnits: 50,
    });
    const unknownManhwa = baseEntry({
      mediaId: 'manhwa-unknown',
      mediaKind: 'manhwa',
      trackingFormat: 'chapter',
      snapshotTitle: 'Unknown Manhwa',
      snapshotTotalUnits: null,
      snapshotRuntimeMinutes: null,
    });
    const completedMovie = baseEntry({
      mediaId: 'movie-done',
      mediaKind: 'movie',
      trackingFormat: 'movie',
      status: 'completed',
      snapshotTitle: 'Done Movie',
      snapshotRuntimeMinutes: 95,
    });

    expect(classifyEntryDurationBucket(quickMovie)).toBe('quick');
    expect(classifyEntryDurationBucket(longSeries)).toBe('long');
    expect(classifyEntryDurationBucket(quickAnime)).toBe('quick');
    expect(classifyEntryDurationBucket(pausedManga)).toBe('medium');
    expect(classifyEntryDurationBucket(unknownManhwa)).toBe('unknown');

    const allEntries = [quickMovie, longSeries, quickAnime, pausedManga, unknownManhwa, completedMovie];

    expect(filterWhatNextCandidates(allEntries).map((c) => c.entry.mediaId)).toEqual([
      'movie-quick',
      'series-long',
      'anime-quick',
      'manhwa-unknown',
    ]);

    expect(
      filterWhatNextCandidates(allEntries, { includePaused: true, category: 'manga', duration: 'medium' }).map(
        (c) => c.entry.mediaId,
      ),
    ).toEqual(['manga-paused']);

    expect(
      filterWhatNextCandidates(allEntries, { category: 'tv', duration: 'long' }).map((c) => c.entry.mediaId),
    ).toEqual(['series-long']);

    expect(
      filterWhatNextCandidates(allEntries, { category: 'manhwa', duration: 'quick' }),
    ).toEqual([]);
    expect(
      filterWhatNextCandidates(allEntries, { category: 'manhwa', duration: 'any' }).map((c) => c.entry.mediaId),
    ).toEqual(['manhwa-unknown']);

    const firstQuickPick = pickWhatNext(allEntries, {
      duration: 'quick',
      rng: () => 0,
    });
    expect(firstQuickPick?.entry.mediaId).toBe('movie-quick');
    expect(firstQuickPick?.candidateCount).toBe(2);

    const secondQuickPick = pickWhatNext(allEntries, {
      duration: 'quick',
      excludeMediaId: 'movie-quick',
      rng: () => 0,
    });
    expect(secondQuickPick?.entry.mediaId).toBe('anime-quick');
  });
});
