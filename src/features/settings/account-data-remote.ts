import { z } from 'zod';

import { getSupabaseClient, type TypedSupabaseClient } from '@/lib/supabase';
import { createAppError, type AppError } from '@/types';

export interface AccountExportRequestResult {
  readonly requestId: string;
  readonly status: string;
  readonly requestedAt: string;
  readonly schemaVersion?: number | undefined;
  readonly snapshotRevision?: number | undefined;
  readonly reused?: boolean | undefined;
}

export type AccountExportDownloadResult =
  | {
      readonly status: 'pending';
      readonly exportStatus: string;
    }
  | {
      readonly status: 'ready';
      readonly payload: Record<string, unknown>;
    };

export interface AccountDeletionRequestResult {
  readonly requestId: string;
  readonly status: string;
  readonly profileClosed: boolean;
  readonly requestedAt: string;
  readonly statusToken?: string | null | undefined;
  readonly statusExpiresAt?: string | null | undefined;
  readonly reused?: boolean | undefined;
}

export type AccountDeletionStatusResult =
  | { readonly found: false }
  | {
      readonly found: true;
      readonly status: string;
      readonly requestedAt: string;
      readonly completedAt: string | null;
      readonly expiresAt: string;
    };

export interface AccountDataRpcResponse {
  readonly data: unknown;
  readonly error: { readonly message: string } | null;
}

export interface AccountDataQueryResponse {
  readonly data: unknown;
  readonly error: unknown;
}

export interface AccountDataStorageDownloadResponse {
  readonly data: unknown;
  readonly error: unknown;
}

export interface AccountDataRpcClient {
  rpc(fn: 'request_account_export'): PromiseLike<AccountDataRpcResponse>;
  rpc(
    fn: 'request_account_deletion',
    params: { readonly p_confirmation: string },
  ): PromiseLike<AccountDataRpcResponse>;
  rpc(
    fn: 'get_account_deletion_status',
    params: { readonly p_status_token: string },
  ): PromiseLike<AccountDataRpcResponse>;
  from?: (relation: 'account_export_requests') => {
    select(columns: string): {
      eq(column: 'id', value: string): {
        maybeSingle(): PromiseLike<AccountDataQueryResponse>;
      };
    };
  };
  storage?: {
    from(bucket: 'account-exports'): {
      download(path: string): PromiseLike<AccountDataStorageDownloadResponse>;
    };
  };
}

export interface AccountDataRemoteAdapter {
  requestExport(): Promise<AccountExportRequestResult>;
  downloadAccountExport?: (requestId: string) => Promise<AccountExportDownloadResult>;
  requestDeletion(confirmation: string): Promise<AccountDeletionRequestResult>;
  checkDeletionStatus?: (statusToken: string) => Promise<AccountDeletionStatusResult>;
}

export class AccountDataRemoteError extends Error {
  public readonly appError: AppError;

  public constructor(appError: AppError) {
    super(appError.messageKey);
    this.name = 'AccountDataRemoteError';
    this.appError = appError;
  }
}

const accountExportResponseSchema = z.object({
  requestId: z.string().min(1),
  status: z.string().min(1),
  requestedAt: z.string().min(1),
  schemaVersion: z.number().int().positive().optional(),
  snapshotRevision: z.number().int().nonnegative().optional(),
  reused: z.boolean().optional(),
});

const accountExportRequestRowSchema = z.object({
  id: z.string().min(1),
  status: z.string().min(1),
  storage_object_path: z.string().nullable(),
});

const accountDeletionResponseSchema = z.object({
  requestId: z.string().min(1),
  status: z.string().min(1),
  profileClosed: z.boolean(),
  requestedAt: z.string().min(1),
  statusToken: z.string().nullable().optional(),
  statusExpiresAt: z.string().nullable().optional(),
  reused: z.boolean().optional(),
});

const accountDeletionStatusResponseSchema = z.discriminatedUnion('found', [
  z.object({ found: z.literal(false) }),
  z.object({
    found: z.literal(true),
    status: z.string().min(1),
    requestedAt: z.string().min(1),
    completedAt: z.string().nullable(),
    expiresAt: z.string().min(1),
  }),
]);

async function readDownloadedPayloadText(blobOrText: unknown): Promise<string> {
  if (typeof blobOrText === 'string') {
    return blobOrText;
  }
  if (
    typeof blobOrText === 'object' &&
    blobOrText !== null &&
    'text' in blobOrText &&
    typeof blobOrText.text === 'function'
  ) {
    const result: unknown = await blobOrText.text();
    if (typeof result === 'string') {
      return result;
    }
  }
  throw new Error('UNREADABLE_EXPORT_BLOB');
}

function extractErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const maybeMessage = error.message;
    if (typeof maybeMessage === 'string') {
      return maybeMessage;
    }
  }
  return '';
}

function classifyAccountDataRpcError(error: unknown): AppError {
  const message = extractErrorMessage(error).toUpperCase();
  if (message.includes('UNAUTHORIZED')) {
    return createAppError({
      kind: 'reauthRequired',
      messageKey: 'errors:reauthRequired',
      retryable: false,
    });
  }
  if (message.includes('INVALID_DELETION_CONFIRMATION')) {
    return createAppError({
      kind: 'validation',
      messageKey: 'errors:validation',
      field: 'confirmation',
      retryable: false,
    });
  }
  return createAppError({
    kind: 'network',
    messageKey: 'errors:network',
    retryable: true,
  });
}

export class SupabaseAccountDataRemoteAdapter implements AccountDataRemoteAdapter {
  private readonly client: AccountDataRpcClient;

  public constructor(client: AccountDataRpcClient) {
    this.client = client;
  }

