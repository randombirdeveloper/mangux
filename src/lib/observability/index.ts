export {
  sanitizeTelemetryMetadata,
  sanitizeTelemetryPayload,
  sanitizeTelemetryString,
} from './sanitizer';
export {
  BETA_ID_TTL_MS,
  getObservabilitySink,
  getOrRotateBetaId,
  hydrateBetaTelemetryOptIn,
  isBetaTelemetryOptedIn,
  persistBetaTelemetryOptIn,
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
  TelemetryPreferenceStorage,
} from './telemetry';
export {
  ManagedObservabilitySink,
  createDefaultObservabilitySink,
  getActiveTelemetryHealthSnapshot,
} from './sink';
export type {
  ApiLatencySummary,
  CacheUsageSummary,
  ManagedObservabilitySinkOptions,
  SanitizedTelemetryRecord,
  SyncQueueHealthSummary,
  TelemetryHealthSnapshot,
} from './sink';
