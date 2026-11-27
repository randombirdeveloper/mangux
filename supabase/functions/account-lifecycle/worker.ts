import { z } from 'zod';
import { computeBoundedBackoffSeconds } from '../catalog-worker/worker.ts';
import type { SupabaseRestClient } from '../_shared/supabase-admin.ts';

const EXPORT_TTL_MS = 24 * 60 * 60 * 1000;
const EXPORT_SIGNED_URL_TTL_SECONDS = 300;
const DEFAULT_BATCH_LIMIT = 5;
const MAX_BATCH_LIMIT = 20;
const DEFAULT_EXPIRY_LIMIT = 50;

export interface AccountExportJob {
  readonly id: string;
  readonly userId: string;
  readonly status: string;
  readonly attemptCount: number;
  readonly maxAttempts: number;
  readonly schemaVersion: number;
  readonly snapshotRevision: number;
  readonly requestedAt: string;
}

export interface AccountDeletionJob {
  readonly id: string;
  readonly userId: string;
  readonly status: string;
  readonly attemptCount: number;
  readonly maxAttempts: number;
  readonly statusTokenHash: string | null;
  readonly requestedAt: string;
}

export interface ExpiredExportRecord {
  readonly id: string;
  readonly storageObjectPath: string | null;
}

export interface UserExportRequestRecord {
  readonly id: string;
  readonly userId: string;
  readonly status: string;
  readonly storageObjectPath: string | null;
  readonly expiresAt: string | null;
}

export interface AccountExportBundle {
  readonly schemaVersion: 1;
  readonly exportedAt: string;
  readonly snapshotRevision: number;
  readonly sections: unknown;
}

export interface AccountLifecycleStore {
  claimNextExportJob(workerId: string): Promise<AccountExportJob | null>;
  getUserExportSnapshot(userId: string): Promise<unknown>;
  uploadExportBundle(objectPath: string, jsonPayload: string): Promise<void>;
  markExportReady(params: {
    readonly requestId: string;
    readonly storageObjectPath: string;
    readonly completedAtIso: string;
    readonly expiresAtIso: string;
  }): Promise<void>;
  markExportRetryOrFailed(params: {
    readonly requestId: string;
    readonly status: 'pending' | 'failed';
    readonly nextRetryAtIso: string | null;
  }): Promise<void>;
  listExpiredExports(nowIso: string, limit: number): Promise<readonly ExpiredExportRecord[]>;
  removeExportObject(objectPath: string): Promise<void>;
  markExportExpired(requestId: string): Promise<void>;
  getExportRequestForUser(
    requestId: string,
    userId: string,
  ): Promise<UserExportRequestRecord | null>;
  createExportSignedDownloadUrl(objectPath: string, expiresInSeconds: number): Promise<string>;
  verifyUserJwt(userJwt: string): Promise<{ readonly id: string } | null>;
  claimNextDeletionJob(workerId: string): Promise<AccountDeletionJob | null>;
  removeUserStorageObjects(userId: string): Promise<{ readonly removedCount: number }>;
  insertDeletionLedger(userId: string, completedAtIso: string): Promise<void>;
  deleteAuthUser(userId: string): Promise<void>;
  markDeletionCompleted(params: {
    readonly requestId: string;
    readonly statusTokenHash: string | null;
    readonly completedAtIso: string;
  }): Promise<void>;
  markDeletionRetryOrFailed(params: {
    readonly requestId: string;
    readonly statusTokenHash: string | null;
    readonly status: 'pending' | 'failed';
    readonly nextRetryAtIso: string | null;
    readonly errorCode: string;
    readonly errorMessage: string;
  }): Promise<void>;
}

export interface ProcessBatchSummary {
  readonly claimedCount: number;
  readonly completedCount: number;
  readonly failedCount: number;
  readonly retriedCount: number;
}

export interface ExpireExportsSummary {
  readonly expiredCount: number;
}

export interface ExportDownloadResult {
  readonly ok: true;
  readonly requestId: string;
  readonly status: 'ready';
  readonly downloadUrl: string;
  readonly expiresAt: string | null;
  readonly contentExpiresInSeconds: number;
}

export type ExportDownloadOutcome =
  | ExportDownloadResult
  | { readonly ok: false; readonly statusCode: 401 | 404 | 409 | 410; readonly error: string };

const exportJobSchema = z.object({
  id: z.string().min(1),
  userId: z.string().min(1),
  status: z.string().min(1),
  attemptCount: z.number().int().nonnegative(),
  maxAttempts: z.number().int().positive(),
  schemaVersion: z.number().int().positive().default(1),
  snapshotRevision: z.number().int().nonnegative().default(0),
  requestedAt: z.string().min(1),
});

