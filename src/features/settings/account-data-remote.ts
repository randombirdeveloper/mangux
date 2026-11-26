import { z } from 'zod';

import { getSupabaseClient, type TypedSupabaseClient } from '@/lib/supabase';
import { createAppError, type AppError } from '@/types';

export interface AccountExportRequestResult {
  readonly requestId: string;
  readonly status: string;
  readonly requestedAt: string;
}

export interface AccountDeletionRequestResult {
  readonly requestId: string;
  readonly status: string;
  readonly profileClosed: boolean;
  readonly requestedAt: string;
}

export interface AccountDataRpcResponse {
  readonly data: unknown;
  readonly error: { readonly message: string } | null;
}

export interface AccountDataRpcClient {
  rpc(fn: 'request_account_export'): PromiseLike<AccountDataRpcResponse>;
  rpc(
    fn: 'request_account_deletion',
    params: { readonly p_confirmation: string },
  ): PromiseLike<AccountDataRpcResponse>;
}

export interface AccountDataRemoteAdapter {
  requestExport(): Promise<AccountExportRequestResult>;
  requestDeletion(confirmation: string): Promise<AccountDeletionRequestResult>;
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
});

const accountDeletionResponseSchema = z.object({
  requestId: z.string().min(1),
  status: z.string().min(1),
  profileClosed: z.boolean(),
  requestedAt: z.string().min(1),
});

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
}

export function createDefaultAccountDataRemoteAdapter(
  client?: TypedSupabaseClient | null,
): AccountDataRemoteAdapter | null {
  const resolvedClient = client === undefined ? getSupabaseClient() : client;
  if (resolvedClient === null) {
    return null;
  }
  return new SupabaseAccountDataRemoteAdapter(resolvedClient);
}
