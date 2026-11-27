import { createAccountLifecycleFetchHandler } from '../functions/account-lifecycle/index';
import {
  expireReadyExports,
  getExportDownloadForUser,
  processDeletionJobs,
  processExportJobs,
  type AccountDeletionJob,
  type AccountExportJob,
  type AccountLifecycleStore,
  type ExpiredExportRecord,
  type UserExportRequestRecord,
} from '../functions/account-lifecycle/worker';

function createInMemoryLifecycleStore(overrides: Partial<AccountLifecycleStore> = {}): {
  readonly store: AccountLifecycleStore;
  readonly uploadedBundles: Map<string, string>;
  readonly readyUpdates: { requestId: string; storageObjectPath: string; expiresAtIso: string }[];
  readonly expiredIds: string[];
  readonly deletedObjects: string[];
  readonly ledgerUserIds: string[];
  readonly deletedAuthUsers: string[];
  readonly completedDeletions: { requestId: string; statusTokenHash: string | null }[];
} {
  const uploadedBundles = new Map<string, string>();
  const readyUpdates: { requestId: string; storageObjectPath: string; expiresAtIso: string }[] = [];
  const expiredIds: string[] = [];
  const deletedObjects: string[] = [];
  const ledgerUserIds: string[] = [];
  const deletedAuthUsers: string[] = [];
  const completedDeletions: { requestId: string; statusTokenHash: string | null }[] = [];

  const store: AccountLifecycleStore = {
    async claimNextExportJob(): Promise<AccountExportJob | null> {
      return null;
    },
    async getUserExportSnapshot(): Promise<unknown> {
      return { profile: { handle: 'syrox' }, entries: [], unitProgress: [] };
    },
    async uploadExportBundle(objectPath, jsonPayload) {
      uploadedBundles.set(objectPath, jsonPayload);
    },
    async markExportReady(params) {
      readyUpdates.push({
        requestId: params.requestId,
        storageObjectPath: params.storageObjectPath,
        expiresAtIso: params.expiresAtIso,
      });
    },
    async markExportRetryOrFailed() {
      return;
    },
    async listExpiredExports(): Promise<readonly ExpiredExportRecord[]> {
      return [];
    },
    async removeExportObject(objectPath) {
      deletedObjects.push(objectPath);
    },
    async markExportExpired(requestId) {
      expiredIds.push(requestId);
    },
    async getExportRequestForUser(): Promise<UserExportRequestRecord | null> {
      return null;
    },
    async createExportSignedDownloadUrl(objectPath) {
      return `https://example.supabase.co/storage/v1/object/sign/account-exports/${objectPath}?token=sig`;
    },
    async verifyUserJwt(userJwt) {
      return userJwt === 'user-jwt-1' ? { id: 'user-1' } : null;
    },
    async claimNextDeletionJob(): Promise<AccountDeletionJob | null> {
      return null;
    },
    async removeUserStorageObjects() {
      return { removedCount: 2 };
    },
    async insertDeletionLedger(userId) {
      ledgerUserIds.push(userId);
    },
    async deleteAuthUser(userId) {
      deletedAuthUsers.push(userId);
    },
    async markDeletionCompleted(params) {
      completedDeletions.push({
        requestId: params.requestId,
        statusTokenHash: params.statusTokenHash,
      });
    },
    async markDeletionRetryOrFailed() {
      return;
    },
    ...overrides,
  };

  return {
    store,
    uploadedBundles,
    readyUpdates,
    expiredIds,
    deletedObjects,
    ledgerUserIds,
    deletedAuthUsers,
    completedDeletions,
  };
}

