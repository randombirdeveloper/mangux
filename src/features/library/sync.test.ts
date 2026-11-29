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
import {
  createDefaultObservabilitySink,
  getActiveTelemetryHealthSnapshot,
  setBetaTelemetryOptIn,
  setObservabilitySink,
  type ObservabilitySink,
} from '@/lib/observability';
import { createAppQueryClient } from '@/lib/query';
import { MemorySqliteDriver, isValidUuid } from '@/lib/storage';
import { createManguxSupabaseClient } from '@/lib/supabase';
import { createAppError, type AppError, type UnitProgressRecord, type UserMediaEntry } from '@/types';
import { executeGuestMerge, type GuestMergeCommitPayload } from './guest-merge';
import { flushOutbox } from './outbox';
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
  type SupabasePullQuery,
} from './supabase-library-pull';
import {
  SupabaseOutboxSyncAdapter,
  createDefaultOutboxSyncAdapter,
  type SupabaseOutboxQuery,
  type SupabaseOutboxRpcClient,
} from './supabase-outbox-adapter';
import { LibrarySyncOrchestrator, computeSyncBackoffMs } from './sync-orchestrator';
import { useSyncStore } from './sync-store';
import { resolveEffectiveMergeBatchId } from './use-guest-merge';
import { collectAndReportSyncQueueMetrics } from './use-library-sync';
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
    args?: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: unknown }>;
  readonly fromSelect?: (
    table: string,
    filters: Readonly<Record<string, unknown>>,
    meta: {
      readonly columns: string;
      readonly range: readonly [number, number] | null;
      readonly order: { readonly column: string; readonly ascending: boolean } | null;
    },
  ) => Promise<{ data: unknown; error: unknown }>;
}

function createMockSupabaseClient(
  handlers: MockSupabaseHandlers,
): SupabaseOutboxRpcClient & SupabaseGuestMergeRpcClient & SupabaseLibraryPullClient {
  return {
    rpc: (fnName: string, args?: Record<string, unknown>) => {
      const execute = (): Promise<{ data: unknown; error: unknown }> => {
        if (handlers.rpc === undefined) {
          if (fnName === 'get_account_sync_snapshot_meta') {
            return Promise.resolve({
              data: {
                isDeleted: false,
                serverEpoch: 1000,
                maxRevision: 1,
                entryCount: 0,
                unitProgressCount: 0,
              },
              error: null,
            });
          }
          return Promise.resolve({ data: null, error: null });
        }
        return handlers.rpc(fnName, args ?? {});
      };

      const rpcBuilder: SupabaseOutboxQuery & SupabasePullQuery = {
        abortSignal: (_signal: AbortSignal) => execute(),
        then: (onfulfilled, onrejected) => execute().then(onfulfilled, onrejected),
      };
      return rpcBuilder;
    },
    from: (table: string) => ({
      select: (columns: string) => {
        const filters: Record<string, unknown> = {};
        let rangeBounds: readonly [number, number] | null = null;
        let orderSpec: { readonly column: string; readonly ascending: boolean } | null = null;

        const execute = (): Promise<{ data: unknown; error: unknown }> =>
          handlers.fromSelect !== undefined
            ? handlers.fromSelect(table, filters, {
                columns,
                range: rangeBounds,
                order: orderSpec,
              })
            : Promise.resolve({ data: [], error: null });

        const builder: {
          eq: (col: string, val: unknown) => typeof builder;
          order: (col: string, opts?: { readonly ascending?: boolean }) => typeof builder;
          range: (from: number, to: number) => typeof builder;
          abortSignal: (_signal: AbortSignal) => Promise<{ data: unknown; error: unknown }>;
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
          order: (col: string, opts?: { readonly ascending?: boolean }) => {
            orderSpec = { column: col, ascending: opts?.ascending ?? true };
            return builder;
          },
          range: (from: number, to: number) => {
            rangeBounds = [from, to];
            return builder;
          },
          abortSignal: (_signal: AbortSignal) => execute(),
          then: (onfulfilled, onrejected) => execute().then(onfulfilled, onrejected),
        };
        return builder;
      },
    }),
  };
}

