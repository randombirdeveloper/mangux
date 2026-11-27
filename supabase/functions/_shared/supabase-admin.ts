import { z } from 'zod';

export type SupabaseFetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface SupabaseRestClientConfig {
  readonly supabaseUrl: string;
  readonly serviceRoleKey: string;
  readonly anonKey?: string | undefined;
  readonly fetchFn?: SupabaseFetchLike | undefined;
}

export type SupabaseRestResult<T> =
  | { readonly ok: true; readonly status: number; readonly data: T }
  | {
      readonly ok: false;
      readonly status: number;
      readonly error: string;
      readonly code?: string | undefined;
    };

export interface StorageObjectEntry {
  readonly name: string;
  readonly id?: string | null | undefined;
}

export interface AuthenticatedSupabaseUser {
  readonly id: string;
  readonly email: string | null;
}

const errorPayloadSchema = z.object({
  message: z.string().optional(),
  error: z.string().optional(),
  error_description: z.string().optional(),
  code: z.string().optional(),
  hint: z.string().optional(),
});

const storageSignResponseSchema = z.object({
  signedURL: z.string().optional(),
  signedUrl: z.string().optional(),
});

const storageListEntrySchema = z.object({
  name: z.string().min(1),
  id: z.string().nullable().optional(),
});

const authUserResponseSchema = z.object({
  id: z.string().min(1),
  email: z.string().nullable().optional(),
});

