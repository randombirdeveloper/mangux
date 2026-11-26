jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));

jest.mock('react-native', () => ({
  AppState: {
    currentState: 'active',
    addEventListener: jest.fn(() => ({ remove: jest.fn() })),
  },
}));

import { AppState } from 'react-native';
import { setObservabilitySink, type ObservabilitySink } from '@/lib/observability';
import { MemorySqliteDriver, isValidUuid } from '@/lib/storage';
import { createManguxSupabaseClient } from '@/lib/supabase';
import { createAppError, type AppError, type UnitProgressRecord, type UserMediaEntry } from '@/types';
import { executeGuestMerge, type GuestMergeCommitPayload } from './guest-merge';
import { SqliteLibraryRepository } from './sqlite-library-repository';
import {
  SupabaseGuestMergeAdapter,
  createDefaultGuestMergeRemoteAdapter,
  type SupabaseGuestMergeRpcClient,
} from './supabase-guest-merge-adapter';
import {
  SupabaseLibraryPullAdapter,
  createDefaultLibraryPullAdapter,
  pullAccountSnapshot,
  toSupabaseUuid,
  type LibraryPullAdapter,
  type SupabaseLibraryPullClient,
} from './supabase-library-pull';
import {
  SupabaseOutboxSyncAdapter,
  createDefaultOutboxSyncAdapter,
  type SupabaseOutboxRpcClient,
} from './supabase-outbox-adapter';
import { LibrarySyncOrchestrator, computeSyncBackoffMs } from './sync-orchestrator';
import {
  GUEST_SCOPE_ID,
  createUserScopeId,
  type OutboxItem,
  type TrackableMediaSnapshot,
} from './types';

function makeClock(startMs = Date.parse('2026-03-01T00:00:00.000Z')): () => string {
  let current = startMs;
  return () => {
    current += 1000;
    return new Date(current).toISOString();
  };
}

async function flushMicrotasks(ticks = 6): Promise<void> {
  for (let i = 0; i < ticks; i += 1) {
    await Promise.resolve();
  }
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
    totalUnits: overrides.totalUnits !== undefined ? overrides.totalUnits : 12,
    releaseStatus: overrides.releaseStatus ?? 'completed',
    runtimeMinutes: overrides.runtimeMinutes !== undefined ? overrides.runtimeMinutes : 24,
    isManual: overrides.isManual ?? false,
  };
}

function makeOutboxItem(overrides: Partial<OutboxItem> = {}): OutboxItem {
  return {
    id: overrides.id ?? 1,
    actionId: overrides.actionId ?? 'act-1',
    scopeId: overrides.scopeId ?? createUserScopeId('user-1'),
    mediaId: overrides.mediaId ?? 'media-1',
    eventType: overrides.eventType ?? 'status_change',
    payloadJson:
      overrides.payloadJson ?? JSON.stringify({ previousStatus: 'planned', nextStatus: 'inProgress' }),
    payloadHash: overrides.payloadHash ?? 'hash-1',
    expectedRevision: overrides.expectedRevision ?? 1,
    status: overrides.status ?? 'pending',
    attemptCount: overrides.attemptCount ?? 0,
    lastError: overrides.lastError ?? null,
    createdAt: overrides.createdAt ?? '2026-03-01T00:00:00.000Z',
    updatedAt: overrides.updatedAt ?? '2026-03-01T00:00:00.000Z',
  };
}

interface MockSupabaseHandlers {
  readonly rpc?: (
    fnName: string,
    args: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: unknown }>;
  readonly fromSelect?: (
    table: string,
    filters: Readonly<Record<string, unknown>>,
  ) => Promise<{ data: unknown; error: unknown }>;
}

