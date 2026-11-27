import { z } from 'zod';
import type { SupabaseRestClient } from '../_shared/supabase-admin.ts';
import type {
  AccountDeletionPort,
  AccountDeletionRequestPortResult,
  AccountDeletionStatusPortResult,
  PublicProfileLookupPort,
} from './handler.ts';
import type { PublicProfileLocale } from './html.ts';

const deletionRequestRpcSchema = z.object({
  requestId: z.string().min(1),
  status: z.string().min(1),
  profileClosed: z.boolean(),
  requestedAt: z.string().min(1),
  statusToken: z.string().nullable().optional(),
  statusExpiresAt: z.string().nullable().optional(),
  reused: z.boolean().optional(),
});

const deletionStatusRpcSchema = z.object({
  found: z.boolean(),
  status: z.string().nullable().optional(),
  requestedAt: z.string().nullable().optional(),
  completedAt: z.string().nullable().optional(),
  expiresAt: z.string().nullable().optional(),
});

export class SupabasePublicProfileLookup implements PublicProfileLookupPort {
  private readonly client: SupabaseRestClient;

  constructor(client: SupabaseRestClient) {
    this.client = client;
  }

  public async findByHandle(
    normalizedHandle: string,
    locale: PublicProfileLocale = 'tr',
  ): Promise<unknown | null> {
    const res = await this.client.rpc('get_public_profile_by_handle', {
      p_handle: normalizedHandle,
      p_locale: locale,
    });
    if (!res.ok) {
      return null;
    }
    return res.data;
  }
}

export class SupabaseAccountDeletionAdapter implements AccountDeletionPort {
  private readonly client: SupabaseRestClient;

  constructor(client: SupabaseRestClient) {
    this.client = client;
  }

  public async requestDeletion(
    userJwt: string,
    confirmation: string,
  ): Promise<AccountDeletionRequestPortResult> {
    const res = await this.client.rpc(
      'request_account_deletion',
      { p_confirmation: confirmation },
      { userJwt },
    );

    if (!res.ok) {
      const upper = res.error.toUpperCase();
      if (res.status === 401 || upper.includes('UNAUTHORIZED')) {
        return { ok: false, kind: 'unauthorized', message: 'UNAUTHORIZED' };
      }
      if (upper.includes('INVALID_DELETION_CONFIRMATION')) {
        return {
          ok: false,
          kind: 'validation',
          message: 'INVALID_DELETION_CONFIRMATION',
        };
      }
      if (upper.includes('ACCOUNT_DELETED')) {
        return { ok: false, kind: 'conflict', message: 'ACCOUNT_DELETED' };
      }
      return { ok: false, kind: 'internal', message: res.error };
    }

    const parsed = deletionRequestRpcSchema.safeParse(res.data);
    if (!parsed.success) {
      return { ok: false, kind: 'internal', message: 'INVALID_DELETION_RPC_RESPONSE' };
    }

    return {
      ok: true,
      data: {
        requestId: parsed.data.requestId,
        status: parsed.data.status,
        profileClosed: parsed.data.profileClosed,
        requestedAt: parsed.data.requestedAt,
        statusToken: parsed.data.statusToken ?? null,
        statusExpiresAt: parsed.data.statusExpiresAt ?? null,
        reused: parsed.data.reused === true,
      },
    };
  }

  public async getDeletionStatus(
    statusToken: string,
  ): Promise<AccountDeletionStatusPortResult> {
    const res = await this.client.rpc('get_account_deletion_status', {
      p_status_token: statusToken,
    });

    if (!res.ok) {
      return { ok: false, message: res.error };
    }

    const parsed = deletionStatusRpcSchema.safeParse(res.data);
    if (!parsed.success) {
      return { ok: false, message: 'INVALID_STATUS_RPC_RESPONSE' };
    }

    return {
      ok: true,
      data: {
        found: parsed.data.found,
        status: parsed.data.status ?? null,
        requestedAt: parsed.data.requestedAt ?? null,
        completedAt: parsed.data.completedAt ?? null,
        expiresAt: parsed.data.expiresAt ?? null,
      },
    };
  }
}
