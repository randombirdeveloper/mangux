import {
  sanitizeTelemetryMetadata,
  sanitizeTelemetryPayload,
  sanitizeTelemetryString,
} from './sanitizer';

export interface ObservabilitySink {
  captureError(context: string, error: unknown, metadata?: Record<string, unknown>): void;
  captureEvent(name: string, metadata?: Record<string, unknown>): void;
}

export type BetaProductEventName =
  | 'first_track'
  | 'first_local_progress'
  | 'repeat_progress_day_bucket';

export type TechnicalHealthDomain = 'sync' | 'catalog' | 'storage' | 'auth';

export const BETA_ID_TTL_MS = 24 * 60 * 60 * 1000;

interface BetaIdState {
  readonly id: string;
  readonly expiresAt: number;
}

let activeSink: ObservabilitySink | null = null;
let betaTelemetryOptedIn = false;
let betaIdState: BetaIdState | null = null;

function createRotatingBetaId(): string {
  const hasCrypto = typeof globalThis.crypto === 'object' && globalThis.crypto !== null;
  if (hasCrypto && typeof globalThis.crypto.randomUUID === 'function') {
    return `beta_${globalThis.crypto.randomUUID()}`;
  }

  const bytes = new Uint8Array(16);
  if (hasCrypto && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256);
    }
  }

  const hex: string[] = [];
  for (let index = 0; index < bytes.length; index += 1) {
    const byte = bytes[index] ?? 0;
    hex.push(byte.toString(16).padStart(2, '0'));
  }
  return `beta_${hex.join('')}`;
}

export function setObservabilitySink(sink: ObservabilitySink | null): void {
  activeSink = sink;
}

export function isBetaTelemetryOptedIn(): boolean {
  return betaTelemetryOptedIn;
}

export function setBetaTelemetryOptIn(enabled: boolean): void {
  betaTelemetryOptedIn = enabled;
  if (!enabled) {
    betaIdState = null;
  }
}

export function getOrRotateBetaId(now: number = Date.now()): string | null {
  if (!betaTelemetryOptedIn) {
    betaIdState = null;
    return null;
  }
  if (betaIdState !== null && now < betaIdState.expiresAt) {
    return betaIdState.id;
  }
  const nextId = createRotatingBetaId();
  betaIdState = {
    id: nextId,
    expiresAt: now + BETA_ID_TTL_MS,
  };
  return nextId;
}

export function reportError(
  context: string,
  error: unknown,
  metadata?: Record<string, unknown>,
): void {
  try {
    if (activeSink === null) {
      return;
    }
    const safeContext = sanitizeTelemetryString(context);
    const safeError = sanitizeTelemetryPayload(error);
    const safeMetadata = sanitizeTelemetryMetadata(metadata);
    activeSink.captureError(safeContext, safeError, safeMetadata);
  } catch {
    return;
  }
}

export function reportEvent(name: string, metadata?: Record<string, unknown>): void {
  try {
    if (activeSink === null) {
      return;
    }
    const safeName = sanitizeTelemetryString(name);
    const safeMetadata = sanitizeTelemetryMetadata(metadata);
    activeSink.captureEvent(safeName, safeMetadata);
  } catch {
    return;
  }
}

export function reportBetaProductEvent(
  event: BetaProductEventName,
  metadata?: Record<string, unknown>,
  now: number = Date.now(),
): void {
  try {
    if (!betaTelemetryOptedIn || activeSink === null) {
      return;
    }
    const betaId = getOrRotateBetaId(now);
    if (betaId === null) {
      return;
    }
    const safeName = sanitizeTelemetryString(`beta.${event}`);
    const safeMetadata = sanitizeTelemetryMetadata(metadata);
    activeSink.captureEvent(safeName, {
      ...safeMetadata,
      betaId,
    });
  } catch {
    return;
  }
}

export function reportTechnicalHealthEvent(
  domain: TechnicalHealthDomain,
  metadata?: Record<string, unknown>,
): void;
export function reportTechnicalHealthEvent(
  domain: TechnicalHealthDomain,
  event: string,
  metadata?: Record<string, unknown>,
): void;
export function reportTechnicalHealthEvent(
  domain: TechnicalHealthDomain,
  metadataOrEvent?: Record<string, unknown> | string,
  maybeMetadata?: Record<string, unknown>,
): void {
  try {
    if (!betaTelemetryOptedIn || activeSink === null) {
      return;
    }
    const betaId = getOrRotateBetaId();
    if (betaId === null) {
      return;
    }
    const rawEventName =
      typeof metadataOrEvent === 'string'
        ? `health.${domain}.${metadataOrEvent}`
        : `health.${domain}`;
    const rawMetadata =
      typeof metadataOrEvent === 'string' ? maybeMetadata : metadataOrEvent;
    const safeName = sanitizeTelemetryString(rawEventName);
    const safeMetadata = sanitizeTelemetryMetadata(rawMetadata);
    activeSink.captureEvent(safeName, {
      ...safeMetadata,
      domain,
      betaId,
    });
  } catch {
    return;
  }
}
