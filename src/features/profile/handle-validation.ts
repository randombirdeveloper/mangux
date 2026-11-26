export const RESERVED_HANDLES: ReadonlySet<string> = new Set([
  'admin',
  'support',
  'mangux',
  'settings',
  'profile',
  'auth',
  'media',
  'search',
  'discover',
  'library',
  'api',
  'u',
  'well-known',
]);

const HANDLE_REGEX = /^[a-z0-9_-]{3,32}$/;

export function normalizeHandle(raw: string): string {
  return raw.trim().replace(/^@+/, '').toLowerCase();
}

export type HandleValidationReason = 'required' | 'invalid' | 'reserved' | 'retired' | 'taken';

export type HandleValidationResult =
  | {
      readonly valid: true;
      readonly normalizedHandle: string;
    }
  | {
      readonly valid: false;
      readonly reason: HandleValidationReason;
      readonly messageKey: string;
    };

export interface ValidateHandleOptions {
  readonly retiredHandles?: ReadonlySet<string>;
  readonly takenHandles?: ReadonlySet<string>;
  readonly currentNormalizedHandle?: string | null;
}

export function validateHandle(
  raw: string,
  options: ValidateHandleOptions = {},
): HandleValidationResult {
  const normalized = normalizeHandle(raw);

  if (normalized.length === 0) {
    return {
      valid: false,
      reason: 'required',
      messageKey: 'profile:validation.handleRequired',
    };
  }

  if (RESERVED_HANDLES.has(normalized)) {
    return {
      valid: false,
      reason: 'reserved',
      messageKey: 'profile:validation.handleReserved',
    };
  }

  if (!HANDLE_REGEX.test(normalized)) {
    return {
      valid: false,
      reason: 'invalid',
      messageKey: 'profile:validation.handleInvalid',
    };
  }

  const isSameAsCurrent =
    options.currentNormalizedHandle !== undefined &&
    options.currentNormalizedHandle !== null &&
    options.currentNormalizedHandle === normalized;

  if (!isSameAsCurrent && options.retiredHandles?.has(normalized) === true) {
    return {
      valid: false,
      reason: 'retired',
      messageKey: 'profile:validation.handleTaken',
    };
  }

  if (!isSameAsCurrent && options.takenHandles?.has(normalized) === true) {
    return {
      valid: false,
      reason: 'taken',
      messageKey: 'profile:validation.handleTaken',
    };
  }

  return {
    valid: true,
    normalizedHandle: normalized,
  };
}