describe('Wave 2A Supabase sync adapters, pull sync, and orchestrator', () => {
  afterEach(() => {
    setBetaTelemetryOptIn(false);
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
        captured.rpcArgs = args ?? null;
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
          sent.payload = args ?? null;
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
        if (table === 'media') {
          return { data: [], error: null };
        }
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
        pullSnapshot: async (s, signal) => {
          if (signal?.aborted === true) {
            abortedSignals.push(true);
            return { status: 'aborted' };
          }
          return {
            status: 'ok',
            entries: await repo.listEntries(s),
            unitProgress: await repo.listUnitProgress(s),
          };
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
        pullSnapshot: async (s, signal) => {
          if (signal?.aborted === true) {
            abortObserved = true;
            return { status: 'aborted' };
          }
          return {
            status: 'ok',
            entries: await repo.listEntries(s),
            unitProgress: await repo.listUnitProgress(s),
          };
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
        pullSnapshot: async (s) => ({
          status: 'ok',
          entries: await repo.listEntries(s),
          unitProgress: await repo.listUnitProgress(s),
        }),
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
        pullSnapshot: async (s) => ({
          status: 'ok',
          entries: await repo.listEntries(s),
          unitProgress: await repo.listUnitProgress(s),
        }),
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

  it('paginates >1,050 rows with explicit columns, retries mid-pull revision changes, and reconciles remote deletions while protecting pending/conflict media', async () => {
    const repo = new SqliteLibraryRepository(new MemorySqliteDriver(), { now: makeClock() });
    await repo.initialize();
    const scopeId = createUserScopeId('user-paginated');

    const totalRemote = 1051;
    const allRemoteMedia = Array.from({ length: totalRemote }, (_, idx) => ({
      id: `um-${String(idx).padStart(4, '0')}`,
      media_id: `media-${String(idx).padStart(4, '0')}`,
      media_kind: 'anime',
      tracking_format: 'episode',
      status: 'inProgress',
      score: 80,
      is_favorite: false,
      private_note: null,
      show_in_showcase: false,
      active_run_id: 'run-1',
      run_count: 1,
      chapter_progress_mode: 'units',
      chapter_counter: 0,
      chapter_last_label: null,
      volume_count: 0,
      is_manual: idx === 0,
      snapshot_title: `Title ${idx}`,
      snapshot_poster_url: null,
      revision: 2,
      updated_at: '2026-03-01T02:00:00.000Z',
    }));
    const allRemoteUnits = Array.from({ length: totalRemote }, (_, idx) => ({
      id: `up-${String(idx).padStart(4, '0')}`,
      media_id: `media-${String(idx).padStart(4, '0')}`,
      unit_id: 'ep-1',
      run_id: 'run-1',
      unit_type: 'episode',
      runtime_minutes: 24,
      runtime_is_estimate: false,
      completed_at: '2026-03-01T02:00:00.000Z',
      undone_at: null,
      last_action_id: `act-${idx}`,
    }));
    const allRemoteManuals = [
      {
        id: 'media-0000',
        kind: 'anime',
        tracking_format: 'episode',
        original_title: 'Title 0',
        total_units: 12,
        runtime_minutes: 24,
        release_status: 'ongoing',
        created_at: '2026-03-01T01:00:00.000Z',
        updated_at: '2026-03-01T02:00:00.000Z',
      },
    ];

    const observedColumns: string[] = [];
    const observedRanges: Array<readonly [number, number] | null> = [];
    let metaCalls = 0;

    const paginatedClient = createMockSupabaseClient({
      rpc: async (fnName) => {
        if (fnName === 'get_account_sync_snapshot_meta') {
          metaCalls += 1;
          const rev = metaCalls === 1 ? 10 : 11;
          return {
            data: {
              isDeleted: false,
              serverEpoch: 1000,
              maxRevision: rev,
              entryCount: totalRemote,
              unitProgressCount: totalRemote,
            },
            error: null,
          };
        }
        return { data: null, error: null };
      },
      fromSelect: async (table, _filters, meta) => {
        observedColumns.push(meta.columns);
        if (table === 'user_media') {
          observedRanges.push(meta.range);
          expect(meta.order).toEqual({ column: 'id', ascending: true });
          const [from, to] = meta.range ?? [0, 499];
          return { data: allRemoteMedia.slice(from, to + 1), error: null };
        }
        if (table === 'user_unit_progress') {
          const [from, to] = meta.range ?? [0, 499];
          return { data: allRemoteUnits.slice(from, to + 1), error: null };
        }
        const [from, to] = meta.range ?? [0, 499];
        return { data: allRemoteManuals.slice(from, to + 1), error: null };
      },
    });

    const pullAdapter = new SupabaseLibraryPullAdapter(paginatedClient, { pageSize: 500 });
    const pullRes = await pullAccountSnapshot(repo, scopeId, pullAdapter);
    expect(pullRes.status).toBe('applied');
    if (pullRes.status === 'applied') {
      expect(pullRes.appliedEntryCount).toBe(1051);
      expect(pullRes.appliedUnitCount).toBe(1051);
    }
    expect(metaCalls).toBe(4);
    expect(observedColumns.every((col) => col !== '*')).toBe(true);
    expect(observedRanges).toEqual([
      [0, 499],
      [500, 999],
      [1000, 1499],
      [0, 499],
      [500, 999],
      [1000, 1499],
    ]);
    expect(await repo.listManualMedia(scopeId)).toHaveLength(1);

    let unstableMetaCalls = 0;
    const unstableAdapter = new SupabaseLibraryPullAdapter(
      createMockSupabaseClient({
        rpc: async () => {
          unstableMetaCalls += 1;
          return {
            data: {
              isDeleted: false,
              serverEpoch: 1000,
              maxRevision: unstableMetaCalls,
              entryCount: 0,
              unitProgressCount: 0,
            },
            error: null,
          };
        },
      }),
      { maxConsistencyAttempts: 3 },
    );
    const unstableRes = await unstableAdapter.pullSnapshot(scopeId);
    expect(unstableRes.status).toBe('error');
    expect(unstableMetaCalls).toBe(6);

    const reconcileRepo = new SqliteLibraryRepository(new MemorySqliteDriver(), { now: makeClock() });
    await reconcileRepo.initialize();
    const recScope = createUserScopeId('user-reconcile');

    await reconcileRepo.addOrGetEntry({
      scopeId: recScope,
      media: makeMediaSnapshot({ mediaId: 'synced-deleted', title: 'Synced Deleted' }),
      actionId: 'add-sd',
    });
    await reconcileRepo.markOutboxSynced(recScope, 'add-sd', 1);

    await reconcileRepo.addOrGetEntry({
      scopeId: recScope,
      media: makeMediaSnapshot({ mediaId: 'pending-local', title: 'Pending Local' }),
      actionId: 'add-pl',
    });

    await reconcileRepo.addOrGetEntry({
      scopeId: recScope,
      media: makeMediaSnapshot({ mediaId: 'conflict-local', title: 'Conflict Local' }),
      actionId: 'add-cl',
    });
    const conflictBase = await reconcileRepo.getEntry(recScope, 'conflict-local');
    if (conflictBase !== null) {
      await reconcileRepo.markEntryConflict(recScope, 'conflict-local', 'add-cl', {
        mediaId: 'conflict-local',
        serverRevision: 2,
        serverEntry: { ...conflictBase, score: 50, revision: 2, syncState: 'synced' },
        serverUnits: [],
        conflicts: [],
        detectedAt: '2026-03-01T00:00:00.000Z',
      });
    }

    const emptyRemotePullAdapter = new SupabaseLibraryPullAdapter(
      createMockSupabaseClient({
        fromSelect: async () => ({ data: [], error: null }),
      }),
    );
    const recPull = await pullAccountSnapshot(reconcileRepo, recScope, emptyRemotePullAdapter);
    expect(recPull.status).toBe('applied');
    expect(await reconcileRepo.getEntry(recScope, 'synced-deleted')).toBeNull();
    expect(await reconcileRepo.getEntry(recScope, 'pending-local')).not.toBeNull();
    expect(await reconcileRepo.getEntry(recScope, 'conflict-local')).not.toBeNull();
  });

  it('wipes local scope, clears Query cache, resets sync store, and invokes onAccountDeleted when second device detects deletion', async () => {
    useSyncStore.getState().resetSyncStore();
    const repo = new SqliteLibraryRepository(new MemorySqliteDriver(), { now: makeClock() });
    await repo.initialize();

    const scopeId = createUserScopeId('deleted-user');
    await repo.addOrGetEntry({
      scopeId,
      media: makeMediaSnapshot({ mediaId: 'media-del-1' }),
    });

    const queryClient = createAppQueryClient();
    queryClient.setQueryData(['library', scopeId], ['cached-entry']);

    const deletedAdapter = new SupabaseLibraryPullAdapter(
      createMockSupabaseClient({
        rpc: async () => ({
          data: {
            isDeleted: true,
            serverEpoch: 1000,
            maxRevision: 1,
            entryCount: 0,
            unitProgressCount: 0,
          },
          error: null,
        }),
      }),
    );

    const onAccountDeleted = jest.fn();
    const orchestrator = new LibrarySyncOrchestrator({
      repository: repo,
      outboxAdapter: null,
      pullAdapter: deletedAdapter,
      queryClient,
      onAccountDeleted,
      isOnline: () => true,
    });

    orchestrator.setScope(scopeId, true);
    const res = await orchestrator.triggerFullSync();
    expect(res).toEqual({ status: 'accountDeleted', kind: 'accountDeleted', scopeId });
    expect(await repo.listEntries(scopeId)).toHaveLength(0);
    expect(queryClient.getQueryData(['library', scopeId])).toBeUndefined();
    expect(onAccountDeleted).toHaveBeenCalledWith(scopeId);
    orchestrator.stop();
    queryClient.clear();
  });

  it('sends per-entry resolutions and manualMedia in SupabaseGuestMergeAdapter and passes AbortSignal in outbox pushAction', async () => {
    const repo = new SqliteLibraryRepository(new MemorySqliteDriver(), { now: makeClock() });
    await repo.initialize();
    const accountScope = createUserScopeId('user-merge-hardened');

    await repo.addOrGetEntry({
      scopeId: GUEST_SCOPE_ID,
      media: makeMediaSnapshot({ mediaId: 'conflict-m', title: 'Conflict Entry' }),
    });
    await repo.setScore({ scopeId: GUEST_SCOPE_ID, mediaId: 'conflict-m', uiScore: 6 });

    const manualCreated = await repo.createManualMedia({
      scopeId: GUEST_SCOPE_ID,
      input: { kind: 'manga', title: 'Guest Manual Manga', totalUnits: 25 },
    });

    await repo.addOrGetEntry({
      scopeId: accountScope,
      media: makeMediaSnapshot({ mediaId: 'conflict-m', title: 'Conflict Entry' }),
    });
    await repo.setScore({ scopeId: accountScope, mediaId: 'conflict-m', uiScore: 9 });

    const capturedPayloads: Array<Record<string, unknown>> = [];
    const mergeAdapter = new SupabaseGuestMergeAdapter(
      createMockSupabaseClient({
        rpc: async (_fn, args) => {
          if (args !== undefined) {
            capturedPayloads.push(args);
          }
          return {
            data: {
              batchId: toSupabaseUuid('batch-manual-res'),
              mergedCount: 2,
              conflictCount: 0,
              conflicts: [],
              idempotentReplay: false,
            },
            error: null,
          };
        },
      }),
    );

    const mergeResult = await executeGuestMerge(
      repo,
      accountScope,
      'batch-manual-res',
      {
        conflictChoices: { 'conflict-m': 'keepAccount' },
        includeManualMediaIds: [manualCreated.entry.mediaId],
      },
      mergeAdapter,
    );
    expect(mergeResult.status).toBe('committed');
    expect(capturedPayloads).toHaveLength(1);

    const rpcPayload = capturedPayloads[0]?.p_payload;
    expect(rpcPayload).toMatchObject({
      entries: expect.arrayContaining([
        expect.objectContaining({
          mediaId: toSupabaseUuid('conflict-m'),
          resolution: 'keep_account',
        }),
        expect.objectContaining({
          mediaId: toSupabaseUuid(manualCreated.entry.mediaId),
          resolution: 'keep_guest',
        }),
      ]),
      manualMedia: [
        expect.objectContaining({
          id: toSupabaseUuid(manualCreated.manualMedia.id),
          title: 'Guest Manual Manga',
          totalUnits: 25,
        }),
      ],
    });

    const controller = new AbortController();
    let seenAbortSignal = false;
    const outboxAbortAdapter = new SupabaseOutboxSyncAdapter({
      rpc: () => {
        const fallbackPromise = Promise.resolve({ data: null, error: null });
        return {
          abortSignal: async (sig: AbortSignal) => {
            seenAbortSignal = sig === controller.signal;
            return {
              data: { status: 'applied', idempotentReplay: false, revision: 2 },
              error: null,
            };
          },
          then: <TResult1 = { data: unknown; error: unknown }, TResult2 = never>(
            onfulfilled?:
              | ((value: { data: unknown; error: unknown }) => TResult1 | PromiseLike<TResult1>)
              | null,
            onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
          ) => fallbackPromise.then(onfulfilled, onrejected),
        };
      },
      from: () => ({
        select: () => ({
          eq: () => Promise.resolve({ data: [], error: null }),
        }),
      }),
    });

    await repo.addOrGetEntry({
      scopeId: accountScope,
      media: makeMediaSnapshot({ mediaId: 'sig-item' }),
      actionId: 'act-sig',
    });
    const flushRes = await flushOutbox(repo, accountScope, outboxAbortAdapter, {
      signal: controller.signal,
    });
    expect(flushRes.stoppedReason).toBe('completed');
    expect(seenAbortSignal).toBe(true);

    const firstAttempt = resolveEffectiveMergeBatchId(null, 'batch-1', {
      conflictChoices: { 'conflict-m': 'keepAccount' },
      includeManualMediaIds: ['m-1'],
    });
    expect(firstAttempt.batchId).toBe('batch-1');
    expect(firstAttempt.rotated).toBe(false);

    const sameResRetry = resolveEffectiveMergeBatchId(
      { batchId: 'batch-1', signature: firstAttempt.signature, failed: true },
      'batch-1',
      {
        conflictChoices: { 'conflict-m': 'keepAccount' },
        includeManualMediaIds: ['m-1'],
      },
    );
    expect(sameResRetry.batchId).toBe('batch-1');
    expect(sameResRetry.rotated).toBe(false);

    const changedResRetry = resolveEffectiveMergeBatchId(
      { batchId: 'batch-1', signature: firstAttempt.signature, failed: true },
      'batch-1',
      {
        conflictChoices: { 'conflict-m': 'keepGuest' },
        includeManualMediaIds: ['m-1'],
      },
    );
    expect(changedResRetry.rotated).toBe(true);
    expect(changedResRetry.batchId).not.toBe('batch-1');
    expect(isValidUuid(changedResRetry.batchId)).toBe(true);
  });

  it('syncs set_episode_progress, set_chapter_units, resolve_conflict episode fields, pull episodeProgress, and guest merge episode fields', async () => {
    const capturedCalls: Array<Record<string, unknown>> = [];
    const pushClient = createMockSupabaseClient({
      rpc: async (_fn, args) => {
        if (args !== undefined) {
          capturedCalls.push(args);
        }
        return {
          data: {
            status: 'applied',
            idempotentReplay: false,
            revision: capturedCalls.length + 1,
            mediaId: toSupabaseUuid('media-ep-1'),
            eventType: 'set_episode_progress',
          },
          error: null,
        };
      },
    });

    const outboxAdapter = new SupabaseOutboxSyncAdapter(pushClient);

    const forwardEpRes = await outboxAdapter.pushAction(
      makeOutboxItem({
        actionId: 'act-ep-fwd',
        mediaId: 'media-ep-1',
        eventType: 'set_episode_progress',
        payloadJson: JSON.stringify({
          runId: 'run-1',
          previousEpisodeProgress: null,
          nextEpisodeProgress: { seasonNumber: 2, episodeNumber: 5 },
          completedUnits: ['s2e4', 's2e5'],
          undoneUnitIds: [],
          completedUnitPayloads: [
            {
              unitId: 's2e4',
              unitType: 'episode',
              runtimeMinutes: 24,
              runtimeIsEstimate: false,
            },
            {
              unitId: 's2e5',
              unitType: 'episode',
              runtimeMinutes: 24,
              runtimeIsEstimate: false,
            },
          ],
        }),
      }),
    );
    expect(forwardEpRes.status).toBe('accepted');
    expect(capturedCalls[0]?.p_action).toMatchObject({
      eventType: 'set_episode_progress',
      runId: toSupabaseUuid('run-1'),
      episodeSeasonNumber: 2,
      episodeNumber: 5,
      nextEpisodeProgress: { seasonNumber: 2, episodeNumber: 5 },
      undoneUnitIds: [],
      completedUnitPayloads: [
        {
          unitId: 's2e4',
          unitType: 'episode',
          runtimeMinutes: 24,
          runtimeIsEstimate: false,
        },
        {
          unitId: 's2e5',
          unitType: 'episode',
          runtimeMinutes: 24,
          runtimeIsEstimate: false,
        },
      ],
    });

    const undoEpRes = await outboxAdapter.pushAction(
      makeOutboxItem({
        actionId: 'act-ep-undo',
        mediaId: 'media-ep-1',
        eventType: 'set_episode_progress',
        payloadJson: JSON.stringify({
          undoneActionId: 'act-ep-fwd',
          runId: 'run-1',
          previousEpisodeProgress: { seasonNumber: 2, episodeNumber: 5 },
          nextEpisodeProgress: { seasonNumber: 2, episodeNumber: 3 },
          completedUnits: ['s2e3'],
          undoneUnitIds: ['s2e4', 's2e5'],
        }),
      }),
    );
    expect(undoEpRes.status).toBe('accepted');
    expect(capturedCalls[1]?.p_action).toMatchObject({
      eventType: 'set_episode_progress',
      episodeSeasonNumber: 2,
      episodeNumber: 3,
      undoneUnitIds: ['s2e4', 's2e5'],
      completedUnitPayloads: [
        {
          unitId: 's2e3',
          unitType: 'episode',
          runtimeMinutes: null,
          runtimeIsEstimate: false,
        },
      ],
    });

    const chapterRangeRes = await outboxAdapter.pushAction(
      makeOutboxItem({
        actionId: 'act-ch-range',
        mediaId: 'media-ch-1',
        eventType: 'set_chapter_units',
        payloadJson: JSON.stringify({
          runId: 'run-ch-1',
          previousChapterProgress: { mode: 'units', completedUnitIds: ['ch-1'], volumeCount: 1 },
          nextChapterProgress: {
            mode: 'units',
            completedUnitIds: ['ch-1', 'ch-2', 'ch-3'],
            volumeCount: 2,
          },
          completedUnits: ['ch-2', 'ch-3'],
          undoneUnitIds: [],
        }),
      }),
    );
    expect(chapterRangeRes.status).toBe('accepted');
    expect(capturedCalls[2]?.p_action).toMatchObject({
      eventType: 'set_chapter_units',
      runId: toSupabaseUuid('run-ch-1'),
      volumeCount: 2,
      completedUnits: ['ch-2', 'ch-3'],
      undoneUnitIds: [],
    });

    const resolveConflictRes = await outboxAdapter.pushAction(
      makeOutboxItem({
        actionId: 'act-resolve-ep',
        mediaId: 'media-ep-1',
        eventType: 'resolve_conflict',
        payloadJson: JSON.stringify({
          resolution: 'keepLocal',
          status: 'inProgress',
          score: 85,
          privateNote: null,
          isFavorite: false,
          showInShowcase: false,
          chapterProgress: { mode: 'units', completedUnitIds: [], volumeCount: 0 },
          episodeProgress: { seasonNumber: 3, episodeNumber: 7 },
          activeRunId: 'run-1',
          runCount: 1,
        }),
      }),
    );
    expect(resolveConflictRes.status).toBe('accepted');
    expect(capturedCalls[3]?.p_action).toMatchObject({
      eventType: 'resolve_conflict',
      episodeSeasonNumber: 3,
      episodeNumber: 7,
    });

    const epConflictClient = createMockSupabaseClient({
      rpc: async () => ({
        data: {
          status: 'conflict',
          idempotentReplay: false,
          field: 'set_episode_progress',
          serverRevision: 6,
          authoritativeState: {
            mediaId: toSupabaseUuid('media-ep-1'),
            status: 'inProgress',
            score: null,
            isFavorite: false,
            privateNote: null,
            showInShowcase: false,
            activeRunId: '550e8400-e29b-41d4-a716-446655440020',
            runCount: 1,
            chapterProgressMode: 'units',
            chapterCounter: 0,
            chapterLastLabel: null,
            volumeCount: 0,
            episodeSeasonNumber: 2,
            episodeNumber: '8.5000',
            revision: 6,
            updatedAt: '2026-03-01T01:00:00.000Z',
          },
        },
        error: null,
      }),
      fromSelect: async () => ({ data: [], error: null }),
    });
    const epConflictRes = await new SupabaseOutboxSyncAdapter(epConflictClient).pushAction(
      makeOutboxItem({
        actionId: 'act-ep-conflict',
        mediaId: 'media-ep-1',
        eventType: 'set_episode_progress',
        payloadJson: JSON.stringify({
          runId: 'run-1',
          previousEpisodeProgress: null,
          nextEpisodeProgress: { seasonNumber: 2, episodeNumber: 9 },
          completedUnits: [],
          undoneUnitIds: [],
          completedUnitPayloads: [],
        }),
      }),
    );
    expect(epConflictRes.status).toBe('conflict');
    if (epConflictRes.status === 'conflict') {
      expect(epConflictRes.serverEntry.episodeProgress).toEqual({
        seasonNumber: 2,
        episodeNumber: 8.5,
      });
    }

    const repo = new SqliteLibraryRepository(new MemorySqliteDriver(), { now: makeClock() });
    await repo.initialize();
    const pullScope = createUserScopeId('user-ep-pull');
    const observedPullColumns: string[] = [];

    const epPullClient = createMockSupabaseClient({
      fromSelect: async (table, _filters, meta) => {
        observedPullColumns.push(meta.columns);
        if (table === 'user_media') {
          return {
            data: [
              {
                id: 'um-ep-1',
                media_id: 'media-ep-pull',
                media_kind: 'series',
                tracking_format: 'episode',
                status: 'inProgress',
                score: null,
                is_favorite: false,
                private_note: null,
                show_in_showcase: false,
                active_run_id: 'run-ep-1',
                run_count: 1,
                chapter_progress_mode: 'units',
                chapter_counter: 0,
                chapter_last_label: null,
                volume_count: 0,
                episode_season_number: 2,
                episode_number: '5.5000',
                is_manual: false,
                snapshot_title: 'Pulled Series',
                snapshot_poster_url: null,
                revision: 2,
                updated_at: '2026-03-01T02:00:00.000Z',
              },
              {
                id: 'um-ep-null',
                media_id: 'media-ep-null',
                media_kind: 'movie',
                tracking_format: 'movie',
                status: 'planned',
                score: null,
                is_favorite: false,
                private_note: null,
                show_in_showcase: false,
                active_run_id: 'run-ep-2',
                run_count: 1,
                chapter_progress_mode: 'units',
                chapter_counter: 0,
                chapter_last_label: null,
                volume_count: 0,
                episode_season_number: null,
                episode_number: null,
                is_manual: false,
                snapshot_title: 'Pulled Movie',
                snapshot_poster_url: null,
                revision: 1,
                updated_at: '2026-03-01T02:00:00.000Z',
              },
            ],
            error: null,
          };
        }
        return { data: [], error: null };
      },
    });

    const pullRes = await pullAccountSnapshot(
      repo,
      pullScope,
      new SupabaseLibraryPullAdapter(epPullClient),
    );
    expect(pullRes.status).toBe('applied');
    expect(observedPullColumns.some((c) => c.includes('episode_season_number'))).toBe(true);
    expect(observedPullColumns.some((c) => c.includes('episode_number'))).toBe(true);

    const pulledSeries = await repo.getEntry(pullScope, 'media-ep-pull');
    expect(pulledSeries?.episodeProgress).toEqual({ seasonNumber: 2, episodeNumber: 5.5 });

    const pulledMovie = await repo.getEntry(pullScope, 'media-ep-null');
    expect(pulledMovie?.episodeProgress).toBeNull();

    const mergePayloads: Array<Record<string, unknown>> = [];
    const mergeAdapter = new SupabaseGuestMergeAdapter(
      createMockSupabaseClient({
        rpc: async (_fn, args) => {
          if (args !== undefined) {
            mergePayloads.push(args);
          }
          return {
            data: {
              batchId: toSupabaseUuid('batch-ep'),
              mergedCount: 2,
              conflictCount: 0,
              conflicts: [],
              idempotentReplay: false,
            },
            error: null,
          };
        },
      }),
    );

    const baseEntry: UserMediaEntry = {
      id: 'e-1',
      scopeId: pullScope,
      mediaId: 'media-ep-pull',
      mediaKind: 'series',
      trackingFormat: 'episode',
      status: 'inProgress',
      score: null,
      isFavorite: false,
      privateNote: null,
      showInShowcase: false,
      activeRunId: 'run-ep-1',
      runCount: 1,
      chapterProgress: { mode: 'units', completedUnitIds: [], volumeCount: 0 },
      episodeProgress: { seasonNumber: 3, episodeNumber: 12 },
      revision: 1,
      updatedAt: '2026-03-01T02:00:00.000Z',
      syncState: 'local',
      isManual: false,
      snapshotTitle: 'Pulled Series',
      snapshotPosterUrl: null,
      snapshotTotalUnits: 24,
      snapshotReleaseStatus: 'ongoing',
      snapshotRuntimeMinutes: 45,
    };

    const mergeRes = await mergeAdapter.commitBatch({
      accountScopeId: pullScope,
      batchId: 'batch-ep',
      entries: [
        baseEntry,
        {
          ...baseEntry,
          id: 'e-2',
          mediaId: 'media-ep-null',
          episodeProgress: null,
        },
      ],
      unitProgress: [],
      manualMedia: [],
    });
    expect(mergeRes.status).toBe('committed');
    expect(mergePayloads[0]?.p_payload).toMatchObject({
      entries: [
        expect.objectContaining({
          mediaId: toSupabaseUuid('media-ep-pull'),
          episodeSeasonNumber: 3,
          episodeNumber: 12,
          externalRef: 'media-ep-pull',
        }),
        expect.objectContaining({
          mediaId: toSupabaseUuid('media-ep-null'),
          episodeSeasonNumber: null,
          episodeNumber: null,
          externalRef: 'media-ep-null',
        }),
      ],
    });
  });

  it('preserves manhua media_kind in SupabaseLibraryPullAdapter and forwards externalRef in SupabaseGuestMergeAdapter', async () => {
    const repo = new SqliteLibraryRepository(new MemorySqliteDriver(), { now: makeClock() });
    await repo.initialize();
    const scopeId = createUserScopeId('user-manhua-pull');

    const pullClient = createMockSupabaseClient({
      fromSelect: async (table) => {
        if (table === 'user_media') {
          return {
            data: [
              {
                id: 'um-manhua-1',
                media_id: 'kitsu:manhua:801',
                media_kind: 'manhua',
                tracking_format: 'chapter',
                status: 'inProgress',
                score: 85,
                is_favorite: false,
                private_note: null,
                show_in_showcase: false,
                active_run_id: 'run-manhua-1',
                run_count: 1,
                chapter_progress_mode: 'counter',
                chapter_counter: 12.5,
                chapter_last_label: null,
                volume_count: 2,
                episode_season_number: null,
                episode_number: null,
                is_manual: false,
                snapshot_title: 'Cloud Sect',
                snapshot_poster_url: null,
                revision: 2,
                updated_at: '2026-03-01T02:00:00.000Z',
              },
            ],
            error: null,
          };
        }
        return { data: [], error: null };
      },
    });

    const pullRes = await pullAccountSnapshot(
      repo,
      scopeId,
      new SupabaseLibraryPullAdapter(pullClient),
    );
    expect(pullRes.status).toBe('applied');
    const pulledManhua = await repo.getEntry(scopeId, 'kitsu:manhua:801');
    expect(pulledManhua?.mediaKind).toBe('manhua');
    expect(pulledManhua?.trackingFormat).toBe('chapter');
    expect(pulledManhua?.chapterProgress).toEqual({
      mode: 'counter',
      chapterCount: 12.5,
      volumeCount: 2,
    });

    const mergePayloads: Array<Record<string, unknown>> = [];
    const mergeAdapter = new SupabaseGuestMergeAdapter(
      createMockSupabaseClient({
        rpc: async (_fn, args) => {
          if (args !== undefined) {
            mergePayloads.push(args);
          }
          return {
            data: {
              batchId: toSupabaseUuid('batch-manhua'),
              mergedCount: 1,
              conflictCount: 0,
              conflicts: [],
              idempotentReplay: false,
            },
            error: null,
          };
        },
      }),
    );

    const manhuaEntry: UserMediaEntry = {
      id: 'um-manhua-guest',
      scopeId: GUEST_SCOPE_ID,
      mediaId: 'mangaupdates:manhua:980101',
      mediaKind: 'manhua',
      trackingFormat: 'chapter',
      status: 'inProgress',
      score: null,
      isFavorite: false,
      privateNote: null,
      showInShowcase: false,
      activeRunId: 'run-guest-manhua',
      runCount: 1,
      chapterProgress: { mode: 'counter', chapterCount: 12.5, volumeCount: 3 },
      episodeProgress: null,
      revision: 1,
      updatedAt: '2026-03-01T02:00:00.000Z',
      syncState: 'local',
      isManual: false,
      snapshotTitle: 'Cloud River',
      snapshotPosterUrl: null,
      snapshotTotalUnits: 120,
      snapshotReleaseStatus: 'ongoing',
      snapshotRuntimeMinutes: null,
    };

    const mergeRes = await mergeAdapter.commitBatch({
      accountScopeId: scopeId,
      batchId: 'batch-manhua',
      entries: [manhuaEntry],
      unitProgress: [],
      manualMedia: [],
    });
    expect(mergeRes.status).toBe('committed');
    expect(mergePayloads[0]?.p_payload).toMatchObject({
      entries: [
        expect.objectContaining({
          mediaId: toSupabaseUuid('mangaupdates:manhua:980101'),
          mediaKind: 'manhua',
          externalRef: 'mangaupdates:manhua:980101',
          chapterProgressMode: 'counter',
          chapterCounter: 12.5,
          volumeCount: 3,
        }),
      ],
    });
  });

  it('emits sync cycle telemetry, queue age metrics, and sanitized sync errors to ManagedObservabilitySink', async () => {
    const sink = createDefaultObservabilitySink({ endpointUrl: null });
    setObservabilitySink(sink);
    setBetaTelemetryOptIn(true);

    const startMs = Date.parse('2026-03-01T00:00:00.000Z');
    const repo = new SqliteLibraryRepository(new MemorySqliteDriver(), {
      now: makeClock(startMs),
    });
    await repo.initialize();

    const scopeId = createUserScopeId('user-telemetry-sync');
    await repo.addOrGetEntry({
      scopeId,
      media: makeMediaSnapshot({ mediaId: 'media-telemetry-1', title: 'Secret Sync Title' }),
    });

    const summaryBefore = await collectAndReportSyncQueueMetrics(
      repo,
      scopeId,
      () => startMs + 15_000,
    );
    expect(summaryBefore).toEqual({
      pendingCount: 1,
      failedCount: 0,
      conflictCount: 0,
    });

    let snapshot = getActiveTelemetryHealthSnapshot();
    expect(snapshot?.syncQueue).toEqual({
      lastPendingCount: 1,
      lastFailedCount: 0,
      lastConflictCount: 0,
      lastOldestPendingAgeMs: 14_000,
      maxObservedQueueAgeMs: 14_000,
    });

    let currentClockMs = 1_000;
    const failingOrchestrator = new LibrarySyncOrchestrator({
      repository: repo,
      outboxAdapter: {
        pushAction: async () => {
          currentClockMs += 45;
          return {
            status: 'retryableError',
            error: createAppError({
              kind: 'network',
              messageKey: 'errors:network',
              retryable: true,
            }),
          };
        },
      },
      pullAdapter: {
        pullSnapshot: async (s) => ({
          status: 'ok',
          entries: await repo.listEntries(s),
          unitProgress: await repo.listUnitProgress(s),
        }),
      },
      isOnline: () => true,
      nowMs: () => currentClockMs,
    });

    failingOrchestrator.setScope(scopeId, true);
    const networkRes = await failingOrchestrator.triggerFullSync();
    expect(networkRes.status).toBe('networkError');
    failingOrchestrator.stop();

    const buffered = sink.getBufferedRecords();
    const cycleEvent = buffered.find(
      (record) => record.kind === 'event' && record.name === 'health.sync.cycle_completed',
    );
    expect(cycleEvent).toBeDefined();
    if (cycleEvent?.kind === 'event') {
      expect(cycleEvent.metadata).toMatchObject({
        domain: 'sync',
        status: 'networkError',
        durationMs: 45,
        failureCount: 1,
        conflictCount: 0,
        failedCount: 0,
      });
    }

    const syncErrorRecord = buffered.find(
      (record) => record.kind === 'error' && record.context === 'sync.cycle',
    );
    expect(syncErrorRecord).toBeDefined();
    if (syncErrorRecord?.kind === 'error') {
      expect(syncErrorRecord.metadata).toEqual({
        status: 'networkError',
        errorKind: 'network',
      });
    }

    snapshot = getActiveTelemetryHealthSnapshot();
    expect(snapshot?.totalRequests).toBeGreaterThanOrEqual(1);
    expect(snapshot?.errorCount).toBe(1);
    sink.dispose();
  });
});

export type { GuestMergeCommitPayload, UnitProgressRecord, UserMediaEntry };