const deletionJobSchema = z.object({
  id: z.string().min(1),
  userId: z.string().min(1),
  status: z.string().min(1),
  attemptCount: z.number().int().nonnegative(),
  maxAttempts: z.number().int().positive(),
  statusTokenHash: z.string().nullable().optional(),
  requestedAt: z.string().min(1),
});

const exportRowSchema = z.object({
  id: z.string().min(1),
  user_id: z.string().min(1).optional(),
  status: z.string().min(1).optional(),
  storage_object_path: z.string().nullable().optional(),
  expires_at: z.string().nullable().optional(),
});

const avatarPathRowSchema = z.object({
  avatar_path: z.string().nullable().optional(),
});

export class PostgresAccountLifecycleStore implements AccountLifecycleStore {
  private readonly client: SupabaseRestClient;

  constructor(client: SupabaseRestClient) {
    this.client = client;
  }

  public async claimNextExportJob(workerId: string): Promise<AccountExportJob | null> {
    const res = await this.client.rpc('claim_next_account_export_job', {
      p_worker_id: workerId,
    });
    if (!res.ok || res.data === null) {
      return null;
    }
    const parsed = exportJobSchema.safeParse(res.data);
    return parsed.success ? parsed.data : null;
  }

  public async getUserExportSnapshot(userId: string): Promise<unknown> {
    const res = await this.client.rpc('get_user_export_snapshot', {
      p_user_id: userId,
    });
    if (!res.ok) {
      throw new Error(`EXPORT_SNAPSHOT_FAILED:${res.error}`);
    }
    return res.data;
  }

  public async uploadExportBundle(objectPath: string, jsonPayload: string): Promise<void> {
    const res = await this.client.storageUpload(
      'account-exports',
      objectPath,
      jsonPayload,
      'application/json; charset=utf-8',
      true,
    );
    if (!res.ok) {
      throw new Error(`EXPORT_UPLOAD_FAILED:${res.error}`);
    }
  }

  public async markExportReady(params: {
    readonly requestId: string;
    readonly storageObjectPath: string;
    readonly completedAtIso: string;
    readonly expiresAtIso: string;
  }): Promise<void> {
    const res = await this.client.update(
      'account_export_requests',
      `id=eq.${encodeURIComponent(params.requestId)}`,
      {
        status: 'ready',
        storage_object_path: params.storageObjectPath,
        completed_at: params.completedAtIso,
        expires_at: params.expiresAtIso,
        next_retry_at: null,
      },
    );
    if (!res.ok) {
      throw new Error(`MARK_EXPORT_READY_FAILED:${res.error}`);
    }
  }

  public async markExportRetryOrFailed(params: {
    readonly requestId: string;
    readonly status: 'pending' | 'failed';
    readonly nextRetryAtIso: string | null;
  }): Promise<void> {
    await this.client.update(
      'account_export_requests',
      `id=eq.${encodeURIComponent(params.requestId)}`,
      {
        status: params.status,
        next_retry_at: params.nextRetryAtIso,
      },
    );
  }

  public async listExpiredExports(
    nowIso: string,
    limit: number,
  ): Promise<readonly ExpiredExportRecord[]> {
    const res = await this.client.select(
      'account_export_requests',
      `select=id,storage_object_path&status=eq.ready&expires_at=lte.${encodeURIComponent(nowIso)}&limit=${limit}`,
    );
    if (!res.ok || !Array.isArray(res.data)) {
      return [];
    }
    const items: ExpiredExportRecord[] = [];
    for (const raw of res.data) {
      const parsed = exportRowSchema.safeParse(raw);
      if (parsed.success) {
        items.push({
          id: parsed.data.id,
          storageObjectPath: parsed.data.storage_object_path ?? null,
        });
      }
    }
    return items;
  }

  public async removeExportObject(objectPath: string): Promise<void> {
    const res = await this.client.storageRemove('account-exports', [objectPath]);
    if (!res.ok && res.status !== 404) {
      throw new Error(`REMOVE_EXPORT_OBJECT_FAILED:${res.error}`);
    }
  }

  public async markExportExpired(requestId: string): Promise<void> {
    const res = await this.client.update(
      'account_export_requests',
      `id=eq.${encodeURIComponent(requestId)}`,
      {
        status: 'expired',
        storage_object_path: null,
      },
    );
    if (!res.ok) {
      throw new Error(`MARK_EXPORT_EXPIRED_FAILED:${res.error}`);
    }
  }

