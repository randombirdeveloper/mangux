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

import { z } from 'zod';
import { createAppQueryClient } from '@/lib/query';
import { MemorySqliteDriver, createUuid } from '@/lib/storage';
import {
  addItems,
  addTier,
  applyCanonicalMerge,
  cloneTemplateToBoard,
  createBoard,
  createTemplateFromBoard,
  createUndoSnapshot,
  duplicateBoard,
  moveItem,
  moveTier,
  removeItem,
  removeTier,
  renameBoard,
  renameTier,
  setDescription,
  setTierColor,
  undoLastLocalEdit,
} from './commands';
import { SqliteTierListRepository } from './sqlite-tier-list-repository';
import {
  HttpPublicTierBoardAdapter,
  SupabaseTierListAdapter,
  parseRetryAfterSeconds,
  type SupabaseTierListRpcClient,
  type SupabaseTierRpcResponse,
} from './supabase-tier-list-adapter';
import { TierSyncOrchestrator } from './sync-orchestrator';
import {
  tierSaveOutboxPayloadSchema,
} from './schemas';
import {
  MAX_ACTIVE_TIER_LISTS,
  MAX_ACTIVE_TIER_TEMPLATES,
  TIER_BOARD_MAX_ITEMS,
  TIER_BOARD_MAX_TIERS,
  TierDomainError,
  type PublicTierBoardDto,
  type TierBoardManifestEntry,
  type TierServerSnapshot,
} from './types';

function makeClock(startMs = Date.parse('2026-06-01T00:00:00.000Z')): () => string {
  let current = startMs;
  return () => {
    current += 1000;
    return new Date(current).toISOString();
  };
}

function makeIdGenerator(prefix = 'id'): () => string {
  let counter = 0;
  return () => {
    counter += 1;
    return `${prefix}-${counter}`;
  };
}