  public async requestExport(): Promise<AccountExportRequestResult> {
    try {
      const { data, error } = await this.client.rpc('request_account_export');
      if (error !== null) {
        throw new AccountDataRemoteError(classifyAccountDataRpcError(error));
      }
      const raw: unknown = data;
      const parsed = accountExportResponseSchema.safeParse(raw);
      if (!parsed.success) {
        throw new AccountDataRemoteError(
          createAppError({
            kind: 'network',
            messageKey: 'errors:network',
            retryable: true,
          }),
        );
      }
      return parsed.data;
    } catch (error) {
      if (error instanceof AccountDataRemoteError) {
        throw error;
      }
      throw new AccountDataRemoteError(classifyAccountDataRpcError(error));
    }
  }

  public async downloadAccountExport(requestId: string): Promise<AccountExportDownloadResult> {
    if (this.client.from === undefined || this.client.storage === undefined) {
      return { status: 'pending', exportStatus: 'pending' };
    }

    try {
      const { data, error } = await this.client
        .from('account_export_requests')
        .select('id, status, storage_object_path')
        .eq('id', requestId)
        .maybeSingle();

      if (error !== null && error !== undefined) {
        throw new AccountDataRemoteError(classifyAccountDataRpcError(error));
      }
      if (data === null || data === undefined) {
        return { status: 'pending', exportStatus: 'pending' };
      }

      const parsedRow = accountExportRequestRowSchema.safeParse(data);
      if (!parsedRow.success) {
        throw new AccountDataRemoteError(
          createAppError({
            kind: 'network',
            messageKey: 'errors:network',
            retryable: true,
          }),
        );
      }

      if (parsedRow.data.status !== 'completed' || parsedRow.data.storage_object_path === null) {
        return { status: 'pending', exportStatus: parsedRow.data.status };
      }

      const downloadRes = await this.client.storage
        .from('account-exports')
        .download(parsedRow.data.storage_object_path);
      if (downloadRes.error !== null && downloadRes.error !== undefined) {
        throw new AccountDataRemoteError(classifyAccountDataRpcError(downloadRes.error));
      }

      const text = await readDownloadedPayloadText(downloadRes.data);
      const rawJson: unknown = JSON.parse(text);
      const parsedPayload = z.record(z.unknown()).safeParse(rawJson);
      if (!parsedPayload.success) {
        throw new AccountDataRemoteError(
          createAppError({
            kind: 'network',
            messageKey: 'errors:network',
            retryable: true,
          }),
        );
      }

      return { status: 'ready', payload: parsedPayload.data };
    } catch (error) {
      if (error instanceof AccountDataRemoteError) {
        throw error;
      }
      throw new AccountDataRemoteError(classifyAccountDataRpcError(error));
    }
  }

  public async requestDeletion(confirmation: string): Promise<AccountDeletionRequestResult> {
    try {
      const { data, error } = await this.client.rpc('request_account_deletion', {
        p_confirmation: confirmation,
      });
      if (error !== null) {
        throw new AccountDataRemoteError(classifyAccountDataRpcError(error));
      }
      const raw: unknown = data;
      const parsed = accountDeletionResponseSchema.safeParse(raw);
      if (!parsed.success) {
        throw new AccountDataRemoteError(
          createAppError({
            kind: 'network',
            messageKey: 'errors:network',
            retryable: true,
          }),
        );
      }
      return parsed.data;
    } catch (error) {
      if (error instanceof AccountDataRemoteError) {
        throw error;
      }
      throw new AccountDataRemoteError(classifyAccountDataRpcError(error));
    }
  }

  public async checkDeletionStatus(statusToken: string): Promise<AccountDeletionStatusResult> {
    try {
      const { data, error } = await this.client.rpc('get_account_deletion_status', {
        p_status_token: statusToken,
      });
      if (error !== null) {
        throw new AccountDataRemoteError(classifyAccountDataRpcError(error));
      }
      const raw: unknown = data;
      const parsed = accountDeletionStatusResponseSchema.safeParse(raw);
      if (!parsed.success) {
        throw new AccountDataRemoteError(
          createAppError({
            kind: 'network',
            messageKey: 'errors:network',
            retryable: true,
          }),
        );
      }
      return parsed.data;
    } catch (error) {
      if (error instanceof AccountDataRemoteError) {
        throw error;
      }
      throw new AccountDataRemoteError(classifyAccountDataRpcError(error));
    }
  }
}

function adaptTypedAccountDataClient(client: TypedSupabaseClient): AccountDataRpcClient {
  return {
    rpc: (fn: string, params?: Record<string, unknown>) => {
      if (fn === 'request_account_export') {
        return client.rpc('request_account_export');
      }
      if (fn === 'request_account_deletion') {
        const confirmation =
          params !== undefined && typeof params.p_confirmation === 'string'
            ? params.p_confirmation
            : '';
        return client.rpc('request_account_deletion', { p_confirmation: confirmation });
      }
      const statusToken =
        params !== undefined && typeof params.p_status_token === 'string'
          ? params.p_status_token
          : '';
      return client.rpc('get_account_deletion_status', { p_status_token: statusToken });
    },
    from: (relation) => ({
      select: (columns) => ({
        eq: (column, value) => ({
          maybeSingle: () => client.from(relation).select(columns).eq(column, value).maybeSingle(),
        }),
      }),
    }),
    storage: {
      from: (bucket) => ({
        download: (path) => client.storage.from(bucket).download(path),
      }),
    },
  };
}

export function createDefaultAccountDataRemoteAdapter(
  client?: TypedSupabaseClient | null,
): AccountDataRemoteAdapter | null {
  const resolvedClient = client === undefined ? getSupabaseClient() : client;
  if (resolvedClient === null) {
    return null;
  }
  return new SupabaseAccountDataRemoteAdapter(adaptTypedAccountDataClient(resolvedClient));
}