function createMockSupabaseClient(
  handlers: MockSupabaseHandlers,
): SupabaseOutboxRpcClient & SupabaseGuestMergeRpcClient & SupabaseLibraryPullClient {
  return {
    rpc: (fnName: string, args: Record<string, unknown>) => {
      if (handlers.rpc === undefined) {
        return Promise.resolve({ data: null, error: null });
      }
      return handlers.rpc(fnName, args);
    },
    from: (table: string) => ({
      select: (_columns?: string) => {
        const filters: Record<string, unknown> = {};
        const builder: {
          eq: (col: string, val: unknown) => typeof builder;
          abortSignal: (_signal: AbortSignal) => typeof builder;
          then: <TResult1 = { data: unknown; error: unknown }, TResult2 = never>(
            onfulfilled?:
              | ((value: { data: unknown; error: unknown }) => TResult1 | PromiseLike<TResult1>)
              | null,
            onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
          ) => Promise<TResult1 | TResult2>;
        } = {
          eq: (col: string, val: unknown) => {
            filters[col] = val;
            return builder;
          },
          abortSignal: (_signal: AbortSignal) => builder,
          then: (onfulfilled, onrejected) => {
            const resultPromise =
              handlers.fromSelect !== undefined
                ? handlers.fromSelect(table, filters)
                : Promise.resolve({ data: [], error: null });
            return resultPromise.then(onfulfilled, onrejected);
          },
        };
        return builder;
      },
    }),
  };
}