describe('Tier lists pure commands & validation', () => {
  it('creates a blank list with default S/A/B/C/D tiers and normalizes NFC text', () => {
    const now = makeClock();
    const gen = makeIdGenerator('b');
    const board = createBoard({
      kind: 'list',
      title: '  Cafe\u0301 Rankings  ',
      description: '  My\u0020favorite picks  ',
      now,
      generateId: gen,
    });

    expect(board.title).toBe('Caf\u00e9 Rankings');
    expect(board.description).toBe('My favorite picks');
    expect(board.tiers.map((t) => [t.label, t.colorKey, t.position])).toEqual([
      ['S', 'crimson', 0],
      ['A', 'coral', 1],
      ['B', 'amber', 2],
      ['C', 'emerald', 3],
      ['D', 'sky', 4],
    ]);
    expect(board.items).toEqual([]);
    expect(board.draftRevision).toBe(1);
  });

  it('rejects control characters, empty titles, code-point overflows, and ranked template items', () => {
    const now = makeClock();
    expect(() =>
      createBoard({
        kind: 'list',
        title: 'Bad\u0007Title',
        now,
      }),
    ).toThrow(TierDomainError);

    expect(() =>
      createBoard({
        kind: 'list',
        title: '   ',
        now,
      }),
    ).toThrow(TierDomainError);

    const eightyEmojis = '\u{1F600}'.repeat(80);
    const validEmojiBoard = createBoard({
      kind: 'list',
      title: eightyEmojis,
      now,
    });
    expect(Array.from(validEmojiBoard.title).length).toBe(80);

    const eightyOneEmojis = '\u{1F600}'.repeat(81);
    expect(() =>
      createBoard({
        kind: 'list',
        title: eightyOneEmojis,
        now,
      }),
    ).toThrow(TierDomainError);

    expect(() =>
      createBoard({
        kind: 'list',
        title: 'Valid',
        description: 'a'.repeat(501),
        now,
      }),
    ).toThrow(TierDomainError);

    expect(() =>
      createBoard({
        kind: 'list',
        title: 'Valid',
        tiers: [{ label: 'x'.repeat(25), colorKey: 'crimson' }],
        now,
      }),
    ).toThrow(TierDomainError);

    expect(() =>
      createBoard({
        kind: 'template',
        title: 'Template',
        tiers: [{ id: 't1', label: 'S', colorKey: 'crimson' }],
        items: [{ mediaId: 'm1', tierId: 't1' }],
        now,
      }),
    ).toThrow(TierDomainError);
  });

  it('allows duplicate tier labels and enforces 1..20 tiers, 0..150 items, and 64 KiB payload limit', () => {
    const now = makeClock();
    const gen = makeIdGenerator('u');
    let board = createBoard({
      kind: 'list',
      title: 'Limits',
      tiers: [
        { id: 't1', label: 'Same', colorKey: 'crimson' },
        { id: 't2', label: 'Same', colorKey: 'sky' },
      ],
      now,
      generateId: gen,
    });
    expect(board.tiers.map((t) => t.label)).toEqual(['Same', 'Same']);

    for (let i = 2; i < TIER_BOARD_MAX_TIERS; i += 1) {
      board = addTier(board, { label: `T${i}`, colorKey: 'slate' }, now, gen);
    }
    expect(board.tiers.length).toBe(TIER_BOARD_MAX_TIERS);
    expect(() => addTier(board, { label: 'Overflow' }, now, gen)).toThrow(TierDomainError);

    const mediaIds = Array.from({ length: TIER_BOARD_MAX_ITEMS + 5 }, (_, idx) => `media-${idx}`);
    const batch = addItems(board, mediaIds, now, gen);
    expect(batch.addedItems.length).toBe(TIER_BOARD_MAX_ITEMS);
    expect(batch.rejectedMediaIds.length).toBe(5);

    const singleTierBoard = createBoard({
      kind: 'list',
      title: 'One Tier',
      tiers: [{ id: 'only', label: 'S', colorKey: 'crimson' }],
      now,
    });
    expect(() => removeTier(singleTierBoard, 'only', now)).toThrow(TierDomainError);

    const hugeMediaIds = Array.from({ length: 150 }, (_, idx) => `${'x'.repeat(450)}-${idx}`);
    expect(() => addItems(singleTierBoard, hugeMediaIds, now, gen)).toThrow(TierDomainError);
  });

  it('supports tier/item moves, removals, renaming, coloring, and contiguous renumbering', () => {
    const now = makeClock();
    const gen = makeIdGenerator('op');
    let board = createBoard({
      kind: 'list',
      title: 'Anime',
      tiers: [
        { id: 't-s', label: 'S', colorKey: 'crimson' },
        { id: 't-a', label: 'A', colorKey: 'coral' },
        { id: 't-b', label: 'B', colorKey: 'amber' },
      ],
      now,
      generateId: gen,
    });

    board = renameBoard(board, 'Top Anime', now);
    board = setDescription(board, 'Updated description', now);
    board = renameTier(board, 't-b', 'Best', now);
    board = setTierColor(board, 't-b', 'indigo', now);
    board = moveTier(board, 't-b', 't-s', now);
    expect(board.tiers.map((t) => [t.id, t.position, t.label, t.colorKey])).toEqual([
      ['t-b', 0, 'Best', 'indigo'],
      ['t-s', 1, 'S', 'crimson'],
      ['t-a', 2, 'A', 'coral'],
    ]);

    expect(() => moveTier(board, 't-s', 'missing-tier', now)).toThrow(TierDomainError);

    const added = addItems(board, ['m1', 'm2', 'm3', 'm1'], now, gen);
    expect(added.addedItems.length).toBe(3);
    expect(added.alreadyPresentMediaIds).toEqual(['m1']);
    board = added.document;

    const item1 = board.items.find((i) => i.mediaId === 'm1');
    const item2 = board.items.find((i) => i.mediaId === 'm2');
    const item3 = board.items.find((i) => i.mediaId === 'm3');
    expect(item1).toBeDefined();
    expect(item2).toBeDefined();
    expect(item3).toBeDefined();
    if (item1 === undefined || item2 === undefined || item3 === undefined) {
      throw new Error('Missing test items');
    }

    board = moveItem(board, item1.id, 't-s', null, now);
    board = moveItem(board, item2.id, 't-s', null, now);
    board = moveItem(board, item1.id, 't-s', null, now);

    const tsItems = board.items
      .filter((i) => i.tierId === 't-s')
      .sort((a, b) => a.position - b.position);
    expect(tsItems.map((i) => [i.mediaId, i.position])).toEqual([
      ['m2', 0],
      ['m1', 1],
    ]);

    expect(() => moveItem(board, item1.id, 't-s', 'missing-item', now)).toThrow(TierDomainError);

    board = removeTier(board, 't-s', now);
    expect(board.tiers.map((t) => [t.id, t.position])).toEqual([
      ['t-b', 0],
      ['t-a', 1],
    ]);
    const poolItems = board.items
      .filter((i) => i.tierId === null)
      .sort((a, b) => a.position - b.position);
    expect(poolItems.map((i) => [i.mediaId, i.position])).toEqual([
      ['m3', 0],
      ['m2', 1],
      ['m1', 2],
    ]);

    board = removeItem(board, item2.id, now);
    const poolAfterRemove = board.items
      .filter((i) => i.tierId === null)
      .sort((a, b) => a.position - b.position);
    expect(poolAfterRemove.map((i) => [i.mediaId, i.position])).toEqual([
      ['m3', 0],
      ['m1', 1],
    ]);
  });

  it('duplicates boards, creates templates, clones public templates, merges canonicals, and undoes last edit', () => {
    const now = makeClock();
    const gen = makeIdGenerator('dup');
    const source = createBoard({
      id: 'board-src',
      kind: 'list',
      title: 'Source',
      tiers: [
        { id: 't1', label: 'S', colorKey: 'crimson' },
        { id: 't2', label: 'A', colorKey: 'coral' },
      ],
      items: [
        { id: 'i1', mediaId: 'm-old', tierId: 't1' },
        { id: 'i2', mediaId: 'm-canon', tierId: 't2' },
        { id: 'i3', mediaId: 'm-pool', tierId: null },
      ],
      now,
      generateId: gen,
    });

    const merged = applyCanonicalMerge(
      source,
      new Map<string, string | null>([
        ['m-old', 'm-canon'],
        ['m-pool', null],
      ]),
      now,
    );
    expect(merged.changed).toBe(true);
    expect(merged.remappedCount).toBe(1);
    expect(merged.deduplicatedCount).toBe(1);
    expect(merged.document.items).toEqual([
      { id: 'i1', mediaId: 'm-canon', tierId: 't1', position: 0 },
      { id: 'i3', mediaId: null, tierId: null, position: 0 },
    ]);

    const duplicated = duplicateBoard(merged.document, { now, generateId: gen });
    expect(duplicated.id).not.toBe(source.id);
    expect(duplicated.items.map((i) => i.mediaId)).toEqual(['m-canon']);

    const template = createTemplateFromBoard(source, {
      title: 'My Template',
      includeMediaIds: ['m-old', 'm-pool'],
      now,
      generateId: gen,
    });
    expect(template.kind).toBe('template');
    expect(template.items.every((i) => i.tierId === null)).toBe(true);
    expect(template.items.map((i) => i.mediaId)).toEqual(['m-old', 'm-pool']);

    const publicTemplate: PublicTierBoardDto = {
      schemaVersion: 1,
      shareId: '11111111-1111-4111-8111-111111111111',
      kind: 'template',
      version: 2,
      title: 'Public Template',
      description: 'Desc',
      tiers: [{ position: 0, label: 'Top', colorKey: 'emerald', items: [] }],
      poolItems: [
        {
          mediaId: 'm-pub-1',
          kind: 'anime',
          title: 'Title',
          posterUrl: null,
          releaseYear: 2024,
          position: 0,
          attribution: null,
        },
      ],
      copyVersion: 'cv-1',
      attributions: [],
      publishedAt: '2026-06-01T00:00:00.000Z',
    };
    const cloned = cloneTemplateToBoard(publicTemplate, { now, generateId: gen });
    expect(cloned.kind).toBe('list');
    expect(cloned.tiers.map((t) => t.label)).toEqual(['Top']);
    expect(cloned.items.map((i) => [i.mediaId, i.tierId, i.position])).toEqual([
      ['m-pub-1', null, 0],
    ]);

    const snap = createUndoSnapshot(source);
    const renamed = renameBoard(source, 'Renamed Once', now);
    const undone = undoLastLocalEdit(renamed, snap, now);
    expect(undone.title).toBe('Source');
    expect(undone.draftRevision).toBe(renamed.draftRevision + 1);

    const editedAfter = renameBoard(renamed, 'Edited Again', now);
    expect(() => undoLastLocalEdit(editedAfter, snap, now)).toThrow(TierDomainError);
  });
});

