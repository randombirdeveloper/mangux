export {
  sanitizeTelemetryMetadata,
  sanitizeTelemetryPayload,
  sanitizeTelemetryString,
} from './sanitizer';
export {
  BETA_ID_TTL_MS,
  getOrRotateBetaId,
  isBetaTelemetryOptedIn,
  reportBetaProductEvent,
  reportError,
  reportEvent,
  reportTechnicalHealthEvent,
  setBetaTelemetryOptIn,
  setObservabilitySink,
} from './telemetry';
export type {
  BetaProductEventName,
  ObservabilitySink,
  TechnicalHealthDomain,
} from './telemetry';