  public async getExportRequestForUser(
    requestId: string,
    userId: string,
  ): Promise<UserExportRequestRecord | null> {
    const res = await this.client.select(
      'account_export_requests',
      `select=id,user_id,status,storage_object_path,expires_at&id=eq.${encodeURIComponent(requestId)}&user_id=eq.${encodeURIComponent(userId)}&limit=1`,
    );
    if (!res.ok || !Array.isArray(res.data) || res.data.length === 0) {
      return null;
    }
    const parsed = exportRowSchema.safeParse(res.data[0]);
    if (!parsed.success) {
      return null;
    }
    return {
      id: parsed.data.id,
      userId: parsed.data.user_id ?? userId,
      status: parsed.data.status ?? 'pending',
      storageObjectPath: parsed.data.storage_object_path ?? null,
      expiresAt: parsed.data.expires_at ?? null,
    };
  }

  public async createExportSignedDownloadUrl(
    objectPath: string,
    expiresInSeconds: number,
  ): Promise<string> {
    const res = await this.client.storageCreateSignedUrl(
      'account-exports',
      objectPath,
      expiresInSeconds,
    );
    if (!res.ok) {
      throw new Error(`CREATE_SIGNED_URL_FAILED:${res.error}`);
    }
    return res.data.signedUrl;
  }

  public async verifyUserJwt(userJwt: string): Promise<{ readonly id: string } | null> {
    const res = await this.client.authGetUser(userJwt);
    if (!res.ok) {
      return null;
    }
    return { id: res.data.id };
  }

  public async claimNextDeletionJob(workerId: string): Promise<AccountDeletionJob | null> {
    const res = await this.client.rpc('claim_next_account_deletion_job', {
      p_worker_id: workerId,
    });
    if (!res.ok || res.data === null) {
      return null;
    }
    const parsed = deletionJobSchema.safeParse(res.data);
    if (!parsed.success) {
      return null;
    }
    return {
      ...parsed.data,
      statusTokenHash: parsed.data.statusTokenHash ?? null,
    };
  }

  public async removeUserStorageObjects(
    userId: string,
  ): Promise<{ readonly removedCount: number }> {
    let removedCount = 0;

    for (const bucket of ['account-exports', 'avatars'] as const) {
      const pathsToRemove = new Set<string>();
      const listRes = await this.client.storageList(bucket, `${userId}/`, 200, 0);
      if (listRes.ok) {
        for (const entry of listRes.data) {
          if (entry.id === null) {
            continue;
          }
          const fullPath = entry.name.startsWith(`${userId}/`)
            ? entry.name
            : `${userId}/${entry.name}`;
          pathsToRemove.add(fullPath);
        }
      }

      if (bucket === 'avatars') {
        const profileRes = await this.client.select(
          'profiles',
          `select=avatar_path&id=eq.${encodeURIComponent(userId)}&limit=1`,
        );
        if (profileRes.ok && Array.isArray(profileRes.data) && profileRes.data.length > 0) {
          const parsedProfile = avatarPathRowSchema.safeParse(profileRes.data[0]);
          if (
            parsedProfile.success &&
            parsedProfile.data.avatar_path !== undefined &&
            parsedProfile.data.avatar_path !== null &&
            parsedProfile.data.avatar_path.trim().length > 0
          ) {
            pathsToRemove.add(parsedProfile.data.avatar_path.trim());
          }
        }
      }

      if (pathsToRemove.size > 0) {
        const pathArray = Array.from(pathsToRemove);
        const rmRes = await this.client.storageRemove(bucket, pathArray);
        if (!rmRes.ok && rmRes.status !== 404) {
          throw new Error(`STORAGE_REMOVE_FAILED:${bucket}:${rmRes.error}`);
        }
        removedCount += pathArray.length;
      }
    }

    return { removedCount };
  }

  public async insertDeletionLedger(userId: string, completedAtIso: string): Promise<void> {
    const res = await this.client.insert(
      'account_deletion_ledger',
      {
        deleted_user_id: userId,
        completed_at: completedAtIso,
      },
      {
        upsert: true,
        onConflict: 'deleted_user_id',
      },
    );
    if (!res.ok) {
      throw new Error(`INSERT_DELETION_LEDGER_FAILED:${res.error}`);
    }
  }

  public async deleteAuthUser(userId: string): Promise<void> {
    const res = await this.client.authAdminDeleteUser(userId);
    if (!res.ok && res.status !== 404) {
      throw new Error(`AUTH_DELETE_USER_FAILED:${res.error}`);
    }
  }

