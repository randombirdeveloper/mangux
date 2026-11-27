import { z } from 'zod';
import type { SupabaseRestClient } from '../_shared/supabase-admin.ts';
import type {
  PublicTierBlockPortResult,
  PublicTierLookupPort,
  PublicTierReportPortResult,
} from './handler.ts';
import type { PublicTierLocale } from './html.ts';

const reportRpcResultSchema = z.object({
  found: z.boolean(),
  reportId: z.string().optional(),
  status: z.string().optional(),
  idempotentReplay: z.boolean().optional(),
});

export class SupabasePublicTierLookup implements PublicTierLookupPort {
  private readonly client: SupabaseRestClient;

  constructor(client: SupabaseRestClient) {
    this.client = client;
  }

  public async findByShareId(params: {
    readonly shareId: string;
    readonly expectedKind: 'list' | 'template';
    readonly locale: PublicTierLocale;
    readonly viewerJwt?: string | undefined;
  }): Promise<unknown | null> {
    let viewerId: string | null = null;
    if (params.viewerJwt !== undefined) {
      const userRes = await this.client.authGetUser(params.viewerJwt);
      if (userRes.ok) {
        viewerId = userRes.data.id;
      }
    }

    const res = await this.client.rpc('get_public_tier_board', {
      p_share_id: params.shareId,
      p_expected_kind: params.expectedKind,
      p_locale: params.locale,
      p_viewer_id: viewerId,
    });

    if (!res.ok) {
      return null;
    }
    return res.data;
  }

  public async reportByShareId(params: {
    readonly shareId: string;
    readonly reporterKey: string;
    readonly reasonCode: string;
    readonly operationId: string;
  }): Promise<PublicTierReportPortResult> {
    const res = await this.client.rpc('report_public_tier_board', {
      p_payload: {
        shareId: params.shareId,
        reporterKey: params.reporterKey,
        reasonCode: params.reasonCode,
        operationId: params.operationId,
      },
    });

    if (!res.ok) {
      const upper = res.error.toUpperCase();
      if (upper.includes('INVALID_INPUT')) {
        return { ok: false, kind: 'validation', message: 'INVALID_INPUT' };
      }
      return { ok: false, kind: 'internal', message: res.error };
    }

    const parsed = reportRpcResultSchema.safeParse(res.data);
    if (!parsed.success) {
      return { ok: false, kind: 'internal', message: 'INVALID_REPORT_RPC_RESPONSE' };
    }

    return {
      ok: true,
      found: parsed.data.found,
      reportId: parsed.data.reportId,
      status: parsed.data.status,
      idempotentReplay: parsed.data.idempotentReplay,
    };
  }

  public async blockAuthorByShareId(params: {
    readonly shareId: string;
    readonly userJwt: string;
  }): Promise<PublicTierBlockPortResult> {
    const res = await this.client.rpc(
      'block_tier_author_by_share',
      { p_share_id: params.shareId },
      { userJwt: params.userJwt },
    );

    if (!res.ok) {
      const upper = res.error.toUpperCase();
      if (res.status === 401 || upper.includes('AUTH_REQUIRED') || upper.includes('UNAUTHORIZED')) {
        return { ok: false, kind: 'unauthorized', message: 'AUTH_REQUIRED' };
      }
      if (upper.includes('NOT_FOUND')) {
        return { ok: false, kind: 'notFound', message: 'NOT_FOUND' };
      }
      if (upper.includes('INVALID_INPUT')) {
        return { ok: false, kind: 'validation', message: 'INVALID_INPUT' };
      }
      return { ok: false, kind: 'internal', message: res.error };
    }

    return { ok: true, blocked: true };
  }
}