function encodePathSegments(path: string): string {
  return path
    .split('/')
    .filter((segment) => segment.length > 0)
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

async function parseJsonSafely(response: Response): Promise<unknown> {
  const text = await response.text();
  if (text.trim().length === 0) {
    return null;
  }
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function extractFailureDetails(payload: unknown, fallbackStatus: number): {
  readonly message: string;
  readonly code?: string | undefined;
} {
  const parsed = errorPayloadSchema.safeParse(payload);
  if (parsed.success) {
    const message =
      parsed.data.message ??
      parsed.data.error_description ??
      parsed.data.error ??
      `HTTP_${fallbackStatus}`;
    return {
      message,
      code: parsed.data.code,
    };
  }
  if (typeof payload === 'string' && payload.trim().length > 0) {
    return { message: payload.trim() };
  }
  return { message: `HTTP_${fallbackStatus}` };
}

export class SupabaseRestClient {
  private readonly baseUrl: string;
  private readonly serviceRoleKey: string;
  private readonly anonKey: string | undefined;
  private readonly fetchFn: SupabaseFetchLike;

  constructor(config: SupabaseRestClientConfig) {
    this.baseUrl = config.supabaseUrl.replace(/\/+$/, '');
    this.serviceRoleKey = config.serviceRoleKey;
    this.anonKey = config.anonKey;
    this.fetchFn = config.fetchFn ?? ((input, init) => fetch(input, init));
  }

  public async rpc(
    fnName: string,
    params: Record<string, unknown> = {},
    options?: { readonly userJwt?: string | undefined },
  ): Promise<SupabaseRestResult<unknown>> {
    const bearer = options?.userJwt ?? this.serviceRoleKey;
    const apiKey =
      options?.userJwt !== undefined && this.anonKey !== undefined
        ? this.anonKey
        : this.serviceRoleKey;

    return this.requestJson(`/rest/v1/rpc/${encodeURIComponent(fnName)}`, {
      method: 'POST',
      headers: {
        apikey: apiKey,
        Authorization: `Bearer ${bearer}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(params),
    });
  }

  public async select(
    table: string,
    query: string = '',
    options?: { readonly userJwt?: string | undefined },
  ): Promise<SupabaseRestResult<unknown>> {
    const bearer = options?.userJwt ?? this.serviceRoleKey;
    const apiKey =
      options?.userJwt !== undefined && this.anonKey !== undefined
        ? this.anonKey
        : this.serviceRoleKey;
    const suffix = query.length > 0 ? `?${query}` : '';

    return this.requestJson(`/rest/v1/${encodeURIComponent(table)}${suffix}`, {
      method: 'GET',
      headers: {
        apikey: apiKey,
        Authorization: `Bearer ${bearer}`,
        Accept: 'application/json',
      },
    });
  }

  public async insert(
    table: string,
    rows: unknown,
    options?: {
      readonly upsert?: boolean | undefined;
      readonly onConflict?: string | undefined;
      readonly returning?: boolean | undefined;
    },
  ): Promise<SupabaseRestResult<unknown>> {
    const preferParts: string[] = [];
    if (options?.upsert === true) {
      preferParts.push('resolution=merge-duplicates');
    }
    preferParts.push(options?.returning === true ? 'return=representation' : 'return=minimal');

    const conflictQuery =
      options?.onConflict !== undefined && options.onConflict.length > 0
        ? `?on_conflict=${encodeURIComponent(options.onConflict)}`
        : '';

    return this.requestJson(`/rest/v1/${encodeURIComponent(table)}${conflictQuery}`, {
      method: 'POST',
      headers: {
        apikey: this.serviceRoleKey,
        Authorization: `Bearer ${this.serviceRoleKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Prefer: preferParts.join(','),
      },
      body: JSON.stringify(rows),
    });
  }

  public async update(
    table: string,
    filterQuery: string,
    patch: Record<string, unknown>,
    options?: { readonly returning?: boolean | undefined },
  ): Promise<SupabaseRestResult<unknown>> {
    const suffix = filterQuery.length > 0 ? `?${filterQuery}` : '';
    return this.requestJson(`/rest/v1/${encodeURIComponent(table)}${suffix}`, {
      method: 'PATCH',
      headers: {
        apikey: this.serviceRoleKey,
        Authorization: `Bearer ${this.serviceRoleKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Prefer: options?.returning === true ? 'return=representation' : 'return=minimal',
      },
      body: JSON.stringify(patch),
    });
  }

  public async delete(
    table: string,
    filterQuery: string,
    options?: { readonly returning?: boolean | undefined },
  ): Promise<SupabaseRestResult<unknown>> {
    const suffix = filterQuery.length > 0 ? `?${filterQuery}` : '';
    return this.requestJson(`/rest/v1/${encodeURIComponent(table)}${suffix}`, {
      method: 'DELETE',
      headers: {
        apikey: this.serviceRoleKey,
        Authorization: `Bearer ${this.serviceRoleKey}`,
        Accept: 'application/json',
        Prefer: options?.returning === true ? 'return=representation' : 'return=minimal',
      },
    });
  }

  public async storageUpload(
    bucket: string,
    objectPath: string,
    body: string | Uint8Array,
    contentType: string,
    upsert: boolean = true,
  ): Promise<SupabaseRestResult<unknown>> {
    const encodedPath = encodePathSegments(objectPath);
    const requestBody: BodyInit = typeof body === 'string' ? body : new Uint8Array(body);
    return this.requestJson(
      `/storage/v1/object/${encodeURIComponent(bucket)}/${encodedPath}`,
      {
        method: 'POST',
        headers: {
          apikey: this.serviceRoleKey,
          Authorization: `Bearer ${this.serviceRoleKey}`,
          'Content-Type': contentType,
          'x-upsert': upsert ? 'true' : 'false',
        },
        body: requestBody,
      },
    );
  }

  public async storageCreateSignedUrl(
    bucket: string,
    objectPath: string,
    expiresInSeconds: number,
  ): Promise<SupabaseRestResult<{ readonly signedUrl: string }>> {
    const encodedPath = encodePathSegments(objectPath);
    const result = await this.requestJson(
      `/storage/v1/object/sign/${encodeURIComponent(bucket)}/${encodedPath}`,
      {
        method: 'POST',
        headers: {
          apikey: this.serviceRoleKey,
          Authorization: `Bearer ${this.serviceRoleKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ expiresIn: expiresInSeconds }),
      },
    );
    if (!result.ok) {
      return result;
    }
    const parsed = storageSignResponseSchema.safeParse(result.data);
    if (!parsed.success) {
      return { ok: false, status: 500, error: 'INVALID_STORAGE_SIGN_RESPONSE' };
    }
    const rawPath = parsed.data.signedURL ?? parsed.data.signedUrl;
    if (rawPath === undefined || rawPath.trim().length === 0) {
      return { ok: false, status: 500, error: 'MISSING_SIGNED_URL' };
    }
    const signedUrl = rawPath.startsWith('http://') || rawPath.startsWith('https://')
      ? rawPath
      : `${this.baseUrl}/storage/v1${rawPath.startsWith('/') ? rawPath : `/${rawPath}`}`;
    return { ok: true, status: result.status, data: { signedUrl } };
  }

  public async storageList(
    bucket: string,
    prefix: string,
    limit: number = 100,
    offset: number = 0,
  ): Promise<SupabaseRestResult<readonly StorageObjectEntry[]>> {
    const result = await this.requestJson(
      `/storage/v1/object/list/${encodeURIComponent(bucket)}`,
      {
        method: 'POST',
        headers: {
          apikey: this.serviceRoleKey,
          Authorization: `Bearer ${this.serviceRoleKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ prefix, limit, offset }),
      },
    );
    if (!result.ok) {
      return result;
    }
    const parsed = z.array(storageListEntrySchema).safeParse(result.data);
    if (!parsed.success) {
      return { ok: true, status: result.status, data: [] };
    }
    return { ok: true, status: result.status, data: parsed.data };
  }

  public async storageRemove(
    bucket: string,
    paths: readonly string[],
  ): Promise<SupabaseRestResult<unknown>> {
    if (paths.length === 0) {
      return { ok: true, status: 200, data: [] };
    }
    return this.requestJson(`/storage/v1/object/${encodeURIComponent(bucket)}`, {
      method: 'DELETE',
      headers: {
        apikey: this.serviceRoleKey,
        Authorization: `Bearer ${this.serviceRoleKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ prefixes: [...paths] }),
    });
  }

  public async authGetUser(
    userJwt: string,
  ): Promise<SupabaseRestResult<AuthenticatedSupabaseUser>> {
    const apiKey = this.anonKey ?? this.serviceRoleKey;
    const result = await this.requestJson('/auth/v1/user', {
      method: 'GET',
      headers: {
        apikey: apiKey,
        Authorization: `Bearer ${userJwt}`,
        Accept: 'application/json',
      },
    });
    if (!result.ok) {
      return result;
    }
    const parsed = authUserResponseSchema.safeParse(result.data);
    if (!parsed.success) {
      return { ok: false, status: 401, error: 'INVALID_USER_JWT' };
    }
    return {
      ok: true,
      status: result.status,
      data: {
        id: parsed.data.id,
        email: parsed.data.email ?? null,
      },
    };
  }

  public async authAdminDeleteUser(userId: string): Promise<SupabaseRestResult<null>> {
    const result = await this.requestJson(
      `/auth/v1/admin/users/${encodeURIComponent(userId)}`,
      {
        method: 'DELETE',
        headers: {
          apikey: this.serviceRoleKey,
          Authorization: `Bearer ${this.serviceRoleKey}`,
          Accept: 'application/json',
        },
      },
    );
    if (!result.ok) {
      return result;
    }
    return { ok: true, status: result.status, data: null };
  }

  private async requestJson(
    path: string,
    init: RequestInit,
  ): Promise<SupabaseRestResult<unknown>> {
    try {
      const response = await this.fetchFn(`${this.baseUrl}${path}`, init);
      const payload = await parseJsonSafely(response);
      if (!response.ok) {
        const failure = extractFailureDetails(payload, response.status);
        return {
          ok: false,
          status: response.status,
          error: failure.message,
          code: failure.code,
        };
      }
      return {
        ok: true,
        status: response.status,
        data: payload,
      };
    } catch (error) {
      return {
        ok: false,
        status: 0,
        error: error instanceof Error ? error.message : 'NETWORK_ERROR',
      };
    }
  }
}