  public async markDeletionCompleted(params: {
    readonly requestId: string;
    readonly statusTokenHash: string | null;
    readonly completedAtIso: string;
  }): Promise<void> {
    await this.client.update(
      'account_deletion_requests',
      `id=eq.${encodeURIComponent(params.requestId)}`,
      {
        status: 'completed',
        completed_at: params.completedAtIso,
        next_retry_at: null,
        last_error: null,
      },
    );

    if (params.statusTokenHash !== null && params.statusTokenHash.length > 0) {
      const statusRes = await this.client.update(
        'deletion_status_records',
        `status_token_hash=eq.${encodeURIComponent(params.statusTokenHash)}`,
        {
          status: 'completed',
          completed_at: params.completedAtIso,
          last_error_code: null,
        },
      );
      if (!statusRes.ok) {
        throw new Error(`MARK_DELETION_STATUS_COMPLETED_FAILED:${statusRes.error}`);
      }
    }
  }

  public async markDeletionRetryOrFailed(params: {
    readonly requestId: string;
    readonly statusTokenHash: string | null;
    readonly status: 'pending' | 'failed';
    readonly nextRetryAtIso: string | null;
    readonly errorCode: string;
    readonly errorMessage: string;
  }): Promise<void> {
    await this.client.update(
      'account_deletion_requests',
      `id=eq.${encodeURIComponent(params.requestId)}`,
      {
        status: params.status,
        next_retry_at: params.nextRetryAtIso,
        last_error: params.errorMessage,
      },
    );

    if (params.statusTokenHash !== null && params.statusTokenHash.length > 0) {
      await this.client.update(
        'deletion_status_records',
        `status_token_hash=eq.${encodeURIComponent(params.statusTokenHash)}`,
        {
          status: params.status,
          last_error_code: params.errorCode,
        },
      );
    }
  }
}

export async function processExportJobs(
  store: AccountLifecycleStore,
  options?: {
    readonly workerId?: string | undefined;
    readonly maxJobs?: number | undefined;
    readonly nowProvider?: (() => number) | undefined;
    readonly randomProvider?: (() => number) | undefined;
  },
): Promise<ProcessBatchSummary> {
  const workerId = options?.workerId ?? 'account-lifecycle-worker';
  const maxJobs = Math.max(1, Math.min(MAX_BATCH_LIMIT, options?.maxJobs ?? DEFAULT_BATCH_LIMIT));
  const nowProvider = options?.nowProvider ?? (() => Date.now());
  const randomProvider = options?.randomProvider ?? (() => Math.random());

  let claimedCount = 0;
  let completedCount = 0;
  let failedCount = 0;
  let retriedCount = 0;

  for (let i = 0; i < maxJobs; i += 1) {
    const job = await store.claimNextExportJob(workerId);
    if (job === null) {
      break;
    }
    claimedCount += 1;

    const nowMs = nowProvider();
    try {
      const snapshot = await store.getUserExportSnapshot(job.userId);
      const bundle: AccountExportBundle = {
        schemaVersion: 1,
        exportedAt: new Date(nowMs).toISOString(),
        snapshotRevision: job.snapshotRevision,
        sections: snapshot,
      };
      const objectPath = `${job.userId}/export-${job.id}.json`;
      await store.uploadExportBundle(objectPath, JSON.stringify(bundle));
      await store.markExportReady({
        requestId: job.id,
        storageObjectPath: objectPath,
        completedAtIso: new Date(nowMs).toISOString(),
        expiresAtIso: new Date(nowMs + EXPORT_TTL_MS).toISOString(),
      });
      completedCount += 1;
    } catch {
      const exhausted = job.attemptCount >= job.maxAttempts;
      if (exhausted) {
        await store.markExportRetryOrFailed({
          requestId: job.id,
          status: 'failed',
          nextRetryAtIso: null,
        });
        failedCount += 1;
      } else {
        const delaySeconds = computeBoundedBackoffSeconds(job.attemptCount, randomProvider());
        await store.markExportRetryOrFailed({
          requestId: job.id,
          status: 'pending',
          nextRetryAtIso: new Date(nowMs + delaySeconds * 1000).toISOString(),
        });
        retriedCount += 1;
      }
    }
  }

  return { claimedCount, completedCount, failedCount, retriedCount };
}