describe('SqliteTierListRepository persistence, outbox compaction, freeze, and conflict resolution', () => {
  it('persists guest boards across cold snapshot reopen without creating outbox entries', async () => {
    const driver = new MemorySqliteDriver();
    const repo = new SqliteTierListRepository(driver, { now: makeClock() });
    await repo.initialize();

    const board = createBoard({
      id: 'guest-board-1',
      kind: 'list',
      title: 'Flight Mode Tier',
      tiers: [{ id: 't1', label: 'S', colorKey: 'crimson' }],
      items: [{ id: 'i1', mediaId: 'proto-1', tierId: 't1' }],
    });
    await repo.saveBoardDraft({ scopeId: 'guest', document: board });
    expect(await repo.listOutbox('guest')).toEqual([]);

    const snapshot = driver.serializeSnapshot();
    await driver.close();

    const reopenedDriver = MemorySqliteDriver.fromSnapshot(snapshot);
    const reopenedRepo = new SqliteTierListRepository(reopenedDriver);
    await reopenedRepo.initialize();

    const loaded = await reopenedRepo.getBoard('guest', 'guest-board-1');
    expect(loaded?.syncStatus).toBe('local');
    expect(loaded?.document?.title).toBe('Flight Mode Tier');
    expect(loaded?.document?.items).toEqual([
      { id: 'i1', mediaId: 'proto-1', tierId: 't1', position: 0 },
    ]);
  });

  it('enforces 50 lists and 20 templates limit per scope', async () => {
    const driver = new MemorySqliteDriver();
    const repo = new SqliteTierListRepository(driver, { now: makeClock() });
    await repo.initialize();
    const scopeId = 'user:limit-check';

    for (let i = 0; i < MAX_ACTIVE_TIER_LISTS; i += 1) {
      await repo.saveBoardDraft({
        scopeId,
        document: createBoard({ id: `list-${i}`, kind: 'list', title: `List ${i}` }),
      });
    }
    await expect(
      repo.saveBoardDraft({
        scopeId,
        document: createBoard({ id: 'list-overflow', kind: 'list', title: 'Overflow' }),
      }),
    ).rejects.toThrow(TierDomainError);

    for (let i = 0; i < MAX_ACTIVE_TIER_TEMPLATES; i += 1) {
      await repo.saveBoardDraft({
        scopeId,
        document: createBoard({ id: `tpl-${i}`, kind: 'template', title: `Tpl ${i}` }),
      });
    }
    await expect(
      repo.saveBoardDraft({
        scopeId,
        document: createBoard({ id: 'tpl-overflow', kind: 'template', title: 'Overflow' }),
      }),
    ).rejects.toThrow(TierDomainError);
  });

  it('compacts unsent pending saves and freezes in-flight operations without overwriting newer local drafts', async () => {
    const clock = makeClock();
    const gen = makeIdGenerator('op');
    const driver = new MemorySqliteDriver();
    const repo = new SqliteTierListRepository(driver, { now: clock, generateId: gen });
    await repo.initialize();
    const scopeId = 'user:u1';

    let doc = createBoard({ id: 'b-1', kind: 'list', title: 'Draft 1', now: clock });
    await repo.saveBoardDraft({ scopeId, document: doc });

    doc = renameBoard(doc, 'Draft 2', clock);
    await repo.saveBoardDraft({ scopeId, document: doc });

    let outbox = await repo.listOutbox(scopeId, { boardId: 'b-1' });
    expect(outbox.length).toBe(1);
    const firstOpId = outbox[0]?.operationId;
    expect(firstOpId).toBe('op-1');
    expect(outbox[0]?.firstSentAt).toBeNull();
    expect(JSON.parse(outbox[0]?.payloadJson ?? '{}').title).toBe('Draft 2');

    const lockedOp = await repo.markOutboxInFlight(scopeId, 'op-1');
    expect(lockedOp?.firstSentAt).not.toBeNull();

    doc = renameBoard(doc, 'Draft 3 In Flight', clock);
    await repo.saveBoardDraft({ scopeId, document: doc });
    doc = renameBoard(doc, 'Draft 4 Compacted', clock);
    await repo.saveBoardDraft({ scopeId, document: doc });

    outbox = await repo.listOutbox(scopeId, { boardId: 'b-1' });
    expect(outbox.length).toBe(2);
    expect(outbox[0]?.operationId).toBe('op-1');
    expect(JSON.parse(outbox[0]?.payloadJson ?? '{}').title).toBe('Draft 2');
    expect(outbox[1]?.operationId).toBe('op-2');
    expect(JSON.parse(outbox[1]?.payloadJson ?? '{}').title).toBe('Draft 4 Compacted');
    expect(outbox[1]?.expectedRevision).toBe(0);

    const serverSnap1: TierServerSnapshot = {
      document: { ...doc, title: 'Draft 2 Normalized', draftRevision: 2 },
      revision: 1,
      visibility: 'private',
      publication: null,
    };
    const afterFirstAck = await repo.markOutboxOperationSucceeded(scopeId, 'op-1', {
      kind: 'save',
      snapshot: serverSnap1,
    });
    expect(afterFirstAck?.syncStatus).toBe('pending');
    expect(afterFirstAck?.serverRevision).toBe(1);
    expect(afterFirstAck?.document?.title).toBe('Draft 4 Compacted');

    outbox = await repo.listOutbox(scopeId, { boardId: 'b-1' });
    expect(outbox.length).toBe(1);
    expect(outbox[0]?.operationId).toBe('op-2');
    expect(outbox[0]?.expectedRevision).toBe(1);
  });

  it('creates offline delete tombstones for synced boards and deletes unsynced boards immediately', async () => {
    const clock = makeClock();
    const gen = makeIdGenerator('op');
    const driver = new MemorySqliteDriver();
    const repo = new SqliteTierListRepository(driver, { now: clock, generateId: gen });
    await repo.initialize();
    const scopeId = 'user:u1';

    const localOnly = createBoard({ id: 'b-local', kind: 'list', title: 'Local Only', now: clock });
    await repo.saveBoardDraft({ scopeId, document: localOnly });
    await repo.deleteBoard({ scopeId, boardId: 'b-local' });
    expect(await repo.getBoard(scopeId, 'b-local')).toBeNull();
    expect(await repo.listOutbox(scopeId, { boardId: 'b-local' })).toEqual([]);

    const syncedBoard = createBoard({ id: 'b-synced', kind: 'list', title: 'Synced', now: clock });
    await repo.applyServerBoardDetail(scopeId, {
      document: syncedBoard,
      revision: 3,
      visibility: 'private',
      publication: null,
    });
    await repo.deleteBoard({ scopeId, boardId: 'b-synced' });

    const tombstone = await repo.getBoard(scopeId, 'b-synced');
    expect(tombstone?.isDeleted).toBe(true);
    expect(tombstone?.document).toBeNull();
    const deleteOutbox = await repo.listOutbox(scopeId, { boardId: 'b-synced' });
    expect(deleteOutbox.length).toBe(1);
    expect(deleteOutbox[0]?.operationKind).toBe('delete');
    expect(deleteOutbox[0]?.expectedRevision).toBe(3);

    await repo.markOutboxOperationSucceeded(scopeId, deleteOutbox[0]?.operationId ?? '', {
      kind: 'delete',
      deletedAt: clock(),
    });
    expect(await repo.getBoard(scopeId, 'b-synced')).toBeNull();
  });

  it('resolves conflicts with useServer, saveLocalAsNewPrivate, and keepEditingOnServer', async () => {
    const clock = makeClock();
    const gen = makeIdGenerator('res');
    const driver = new MemorySqliteDriver();
    const repo = new SqliteTierListRepository(driver, { now: clock, generateId: gen });
    await repo.initialize();
    const scopeId = 'user:u1';

    const localDoc = createBoard({ id: 'b-conflict', kind: 'list', title: 'My Local Title', now: clock });
    await repo.saveBoardDraft({ scopeId, document: localDoc });
    const opId = (await repo.listOutbox(scopeId, { boardId: 'b-conflict' }))[0]?.operationId ?? '';

    const serverSnapshot: TierServerSnapshot = {
      document: createBoard({
        id: 'b-conflict',
        kind: 'list',
        title: 'Server Title',
        now: clock,
      }),
      revision: 5,
      visibility: 'public',
      publication: {
        shareId: '22222222-2222-4222-8222-222222222222',
        version: 1,
        draftRevision: 1,
        publishedAt: clock(),
      },
    };

    await repo.markBoardConflict(scopeId, opId, {
      boardId: 'b-conflict',
      reason: 'revisionConflict',
      serverRevision: 5,
      serverSnapshot,
      localDraft: localDoc,
      operationId: opId,
      detectedAt: clock(),
    });

    await repo.resolveConflict(scopeId, 'b-conflict', 'saveLocalAsNewPrivate', {
      newBoardId: 'b-private-copy',
      newTitle: 'Saved Local Copy',
    });

    const originalAfter = await repo.getBoard(scopeId, 'b-conflict');
    expect(originalAfter?.syncStatus).toBe('synced');
    expect(originalAfter?.document?.title).toBe('Server Title');
    expect(originalAfter?.visibility).toBe('public');

    const copyRecord = await repo.getBoard(scopeId, 'b-private-copy');
    expect(copyRecord?.document?.title).toBe('Saved Local Copy');
    expect(copyRecord?.visibility).toBe('private');
    expect(copyRecord?.publication).toBeNull();
    expect(copyRecord?.syncStatus).toBe('pending');

    const localDoc2 = renameBoard(originalAfter?.document ?? localDoc, 'Local Edit 2', clock);
    await repo.saveBoardDraft({ scopeId, document: localDoc2 });
    const op2 = (await repo.listOutbox(scopeId, { boardId: 'b-conflict' }))[0]?.operationId ?? '';
    await repo.markBoardConflict(scopeId, op2, {
      boardId: 'b-conflict',
      reason: 'revisionConflict',
      serverRevision: 6,
      serverSnapshot: { ...serverSnapshot, revision: 6 },
      localDraft: localDoc2,
      operationId: op2,
      detectedAt: clock(),
    });

    const rebased = await repo.resolveConflict(scopeId, 'b-conflict', 'keepEditingOnServer', {
      editedDocument: renameBoard(localDoc2, 'Merged Manually', clock),
    });
    expect(rebased?.syncStatus).toBe('pending');
    expect(rebased?.serverRevision).toBe(6);
    expect(rebased?.document?.title).toBe('Merged Manually');
    const rebasedOutbox = await repo.listOutbox(scopeId, { boardId: 'b-conflict' });
    expect(rebasedOutbox[0]?.expectedRevision).toBe(6);
  });
});

