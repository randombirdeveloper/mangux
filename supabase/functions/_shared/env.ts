export type EdgeEnvironment = 'development' | 'staging' | 'production';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function readDenoEnv(key: string): string | undefined {
  const denoObj: unknown = Reflect.get(globalThis, 'Deno');
  if (!isRecord(denoObj)) {
    return undefined;
  }
  const envObj: unknown = Reflect.get(denoObj, 'env');
  if (!isRecord(envObj)) {
    return undefined;
  }
  const getFn: unknown = Reflect.get(envObj, 'get');
  if (typeof getFn !== 'function') {
    return undefined;
  }
  const raw: unknown = Reflect.apply(getFn, envObj, [key]);
  return typeof raw === 'string' ? raw : undefined;
}

function readProcessEnv(key: string): string | undefined {
  const proc: unknown = Reflect.get(globalThis, 'process');
  if (!isRecord(proc)) {
    return undefined;
  }
  const envObj: unknown = Reflect.get(proc, 'env');
  if (!isRecord(envObj)) {
    return undefined;
  }
  const raw: unknown = Reflect.get(envObj, key);
  return typeof raw === 'string' ? raw : undefined;
}

export function readEnv(key: string): string | undefined {
  const denoValue = readDenoEnv(key);
  if (denoValue !== undefined) {
    const trimmed = denoValue.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  const processValue = readProcessEnv(key);
  if (processValue !== undefined) {
    const trimmed = processValue.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  return undefined;
}

export function resolveEdgeEnvironment(
  envReader: (key: string) => string | undefined = readEnv,
): EdgeEnvironment {
  const candidate = (
    envReader('MANGUX_ENV') ??
    envReader('ENVIRONMENT') ??
    envReader('APP_ENV') ??
    envReader('NODE_ENV') ??
    'development'
  )
    .trim()
    .toLowerCase();

  if (candidate === 'production' || candidate === 'prod') {
    return 'production';
  }
  if (candidate === 'staging' || candidate === 'stage') {
    return 'staging';
  }
  return 'development';
}

export const CORS_HEADERS: Readonly<Record<string, string>> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, accept-language',
  'Access-Control-Max-Age': '86400',
};

export function createCorsPreflightResponse(): Response {
  return new Response(null, {
    status: 204,
    headers: {
      ...CORS_HEADERS,
    },
  });
}

export function withCorsHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(CORS_HEADERS)) {
    if (!headers.has(key)) {
      headers.set(key, value);
    }
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export function createServiceMisconfiguredResponse(
  service: string,
  missingKeys: readonly string[],
): Response {
  const keysLabel = missingKeys.length > 0 ? missingKeys.join(', ') : 'required configuration';
  return new Response(
    JSON.stringify({
      code: 'service_misconfigured',
      error: {
        kind: 'providerDisabled',
        message: `Service ${service} is missing required configuration: ${keysLabel}`,
      },
    }),
    {
      status: 503,
      headers: {
        ...CORS_HEADERS,
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    },
  );
}

export function constantTimeEqual(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const left = encoder.encode(a);
  const right = encoder.encode(b);
  const maxLen = Math.max(left.length, right.length);
  let diff = left.length ^ right.length;
  for (let index = 0; index < maxLen; index += 1) {
    const leftByte = left[index] ?? 0;
    const rightByte = right[index] ?? 0;
    diff |= leftByte ^ rightByte;
  }
  return diff === 0;
}

export function extractBearerToken(request: Request): string | null {
  const header = request.headers.get('Authorization');
  if (header === null) {
    return null;
  }
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (match === null || match[1] === undefined) {
    return null;
  }
  const token = match[1].trim();
  return token.length > 0 ? token : null;
}

export function stripMountPrefixes(
  pathname: string,
  prefixes: readonly string[],
): string {
  let normalized = pathname.replace(/\/+$/, '');
  for (const prefix of prefixes) {
    if (normalized === prefix || normalized.startsWith(`${prefix}/`)) {
      normalized = normalized.slice(prefix.length);
      break;
    }
  }
  return normalized.length === 0 ? '/' : normalized;
}
