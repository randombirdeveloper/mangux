const REDACTED_VALUE = '[REDACTED]';
const MAX_SANITIZE_DEPTH = 10;

const SENSITIVE_KEYS = new Set<string>([
  'email',
  'privatenote',
  'private_note',
  'password',
  'token',
  'accesstoken',
  'access_token',
  'refreshtoken',
  'refresh_token',
  'authorization',
  'cookie',
  'query',
  'searchquery',
  'search_query',
  'rawquery',
  'raw_query',
  'secret',
  'apikey',
  'api_key',
  'handle',
  'userid',
  'user_id',
  'scopeid',
  'scope_id',
  'displayname',
  'display_name',
  'bio',
  'note',
  'title',
  'mediatitle',
  'media_title',
  'snapshottitle',
  'snapshot_title',
  'code',
  'token_hash',
  'tokenhash',
  'statustoken',
  'status_token',
]);

const JWT_PATTERN = /eyJ[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+){1,2}/g;
const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi;
const EMAIL_PATTERN = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const USER_SCOPE_PATTERN = /\buser:[0-9a-f-]+/gi;
const URL_SENSITIVE_PARAM_PATTERN =
  /(\b(?:code|token_hash|access_token|refresh_token)=)[^&#\s]+/gi;

export function sanitizeTelemetryString(value: string): string {
  return value
    .replace(URL_SENSITIVE_PARAM_PATTERN, `$1${REDACTED_VALUE}`)
    .replace(USER_SCOPE_PATTERN, REDACTED_VALUE)
    .replace(JWT_PATTERN, REDACTED_VALUE)
    .replace(BEARER_PATTERN, `Bearer ${REDACTED_VALUE}`)
    .replace(EMAIL_PATTERN, REDACTED_VALUE);
}

function isSensitiveKey(key: string): boolean {
  return SENSITIVE_KEYS.has(key.toLowerCase());
}

function sanitizeValue(value: unknown, seen: WeakSet<object>, depth: number): unknown {
  if (
    value === null ||
    value === undefined ||
    typeof value === 'boolean' ||
    typeof value === 'number'
  ) {
    return value;
  }

  if (typeof value === 'string') {
    return sanitizeTelemetryString(value);
  }

  if (typeof value === 'bigint' || typeof value === 'symbol') {
    return sanitizeTelemetryString(String(value));
  }

  if (typeof value === 'function') {
    return '[Function]';
  }

  if (depth >= MAX_SANITIZE_DEPTH) {
    return '[MAX_DEPTH]';
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? 'Invalid Date' : value.toISOString();
  }

  if (typeof value !== 'object') {
    return String(value);
  }

  if (seen.has(value)) {
    return '[CIRCULAR]';
  }
  seen.add(value);

  if (value instanceof Error) {
    return {
      name: sanitizeTelemetryString(value.name),
      message: sanitizeTelemetryString(value.message),
    };
  }

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item, seen, depth + 1));
  }

  const sanitizedObject: Record<string, unknown> = {};
  const entries: Array<[string, unknown]> = Object.entries(value);
  for (const [key, entryValue] of entries) {
    if (isSensitiveKey(key)) {
      sanitizedObject[key] = REDACTED_VALUE;
    } else {
      sanitizedObject[key] = sanitizeValue(entryValue, seen, depth + 1);
    }
  }
  return sanitizedObject;
}

export function sanitizeTelemetryPayload(input: unknown): unknown {
  return sanitizeValue(input, new WeakSet<object>(), 0);
}

export function sanitizeTelemetryMetadata(
  metadata: Record<string, unknown> | undefined,
): Record<string, unknown> {
  if (metadata === undefined) {
    return {};
  }
  const seen = new WeakSet<object>();
  seen.add(metadata);
  const sanitized: Record<string, unknown> = {};
  const entries: Array<[string, unknown]> = Object.entries(metadata);
  for (const [key, value] of entries) {
    if (isSensitiveKey(key)) {
      sanitized[key] = REDACTED_VALUE;
    } else {
      sanitized[key] = sanitizeValue(value, seen, 1);
    }
  }
  return sanitized;
}
