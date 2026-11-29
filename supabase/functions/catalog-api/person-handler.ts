import { z } from 'zod';
import {
  canonicalPersonSchema,
  DEFAULT_PROVIDER_POLICIES,
  filterPersonByPolicy,
  getFieldCapability,
  isProviderEnabled,
  type CatalogError,
  type ProviderPolicy,
  type ProviderPort,
} from '../_shared/catalog/index.ts';
import { CORS_HEADERS } from '../_shared/env.ts';

function personResponse(body: unknown, status: number, retryAfter?: number | null): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...(retryAfter != null ? { 'Retry-After': String(Math.max(1, retryAfter)) } : {}),
    },
  });
}

function personError(error: CatalogError): Response {
  const status =
    error.kind === 'notFound'
      ? 404
      : error.kind === 'providerDisabled'
        ? 503
        : error.kind === 'unsupportedOperation'
          ? 501
          : error.kind === 'validation'
            ? 400
            : error.kind === 'rateLimited'
              ? 429
              : error.kind === 'timeout'
                ? 504
                : 502;
  return personResponse(
    { error },
    status,
    error.kind === 'rateLimited' ? error.retryAfterSeconds : null,
  );
}

export async function handlePersonDetails(params: {
  readonly provider: string;
  readonly personId: string;
  readonly page: string | undefined;
  readonly locale: string;
  readonly region: string;
  readonly safeMode: boolean;
  readonly signal: AbortSignal;
  readonly providers: readonly ProviderPort[];
  readonly policies: Readonly<Partial<Record<'tmdb' | 'kitsu', ProviderPolicy>>> | undefined;
  readonly timeoutMs: number;
}): Promise<Response> {
  const query = z
    .object({
      provider: z.enum(['tmdb', 'kitsu']),
      personId: z.string().regex(/^[1-9]\d{0,14}$/),
      page: z.coerce.number().int().min(1).max(1000),
    })
    .safeParse({
      provider: params.provider,
      personId: params.personId,
      page: params.page ?? '1',
    });
  if (!query.success)
    return personError({
      kind: 'validation',
      message: 'INVALID_PERSON_QUERY',
      retryable: false,
    });
  const { provider, personId, page } = query.data;
  const policy = params.policies?.[provider] ?? DEFAULT_PROVIDER_POLICIES[provider];
  if (
    !isProviderEnabled(policy) ||
    getFieldCapability(policy, 'credits') === 'disabled' ||
    getFieldCapability(policy, 'core') === 'disabled' ||
    getFieldCapability(policy, 'titles') === 'disabled'
  ) {
    return personError({
      kind: 'providerDisabled',
      provider,
      retryable: false,
    });
  }
  const adapter = params.providers.find((entry) => entry.providerId === provider);
  if (adapter?.getPersonDetails === undefined) {
    return personError({
      kind: 'unsupportedOperation',
      provider,
      operation: 'personDetails',
      retryable: false,
    });
  }
  const controller = new AbortController();
  const abort = () => controller.abort();
  params.signal.addEventListener('abort', abort, { once: true });
  if (params.signal.aborted) controller.abort();
  const timer = setTimeout(abort, params.timeoutMs);
  try {
    const result = await adapter.getPersonDetails({
      externalId: personId,
      locale: params.locale,
      region: params.region,
      page,
      safeMode: params.safeMode,
      signal: controller.signal,
    });
    if (controller.signal.aborted) {
      return personError(
        params.signal.aborted
          ? { kind: 'aborted', provider, retryable: false }
          : { kind: 'timeout', provider, retryable: true },
      );
    }
    if (!result.ok) return personError(result.error);
    const parsed = canonicalPersonSchema.safeParse(result.data);
    if (!parsed.success || parsed.data.id !== personId || parsed.data.provider !== provider) {
      return personError({
        kind: 'validation',
        message: 'INVALID_PERSON_RESPONSE',
        retryable: false,
      });
    }
    return personResponse({ person: filterPersonByPolicy(parsed.data, policy) }, 200);
  } catch {
    return personError({
      kind: 'network',
      provider,
      statusCode: null,
      retryable: true,
    });
  } finally {
    clearTimeout(timer);
    params.signal.removeEventListener('abort', abort);
  }
}
