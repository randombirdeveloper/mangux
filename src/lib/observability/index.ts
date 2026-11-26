export {
  sanitizeTelemetryMetadata,
  sanitizeTelemetryPayload,
  sanitizeTelemetryString,
} from './sanitizer';
export { reportError, reportEvent, setObservabilitySink } from './telemetry';
export type { ObservabilitySink } from './telemetry';
