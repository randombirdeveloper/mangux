import { MemorySqliteDriver } from '@/lib/storage';
import { calculateUserStats } from '@/features/stats';
import { createAppError, type MediaUnit, type UnitProgressRecord, type UserMediaEntry } from '@/types';
import {
  executeGuestMerge,
  previewGuestMerge,
  type GuestMergeCommitPayload,
  type GuestMergeRemoteAdapter,
} from './guest-merge';
import { flushOutbox, type OutboxPushResult, type OutboxSyncAdapter } from './outbox';
import { computeActionPayloadHash } from './rules';
import { LibraryDomainError, SqliteLibraryRepository } from './sqlite-library-repository';
import {
  GUEST_SCOPE_ID,
  createUserScopeId,
  type OutboxItem,
  type TrackableMediaSnapshot,
} from './types';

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
    expect(pendingAfterKeepLocal.some((item) => item.expectedRevision === 4)).toBe(true);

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
});