describe('Wave 2A Supabase sync adapters, pull sync, and orchestrator', () => {
  afterEach(() => {
    setObservabilitySink(null);
    jest.useRealTimers();
    jest.clearAllMocks();
  });

  it('normalizes prototype IDs to deterministic RFC 4122 UUIDs while preserving valid UUIDs', () => {
    const validUuid = '550e8400-e29b-41d4-a716-446655440000';
    expect(toSupabaseUuid(validUuid)).toBe(validUuid);

    const derivedA = toSupabaseUuid('run-1');
    const derivedB = toSupabaseUuid('run-1');
    const derivedOther = toSupabaseUuid('run-2');

    expect(isValidUuid(derivedA)).toBe(true);
    expect(derivedA).toBe(derivedB);
    expect(derivedA).not.toBe(derivedOther);
  });

  it('pushes outbox actions via apply_tracking_action and maps accepted, replay, conflict, and error outcomes', async () => {
    const capturedReports: Array<{ context: string; metadata: Record<string, unknown> | undefined }> = [];
    const sink: ObservabilitySink = {
      captureError: (context, _error, metadata) => {
        capturedReports.push({ context, metadata });
      },
      captureEvent: () => undefined,
    };
    setObservabilitySink(sink);

    const captured: { rpcArgs: Record<string, unknown> | null } = { rpcArgs: null };
    const appliedClient = createMockSupabaseClient({
      rpc: async (_fn, args) => {
        captured.rpcArgs = args;
        return {
          data: {
            status: 'applied',
            idempotentReplay: true,
            revision: 4,
            mediaId: toSupabaseUuid('media-1'),
            eventType: 'status_change',
          },
          error: null,
        };
      },
    });

    const adapter = new SupabaseOutboxSyncAdapter(appliedClient);
    const appliedRes = await adapter.pushAction(makeOutboxItem({ actionId: 'act-99', mediaId: 'media-1' }));

    expect(appliedRes).toEqual({
      status: 'accepted',
      serverRevision: 4,
      alreadyApplied: true,
    });
    expect(captured.rpcArgs?.p_action_id).toBe(toSupabaseUuid('act-99'));
    expect(captured.rpcArgs?.p_action).toMatchObject({
      mediaId: toSupabaseUuid('media-1'),
      eventType: 'status_change',
      status: 'inProgress',
    });

    const conflictClient = createMockSupabaseClient({
      rpc: async () => ({
        data: {
          status: 'conflict',
          idempotentReplay: false,
          field: 'score',
          serverRevision: 7,
          authoritativeState: {
            mediaId: toSupabaseUuid('media-1'),
            status: 'completed',
            score: 90,
            isFavorite: true,
            privateNote: 'Remote note',
            showInShowcase: false,
            activeRunId: '550e8400-e29b-41d4-a716-446655440010',
            runCount: 1,
            chapterProgressMode: 'units',
            chapterCounter: 0,
            chapterLastLabel: null,
            volumeCount: 0,
            revision: 7,
            updatedAt: '2026-03-01T01:00:00.000Z',
          },
        },
        error: null,
      }),
      fromSelect: async (table) => {
        expect(table).toBe('user_unit_progress');
        return {
          data: [
            {
              id: 'up-1',
              media_id: toSupabaseUuid('media-1'),
              unit_id: 'ep-1',
              run_id: '550e8400-e29b-41d4-a716-446655440010',
              unit_type: 'episode',
              runtime_minutes: 24,
              runtime_is_estimate: false,
              completed_at: '2026-03-01T00:30:00.000Z',
              undone_at: null,
              last_action_id: 'act-remote',
            },
          ],
          error: null,
        };
      },
    });

    const conflictRes = await new SupabaseOutboxSyncAdapter(conflictClient).pushAction(
      makeOutboxItem({
        eventType: 'set_score',
        payloadJson: JSON.stringify({ previousScore: 70, nextScore: 80 }),
      }),
    );

    expect(conflictRes.status).toBe('conflict');
    if (conflictRes.status === 'conflict') {
      expect(conflictRes.serverRevision).toBe(7);
      expect(conflictRes.serverEntry.mediaId).toBe('media-1');
      expect(conflictRes.serverEntry.score).toBe(90);
      expect(conflictRes.serverEntry.privateNote).toBe('Remote note');
      expect(conflictRes.serverUnits).toHaveLength(1);
      expect(conflictRes.serverUnits[0]?.mediaId).toBe('media-1');
      expect(conflictRes.serverUnits[0]?.unitId).toBe('ep-1');
    }

    const conflictNullUnitsClient = createMockSupabaseClient({
      rpc: async () => ({
        data: {
          status: 'conflict',
          idempotentReplay: false,
          serverRevision: 3,
          authoritativeState: {
            mediaId: toSupabaseUuid('media-1'),
            status: 'planned',
            score: null,
            isFavorite: false,
            privateNote: null,
            showInShowcase: false,
            activeRunId: '550e8400-e29b-41d4-a716-446655440010',
            runCount: 1,
            revision: 3,
            updatedAt: '2026-03-01T01:00:00.000Z',
          },
        },
        error: null,
      }),
      fromSelect: async () => ({ data: null, error: null }),
    });
    const nullUnitsRes = await new SupabaseOutboxSyncAdapter(conflictNullUnitsClient).pushAction(
      makeOutboxItem(),
    );
    expect(nullUnitsRes.status).toBe('conflict');
    if (nullUnitsRes.status === 'conflict') {
      expect(nullUnitsRes.serverUnits).toEqual([]);
    }

    const conflictUnitErrorClient = createMockSupabaseClient({
      rpc: async () => ({
        data: {
          status: 'conflict',
          idempotentReplay: false,
          serverRevision: 3,
          authoritativeState: {
            mediaId: toSupabaseUuid('media-1'),
            status: 'planned',
            score: null,
            isFavorite: false,
            privateNote: null,
            showInShowcase: false,
            activeRunId: '550e8400-e29b-41d4-a716-446655440010',
            runCount: 1,
            revision: 3,
            updatedAt: '2026-03-01T01:00:00.000Z',
          },
        },
        error: null,
      }),
      fromSelect: async () => ({ data: null, error: { message: 'Failed to fetch', status: 503 } }),
    });
    const unitErrRes = await new SupabaseOutboxSyncAdapter(conflictUnitErrorClient).pushAction(
      makeOutboxItem(),
    );
    expect(unitErrRes.status).toBe('retryableError');

    const authErrorRes = await new SupabaseOutboxSyncAdapter(
      createMockSupabaseClient({
        rpc: async () => ({ data: null, error: { message: 'UNAUTHORIZED', status: 401 } }),
      }),
    ).pushAction(makeOutboxItem());
    expect(authErrorRes.status).toBe('authError');
    if (authErrorRes.status === 'authError') {
      expect(authErrorRes.error.kind).toBe('reauthRequired');
    }

    const mismatchRes = await new SupabaseOutboxSyncAdapter(
      createMockSupabaseClient({
        rpc: async () => ({ data: null, error: { message: 'ACTION_ID_PAYLOAD_MISMATCH' } }),
      }),
    ).pushAction(makeOutboxItem());
    expect(mismatchRes.status).toBe('payloadMismatch');
    if (mismatchRes.status === 'payloadMismatch') {
      expect(mismatchRes.error.kind).toBe('conflict');
    }

    const networkRes = await new SupabaseOutboxSyncAdapter(
      createMockSupabaseClient({
        rpc: async () => {
          throw new Error('ECONNRESET');
        },
      }),
    ).pushAction(makeOutboxItem());
    expect(networkRes.status).toBe('retryableError');
    if (networkRes.status === 'retryableError') {
      expect(networkRes.error.kind).toBe('network');
      expect(networkRes.error.retryable).toBe(true);
    }

    expect(capturedReports.length).toBeGreaterThanOrEqual(2);
    const realTypedClient = createManguxSupabaseClient({
      url: 'https://example.supabase.co',
      publishableKey: 'sb_publishable_test_key',
    });
    expect(realTypedClient).not.toBeNull();
    expect(createDefaultOutboxSyncAdapter(null)).toBeNull();
    expect(createDefaultOutboxSyncAdapter(realTypedClient)).not.toBeNull();
    await realTypedClient?.auth.stopAutoRefresh();
  });

  it('commits guest merge batches via merge_guest_batch and preserves guest data on conflicts or failures', async () => {
    const repo = new SqliteLibraryRepository(new MemorySqliteDriver(), { now: makeClock() });
    await repo.initialize();

    const accountScope = createUserScopeId('user-merge');
    await repo.addOrGetEntry({
      scopeId: GUEST_SCOPE_ID,
      media: makeMediaSnapshot({ mediaId: 'media-guest-1', title: 'Guest Anime' }),
    });
    await repo.setScore({
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'media-guest-1',
      uiScore: 8.5,
    });

    const sent: { payload: Record<string, unknown> | null } = { payload: null };
    const conflictAdapter = new SupabaseGuestMergeAdapter(
      createMockSupabaseClient({
        rpc: async (_fn, args) => {
          sent.payload = args;
          return {
            data: {
              batchId: toSupabaseUuid('batch-conflict'),
              mergedCount: 0,
              conflictCount: 1,
              conflicts: [{ mediaId: toSupabaseUuid('media-guest-1') }],
              idempotentReplay: false,
            },
            error: null,
          };
        },
      }),
    );

    const failedMerge = await executeGuestMerge(
      repo,
      accountScope,
      'batch-conflict',
      { conflictChoices: {}, includeManualMediaIds: [] },
      conflictAdapter,
    );
    expect(failedMerge.status).toBe('failed');
    if (failedMerge.status === 'failed') {
      expect(failedMerge.guestPreserved).toBe(true);
      expect(failedMerge.error.kind).toBe('conflict');
    }
    expect(await repo.listEntries(GUEST_SCOPE_ID)).toHaveLength(1);
    expect(sent.payload?.p_batch_id).toBe(toSupabaseUuid('batch-conflict'));

    const mismatchRes = await new SupabaseGuestMergeAdapter(
      createMockSupabaseClient({
        rpc: async () => ({ data: null, error: { message: 'BATCH_ID_PAYLOAD_MISMATCH' } }),
      }),
    ).commitBatch({
      accountScopeId: accountScope,
      batchId: 'batch-1',
      entries: [],
      unitProgress: [],
      manualMedia: [],
    });
    expect(mismatchRes.status).toBe('failed');
    if (mismatchRes.status === 'failed') {
      expect(mismatchRes.error.kind).toBe('conflict');
    }

    const authFailRes = await new SupabaseGuestMergeAdapter(
      createMockSupabaseClient({
        rpc: async () => ({ data: null, error: { message: 'JWT expired', status: 401 } }),
      }),
    ).commitBatch({
      accountScopeId: accountScope,
      batchId: 'batch-1',
      entries: [],
      unitProgress: [],
      manualMedia: [],
    });
    expect(authFailRes.status).toBe('failed');
    if (authFailRes.status === 'failed') {
      expect(authFailRes.error.kind).toBe('reauthRequired');
    }

    const successAdapter = new SupabaseGuestMergeAdapter(
      createMockSupabaseClient({
        rpc: async () => ({
          data: {
            batchId: toSupabaseUuid('batch-ok'),
            mergedCount: 1,
            conflictCount: 0,
            conflicts: [],
            idempotentReplay: true,
          },
          error: null,
        }),
      }),
    );
    const committedMerge = await executeGuestMerge(
      repo,
      accountScope,
      'batch-ok',
      { conflictChoices: {}, includeManualMediaIds: [] },
      successAdapter,
    );
    expect(committedMerge.status).toBe('committed');
    if (committedMerge.status === 'committed') {
      expect(committedMerge.alreadyApplied).toBe(true);
      expect(committedMerge.guestCleared).toBe(true);
    }
    expect(await repo.listEntries(GUEST_SCOPE_ID)).toHaveLength(0);
    expect(await repo.listEntries(accountScope)).toHaveLength(1);

    const realTypedClient = createManguxSupabaseClient({
      url: 'https://example.supabase.co',
      publishableKey: 'sb_publishable_test_key',
    });
    expect(createDefaultGuestMergeRemoteAdapter(null)).toBeNull();
    expect(createDefaultGuestMergeRemoteAdapter(realTypedClient)).not.toBeNull();
  });

  it('pulls remote snapshot via SupabaseLibraryPullAdapter and skips overwriting pending or conflicted media', async () => {
    const repo = new SqliteLibraryRepository(new MemorySqliteDriver(), { now: makeClock() });
    await repo.initialize();

    const scopeId = createUserScopeId('user-pull');
    await repo.addOrGetEntry({
      scopeId,
      media: makeMediaSnapshot({ mediaId: 'media-pending', title: 'Local Pending Title' }),
    });
    await repo.setScore({
      scopeId,
      mediaId: 'media-pending',
      uiScore: 9.5,
    });

    const pullClient = createMockSupabaseClient({
      fromSelect: async (table) => {
        if (table === 'user_media') {
          return {
            data: [
              {
                id: 'remote-um-pending',
                media_id: 'media-pending',
                media_kind: 'anime',
                tracking_format: 'episode',
                status: 'dropped',
                score: 20,
                is_favorite: false,
                private_note: 'Stale remote',
                show_in_showcase: false,
                active_run_id: 'run-remote-1',
                run_count: 1,
                chapter_progress_mode: 'units',
                chapter_counter: 0,
                chapter_last_label: null,
                volume_count: 0,
                is_manual: false,
                snapshot_title: 'Remote Overwrite Attempt',
                snapshot_poster_url: null,
                revision: 5,
                updated_at: '2026-03-01T02:00:00.000Z',
              },
              {
                id: 'remote-um-clean',
                media_id: 'media-clean',
                media_kind: 'manga',
                tracking_format: 'chapter',
                status: 'inProgress',
                score: 85,
                is_favorite: true,
                private_note: 'Great read',
                show_in_showcase: true,
                active_run_id: 'run-remote-2',
                run_count: 1,
                chapter_progress_mode: 'units',
                chapter_counter: 0,
                chapter_last_label: null,
                volume_count: 2,
                is_manual: false,
                snapshot_title: 'Clean Remote Manga',
                snapshot_poster_url: 'https://example.com/poster.jpg',
                revision: 3,
                updated_at: '2026-03-01T02:05:00.000Z',
              },
            ],
            error: null,
          };
        }
        return {
          data: [
            {
              id: 'remote-up-1',
              media_id: 'media-clean',
              unit_id: 'ch-1',
              run_id: 'run-remote-2',
              unit_type: 'chapter',
              runtime_minutes: null,
              runtime_is_estimate: false,
              completed_at: '2026-03-01T02:04:00.000Z',
              undone_at: null,
              last_action_id: 'act-remote-ch-1',
            },
            {
              id: 'remote-up-pending',
              media_id: 'media-pending',
              unit_id: 'ep-99',
              run_id: 'run-remote-1',
              unit_type: 'episode',
              runtime_minutes: 24,
              runtime_is_estimate: false,
              completed_at: '2026-03-01T02:04:00.000Z',
              undone_at: null,
              last_action_id: 'act-remote-ep-99',
            },
          ],
          error: null,
        };
      },
    });

    const pullAdapter = new SupabaseLibraryPullAdapter(pullClient);
    const pullResult = await pullAccountSnapshot(repo, scopeId, pullAdapter);

    expect(pullResult.status).toBe('applied');
    if (pullResult.status === 'applied') {
      expect(pullResult.appliedEntryCount).toBe(1);
      expect(pullResult.skippedPendingMediaCount).toBe(1);
      expect(pullResult.appliedUnitCount).toBe(1);
    }

    const preservedPending = await repo.getEntry(scopeId, 'media-pending');
    expect(preservedPending?.score).toBe(95);
    expect(preservedPending?.status).toBe('planned');
    expect(preservedPending?.syncState).toBe('pending');
    expect(await repo.listUnitProgress(scopeId, 'media-pending')).toHaveLength(0);

    const appliedClean = await repo.getEntry(scopeId, 'media-clean');
    expect(appliedClean?.snapshotTitle).toBe('Clean Remote Manga');
    expect(appliedClean?.syncState).toBe('synced');
    expect(appliedClean?.chapterProgress).toEqual({
      mode: 'units',
      completedUnitIds: ['ch-1'],
      volumeCount: 2,
    });
    expect(await repo.listUnitProgress(scopeId, 'media-clean')).toHaveLength(1);

    const guestPull = await pullAccountSnapshot(repo, GUEST_SCOPE_ID, pullAdapter);
    expect(guestPull.status).toBe('guestScope');

    const realTypedClient = createManguxSupabaseClient({
      url: 'https://example.supabase.co',
      publishableKey: 'sb_publishable_test_key',
    });
    expect(createDefaultLibraryPullAdapter(null)).toBeNull();
    expect(createDefaultLibraryPullAdapter(realTypedClient)).not.toBeNull();
    await realTypedClient?.auth.stopAutoRefresh();
  });

  it('enforces single-flight per scope, exponential backoff, abort on account switch, reconnect trigger, and auth error halt', async () => {
    const repo = new SqliteLibraryRepository(new MemorySqliteDriver(), { now: makeClock() });
    await repo.initialize();

    const scopeA = createUserScopeId('user-a');
    const scopeB = createUserScopeId('user-b');
    await repo.addOrGetEntry({
      scopeId: scopeA,
      media: makeMediaSnapshot({ mediaId: 'media-a' }),
    });

    expect(computeSyncBackoffMs(1, { random: () => 0 })).toBe(1000);
    expect(computeSyncBackoffMs(2, { random: () => 0 })).toBe(2000);
    expect(computeSyncBackoffMs(3, { random: () => 0 })).toBe(4000);
    expect(computeSyncBackoffMs(7, { random: () => 1 })).toBe(60_000);

    let activePushCount = 0;
    let maxConcurrentPush = 0;
    const firstPushHandle: { resolve: (() => void) | null } = { resolve: null };
    const abortedSignals: boolean[] = [];

    const orchestrator = new LibrarySyncOrchestrator({
      repository: repo,
      outboxAdapter: {
        pushAction: () => {
          activePushCount += 1;
          maxConcurrentPush = Math.max(maxConcurrentPush, activePushCount);
          return new Promise((resolve) => {
            firstPushHandle.resolve = () => {
              activePushCount -= 1;
              resolve({ status: 'accepted', serverRevision: 1, alreadyApplied: false });
            };
          });
        },
      },
      pullAdapter: {
        pullSnapshot: async (_scopeId, signal) => {
          if (signal?.aborted === true) {
            abortedSignals.push(true);
            return { status: 'aborted' };
          }
          return { status: 'ok', entries: [], unitProgress: [] };
        },
      },
      isOnline: () => true,
    });

    orchestrator.setScope(scopeA, true);
    const secondFlight = orchestrator.triggerFullSync();
    expect(orchestrator.isSyncInFlight()).toBe(true);
    await flushMicrotasks();
    expect(activePushCount).toBe(1);

    firstPushHandle.resolve?.();
    const res = await secondFlight;
    expect(maxConcurrentPush).toBe(1);
    expect(res.status).toBe('completed');
    orchestrator.stop();

    let abortObserved = false;
    const slowPushHandle: { release: (() => void) | null } = { release: null };
    await repo.setScore({ scopeId: scopeA, mediaId: 'media-a', uiScore: 7 });

    const abortOrchestrator = new LibrarySyncOrchestrator({
      repository: repo,
      outboxAdapter: {
        pushAction: () =>
          new Promise((resolve) => {
            slowPushHandle.release = () => {
              resolve({ status: 'accepted', serverRevision: 2, alreadyApplied: false });
            };
          }),
      },
      pullAdapter: {
        pullSnapshot: async (_scopeId, signal) => {
          if (signal?.aborted === true) {
            abortObserved = true;
            return { status: 'aborted' };
          }
          return { status: 'ok', entries: [], unitProgress: [] };
        },
      },
      isOnline: () => true,
    });

    const slowPromise = (async () => {
      abortOrchestrator.setScope(scopeA, true);
      return abortOrchestrator.triggerFullSync();
    })();
    await flushMicrotasks();
    abortOrchestrator.setScope(scopeB, true);
    slowPushHandle.release?.();
    const slowRes = await slowPromise;
    expect(slowRes.status).toBe('aborted');
    expect(abortObserved).toBe(false);
    abortOrchestrator.stop();

    jest.useFakeTimers();
    let online = true;
    let shouldFail = true;
    let pushAttempts = 0;
    await repo.setScore({ scopeId: scopeA, mediaId: 'media-a', uiScore: 8 });

    const backoffOrchestrator = new LibrarySyncOrchestrator({
      repository: repo,
      outboxAdapter: {
        pushAction: async () => {
          pushAttempts += 1;
          if (shouldFail) {
            return {
              status: 'retryableError',
              error: createAppError({
                kind: 'network',
                messageKey: 'errors:network',
                retryable: true,
              }),
            };
          }
          return { status: 'accepted', serverRevision: 3, alreadyApplied: false };
        },
      },
      pullAdapter: {
        pullSnapshot: async () => ({ status: 'ok', entries: [], unitProgress: [] }),
      },
      isOnline: () => online,
      jitterRatio: 0,
      random: () => 0,
    });

    backoffOrchestrator.setScope(scopeA, true);
    await flushMicrotasks();
    expect(pushAttempts).toBe(1);
    expect(backoffOrchestrator.getFailureCount()).toBe(1);

    await jest.advanceTimersByTimeAsync(1000);
    await flushMicrotasks();
    expect(pushAttempts).toBe(2);
    expect(backoffOrchestrator.getFailureCount()).toBe(2);

    online = false;
    await jest.advanceTimersByTimeAsync(2000);
    await flushMicrotasks();
    expect(pushAttempts).toBe(2);

    online = true;
    shouldFail = false;
    backoffOrchestrator.handleReconnect();
    await flushMicrotasks();
    expect(pushAttempts).toBe(3);
    expect(backoffOrchestrator.getFailureCount()).toBe(0);
    backoffOrchestrator.stop();

    const authErrors: AppError[] = [];
    let pullCallsAfterAuth = 0;
    const authPullAdapter: LibraryPullAdapter = {
      pullSnapshot: async () => {
        pullCallsAfterAuth += 1;
        return {
          status: 'error',
          error: createAppError({
            kind: 'reauthRequired',
            messageKey: 'errors:reauthRequired',
            retryable: false,
          }),
        };
      },
    };

    const authOrchestrator = new LibrarySyncOrchestrator({
      repository: repo,
      outboxAdapter: {
        pushAction: async () => ({ status: 'accepted', serverRevision: 4, alreadyApplied: false }),
      },
      pullAdapter: authPullAdapter,
      onAuthError: (err) => {
        authErrors.push(err);
      },
      isOnline: () => true,
    });

    authOrchestrator.setScope(scopeA, true);
    const pullAuthCycle = await authOrchestrator.triggerFullSync();
    expect(pullAuthCycle.status).toBe('authError');
    expect(authErrors).toHaveLength(1);
    expect(authErrors[0]?.kind).toBe('reauthRequired');

    authOrchestrator.handleForeground();
    expect(pullCallsAfterAuth).toBe(1);
    authOrchestrator.stop();

    await repo.setScore({ scopeId: scopeA, mediaId: 'media-a', uiScore: 9 });
    const outboxAuthErrors: AppError[] = [];
    const outboxAuthOrchestrator = new LibrarySyncOrchestrator({
      repository: repo,
      outboxAdapter: {
        pushAction: async () => ({
          status: 'authError',
          error: createAppError({
            kind: 'reauthRequired',
            messageKey: 'errors:reauthRequired',
            retryable: false,
          }),
        }),
      },
      pullAdapter: {
        pullSnapshot: async () => ({ status: 'ok', entries: [], unitProgress: [] }),
      },
      onAuthError: (err) => {
        outboxAuthErrors.push(err);
      },
      isOnline: () => true,
    });
    outboxAuthOrchestrator.setScope(scopeA, true);
    const outboxAuthCycle = await outboxAuthOrchestrator.triggerFullSync();
    expect(outboxAuthCycle.status).toBe('authError');
    expect(outboxAuthErrors).toHaveLength(1);
    expect(outboxAuthErrors[0]?.kind).toBe('reauthRequired');
    outboxAuthOrchestrator.stop();

    expect(abortedSignals).toEqual([]);
    expect(typeof AppState.addEventListener).toBe('function');
    jest.useRealTimers();
  });
});

export type { GuestMergeCommitPayload, UnitProgressRecord, UserMediaEntry };