describe('account-lifecycle worker and routes', () => {
  it('enforces server-only auth on worker endpoints and 503 when misconfigured in production', async () => {
    const misconfigured = createAccountLifecycleFetchHandler({
      envReader: (key) => (key === 'MANGUX_ENV' ? 'production' : undefined),
    });
    const res503 = await misconfigured(
      new Request('https://edge.mangux.app/functions/v1/account-lifecycle/v1/process-exports', {
        method: 'POST',
      }),
    );
    expect(res503.status).toBe(503);

    const { store } = createInMemoryLifecycleStore();
    const handler = createAccountLifecycleFetchHandler({
      store,
      serviceRoleKey: 'service-secret',
      cronSecret: 'cron-secret',
      envReader: () => 'development',
    });

    const unauthExports = await handler(
      new Request('https://edge.mangux.app/v1/process-exports', { method: 'POST' }),
    );
    expect(unauthExports.status).toBe(401);

    const wrongSecret = await handler(
      new Request('https://edge.mangux.app/v1/process-deletions', {
        method: 'POST',
        headers: { 'X-Mangux-Cron-Secret': 'wrong' },
      }),
    );
    expect(wrongSecret.status).toBe(401);

    const okCron = await handler(
      new Request('https://edge.mangux.app/account-lifecycle/v1/expire-exports', {
        method: 'POST',
        headers: { 'X-Mangux-Cron-Secret': 'cron-secret' },
      }),
    );
    expect(okCron.status).toBe(200);
    expect(await okCron.json()).toEqual({ expiredCount: 0 });
  });

  it('processes export jobs into schemaVersion 1 bundle, expires old exports, and serves signed download URL for owner', async () => {
    let exportClaimed = false;
    const nowMs = Date.parse('2026-11-26T12:00:00.000Z');
    const mock = createInMemoryLifecycleStore({
      async claimNextExportJob() {
        if (exportClaimed) {
          return null;
        }
        exportClaimed = true;
        return {
          id: 'exp-1',
          userId: 'user-1',
          status: 'processing',
          attemptCount: 1,
          maxAttempts: 5,
          schemaVersion: 1,
          snapshotRevision: 7,
          requestedAt: '2026-11-26T11:55:00.000Z',
        };
      },
      async listExpiredExports() {
        return [{ id: 'exp-old', storageObjectPath: 'user-1/export-exp-old.json' }];
      },
      async getExportRequestForUser(requestId, userId) {
        if (requestId === 'exp-1' && userId === 'user-1') {
          return {
            id: 'exp-1',
            userId: 'user-1',
            status: 'ready',
            storageObjectPath: 'user-1/export-exp-1.json',
            expiresAt: '2026-11-27T12:00:00.000Z',
          };
        }
        if (requestId === 'exp-old' && userId === 'user-1') {
          return {
            id: 'exp-old',
            userId: 'user-1',
            status: 'expired',
            storageObjectPath: null,
            expiresAt: '2026-11-25T12:00:00.000Z',
          };
        }
        return null;
      },
    });

    const summary = await processExportJobs(mock.store, { nowProvider: () => nowMs });
    expect(summary).toEqual({
      claimedCount: 1,
      completedCount: 1,
      failedCount: 0,
      retriedCount: 0,
    });

    const uploadedRaw = mock.uploadedBundles.get('user-1/export-exp-1.json');
    expect(uploadedRaw).toBeDefined();
    const uploadedParsed: unknown = JSON.parse(uploadedRaw ?? '{}');
    expect(uploadedParsed).toMatchObject({
      schemaVersion: 1,
      exportedAt: '2026-11-26T12:00:00.000Z',
      snapshotRevision: 7,
      sections: { profile: { handle: 'syrox' } },
    });
    expect(mock.readyUpdates[0]?.expiresAtIso).toBe('2026-11-27T12:00:00.000Z');

    const expireSummary = await expireReadyExports(mock.store, { nowProvider: () => nowMs });
    expect(expireSummary).toEqual({ expiredCount: 1 });
    expect(mock.deletedObjects).toEqual(['user-1/export-exp-old.json']);
    expect(mock.expiredIds).toEqual(['exp-old']);

    const unauthDownload = await getExportDownloadForUser(mock.store, {
      requestId: 'exp-1',
      userJwt: 'bad-jwt',
      nowProvider: () => nowMs,
    });
    expect(unauthDownload).toMatchObject({ ok: false, statusCode: 401 });

    const expiredDownload = await getExportDownloadForUser(mock.store, {
      requestId: 'exp-old',
      userJwt: 'user-jwt-1',
      nowProvider: () => nowMs,
    });
    expect(expiredDownload).toMatchObject({ ok: false, statusCode: 410 });

    const handler = createAccountLifecycleFetchHandler({
      store: mock.store,
      nowProvider: () => nowMs,
    });
    const downloadRes = await handler(
      new Request('https://edge.mangux.app/v1/account-export/exp-1/download', {
        headers: { Authorization: 'Bearer user-jwt-1' },
      }),
    );
    expect(downloadRes.status).toBe(200);
    const downloadJson: unknown = await downloadRes.json();
    expect(downloadJson).toMatchObject({
      ok: true,
      requestId: 'exp-1',
      status: 'ready',
    });
  });

  it('processes deletion jobs by cleaning storage, recording ledger, deleting auth user, and marking completion', async () => {
    let deletionClaimed = false;
    const retryCalls: { status: string; nextRetryAtIso: string | null }[] = [];
    const mock = createInMemoryLifecycleStore({
      async claimNextDeletionJob() {
        if (deletionClaimed) {
          return null;
        }
        deletionClaimed = true;
        return {
          id: 'del-1',
          userId: 'user-del-1',
          status: 'processing',
          attemptCount: 1,
          maxAttempts: 5,
          statusTokenHash: 'hash-123',
          requestedAt: '2026-11-26T10:00:00.000Z',
        };
      },
      async markDeletionRetryOrFailed(params) {
        retryCalls.push({ status: params.status, nextRetryAtIso: params.nextRetryAtIso });
      },
    });

    const delSummary = await processDeletionJobs(mock.store, {
      nowProvider: () => Date.parse('2026-11-26T12:00:00.000Z'),
    });
    expect(delSummary).toEqual({
      claimedCount: 1,
      completedCount: 1,
      failedCount: 0,
      retriedCount: 0,
    });
    expect(mock.ledgerUserIds).toEqual(['user-del-1']);
    expect(mock.deletedAuthUsers).toEqual(['user-del-1']);
    expect(mock.completedDeletions).toEqual([
      { requestId: 'del-1', statusTokenHash: 'hash-123' },
    ]);

    let failClaimed = false;
    const failingMock = createInMemoryLifecycleStore({
      async claimNextDeletionJob() {
        if (failClaimed) {
          return null;
        }
        failClaimed = true;
        return {
          id: 'del-2',
          userId: 'user-del-2',
          status: 'processing',
          attemptCount: 2,
          maxAttempts: 5,
          statusTokenHash: 'hash-456',
          requestedAt: '2026-11-26T10:00:00.000Z',
        };
      },
      async deleteAuthUser() {
        throw new Error('AUTH_ADMIN_UNAVAILABLE');
      },
      async markDeletionRetryOrFailed(params) {
        retryCalls.push({ status: params.status, nextRetryAtIso: params.nextRetryAtIso });
      },
    });

    const failSummary = await processDeletionJobs(failingMock.store, {
      nowProvider: () => Date.parse('2026-11-26T12:00:00.000Z'),
      randomProvider: () => 0.5,
    });
    expect(failSummary).toEqual({
      claimedCount: 1,
      completedCount: 0,
      failedCount: 0,
      retriedCount: 1,
    });
    expect(retryCalls[0]?.status).toBe('pending');
    expect(retryCalls[0]?.nextRetryAtIso).not.toBeNull();

    const preflightHandler = createAccountLifecycleFetchHandler({
      store: failingMock.store,
      envReader: () => 'development',
    });
    const preflight = await preflightHandler(
      new Request('https://edge.mangux.app/v1/account-export/exp-1/download', {
        method: 'OPTIONS',
      }),
    );
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('Access-Control-Allow-Origin')).toBe('*');
  });
});