describe('TierSyncOrchestrator, adapters, and guest import', () => {
  it('handles lost-response idempotent retry, 429 Retry-After, manifest reconciliation, and scope isolation', async () => {
    const clock = makeClock();
    const driver = new MemorySqliteDriver();
    const repo = new SqliteTierListRepository(driver, { now: clock, generateId: makeIdGenerator('op') });
    await repo.initialize();

    const serverBoards = new Map<string, TierServerSnapshot>();
    const receipts = new Map<string, TierServerSnapshot>();
    let failFirstSaveWithDroppedResponse = true;
    let returnRateLimitOnce = false;

    const rpcClient: SupabaseTierListRpcClient = {
      rpc: (fn, params = {}): PromiseLike<SupabaseTierRpcResponse> => {
        if (fn === 'save_tier_board') {
          const payload = z
            .object({
              operationId: z.string(),
              boardId: z.string(),
              expectedRevision: z.number(),
            })
            .passthrough()
            .parse(params.p_payload ?? params);
          const opId = payload.operationId;
          const boardId = payload.boardId;
          const expectedRev = payload.expectedRevision;
          const rawDoc = tierSaveOutboxPayloadSchema.parse({
            kind: payload.kind,
            title: payload.title,
            description: payload.description,
            tiers: payload.tiers,
            items: payload.items,
            draftRevision: payload.draftRevision ?? expectedRev + 1,
          });

          const existingReceipt = receipts.get(opId);
          if (existingReceipt !== undefined) {
            return Promise.resolve({
              data: {
                schemaVersion: 1,
                status: 'applied',
                board: existingReceipt,
                idempotentReplay: true,
              },
              error: null,
            });
          }

          if (returnRateLimitOnce) {
            returnRateLimitOnce = false;
            return Promise.resolve({
              data: null,
              error: { status: 429, message: 'RATE_LIMITED', retryAfterSeconds: 2 },
            });
          }

          const current = serverBoards.get(boardId);
          const currentRev = current?.revision ?? 0;
          if (currentRev !== expectedRev) {
            return Promise.resolve({
              data: {
                schemaVersion: 1,
                status: 'conflict',
                reason: 'revisionConflict',
                serverRevision: currentRev,
                serverBoard: current ?? null,
              },
              error: null,
            });
          }

          const nextSnapshot: TierServerSnapshot = {
            document: {
              id: boardId,
              kind: rawDoc.kind,
              title: rawDoc.title,
              description: rawDoc.description,
              tiers: rawDoc.tiers,
              items: rawDoc.items,
              draftRevision: rawDoc.draftRevision,
              updatedAt: clock(),
            },
            revision: currentRev + 1,
            visibility: current?.visibility ?? 'private',
            publication: current?.publication ?? null,
          };
          serverBoards.set(boardId, nextSnapshot);
          receipts.set(opId, nextSnapshot);

          if (failFirstSaveWithDroppedResponse) {
            failFirstSaveWithDroppedResponse = false;
            return Promise.reject(new Error('Network connection lost'));
          }

          return Promise.resolve({
            data: {
              schemaVersion: 1,
              status: 'applied',
              board: nextSnapshot,
              idempotentReplay: false,
            },
            error: null,
          });
        }

        if (fn === 'get_tier_board_manifest') {
          const entries: TierBoardManifestEntry[] = Array.from(serverBoards.entries()).map(
            ([boardId, snap]) => ({
              boardId,
              kind: snap.document.kind,
              revision: snap.revision,
              draftRevision: snap.document.draftRevision,
              visibility: snap.visibility,
              publication: snap.publication,
              updatedAt: snap.document.updatedAt,
            }),
          );
          return Promise.resolve({
            data: { schemaVersion: 1, boards: entries, isComplete: true },
            error: null,
          });
        }

        if (fn === 'get_tier_board') {
          const boardId = String(params.p_board_id);
          const snap = serverBoards.get(boardId);
          if (snap === undefined) {
            return Promise.resolve({ data: null, error: { status: 404, message: 'NOT_FOUND' } });
          }
          return Promise.resolve({
            data: { schemaVersion: 1, board: snap },
            error: null,
          });
        }

        return Promise.resolve({ data: null, error: { status: 404, message: 'NOT_FOUND' } });
      },
    };

    const adapter = new SupabaseTierListAdapter(rpcClient);
    const scopeA = 'user:a';
    const docA = createBoard({ id: 'board-a', kind: 'list', title: 'Lost Response Board', now: clock });
    await repo.saveBoardDraft({ scopeId: scopeA, document: docA });

    const scheduledDelays: number[] = [];
    const orchestrator = new TierSyncOrchestrator({
      repository: repo,
      remotePort: adapter,
      queryClient: createAppQueryClient(),
      isOnline: () => true,
      random: () => 0,
      setTimeoutFn: (_cb, ms) => {
        scheduledDelays.push(ms);
        const handle = setTimeout(() => undefined, 0);
        clearTimeout(handle);
        return handle;
      },
      clearTimeoutFn: () => undefined,
    });

    orchestrator.setScope(scopeA, true);
    const firstAttempt = await orchestrator.triggerFlush();
    expect(firstAttempt.status).toBe('networkError');
    expect(scheduledDelays.length).toBeGreaterThanOrEqual(1);

    const retryAttempt = await orchestrator.triggerFlush();
    expect(retryAttempt.status).toBe('completed');
    const syncedBoard = await repo.getBoard(scopeA, 'board-a');
    expect(syncedBoard?.syncStatus).toBe('synced');
    expect(syncedBoard?.serverRevision).toBe(1);

    returnRateLimitOnce = true;
    await repo.saveBoardDraft({
      scopeId: scopeA,
      document: renameBoard(syncedBoard?.document ?? docA, 'Rate Limited Edit', clock),
    });
    const rateLimitedResult = await orchestrator.triggerFlush();
    expect(rateLimitedResult.status).toBe('networkError');
    if (rateLimitedResult.status === 'networkError') {
      expect(rateLimitedResult.nextRetryMs).toBeGreaterThanOrEqual(2000);
    }
    const finalFlush = await orchestrator.triggerFullSync();
    expect(finalFlush.status).toBe('completed');
    expect((await repo.getBoard(scopeA, 'board-a'))?.serverRevision).toBe(2);

    const unsyncedLocal = createBoard({
      id: 'board-unsynced',
      kind: 'list',
      title: 'Unsynced Local',
      now: clock,
    });
    await repo.saveBoardDraft({ scopeId: scopeA, document: unsyncedLocal });
    serverBoards.delete('board-a');
    await repo.reconcileManifest(scopeA, [], false);
    expect(await repo.getBoard(scopeA, 'board-a')).not.toBeNull();
    await repo.reconcileManifest(scopeA, [], true);
    expect(await repo.getBoard(scopeA, 'board-a')).toBeNull();
    expect(await repo.getBoard(scopeA, 'board-unsynced')).not.toBeNull();

    orchestrator.stop();
  });

  it('aborts in-flight sync on scope switch and prevents stale response from writing to new scope', async () => {
    const clock = makeClock();
    const driver = new MemorySqliteDriver();
    const repo = new SqliteTierListRepository(driver, { now: clock });
    await repo.initialize();

    let releaseRemote!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseRemote = resolve;
    });

    const rpcClient: SupabaseTierListRpcClient = {
      rpc: (fn): PromiseLike<SupabaseTierRpcResponse> => {
        if (fn === 'get_tier_board_manifest') {
          return gate.then(() => ({
            data: {
              schemaVersion: 1,
              isComplete: true,
              boards: [
                {
                  boardId: 'remote-from-a',
                  kind: 'list',
                  revision: 1,
                  draftRevision: 1,
                  visibility: 'private',
                  publication: null,
                  updatedAt: clock(),
                },
              ],
            },
            error: null,
          }));
        }
        return Promise.resolve({
          data: {
            schemaVersion: 1,
            board: {
              document: createBoard({ id: 'remote-from-a', kind: 'list', title: 'Stale A', now: clock }),
              revision: 1,
              visibility: 'private',
              publication: null,
            },
          },
          error: null,
        });
      },
    };

    const orchestrator = new TierSyncOrchestrator({
      repository: repo,
      remotePort: new SupabaseTierListAdapter(rpcClient),
      queryClient: createAppQueryClient(),
      isOnline: () => true,
    });

    orchestrator.setScope('user:a', true);
    const flightA = orchestrator.triggerFullSync();
    await Promise.resolve();

    orchestrator.setScope('user:b', true);
    releaseRemote();
    const resultA = await flightA;
    expect(resultA.status).toBe('aborted');
    expect(await repo.getBoard('user:b', 'remote-from-a')).toBeNull();
    expect(await repo.getBoard('user:a', 'remote-from-a')).toBeNull();
    orchestrator.stop();
  });

  it('parses Retry-After and validates public HTTP DTOs with no-store headers', async () => {
    expect(parseRetryAfterSeconds('12')).toBe(12);
    expect(parseRetryAfterSeconds(null)).toBeNull();

    const validDto: PublicTierBoardDto = {
      schemaVersion: 1,
      shareId: createUuid(),
      kind: 'list',
      version: 1,
      title: 'Public List',
      description: '',
      tiers: [{ position: 0, label: 'S', colorKey: 'crimson', items: [] }],
      poolItems: [],
      copyVersion: null,
      attributions: [],
      publishedAt: '2026-06-01T00:00:00.000Z',
    };

    let seenCacheControl: string | null = null;
    const headerRecordSchema = z.record(z.string());
    const adapter = new HttpPublicTierBoardAdapter('https://mangux.app', {
      fetchImpl: async (_input, init) => {
        const parsedHeaders = headerRecordSchema.safeParse(init?.headers);
        seenCacheControl = parsedHeaders.success
          ? (parsedHeaders.data['Cache-Control'] ?? null)
          : null;
        return new Response(JSON.stringify(validDto), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
    });

    const found = await adapter.fetchPublicBoard('list', validDto.shareId);
    expect(found.status).toBe('found');
    expect(seenCacheControl).toBe('no-store');

    const mismatch = await adapter.fetchPublicBoard('template', validDto.shareId);
    expect(mismatch.status).toBe('notFound');
  });

  it('evaluates guest import eligibility and exports/purges scope data cleanly', async () => {
    const clock = makeClock();
    const driver = new MemorySqliteDriver();
    const repo = new SqliteTierListRepository(driver, { now: clock });
    await repo.initialize();

    const eligibleBoard = createBoard({
      id: 'g-ok',
      kind: 'list',
      title: 'Eligible Guest Board',
      tiers: [{ id: 't1', label: 'S', colorKey: 'crimson' }],
      items: [{ id: 'i1', mediaId: 'proto-1', tierId: 't1' }],
      now: clock,
    });
    const manualBoard = createBoard({
      id: 'g-manual',
      kind: 'list',
      title: 'Manual Guest Board',
      tiers: [{ id: 't1', label: 'S', colorKey: 'crimson' }],
      items: [{ id: 'i2', mediaId: 'manual-1', tierId: 't1' }],
      now: clock,
    });

    await repo.saveBoardDraft({ scopeId: 'guest', document: eligibleBoard });
    await repo.saveBoardDraft({ scopeId: 'guest', document: manualBoard });

    const preview = await repo.getGuestImportPreview('user:u1');
    expect(preview.importableBoardIds).toEqual(['g-ok']);
    expect(preview.blockedBoardIds).toEqual(['g-manual']);

    const previewWithMappedManual = await repo.getGuestImportPreview(
      'user:u1',
      new Set(['manual-1']),
    );
    expect(previewWithMappedManual.importableBoardIds).toHaveLength(2);
    expect(previewWithMappedManual.importableBoardIds).toContain('g-ok');
    expect(previewWithMappedManual.importableBoardIds).toContain('g-manual');

    await repo.markGuestBoardImported('g-ok');
    expect(await repo.getBoard('guest', 'g-ok')).toBeNull();
    expect(await repo.getBoard('guest', 'g-manual')).not.toBeNull();

    const exported = await repo.exportScopeData('guest');
    expect(exported.boards.length).toBe(1);
    expect(exported.boards[0]?.boardId).toBe('g-manual');

    await repo.purgeScopeData('guest');
    expect(await repo.listBoards('guest')).toEqual([]);
  });
});