export async function expireReadyExports(
  store: AccountLifecycleStore,
  options?: {
    readonly limit?: number | undefined;
    readonly nowProvider?: (() => number) | undefined;
  },
): Promise<ExpireExportsSummary> {
  const limit = Math.max(1, Math.min(200, options?.limit ?? DEFAULT_EXPIRY_LIMIT));
  const nowMs = options?.nowProvider !== undefined ? options.nowProvider() : Date.now();
  const expiredRows = await store.listExpiredExports(new Date(nowMs).toISOString(), limit);

  let expiredCount = 0;
  for (const row of expiredRows) {
    if (row.storageObjectPath !== null && row.storageObjectPath.trim().length > 0) {
      await store.removeExportObject(row.storageObjectPath);
    }
    await store.markExportExpired(row.id);
    expiredCount += 1;
  }

  return { expiredCount };
}

export async function getExportDownloadForUser(
  store: AccountLifecycleStore,
  params: {
    readonly requestId: string;
    readonly userJwt: string;
    readonly nowProvider?: (() => number) | undefined;
  },
): Promise<ExportDownloadOutcome> {
  const user = await store.verifyUserJwt(params.userJwt);
  if (user === null) {
    return { ok: false, statusCode: 401, error: 'UNAUTHORIZED' };
  }

  const record = await store.getExportRequestForUser(params.requestId, user.id);
  if (record === null) {
    return { ok: false, statusCode: 404, error: 'EXPORT_NOT_FOUND' };
  }

  const nowMs = params.nowProvider !== undefined ? params.nowProvider() : Date.now();
  const isPastExpiry =
    record.expiresAt !== null &&
    !Number.isNaN(Date.parse(record.expiresAt)) &&
    Date.parse(record.expiresAt) <= nowMs;

  if (record.status === 'expired' || isPastExpiry) {
    return { ok: false, statusCode: 410, error: 'EXPORT_EXPIRED' };
  }

  if (record.status !== 'ready' || record.storageObjectPath === null) {
    return { ok: false, statusCode: 409, error: 'EXPORT_NOT_READY' };
  }

  const downloadUrl = await store.createExportSignedDownloadUrl(
    record.storageObjectPath,
    EXPORT_SIGNED_URL_TTL_SECONDS,
  );

  return {
    ok: true,
    requestId: record.id,
    status: 'ready',
    downloadUrl,
    expiresAt: record.expiresAt,
    contentExpiresInSeconds: EXPORT_SIGNED_URL_TTL_SECONDS,
  };
}

export async function processDeletionJobs(
  store: AccountLifecycleStore,
  options?: {
    readonly workerId?: string | undefined;
    readonly maxJobs?: number | undefined;
    readonly nowProvider?: (() => number) | undefined;
    readonly randomProvider?: (() => number) | undefined;
  },
): Promise<ProcessBatchSummary> {
  const workerId = options?.workerId ?? 'account-lifecycle-worker';
  const maxJobs = Math.max(1, Math.min(MAX_BATCH_LIMIT, options?.maxJobs ?? DEFAULT_BATCH_LIMIT));
  const nowProvider = options?.nowProvider ?? (() => Date.now());
  const randomProvider = options?.randomProvider ?? (() => Math.random());

  let claimedCount = 0;
  let completedCount = 0;
  let failedCount = 0;
  let retriedCount = 0;

  for (let i = 0; i < maxJobs; i += 1) {
    const job = await store.claimNextDeletionJob(workerId);
    if (job === null) {
      break;
    }
    claimedCount += 1;

    const nowMs = nowProvider();
    const completedAtIso = new Date(nowMs).toISOString();

    try {
      await store.removeUserStorageObjects(job.userId);
      await store.insertDeletionLedger(job.userId, completedAtIso);
      await store.deleteAuthUser(job.userId);
      await store.markDeletionCompleted({
        requestId: job.id,
        statusTokenHash: job.statusTokenHash,
        completedAtIso,
      });
      completedCount += 1;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'DELETION_FAILED';
      const exhausted = job.attemptCount >= job.maxAttempts;
      if (exhausted) {
        await store.markDeletionRetryOrFailed({
          requestId: job.id,
          statusTokenHash: job.statusTokenHash,
          status: 'failed',
          nextRetryAtIso: null,
          errorCode: 'DELETION_EXHAUSTED',
          errorMessage,
        });
        failedCount += 1;
      } else {
        const delaySeconds = computeBoundedBackoffSeconds(job.attemptCount, randomProvider());
        await store.markDeletionRetryOrFailed({
          requestId: job.id,
          statusTokenHash: job.statusTokenHash,
          status: 'pending',
          nextRetryAtIso: new Date(nowMs + delaySeconds * 1000).toISOString(),
          errorCode: 'DELETION_RETRY',
          errorMessage,
        });
        retriedCount += 1;
      }
    }
  }

  return { claimedCount, completedCount, failedCount, retriedCount };
}
