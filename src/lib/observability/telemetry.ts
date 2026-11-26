import {
  sanitizeTelemetryMetadata,
  sanitizeTelemetryPayload,
  sanitizeTelemetryString,
} from './sanitizer';

export interface ObservabilitySink {
  captureError(context: string, error: unknown, metadata?: Record<string, unknown>): void;
  captureEvent(name: string, metadata?: Record<string, unknown>): void;
}

let activeSink: ObservabilitySink | null = null;

export function setObservabilitySink(sink: ObservabilitySink | null): void {
  activeSink = sink;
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
